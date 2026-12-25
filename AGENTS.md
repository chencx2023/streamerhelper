# KernelStudio 开发约定

- 续接 M1.2 请先看 [最新交接](docs/v3_1/M1_2_HANDOFF.md) 与 [设计记录](docs/v3_1/M1_2_DESIGN.md)。分镜预览只读，明确采纳才标为本地待拍。旧 previewed 不视为已采纳。

- 先核对 `git status --short --branch`、HEAD 和目标目录，保留本地未提交与未跟踪的工作。项目以现有 Next.js、React Flow、FastAPI、SQLite、Alembic 和 DSH 为基础。
- V3.1 先读 [大纲](docs/V3_1_DEVELOPMENT.md)、[M1 初版](docs/V3_1_HANDOFF.md)、[M1.1 交接](docs/v3_1/M1_1_HANDOFF.md) 和 [TopicDraft 契约](docs/contracts/v3_1/README.md)。按当前任务限定里程碑。
- Windows 下在 `frontend` 用 PowerShell 执行 `$env:NEXT_PUBLIC_V31_EXAMPLE='1'` 后运行 `npm.cmd run dev -- -p 3101`。示例只启动本地前端。`start.ps1` 会迁移数据库。
- 检查时保持示例开关开启，依次执行 `npm.cmd run typecheck`、`npm.cmd run lint`、`npm.cmd run build`。先停止占用同一构建目录的示例进程。构建后执行 `node.exe .\node_modules\next\dist\bin\next start -H 127.0.0.1 -p 3101`。
- 在第二个终端进入 `frontend`，执行 `$env:E2E_BASE_URL='http://127.0.0.1:3101'` 和 `npm.cmd run test:e2e -- v31-prototype.spec.ts`。更换端口时同步改测试地址。旧版全链路测试需要隔离服务，可能建图、写库和调用模型。
- 示例数据限于 `ks:v31-local:` 命名空间，禁止业务请求、模型调用、建图及迁移。写草稿校验项目、账号和版本，保留手改、原文和来源，未知指标保持为空。
- V3.1 正式版在立项前用独立 `topic_drafts`，立项后只编辑 `CanvasGraph`。导出或发布才生成只读 `ProductionDraft` 和 `DraftVersion` 快照。此规则不改变旧版 Studio 的实现。
