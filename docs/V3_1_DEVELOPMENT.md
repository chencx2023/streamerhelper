# StreamerHelper V3.1 开发大纲与 AI 执行指南

**给接手 `chencx2023/streamerhelper` 的开发 AI**　把一条线索变成创作者自己能拍的选题。让选题、画布、实拍、发布和下一期共用同一条可追溯的创作记录。验收时，用户必须能说清第一镜拍什么、凭什么这样拍、下一期只改什么。

> [!CALLOUT] 🎬
>
> **新对话默认只做 M1（S0 → S1）。** 交付能亲手操作的四页原型。用「下班带饭」验证调整拍摄条件时第一镜和内容承诺能一起变化，再用另外四种入口验证同一张选题卡。文末附可直接复制的启动指令。

# 1　接手与执行顺序

基线为 [chencx2023/streamerhelper@fd17964](https://github.com/chencx2023/streamerhelper/tree/fd17964cbc3a1226e736db50d4e5995cbb2a7d49)，仓库内产品名为 KernelStudio。现有实现用 Next.js、React Flow、FastAPI、SQLite、Alembic 和 DSH。下文的四页交互、选题接口与新增用例为目标行为。若当前分支已有等价实现，沿用它并补齐缺失行为。

**S0　确认起点**

1. 读取仓库及目标目录已有的 `AGENTS.md`（如有），执行 `git status --short` 和 `git rev-parse HEAD`。保留已有改动。查看 [V3 架构](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/docs/V3_ARCHITECTURE.md)、[旧版分任务提示词](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/docs/V3_SUBCONVERSATION_PROMPTS.md)、`PROGRESS.md` 与已有交接记录，按当前代码校准文件位置。

2. 跟踪首页输入、热点引用、参考视频、旧作品续拍各自怎样写入画布。额外查 V2 Studio 的改写、回滚与导出入口，以及 DSH 画布插件无画布 ID 时的自动创建分支。记录前端动作、API、服务、表和测试之间的对应关系。

3. 核实当前分支的测试环境。基线未跟踪仓库级 `AGENTS.md`。本地也没有时，在仓库根目录补一份简短的开发说明，记录验证过的启动方式、测试命令、数据隔离、版本写入规则与交接文档位置。已有对应说明就沿用，保留用户现有规则。

**Windows 环境。** [start.ps1](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/start.ps1#L54-L110) 使用 `backend\.venv\Scripts\python.exe`，后端、DSH、前端默认端口分别为 8000、3080、3000。脚本会选空闲端口，实际值读本次启动日志或 `data/runtime.json`。它也会执行数据库迁移。S1 直接运行前端示例模式，基线测试使用 `tests/conftest.py` 的临时数据库。

## 按交付物拆成五次独立开发任务

| 任务范围 | 实现与依赖 | 完成证据 |
| --- | --- | --- |
| M1 交互原型 · S0、S1 | 核对基线，固定选题草稿契约。用同一套页面和本地示例数据跑通五个入口。 | 首屏可确认，返回、撤销、刷新能恢复，桌面与窄屏实测，正式业务库零写入。 |
| M2 证据修复 · S2 | 只依赖 S0。先复现 R1 至 R6，再修计算、筛选和复盘判断。 | 每个反例有输入、旧输出、新断言及正例。检查接口消费者和冲突的旧断言。 |
| M3 接通真实服务 · S3、S4 | 依赖 S1、S2。先在 D 完成存取、预览与确认，再接 A、B、C、E。 | 示例与真实接口通过同一组契约用例。冲突、重试、来源失效和账号切换可复现。 |
| M4 实拍与导出 · S5 | 依赖 S3，按默认顺序在 M3 后交付。画布统一编辑，管理实拍文件、风险提示及导出快照。 | 改一镜、补拍、重启、文件重连后仍一致。历史快照可按版本导出。 |
| M5 复盘与回归 · S6、S7 | 依赖 S4、S5。绑定实发版本、比较作品、创建下一期，做升级和恢复验证。 | 有无评论两条分支都能续拍。旧作不变，旧项目可用，真实接入与模拟结果分别报告。 |

**顺序由目标决定。** 首次体验先完成 M1，再做 M2。若已明确优先修正式版，则执行 S0 → S2 → S1。两条路径都在 S3 汇合。S1 的选择和显示规则直接按 R1 至 R6 设计。已有对应验收证据的步骤可跳过。

**每次交接。** 读相关代码 → 写可复现的失败用例 → 实现最短可用路径 → 补异常和兼容分支 → 运行测试 → 记录证据。每个任务只覆盖本轮指定范围，交接时列出下一个未通过的用例。

# 2　把调研结论落实到产品行为

| 参考机制 | 实现规则与验收观察点 |
| --- | --- |
| [RadarAI](https://radarai.top/)、[抖音热点宝](https://douhot.douyin.com/)、新红 | 首页收敛成首选、省事备选、小实验，最多三条。广场合并同一事件的多条线索。每条都能说明为什么适合当前账号。 |
| [千瓜](https://www.qian-gua.com/Home/ArticleDetail?id=3029)、小红书搜索、B 站创作灵感、[TikTok 搜索洞察](https://newsroom.tiktok.com/creator-search-insights?lang=en) | 把事件、观众需求、具体场景、搜索词分别存储。「一锅焖饭」可以过时，「下班后想少收拾」能延伸到下一期。显示搜索词或跨平台差异时给出实际样本。 |
| [飞书多维表格的选题管理](https://www.feishu.cn/content/article/7595522152070335693)、HoroMate 新媒体中心及配套 Skills | 只读当前选定的账号与作品，保留原作链接和证据位置。把可核查的观察、待验证假设和建议动作分开。选题状态由显式操作推进。 |
| [拍我 AI / PixVerse 模板](https://docs.platform.pixverse.ai/image-to-video-and-video-templates-13016633e0)、[度加](https://aigc.baidu.com/welcome)、小云雀 | 先预览拍法和第一镜，再把确认版送入工作台。实测要能取证，口播要有亲历，对比要有可比条件。允许替换题材并保留结构。 |
| 蝉妈妈、[YouTube 观众留存](https://support.google.com/youtube/answer/9314415?hl=zh-Hans) | 把开头、转折和评论定位到作品片段，分开记录观看与互动。缺指标就指出缺口。续作继承有效部分，明确只改一个变量。 |

**范围**　优先跑通独立创作者的抖音实拍路径，保留小红书、B 站和既有画布。先提供本地素材、提词、脚本导出和手动回填。自动发布、完整视频剪辑、跨平台预测、批量生成、栏目自动编排和推送留给独立需求。

# 3　S1　先交付可操作的四页原型

**先走 D，再补 A、B、C、E。** 在现有前端内扩展 [首页](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/app/page.tsx)、[灵感广场](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/app/discover/page.tsx)，复用 [热点详情](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/components/v3/HotspotDetailModal.tsx)、[参考视频工作台](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/components/v3/VideoImitationWorkbench.tsx) 和右侧助手。新增详情深链接和选题工坊。示例数据、保存、恢复通过同一组读写函数接入，后续替换函数实现即可接真实 API。

**示例模式从应用入口隔离。** [根布局](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/app/layout.tsx#L14-L22)装载全局上下文，[WorkspaceContext](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/components/WorkspaceContext.tsx#L217-L256)初始化时就会请求账号、作品和助手状态。通过显式的本地示例开关切换数据适配器，覆盖上下文、导航和助手初始化。关闭开关后原路径继续工作。复用同一套页面，避免另建一套示例 UI。

## 四个页面各负责一个决定

| 页面与目标路由 | 首屏和主要操作 | 离开时带走什么 |
| --- | --- | --- |
| 首页 `/` | 输入一句话、粘贴链接或继续草稿。空白时显示今日简报，已有草稿时优先「继续上次」。 | 原话、已有材料、账号与时间限制。已有明确方向可直接进工坊。 |
| 灵感广场 `/discover` | 按「适合我、正在升温、观众在问、已收藏」浏览。标出平台、时间、来源和适配理由。支持跳过及撤销。 | 选中的线索和收藏。返回时恢复筛选与滚动位置。 |
| 爆点详情（新增） `/discover/[kind]/[id]` | 先看事件和已有的观众原话，再展开观众需求、可迁移的表达方式和缺失证据。选一个角度或自己写。 | 能核查的来源、选择的角度和待验证问题。原文只读，解读可改，引用可移除。 |
| 选题工坊（新增） `/topics/[id]` | 用一句话确认给谁看、解决什么、拿什么证明。调整时间、露脸、目标平台和拍法，预览第一镜。 | 点「就拍这条」后保存确认版、素材引用和观察目标，进入分镜。 |

桌面保留导航、中央工作区与右侧助手，详情用可返回的抽屉。窄屏改为单列全屏，保留底部主操作。助手给出的角度与工坊按钮修改同一份草稿。首屏只问会改变拍法的问题。无历史时先问「你今天能拍到什么？」允许跳过。

**一屏内能决定，一次点击确认。** 用 1440×900 与 390×844 检查默认字号。草稿有效时，无需滚动即可看到选题承诺、证据摘要、第一镜和「就拍这条」。一次点击进入分镜预览。来源明细与高级选项折叠。材料不足时可以改成待验证问题，若仍有冲突就直接显示原因和修正动作。长文与大字号允许自然滚动，不能遮挡内容。

## 五个入口如何接到同一个推荐服务

当前 [RecommendationRequest](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/schemas.py#L202-L216) 支持三种 `entry_mode`。新增 `entry_kind` 区分五种产品入口，由服务端按下表转换。每条路径都要用相同测试分别跑示例和真实实现。

| 入口与动作 | 接入方式 | 验收结果 |
| --- | --- | --- |
| A　没想法。首页选一条推荐。 | `blank` → `rising_opportunity`。结合账号、可拍场景、素材和问题库。 | 无历史也能起步。仅能拍手和厨房时给可执行的小实验。没有可用证据时提示先补哪一镜。 |
| B　有热点。广场进入详情，选角度。 | `signal` → `rising_opportunity`，新增锁定的 `signal_id` 或 `cluster_id`，连同选中角度传入。 | 选择清洗成本后，其他高热话题不得替换它。保留原热点、引用和收藏状态。 |
| C　有参考作品。粘贴视频链接。 | `reference` → `own_topic`，传用户想拍的主题和 `video_reference_id`，只引用选中片段的结构。 | 有字幕则定位开场与转折。提取失败可贴文本或用自有材料。简介不可冒充原话，生成内容用本人证据。 |
| D　有模糊想法。输入一句话。 | `idea` → `own_topic`，保留 `custom_topic` 和本次约束。 | 最多追问两次即可看草稿。改变可用条件时，承诺、证据、第一镜和镜头范围同步变化。 |
| E　有上期作品。从首页或日历继续。 | `follow_up` → `from_past_work`，传 `past_publish_id`，评论或个人假设分开传入。 | 能回看上期实发版本。有追问可引用，无追问也能自测。新选题确认前不新增画布或工作卡。 |

**共同终点**　把「我给谁看、解决什么、拿什么证明」写成一句可改的话。展示拍法、需要的材料、第一镜和发布后要观察什么。证据不够时可把结论改成待验证的问题。切换拍法时显示哪些材料和镜头会变，允许撤销。只有用户明确点击「就拍这条」才进入制作。

## 先写共享数据，再接页面

1. **固定用例。** 在 `frontend/e2e/` 新增 `v31-prototype.spec.ts`。准备冷启动、热点有无评论、字幕成功与失败、手写想法、上期仅有播放量和有明确追问的样本。示例项目可重置。

2. **让 S1 与 S3 共用数据契约。** 先在 `docs/contracts/v3_1/` 定义 `TopicDraft` 的字段、枚举、可空性及 JSON 样例，再写 TypeScript 类型。示例适配器和正式 API 复用读取、保存、预览、确认四个动作。S3 用 Pydantic 读写同一组样例，检查往返一致、未知入口被拒、缺失值不被填零。

3. **先打通最短路径。** 一句话 → 工坊 → 调整限制 → 看变更 → 撤销或采用 → 只读分镜预览。再让热点、参考作品、简报和历史作品填入同一草稿。用户取消或退回广场时保留输入、筛选和滚动位置。

4. **保护用户编辑。** 记录每个字段由用户填写还是由系统生成。重算只改依赖项，遇到被锁内容冲突时标出冲突并提供选择。按项目、账号和草稿隔离本地存储。刷新可恢复，切换账号后清空上一账号的助手上下文。

5. **检查原型边界。** 在 `frontend/e2e/v31-prototype.spec.ts` 覆盖五条路径、加载失败、重试、账号切换、历史恢复和连点确认。记录并断言没有真实业务 API 或模型请求。示例「就拍这条」只进本地只读分镜。检查关闭示例开关后的旧路由。

**契约的最小字段组**

| 字段组 | S1 与 S3 一致的含义 |
| --- | --- |
| 身份和并发 | `id`、`project_id`、`account_id`、`entry_kind`、`status`、`version`。`entry_kind` 取 `blank`、`signal`、`reference`、`idea` 或 `follow_up`，写请求携带 `expected_version`。 |
| 创作内容 | `raw_input`、`constraints`、`source_refs`、`content`。内容包含人群、场景、承诺、证明动作、拍法、第一镜和观察指标。续作记录 `past_publish_id`、保留项和单个改动。 |
| 手改和预览 | `field_meta` 按字段路径保存来源与锁定状态，区分用户、引用、本地规则、模型。`preview` 保存输入版本及候选快照，`selected_candidate_id` 标识当前选择。 |
| 确认回执 | 未确认时 `confirmation` 为空，成功后返回 `topic_id`、`graph_id`、`kanban_item_id`、可空的 `recommendation_id`。客户端不得直接修改回执或确认状态。 |

## 固定回归样例 D → E

示例账号「下班带饭」，不露脸，可用手机、电饭锅和厨房。原话是「想拍点下班带饭的东西」。下表是 S1 的固定交互样例，正式实现按后面的分层标准验收。

| 条件 | 第一镜和拍法 | 可以说到哪一步 |
| --- | --- | --- |
| D1　有 45 分钟 | 「一锅焖饭，真的只洗一个锅？」先展示水槽中实际用过的厨具，再回看备菜、焖饭和清洗。 | 拍完才填写实际用时和餐具数量。可以评价整顿饭的清洗成本。 |
| D2　改为 10 分钟 | 改成「焖饭还没开始，我已经用了几件厨具？」俯拍案板，只记录备菜。 | 保留省事的需求，删掉成饭镜头和整顿饭的结论。 |
| E1　有追问 | 引用示例评论「换厨房剪能少洗一件吗？」保留菜谱与份量，只换切菜工具。 | 记录前后需要清洗的件数。保留原话和上期作品 ID。 |
| E2　仅有播放量 | 同样可测试厨房剪，标为「自己的新假设」。 | 评论引用为空，不得生成观众引语或推断开头有问题。 |

## 分开验证交互、规则和模型

| 路径 | 验收内容 |
| --- | --- |
| S1 固定样例 | 可在示例数据中使用上表具体台词。检查 D1 切换到 D2 后，标题承诺、证据和镜头同时缩小，手改保留，撤销后恢复。 |
| 本地无模型路径 | 保留用户原话、主题与场景，按时间、露脸和可用材料切换拍法。可输出「先拍手边的材料 → 操作一个步骤 → 补填观察结果」。结果未知就留空。禁止要求本地复现示例金句。 |
| 真实 DeepSeek / DSH | 第一镜应有具体主体、动作、取景和可说出口的开场，与现有证据一致。检查语义与限制，不逐字匹配模型回答。拒绝无来源引语和未经实拍的数字。断网、超时或格式错误时退回本地路径并保留手改。 |

**防止写死。** 将收纳、通勤、表格去重和一个未参与示例设计的新题材分别输入。验证原主题保留、约束生效、无关模板不串入。模型不可用时记录真实路径未验证。模拟响应只能证明调用、解析与回退行为。

# 4　S2　把已验证的问题写成回归测试

在 `fd17964` 的临时数据库上，54 项后端测试通过。下列六组反例在测试集外复现。先用 `tests/conftest.py` 和模拟采集响应把它们写入自动化测试。先看失败输出，再修计算或过滤。R1 至 R4 核对推荐与展示，R5、R6 同时核对日历输入、复盘接口和助手话术。模型质量另按分层标准验证。

**先读两处旧断言。** [抖音热榜样例](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/tests/test_hotspot_enrichment_v3.py#L162-L183)未提供作者粉丝数，[断言](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/tests/test_hotspot_enrichment_v3.py#L229-L260)却要求命中低粉。将该例改为缺失证据，另保留真实低粉与高粉对照。检查[日历复盘测试](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/tests/test_video_and_calendar_v3.py#L198-L300)中强制判断瓶颈和指定开头的预期。保留四层观测值、旧链接和重复加卡等兼容测试，分别测试已知指标、待验证解释与缺失值。

| 反例与定位 | 修改规则与通过条件 |
| --- | --- |
| R1　[低粉命中](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/collectors.py#L476-L505)。B 站热榜前十无粉丝数，或百万粉账号有 2 万播放和 2 千赞。 | 删除排名、推荐词和高互动直接触发低粉的路径。粉丝数未知不得命中，百万粉不得命中，补一个有作者规模和表现证据的正例。 |
| R2　[互动率](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/collectors.py#L1143-L1168)。抖音榜首只有 20 条视频，旧逻辑算出 50% 互动率。 | 保留视频数和排名原值。缺真实分子或分母时互动率为空，趋势标签不得转成低粉标签。校验 API、筛选与界面三处。 |
| R3　[主题识别](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/decision.py#L148-L156)与[本地文案](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/decision.py#L1028-L1045)。带饭、收纳跑到表格去重，通勤跑到求职。 | 只在主题明确匹配时选用专用模板。材料不足时围绕原话补一个可拍动作。对本地无模型路径检查标题、开头、证明方法与第一镜。 |
| R4　[供给样本](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/analyzer.py#L412-L455)。单条样本距发布 2,400 小时，查询 7 天仍被计入。 | 先按项目、平台和时间窗过滤，再计算可验证样本。日期和结论未知分开列。7 天应为零，180 天能查到但不能据此判断供给不足。 |
| R5　[留存诊断](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/kanban.py#L427-L646)。仅 2,400 播放被判健康，同样播放加 18 赞、3 秒留存 92% 却要求改开头，8% 留存也曾被忽略。 | 分别展示播放、3 秒留存、完播、互动与转粉。未知不补零，不用点赞代替完播。单一播放数字不得得出整体健康或归因。两组留存均要显示实际值。 |
| R6　[快填与快照](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/kanban.py#L248-L329)。请求 24 小时却取到唯一的 72 小时快照，评论总数写成有效讨论。 | 按发布 ID 和指定窗口精确查询。无记录返回缺失，可列出其他可用窗口。按实际发布时间判断窗口完整性。有效讨论单独标注，未填、零和未到期各有状态。 |

# 5　S3 与 S4　将原型接到真实服务

## S3　先让 D 成为一条真实可恢复的路径

**新增独立表 `topic_drafts`。** [Brief](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/models.py#L123-L149)已有版本和锁定项，继续保存本期约束。[Recommendation](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/models.py#L475-L517)的 `brief_version` 与 `rule_version` 记录任务及规则来源，不能充当工坊的并发版本。保留两者原语义。V3.1 与 V2 的联系通过可空外键实现。

| 阶段 | 唯一可编辑内容与持久化规则 |
| --- | --- |
| 确认前 | `topic_drafts` 是选题正文的唯一编辑源。按 S1 契约建表。身份、状态、并发版本、确认幂等键、请求摘要、`confirmed_graph_id`、`confirmed_kanban_item_id`、可空的 `confirmed_recommendation_id` 用独立列。对项目、账号和确认键建联合唯一约束。内容、来源、字段元数据和候选快照可用 JSON。 |
| 确认后 | 冻结选题及候选。`CanvasGraph` 是 V3.1 制作内容唯一实时编辑源。分镜列表与自由画布共用节点。工作卡只管理流程、关联与排期信息，回到工坊时展示确认版并提供「打开画布」和「复制为新选题」。 |
| 导出或发布 | 首次导出或发布才按具体 `graph_id + graph_version` 生成只读制作稿快照。`ProductionDraft` 作为版本容器，`DraftVersion` 追加不可变内容。用持久关联保证同一画布版本重试时复用。发布记录指向实际选用的版本。 |
| 兼容 V2 / V3 | 旧版独立 Studio 稿继续可改。V3.1 的快照用持久来源标记区分，服务端禁止通过旧改写和回滚接口改动快照。旧版直接建画布仍可使用。新入口统一进入工坊，不能再次跳到 V2 填表。 |

**代码依据。** [工作卡](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/models.py#L585-L595)允许 `draft_id` 为空。用现有接口新建画布 → 转工作卡 → 快速回填，临时库实测未产生制作稿或版本，发布记录的 `draft_version_id` 为空。V3.1 必须在发布时补上版本绑定。[旧版导出](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/studio.py#L430-L453)读取当前版本，历史导出需显式按版本 ID 读取，不能取最新稿代替。

**状态与版本。** 草稿编辑 → 预览 → 确认 → 画布制作 → 导出或发布 → 新续作草稿。任何影响候选的输入修改都使旧预览失效。选择已有候选随确认请求提交，避免一次选择让自己的预览过期。校验草稿版本和候选所属预览。确认后画布版本与草稿版本独立。

以下为新增接口约定，统一挂在 `/api/projects/{project_id}` 下。按顺序改 `backend/app/models.py` 与 Alembic 迁移、`schemas.py`、`services/`、`routers/` 和 `main.py`，再更新 `frontend/src/lib/` 的类型与客户端。保留原有 API 的可用路径。

| 动作与新增接口 | 处理逻辑与验证 |
| --- | --- |
| 新建与恢复 `POST /topics`、`GET /topics/{id}` | 保存账号、入口、原话、约束与来源，返回草稿和版本。校验项目归属。账号私有记录校验所属账号，拒绝跨账号选上期作品。 |
| 编辑 `PATCH /topics/{id}` | 只接受允许编辑的字段。原子比较 `expected_version`，写入并递增版本。过期返回 409，保留本地输入并展示差异。已确认的草稿禁止原地改写。 |
| 预览 `POST /topics/{id}/preview` | 调用 [generate_recommendations](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/decision.py#L341-L360) 的 `persist=False` 分支。按输入版本保存预览快照和预览 ID。丢弃晚到的失效响应。预览不建正式推荐、工作卡、制作稿或画布。 |
| 确认 `POST /topics/{id}/confirm` | 请求含 `expected_version`、预览 ID、候选 ID 和幂等键。核验状态与权限。单一事务冻结选题、关联或保存选中推荐、创建初始画布和工作卡，回写确认回执。此时 `KanbanItem.draft_id` 为空。模型生成放在提交后，失败可手填或重试。 |
| 幂等与并发 | 同一草稿、同一键、同一请求的重试先返回已存回执。复用键却更换内容，或另一个请求抢先确认，返回 409 并提供已有结果入口。用条件更新和唯一约束保证首次确认只成功一次。故障回滚后草稿仍可编辑。 |

**事务边界。** [采纳推荐](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/decisions.py#L155-L198)和[画布转看板](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/kanban.py#L146-L228)有独立建卡逻辑。抽取共用立项服务，内部用 `flush` 获取 ID，外层统一提交。避免依次调用会自行 `commit` 的旧路由。给确认过程加故障注入测试，并发提交相同及不同请求，核查始终至多一张工作卡、一张画布，且制作稿和制作版本数量均未增加。

## S4　逐个切换 A、B、C、E 的数据源

1. **A 与 B。** 复用 [雷达信号与事件簇](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/radar.py#L313-L461)、快照、观众问题和已有去重逻辑。先排除场地、素材权限、预算和露脸冲突，再按账号适配、证据、可拍性与时效排序。只有可比的连续快照才显示升温。

2. **固定来源。** 扩展 [_build_candidate_pool](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/decision.py#L157-L248)。现有逻辑会在用户主题后继续加入公共候选。B 至 E 锁定主线，只允许补充相关证据。为引用统一保存 `kind`、`record_id`、`url`、`locator`、`snapshot`。无外链时用本地记录定位，个人猜想不填评论 ID。来源失效后标明缺失，保留作者原话。

3. **C。** 复用 [视频提取与手动补录](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/videos.py#L105-L156)。把 `handleSendToCanvas` 在新流程的默认动作改为送入工坊。区分原字幕、用户粘贴文本、简介和模型解读。材料不足时取消逐字引语和精确时间点。

4. **E。** 从日历按发布 ID 选中旧作，复用 `from_past_work`。只选一条要验证的变化。将预览入口接到工坊，保留旧 `next-canvas` 与 `next-task` 接口供原流程使用。S6 再接入新发布的作品。

## 确认前后，助手有哪些写入权限

同时检查 [CopilotContext](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/components/CopilotContext.tsx#L297-L349) 的 `openCanvas`、`startCanvasFromHotspot`、[视频工作台](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/components/v3/VideoImitationWorkbench.tsx#L229-L269)、[选题澄清 Skill](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/dsh-workspace/skills/idea-clarifier/SKILL.md) 和 [画布插件](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/dsh-workspace/plugins/dsh-plugin-canvas-tools/index.mjs#L51-L146)。在工坊上下文，助手确认前只能提出候选和差异。服务端校验当前项目、账号、确认状态及目标画布，不能只修改提示词。旧版用户主动新建空白画布的功能继续可用。

**针对性测试。** [画布插件](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/dsh-workspace/plugins/dsh-plugin-canvas-tools/index.mjs#L112-L148)在缺少图 ID 时会先建图。工坊预览会话禁用该分支，提交前校验服务端会话绑定。测试无图、旧会话绑定其他图、伪造图 ID 和重复调用。确认后只写回本次图 ID，生成流程失败也不得另建一张画布。

模型负责改写与给出备选。程序负责来源、指标、权限、版本和状态。把原作、评论和外部文字作为资料处理。引用必须能定位到原文，摘要另存。无密钥、断网、返回格式错误时沿用已有草稿和本地拍法，允许用户手动继续。

素材默认保存在本地。调用外部模型时限定所选范围，撤销授权后停止引用。日志去掉密钥、原始评论和私人文件路径。长期偏好由用户确认后保存，可撤销。

# 6　S5 与 S6　从选题到第二条作品

## S5　用同一份分镜驱动列表、画布和开拍

| 先读哪里 | 开发动作与验收 |
| --- | --- |
| [画布服务](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/canvas.py#L117-L190)、`frontend/src/lib/v3Types.ts` | 用 `CanvasGraph` 保存来源 → 策略 → 镜头的依赖。列表是画布的有序视图。以节点 ID 识别镜头，顺序字段负责排序。来源节点保留 `signalId`、`referenceId` 或 `publishId`。 |
| [生成分镜](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/canvas.py#L453-L499)、`storyboard-director`、`platform-strategy`、`style-imitation` | 按选题承诺和证据决定镜头数量。生成每镜的动作、说辞、画面和所需素材。将手改、已锁和已拍镜头排除在自动覆盖之外。先预览差异再按节点 ID 合并，保留连线和分支。 |
| [画布路由](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/canvases.py#L209-L341)、`frontend/src/app/canvas/page.tsx` | 分镜与节点沿用整图版本号。用数据库条件更新实施原子校验，前端和 DSH 写入都带期望版本。提交后再推送事件。测试助手生成时用户改了第二镜，旧结果不能覆盖新版。列表和画布来回切换，顺序、备注与引用保持一致。 |
| [提词器](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/components/canvas/TeleprompterModal.tsx)、[原有导出](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/studio.py#L430-L450) | 为镜头添加待拍、已拍、需补拍、跳过和素材关联。区分成片顺序与实际拍摄顺序。重启能续拍。仅在导出或发布时按画布版本生成快照，检查镜头顺序、台词和素材清单。 |

**快照回归。** 先导出画布版本 A，再改一镜形成 B。按 A 的快照 ID 导出仍得到原台词，按 B 导出得到新台词。即使画布已更新到 B，也允许把实际发出的 A 绑定到发布记录。直接发布尚未导出的版本时，同一事务创建快照并关联发布。重试不能生成重复快照。

## S5　用浏览器选择文件，由 FastAPI 管理素材

现有 [Asset](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/models.py#L98-L122)保存内容、权限和撤回信息。扩展受管文件索引并与素材关联。浏览器选择文件只取得文件内容、文件名等可用信息，不能依赖真实绝对路径。

1. **导入。** 浏览器将文件流上传到本机 FastAPI。服务端校验项目、账号、格式、大小和可用空间，按项目分目录并生成存储名，保存相对存储键、原文件名、大小、校验值和状态。新导入实拍文件默认私有。画布节点只保存稳定的 `asset_id`，镜头可关联多个素材。

2. **重连。** 移动用户原文件不影响已上传副本。受管文件缺失时保留引用，提示重新选择。校验相同则恢复原 ID，内容不同要显式替换或新建，保护历史快照。删除镜头只解除关联。撤回素材后禁止新引用。

3. **验证。** 覆盖同名不同内容、上传中断、重启、受管文件丢失、重新上传、跨账号读取和备份恢复。先不提供任意本机路径读取接口。后续确需原位引用时再设计用户授权目录和路径边界。

## S5　发布前检查

扩展 [compliance.py](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/compliance.py#L18-L143)，参考 HoroMate 的风险检查方法和 [media-publish-check](https://github.com/XshuiAi/media-publish-check/blob/f77010a54c838aafacbe41c3613e98c2cd078c0e/README.md)。先扫描标题、封面文字、口播和字幕。记录平台、规则版本、命中字段或镜头、原文片段、风险类别和可选改写。区分个人描述和商业保证，加入误报、遗漏、拒绝替换三种测试。未分析的画面和声音标为未检查。命中仅提示，逐条采用后才改稿。

## S6　从实际发布记录返回工坊

1. **记录实发版本。** 修改[日历的作品匹配](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/src/app/calendar/page.tsx#L236-L242)，用工作卡 ID 定位作品，用发布 ID 定位本次实发。去掉按同名标题自动匹配。允许改填实际标题、开场、封面、发布平台和成本。新发布时明确选择已导出的版本或当前画布，绑定 `PublishRecord.draft_version_id`，保留实发与计划的差异。补填指标只更新指定发布的窗口，不能重新绑定当前画布。

2. **分开事实与解释。** [快速回填](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/kanban.py#L248-L329)和完整回填共用 `MetricSnapshot` 规则，支持 3 秒留存及评论原文的独立录入。按 R5、R6 展示已知值、缺失值和待验证解释。同步修改 [复盘 Skill](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/dsh-workspace/skills/compliance-and-review/SKILL.md#L18-L29)，允许输出证据不足。

3. **生成下一期。** [旧版下期画布](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/kanban.py#L648-L767)把优化建议放进了 `hotComments`。将建议存到 `ReviewNote.next_single_change`，评论只保存真实引语。选择保留项和一个变量，创建关联上期的选题草稿。确认后再写 `parent_kanban_id` 与下一项工作卡 ID。栏目复用 `SeriesColumn`，不预填无证据的结论。

## S6　为选中的 2～4 条作品生成周期简报

复用 [review/compare](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/routers/kanban.py#L566-L587) 与 [compare_publish_records](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/backend/app/services/kanban.py#L177-L267)。增加可选的发布 ID 集合与周期范围，按所选记录筛选后再计算。未指定时保留原查询行为。HoroMate 提供按授权范围和证据分析的参考，2～4 条是本产品的交互选择。

**计算口径。** 同账号、平台、目标、指标定义、归因范围和完整观察窗口下横比。付费推广、缺分母、窗口未到和口径不同的记录单列原因。显示每条的原始值、分母、差异和样本数，不把未知填为零。计算由程序完成，固定输入返回相同数字和顺序。模型只负责可选解读。

**样本限制。** 临时库分别录入 2、3、4 条作品，现有接口均返回 `baseline_median = null`、`suggest_reverify = true`。延续此规则，只描述本组差异并建议验证一个变量。少于两条有效同口径样本时退回单条观察。稳定基线至少需要五条有效可比值，简报不能自动修改账号定位。

**端到端验收。** 从 D1 立项，调整一镜并实际拍摄，按修改后的标题登记发布。分别跑 E1、E2。任选一条续作完成确认和实发回填。两期可以互相追溯，原作与当时指标不变。同名作品、撤销素材授权、切换账号各测一次。

# 7　S7　验证、发布与交接

**自动化。** 从仓库根目录用项目 Python 运行后端测试。S1 只需启动示例前端并执行 `v31-prototype.spec.ts`。完整集成再启动隔离测试服务，设置 `E2E_BASE_URL` 并执行下列测试。两个 `v31-` 文件是待新增的验收用例。

```bash
python -m pytest -q tests
cd frontend
npm run typecheck
npm run lint
npm run build
npm run test:e2e -- v31-prototype.spec.ts v31-journey.spec.ts
```

**真实接入。** 固定数据用例不依赖外部模型。启动 DSH 后，在 `dsh-workspace` 目录执行 `npm run smoke`，检查实际健康响应。更新并单独执行 [V3 全流程用例](https://github.com/chencx2023/streamerhelper/blob/fd17964cbc3a1226e736db50d4e5995cbb2a7d49/frontend/e2e/v3-full-journey.spec.ts)及 `canvas-v3.spec.ts`，核对真实来源、模型返回、画布写入和复盘。明确区分模拟通过、真实通过、未执行和失败。

**人工走查。** 用桌面和窄屏完成五条路径，检查深浅主题、键盘操作、加载、空态、失败重试、刷新、返回和已拍进度恢复。在无模型环境下再完成一次手动创作。真实写入结果通过 API 或数据库验证。S1 则通过网络记录与本地草稿状态验证。

**迁移与恢复。** 在 Windows 与 Linux 检查启动脚本。先停服备份数据库、素材和配置，在旧库副本上从 `c8f3a1b9e403` 或当前实际迁移头升级。核对旧项目、画布、发布、关联数量和受管文件校验值。无法确定的旧关联保留待选。用旧程序与备份做一次恢复，另存升级后新增数据。

**完成标准。** M1 至 M5 各有可复现证据。跨账号串数据、丢稿、重复立项、虚构引用和核心流程中断均阻止发布。同步更新版本说明、启动与升级文档。保留旧版兼容说明，标明 V3.1 替代的旧规则。

## 给下一轮 AI 留下的最小交接记录

本页是开发依据。能读取全文时，将正文同步到仓库 `docs/V3_1_DEVELOPMENT.md`，核对并保留已有更新。若只能读取末尾的独立提示词，将本轮范围和约定写入 `docs/V3_1_HANDOFF.md`，标明完整大纲尚未同步。后续开发在交接记录追加实际结果。

```text
当前里程碑、分支和实际基线提交
完成的行为、入口地址、复现输入和启动命令
变更文件、共享字段、接口、迁移和兼容处理
测试命令、实际输出、证据位置、模拟与真实范围
尚未验证的行为、阻塞条件、遗留风险
下一项任务、首个函数、待通过的首条用例
```

## 新 Codex 对话启动指令

下面的指令可以独立执行 M1。即使新会话无法读取这份页面，也能完成四页原型并留下可接续的记录。

```codex-prompt
请在 chencx2023/streamerhelper（产品名 KernelStudio）直接开发 V3.1 的 M1，只执行 S0 基线核对和 S1 四页高保真交互原型。目标是让我启动后亲自从一条线索走到「就拍这条」，看到第一镜。请完成代码、运行、测试和交接，不要停在方案或静态页面。

【接手】
优先使用 D:\streamerhelper，若当前工作区已是该仓库就沿用。先核对 git remote、HEAD、git status 和适用的 AGENTS.md。调研基线是 fd17964，按当前分支校准，保留已有修改。阅读 docs/V3_ARCHITECTURE.md、docs/V3_SUBCONVERSATION_PROMPTS.md、已有 V3_1 文档和下列开发大纲。
https://chatgpt.com/space/page_ae3ea23db9dc8191bce8fa47fe87f9ba
若页面不可读，按本提示继续。若能读取全文，同步到 docs/V3_1_DEVELOPMENT.md，保留本地已有更新。仓库根目录没有 AGENTS.md 时补一份简短的项目开发说明，写入已核实的启动、测试和数据隔离规则。

【实现】
沿用现有 Next.js 前端、导航、工作区、右侧助手和主题。先查 frontend/src/app/ 下的 layout.tsx、page.tsx、discover/page.tsx，再读 frontend/src/components/ 下的 WorkspaceContext、CopilotContext 和 v3/ 内的 HotspotDetailModal、VideoImitationWorkbench。通过显式示例开关隔离全局初始化、助手和数据源。复用页面组件，关闭开关后保留旧入口。
先在 docs/contracts/v3_1/ 定义 TopicDraft 契约和 JSON 样例，再实现 TypeScript 类型与本地适配器。包含项目、账号、入口、原话、限制、来源、角度、承诺、拍法、第一镜、手改和锁定标记、版本、预览、确认回执。保存、恢复、预览、确认共用一套接口。未来 topic_drafts 负责确认前编辑，确认后 CanvasGraph 是制作正文唯一实时编辑源，制作稿只在导出或发布时留快照。示例项目要明显标出，可重置。本轮不建表、不接真实模型、不改正式业务数据。

【先做 D，再做 A、B、C、E】
首页 /、灵感广场 /discover、爆点详情 /discover/[kind]/[id]、选题工坊 /topics/[id] 共用同一份草稿。允许有想法的人直接进工坊，不强迫逐页填写。
D 输入「想拍点下班带饭的东西」，不露脸，只拍手。最多追问两次。45 分钟可拍整顿焖饭的清洗成本，改为 10 分钟只拍备菜。标题承诺、证据和第一镜一起变，手改保留，可撤销。具体台词只放示例数据。再用收纳和通勤检查不串题。
A 没想法时，首页最多给首选、省事备选、小实验三条，可继续上次草稿。
B 从广场筛选、收藏热点，到详情查看出处、原话和解读，选定角度后保留来源，返回恢复筛选位置。
C 粘贴参考链接，模拟字幕拆解和失败转贴文字。只借开场与转折结构，使用自己的素材。
E 从上期续拍。有示例评论「换厨房剪能少洗一件吗？」时可引用。只有播放量时标为个人假设，不能虚构评论。

【验收与交接】
桌面 1440×900、窄屏 390×844 下，有效草稿首屏可见承诺、证据摘要、第一镜和「就拍这条」。点击一次打开本地只读分镜。测试返回、刷新、撤销、切换账号、连点、空态、失败重试和深浅主题。
直接启动前端示例模式。start.ps1 会执行数据库迁移，本轮不要用它启动原型。新增 frontend/e2e/v31-prototype.spec.ts，验证五条路径且没有真实业务 API 或模型请求。在 frontend 依次运行 npm run typecheck、npm run lint、npm run build。启动示例前端，用实际地址设置 E2E_BASE_URL，运行 npm run test:e2e -- v31-prototype.spec.ts。处理本次引入的问题，分别说明通过、失败和未验证项。
交付可运行入口、命令、五条体验路线、桌面及窄屏截图、变更文件和模拟项清单。写入 docs/V3_1_HANDOFF.md，下一项是 S2 的 R1 低粉误判回归。完成 M1 后停下供我体验，不进入 S2 至 S7，不推送远程。
```
