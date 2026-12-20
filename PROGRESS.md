# KernelStudio 2.0 八阶段开发与真实验收记录（PROGRESS.md）

> 所有记录均来自真实终端执行命令与退出码，未伪造联网或跳过断言。

## 阶段一：定义验收并初始化（已完成）
- **产物**：建立 `backend/`、`frontend/`、`scripts/`、`tests/`、`docs/`、`data/`；编写 [docs/PRODUCT.md](docs/PRODUCT.md)、[docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)、[docs/EVAL.md](docs/EVAL.md)、[.env.example](.env.example)。
- **依赖锁定**：
  - 后端：`backend/requirements.txt` + `backend/requirements.lock.txt`（FastAPI 0.115.6, Pydantic 2.10.4, SQLAlchemy 2.0.36, Alembic 1.14.0, httpx 0.28.1, APScheduler 3.10.4, pytest 8.3.4, ruff 0.8.6）。
  - 前端：`frontend/package.json` + `frontend/package-lock.json`（Next.js 14.2.23, React 18.3.1, TypeScript 5.7.3, Tailwind CSS 3.4.17, Lucide React 0.474.0, Recharts 2.15.1, Playwright 1.50.1）。
- **迁移验证**：
  - `alembic revision --autogenerate -m "initial_schema"`、`add_system_settings`（`env.py` 过滤 FTS5 虚表 `search_index*`）与 `alembic upgrade head` -> 退出码 0，成功生成 25 张关系表与 `search_index` FTS5 虚表（WAL + Foreign Keys + busy_timeout=5000）。

## 阶段二：打通最短流程（已完成）
- **核心能力**：SQLite 本地规则跑通「新建项目/账号（首次 5 问/反推定位）-> 投喂问题/素材 -> 设本期任务与目标 -> 比较拍法 -> 生成分镜 -> 保存看板 -> 登记发布（冻结档案快照）-> 录入多窗口指标 -> 复盘并一键创建下一轮实验」。
- **发现与修复**：
  - 修复 `decision.py` 中 `paper_talk` 耗时阶跃边界（36~44 分钟预算被错判为 45 分钟超支），调整为 `25 if budget<=30 else 35`，保证离线 40 分钟新号正常产出首选方案同时保留 20 分钟门禁拦截。

## 阶段三：引入真实数据与联网冒烟（已完成）
- **六类平台适配器 + 自有导入**：`bilibili_hot`、`bilibili_popular`、`bilibili_rank`（分库登记）、`weibo_hot`、`zhihu_hot`、`douyin_hot`、`baidu_hot`、`douban_discussion`（绝不用豆瓣电影替代）、`xiaohongshu_manual`、`rss`、`public_url`（SSRF 每跳校验）、`manual_paste`、`csv_json_import`。
- **独立联网冒烟实测**（命令：`backend\.venv\Scripts\python.exe scripts/smoke_collectors.py`，退出码 0）：
  - `bilibili_hot`: `ok`，raw=30，usable=30，1219ms
  - `bilibili_popular`: `ok`，raw=25，usable=25，1327ms
  - `bilibili_rank`: `ok`，raw=30，usable=30，2235ms
  - `weibo_hot`: `ok`，raw=35，usable=35，4092ms
  - `douyin_hot`: `ok`，raw=35，usable=35，4467ms
  - `baidu_hot`: `ok`，raw=35，usable=35，4016ms
  - `douban_discussion`: `ok`，raw=25，usable=25，3312ms
  - `zhihu_hot`: `failed`（真实返回 `401 Authorization Required`，遵循合规原则不绕过登录墙，自动记录失败原因并保留手动导入/RSS 替代入口）
- **修复**：修正 `ingest_normalized_items` 返回的 `dedup_count` 口径（原为 `new_records + new_snapshots`，修正为 `raw_count - cached_duplicates`）。

## 阶段四：分析、决策引擎与历史回放（已完成）
- **实现**：三层剥洋葱（L1/L2/L3 + 反例 + 未知项）、中文 FTS5 预分词 + 字面校验 + 同义词扩展 + n-gram TF-IDF 余弦相似度、硬约束可行性门禁优先、0~2 分五维可解释评分（未知单列，不作 0 分或满分）、反向检查、条件变动对比、`scripts/replay_eval.py` 独立隔离回放命令。
- **回放 CLI 实测**：
  - 合成样本：`backend\.venv\Scripts\python.exe scripts\replay_eval.py --input data\synthetic_replay_sample.json` -> 退出码 0（修复 Windows UTF-8 BOM 改为 `utf-8-sig`）。
  - **TrendRadar 2025-12-21~27 真实归档精确回放**（命令：`backend\.venv\Scripts\python.exe scripts\replay_eval.py --sqlite data\replay_archive --platforms weibo,douyin,bilibili-hot-search,zhihu,baidu`，退出码 0）：
    - 载入 5,105 条记录，排除每日首轮前十后当日首次进入前十 **1,811** 条；
    - 首次上榜提前 ≥120 分钟 **297** 条；前十外相邻两轮首次改善提前 ≥120 分钟 **117** 条；
    - 首轮观察已在前十 **1,154** 条；
    - 固定时点（10/14/18 时）共 **90** 有效组（270 推荐位），当前名次法命中 **31/270**（11.48%），名次提升法命中 **24/270**（8.89%），与规格书第六节口径逐项精确一致。
