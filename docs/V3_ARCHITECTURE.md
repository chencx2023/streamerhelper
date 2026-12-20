# 爆点内核工坊 KernelStudio V3 — 架构与体验重塑契约

> 本文档是 V3 重构的**唯一架构真相源**，供 4 个独立子对话共享与对齐。所有后续实现均须遵守本契约的减负原则、数据协议与验收标准。

---

## 0. V3 产品哲学与“减负铁律”

V2 的本质问题是做成了**给运营/程序员看的 ERP 后台**（7 个顶部页签、满屏专业黑话与表单、创作台堆满文字墙）。V3 回归创作者第一性原理：**从一句模糊想法出发，由右侧 AI 副驾驶协同思考，在中央自由画布上把视频一点点搭出来。**

### 五条不可违背的体验铁律
1. **AI 辅助人，而不是吐文字墙**：所有方法论（选题反问、平台推流、表达形式、前 3 秒钩子、局部改稿、可行性检查）全部沉淀为后端 **DSH Skills & Tools**；前台只展示创作者真正要看的内容，有疑问直接在右侧对话框问 AI。
2. **绝不逼用户填大长表单**：人设档案 80% 走合理默认值 + 从日常聊天自动沉淀记忆，仅留 2~3 个最核心的直白字段（如“你是谁/发哪个平台/禁忌风格”）。
3. **禁止程序员/运营黑话暴露在主界面**：主界面彻底清理「切入方式」「制作包」「局部导演」「三种前三秒开场墙」「单客户脱敏 JSON」「SQLite 一致性快照」「采集任务错误日志」「模型调用日志」等术语（运维/备份项全部收进设置弹窗的「开发者高级选项」折叠区）。
4. **热点必须“有血有肉”**：每张灵感卡片必须让用户 3 秒看懂**发生了什么事 + 网友在吐槽/共鸣什么**（真实封面/配图 + 一句话看懂 + 正文摘要 + 高赞热评），禁止大片「未获取正文」「B 站只有 4 条」的空壳条目。
5. **先定发布平台，再做视频结构**：抖音（完播/3秒钩子/30~60s 紧凑节奏）、小红书（封面点击/搜索关键词/收藏干货/图文滑卡）、B 站（信息密度/章节结构/2~6分钟深度互动）推流机制完全不同，必须前置到平台策略节点与 AI Skill 中。

### 六大成熟产品核心工作逻辑吸收（不止学 UI，更学底层闭环）
深度拆解 **小云雀 AI、度加 AI、轻抖、创作猫、抖音热点宝** 后，V3 将以下经过海量创作者验证的实战机制融入底层架构（全部通过 Skills 与轻触发器按需呈现，绝不堆回表单）：

1. **「低粉爆款」优先于盲目抄大 V（源自抖音热点宝 / 巨量算数）**：
   - 大 V 爆款靠粉丝托底难以复制；真正能跑通算法冷启动阶梯推流的是 **低粉爆款**（低粉丝量跑出高播放/高互动）。灵感广场对 B 站/抖音等热点优先标注高粉播比/高互动率与「飙升潜力」信号，帮素人新号找到真正可复制的蓝海选题。
2. **「连线 = 显式上下文参考」（源自小云雀画布底层逻辑）**：
   - 画布节点间的连线不只是视觉装饰，而是**真实的依赖图（Reference Graph）**：`[爆款拆解骨架]` + `[热点评论]` → 连线至 `[平台策略节点]` → 连线至 `[分镜镜头 1→2→3→4]`。DSH Agent 调用工具生成或改写下游镜头时，**严格沿连线读取上游节点作为参考上下文**；且所有上传/生成素材自动沉淀进左侧「项目资产库」，画布删除也不丢失。
3. **「链接提文案 → 拆爆款骨架 → 套壳换血重构」（源自小云雀爆款复刻 + 轻抖/创作猫提文案）**：
   - 创作者最顺手的起点是「复制一条刷到的爆款视频/笔记链接丢进来」：自动提取纯口播逐字稿（字幕/ASR）+ 拆解时间轴骨架（`0-3s 钩子 → 情绪/痛点拉扯 → 干货/反转 → 结尾引导` + 镜头节奏）→ **保留骨架，换入创作者自己的新主题与人设**，生成原创不跑偏的新分镜。
