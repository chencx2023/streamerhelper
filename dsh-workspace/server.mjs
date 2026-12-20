import fs from 'node:fs'
import path from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import * as timerPlugin from '@deepseek-ai/cordis-plugin-timer'
import * as llmPlugin from '@deepseek-ai/dsh-llm'
import * as deepseekExtensionsPlugin from '@deepseek-ai/dsh-deepseek-llm-api-extensions'
import * as deepseekAuthPlugin from '@deepseek-ai/dsh-deepseek-auth'
import * as deepseekApiKeyPlugin from '@deepseek-ai/dsh-llm-deepseek-api-key'
import * as sessionStorePlugin from '@deepseek-ai/dsh-session-store'
import * as sessionLogDeepseekPlugin from '@deepseek-ai/dsh-session-log-deepseek'
import * as sessionPersistenceJsonlPlugin from '@deepseek-ai/dsh-session-persistence-jsonl'
import * as sessionDataPersistedPlugin from '@deepseek-ai/dsh-session-data-persisted'
import * as sessionProjectionPlugin from '@deepseek-ai/dsh-session-projection'
import * as sessionCheckpointPlugin from '@deepseek-ai/dsh-session-checkpoint-policy'
import * as workingDirectoryPlugin from '@deepseek-ai/dsh-working-directory'
import * as sandboxLocalPlugin from '@deepseek-ai/dsh-sandbox-local'
import * as sandboxPolicyPlugin from '@deepseek-ai/dsh-sandbox-policy'
import * as fsLocalPlugin from '@deepseek-ai/dsh-fs-local'
import * as attachmentLocalPlugin from '@deepseek-ai/dsh-attachment-local'
import * as systemPromptPlugin from '@deepseek-ai/dsh-system-prompt'
import * as toolsPlugin from '@deepseek-ai/dsh-tools'
import * as toolRegistryNativePlugin from '@deepseek-ai/dsh-tool-registry-native'
import * as skillPlugin from '@deepseek-ai/dsh-skill'
import * as skillFsPlugin from '@deepseek-ai/dsh-skill-filesystem'
import * as toolSkillPlugin from '@deepseek-ai/dsh-tool-skill'
import * as tokenMeterPlugin from '@deepseek-ai/dsh-token-meter'
import * as compactionBasicPlugin from '@deepseek-ai/dsh-compaction-basic'
import * as llmRetryPlugin from '@deepseek-ai/dsh-llm-retry'
import * as jobsLocalPlugin from '@deepseek-ai/dsh-jobs-local'
import * as agentPlugin from '@deepseek-ai/dsh-agent'
import * as agentLoopPlugin from '@deepseek-ai/dsh-agent-loop'

import * as vaultCredentialsPlugin from './plugins/dsh-plugin-vault-credentials/index.mjs'
import * as canvasToolsPlugin from './plugins/dsh-plugin-canvas-tools/index.mjs'
import * as creatorMemoryPlugin from './plugins/dsh-plugin-creator-memory/index.mjs'
import * as hotspotsPlugin from './plugins/dsh-plugin-hotspots/index.mjs'
import * as videoReferencePlugin from './plugins/dsh-plugin-video-reference/index.mjs'
import * as httpBridgePlugin from './plugins/dsh-plugin-http-bridge/index.mjs'
import { readVaultConfig, WORKSPACE_ROOT } from './lib/vault.mjs'

const CORE_SYSTEM_PROMPT = `你是「爆点内核工坊 KernelStudio V3」的创作者 AI 副驾驶。
核心原则：
1. 用大白话、短句陪创作者把模糊灵感落地成能开拍的分镜画布，绝不甩长篇文字墙，绝不说官僚/AI黑话（严禁：赋能、抓手、底层逻辑闭环、家人们谁懂啊、在这个快节奏的时代、总而言之）。
2. 你拥有 5 个专业创作技能（idea-clarifier、platform-strategy、storyboard-director、style-imitation、compliance-and-review），按当前对话阶段主动调用 \`skill\` 工具加载对应技能规范并严格遵守。
3. 当用户只给出一句模糊想法时，先按 \`idea-clarifier\` 只反问 1~2 个最关键的问题并给出 2~3 个接地气切入角度；一旦用户确认方向和平台，立刻按 \`platform-strategy\` 与 \`storyboard-director\` 直接调用 \`canvas_create_storyboard\` 等工具把节点写进画布，不要只在聊天框吐大段纯文本脚本。
4. 改写或扩展画布节点前，先调用 \`canvas_get_graph\` 沿连线读取上游 \`upstream_context\` 参考节点。
5. 当用户粘贴 B站/抖音/小红书视频链接或想「提文案/拆爆款骨架/套壳重构」时，主动按 \`style-imitation\` 调用 \`video_extract_and_analyze\`（或读取 \`video_reference_get\`），再用 \`video_reference_add_to_canvas\` + \`canvas_create_storyboard\` 把原创套壳分镜直接写入画布。
6. 如果用户随口提到个人风格、身份或拍摄限制（如不想露脸、语速快、面向学生），顺手调用 \`creator_remember_preference\` 静默记住。`

