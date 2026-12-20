import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { backendRequest } from '../../lib/backend-client.mjs'
import { getSessionBinding, setSessionBinding } from '../../lib/session-meta.mjs'

export const name = 'dsh-plugin-canvas-tools'
export const inject = ['tools']

function resolveIds(args, exec, { requireGraph = true } = {}) {
  const sessionId = exec?.agent?.id ? String(exec.agent.id) : ''
  const binding = getSessionBinding(sessionId)
  const projectId = String(args.project_id || binding.projectId || '').trim()
  const graphId = String(args.graph_id || binding.graphId || '').trim()
  if (!projectId) {
    throw new ToolArgsError(['缺少 project_id（当前会话尚未绑定项目）'])
  }
  if (requireGraph && !graphId) {
    throw new ToolArgsError(['缺少 graph_id（当前会话尚未绑定画布，请先创建或打开画布）'])
  }
  return { sessionId, projectId, graphId, binding }
}

function renderJsonText(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

export function apply(ctx) {
  // 1. canvas_get_graph: 读取画布全部节点、连线与每个节点的 upstream_context 上游引用链
  ctx.tools.register(
    defineTool({
      name: 'canvas_get_graph',
      description:
        '读取当前画布的全部节点、连线与每个节点的上游连线引用链（upstream_context）。在生成、改写或扩展任何镜头前，务必先调用本工具了解上游参考素材、策略和已有镜头。',
      parameters: {
        graph_id: { type: 'string', description: '画布 ID；省略时自动使用当前会话绑定的画布' },
        project_id: { type: 'string', description: '项目 ID；省略时自动使用当前会话绑定的项目' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJsonText,
      },
      async execute(args, exec) {
        const { projectId, graphId } = resolveIds(args, exec, { requireGraph: true })
        return await backendRequest('GET', `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(graphId)}`, {
          query: { include_upstream: 'true' },
          signal: exec.signal,
        })
      },
    }),
  )

  // 2. canvas_create_storyboard: 一次性生成「平台策略节点 → 镜头1 → 镜头2 → ...」并自动连线
  ctx.tools.register(
    defineTool({
      name: 'canvas_create_storyboard',
      description:
        '在画布上一次性生成完整的「平台策略节点 → 镜头1 → 镜头2 → ...」标准分镜节点图并自动连线（自动保留已有 source 参考节点并连线至 strategy）。',
      parameters: {
        graph_id: { type: 'string', description: '画布 ID；省略时使用当前会话绑定的画布，若未绑定会自动在当前项目新建画布' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定的项目' },
        platform: {
          type: 'string',
          enum: ['douyin', 'xiaohongshu', 'bilibili'],
          required: true,
          description: '目标发布平台：douyin / xiaohongshu / bilibili',
        },
        title: { type: 'string', required: true, description: '本期作品/画布标题' },
        strategy: {
          type: 'object',
          required: true,
          additionalProperties: true,
          description: '平台策略节点字段',
          properties: {
            targetAudience: { type: 'string', description: '目标观众画像' },
            coreMessage: { type: 'string', description: '一句话核心观点/爽点' },
            recommendedDuration: { type: 'string', description: '建议时长或图文规格，如 45秒 / 6图卡 / 3分钟' },
            algorithmFocus: {
              type: 'array',
              items: { type: 'string' },
              description: '平台推流核心指标侧重，如 ["前3秒留存", "完播率", "评论互动"]',
            },
            formatName: { type: 'string', description: '表达形式名，如 反差实景口播 / 算账对比 / 滑卡避坑清单' },
          },
        },
        shots: {
          type: 'array',
          required: true,
          description: '分镜镜头列表（至少 4 个镜头，涵盖 hook -> setup -> proof/climax -> cta）',
          items: {
            type: 'object',
            additionalProperties: true,
            properties: {
              shotIndex: { type: 'integer', description: '镜号，从 1 开始' },
              role: {
                type: 'string',
                enum: ['hook', 'setup', 'proof', 'climax', 'cta'],
                description: '镜头叙事角色',
              },
              durationSec: { type: 'integer', description: '镜头时长（秒）' },
              camera: { type: 'string', description: '画面景别、主体动作与道具' },
              spoken: { type: 'string', description: '自然口播台词（短句，可直接照念）' },
              screenText: { type: 'string', description: '屏幕大字/花字提示' },
              tips: { type: 'string', description: '拍摄或表演节奏提醒' },
            },
          },
        },
        preserve_sources: { type: 'boolean', description: '是否保留画布已有的 source/note 节点并自动连线（默认 true）' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJsonText,
      },
      async execute(args, exec) {
        const { sessionId, projectId, binding } = resolveIds(args, exec, { requireGraph: false })
        let graphId = String(args.graph_id || binding.graphId || '').trim()

        if (!graphId) {
          const created = await backendRequest('POST', `/api/projects/${encodeURIComponent(projectId)}/canvases`, {
            body: {
              title: args.title || '未命名创作画布',
              platform: args.platform || binding.platform || 'douyin',
              account_id: binding.accountId || null,
              dsh_session_id: sessionId,
            },
            signal: exec.signal,
          })
          graphId = created.id
          if (sessionId) {
            setSessionBinding(sessionId, { graphId, platform: args.platform || binding.platform })
          }
        }

        if (!Array.isArray(args.shots) || args.shots.length === 0) {
          throw new ToolArgsError(['shots 不能为空，请至少提供 4 个分镜镜头'])
        }

        const updated = await backendRequest(
          'POST',
          `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(graphId)}/storyboard`,
          {
            body: {
              platform: args.platform,
              title: args.title,
              strategy: args.strategy || {},
              shots: args.shots,
              preserve_sources: args.preserve_sources !== false,
              actor: 'ai',
            },
            signal: exec.signal,
          },
        )

        return {
          ok: true,
          graph_id: updated.id,
          version: updated.version,
          platform: updated.platform,
          title: updated.title,
          node_count: Array.isArray(updated.nodes) ? updated.nodes.length : 0,
          edge_count: Array.isArray(updated.edges) ? updated.edges.length : 0,
          changed_node_ids: updated.changed_node_ids || [],
        }
      },
    }),
  )

  // 3. canvas_update_node: 精准修改某一节点的数据字段
  ctx.tools.register(
    defineTool({
      name: 'canvas_update_node',
      description: '精准局部修改画布中指定节点的字段（如修改某一镜的 camera/spoken/screenText/durationSec/tips，或更新 strategy 节点）。',
      parameters: {
        graph_id: { type: 'string', description: '画布 ID；省略时使用当前会话绑定画布' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
        node_id: { type: 'string', required: true, description: '要修改的目标节点 ID' },
        patch: {
          type: 'object',
          required: true,
          additionalProperties: true,
          description: '需要局部更新的 data 字段键值对',
        },
      },
      output: {
        schema: { type: 'json' },
        render: renderJsonText,
      },
      async execute(args, exec) {
        const { projectId, graphId } = resolveIds(args, exec, { requireGraph: true })
        const updated = await backendRequest(
          'PATCH',
          `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(graphId)}/nodes/${encodeURIComponent(args.node_id)}`,
          {
            body: { patch: args.patch, actor: 'ai' },
            signal: exec.signal,
          },
        )
        return {
          ok: true,
          graph_id: updated.id,
          version: updated.version,
          updated_node_id: args.node_id,
        }
      },
    }),
  )

  // 4. canvas_add_branch: 从任意镜头拉出 AB 对比分支节点并连线
  ctx.tools.register(
    defineTool({
      name: 'canvas_add_branch',
      description: '从画布上任意已有节点（通常是第 1 镜或高潮镜）拉出一个 AB 对比分支节点并自动连线，方便创作者对比不同拍法。',
      parameters: {
        graph_id: { type: 'string', description: '画布 ID；省略时使用当前会话绑定画布' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
        from_node_id: { type: 'string', required: true, description: '分支起点节点 ID' },
        branch_label: { type: 'string', required: true, description: '分支标签，如 "方案B：反差开场"' },
        shot_data: {
          type: 'object',
          required: true,
          additionalProperties: true,
          description: '新分支镜头的内容（role, durationSec, camera, spoken, screenText, tips）',
        },
      },
      output: {
        schema: { type: 'json' },
        render: renderJsonText,
      },
      async execute(args, exec) {
        const { projectId, graphId } = resolveIds(args, exec, { requireGraph: true })
        const updated = await backendRequest(
          'POST',
          `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(graphId)}/nodes/${encodeURIComponent(args.from_node_id)}/branch`,
          {
            body: {
              branch_label: args.branch_label,
              shot_data: args.shot_data || {},
              actor: 'ai',
            },
            signal: exec.signal,
          },
        )
        return {
          ok: true,
          graph_id: updated.id,
          version: updated.version,
          created_node: updated.created_node,
        }
      },
    }),
  )

  // 5. canvas_delete_node: 删除冗余节点并自动修复连线
  ctx.tools.register(
    defineTool({
      name: 'canvas_delete_node',
      description: '删除画布中的冗余节点，并自动修补前后连线以保持分镜链条不断裂。',
      parameters: {
        graph_id: { type: 'string', description: '画布 ID；省略时使用当前会话绑定画布' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
        node_id: { type: 'string', required: true, description: '要删除的节点 ID' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJsonText,
      },
      async execute(args, exec) {
        const { projectId, graphId } = resolveIds(args, exec, { requireGraph: true })
        const updated = await backendRequest(
          'DELETE',
          `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(graphId)}/nodes/${encodeURIComponent(args.node_id)}`,
          {
            query: { repair_edges: 'true', actor: 'ai' },
            signal: exec.signal,
          },
        )
        return {
          ok: true,
          graph_id: updated.id,
          version: updated.version,
          deleted_node_id: args.node_id,
          repaired_target_ids: updated.repaired_target_ids || [],
        }
      },
    }),
  )

  // 6. script_compliance_check: 扫描全画布广告法极限词与平台限流违禁词
  ctx.tools.register(
    defineTool({
      name: 'script_compliance_check',
      description:
        '扫描整张画布的口播台词、屏幕大字与策略描述，精准标记广告法极限词、站外导流限流词与平台违禁词，并返回逐词合规替换建议。',
      parameters: {
        graph_id: { type: 'string', description: '画布 ID；省略时使用当前会话绑定画布' },
        project_id: { type: 'string', description: '项目 ID；省略时使用当前会话绑定项目' },
      },
      output: {
        schema: { type: 'json' },
        render: renderJsonText,
      },
      async execute(args, exec) {
        const { projectId, graphId } = resolveIds(args, exec, { requireGraph: true })
        return await backendRequest(
          'POST',
          `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(graphId)}/compliance-check`,
          { signal: exec.signal },
        )
      },
    }),
  )
}