4. **「热点一键意图转译 + 修改偏好自动回流」（源自度加 AI）**：
   - 点击冰冷热搜词时，不直接甩空壳页面，而是快速提供 2~3 个大白话切入角度（科普揭秘 / 亲身避坑 / 反差吐槽）；同时记录用户在画布上的真实改稿习惯（删了哪些词、喜欢什么句长），静默回流进 `dsh-plugin-creator-memory`，实现“越用越懂你”。
5. **「发布前违禁词/限流扫雷 + 开拍网页提词器」（源自轻抖 / 创作猫刚需工具箱）**：
   - **合规扫雷 Skill**：内置广告法极限词与平台常见限流/违禁词库，导出或发布前一键高亮风险词并给出合规同义替换，防止莫名 0 播放；
   - **一键「🎥 开拍提词器」**：在画布定稿后直接全屏开启大字滚动提词（支持调字号、按 3.5~5 字/秒调速、镜像模式、空格暂停、同步显示当前镜号与动作提示），创作者不用切换第三方 App 就能立刻开拍。
6. **「平台阶梯推流 4 指标归因复盘」（源自抖音热点宝推流漏斗）**：
   - 发布日历填完数据后，右侧 AI 按「曝光点击（封面/标题/飙升话题）→ 3 秒留存与完播（开头/节奏）→ 点赞评论（情绪/互动钩子）→ 转粉（人设辨识度/连载期待）」四层漏斗做大白话归因，直接把诊断结论变成下一期画布的起点建议。

---

## 1. 总体技术架构（DSH 内核 + React Flow 画布 + FastAPI 数据层）

本机已核实运行环境：`Node.js v24.13.0`、`npm 11.6.2`（Windows PowerShell 需用 `npm.cmd`）、`Python 3.12.7`（`backend/.venv`）、`@deepseek-ai/dsh`（最新 `0.3.0-rc.4`）、`@xyflow/react`（最新 `13.1.0`）。用户真实 DeepSeek API Key 已本地加密保存在 `data/.llm_vault.json`（**严禁在任何日志、回复或提交中输出明文**）。

```mermaid
flowchart LR
    subgraph UI["Next.js 14 极简创作前台 (127.0.0.1:3000)"]
        L["可折叠极简左侧栏\n✨ 创作首页\n🎨 自由画布\n🔥 灵感与爆款\n🧩 技能 / 📅 日历\n我的项目列表\n👤 轻档案 / ⚙️ 设置弹窗"]
        C["中央沉浸工作区\n• 小云雀风 Prompt-First 对话盒\n• 度加风 3×2 创作热点条\n• @xyflow/react 自由节点画布\n• 图文瀑布流 & 发布日历"]
        R["右侧常驻 AI 副驾驶\n• 多轮流式对话\n• @引用热点 & 节点上下文感知\n• 快捷 Skill 触发胶囊"]
    end

    subgraph DSH["DeepSeek-Harness (DSH 0.3.x) Agent 内核 (127.0.0.1:3080)"]
        CORE["Cordis 插件微内核\n事件溯源 Session + Fork"]
        SKILLS["内置 SKILL.md 技能集\n• idea-clarifier\n• platform-strategy\n• storyboard-director\n• style-imitation"]
        PLUGINS["自定义 & 生态插件\n• dsh-plugin-canvas-tools\n• dsh-plugin-creator-memory\n• dsh-plugin-hotspots\n• 大肥鱼视频看片拆解插件"]
    end

    subgraph DATA["FastAPI + SQLite 数据与媒体层 (127.0.0.1:8000)"]
        API["REST / SSE API\n• 热点富化与缓存\n• CanvasGraph 持久化\n• 视频字幕/ASR/抽帧服务\n• 排期日历 & 加密密钥库"]
        DB[("SQLite + FTS5\nkernelstudio.db")]
    end

    R <-->|"HTTP / WebSocket / SSE"| CORE
    C <-->|"画布实时读写 & 同步事件"| API
    CORE --> SKILLS
    CORE --> PLUGINS
    PLUGINS <-->|"工具调用 (defineTool)"| API
    API --> DB
```

