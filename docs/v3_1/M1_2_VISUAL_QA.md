# M1.2 视觉复核与工程验收

[交接记录](M1_2_HANDOFF.md) · [设计与竞品依据](M1_2_DESIGN.md) · [分享包](m1_2/StreamerHelper-M1.2-review.zip)

## 同尺寸前后对照

下图左侧是此前交付的 M1.1，右侧是本轮示例生产构建。工坊沿用同一道焖饭，便于比较界面。首页由同题变为多题并列。

![首页左右对照](m1_2/comparison/1440-home.jpg)
![工坊左右对照](m1_2/comparison/1440-workshop.jpg)

[广场](m1_2/comparison/1440-discover.jpg) · [详情](m1_2/comparison/1440-detail.jpg) · [分镜](m1_2/comparison/1440-shots.jpg) · [窄屏首页](m1_2/comparison/390-home.jpg) · [窄屏工坊](m1_2/comparison/390-workshop.jpg)

## 两轮浏览器复核

探索稿之外，另用真实 Next.js 页面和独立 Chromium 上下文完成两轮截图。每轮各含首页、广场、详情、工坊、成片和现场，五种视口各两套主题。对每组按比例生成联系表检查构图并放大关键图。下列目录保留过程中暴露的问题，最终验收以 final 目录为准。

### 第一轮，检查画面与空间

- [桌面首版](m1_2/round1/1440-light-workshop.jpg) 只有黑色舞台，下面的镜头缩略图却正常。[375 深色](m1_2/round1/375-dark-workshop.jpg) 能看到画面。桌面子元素为绝对定位，舞台内的竖幅容器只有最大高度，自动尺寸坍缩。给竖幅按视口指定高度，横屏单独处理。补测首镜高度大于 200 像素和 9∶16 比例。[修复后](m1_2/round2/1440-light-workshop.jpg)
- [大屏首版](m1_2/round1/1920-light-workshop.jpg) 右侧说明拉得过散。将共鸣或证明、当前动作与准备物围绕镜头放在一起。短屏优先保留第一步和主按钮，材料可展开。相同开场与现场动作只显示一次。
- [旧网格](m1_2/round1/1440-light-discover.jpg) 首行的封面与三行描述过于雷同。[窄屏](m1_2/round1/375-dark-discover.jpg) 最后一个筛选项被裁。把观众问题直接排成引语封面，热度用同口径比例条，调整图幅和窄屏间隔。[复核网格](m1_2/round2/1920-light-discover.jpg) · [窄屏](m1_2/round2/375-light-discover.jpg)

### 第二轮，检查真实操作与不理想素材

- [长输入](m1_2/round2/long-mobile.jpg) 标题被硬截，缩略图重复出现“自备素材”。改用带省略号的标题、短句字幕和取景标志，点开可编辑完整标题。无图时保留完整原话。[复查](m1_2/final/long-mobile.jpg)
- [首轮执行中](m1_2/round2/390-light-home.jpg) 的静态尺寸正常，但切换 10 分钟再应用时，回归最初有 7 个视口用例失败。复现 375 宽视口短暂扩为 402，滚动偏移达到 221 像素。页面进入时的位移会改变固定操作栏的定位参照。移除容器位移、保存后定位新标题、禁止工坊滚动锚定。复核同宽下内容宽为 375，应用后滚动偏移为 0。保留首屏元素完全可见的断言，10 个视口主题组合全部通过。[10 分钟复查](m1_2/final/375-light-prep.jpg)
- [个人故事](m1_2/round2/personal.jpg) 和[新手饭盒](m1_2/round2/knowledge-mobile.jpg) 检查了不同光线和画面，按标点整理移动端标题换行。变更预览增加具体备用机位，防止用户只能看到“无支架”标签。舞台播放从选中镜开始，切到后台暂停。
- [助手](m1_2/round2/assistant.jpg) 的文字占比仍高。增加替代镜头的画面，让建议可看、可拒绝、可应用、可撤销。[复核](m1_2/final/assistant.jpg)

### 最终构建回看

- 发现作品库在桌面仍像窄列表，标题过早截断。改成首镜、中段、结尾组成的横幅与两行标题，首页保留紧凑进度。手机端切后面的镜头时曾将模式切换条卷出屏幕，调整为吸顶并保留滚动空间。[作品库](m1_2/final/library.jpg) · [375 分镜](m1_2/final/375-light-rhythm.jpg)
- [普通桌面场景](m1_2/final/ordinary.jpg) · [低分辨率测试](m1_2/final/low-resolution.jpg) · [主图请求失败](m1_2/final/missing.jpg) · [纯文字](m1_2/final/no-cover.jpg)。低清测试在浏览器测试上下文使用 84×56 的桌面画面代替主图，刻意验证不理想的媒体。它不是题材匹配或清晰度修复演示。线上样例文件未被覆盖。普通场景也来自本地示意素材，没有调用私人照片。
- [新用户](m1_2/final/cold.jpg) · [观众在问](m1_2/final/questions.jpg) · [本地升温样本](m1_2/final/trend.jpg) · [结构迁移](m1_2/final/borrow.jpg) · [复盘](m1_2/final/review.jpg) · [条件对照](m1_2/final/change.jpg)