- **修复**：捕获并修复 `backend/app/services/collectors.py` 中在 `autoflush=False` 下设置 `sig.cluster_id` 后未及时 `db.flush()` 导致跨平台合并事件簇的 `evidence_count` / `platforms_json` 漏计新线索的隐蔽缺陷。

## 阶段五：模型接入、创作台与 SSE（已完成）
- **实现**：`OpenAI / DeepSeek / Gemini / Anthropic / OpenAI 兼容 / Local 无密钥` 统一适配；服务端内存只写密钥 + 掩码回显 + 换域名自动解绑旧密钥（Gemini 使用 header 传参并在日志与错误中脱敏）；结构化 Pydantic 校验与最多 2 次自动修复失败回退本地；3 种差异化立意预览与自定义立意、承诺检查、三开场与平台专属包装、无重叠时长分镜、禁词审核、锁段拒覆盖冲突提示、版本差异对比、互动单文件 HTML 提示词、防公式注入 CSV 导出；持久任务幂等键与 SSE `Last-Event-ID` 续传；APScheduler 3.x 独立调度进程 `backend/scheduler.py`。
- **关键修复**：修复 `tasks.py`、`radar.py`、`main.py` 按值导入 `SessionLocal` 导致 SQLite 恢复备份重置引擎后仍指向旧引擎的隐患，统一改为模块动态引用 `app_db.SessionLocal()`。

## 阶段六：七大路由与演示样板间预热（已完成）
- **七大路由与全量交互补齐**：
  - `/`：今日首选/备选/实验/暂缓决策卡、换拍法 (`swap_format`) / 调目标 (`adjust_goal`) / 人工纠正 0~2 分评分并重排 (`score_override`) 及改动前后差异展示、本期任务（Brief）自由描述提取 + 锁定项 + 硬约束冲突检测与最小调整方案、观测快照走势图点击时间窗下钻真实样本与覆盖变化标注。
  - `/radar`：平台 + 生命周期 + 证据强弱 + 素人向多维筛选、事件簇人工合并/拆分/撤销合并/恢复降权、CSV/JSON 批量线索导入、受众问题 × 平台 × 形式订阅创建与提前准备对比。
  - `/vault`：树形分类筛选、卡片/列表视图切换、母题批注与时间线编辑、新建自定义表达形式/栏目、中文 FTS5/字面/同义词检索与撤回权限追踪。
  - `/personas`：多客户项目隔离、克隆空白模板、非演示项目归档、首次 5 问/三次求助反推、当前账号完整长期档案编辑、导入满意/不满意原稿提取并确认风格、五维雷达实时改写、2 条栏目假设与 6 条排期、脱敏一页简报与历史 CSV 导入撤销。
  - `/studio`：关联 1~2 母题、选择表达形式、先预览并选定/自定义 3 种差异化立意、渲染 3 种前三秒开场与推荐理由、小红书/B站/抖音平台专属包装、逐镜即梦/可灵/Midjourney 提示词、准备清单/拍摄顺序/置顶评论/下期承诺、局部导演与锁段拒覆盖、版本差异对比与回滚。
  - `/kanban`：四列拖拽与键盘流转、发布冻结不可变档案快照（支持弹窗查阅）、多窗口手填 + CSV 批量导入指标、动态目标/归因口径复盘反转、复盘诊断结构化结论与可微调 `next_single_change` 一键创建下一轮实验。
  - `/settings`：离线开关、多提供方模型配置与能力探测、数据源管理面板（启停/限速/超时/能力许可/最后成功时间/上游更新时间/缓存年龄/重置熔断）与定时巡检间隔配置、可定位到具体源的采集错误日志、单客户脱敏 JSON 导出导入与整机 SQLite 一致性快照备份恢复。
  - 运行时同源代理：`frontend/src/app/api/[...path]/route.ts` 与无缓冲 SSE 代理 `stream/route.ts` 动态读取 `BACKEND_INTERNAL_URL`，支持端口冲突自动回退（如 8001/3001）。
- **独立演示样板间**（`is_demo=True`，严格隔离于真实客户项目）：内置 18 条三层样本、8 个常青母题、3 位差异化博主（工具号/职场口播号/表格教程号）、2 份可逐镜拍摄完整示例、例四复盘反转样本与提前准备订阅。