### 三层职责清晰解耦
1. **Next.js 前台（`frontend/`）**：专注极简视觉与 `@xyflow/react` 自由缩放节点画布；不堆业务逻辑表单；通过同源代理同时连接 FastAPI (`:8000`) 与 DSH (`:3080`)。
2. **DeepSeek-Harness 内核（`dsh-workspace/`）**：作为真正的 **Agent 运行时**，原生承担多轮对话、Session 持久化与 Fork 分叉、动态 System Prompt 记忆注入、`SKILL.md` 技能调度、以及大肥鱼社区/自研插件的热插拔扩展。
3. **FastAPI + SQLite 服务（`backend/`）**：承担稳定可靠的业务数据存储（热点库、画布节点图 `canvas_graphs`、对标博主/视频解析库 `video_references`、发布日历、加密密钥 Vault `data/.llm_vault.json`）与 Python 媒体处理（网页/热评抓取、字幕/语音转写、关键帧拼接）。

---

## 2. 极简三栏 UI 信息架构（深度借鉴小云雀 AI + 度加 AI + 可灵画布）

> **核心交互标杆**：结合 **小云雀 AI**（Prompt-First 居中大对话盒 + `@` 引用 + `技能` / `创作偏好` 内联胶囊 + `画布` 开关 + 左侧项目历史列表 + 4 卡视觉引导）、**度加 AI**（轻盈通透的 3×2 极简排号「创作热点」条）与 **可灵灵动画布**（自由缩放节点分镜画布）。深浅双主题分别对齐小云雀的高级暗黑工作室质感与度加的通透明亮质感。

### 彻底重构导航结构（从 7 个顶部页签 → 可折叠极简左侧栏）
- **左侧极简导航栏（支持一键收起，底部列出「我的项目/历史画布」列表）**：
  1. **`✨ 创作`（首页 `/` · 小云雀 + 度加融合工作台）**：
     - **首屏中央超级对话盒（Prompt-First）**：
       - 顶部轻切换当前发布平台 Agent 模式：`[抖音短视频 | 小红书图文 | B站中长]` — `聊聊创作想法`；
       - 引导语：`开始创作前，先和助手把模糊想法聊清楚，生成的结果会更符合平台推流与你的风格`；
       - 输入框底栏集成紧凑胶囊：**`+`（粘贴链接/上传素材）**、**`@`（引用某条热点/对标视频/个人素材）**、**`技能 v`（显式选择 DSH Skill）**、**`创作偏好 v`（弹出博主轻偏好，替代大长表单！）**、以及最右侧的 **`[○ 画布]` 开关**（开启后发送即直接进入「自由画布 + 右侧 AI」双栏创作态）。
     - **输入框下方一排圆角图标快捷入口**：`创建画布`、`爆款复刻（看片拆解）`、`热点选题`、`分镜导演`、`推流诊断`；
     - **创作热点区（参考度加 AI 极简排号条）**：清爽的 2~3 列排号热点（`1` `2` `3` 语义编号 + 标题 + 平台图标 + 热度），点击卡片弹出/展开**真实正文摘要与网友高赞热评**，一键「`@` 引入对话」或「直接开拍」；
     - **下方横向视觉卡片画廊（参考小云雀）**：展示带真实封面图的「本周高共鸣图文爆点」与「已拆解对标视频风格卡」，点击直接复用；
     - **首次使用轻引导弹窗（可跳过，参考小云雀）**：4 张精致视觉场景卡（`从聊模糊想法开始` / `从实时热点开始` / `从爆款复刻看片开始` / `从自由画布开始`），彻底取消逼人填表的“首次 5 问”。
  2. **`🎨 自由画布`（`/canvas` · 参考可灵灵动画布 + 小云雀右侧 Agent）**：
     - 进入任意创作项目或在首页打开 `[画布]` 开关后呈现「**极简左栏（默认可收起） + 中央 `@xyflow/react` 自由缩放节点画布 + 右侧常驻 DSH AI 副驾驶**」；
     - 顶部仅留极简工具条：作品标题 + 平台快切（抖音/小红书/B站）+ 一键整理排版 + 导出实拍分镜（Markdown / CSV）；
     - **完全删除**旧创作台的左侧表单墙、三种开场大文字块和右侧局部导演按钮墙——全部通过画布节点轻操作 + 右侧 AI 自然对话完成。
  3. **`🔥 灵感与爆款`（`/discover` · 完整瀑布流视图）**：
     - 承接「全部多平台真实图文热点（含封面、正文摘录、高赞热评）」与「⭐ 爆款复刻（追踪的对标博主与已拆解视频库）」，用于想系统逛热点与找对标时使用。
  4. **`🧩 技能`（`/skills` · 轻量卡片展示）**：
     - 直观浏览/启停 DSH 内置与后续安装的创作 Skills（如 `想法澄清`、`抖音/小红书/B站推流策略`、`分镜导演`、`爆款视频复刻`），体现 DSH 插件化优势。
  5. **`📅 发布日历`（`/calendar` · 精简美化原 `/kanban`）**：
     - 清爽的三态卡片/日历视图（构思中 → 准备拍 → 已发布），卡片只展示标题、平台图标、计划日期与核心数据小结，点击即可让右侧 AI 帮忙做大白话复盘。