## 最终视口矩阵

| 浏览器视口 | 浅色首页 | 深色首页 | 浅色工坊 | 深色工坊 | 详细页面 |
| --- | --- | --- | --- | --- | --- |
| 1920 × 1080 | [浅](m1_2/final/1920-light-home.jpg) | [深](m1_2/final/1920-dark-home.jpg) | [浅](m1_2/final/1920-light-workshop.jpg) | [深](m1_2/final/1920-dark-workshop.jpg) | [广场](m1_2/final/1920-light-discover.jpg) · [详情](m1_2/final/1920-dark-detail.jpg) · [成片](m1_2/final/1920-light-shots.jpg) · [现场](m1_2/final/1920-dark-on-set.jpg) |
| 1440 × 900 | [浅](m1_2/final/1440-light-home.jpg) | [深](m1_2/final/1440-dark-home.jpg) | [浅](m1_2/final/1440-light-workshop.jpg) | [深](m1_2/final/1440-dark-workshop.jpg) | [广场](m1_2/final/1440-light-discover.jpg) · [详情](m1_2/final/1440-dark-detail.jpg) · [成片](m1_2/final/1440-light-shots.jpg) · [现场](m1_2/final/1440-dark-on-set.jpg) |
| 1280 × 800 | [浅](m1_2/final/1280-light-home.jpg) | [深](m1_2/final/1280-dark-home.jpg) | [浅](m1_2/final/1280-light-workshop.jpg) | [深](m1_2/final/1280-dark-workshop.jpg) | [广场](m1_2/final/1280-light-discover.jpg) · [详情](m1_2/final/1280-dark-detail.jpg) · [成片](m1_2/final/1280-light-shots.jpg) · [现场](m1_2/final/1280-dark-on-set.jpg) |
| 390 × 844 | [浅](m1_2/final/390-light-home.jpg) | [深](m1_2/final/390-dark-home.jpg) | [浅](m1_2/final/390-light-workshop.jpg) | [深](m1_2/final/390-dark-workshop.jpg) | [广场](m1_2/final/390-light-discover.jpg) · [详情](m1_2/final/390-dark-detail.jpg) · [成片](m1_2/final/390-light-shots.jpg) · [现场](m1_2/final/390-dark-on-set.jpg) |
| 375 × 812 | [浅](m1_2/final/375-light-home.jpg) | [深](m1_2/final/375-dark-home.jpg) | [浅](m1_2/final/375-light-workshop.jpg) | [深](m1_2/final/375-dark-workshop.jpg) | [广场](m1_2/final/375-light-discover.jpg) · [详情](m1_2/final/375-dark-detail.jpg) · [成片](m1_2/final/375-light-shots.jpg) · [现场](m1_2/final/375-dark-on-set.jpg) |

[完整截图目录](m1_2/final/) 包含另外的题材、10 分钟版本、窄屏角度选择和异常素材截图。角度图滚动到选项位置，其他主页面取进入时的首屏。

## 实测结果

| 项目 | 结果 |
| --- | --- |
| TypeScript | `npm.cmd run typecheck` 通过 |
| ESLint | `npm.cmd run lint` 通过，未报告警告或错误 |
| 生产构建 | 开启示例模式，Next.js 14.2.23 构建通过，15/15 静态页面 |
| 相关回归 | `v31-prototype.spec.ts` 最终 44/44 通过，3 个 worker，47.3 秒。重试为 0。 |
| 请求隔离 | 每个测试监听页面错误、站外请求、业务 API 与异常 WebSocket。示例 API 直接探测返回 403，画布路由返回 307。 |
| 状态和计时 | 连续预览不同作品不改变版本，三秒后切第二镜，暂停位置不变，跳到结尾再播从头开始，现场无播放进度，采纳只写一次。 |
| 内容与恢复 | 五入口、三个非实测脚本、通勤与收纳、45/10 分钟、无口播与无支架、改标题字幕后重选、20 步历史机制下的撤销重做、收藏与恢复、账号隔离、旧草稿兼容。 |
| 边界条件 | 12 份样例草稿另加旧预览和普通草稿、2 份待拍、4 份已发布。检查新账号空状态、长文本、缺图、浏览器存储错误、取消和失败重试。 |

未在实体手机、Safari、Firefox 或其他字体环境测试。未接入生产后端，未执行旧版会写库或调用模型的联调，未验证真实视频、音轨、分析结果、正式画布、发布和回收数据。画面质量与交互是否符合真实创作节奏，仍需产品使用者确认。
