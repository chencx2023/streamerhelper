# 数据源规范、采集契约与溯源说明（DATA_SOURCES.md）

## 1. 采集原则与合规边界
1. **三权分离核实**：技术可读性、代码开源许可、数据使用权分别核实并登记。
2. **禁止绕过限制**：严禁绕过登录墙、验证码或反爬限制；已移除停止维护的 MediaCrawler 依赖。
3. **聚合去重与语义保留**：
   - 参考 NewsNow 分离源清单与取数代码，B 站热搜、热门视频、排行榜独立登记入库；豆瓣电影不充当豆瓣讨论小组。
   - 参考 DailyHotApi 的字段映射，公共实例仅作研究与测试参考，不作为商业运行必需依赖；微博、抖音、B 站 `hot` 字段保留各自原始语义及空值。
   - 参考 TrendRadar 的时序巡检、关键词过滤与降噪思路；同一榜单经多通道返回只计为一次观察证据，重复缓存命中仅记请求日志，不虚增独立信号。
4. **独立容错**：每个源独立超时、限速、熔断与恢复；失败时展示上次成功结果的真实时间、缓存年龄与替代导入入口，绝不将采集失败误报为「热度下降」。
5. **任意链接投喂安全（SSRF 防护）**：仅允许公开 HTTP/HTTPS 文本；解析与每次重定向均校验目标 IP，拦截本机、内网、链路本地与云元数据地址；限制响应体大小、类型、超时与跳转次数；网页正文严格作为数据而非指令处理。

## 2. 六类平台适配器与自有导入源清单

| 源标识 | 平台与榜单 | 数据类型与能力 | 授权与说明 | 关键保留字段 |
|---|---|---|---|---|
| `bilibili_hot` | B 站热搜 | 公开热搜词条，支持排名/趋势快照 | 公开接口，需限速与缓存 | `raw_id`, `rank`, `board_length`, `metric_name=hot_score` |
| `bilibili_popular` | B 站热门视频 | 公开热门稿件列表 | 公开接口，独立于热搜入库 | `raw_id(bvid)`, `author_id`, `published_at`, `metric_name=view` |
| `bilibili_rank` | B 站分区排行 | 公开排行稿件 | 公开接口，独立于热搜入库 | `raw_id(bvid)`, `rank`, `metric_name=score` |
| `weibo_hot` | 微博热搜 | 公开热搜榜单 | 公开接口/聚合通道，保留 raw_hot 语义 | `raw_id`, `rank`, `metric_name=raw_hot` |
| `zhihu_hot` | 知乎热榜 | 公开热榜问题 | 公开接口/聚合通道，保留热度文本/数值 | `raw_id`, `rank`, `metric_name=detail_text` |
| `douyin_hot` | 抖音热点榜 | 公开热词榜 | 公开接口/聚合通道，保留 hot_value 语义 | `raw_id`, `rank`, `metric_name=hot_value` |
| `baidu_hot` | 百度热搜 | 公开实时热搜 | 公开页面/接口解析，保留 hotScore | `raw_id`, `rank`, `metric_name=hot_score` |
| `douban_discussion` | 豆瓣讨论小组 | 公开讨论帖或用户授权导入（严禁用豆瓣电影替代） | 优先公开小组 RSS/手动授权导入，遇风控自动降级提示 | `raw_id`, `author_id`, `raw_title`, `raw_excerpt` |
| `rss` | RSS / Atom 订阅 | 任意合规公开 RSS 源 | 公开订阅协议 | `raw_id`, `canonical_url`, `published_at` |
| `public_url` | 公开网页链接 | 单条文章/网页正文抓取 | 强制 SSRF 校验，失败可退回粘贴正文 | `canonical_url`, `raw_title`, `raw_excerpt` |
| `manual_paste` | 手动粘贴文本 | 评论、私信摘要、客服记录、灵感文本 | 用户自有授权数据 | `sample_source`, `license_scope` |
| `csv_json_import` | CSV / JSON 批量导入 | 历史作品、垂类样本、后台导出、小红书授权材料 | 用户自有授权数据，支持列映射与去重撤销 | 全量映射字段 |

## 3. 分层数据模型与信号计算口径
- **六层对象**：原始记录（RawSignalRecord）-> 观察快照（ObservationSnapshot）-> 事件簇（EventCluster）-> 受众需求（Demand/Question）-> 母题（Kernel）-> 表达形式（FormatTemplate）。
- **相对位置**：`board_length >= 2` 时计算 `(board_length - rank) / (board_length - 1)`；`board_length < 2` 记为 `null`（未知）。
- **变化与加速**：仅在同一 `platform + source_board + metric_name` 内对比；1 次有效快照 -> 趋势未知；2 次有效快照 -> 计算按实际时间间隔归一的变化率；3 次及以上 -> 计算加速度。
- **跨站归并**：先按 `raw_id` 或 `canonical_url` 去重，再用实体、时间窗口与中文字符 n-gram TF-IDF 余弦相似度归并事件簇；人工合并/拆分后锁定，重跑不覆盖。