- **收拢到左下角的用户与设置区（绝不占主导航）**：
  - **左下角博主头像**：打开博主轻档案抽屉（仅 3 项直白信息 + AI 从对话中记住的风格偏好列表，可一键删除/修改）；
  - **左下角 ⚙️ 设置弹窗**：首屏只放「模型提供方 + 快捷模型（含 `deepseek-chat` / `deepseek-flash` / `deepseek-reasoner`）+ API Key + 一键测试」；原 SQLite 备份、脱敏 JSON、数据源运维开关与日志全部收进折叠区「开发者与高级维护」。

> **兼容策略**：原有 `/radar`、`/vault`、`/personas`、`/studio`、`/kanban`、`/settings` 路由在过渡期可保留重定向或作为隐藏高级路由，不出现在极简主导航中，避免破坏历史数据。

---

## 3. DSH 插件与 Skills 契约（`dsh-workspace/`）

计划在仓库根目录新增 `dsh-workspace/` 目录，由 `@deepseek-ai/dsh` 启动管理（集成到 `start.ps1` / `启动-KernelStudio.bat` 中一键启停）。

### 3.1 五大内置创作 Skills（`dsh-workspace/skills/<name>/SKILL.md`）
| Skill 名称 | 触发场景 | 核心行为规范 |
|---|---|---|
| `idea-clarifier` | 用户给出模糊灵感（如“做题王二创拓展到别领域”）或点击热点转译 | 禁止一次性倾倒长篇大论；**每次最多反问 1~2 个大白话关键问题**（目标观众是谁？想让人看完爽/学到/共鸣？），快速收敛出 2~3 个大白话切入角度（科普/避坑/反差）与可行性判断。 |
| `platform-strategy` | 用户选定或讨论发布平台（抖音 / 小红书 / B站） | 内置三平台阶梯推流机制与 4 指标归因逻辑：抖音（前3秒停顿+高完播+30~60s强情绪/反转+飙升话题标签）、小红书（封面点击+搜索词+5~7图卡干货收藏）、B站（信息密度+章节结构+2~6min可复现案例与弹幕互动），主动输出差异化建议并更新画布 `strategy` 节点。 |
| `storyboard-director` | 创意已明确，生成或修改分镜脚本 | 参考专业短视频/可灵/小云雀分镜导演结构，**严格沿画布连线读取上游灵感/对标骨架/策略节点作为上下文**，依次安排第1镜（视觉+语言钩子）→ 第2镜（场景代入/冲突）→ 第3镜（核心干货/证据/反转）→ 第4镜（落地行动/互动评论）；必须直接调用 `canvas_*` 工具写入画布节点而非只在聊天框输出大段纯文本。 |
| `style-imitation` | 用户提供喜欢的博主或视频链接（「爆款复刻 / 提文案」） | 结合看片工具提取的纯逐字稿（提文案）与关键帧画面，拆解时间轴骨架（前3秒钩子、情绪转折点、镜头景别与切换节奏、口播语气），支持「保留爆款骨架 + 替换成用户新主题」的原创套壳重构，写入画布 `source` 对标节点。 |
| `compliance-and-review` | 导出分镜前扫雷或发布后填完数据复盘 | ① 扫描广告法极限词与抖音/小红书/B站常见限流违禁词，给出逐词合规替换；② 按平台阶梯推流漏斗（曝光→完播→互动→涨粉）做大白话复盘归因并输出下一期单一优化建议。 |

