import crypto from 'node:crypto'
import http from 'node:http'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { buildForkSeed, SessionId, SessionLogOffset, SessionSeq } from '@deepseek-ai/dsh-session'
import { backendRequest } from '../../lib/backend-client.mjs'
import { copySessionBinding, getSessionBinding, setSessionBinding } from '../../lib/session-meta.mjs'
import { describeVaultConfig, readVaultConfig, WORKSPACE_ROOT } from '../../lib/vault.mjs'
import { refreshCreatorMemoryForSession } from '../dsh-plugin-creator-memory/index.mjs'

export const name = 'dsh-plugin-http-bridge'
export const inject = ['agents', 'sessions', 'skills', 'tools']

const PROVIDER_ROUTE = 'deepseek-official'

function genSessionId() {
  return SessionId(`dsh_${crypto.randomBytes(8).toString('hex')}`)
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function writeSse(res, eventName, payload) {
  if (res.writableEnded || res.destroyed) return
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`)
}

async function readJsonBody(req, maxBytes = 1024 * 1024) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) {
      throw new Error('Request payload too large')
    }
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

function resolveModelName(requestedModel) {
  const explicit = String(requestedModel || '').trim()
  if (explicit) return explicit
  const vault = readVaultConfig()
  const raw = String(vault.modelName || 'deepseek-chat').trim()
  return raw || 'deepseek-chat'
}

function extractTextFromBlocks(blocks) {
  if (!Array.isArray(blocks)) return ''
  return blocks
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
}

function projectChatMessages(events) {
  const out = []
  for (const ev of events || []) {
    if (!ev || typeof ev !== 'object') continue
    if (ev.type === 'user/message') {
      const srcKind = ev.data?.source?.kind
      if (srcKind && srcKind !== 'user') continue
      const text = extractTextFromBlocks(ev.data?.content)
      if (text) {
        out.push({ seq: ev.seq, role: 'user', text, time: ev.time })
      }
    } else if (ev.type === 'assistant/message') {
      const msg = ev.data?.message
      const text = extractTextFromBlocks(msg?.content)
      const toolCalls = Array.isArray(msg?.content)
        ? msg.content
            .filter((b) => b && b.type === 'tool-call')
            .map((b) => ({ id: b.id, name: b.name, arguments: b.arguments }))
        : []
      if (text || toolCalls.length > 0) {
        out.push({ seq: ev.seq, role: 'assistant', text, tool_calls: toolCalls, time: ev.time })
      }
    } else if (ev.type === 'tool/result') {
      const msg = ev.data?.message
      const preview = extractTextFromBlocks(msg?.content).slice(0, 320)
      out.push({
        seq: ev.seq,
        role: 'tool',
        call_id: ev.data?.callId || msg?.source?.callId || '',
        name: ev.data?.name || '',
        is_error: Boolean(ev.data?.isError || msg?.isError),
        preview,
        time: ev.time,
      })
    }
  }
  return out
}

export function apply(ctx, config = {}) {
  const host = String(config.host || process.env.DSH_HOST || '127.0.0.1')
  const port = Number(config.port || process.env.DSH_PORT || 3080)
  const handles = new Map() // sessionId -> AgentHandle

  async function getOrCreateAgent(sessionIdRaw, { model } = {}) {
    const sid = sessionIdRaw ? SessionId(String(sessionIdRaw).trim()) : genSessionId()
    const existing = ctx.agents.get(sid)
    if (existing) {
      if (model) {
        existing.model.select({ provider: PROVIDER_ROUTE, model })
      }
      return existing
    }

    const chosenModel = resolveModelName(model)
    const agentOptions = {
      provider: PROVIDER_ROUTE,
      model: chosenModel,
      maxTokens: 4096,
    }

    // Try resuming persisted JSONL session first if sessionId was supplied by caller
    if (sessionIdRaw) {
      try {
        const resumed = await ctx.agents.resume({
          resumeSessionId: sid,
          agentOptions,
        })
        handles.set(String(sid), resumed)
        if (model) {
          resumed.agent.model.select({ provider: PROVIDER_ROUTE, model: chosenModel })
        }
        return resumed.agent
      } catch {
        // Not persisted yet -> create fresh session with this ID
      }
    }

    const created = await ctx.agents.create({
      sessionId: sid,
      meta: { cwd: WORKSPACE_ROOT },
      agentOptions,
    })
    handles.set(String(sid), created)
    return created.agent
  }

  async function readSessionEvents(sidRaw, { flush = false } = {}) {
    const sid = SessionId(String(sidRaw).trim())
    const live = ctx.agents.get(sid)
    if (live) {
      if (flush) {
        await ctx.parallel('session/flush', live.session)
      }
      return [...(await live.session.readEvents())]
    }
    try {
      const resumed = await ctx.agents.resume({
        resumeSessionId: sid,
        agentOptions: { provider: PROVIDER_ROUTE, model: resolveModelName() },
      })
      handles.set(String(sid), resumed)
      if (flush) {
        await ctx.parallel('session/flush', resumed.agent.session)
      }
      return [...(await resumed.agent.session.readEvents())]
    } catch {
      return null
    }
  }

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${host}:${port}`)
    const pathname = urlObj.pathname

    try {
      // 1. GET /health
      if (req.method === 'GET' && pathname === '/health') {
        const skills = (await ctx.skills.list({ cwd: WORKSPACE_ROOT })).filter(
          (s) => s.name !== 'diagnose-windows-sandbox-acl',
        )
        const toolEntries = ctx.tools.getAll ? ctx.tools.getAll() : []
        return sendJson(res, 200, {
          status: 'ok',
          runtime: 'deepseek-harness',
          dsh_version: '0.3.0-rc.4',
          host,
          port,
          vault: describeVaultConfig(),
          skills_count: skills.length,
          skills: skills.map((s) => s.name),
          tools_count: toolEntries.length,
          tools: toolEntries.map((t) => t.name),
          active_sessions: handles.size,
        })
      }

      // 2. GET /skills
      if (req.method === 'GET' && pathname === '/skills') {
        const skills = (await ctx.skills.list({ cwd: WORKSPACE_ROOT })).filter(
          (s) => s.name !== 'diagnose-windows-sandbox-acl',
        )
        return sendJson(res, 200, {
          skills: skills.map((s) => ({
            name: s.name,
            description: s.description,
            when_to_use: s.whenToUse || '',
            source: s.source,
            model_invocable: Boolean(s.invocation?.modelInvocable),
            user_invocable: Boolean(s.invocation?.userInvocable),
          })),
        })
      }

      // 3. GET /tools
      if (req.method === 'GET' && pathname === '/tools') {
        const toolEntries = ctx.tools.getAll ? ctx.tools.getAll() : []
        return sendJson(res, 200, {
          tools: toolEntries.map((t) => ({ name: t.name, description: t.description || '' })),
        })
      }

      // 4. GET /sessions/:id/messages
      const msgMatch = pathname.match(/^\/sessions\/([^/]+)\/messages$/)
      if (req.method === 'GET' && msgMatch) {
        const sid = decodeURIComponent(msgMatch[1])
        const events = await readSessionEvents(sid)
        if (!events) {
          return sendJson(res, 404, { detail: `会话不存在: ${sid}` })
        }
        return sendJson(res, 200, {
          session_id: sid,
          event_count: events.length,
          binding: getSessionBinding(sid),
          messages: projectChatMessages(events),
        })
      }

      // 5. POST /sessions/:id/fork
      const forkMatch = pathname.match(/^\/sessions\/([^/]+)\/fork$/)
      if (req.method === 'POST' && forkMatch) {
        const parentSidRaw = decodeURIComponent(forkMatch[1])
        const body = await readJsonBody(req)
        const parentEvents = await readSessionEvents(parentSidRaw, { flush: true })
        if (!parentEvents || parentEvents.length === 0) {
          return sendJson(res, 404, { detail: `源会话不存在或为空，无法分叉: ${parentSidRaw}` })
        }

        const parentSid = SessionId(parentSidRaw)
        const maxSeq = parentEvents.length - 1
        let boundary = maxSeq
        if (body.boundary_seq !== undefined && body.boundary_seq !== null) {
          const requested = Number(body.boundary_seq)
          if (Number.isInteger(requested) && requested >= 0 && requested <= maxSeq) {
            boundary = requested
          }
        }

        const newSid = body.new_session_id ? SessionId(String(body.new_session_id).trim()) : genSessionId()
        const seed = buildForkSeed(parentEvents, SessionSeq(boundary))
        const inheritedCount = SessionLogOffset(boundary + 1)
        const model = resolveModelName(body.model)

        const forkedHandle = await ctx.agents.create({
          sessionId: newSid,
          meta: {
            cwd: WORKSPACE_ROOT,
            parentSession: parentSid,
            isSeeded: true,
          },
          seed,
          inheritedEventCount: inheritedCount,
          parentSource: {
            sessionId: parentSid,
            endSeq: inheritedCount,
          },
          agentOptions: {
            provider: PROVIDER_ROUTE,
            model,
            maxTokens: 4096,
          },
        })
        handles.set(String(newSid), forkedHandle)

        const newBinding = copySessionBinding(parentSidRaw, String(newSid), {
          projectId: body.project_id,
          graphId: body.graph_id,
          accountId: body.account_id,
          platform: body.platform,
        })

        return sendJson(res, 200, {
          session_id: String(newSid),
          parent_session_id: parentSidRaw,
          inherited_event_count: Number(inheritedCount),
          binding: newBinding,
        })
      }

      // 6. POST /chat/stream — SSE streaming conversation with live text + tool call status
      if (req.method === 'POST' && pathname === '/chat/stream') {
        const body = await readJsonBody(req)
        const rawMessage = String(body.message || '').trim()
        if (!rawMessage) {
          return sendJson(res, 400, { detail: 'message 不能为空' })
        }

        const vault = readVaultConfig()
        if (!vault.hasKey) {
          return sendJson(res, 503, {
            detail: '尚未配置 DeepSeek API Key，请先在设置中保存密钥后再对话。',
          })
        }

        const requestedModel = resolveModelName(body.model)
        const agent = await getOrCreateAgent(body.session_id, { model: requestedModel })
        const sid = String(agent.id)

        // Update per-session binding & refresh dynamic creator memory prompt
        setSessionBinding(sid, {
          projectId: body.project_id || undefined,
          graphId: body.graph_id || undefined,
          accountId: body.account_id || undefined,
          platform: body.platform || undefined,
          selectedNodeId: body.selected_node_id || '',
          selectedNodeContext: body.selected_node_context || '',
          activeSkill: body.active_skill || '',
        })
        await refreshCreatorMemoryForSession(sid)

        // If bound to a canvas graph, ensure canvas_graphs.dsh_session_id is synced
        const binding = getSessionBinding(sid)
        if (binding.projectId && binding.graphId && !body.skip_graph_bind) {
          try {
            await backendRequest(
              'PUT',
              `/api/projects/${encodeURIComponent(binding.projectId)}/canvases/${encodeURIComponent(binding.graphId)}`,
              { body: { dsh_session_id: sid, actor: 'system' } },
            )
          } catch {
            // Non-fatal if canvas metadata update fails
          }
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        })

        writeSse(res, 'session', {
          session_id: sid,
          project_id: binding.projectId || '',
          graph_id: binding.graphId || '',
          platform: binding.platform || 'douyin',
          model: requestedModel,
        })

        let finalText = ''
        const toolCalls = []
        let lastError = null
        let turnEndReason = 'completed'

        // Subscribe to live token streaming & session tool events for this agent
        const offStream = ctx.on('agent/assistant-stream', (payload) => {
          const evAgent = payload?.agent
          const frame = payload?.frame
          if (!evAgent || String(evAgent.id) !== sid || !frame) return
          if (frame.type === 'chunk') {
            const ch = frame.chunk
            if (ch?.type === 'text-delta' && ch.text) {
              finalText += ch.text
              writeSse(res, 'text_delta', { delta: ch.text })
            } else if (ch?.type === 'reasoning-delta' && ch.text) {
              writeSse(res, 'reasoning_delta', { delta: ch.text })
            }
          }
        })

        const offSession = ctx.on('session/event', (evSession, ev) => {
          if (String(evSession.id) !== sid) return
          if (ev.type === 'assistant/message') {
            const msgText = extractTextFromBlocks(ev.data?.message?.content)
            if (msgText && !finalText) {
              finalText = msgText
            }
          } else if (ev.type === 'tool/call') {
            let parsedArgs = ev.data?.arguments
            if (typeof parsedArgs === 'string') {
              try {
                parsedArgs = JSON.parse(parsedArgs)
              } catch {
                // keep raw string
              }
            }
            const item = {
              call_id: String(ev.data?.callId || ev.data?.id || ''),
              name: String(ev.data?.name || ''),
              arguments: parsedArgs,
            }
            toolCalls.push(item)
            writeSse(res, 'tool_call', item)
          } else if (ev.type === 'tool/result') {
            const msg = ev.data?.message
            const textOut = extractTextFromBlocks(msg?.content)
            let parsedOut = null
            try {
              parsedOut = textOut ? JSON.parse(textOut) : null
            } catch {
              parsedOut = null
            }
            writeSse(res, 'tool_result', {
              call_id: String(ev.data?.callId || msg?.source?.callId || ''),
              name: String(ev.data?.name || ''),
              is_error: Boolean(ev.data?.isError || msg?.isError),
              preview: textOut.slice(0, 400),
              result: parsedOut,
            })
          } else if (ev.type === 'assistant/attempt') {
            const fail = ev.data?.failure
            if (fail) {
              lastError = {
                message: fail.message || '模型请求失败',
                code: fail.code || 'LLM_ERROR',
                status: fail.status,
              }
            }
          } else if (ev.type === 'turn/end') {
            turnEndReason = ev.data?.reason?.kind || 'completed'
          }
        })

        const onClose = () => {
          if (agent.status === 'running') {
            try {
              agent.cancel({ kind: 'user' })
            } catch {
              // ignore
            }
          }
        }
        req.on('close', onClose)

        try {
          const promptText = body.active_skill
            ? `[请优先加载并使用技能 "${body.active_skill}"]\n${rawMessage}`
            : rawMessage

          agent.followup(
            createUserMessage({
              content: [{ type: 'text', text: promptText }],
              source: { kind: 'user' },
            }),
          )

          await agent.whenIdle()

          if (lastError && !finalText) {
            writeSse(res, 'error', lastError)
          }
          const latestBinding = getSessionBinding(sid)
          writeSse(res, 'done', {
            session_id: sid,
            graph_id: latestBinding.graphId || '',
            final_text: finalText,
            tool_calls: toolCalls,
            turn_end_reason: turnEndReason,
            error: lastError,
          })
        } catch (err) {
          writeSse(res, 'error', { message: String(err?.message || err), code: 'STREAM_ERROR' })
        } finally {
          req.off('close', onClose)
          offStream()
          offSession()
          if (!res.writableEnded) {
            res.end()
          }
        }
        return
      }

      return sendJson(res, 404, { detail: `Unknown endpoint: ${req.method} ${pathname}` })
    } catch (err) {
      if (!res.headersSent) {
        return sendJson(res, 500, { detail: String(err?.message || err) })
      }
      if (!res.writableEnded) {
        writeSse(res, 'error', { message: String(err?.message || err) })
        res.end()
      }
    }
  })

  server.listen(port, host, () => {
    const summary = describeVaultConfig()
    process.stdout.write(
      `[KernelStudio DSH] Listening on http://${host}:${port} (vault=${summary.source}, model=${summary.model_name}, has_key=${summary.has_key})\n`,
    )
  })

  ctx.effect(() => {
    return () => {
      server.close()
    }
  }, 'dsh-plugin-http-bridge: server')
}
