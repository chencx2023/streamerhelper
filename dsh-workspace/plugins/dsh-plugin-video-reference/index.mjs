import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { backendRequest } from '../../lib/backend-client.mjs'
import { getSessionBinding, setSessionBinding } from '../../lib/session-meta.mjs'

export const name = 'dsh-plugin-video-reference'
export const inject = ['tools']

function renderJson(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

function resolveSessionContext(args, exec) {
  const sessionId = exec?.agent?.id ? String(exec.agent.id) : ''
  const binding = getSessionBinding(sessionId)
  const projectId = String(args.project_id || binding.projectId || '').trim()
  const graphId = String(args.graph_id || binding.graphId || '').trim()
  if (!projectId) {
    throw new ToolArgsError(['缺少 project_id（当前会话尚未绑定项目）'])
  }
  return { sessionId, projectId, graphId, binding }
}

export function apply(ctx) {
  // 1. video_extract_and_analyze: 一键提文案 + 大肥鱼看片拆爆款骨架 + 存进对标学习库
  ctx.tools.register(
    defineTool({
      name: 'video_extract_and_analyze',
      description:
        '粘贴 B站/抖音/小红书视频链接（或直接给出口播文案），一键提取纯净逐字稿、抓取封面/简介/高赞热评与时间轴弹幕（本机装有 ffmpeg/whisper 时支持语音转写与关键帧拼图），自动拆出 0~3 秒钩子、痛点拉扯、核心反转、结尾互动与镜头语气骨架，并保存到「⭐ 对标学习库」。',
      parameters: {
        url: {
          type: 'string',
          description: '视频或内容链接（支持 B站 BV 号 / b23.tv / 抖音 / 小红书 / 公开网页）',
        },
        manual_transcript: {
          type: 'string',
          description: '可选：用户直接粘贴的口播逐字稿或笔记正文（无链接或需补充文案时传入）',
        },
        title: { type: 'string', description: '可选：自定义标题' },
        platform: { type: 'string', description: '可选：平台提示（B站 / 抖音 / 小红书）' },
        project_id: { type: 'string', description: '项目 ID；省略时自动使用当前会话绑定项目' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJson,
      },
      async execute(args, exec) {
        const { projectId } = resolveSessionContext(args, exec)
        if (!String(args.url || '').trim() && !String(args.manual_transcript || '').trim()) {
          throw new ToolArgsError(['请至少提供 url 或 manual_transcript'])
        }
        const ref = await backendRequest(
          'POST',
          `/api/projects/${encodeURIComponent(projectId)}/video-references/extract`,
          {
            body: {
              url: args.url || '',
              manual_transcript: args.manual_transcript || '',
              title: args.title || '',
              platform: args.platform || '',
              enable_asr: true,
              extract_keyframes: true,
              save_to_library: true,
            },
            signal: exec.signal,
            timeoutMs: 45000,
          },
        )
        return {
          ok: true,
          reference_id: ref.id,
          title: ref.title,
          platform: ref.platform,
          author_name: ref.author_name,
          duration_text: ref.duration_text,
          url: ref.url,
          transcript_source: ref.transcript?.source_label || '',
          transcript_preview: String(ref.transcript?.text || '').slice(0, 1200),
          degraded_reason: ref.transcript?.degraded_reason || '',
          hot_comments: (ref.transcript?.hot_comments || []).slice(0, 4),
          style_analysis: ref.style_analysis,
          keyframe_grid_url: ref.keyframe_grid_url || '',
        }
      },
    }),
  )

  // 2. video_references_list: 翻阅「⭐ 对标学习库」
  ctx.tools.register(
    defineTool({
      name: 'video_references_list',
      description: '查看当前项目「⭐ 对标学习库」中已拆解保存的爆款视频与骨架标签，方便用户挑一条直接套壳重构。',
      parameters: {
        platform: { type: 'string', description: '可选平台过滤（B站 / 抖音 / 小红书）' },
        keyword: { type: 'string', description: '可选关键词搜索' },
        limit: { type: 'integer', description: '返回条数上限（默认 10）' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJson,
      },
      async execute(args, exec) {
        const { projectId } = resolveSessionContext(args, exec)
        const limit = Math.min(25, Math.max(1, Number(args.limit || 10)))
        const rows = await backendRequest(
          'GET',
          `/api/projects/${encodeURIComponent(projectId)}/video-references`,
          {
            query: {
              platform: args.platform || undefined,
              keyword: args.keyword || undefined,
              limit,
            },
            signal: exec.signal,
          },
        )
        const list = Array.isArray(rows) ? rows : []
        return {
          total: list.length,
          items: list.slice(0, limit).map((r) => ({
            reference_id: r.id,
            title: r.title,
            platform: r.platform,
            author_name: r.author_name,
            duration_text: r.duration_text,
            hook_0_3s: r.style_analysis?.hook_0_3s?.summary || '',
            formula: r.style_analysis?.reusable_skeleton_formula || '',
            style_tags: r.style_analysis?.style_tags || [],
            url: r.url,
          })),
        }
      },
    }),
  )

  // 3. video_reference_get: 读取某条对标视频完整逐字稿与骨架
  ctx.tools.register(
    defineTool({
      name: 'video_reference_get',
      description: '按 reference_id 读取某条已拆解对标视频的完整口播逐字稿、0~3秒钩子、时间轴骨架、镜头节奏、口播语气与高赞热评。',
      parameters: {
        reference_id: { type: 'string', required: true, description: '对标视频 ID（如 vref_xxx）' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJson,
      },
      async execute(args, exec) {
        const { projectId } = resolveSessionContext(args, exec)
        const ref = await backendRequest(
          'GET',
          `/api/projects/${encodeURIComponent(projectId)}/video-references/${encodeURIComponent(String(args.reference_id))}`,
          { signal: exec.signal },
        )
        return {
          reference_id: ref.id,
          title: ref.title,
          platform: ref.platform,
          author_name: ref.author_name,
          duration_text: ref.duration_text,
          url: ref.url,
          transcript_source: ref.transcript?.source_label || '',
          transcript_text: String(ref.transcript?.text || '').slice(0, 2400),
          hot_comments: (ref.transcript?.hot_comments || []).slice(0, 5),
          style_analysis: ref.style_analysis,
        }
      },
    }),
  )

  // 4. video_reference_add_to_canvas: 一键把对标视频作为 source 节点放入画布并自动连线
  ctx.tools.register(
    defineTool({
      name: 'video_reference_add_to_canvas',
      description:
        '把对标学习库里的某条视频作为「对标节点 (source)」放入当前画布（若当前会话无画布则自动新建画布），并自动连线至策略节点，便于后续沿连线套壳重构全新原创分镜。',
      parameters: {
        reference_id: { type: 'string', required: true, description: '对标视频 ID（如 vref_xxx）' },
        graph_id: { type: 'string', description: '目标画布 ID；省略时使用当前会话绑定画布，未绑定则新建画布' },
        platform: {
          type: 'string',
          enum: ['douyin', 'xiaohongshu', 'bilibili'],
          description: '新建画布时的目标发布平台（默认继承当前会话平台）',
        },
        canvas_title: { type: 'string', description: '可选：新建画布的标题' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJson,
      },
      async execute(args, exec) {
        const { sessionId, projectId, graphId, binding } = resolveSessionContext(args, exec)
        const res = await backendRequest(
          'POST',
          `/api/projects/${encodeURIComponent(projectId)}/video-references/${encodeURIComponent(String(args.reference_id))}/to-canvas`,
          {
            body: {
              graph_id: graphId || null,
              platform: args.platform || binding.platform || 'douyin',
              canvas_title: args.canvas_title || null,
              account_id: binding.accountId || null,
              actor: 'ai',
            },
            signal: exec.signal,
          },
        )
        if (sessionId && res?.id && !graphId) {
          setSessionBinding(sessionId, { graphId: res.id, platform: res.platform || binding.platform })
        }
        return {
          ok: true,
          graph_id: res.id,
          version: res.version,
          attached_node_id: res.attached_node_id,
          title: res.title,
          node_count: Array.isArray(res.nodes) ? res.nodes.length : 0,
        }
      },
    }),
  )
}