### 3.2 核心 DSH 插件（`dsh-workspace/plugins/`）
1. **`dsh-plugin-canvas-tools`**：通过 `defineTool` 向 DSH 注册画布操控工具，直接调用 FastAPI Canvas API：
   - `canvas_get_graph(graph_id)`：读取当前画布所有节点与连线（含每个节点的上游引用链 `upstream_context`，实现小云雀式「连线即参考上下文」）；
   - `canvas_create_storyboard(graph_id, platform, title, strategy, shots[])`：一次性生成完整「策略节点 → 镜头1 → 镜头2 → ...」标准节点图并自动连线；
   - `canvas_update_node(graph_id, node_id, patch)`：精准修改某一镜的画面描述、口播台词、屏幕字或时长；
   - `canvas_add_branch(graph_id, from_node_id, branch_label, shot_data)`：从任意镜头拉出 AB 对比分支节点并连线；
   - `canvas_delete_node(graph_id, node_id)`：删除冗余节点并修复连线；
   - `script_compliance_check(graph_id)`：扫描整张画布的口播与屏幕字，标记广告法极限词/平台限流违禁词并返回合规替换建议。
2. **`dsh-plugin-creator-memory`**：
   - 使用 DSH 的函数式动态 System Prompt 注入能力，每轮对话自动注入当前博主的轻档案 + 已沉淀偏好（不超过 300 字，高缓存命中）；
   - 注册 `creator_remember_preference(fact)` 工具：当用户在聊天里随口说出“我不想露脸”“我语速快喜欢毒舌一点”，AI 自动记住并持久化，用户再也不用去人设页填表单。
3. **`dsh-plugin-hotspots`**：
   - 注册 `hotspots_search(platform, keyword)`、`hotspots_get_detail(signal_id)`，让 AI 在聊天中可以直接翻阅当前入库的真实热点正文与高赞评论。
4. **视频“看片拆解”插件（子对话 4 接入）**：
   - 借鉴/集成 `Aurum807/dsh-bilibili-video-summary` 与 `jackey670/dsh-douyin-whale`：支持 B 站公开字幕提取 + `faster-whisper` 音频转写回退 + FFmpeg 等间隔抽帧拼图，输出结构化视频拍摄拆解供画布复用。

---

## 4. 自由缩放节点画布数据契约（`@xyflow/react`）

### 4.1 后端新增持久化表（Alembic 迁移）
- **`canvas_graphs`**：`id`, `project_id`, `account_id`, `title`, `platform` (`douyin` | `xiaohongshu` | `bilibili`), `dsh_session_id`（绑定专属 DSH 会话，支持切作品自动恢复聊天记录）, `nodes_json`, `edges_json`, `viewport_json`, `version`（乐观锁/实时同步版本号）, `created_at`, `updated_at`。
- **`video_references`**（子对话 4）：`id`, `project_id`, `platform`, `url`, `author_name`, `title`, `cover_url`, `duration_sec`, `transcript_json`, `keyframe_grid_path`, `style_analysis_json`, `created_at`。