const CATALOG_MODELS = [
  {
    id: 'deepseek-chat',
    name: 'DeepSeek-Chat',
    contextWindow: 128000,
    maxTokens: 8192,
    inputModalities: ['text'],
  },
  {
    id: 'deepseek-flash',
    name: 'DeepSeek-Flash',
    contextWindow: 128000,
    maxTokens: 8192,
    inputModalities: ['text'],
  },
  {
    id: 'deepseek-reasoner',
    name: 'DeepSeek-Reasoner',
    contextWindow: 128000,
    maxTokens: 8192,
    inputModalities: ['text'],
  },
]

function unwrap(mod) {
  if (typeof mod === 'function' || typeof mod?.apply === 'function') return mod
  if (mod?.default && (typeof mod.default === 'function' || typeof mod.default?.apply === 'function')) {
    return mod.default
  }
  return mod
}

async function main() {
  const dshHome = path.resolve(process.env.DSH_HOME || path.join(WORKSPACE_ROOT, '.dsh-home'))
  const sessionsRoot = path.join(dshHome, 'sessions')
  const skillsDir = path.join(WORKSPACE_ROOT, 'skills')
  fs.mkdirSync(sessionsRoot, { recursive: true })
  process.env.DSH_HOME = dshHome

  const vault = readVaultConfig()
  const ctx = new Context()

  // Core DSH services & Cordis plugin tree
  ctx.plugin(unwrap(timerPlugin))
  ctx.plugin(unwrap(vaultCredentialsPlugin))
  ctx.plugin(unwrap(llmPlugin))
  ctx.plugin(unwrap(deepseekExtensionsPlugin))
  ctx.plugin(unwrap(deepseekAuthPlugin))
  ctx.plugin(unwrap(deepseekApiKeyPlugin), {
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    baseURL: vault.messagesBaseUrl,
    thinking: 'disabled',
    reasoningEffort: 'off',
    maxTokens: 8192,
    defaultContextWindow: 128000,
    models: CATALOG_MODELS,
  })

  ctx.plugin(unwrap(sessionStorePlugin))
  ctx.plugin(unwrap(sessionLogDeepseekPlugin))
  ctx.plugin(unwrap(sessionPersistenceJsonlPlugin), {
    root: sessionsRoot,
    compression: 'none',
  })
  ctx.plugin(unwrap(sessionDataPersistedPlugin))
  ctx.plugin(unwrap(sessionProjectionPlugin))
  ctx.plugin(unwrap(sessionCheckpointPlugin))

  ctx.plugin(unwrap(sandboxLocalPlugin))
  ctx.plugin(unwrap(sandboxPolicyPlugin), {
    mode: 'danger-full-access',
    workspaceRoot: WORKSPACE_ROOT,
  })
  ctx.plugin(unwrap(fsLocalPlugin))
  ctx.plugin(unwrap(attachmentLocalPlugin))
  ctx.plugin(unwrap(workingDirectoryPlugin))

  ctx.plugin(unwrap(systemPromptPlugin), {
    includeHarnessIdentity: false,
    includeRuntimeContext: false,
    personaPrefix: CORE_SYSTEM_PROMPT,
  })
  ctx.plugin(unwrap(toolsPlugin))
  ctx.plugin(unwrap(toolRegistryNativePlugin))

  ctx.plugin(unwrap(skillPlugin))
  ctx.plugin(unwrap(skillFsPlugin), {
    includeDefaultRoots: false,
    dshHome,
    customSkillDirs: [skillsDir],
    watch: true,
  })
  ctx.plugin(unwrap(toolSkillPlugin), {
    excludedSkills: ['diagnose-windows-sandbox-acl'],
  })

  ctx.plugin(unwrap(tokenMeterPlugin))
  ctx.plugin(unwrap(compactionBasicPlugin))
  ctx.plugin(unwrap(llmRetryPlugin))
  ctx.plugin(unwrap(jobsLocalPlugin))
  ctx.plugin(unwrap(agentPlugin))
  ctx.plugin(unwrap(agentLoopPlugin))

  // KernelStudio V3 custom plugins
  ctx.plugin(unwrap(canvasToolsPlugin))
  ctx.plugin(unwrap(creatorMemoryPlugin))
  ctx.plugin(unwrap(hotspotsPlugin))
  ctx.plugin(unwrap(videoReferencePlugin))
  ctx.plugin(unwrap(httpBridgePlugin), {
    host: process.env.DSH_HOST || '127.0.0.1',
    port: Number(process.env.DSH_PORT || 3080),
  })

  await Promise.resolve()

  const shutdown = async () => {
    try {
      await ctx.fiber.dispose()
    } finally {
      process.exit(0)
    }
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((err) => {
  process.stderr.write(`[KernelStudio DSH] Fatal startup error: ${err?.stack || err}\n`)
  process.exit(1)
})
