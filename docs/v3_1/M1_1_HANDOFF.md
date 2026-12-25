# StreamerHelper V3.1 · M1.1 体验交接

2026-12-21 · KernelStudio · `main` · HEAD `fd17964cbc3a1226e736db50d4e5995cbb2a7d49`

[本机打开首页](http://127.0.0.1:3101/)　[先看焖饭案例](http://127.0.0.1:3101/discover/signal/one-pot)　[全部验收图](m1_1/after/)

本轮停在 M1 的体验验收。应用在原 Next.js 工作区内，沿用左侧导航、主题、账号、助手及路由。首页可以直接选一条建议，详情可以比较创意，工坊可以对照作品开场和现场第一步。「就拍这条」只打开本机分镜，单次预演会把选题标为待拍。当前没有制作进度、正式画布或发布回执。

![首页主推荐和两个备选](m1_1/after/1440-light-home.jpg)

## 最值得试的五条路径

以「下班带饭」示例账号进入。窄屏点左上角菜单切换账号或主题。旧草稿、收藏和筛选会保留，若看不到同一条推荐，可以用下面的地址直接进入。

| 入口 | 怎么走 | 要看什么 |
| --- | --- | --- |
| A 完全没想法 | [首页](http://127.0.0.1:3101/) → 今日首选 → 看看怎么拍。也试试省事备选、小实验或「新手日记」 | 不填写想法也有主推荐、材料和依据。点击评论追溯原作，点击主按钮直达工坊。试过分镜后回首页，会出现待拍作品和下一步。 |
| B 看到机会 | [广场](http://127.0.0.1:3101/discover) → 为我推荐 → [一锅焖饭](http://127.0.0.1:3101/discover/signal/one-pot) → 选清点、计时或备菜 → 用这个角度 | 对照原作、评论和推断。点移除评论引用、修改解读或自写角度，再核对工坊的来源。窄屏底栏「3 个角度」可跳到具体方案。 |
| C 借参考结构 | [拆解视频](http://127.0.0.1:3101/discover?tab=imitate) → 填入示例链接 → 模拟提取字幕 → 点开场取消勾选 → 输入「我的地铁通勤」 → 借用所选结构 | 预演只借转折。原话保存在来源，成片用自己的记录。另一条路径选「模拟无字幕」，可重试、手贴两句，或只用自己的材料。 |
| D 一句话想法 | 输入「想拍点下班带饭的东西」→ 生成选题 → 就拍这条 → 现场拍摄顺序 → 返回选题 → 10 分钟 → 应用变化 | 比较水槽与案板。再试撤销、刷新、重做，或先手改成「整顿饭到底花多少时间？」再缩短。冲突会阻止直接应用，可以换回建议或取消修改。 |
| E 上期续拍 | [复盘](http://127.0.0.1:3101/?from=review) → 有观众追问或仅有播放量 → 用这个方向续拍 | 有追问时保留示例原话和实发版 ID。只有播放量时可以自拟假设和唯一变量。留空时示范「换厨房剪能少洗一件吗？」。同菜谱、同份量、两次独立清点，结果留空。 |

## 现场怎么拍

| 需要做的判断 | 45 分钟，记录一顿焖饭 | 10 分钟，记录备菜 |
| --- | --- | --- |
| 观众先看什么 | 饭后水槽，先问一锅饭是否只洗一个锅 | 俯拍空案板，问还没下锅用了几件 |
| 手机先摆在哪里 | 台面上方，拍空案板到第一刀。再拍开盖盛饭，饭后补水槽 | 在案板上方，连续拍用具放下、切菜、排开清点 |
| 如何取证 | 同一顿饭从备菜到清洗，用一件留一件，洗一件移一件 | 最后一刀就结束，只数实际用过的备菜工具 |
| 成片节奏 | 4 镜约 19 秒。水槽开头对应现场第 3 镜 | 3 镜约 13 秒。现场和成片都从案板开始 |
| 拍完再填 | 本次要洗 __ 件。单次清点不能说明比别的做法省事 | 备菜共用 __ 件。保留完整问题供恢复，不承诺整顿饭结果 |
| 发布后关注 | 有人质疑漏算什么 | 大家想省掉哪件备菜工具 |

切换「顺序记录」会调整镜头排序和分段记录。「同条件对比」需要对照材料，缺少对照只能记录本次。「生活化分享」加入亲历困扰和便签。开场前 3 秒、实际拍摄顺序与预计成片时间分开显示。点缩略图或用左右方向键查看机位、动作、口播、证据和完成条件。

![同一组镜头在现场的顺序](m1_1/after/1440-light-on-set.jpg)

## 旧版诊断与改版取舍

改动前在真实 M1 服务上走完了 A 至 E，保存 1440×900、390×844 各五张截图。保留了有效的本地草稿、引用、账号隔离、跳过恢复、手改锁定、失败重试和幂等确认。主要问题在于创作者要自己拼出行动顺序。

| 页面 | 观察与取舍 | 旧版 | M1.1 |
| --- | --- | --- | --- |
| 首页 | 输入区与三张等权卡让人先想关键词。保留短输入，给一条带依据的主推荐更多画面，两条备选各自说明代价。 | [桌面](m1_1/before/1440-home.png) · [手机](m1_1/before/390-home.png) | [桌面](m1_1/after/1440-light-home.jpg) · [手机](m1_1/after/390-light-home.jpg) |
| 广场 | 旧版需逐条点进详情找需求。新列表直接展示问题、原作、可补拍处，每次四条。升温按相邻两小时样本增量排序，观众在问优先展示原话或搜索词，跨圈写清如何迁移。 | [桌面](m1_1/before/1440-discover.png) · [手机](m1_1/before/390-discover.png) | [桌面](m1_1/after/1440-light-discover.jpg) · [手机](m1_1/after/390-light-discover.jpg) |
| 爆点详情 | 旧抽屉折叠了需求和结构，选项偏抽象。改为有独立地址的宽弹层，桌面并排看依据和方向。手机先看证据，可直接跳到角度区。 | [桌面](m1_1/before/1440-detail.png) · [手机](m1_1/before/390-detail.png) | [桌面](m1_1/after/1440-light-detail.jpg) · [手机](m1_1/after/390-light-detail.jpg) · [角度](m1_1/after/390-light-angles.jpg) |
| 工坊 | 旧版把成片开头当作拿起手机的第一步。现在并排显示 9∶16 静帧和方案，单列强调现场第一步，窄屏固定确认按钮。 | [桌面](m1_1/before/1440-workshop.png) · [手机](m1_1/before/390-workshop.png) | [桌面](m1_1/after/1440-light-workshop.jpg) · [手机](m1_1/after/390-light-workshop.jpg) |
| 分镜 | 原来的文字顺序没有现场次序和完成条件。改为同一组镜头两种排序，点选查看。真实数据没有填入前不展示实测结论。 | [桌面](m1_1/before/1440-shots.png) · [手机](m1_1/before/390-shots.png) | [桌面](m1_1/after/1440-light-shots.jpg) · [手机](m1_1/after/390-light-shots.jpg) |

助手由用户打开。桌面可以固定，未固定时临时展开，移动端保留顶栏入口。工坊建议直接使用当前草稿计算可选方案，可以先预览再应用。导航区分选题草稿、待拍作品和已发布样例。待拍仅表示已看过分镜，未推断已经动手拍摄。

只读核对了本机 HoroMate 的新媒体入口及趋势、证据与拆解相关技能，采用原话、推断和建议分开呈现的做法。原作图、首选画面、开场和现场动作按不同用途取材。新增主图和三张分镜图集为生成式示意图，运行时只读本地文件。未复制其他产品素材。

## 页面、组件和数据流

| 位置 | 承担的工作 |
| --- | --- |
| `frontend/src/components/AppShell.tsx`、`v31/Navigation.tsx`、`v31/UI.tsx`、`frontend/src/app/v31.css` | 仅示例启用的新布局，最近创作、主题、助手、键盘焦点、对话框与本地图集。保留原导航和 CopilotContext。 |
| `v31/Home.tsx`、`v31/Reference.tsx` | 今日提案、快捷条件、继续创作、两种反馈分支、模拟字幕与主题预演。视频入口仍走原 VideoImitationWorkbench 的示例分支。 |
| `v31/Discover.tsx`、`v31/Detail.tsx` | 五个发现视角、管理和筛选、滚动恢复、引用、解读与角度选择。详情使用原动态路由。 |
| `v31/Workshop.tsx`、`v31/Storyboard.tsx` | 预演、手改、条件差异预览、冲突处理、时长、现场第一步、镜头选择与两种排序。 |
| `v31/ExampleContext.tsx`、`frontend/src/lib/v31/local.ts` | 按账号保存偏好、输入、筛选、草稿与历史，在浏览器刷新后恢复。重复确认幂等，过期写入提示重新载入。 |
| `frontend/src/lib/v31/{signals,samples,stories}.ts`、`frontend/public/v31/` | 示例账号、8 条本地线索、13 个预设方向及其变体、6 个本地图片文件。通用交互和具体台词分开。 |
| `frontend/src/lib/v31/{planner,types}.ts`、[数据契约](../contracts/v3_1/README.md) | 生成、重算、字段锁、顺序和范围校验、兼容旧预览。新旧样例可分别查看 [M1.1](../contracts/v3_1/idea-m1-1.json) 和 [M1](../contracts/v3_1/idea.json)。 |
| `frontend/e2e/v31-prototype.spec.ts` | 保留旧版验收意图，增加三题材、镜头同一性、条件联动、创意差异、取消引用、兼容及键盘测试。 |

### 从热点到选题

1. `/discover/signal/[id]` 用本地线索还原作者、时间、原文和样本。陈述、评论或搜索词、需求推断、可拍建议分别展示。采样数是示例作品数量，不能推导真实平台热度。
2. 详情按账号和线索 ID 保存选中方向、手写角度、解读和两个引用开关。保留的原作与评论分别进入 `source_refs`，各带记录 ID 和定位快照。取消引用后不再放入当前引用列表。回到角度选择时沿用当前引用状态。撤销历史可以恢复取消前的选择。
3. 五条路径分别生成 `blank`、`signal`、`reference`、`idea`、`follow_up` 种子。统一经过 ExampleContext 的 start、newDraft 和 localAdapter.save，进入 `/topics/[id]`。原话保存在 `raw_input`，选择与初始问题保存在 `decision`，用户自写的角度和改过的需求会锁定。
4. 条件改变先用预览适配器产生候选，应用后才写入同一草稿。保留锁定值时检查出镜和样例观察范围。取景与自写内容不能对应时用构图提示。来源详情还保留初始判断，避免把旧问题当作当次承诺。
5. 确认后从同一候选读取 `storyboard`。数组是成片顺序，`capture_order` 是现场顺序，`film_seconds` 是建议剪辑时长。旧版仅有 `shots` 的记录能打开，现场排序要先预览并采用新版。所有 `confirmation` 保持空值。

### 题材与边界

- [收纳详情](http://127.0.0.1:3101/discover/signal/drawer)提供示例搜索词，没有评论。比较削皮刀换位置前后挪开的不同物品，10 分钟只拍一次翻找。[工坊](m1_1/after/drawer.jpg) · [现场](m1_1/after/drawer-order.jpg)
- [通勤详情](http://127.0.0.1:3101/discover/signal/train)记录闸机、到站台和车门打开三个时刻，10 分钟只记录候车。也可把分段方法迁移到做饭。[工坊](m1_1/after/train.jpg) · [现场](m1_1/after/train-order.jpg)
- [时间变化](m1_1/after/compare-time.jpg) · [参考视频迁移](m1_1/after/video.jpg) · [有追问](m1_1/after/review.jpg) · [仅播放量](m1_1/after/hypothesis.jpg) · [续拍](m1_1/after/follow.jpg) · [固定助手](m1_1/after/assistant.jpg)
- 开放式输入保留主题，未匹配题材用通用取景网格和操作模板，不编造来源。例句「表格去重」「阳台栽迷迭香」「通勤包里带什么」可检查是否混入其他题材。示例只用有限关键词，无法理解全部自然语言，也无法穷尽手写承诺和实际条件之间的矛盾。
- 真实交互包括筛选、收藏、跳过、选择、编辑、条件预览、应用、撤销与重做、切换镜头和本机持久化。重选回到相应入口，原草稿仍留在历史列表。浏览器存储被禁用时会提供重试。「重置示例」会提示确认并清除当前站点两个示例账号的本机内容。
- 账号、线索、搜索词、评论、播放记录、热度、字幕、结构分析、推荐和助手均为本地样例或确定性规则。粘贴的链接不会被访问。图片是静态构图，未渲染视频、实测耗时或计算真实效果。建议使用示例内容，草稿与输入保存在当前浏览器的 localStorage 中。

## 启动与验收

直接打开 [3101](http://127.0.0.1:3101/) 即可。以下命令用于以后重启。开发模式与构建使用同一示例目录 `.next-example`，不要同时运行。不要用会自动运行迁移的 `start.ps1`。

```powershell
Set-Location D:\streamerhelper\frontend
$env:NEXT_PUBLIC_V31_EXAMPLE='1'
$env:NEXT_TELEMETRY_DISABLED='1'
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
node.exe .\node_modules\next\dist\bin\next start -H 127.0.0.1 -p 3101
```

开发时可用 `npm.cmd run dev -- -p 3101`。复测时在第二个终端执行下列命令，省略 `V31_CAPTURE` 可以保留现有验收图。

```powershell
Set-Location D:\streamerhelper\frontend
$env:E2E_BASE_URL='http://127.0.0.1:3101'
$env:V31_CAPTURE='1'
npm.cmd run test:e2e -- v31-prototype.spec.ts --fully-parallel --workers=2
```

## 实际结果与截图

- 类型检查通过，Lint 无警告和错误，生产构建通过，生成 15 个静态页面。示例服务首页响应 200，直接访问隔离探测路径 `/api/v31-example-isolation-check` 响应 403。
- Chromium 上运行 34 个用例，全部通过，最后一次用时 30.1 秒。网络断言覆盖浏览器异常、非预期 WebSocket、跨域和业务请求。包括双击幂等、旧版草稿、账号隔离、失败重试、重选、焦点恢复，以及所有详情预设方向在两种时间和四种表达方式下的镜头数据校验。
- 实查桌面和移动截图，修复窄屏编辑按钮多出的 6 像素、底栏遮住拍法、镜头计数换行、厨房剪被裁切、首页重选误回热点、缩短时间仍显示旧拍法等问题。10 分钟筛选直接展示短拍法。下表共 60 张，另有 10 张专项图、10 张旧版图。
- 浏览器测试采用 Windows 本机 Chromium 的 CSS 视口。没有在真机、Safari、Firefox 或读屏软件上实测。没有执行需要真实采集、业务写入或模型调用的旧版全链路测试，也没有实拍核实各方案可用时间。正式后台服务、账号、迁移及发布不在本轮范围。

| 视口与主题 | 首页 | 灵感 | 详情 | 工坊 | 分镜 |
| --- | --- | --- | --- | --- | --- |
| 1440×900 · 浅色 | [首页](m1_1/after/1440-light-home.jpg) | [广场](m1_1/after/1440-light-discover.jpg) | [依据](m1_1/after/1440-light-detail.jpg) | [45 分钟](m1_1/after/1440-light-workshop.jpg) · [10 分钟](m1_1/after/1440-light-prep.jpg) | [现场](m1_1/after/1440-light-on-set.jpg) · [成片](m1_1/after/1440-light-shots.jpg) |
| 1440×900 · 深色 | [首页](m1_1/after/1440-dark-home.jpg) | [广场](m1_1/after/1440-dark-discover.jpg) | [依据](m1_1/after/1440-dark-detail.jpg) | [45 分钟](m1_1/after/1440-dark-workshop.jpg) · [10 分钟](m1_1/after/1440-dark-prep.jpg) | [现场](m1_1/after/1440-dark-on-set.jpg) · [成片](m1_1/after/1440-dark-shots.jpg) |
| 1280×800 · 浅色 | [首页](m1_1/after/1280-light-home.jpg) | [广场](m1_1/after/1280-light-discover.jpg) | [依据](m1_1/after/1280-light-detail.jpg) | [45 分钟](m1_1/after/1280-light-workshop.jpg) · [10 分钟](m1_1/after/1280-light-prep.jpg) | [现场](m1_1/after/1280-light-on-set.jpg) · [成片](m1_1/after/1280-light-shots.jpg) |
| 1280×800 · 深色 | [首页](m1_1/after/1280-dark-home.jpg) | [广场](m1_1/after/1280-dark-discover.jpg) | [依据](m1_1/after/1280-dark-detail.jpg) | [45 分钟](m1_1/after/1280-dark-workshop.jpg) · [10 分钟](m1_1/after/1280-dark-prep.jpg) | [现场](m1_1/after/1280-dark-on-set.jpg) · [成片](m1_1/after/1280-dark-shots.jpg) |
| 390×844 · 浅色 | [首页](m1_1/after/390-light-home.jpg) | [广场](m1_1/after/390-light-discover.jpg) | [依据](m1_1/after/390-light-detail.jpg) · [角度](m1_1/after/390-light-angles.jpg) | [45 分钟](m1_1/after/390-light-workshop.jpg) · [10 分钟](m1_1/after/390-light-prep.jpg) | [现场](m1_1/after/390-light-on-set.jpg) · [成片](m1_1/after/390-light-shots.jpg) |
| 390×844 · 深色 | [首页](m1_1/after/390-dark-home.jpg) | [广场](m1_1/after/390-dark-discover.jpg) | [依据](m1_1/after/390-dark-detail.jpg) · [角度](m1_1/after/390-dark-angles.jpg) | [45 分钟](m1_1/after/390-dark-workshop.jpg) · [10 分钟](m1_1/after/390-dark-prep.jpg) | [现场](m1_1/after/390-dark-on-set.jpg) · [成片](m1_1/after/390-dark-shots.jpg) |
| 375×812 · 浅色 | [首页](m1_1/after/375-light-home.jpg) | [广场](m1_1/after/375-light-discover.jpg) | [依据](m1_1/after/375-light-detail.jpg) · [角度](m1_1/after/375-light-angles.jpg) | [45 分钟](m1_1/after/375-light-workshop.jpg) · [10 分钟](m1_1/after/375-light-prep.jpg) | [现场](m1_1/after/375-light-on-set.jpg) · [成片](m1_1/after/375-light-shots.jpg) |
| 375×812 · 深色 | [首页](m1_1/after/375-dark-home.jpg) | [广场](m1_1/after/375-dark-discover.jpg) | [依据](m1_1/after/375-dark-detail.jpg) · [角度](m1_1/after/375-dark-angles.jpg) | [45 分钟](m1_1/after/375-dark-workshop.jpg) · [10 分钟](m1_1/after/375-dark-prep.jpg) | [现场](m1_1/after/375-dark-on-set.jpg) · [成片](m1_1/after/375-dark-shots.jpg) |

## 产品验收时需要确认

1. 首页已有待拍作品时，是否将「继续创作」移到今日首选之前。当前优先帮助不知道拍什么的人，待拍内容放在推荐下方与最近创作里。
2. 手机详情优先看证据是否合适。当前底栏显示选中问题，可直接使用，也可跳到 2 至 3 个具体角度再挑。
3. 「就拍这条」是否足以表达进入分镜预览。当前只将选题标为待拍，未确认立项。还需要决定以后是否单独增加正式立项确认，以及是否默认打开现场顺序。

## 正式工程需承接

保留 TopicDraft 的项目与账号所有权、引用快照、字段来源和锁、原题、候选与版本校验。以后接入真实数据要能追到采样时间窗口、原始材料、授权范围和实际反馈，提供缺证据与失效引用的降级状态。候选需交付结构化镜头、素材定位和结果占位。独立 `topic_drafts` 只管立项前，正式确认需幂等。立项后由 CanvasGraph 编辑唯一制作正文，ProductionDraft 与 DraftVersion 只在导出或发布时生成只读快照。

本轮没有新建表、执行迁移、连接付费模型、向外发送内容或提交推送 Git。保留接手前已有的两份依赖锁文件改动、根目录大纲和用户指南，后续工作从当前工作树继续。