### 4.2 画布 4 类标准节点 Schema（`nodes_json`）
```json
{
  "id": "node_shot_1",
  "type": "shot",
  "position": { "x": 420, "y": 160 },
  "data": {
    "shotIndex": 1,
    "role": "hook",
    "durationSec": 5,
    "camera": "近景俯拍白纸，红笔圈出两个数字",
    "spoken": "两千块买你每个月五十五小时，你卖不卖？",
    "screenText": "2000元 vs 55小时",
    "tips": "第一秒无寒暄直接进动作",
    "branchLabel": ""
  }
}
```
- `type: "source"`（灵感 / 对标节点）：`title`, `platform`, `coverUrl`, `summary`, `hotComments[]`, `styleTags[]`, `url`
- `type: "strategy"`（平台策略节点）：`platform`, `targetAudience`, `coreMessage`, `recommendedDuration`, `algorithmFocus[]`（如完播/收藏/搜索词）, `formatName`
- `type: "shot"`（分镜镜头节点）：`shotIndex`, `role` (`hook` | `setup` | `proof` | `climax` | `cta`), `durationSec`, `camera`, `spoken`, `screenText`, `tips`, `branchLabel`
- `type: "note"`（创作者随手贴/灵感便签）：`title`, `content`

### 4.3 画布与右侧 AI 实时同步机制
- 每次 AI 通过 `canvas_*` 工具修改 SQLite 中的 `canvas_graphs`，FastAPI 递增 `version` 并通过 SSE `/api/projects/{pid}/canvases/{graph_id}/events` 推送 `graph_updated` 事件（携带变更的 `node_ids`）；
- 前端 React Flow 收到推送后平滑更新对应节点，并对刚被 AI 修改/新增的节点施加 1.5 秒柔和光晕高亮，带来“AI 和你同屏协作画板”的直观手感。

---

## 5. 热点“血肉化”采集升级标准

彻底解决当前「未获取正文」「B 站热点过少」的问题：
1. **B 站多榜聚合与「低粉爆款」标识**：合并 `bilibili_popular`（25条）+ `bilibili_rank`（30条）+ `bilibili_hot`（30条）去重展示，确保 B 站可用热点稳定 ≥ 30 条；提取真实封面 `pic`、完整视频简介 `desc`、分区名、播放/点赞/投币数，计算互动率与可复制/低粉爆款标签（`low_follower_hit` / `engagement_ratio`），并对前 15 条并发拉取前 5 条高赞评论（存结构化 `hot_comments_json` 与 `cover_url`）。
2. **知乎热榜**：使用已验证 200 OK 的 `api.zhihu.com/topstory/hot-lists/total`，提取完整问题正文 `excerpt`、缩略图 `children[0].thumbnail`、回答数与热度，并对前 10 条抓取公开首条高赞回答摘要。
3. **微博 / 抖音 / 百度 / 公开链接**：
   - 百度热搜保留自带 `desc` 与 `img` 封面；
   - 微博/抖音对榜单前 15 条做轻量摘要富化（如聚合公开搜索摘要/话题导语），并**严格过滤掉无正文且无讨论价值的纯娱乐八卦**（可手动切「吃瓜/全部」查看）；
   - 前端卡片禁止把“未获取正文”这种开发调试提示直接印成大块警告——若某条仅有标题与热度，优雅降级为紧凑标题卡并提供一键「让 AI 帮我查背景」按钮。

---

## 6. 四个独立子对话实施路线图与验收标准

