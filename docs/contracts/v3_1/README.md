# TopicDraft v3.1

当前以 [M1.2 交接](../../v3_1/M1_2_HANDOFF.md) 和 [夜归草稿](idea-m1-2.json) 为准。

[M1.1 完整样例](idea-m1-1.json)取自浏览器内生成的草稿，替换了随机 ID。[M1 兼容样例](idea.json)保留原样。所有字段名使用 snake_case。示例和未来服务共享序列化边界，原话与引用快照只读。未观测的结果保留 null，空列表表示没有引用。拍摄预算按分钟计，成片时长按秒计。

| 字段 | 类型与约束 |
| --- | --- |
| id、project_id、account_id | 非空字符串。读写同时校验三者，切换账号不复用旧助手上下文。 |
| entry_kind | blank 没想法、signal 热点、reference 参考作品、idea 手写、follow_up 续作。拒绝未知值。 |
| version、status | 递增正整数。draft 可编辑、ready 待拍、previewed 只读兼容旧值（按草稿展示）、confirmed 仅供未来正式立项。 |
| raw_input、constraints | 原话或起点。minutes 为可用时间，framing 为 hands / face，platform 为 douyin / xiaohongshu / bilibili，method 为 test / sequence / compare / explain，materials 为可用实物。可选 voice 表示录制口播，support 为 false 表示无支架。 |
| decision | 可选。direction 保留最初选择，original_question 保留完整问题，rationale 为当时的判断，topic 可存参考主题。signal_id 仅用于回到原选项，不能代替引用。 |
| source_refs[] | kind 为 signal / comment / video / publish，record_id 定位本地记录，url 可空，locator 定位平台、时段或原评论，snapshot 保存原文。structure 可选，仅视频选中片段使用。 |
| follow_up | 可空。续作必含 past_publish_id、keep、change、basis（comment、hypothesis、none、personal）。可选 focus 区分 content 作品内容实验、retention 账号留存尝试和 continuation 主题延续。只有播放量时没有 comment 引用。 |
| content | audience 人群、scene 场景、angle 角度、need 需求、promise 标题承诺、proof 证明动作、materials 所需材料、approach 拍法、first_shot 成片第一镜、opening_line 开场字幕或口播、on_set 现场第一镜、observe 观察目标、result 可空实测。后两种镜头动作可一致，分别对应成片第一个元素和现场顺序 1。 |
| field_meta | 按字段路径索引。source 取 user / reference / local_rule / model。locked 为真时重算保留，范围冲突须选择。缺省元数据表示未手改。 |
| preview、selected_candidate_id | 预览可空。input_version 指输入版本，candidates[] 每项保存 id、constraints、content 和 shots 有序镜头。选中 ID 指向候选，未选择可空。 |
| confirmation | 未立项为空。正式确认由服务端返回 topic_id、graph_id、kanban_item_id 和可空 recommendation_id。客户端不能指定正式回执。 |

按项目与账号绑定适配器。read(id) 读取，save(draft, expected_version) 新建时传 0，preview(draft, constraints) 只返回候选，confirm(id, expected_version) 明确采纳当前方案并进入现场预览。写入前核对版本，撤销也是一次新写入。M1.2 的 confirm 只标记本地 ready，confirmation 仍为空。重复采纳同一版本不重复写。只看分镜不调用 confirm，不写版本、不清历史。编辑、撤销或重做返回 draft。预览变化尚未采用时不改正文。S3 再由服务端处理确认幂等键和冲突。

正式立项前由独立 topic_drafts 管理，之后只有 CanvasGraph 编辑制作正文。ProductionDraft 与 DraftVersion 在导出或发布时生成只读快照。此处没有建表或修改现有 V2 写入。

## M1.2 的预演边界

- 候选可选 `storytelling`。`kind` 为 emotion、knowledge、personal、test 或 open。`structure` 存成片节奏，`format` 存画幅、出镜和声音形式，`style` 是面向用户的组合方案名。`constraints.method` 暂保留 M1.1 枚举作为本地组合索引，不能仅凭 test 值推断创作类型。正式服务应使用稳定的表达结构、风格和拍摄形式 ID。非实测的 `proof` 表示共鸣点、适用条件或经历转折，`result_prompt` 可空。

- 新候选的 `scope` 表示本次实际观察范围，`result_prompt` 只给空白记录格式。`storyboard[]` 按成片顺序排列，`shots[]` 为动作文本投影，兼容已有读取者。不得分别编辑这两个数组。
- 每个镜头的 `id` 在该候选内唯一，`capture_order` 是从 1 开始的连续排列。第一段 `film_seconds` 为 3，成片起止由累加得出。现场视图只用现场步骤编号，不显示成片时间码。另有 `name`、`camera`、`action`、`line`、`evidence`、`done`。本地构图用 `tile` 和可选的 `insert`，-1 使用构图提示。正式接口应提供经授权且可追溯的素材 ID、裁切方式和缺图状态。
- 老记录没有现场顺序时沿用文本分镜，禁用现场排序，提供显式的新版方案预览。取消预览不会改动原稿。保存、撤销和重做都校验账号、项目和版本，界面保留至多 20 次编辑记录。预演阶段仍不立项。
- `source_refs` 是当前采用的引用。移除后连同字段元数据一起去掉，历史版本仅供撤销。视频仅保留选中片段的定位和快照。续拍取消评论后 `basis` 改为 `hypothesis`。正式服务需区分已删除的引用、可回看的出处与当前授权，不能从入口或题目反推存在评论。
- 本地规则只覆盖示例。正式预览需把每项建议关联到证据、条件、手改字段及输入版本，在应用时校验版本冲突，区分待验证推断与实测结果。
