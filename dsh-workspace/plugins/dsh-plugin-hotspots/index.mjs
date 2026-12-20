import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { backendRequest } from '../../lib/backend-client.mjs'
import { getSessionBinding } from '../../lib/session-meta.mjs'

export const name = 'dsh-plugin-hotspots'
export const inject = ['tools']

function renderJson(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

export function apply(ctx) {
  ctx.tools.register(
    defineTool({
      name: 'hotspots_search',
      description: '检索当前项目已入库的多平台真实热点条目，按平台、关键词或低粉爆款筛选，返回标题、一句话摘要、封面、低粉爆款标识与热评，方便聊选题时引用真实热点。',
      parameters: {
        platform: { type: 'string', description: '可选平台过滤，如 抖音 / B站 / 知乎 / 微博 / 百度' },
        keyword: { type: 'string', description: '可选关键词过滤' },
        low_follower_only: { type: 'boolean', description: '是否仅返回素人/低粉爆款热点' },
        limit: { type: 'integer', description: '返回条数上限（默认 10，最大 25）' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJson,
      },
      async execute(args, exec) {
        const sessionId = exec?.agent?.id ? String(exec.agent.id) : ''
        const binding = getSessionBinding(sessionId)
        const projectId = String(args.project_id || binding.projectId || '').trim()
        if (!projectId) {
          throw new ToolArgsError(['缺少 project_id（当前会话尚未绑定项目）'])
        }
        const limit = Math.min(25, Math.max(1, Number(args.limit || 10)))
        const rows = await backendRequest('GET', `/api/projects/${encodeURIComponent(projectId)}/radar/signals`, {
          query: {
            platform: args.platform || undefined,
            keyword: args.keyword || undefined,
            low_follower_only: args.low_follower_only ? 'true' : undefined,
            limit,
          },
          signal: exec.signal,
        })
        const items = Array.isArray(rows) ? rows : rows?.items || []
        return {
          total: items.length,
          items: items.slice(0, limit).map((item) => ({
            id: item.id,
            platform: item.platform,
            source_board: item.source_board,
            title: item.raw_title,
            summary_one_liner: item.summary_one_liner || '',
            excerpt: String(item.clean_excerpt || item.raw_excerpt || '').slice(0, 220),
            cover_url: item.cover_url || '',
            low_follower_hit: Boolean(item.low_follower_hit),
            engagement_ratio: item.engagement_ratio ?? null,
            top_comment: Array.isArray(item.hot_comments) && item.hot_comments[0] ? item.hot_comments[0].text : '',
            rank: item.rank,
            metric: item.metric_raw_text || item.metric_value || '',
            url: item.canonical_url || '',
          })),
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'hotspots_get_detail',
      description: '按 signal_id 读取单条热点的完整正文摘录、来源链接与可用评论摘要。',
      parameters: {
        signal_id: { type: 'string', required: true, description: '热点条目 ID（如 sig_xxx）' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJson,
      },
      async execute(args, exec) {
        const sessionId = exec?.agent?.id ? String(exec.agent.id) : ''
        const binding = getSessionBinding(sessionId)
        const projectId = String(args.project_id || binding.projectId || '').trim()
        if (!projectId) {
          throw new ToolArgsError(['缺少 project_id（当前会话尚未绑定项目）'])
        }
        try {
          const found = await backendRequest(
            'GET',
            `/api/projects/${encodeURIComponent(projectId)}/radar/signals/${encodeURIComponent(String(args.signal_id))}`,
            { signal: exec.signal },
          )
          return {
            found: true,
            signal: {
              id: found.id,
              platform: found.platform,
              source_board: found.source_board,
              title: found.raw_title,
              summary_one_liner: found.summary_one_liner || '',
              excerpt: found.clean_excerpt || found.raw_excerpt || '',
              cover_url: found.cover_url || '',
              hot_comments: found.hot_comments || [],
              low_follower_hit: Boolean(found.low_follower_hit),
              engagement_ratio: found.engagement_ratio ?? null,
              angles: found.angles || [],
              rank: found.rank,
              metric: found.metric_raw_text || found.metric_value || '',
              url: found.canonical_url || '',
              observed_at: found.observed_at,
            },
          }
        } catch {
          return { found: false, signal_id: args.signal_id, message: '未找到该热点条目' }
        }
      },
    }),
  )
}