| 子对话 | 核心主题 | 核心交付物 | 验收标准（必过） |
|---|---|---|---|
| **子对话 1** | **DSH 底座 + 5 大 Skills + 记忆 & 画布工具插件** | `dsh-workspace/` 配置、5 个 `SKILL.md`（含 `compliance-and-review`）、`dsh-plugin-canvas-tools`（含连线上游引用解析与违禁词扫描）、`dsh-plugin-creator-memory`（含画布修改偏好自动回流）、FastAPI `canvas_graphs` CRUD + SSE、右侧联调 API 桥接、`start.ps1` 集成 | 本地成功拉起 DSH 并读取用户加密保存的 DeepSeek Key（不泄露明文）；真实发一句模糊想法（如“高中做题王二创拓展”），AI 仅反问 1~2 句关键问题并能调用 `canvas_create_storyboard` 真实写入 SQLite；pytest & ruff 全绿 |
| **子对话 2** | **小云雀/度加风极简工作台 + 热点图文/热评/低粉爆款富化** | 可折叠左侧栏 + 我的项目列表、左下轻档案/设置弹窗、首页 Prompt-First 大对话盒（`+`/`@`/`技能`/`创作偏好`/`画布`开关）+ 图标快捷入口 + 度加风 3×2 热点条（点击给出 2~3 个大白话意图切入角）+ 4 卡新手轻引导、右侧常驻 DSH 副驾驶；后端 `cover_url`/`hot_comments_json`/`low_follower_hit` 富化与 B 站 ≥30 条热点 | 首页打开干净高级、零开发黑话；B 站热点 ≥20 条且带低粉/高互动标识，点击可见真实正文与高赞评论；在首页大框发模糊想法或 `@` 热点能与真实 DeepSeek 流畅对话；前端 `typecheck` / `lint` / `build` 全绿 + 深浅双主题截图核验 |
| **子对话 3** | **`@xyflow/react` 可灵/小云雀风自由缩放画布 + 违禁词扫雷 & 提词器** | 安装 `@xyflow/react` + 自动排版库；实现 4 类自定义节点组件、「连线即显式参考上下文」、项目资产沉淀抽屉、AB 分支对比、小地图与缩放工具栏、选中节点同步给右侧 AI、SSE 实时接收 AI 修改并高亮节点、发布前违禁词一键扫雷与全屏「🎥 开拍提词器」模式、一键导出实拍脚本 | 支持鼠标缩放/拖拽/一键整理；连线上游对标/热点节点后 AI 改写下游镜头确实参考上游内容；违禁词扫描高亮替换与全屏提词器滚动可用；切抖音/小红书/B站呈现不同推流策略与分镜节奏；Playwright E2E + 桌面/移动端截图核验 |
| **子对话 4** | **「爆款复刻 / 提文案 & 大肥鱼看片」+ 阶梯推流复盘日历** | 后端视频解析服务 & DSH 看片插件（贴 B站/抖音链接一键「提文案」纯逐字稿 + 字幕/Whisper 转写 + FFmpeg 关键帧拼图 + 时间轴爆款骨架拆解落库 `video_references`，支持「保留爆款骨架换新主题」原创套壳重构并作为对标节点拖入画布）；全新 `/calendar` 发布日历 + 4 指标阶梯推流归因复盘 | 贴入真实 B 站视频链接能一键提取逐字稿、拆出前 3 秒与时间轴骨架并作为对标节点进入画布套壳重构；发布日历填完数据后右侧 AI 按 4 层推流漏斗给出大白话诊断与下期起点；全套 pytest + 前端 build + 双击 `启动-KernelStudio.bat` 一键拉起三服务无报错 |

---

## 7. 子对话 1 已落地运行端口、API 契约与插件清单（供子对话 2/3/4 无缝衔接）

### 7.1 三服务端口与启动脚本
- **FastAPI 数据与媒体层**：默认 `http://127.0.0.1:8000`（`KERNELSTUDIO_PORT`）
- **DeepSeek-Harness (DSH 0.3.0-rc.4) Agent 内核**：默认 `http://127.0.0.1:3080`（`DSH_PORT`，目录 `dsh-workspace/`，入口 `node server.mjs`）
- **Next.js 前端**：默认 `http://127.0.0.1:3000`（`FRONTEND_PORT`），通过同源 `/api/*` 代理转发 FastAPI，且专门为流式 SSE 提供无缓冲路由：
  - `POST /api/agent/chat/stream`（`frontend/src/app/api/agent/chat/stream/route.ts`）
  - `GET /api/projects/[projectId]/canvases/[graphId]/events`（`frontend/src/app/api/projects/[projectId]/canvases/[graphId]/events/route.ts`）
- **一键启停**：`start.ps1` / `stop.ps1` / `启动-KernelStudio.bat` / `停止-KernelStudio.bat` 已集成三服务自动避让空闲端口与 PID 写入 `data/runtime.json`（含 `backend_port` / `dsh_port` / `frontend_port` 及各自 PID）。
- **加密密钥对接**：`dsh-workspace/plugins/dsh-plugin-vault-credentials` 实现 DSH `CredentialProvider` seam，每次模型请求按需在内存中解密 `data/.llm_vault.json`（使用 `https://api.deepseek.com/anthropic` 官方 Messages 协议端点），零明文落盘、零日志输出。

