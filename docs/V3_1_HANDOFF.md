# StreamerHelper V3.1 · M1 开发交接

> 本页记录初版。当前体验见 [M1.1 交接与验收](v3_1/M1_1_HANDOFF.md)。新版开场可先展示饭后水槽，现场从备菜开始拍。

2026-12-21 · KernelStudio · `chencx2023/streamerhelper` · `main` · 基线 `fd17964cbc3a1226e736db50d4e5995cbb2a7d49`

[打开本机示例](http://127.0.0.1:3101/) 后可以从五个入口进入同一套选题工坊，确认后看本机只读分镜。**交付止于 S0 和 S1。** 全部数据留在当前浏览器，未新建业务表、工作卡或画布，未接入真实采集或模型。

## 先走一遍下班带饭

1. 在「下班带饭」账号输入 **想拍点下班带饭的东西**，或点右侧助手的「填入示例想法」。默认 45 分钟、只拍手、手机和电饭锅。点「生成选题」直接进工坊。
2. 45 分钟时，标题为「一锅焖饭，真的只洗一个锅？」。先拍水槽，再回看备菜、焖饭和清洗，件数和用时留待实拍。
3. 点「10 分钟」查看差异，点「应用变化」。标题改为「焖饭还没开始，我已经用了几件厨具？」。俯拍案板，只数备菜用具。点「就拍这条」看到三个镜头，依次为摆放、切配、清点。
4. 返回选题，点「撤销」回到原方案。用「自己改」修改第一镜或标题再切时间。锁定项默认保留，冲突时可明确替换，或取消预览后手改。刷新、重选及切换账号后都能从「最近选题」回到已保存草稿。

## 其余四种起点

| 入口 | 操作与观察 |
| --- | --- |
| A 没想法 | 首页选今日首选、省事备选或小实验。切换左下角账号到「新手日记」，可以选现有材料，也可以跳过。窄屏从左上角打开导航。 |
| B 看到热点 | [广场](http://127.0.0.1:3101/discover)按平台、需求或收藏筛选，跳过可撤销或在「已跳过」恢复。进入[焖饭详情](http://127.0.0.1:3101/discover/signal/one-pot)，看示例原文和追问，展开解读，选「清洗成本」或自写角度。工坊展开「来源与完整依据」可回看原始出处。抽屉收纳样本没有评论。 |
| C 看到爆款 | 首页粘贴视频链接，或打开[视频拆解](http://127.0.0.1:3101/discover?tab=imitate)填入示例链接。选「模拟提取字幕」后取舍开场与转折，另填自己的主题。选「模拟无字幕」可重试、手贴原文或只用自己的材料。没有实际访问视频。 |
| E 已发布 | 「下班带饭」首页点[从上期续拍](http://127.0.0.1:3101/?from=review)，展开上期实发版。评论样本引用「换厨房剪能少洗一件吗？」。选择「仅有播放量」则标为自己的新假设，填问题和单一变量，或留空测试厨房剪。两条路径各保留上期作品 ID。 |

## 运行和复测

本机已有 Node 24.14.0、npm 11.9.0、前端依赖和本地 Chromium。已在用的 3000、8000、3080 三个服务保留。示例使用独立的 3101 和 `.next-example`。同一构建目录的开发与生产进程请分开运行。当前实例在运行时，直接打开上述链接即可。

开发时在 PowerShell 运行以下命令。

```powershell
Set-Location D:\streamerhelper\frontend
$env:NEXT_PUBLIC_V31_EXAMPLE = '1'
npm.cmd run dev -- -p 3101
```

重新生成生产预览前先停止自己的示例进程。在同一终端执行下列命令，已经构建的版本可跳过前三个 npm 命令。

```powershell
Set-Location D:\streamerhelper\frontend
$env:NEXT_PUBLIC_V31_EXAMPLE = '1'
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
node.exe .\node_modules\next\dist\bin\next start -H 127.0.0.1 -p 3101
```

另开 PowerShell 执行验收。可选的 `V31_CAPTURE=1` 会刷新本页关联的 24 张截图，常规测试可以省略。

```powershell
Set-Location D:\streamerhelper\frontend
$env:E2E_BASE_URL = 'http://127.0.0.1:3101'
$env:V31_CAPTURE = '1'
npm.cmd run test:e2e -- v31-prototype.spec.ts
```

示例开关在 Next.js 构建阶段生效。新终端默认关闭，或在当前终端用 `Remove-Item Env:NEXT_PUBLIC_V31_EXAMPLE` 后重新启动对应的 V3 版本。关闭开关恢复原来的页面及真实初始化，默认使用 `.next`。本轮没有运行会自动迁移数据库的根目录启动脚本。

## 画面核验

| 页面 | 1440×900 浅色 | 1440×900 深色 | 390×844 浅色 | 390×844 深色 |
| --- | --- | --- | --- | --- |
| 首页 | [查看](v3_1/screenshots/1440-light-home.png) | [查看](v3_1/screenshots/1440-dark-home.png) | [查看](v3_1/screenshots/390-light-home.png) | [查看](v3_1/screenshots/390-dark-home.png) |
| 灵感广场 | [查看](v3_1/screenshots/1440-light-discover.png) | [查看](v3_1/screenshots/1440-dark-discover.png) | [查看](v3_1/screenshots/390-light-discover.png) | [查看](v3_1/screenshots/390-dark-discover.png) |
| 爆点详情 | [查看](v3_1/screenshots/1440-light-detail.png) | [查看](v3_1/screenshots/1440-dark-detail.png) | [查看](v3_1/screenshots/390-light-detail.png) | [查看](v3_1/screenshots/390-dark-detail.png) |
| 45 分钟工坊 | [查看](v3_1/screenshots/1440-light-workshop.png) | [查看](v3_1/screenshots/1440-dark-workshop.png) | [查看](v3_1/screenshots/390-light-workshop.png) | [查看](v3_1/screenshots/390-dark-workshop.png) |
| 10 分钟工坊 | [查看](v3_1/screenshots/1440-light-prep.png) | [查看](v3_1/screenshots/1440-dark-prep.png) | [查看](v3_1/screenshots/390-light-prep.png) | [查看](v3_1/screenshots/390-dark-prep.png) |
| 只读分镜 | [查看](v3_1/screenshots/1440-light-shots.png) | [查看](v3_1/screenshots/1440-dark-shots.png) | [查看](v3_1/screenshots/390-light-shots.png) | [查看](v3_1/screenshots/390-dark-shots.png) |

## 代码与数据边界

前端文件位置相对于 `frontend/src/`。

| 文件 | 作用 |
| --- | --- |
| `app/layout.tsx`、`components/AppShell.tsx`、`components/v31/Navigation.tsx`、`app/v31.css` | 沿用 V3 的三栏、折叠菜单、主题和窄屏导航。示例显示最近选题、账号、重置和本地助手。 |
| `components/WorkspaceContext.tsx`、`CopilotContext.tsx`、`v3/AiCopilotSidebar.tsx`、`lib/api.ts`、`middleware.ts` | 启动前分流，示例禁用业务请求和助手发送。示例服务器拦截 API，访问画布等旧页面跳回首页。 |
| `app/page.tsx`、`components/v31/Home.tsx` | 一句话、视频识别、今日简报、拍摄条件和上期复盘。 |
| `app/discover/page.tsx`、`app/discover/[kind]/[id]/page.tsx`、`components/v31/Discover.tsx`、`Reference.tsx` | 广场、详情抽屉、片段取舍。复用 `v3/HotspotDetailModal.tsx` 的评论展示、`v3/VideoImitationWorkbench.tsx` 入口与时间格式。 |
| `app/topics/[id]/page.tsx`、`components/v31/Workshop.tsx`、`UI.tsx` | 单一工坊、逐字段手改、来源、变更对比、冲突提示与分镜。两组本地生成的示意图在 `frontend/public/v31/`，仅作取景参考。 |
| `components/v31/ExampleContext.tsx`、`lib/v31/{types,local,planner,samples,signals}.ts` | 绑定账号、版本和本地适配器，分离样本与规则。参考 [TopicDraft 字段](contracts/v3_1/README.md)和 [JSON](contracts/v3_1/idea.json)。 |
| `frontend/next.config.mjs`、`frontend/tsconfig.json`、`.gitignore` | 示例构建与默认服务分目录。测试在 `frontend/e2e/v31-prototype.spec.ts`。 |

- 存储键使用 `ks:v31-local:<account>:draft:<id>`，另存账号偏好、原始输入、视频片段选择、筛选、滚动位置和收藏。账号切换会重建助手和示例状态树。重置会清除本机两个示例账号的数据，保留 V3 主题与其他命名空间。
- `read / save / preview / confirm` 在 S1 由同步本地适配器提供。保存校验预期版本，撤销保留最近 20 次历史，重新采用旧内容也递增版本。预览变化在采用前不写正文。确认只标记 `previewed` 并展示已选镜头，`confirmation` 仍为空。同版本重复打开不会重复写。刷新回到可编辑的选题页，点一次可重看分镜。
- 线索、作者、时间、热度、播放量、字幕、评论和实发版均为隔离样本。用户手贴的链接和文字只在本地留存。没有后台同步、真实字幕提取或模型推理。规则只覆盖可识别的题材和约束，开放主题采用可编辑的通用步骤，不能核验真实素材是否存在。多标签页版本检查不能替代服务端原子事务。
- 正式版的 `topic_drafts` 仅为契约规划。立项后制作正文唯一实时编辑源是 `CanvasGraph`，`ProductionDraft` 与 `DraftVersion` 在导出或发布时生成只读快照。S1 不修改现有 V2 行为。

## S0 核对记录

原有前端经同源 `/api` 代理到 FastAPI。下表是代码追踪记录，未执行这些真实写入。项目接口省略前缀 `/api/projects/{project_id}`。

| 旧动作 | API、服务和持久化影响 | 原有相关测试 |
| --- | --- | --- |
| 首页输入、热点直接开拍 | `CopilotContext.sendMessage` 在 `openCanvas` 且无图时先 POST `/canvases`，再走流式聊天。热点来自 `/radar/signals` 和 `raw_signal_records`，引用可转 source 节点。`routers/canvases.py`、`services/canvas.py` 使用 `canvas_graphs`。 | `test_canvas_and_dsh_bridge.py`、`test_hotspot_enrichment_v3.py`、`canvas-v3.spec.ts` |
| DSH 分镜工具 | `dsh-workspace/plugins/dsh-plugin-canvas-tools/index.mjs` 缺失 graphId 会先 POST `/canvases`，绑定会话后写 `/canvases/{id}/storyboard`。因此仅隐藏开拍按钮无法阻止建图。 | `test_canvas_and_dsh_bridge.py`、`v3-full-journey.spec.ts` |
| 参考视频 | `VideoImitationWorkbench` 走 `/video-references/{id}/to-canvas`，由 `routers/videos.py` 和 `services/video_analyzer.py` 将 `video_references` 接到画布。 | `test_video_and_calendar_v3.py` |
| 日历续作 | `calendar/page.tsx` 调用 `/review/{publish_id}/next-canvas`，`services/kanban.py` 从 `publish_records` 建图并可新建 `kanban_items`。旧路径会把建议放进 hotComments，示例单独区分评论与假设。 | `test_video_and_calendar_v3.py`、`v3-full-journey.spec.ts` |
| V2 Studio | `studio/page.tsx` 调用 `/studio/drafts/{id}/rewrite`，由 `apply_draft_rewrite_smart` 改写。`rollback/{version}` 追加版本，Markdown、CSV 导出读取当前版本。原表为 `production_drafts` 和 `draft_versions`。 | `test_studio_llm_and_backup.py`、`acceptance.spec.ts` |

[线上大纲](https://chatgpt.com/space/page_ae3ea23db9dc8191bce8fa47fe87f9ba)已同步到 [本地完整大纲](V3_1_DEVELOPMENT.md)。根目录原稿与线上正文的差别为表格分隔线和转义，原稿、`docs/USER_GUIDE.md` 与两份 lockfile 原有改动保持原样。

## 最终实测与未验证范围

- `npm.cmd run typecheck` 通过。`npm.cmd run lint` 通过，未报告 ESLint 警告或错误。`npm.cmd run build` 成功，生成 15 个静态页面，两个新动态路由均在构建清单中。
- 生产预览的 [Playwright 套件](../frontend/e2e/v31-prototype.spec.ts) 最后一次 **19 项全部通过，31.3 秒**。两条热点路径另各跑三次，6 次通过。覆盖 A–E、手改冲突、撤销、连点、刷新、返回、账号隔离、重置、空态、失败重试、取消、无评论、手贴文本、个人假设和契约样例。收纳、通勤、表格去重、阳台栽迷迭香均保留原主题。
- Chromium 的 1440×900 和 390×844 均走过浅色、深色两种主题。四组测试对 45 分钟和 10 分钟的承诺、证据、第一镜、主按钮逐项断言完整位于首屏，并检查截图页面没有横向溢出。样本图均为生成的本地静态示意，不能当成实拍证据。
- 基线测试拦截到 `/api/projects`、`/api/health`、`/api/agent/health`、`/api/agent/skills`。示例套件记录并阻断浏览器业务请求和跨域请求，最终检测到 0 次，未调用付费模型。独立临时副本以开关关闭状态和拦截式模拟 API 验证旧首页、灵感页和视频标签可打开。原有三服务未重启。
- 未运行会调用真实业务、模型或改写配置的旧全链路测试。未跑后端 pytest、DSH smoke、迁移、真实字幕、发布或设备端实拍。本次窄屏是 Chromium 视口测试，未覆盖真机、Safari 和 Firefox。数据隔离依据是前端请求记录和代码路径，未对正式数据库做写入实验。
- **下一项留待另行授权。** S2 的 R1，起点为 `backend/app/services/collectors.py::_compute_bilibili_engagement_and_hit`。首条待验证用例是 B 站热榜前十且作者粉丝数未知时不得判低粉。此轮没有实现 S2–S7，也没有提交或推送。