## 阶段七：四轮真实验收与全量回归（已完成）
- **后端单测与回归**：`backend\.venv\Scripts\pytest.exe -v tests/` -> **退出码 0，32 passed, 0 failed, 0 skipped**（覆盖第七节全部 5 个验收场景、中文「通勤」与多词/标点/通配符检索、多客户零泄漏与跨项目 IDOR 防护、档案不可变发布快照、SSRF IPv4 映射/CGNAT/302 重定向与 Origin 防绕过、CSV 公式防注入、锁段保护与 45s 冲突校验、素材撤回标红草稿、LLM 换域名解绑与 Gemini 密钥防泄漏、SSE 续传、事件簇合并拆分撤销与跨平台聚合一致、禁止拆空簇、扫描幂等、TrendRadar SQLite 关系回放、数据源启停/真实熔断状态与 SQLite 持久化调度间隔、创作台立意预览/自定义形式生效与版本差异对比、首页下钻与评分覆盖同步清除未知项、原稿风格确认、批量导入与指标 CSV UTF-8 BOM/异常值 400 校验、母题自定义时间线节点）。
- **后端独立 Lint**：`backend\.venv\Scripts\ruff.exe check backend/app backend/scheduler.py scripts/ tests/` -> **退出码 0，All checks passed!**
- **前端类型检查、Lint 与生产构建**：
  - `npm run typecheck` (`tsc --noEmit`) -> **退出码 0**
  - `npm run lint` (`next lint`) -> **退出码 0，No ESLint warnings or errors**
  - `npm run build` (`next build`) -> **退出码 0，10/10 页面与路由构建通过**
- **Playwright 四轮真实浏览器验收**（干净库迁移启动 -> `npx playwright test` -> 安全停止，退出码 0，**4 passed, 0 failed, 0 skipped**）：
  - **第一轮（真实交互与差异）**：实测 7 个路由、首页条件重排对比、机会雷达投喂三层拆解、资产库「通勤」检索、人设五维实时改写、创作台锁定第 1 镜点击「去说教」触发冲突拦截 + 45 秒压缩、看板复盘切换「触达/涨粉/账号级归因」实测例四优胜项反转。
  - **第二轮（离线、无密钥与备份）**：实测无密钥能力探测、切换离线模式后首页隐藏实时热榜、在线创建 SQLite 一致性快照。
  - **第三轮（双主题、键盘与移动端）**：实测深浅主题切换、`Alt+3` 快捷键跳转、375px 移动端抽屉导航。
  - **第四轮（全量补齐交互回归）**：实测首页 Brief 自由提取/锁定项/硬约束冲突检测、推荐卡换拍法/调目标/人工纠正评分重排、走势图时间窗真实样本下钻；雷达 CSV 批量导入/生命周期与证据强弱过滤/事件簇合并/新建订阅；资产库卡片列表切换/母题树形分类与批注时间线/新建自定义栏目；人设长期档案编辑/原稿风格提取确认/非演示项目创建与归档；创作台 3 种差异化立意/逐镜即梦可灵 MJ 提示词/三开场与平台专属包装/准备清单/版本差异对比与锁段；看板 CSV 批量导入指标/不可变档案快照弹窗/复盘诊断单变量建下一轮；设置页数据源管理面板/刷新间隔与采集错误日志。全程 0 console/page errors。
  - **截图归档**：`data/e2e_screenshots/01_home_desktop.png` ~ `06_home_mobile.png`。

## 阶段八：一键启动、重启持久化与交付（已完成）
- **脚本与文档**：根目录交付 [start.sh](start.sh)、[stop.sh](stop.sh)、[start.ps1](start.ps1)、[stop.ps1](stop.ps1)、[.env.example](.env.example)、[README.md](README.md) 与本文件 [PROGRESS.md](PROGRESS.md)。
- **实测验证**：
  - 干净库启动（删除 DB 后执行 `start.ps1` 自动跑 Alembic 迁移并健康就绪）：通过（`http://127.0.0.1:3000` / `http://127.0.0.1:8000/api/health`）。
  - 端口冲突自动回退（8001/3001 动态代理同步）：通过。
  - 停止与保留数据重启：通过（`stop.ps1` 使用 `taskkill /T /F` 精确停止记录的 PID 进程树，不误杀无关进程）。
  - 在线备份与恢复：通过（`LIVE_BACKUP_OK=True`, `LIVE_RESTORE_OK=True`）。

## 遗留风险与后续建议
1. **知乎热榜 401 鉴权限制**：未登录状态请求知乎 v3 热榜接口返回 401，因合规红线不绕过登录墙，当前自动降级提示手动/RSS 导入。
2. **外部真实 LLM 密钥未实测**：当前环境未配置 OpenAI/DeepSeek/Gemini/Anthropic 真实密钥，外部调用路径（含 Gemini header 鉴权与流式探测）通过单元测试 monkeypatch 验证，建议填入真实密钥后在 `/settings` 点击一次能力探测确认线上连通性。
3. **Bash `start.sh` 未在 Linux/Git Bash 实跑**：当前在 Windows PowerShell 下完整实测了 `start.ps1` / `stop.ps1`，`start.sh` / `stop.sh` 为 POSIX 等价实现但未在 Linux 容器内执行验证。