### 7.2 后端画布数据层 & 轻记忆 & 违禁词 API（FastAPI）
- **Alembic 迁移**：`9c2d4e8f1a01_add_canvas_graphs.py` 新增 `canvas_graphs` 表。
- **画布 CRUD 与引用图**：
  - `GET /api/projects/{pid}/canvases`：项目画布列表（含 `node_count` / `shot_count` / `dsh_session_id` / `version`）
  - `POST /api/projects/{pid}/canvases`：创建画布
  - `GET /api/projects/{pid}/canvases/{graph_id}?include_upstream=true`：返回完整节点、连线，且每个节点附带沿连线反向解析的 `upstream_context[]`（`node_id`, `type`, `depth`, `edge_label`, `label`, `summary`, `data`）
  - `PUT /api/projects/{pid}/canvases/{graph_id}`：整体更新（支持 `expected_version` 乐观锁；`actor="user"` 时自动静默回流改稿偏好到博主轻记忆）
  - `DELETE /api/projects/{pid}/canvases/{graph_id}`：删除画布
- **原子画布操作（供 DSH 工具与前端共用，均自动递增 `version` 并广播 SSE）**：
  - `POST /api/projects/{pid}/canvases/{graph_id}/storyboard`（写入 `strategy` + 4+ `shot` 节点并自动保留/连线已有 `source` 节点）
  - `PATCH /api/projects/{pid}/canvases/{graph_id}/nodes/{node_id}`（局部更新节点，`actor="user"` 时触发偏好静默学习）
  - `POST /api/projects/{pid}/canvases/{graph_id}/nodes/{from_node_id}/branch`（拉出 AB 对比分支节点）
  - `DELETE /api/projects/{pid}/canvases/{graph_id}/nodes/{node_id}`（删节点并自动桥接前后连线）
- **实时 SSE 同步**：
  - `GET /api/projects/{pid}/canvases/{graph_id}/events?since_version=0`（支持 `Last-Event-ID` 回放；推送 `connected` 与 `graph_updated` 事件，携带 `version`、`action`、`node_ids`、`actor`）
- **违禁词/极限词扫描**：
  - `POST /api/projects/{pid}/canvases/{graph_id}/compliance-check`（扫描全画布各镜头，返回 `risk_level`, `passed`, `counts`, `summary`, `nodes[].findings[]` 及合规替换建议）
  - `POST /api/compliance/scan`（单段文本快速扫雷）
- **博主轻记忆**：
  - `GET /api/projects/{pid}/creator-memory?account_id=...`（返回轻档案、记忆列表及 ≤300 字高缓存命中 `prompt_snippet`）
  - `POST /api/projects/{pid}/creator-memory/preferences`（写入去重偏好）
  - `DELETE /api/projects/{pid}/creator-memory/preferences/{memory_id}`（删除单条记忆，供轻档案抽屉使用）

### 7.3 DSH 对话桥接与技能 API（FastAPI 代理 `127.0.0.1:3080`）
- `GET /api/agent/health`：DSH 运行时状态、加密密钥库摘要、已加载 Skills/Tools 列表
- `GET /api/agent/skills`：列出 5 大创作 Skills（`idea-clarifier`、`platform-strategy`、`storyboard-director`、`style-imitation`、`compliance-and-review`；DSH 离线时自动回退本地文件系统元数据）
- `GET /api/agent/tools`：列出全部 DSH 注册工具（含 `canvas_*` 6 工具、`creator_remember_preference`、`hotspots_*`、`skill`）
- `POST /api/agent/chat/stream` & `POST /api/projects/{pid}/canvases/{graph_id}/chat/stream`：流式 SSE 对话桥接，自动复用/回写 `canvas_graphs.dsh_session_id`，推送事件：`session` / `text_delta` / `reasoning_delta` / `tool_call` / `tool_result` / `error` / `done`
- `GET /api/agent/sessions/{session_id}/messages`：读取事件溯源会话历史
- `POST /api/agent/sessions/{session_id}/fork` & `POST /api/projects/{pid}/canvases/{graph_id}/chat/fork`：基于 DSH `buildForkSeed` 在轮次边界分叉会话（支持 `clone_canvas: true` 同步克隆分支画布）
