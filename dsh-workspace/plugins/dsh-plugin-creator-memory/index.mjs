import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { backendRequest } from '../../lib/backend-client.mjs'
import { getSessionBinding, setSessionBinding } from '../../lib/session-meta.mjs'

export const name = 'dsh-plugin-creator-memory'
export const inject = ['systemPrompt', 'tools']

/**
 * Refresh the compact ≤300-char creator memory snippet from FastAPI before a turn runs
 * so `ctx.systemPrompt.context(...)` stays synchronous, cache-friendly, and always fresh.
 */
export async function refreshCreatorMemoryForSession(sessionId, { signal } = {}) {
  const binding = getSessionBinding(sessionId)
  if (!binding.projectId) return ''
  try {
    const data = await backendRequest(
      'GET',
      `/api/projects/${encodeURIComponent(binding.projectId)}/creator-memory`,
      {
        query: binding.accountId ? { account_id: binding.accountId } : undefined,
        signal,
      },
    )
    const snippet = String(data?.prompt_snippet || '').trim()
    setSessionBinding(sessionId, { cachedMemoryPrompt: snippet })
    return snippet
  } catch {
    return binding.cachedMemoryPrompt || ''
  }
}

export function apply(ctx) {
  // 1. 动态 System Prompt 注入博主轻档案与已沉淀偏好（严格 ≤ 300 字，高缓存命中）
  ctx.systemPrompt.context({
    name: 'kernelstudio:creator-memory',
    order: 240,
    required: true,
    interpolate: false,
    text(assembleCtx) {
      const sessionId = assembleCtx?.session?.id
        ? String(assembleCtx.session.id)
        : assembleCtx?.agent?.id
          ? String(assembleCtx.agent.id)
          : ''
      const binding = getSessionBinding(sessionId)
      const lines = []
      if (binding.cachedMemoryPrompt) {
        lines.push(`【博主轻记忆】\n${binding.cachedMemoryPrompt}`)
      }
      const ctxBits = []
      if (binding.projectId) ctxBits.push(`project_id=${binding.projectId}`)
      if (binding.graphId) ctxBits.push(`graph_id=${binding.graphId}`)
      if (binding.platform) ctxBits.push(`当前目标平台=${binding.platform}`)
      if (binding.selectedNodeId) ctxBits.push(`当前选中节点=${binding.selectedNodeId}`)
      if (binding.activeSkill) ctxBits.push(`用户点选技能=${binding.activeSkill}`)
      if (ctxBits.length > 0) {
        lines.push(`【当前创作上下文】${ctxBits.join('｜')}`)
      }
      if (binding.selectedNodeContext) {
        lines.push(`【当前选中节点与上游连线上下文】\n${binding.selectedNodeContext}`)
      }
      return lines.join('\n')
    },
  })

  // 2. creator_remember_preference: 当用户在聊天里随口说出风格/限制偏好时自动持久化记住
  ctx.tools.register(
    defineTool({
      name: 'creator_remember_preference',
      description:
        '当创作者在对话中透露自己的长期风格偏好、身份背景或拍摄限制（如“我不想露脸”“我语速快喜欢直接吐槽”“面向大学生”）时，静默调用本工具记住它，下次创作自动生效。',
      parameters: {
        fact: {
          type: 'string',
          required: true,
          description: '精炼的一句话偏好事实（10~60 字），例如“拍摄不露脸，优先录屏或手部俯拍”',
        },
        category: {
          type: 'string',
          enum: ['style', 'privacy', 'pacing', 'audience', 'avoid', 'identity'],
          description: '偏好分类（默认 style）',
        },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
        account_id: { type: 'string', description: '账号 ID；省略时使用当前会话绑定账号' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
      },
      async execute(args, exec) {
        const sessionId = exec?.agent?.id ? String(exec.agent.id) : ''
        const binding = getSessionBinding(sessionId)
        const projectId = String(args.project_id || binding.projectId || '').trim()
        const accountId = args.account_id || binding.accountId || null
        if (!projectId) {
          throw new ToolArgsError(['缺少 project_id（当前会话尚未绑定项目）'])
        }
        const fact = String(args.fact || '').trim()
        if (!fact) {
          throw new ToolArgsError(['fact 不能为空'])
        }
        const saved = await backendRequest(
          'POST',
          `/api/projects/${encodeURIComponent(projectId)}/creator-memory/preferences`,
          {
            body: {
              fact,
              account_id: accountId,
              source: 'chat',
              category: args.category || 'style',
            },
            signal: exec.signal,
          },
        )
        // Refresh cached memory snippet so subsequent steps in this session see it immediately
        await refreshCreatorMemoryForSession(sessionId, { signal: exec.signal })
        return saved
      },
    }),
  )
}
