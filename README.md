# 爆点内核工坊 KernelStudio 2.0

面向零起步个人创作者与多客户操盘手的本地中文创作者起号工作台。

- **三分钟创作决策**：首页直接给出今日「首选 / 低成本备选 / 今日小实验 / 暂缓建议」，明确拍什么、为什么是现在、为什么是你、怎么拍、发完学什么。
- **完全离线 & 无密钥可用**：无历史作品、无外部模型 API Key、断网或外部热榜失效时，仍可依靠个人素材与本地规则完成选题、拆解、分镜、改稿、排期与复盘。
- **单机多客户强隔离**：支持同时管理多个客户项目，严格隔离素材、检索、提示词上下文、任务流、缓存与导出；内置演示样板间与真实项目统计完全分离。

## 一键启动与停止

### Linux / macOS / Git Bash
```bash
# 首次运行可按需复制 .env.example 为 .env
cp .env.example .env

# 自动检查依赖、执行 Alembic 迁移、检测端口冲突并启动前后端
bash start.sh

# 仅停止本服务记录的进程（不触碰无关进程）
bash stop.sh
```

### Windows PowerShell 5.1+
```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
powershell -ExecutionPolicy Bypass -File .\stop.ps1
```

默认访问地址（端口冲突时脚本会自动分配空闲端口并打印真实地址）：
- 前端工作台：`http://127.0.0.1:3000`
- 后端健康检查：`http://127.0.0.1:8000/api/health`

可选：独立定时巡检调度进程（APScheduler 3.x，与 API Worker 分离）：
```bash
backend/.venv/Scripts/python.exe backend/scheduler.py
```

## 三分钟演示路径
1. 打开 `/`（默认加载独立隔离的【演示样板间】）：查看首选/备选/暂缓卡片与 0~2 分可解释适配矩阵；尝试切换「本期主目标」（如 `涨粉/留人` ↔ `工具使用`）或把工时降到 `20` 分钟，点击「按当前条件重排」，观察条件变动对比与门禁反转。
2. 点击「采纳并去创作台」进入 `/studio`：测试锁段保护（锁定第 1 镜后点击「去说教」验证拒覆盖冲突提示）、点击「整稿压到 45 秒以内」、查看承诺检查与导出 Markdown/CSV 分镜。
3. 进入 `/vault`：在顶部检索框输入 `通勤` 验证中文 FTS5 精准检索与同义词扩展，点击素材「撤回权限」观察未发布稿自动标红提醒。
4. 进入 `/kanban`：切换博主账号至「陈白纸」，在复盘对照区将目标在 `触达/破圈` 与 `涨粉/留人` 间切换，再将归因口径切换为 `账号级日增粉`，验证例四复盘反转与单条归因取消，最后点击「建下一轮实验」。
5. 进入 `/personas`：创建你的第一个真实客户项目（或克隆空白模板），完成首次 5 问，拖动五维滑块观察实时改写与雷达图，生成 2 条栏目假设与 6 条排期，导出脱敏一页客户选题简报。

## 模型配置与无密钥模式
- 默认运行在 `local`（无密钥本地规则模式），无需配置任何外部密钥即可走完主流程。
- 如需接入外部模型，请在 `/settings` 选择 `OpenAI / DeepSeek / Gemini / Anthropic / OpenAI 兼容端点`，填写 Base URL、模型名与 API Key（仅服务端内存只写，页面仅显示掩码；更换域名自动解绑旧密钥），点击「探测文本/结构化/流式能力」。超出预算或校验失败时自动保留成功步骤并由本地规则接管。

## 数据源与历史回放扩展
- 已内置 B 站（热搜/热门视频/全站排行分库）、微博热搜、抖音热点、百度热搜、知乎热榜、豆瓣讨论小组（绝不用豆瓣电影替代）、RSS、公开链接（带 SSRF 防护）、手动粘贴与 CSV/JSON 导入。
- 详细字段映射与授权边界见 [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)。
- 历史榜单回放评测命令（与线上库严格隔离）：
```bash
backend/.venv/Scripts/python.exe scripts/replay_eval.py --input path/to/archive.json
# 或读取 TrendRadar 兼容 SQLite 归档：
backend/.venv/Scripts/python.exe scripts/replay_eval.py --sqlite path/to/history.sqlite
```

## 项目文档与验证命令
- 产品规格：[docs/PRODUCT.md](docs/PRODUCT.md)
- 数据源与溯源：[docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)
- 评测与验收场景：[docs/EVAL.md](docs/EVAL.md)
- 八阶段开发与实测记录：[PROGRESS.md](PROGRESS.md)
- 自动化测试：
  - 后端单测与回归：`backend/.venv/Scripts/pytest.exe -v tests/`
  - 后端 Lint：`backend/.venv/Scripts/ruff.exe check backend/app backend/scheduler.py scripts/ tests/`
  - 前端类型/Lint/构建：`cd frontend && npm run typecheck && npm run lint && npm run build`
  - 端到端测试：`cd frontend && npx playwright test`
