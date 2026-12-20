from __future__ import annotations

import json
from datetime import timedelta

from sqlalchemy.orm import Session

from app.models import (
    Account,
    Asset,
    AudienceQuestion,
    BenchmarkSample,
    Brief,
    DraftVersion,
    EventCluster,
    FormatTemplate,
    KanbanItem,
    Kernel,
    MetricSnapshot,
    ProductionDraft,
    Project,
    PublishRecord,
    RawSignalRecord,
    SeriesColumn,
    VideoReference,
    WatchSubscription,
    utcnow,
)
from app.services.analyzer import build_three_layer_analysis
from app.services.collectors import ensure_default_sources
from app.services.kanban import freeze_persona_snapshot
from app.services.search import upsert_search_doc


BUILTIN_FORMATS = [
    {
        "id": "fmt_talking_head",
        "name": "真人口播",
        "suitable_topics": "职场决策、消费避坑、具体生活算账、观点纠偏",
        "fixed_opening": "前 3 秒直接抛具体处境与数字反差，不寒暄、不铺垫背景",
        "visual_rules": "半身中景或手部纸笔特写交替，关键数字必配大号屏幕字",
        "narrative_beats": ["0-5s 处境与反差钩子", "5-18s 常见误区拆解", "18-38s 核心证据与算式", "38-50s 今晚第一步与下期预告"],
        "interactive_ending": "只提一个观众用 10 秒就能报出数字或亲身处境的问题",
        "title_first_frame_promise": "标题给具体选择代价，首帧纸笔/卡片直接露出差额数字",
        "retention_reason": "前 5 秒筛选出正在面临同类决定的人，中段给可复核步骤",
        "suspense_progression": "先抛反直觉差额 -> 拆大家算漏的隐性项 -> 亮最终边界",
        "payoff_timing": "第 22-35 秒",
        "share_save_trigger": "可照抄的三行算法或检查清单",
        "follow_reason": "固定栏目节奏，每期只加一个现实变量继续算清",
        "default_cost_minutes": 30,
        "minimal_shoot_method": "手机支架 + A4 白纸 + 粗笔，30 分钟单机位一镜拍完",
        "requires_camera": True,
        "requires_interactive_artifact": False,
    },
    {
        "id": "fmt_psych_museum",
        "name": "《当代人类心理标本馆》",
        "suitable_topics": "高共鸣生活怪象、拖延/社恐/消费心理、情绪母题切片",
        "fixed_opening": "“欢迎来到当代人类心理标本馆，今天编号 0XX 的标本是——”",
        "visual_rules": "克制胶片感或桌面档案卡特写，右上角固定标本编号角标",
        "narrative_beats": ["0-6s 标本编号与精准症状", "6-22s 三个生活细节复现", "22-40s 心理机制与反例", "40-55s 低负担解法与档案归档"],
        "interactive_ending": "“你的日常里中了哪一条？评论区领编号。”",
        "title_first_frame_promise": "给隐秘心理起一个一听就懂的标本名字，首帧展示档案卡",
        "retention_reason": "精准复现细节带来强烈代入感，中段给出非说教的机制解释",
        "suspense_progression": "怪现象 -> 原来不是你懒 -> 什么时候它反而是保护机制",
        "payoff_timing": "第 28-40 秒",
        "share_save_trigger": "精准替观众说出难以向朋友解释的状态，适合转发互认",
        "follow_reason": "连载编号体系天然形成追更习惯",
        "default_cost_minutes": 75,
        "minimal_shoot_method": "打印/手写一张牛皮纸档案卡 + 旁白配音 + 3 段实拍空镜",
        "requires_camera": False,
        "requires_interactive_artifact": False,
    },
    {
        "id": "fmt_three_min_slice",
        "name": "《三分钟人生切片》",
        "suitable_topics": "深度转折复盘、素人真实处境记录、多变量抉择拆解",
        "fixed_opening": "直接切入一个带具体时间点的真实决定瞬间（如“周四晚上十一点，桌上有两份合同”）",
        "visual_rules": "生活实景纪实感，少量字幕标注时间线与关键账本数字",
        "narrative_beats": ["0-10s 决定瞬间", "10-55s 现实约束与两难账本", "55-130s 当时怎么验证与踩坑", "130-175s 事后复盘与边界提示"],
        "interactive_ending": "“如果是当时的你，会优先保住哪一项？”",
        "title_first_frame_promise": "具体处境 + 真实时间代价，拒绝鸡汤式宏大叙事",
        "retention_reason": "纪实细节与真实取舍张力拉长完播",
        "suspense_progression": "两难局面 -> 关键试探动作 -> 意外结果与真实代价",
        "payoff_timing": "第 90-130 秒",
        "share_save_trigger": "高信息密度的避坑复盘，适合存下来给未来节点对照",
        "follow_reason": "建立强信任感，高价值长尾关注",
        "default_cost_minutes": 120,
        "minimal_shoot_method": "提前复用实测/过程录屏，现场只补拍开头 20 秒与复盘口播",
        "requires_camera": True,
        "requires_interactive_artifact": False,
    },
    {
        "id": "fmt_night_stall",
        "name": "《深夜路边摊清醒夜话》",
        "suitable_topics": "职场清醒劝退、反焦虑拆解、日常关系边界",
        "fixed_opening": "暖光夜宵/桌面茶杯特写 + 一句反套路大实话",
        "visual_rules": "暖暗对比光影，节奏偏慢但句句短小，不堆砌术语",
        "narrative_beats": ["0-6s 一句反常识清醒话", "6-24s 拆穿常见的虚假焦虑", "24-45s 给一个今晚立刻能落地的边界动作"],
        "interactive_ending": "“最近哪件事最让你内耗？写一句现状，下期挑一条帮拆。”",
        "title_first_frame_promise": "不说教的松弛夜话感，直击当下最累的卡点",
        "retention_reason": "情绪降噪 + 犀利但温和的清醒视角",
        "suspense_progression": "大家都在慌什么 -> 拆掉虚构前提 -> 真正只需守住的一条线",
        "payoff_timing": "第 25-38 秒",
        "share_save_trigger": "清醒金句截屏与深夜情绪安抚",
        "follow_reason": "固定夜间陪伴感与鲜明人格辨识度",
        "default_cost_minutes": 50,
        "minimal_shoot_method": "台灯暖光 + 一杯水 + 一镜到底自然聊天",
        "requires_camera": True,
        "requires_interactive_artifact": False,
    },
    {
        "id": "fmt_parallel_cinema",
        "name": "《平行宇宙放映厅》",
        "suitable_topics": "两条人生路径对比、如果当年选了另一边、策略推演",
        "fixed_opening": "分屏左右画面：A 宇宙 vs B 宇宙，同一天早上 8 点",
        "visual_rules": "强左右分屏或色温对比（冷色/暖色），顶部标注累计时间/资金计数器",
        "narrative_beats": ["0-8s 分屏开局", "8-30s 第 1 个月与第 6 个月对比", "30-50s 决定分叉的真正变量", "50-65s 现实中的折中试探法"],
        "interactive_ending": "“想看哪两个选择的平行宇宙对照？评论区点单。”",
        "title_first_frame_promise": "把抽象选择变成肉眼可见的 AB 两条时间线",
        "retention_reason": "游戏推演般的对比好奇心，驱动看到最终结局",
        "suspense_progression": "开局 A 看似赢 -> 第 6 个月隐性成本反超 -> 亮出核心前提",
        "payoff_timing": "第 32-48 秒",
        "share_save_trigger": "极高转发率，适合发给一起纠结的朋友",
        "follow_reason": "强栏目识别度与点单式持续供给",
        "default_cost_minutes": 95,
        "minimal_shoot_method": "左右分屏 PPT/白板时间轴录屏 + 配音（可不出镜）",
        "requires_camera": False,
        "requires_interactive_artifact": False,
    },
    {
        "id": "fmt_practical_tutorial",
        "name": "实用演示教程",
        "suitable_topics": "表格去重、工具实操、流程防错、运营/财务/办公高频操作",
        "fixed_opening": "前 3 秒直接放 3 行脱敏样例表，红框指出「直接点默认按钮会留错哪一条」",
        "visual_rules": "高清放大录屏，鼠标高亮，步骤编号 1-2-3 固定左上角，无需出镜",
        "narrative_beats": ["0-5s 错误结果警示", "5-18s 原表备份与排序规则", "18-35s 边界情况（如时间相同）演示", "35-45s 3 步检查清单定格"],
        "interactive_ending": "“把这一步报错截图发评论区，下期专拆同类脏数据。”",
        "title_first_frame_promise": "明确交付一个马上能照抄防错的操作步骤，绝不硬套价值观升华",
        "retention_reason": "直给错/对对比，省去所有废话铺垫",
        "suspense_progression": "常见错误 -> 正确顺序 -> 边界陷阱兜底",
        "payoff_timing": "第 20-35 秒",
        "share_save_trigger": "高收藏率，观众留作下次遇到同类表格时查阅",
        "follow_reason": "系列化解决同一岗位的日常高频脏活",
        "default_cost_minutes": 35,
        "minimal_shoot_method": "3 行脱敏表格 + 电脑录屏 + 40 秒配音",
        "requires_camera": False,
        "requires_interactive_artifact": False,
    },
    {
        "id": "fmt_interactive_tool",
        "name": "互动小工具演示",
        "suitable_topics": "可量化计算、条件筛选、互动自测（前提：已有可用成品或已标注替代路径）",
        "fixed_opening": "前 3 秒先亮出两条直观对比时间条/结果卡片，再拖动滑块展示反转",
        "visual_rules": "手机竖屏/网页全屏演示，核心数字放大居中，操作动作丝滑直观",
        "narrative_beats": ["0-6s 结果反差画面", "6-22s 代入教学算例演示", "22-38s 观众换自己数字看翻转", "38-50s 口径边界与下期新增变量"],
        "interactive_ending": "有成品时引导体验并追踪完成率；无成品时严禁说「点主页就能用」，改为手算口径",
        "title_first_frame_promise": "让观众亲手算出与自己有关的结果，而不只是听博主讲结论",
        "retention_reason": "先看结果反转再交代方法，激发亲自试算欲望",
        "suspense_progression": "反差结论 -> 滑块实时变动 -> 亮出适用前提",
        "payoff_timing": "第 15-30 秒",
        "share_save_trigger": "观众截图自己的计算结果发给朋友/伴侣/同事",
        "follow_reason": "每期基于同一工具迭代一个真实新变量",
        "default_cost_minutes": 40,
        "minimal_shoot_method": "已上线小工具录屏 + 教学算例核对表",
        "requires_camera": False,
        "requires_interactive_artifact": True,
    },
]


def ensure_builtin_formats(db: Session) -> None:
    existing = {f.id for f in db.query(FormatTemplate).all()}
    changed = False
    for spec in BUILTIN_FORMATS:
        if spec["id"] not in existing:
            db.add(
                FormatTemplate(
                    id=spec["id"],
                    project_id=None,
                    name=spec["name"],
                    is_builtin=True,
                    suitable_topics=spec["suitable_topics"],
                    fixed_opening=spec["fixed_opening"],
                    visual_rules=spec["visual_rules"],
                    narrative_beats_json=json.dumps(spec["narrative_beats"], ensure_ascii=False),
                    interactive_ending=spec["interactive_ending"],
                    title_first_frame_promise=spec["title_first_frame_promise"],
                    retention_reason=spec["retention_reason"],
                    suspense_progression=spec["suspense_progression"],
                    payoff_timing=spec["payoff_timing"],
                    share_save_trigger=spec["share_save_trigger"],
                    follow_reason=spec["follow_reason"],
                    default_cost_minutes=spec["default_cost_minutes"],
                    minimal_shoot_method=spec["minimal_shoot_method"],
                    requires_camera=spec["requires_camera"],
                    requires_interactive_artifact=spec["requires_interactive_artifact"],
                )
            )
            changed = True
    if changed:
        db.commit()


def ensure_demo_project(db: Session) -> Project:
    """
    Create isolated Demo Project (is_demo=True) with:
    - 3 differentiated creator personas/accounts (互动工具号 / 职场口播号 / 办公实用教程号)
    - 8 evergreen kernels
    - 18 three-layer samples (explicitly tagged as teaching examples / cited samples)
    - 2 complete shot-by-shot production examples (interactive tool + practical tutorial / emotional narrative)
    Strictly excluded from real project stats, ranking, trends, and reviews!
    """
    ensure_default_sources(db)
    ensure_builtin_formats(db)

    demo = db.query(Project).filter(Project.id == "proj_demo_showcase").first()
    if demo is not None:
        return demo

    demo = Project(
        id="proj_demo_showcase",
        name="【演示样板间】零基础创作者起号示例项目",
        description="内置独立演示项目：含 18 条三层样本、8 个常青母题、3 位差异化博主档案与 2 份完整逐镜示例。所有演示数据严格与真实客户项目隔离，不计入真实项目统计与复盘。",
        client_label="官方演示（独立隔离）",
        is_demo=True,
    )
    db.add(demo)
    db.flush()

    # 3 differentiated accounts
    acc_tool = Account(
        id="acc_demo_tool",
        project_id=demo.id,
        name="林算盘 · 职场互动工具实验",
        platform="B站",
        handle="@linsuanpan_demo",
        followers_count=1280,
        target_audience="手里有多个 offer 或纠结租房/通勤成本的年轻打工人",
        value_promise="每期用一个极简可视化小工具把模糊选择算清",
        available_resources="前端单文件 HTML 计算器成品、脱敏算例库",
        today_time_minutes=60,
        primary_goal="tool_use",
        help_requests_json=json.dumps(["帮算两个 offer 哪个真划算", "帮做个房租通勤折算表", "帮核对加班折算时薪"], ensure_ascii=False),
        background="独立开发者兼职场效率工具作者",
        audience_situation="明天中午前要回复 HR，但只看月薪差额算不清隐性通勤代价",
        expertise_boundary="只讲可复算的时间/现金流口径，不做玄学职业规划预测",
        monetization_path="工具模板合集 + 轻咨询",
        attract_who="愿意亲手算账、看重口径透明的理性受众",
        avoid_who="只想听情绪宣泄或找免费外包定制的人",
        weekly_capacity=2,
        camera_privacy_limits="仅手部与录屏",
        equipment_budget="电脑录屏 + 麦克风",
        creator_archetype="tool_builder",
        style_empathy=50,
        style_sharpness=65,
        style_absurdity=20,
        style_reflection=60,
        style_practicality=95,
    )
    acc_career = Account(
        id="acc_demo_career",
        project_id=demo.id,
        name="陈白纸 · 30分钟职场口播",
        platform="抖音",
        handle="@chenbaizhi_demo",
        followers_count=340,
        target_audience="入职 1-4 年、正在准备跳槽或面试谈判的职场新人",
        value_promise="只用一张白纸和红笔，半小时讲清一个具体职场取舍",
        available_resources="8 年业务带队面试经验、A4 纸笔、面试提问清单",
        today_time_minutes=30,
        primary_goal="followers",
        help_requests_json=json.dumps(["面试怎么问清真实下班时间", "两个 offer 选大厂远还是小厂近", "试用期考核怎么留证据"], ensure_ascii=False),
        background="前互联网业务主管，现自由顾问",
        audience_situation="下班后只有零碎时间，想快速学会明天面试就能问出口的原话",
        expertise_boundary="只讲业务线真实面试与汇报经验，不冒充法务仲裁专家",
        monetization_path="1v1 简历面试复盘",
        attract_who="重视具体话术与可执行步骤的职场新人",
        avoid_who="期待一键躺赢的泛焦虑观众",
        weekly_capacity=3,
        camera_privacy_limits="可出镜",
        equipment_budget="手机 + 桌面支架 + A4 纸笔",
        creator_archetype="career_talk",
        style_empathy=75,
        style_sharpness=70,
        style_absurdity=15,
        style_reflection=55,
        style_practicality=85,
    )
    acc_tutorial = Account(
        id="acc_demo_tutorial",
        project_id=demo.id,
        name="苏表格 · 运营防错三行教程",
        platform="小红书",
        handle="@subiaoge_demo",
        followers_count=860,
        target_audience="每天导出客户表、对账表、填表记录的运营和执行同事",
        value_promise="用 3 行脱敏样例 40 秒讲透一个最容易删错数据的表格操作",
        available_resources="运营脱敏样例表库、录屏工具、常见报错排查清单",
        today_time_minutes=40,
        primary_goal="saves",
        help_requests_json=json.dumps(["同一客户多次填表怎么只留最新一次", "两张表核对手机号怎么防串行", "批量改报价单怎么防覆盖原表"], ensure_ascii=False),
        background="5 年电商与私域数据运营",
        audience_situation="下午 5 点要交表，怕点错去重把最新客户记录覆盖掉",
        expertise_boundary="聚焦日常 Excel/WPS/飞书表格防错，不讲重型数仓开发",
        monetization_path="运营高频表格模板包",
        attract_who="需要即拿即用检查步骤的一线运营/客服/财务",
        avoid_who="追求复杂宏编程的极客",
        weekly_capacity=4,
        camera_privacy_limits="纯录屏不出镜",
        equipment_budget="电脑录屏 + 免费剪辑软件",
        creator_archetype="tutorial",
        style_empathy=45,
        style_sharpness=40,
        style_absurdity=10,
        style_reflection=35,
        style_practicality=98,
    )
    db.add_all([acc_tool, acc_career, acc_tutorial])
    db.flush()

    # Personal assets for demo
    demo_assets = [
        Asset(
            id="ast_demo_calc",
            project_id=demo.id,
            account_id=acc_tool.id,
            asset_type="artifact",
            title="【教学示例】Offer 通勤真实时薪互动计算器（单文件HTML成品）",
            content="已测试完成的单文件 HTML 计算器：支持输入两个 offer 月薪与往返通勤小时，默认 22 天×8 小时，实时渲染两条时间条与增量时薪（A=49.59元/h，B=53.48元/h，增量=36.36元/h）。",
            source_ref="作者自研成品（教学示例）",
            visibility="public_quotable",
            tags_json=json.dumps(["offer", "通勤", "计算器", "工具"], ensure_ascii=False),
            reusable_prep=True,
            reuse_minutes_saved=45,
        ),
        Asset(
            id="ast_demo_table3",
            project_id=demo.id,
            account_id=acc_tutorial.id,
            asset_type="table",
            title="【教学示例】同一客户多次填表去重 3 行脱敏样例表",
            content="3 行脱敏样例：客户 C01 在 10:01、14:20 及 14:20（同时间戳不同行号）三次提交，演示默认去重错留 10:01 与按时间+行号降序后正确保留最新记录。",
            source_ref="脱敏教学样例",
            visibility="public_quotable",
            tags_json=json.dumps(["表格", "去重", "填表", "Excel", "最新一次"], ensure_ascii=False),
            reusable_prep=True,
            reuse_minutes_saved=20,
        ),
        Asset(
            id="ast_demo_paper",
            project_id=demo.id,
            account_id=acc_career.id,
            asset_type="skill",
            title="终面礼貌问清团队真实下班时间的 3 句实测问法",
            content="不直接问“你们加不加班”，而是问“这个岗位上线周与常规周的晚间协作节点大概在几点”，并观察对方回答具体度。",
            source_ref="创作者自述经历",
            visibility="public_quotable",
            tags_json=json.dumps(["面试", "offer", "通勤", "下班时间"], ensure_ascii=False),
        ),
        Asset(
            id="ast_demo_prepped_rec",
            project_id=demo.id,
            account_id=acc_tool.id,
            asset_type="prepped_recording",
            title="提前录制的通勤高峰实测与计算器录屏底材",
            content="已获授权可复用的主体实测录屏与时间条动画底材，触发热点或截止紧张时只需核对新事实与补拍 25 分钟开头即可成片。",
            source_ref="作者提前预备素材",
            visibility="public_quotable",
            tags_json=json.dumps(["通勤", "实测", "可复用"], ensure_ascii=False),
            reusable_prep=True,
            reuse_minutes_saved=95,
        ),
    ]
    db.add_all(demo_assets)
    db.flush()
    for a in demo_assets:
        upsert_search_doc(db, demo.id, "asset", a.id, a.title, a.content)

    # 8 evergreen kernels
    demo_kernels = [
        ("把模糊选择折算成可比账本", "实用任务", "职场与消费", "让人内耗的不是选项本身，而是把钱、通勤、精力和机会成本混成一团算不清。", "量化锚定降低决策不确定性", "若选项包含显著长期跃迁价值，单纯看当前时薪会失真", ["两个 offer 明天中午前回复", "租房便宜但远 vs 近但贵", "周末接副业是否划算"]),
        ("高频重复任务的安全防错法", "实用任务", "办公提效", "观众收藏教程不是想背理论，而是怕照做到第三步把原始数据覆盖掉。", "消除操作失误恐惧，用极简样例即时核验", "只有 3 条数据手工肉眼看反而比写公式更快", ["同一客户多次填表只留最新一次", "批量修改报价单防覆盖原表", "多表按手机号合并防错行"]),
        ("低成本先验证再重投入", "实用任务", "个人成长与起号", "大多数放弃不是因为没毅力，而是一上来就把第一步做得太重。", "缩小首步反馈闭环，用 30 分钟拿到真实信号", "需要长期复利沉淀的技能不能只看一次反馈就放弃", ["新号第一周测栏目假设", "做工具前先用纸笔测试需求", "换行业前先做一次周末实测"]),
        ("拆掉默认羞耻感的心理标本", "情绪母题", "心理与自我", "把隐秘的拖延、报复性熬夜或社交耗电命名出来，本身就能让人松一口气。", "去污名化与群体共鸣效应", "只停留在共鸣而不给轻动作容易滑向摆烂自嘲", ["下班在车里多坐十分钟", "收藏夹吃灰但忍不住继续点收藏", "明明很累却必须刷手机才算自己的一天"]),
        ("不招烦的边界表达原话", "实用任务", "职场与关系", "大家不是不懂拒绝的道理，而是张嘴那一刻不知道哪句话既不撕破脸又能守住底线。", "提供可即刻套用的低摩擦脚本", "面对恶意越界方，过度客气反而会被继续试探", ["面试问清真实下班时间", "婉拒同事临时甩锅", "向客户明确需求变更边界"]),
        ("消费决策中的隐性维护成本", "实用任务", "生活与理财", "买的时候只看标价，真正劝退你的是买回来之后每次清洗、收纳和折旧的麻烦。", "暴露全生命周期成本（TCO）", "高频刚需品买省心款反而更省时间", ["买便宜咖啡机还是每天买现磨", "办年卡健身房的实际单次成本", "买二手车还是租车周末出行"]),
        ("信息过载时代的减法清单", "情绪母题", "注意力管理", "焦虑往往来自同时盯着 10 个指标，真正能动手的永远只有今晚这一件事。", "降低认知负荷，重建掌控感", "在复杂专业决策里过度简化会遗漏关键风险", ["起号时只盯一个主指标", "每天只选一件最值钱的事先做", "清理无效信息源只留可验证证据"]),
        ("把失败现场变成可复盘样本", "娱乐体验", "真实记录", "观众对完美人设已经免疫，反而对“诚实展示翻车过程+如何修好”有极高信任。", "真实性偏差与过程共创感", "无复盘的纯卖惨很快会消耗观众耐心", ["记录零粉丝第一条视频真实播放与改法", "拆解一次做砸了的运营活动复盘", "公开展示错误公式导致的数据翻车"]),
    ]
    for idx, (name, cat, pcat, insight, mech, ce, scens) in enumerate(demo_kernels, start=1):
        k = Kernel(
            id=f"krn_demo_{idx:02d}",
            project_id=demo.id,
            name=name,
            category=cat,
            parent_category=pcat,
            life_insight=insight,
            psych_mechanism=mech,
            counterexample=ce,
            scenarios_json=json.dumps(scens, ensure_ascii=False),
            angles_json=json.dumps(["反差算账切入", "错题避坑切入", "半小时小实验切入"], ensure_ascii=False),
            timeline_json=json.dumps([{"date": "2026-Q1", "note": "演示母题入库，覆盖常青高频场景"}], ensure_ascii=False),
            tags_json=json.dumps([cat, pcat], ensure_ascii=False),
            usage_count=idx % 3 + 1,
        )
        db.add(k)
        upsert_search_doc(db, demo.id, "kernel", k.id, k.name, f"{k.life_insight} {' '.join(scens)}")

    # 18 three-layer samples (explicitly labeled as demo/teaching examples)
    sample_topics = [
        ("【教学示例】两个 offer 到底差多少钱：月薪12000通勤3h vs 月薪10000通勤0.5h", "假设每月22天×8h，A多2000元但多占55小时，增量每小时36.36元（教学算例）", "B站", "demo_teaching"),
        ("【教学示例】运营表格去重：同一客户有多次填表记录，只留最新一次", "脱敏3行样例演示默认去重错误、按时间降序正确结果及同时间戳兜底处理", "小红书", "demo_teaching"),
        ("【教学示例】我拒绝了通勤两小时的工作后，租房和市区通勤怎么算总账", "把房租差价、地铁费与每天多睡1小时折算在同一张纸上对比", "知乎", "demo_teaching"),
        ("【教学示例】通勤时间怎么算才不骗自己：门到门 vs 地铁在途时间差 35 分钟", "区分地图预估车程与真实出门等车安检步行耗时", "抖音", "demo_teaching"),
        ("【教学示例】用 Excel 做报价单时最容易覆盖原文件的三个操作习惯", "演示只读模板、日期版本号与数据校验三步防错", "小红书", "demo_teaching"),
        ("【教学示例】面试终面怎么问清真实下班时间而不让 HR 反感", "用业务协作节点替代直接问加不加班，附 3 句实测问法", "抖音", "demo_teaching"),
        ("【教学示例】下班把车停进地库后为什么总想独自多坐十分钟", "情绪切片标本：从角色切换过渡期视角解释，不强行说教", "B站", "demo_teaching"),
        ("【教学示例】新号零粉丝第一周为什么不该日更而该拍成对可比选题", "按周产能排 6 条实验，每组测一个单变量而不是盲目堆量", "知乎", "demo_teaching"),
        ("【教学示例】两张客户表按手机号匹配为什么老出现科学计数法串行", "文本格式导入与 15 位数字精度截断实操避坑", "小红书", "demo_teaching"),
        ("【教学示例】年卡健身房单次真实成本计算器：去不到 25 次比次卡更贵", "全生命周期成本算账，引导观众代入过去三个月真实频次", "B站", "demo_teaching"),
        ("【教学示例】收藏夹存了 300 条干货却从未打开：怎么用 5 分钟清空并只留今晚能做的 1 条", "心理标本 + 极简行动清单，降低信息囤积焦虑", "小红书", "demo_teaching"),
        ("【教学示例】租房签约前拿手机拍 6 个角落，退房少扯皮 80% 押金", "具体可执行检查清单，目标为高收藏与转发", "抖音", "demo_teaching"),
        ("【教学示例】自由职业报价怎么拆阶段款，避免改到第七版还不结账", "合同里程碑与修改次数约定话术样例", "知乎", "demo_teaching"),
        ("【教学示例】周末副业接单到底值不值得：扣掉沟通改稿后真实时薪是多少", "算清沟通隐性工时，给出接单底价红线算式", "B站", "demo_teaching"),
        ("【教学示例】高播放 10 万只涨 20 粉 vs 1 万播放涨 30 粉：复盘目标不同结论反转", "展示触达与每千播涨粉双口径差异与归因边界", "知乎", "demo_teaching"),
        ("【教学示例】离截止只剩 45 分钟怎么靠提前录好的实测底材救场", "从头做 120 分钟 vs 复用实测底材 25 分钟的排期反转示例", "B站", "demo_teaching"),
        ("【教学示例】小预算独居一周备菜动线：周日晚 40 分钟搞定 5 顿不重样", "实用生活流程拆解，含采购清单与保鲜顺序", "小红书", "demo_teaching"),
        ("【教学示例】为什么同一话题两条热榜渠道同时抓到只能算一份证据", "聚合去重与缓存命中科普样例，避免误把单快照写成全网加速", "B站", "demo_teaching"),
    ]
    now = utcnow()
    for i, (title, excerpt, plat, board) in enumerate(sample_topics, start=1):
        analysis = build_three_layer_analysis(title, excerpt, plat, board, has_comments=False, is_example=True)
        cl = EventCluster(
            id=f"evt_demo_{i:02d}",
            project_id=demo.id,
            title=title,
            entities_json=json.dumps(analysis["entities"], ensure_ascii=False),
            platforms_json=json.dumps([plat], ensure_ascii=False),
            propagation_trail_json=json.dumps([{"platform": plat, "board": board, "observed_at": now.isoformat()}], ensure_ascii=False),
            lifecycle="evergreen",
            trend_status="unknown",
            evidence_count=1,
            snapshot_count=1,
            amateur_friendly=True,
            celebrity_downweighted=False,
            is_example=True,
            l1_json=json.dumps(analysis["l1"], ensure_ascii=False),
            l2_json=json.dumps(analysis["l2"], ensure_ascii=False),
            l3_json=json.dumps(analysis["l3"], ensure_ascii=False),
            counterexamples_json=json.dumps(analysis["counterexamples"], ensure_ascii=False),
            unknowns_json=json.dumps(analysis["unknowns"], ensure_ascii=False),
        )
        db.add(cl)
        db.flush()
        sig = RawSignalRecord(
            id=f"sig_demo_{i:02d}",
            project_id=demo.id,
            platform=plat,
            source_board=board,
            aggregator_channel="demo_seed",
            raw_id=f"demo_{i:02d}",
            raw_title=title,
            raw_excerpt=excerpt,
            sample_source="teaching_example",
            license_scope="demo_builtin",
            is_example=True,
            cluster_id=cl.id,
            observed_at=now - timedelta(hours=i),
        )
        db.add(sig)
        upsert_search_doc(db, demo.id, "cluster", cl.id, title, excerpt)

    # Audience questions & benchmarks for demo
    db.add_all(
        [
            AudienceQuestion(
                project_id=demo.id,
                question_text="手里有两个 offer，A 月薪多 2000 但每天往返多 2.5 小时，怎么算哪个划算？",
                normalized_key="手里有两个offer怎么算划算",
                source_type="comment",
                source_scope="演示样例受众提问（标为示例）",
                author_ref="demo_user_1",
                platform="B站",
                cluster_topic="offer通勤算账",
                hit_count=7,
                total_sample_size=24,
            ),
            AudienceQuestion(
                project_id=demo.id,
                question_text="运营导出表里同一个客户填了三次表单，直接删重复项总是留成最早那条怎么办？",
                normalized_key="同一客户多次填表只留最新一次",
                source_type="qa",
                source_scope="演示样例运营提问（标为示例）",
                author_ref="demo_user_2",
                platform="小红书",
                cluster_topic="表格去重",
                hit_count=11,
                total_sample_size=24,
            ),
        ]
    )
    db.add_all(
        [
            BenchmarkSample(
                project_id=demo.id,
                author_handle="@demo_peer_a",
                platform="B站",
                format_type="口播",
                title="职场 offer 别乱选，听完这 3 条大道理不迷茫",
                hours_since_publish=72,
                views=8200,
                saves=110,
                gives_verifiable_answer="no",
                topic_tag="offer",
            ),
            BenchmarkSample(
                project_id=demo.id,
                author_handle="@demo_peer_a",
                platform="B站",
                format_type="口播",
                title="工资差两千块怎么选？聊聊我的想法",
                hours_since_publish=72,
                views=6500,
                saves=85,
                gives_verifiable_answer="no",
                topic_tag="offer",
            ),
            BenchmarkSample(
                project_id=demo.id,
                author_handle="@demo_peer_a",
                platform="B站",
                format_type="口播",
                title="把通勤折算进时薪后，我用表格算出了真实差距",
                hours_since_publish=72,
                views=24500,
                saves=1320,
                gives_verifiable_answer="yes",
                topic_tag="offer",
            ),
        ]
    )

    # Briefs + Series Columns (2 hypotheses + 6-episode schedule)
    db.add(
        Brief(
            id="brf_demo_01",
            project_id=demo.id,
            account_id=acc_tool.id,
            version=1,
            raw_input="用已有的 offer 通勤计算器演示两个 offer 差多少钱，目标是工具使用，控制在 60 分钟内完成。",
            primary_goal="tool_use",
            guardrail_metric="工具跳出率与错误输入率",
            core_judgment="先展示 242h vs 187h 两条时间条的结果反差，再引导观众输入自己的数字",
            required_scene="手里有两个 offer，明天中午前要回复 HR",
            forbidden_zones="禁止虚构本人亲历, 禁止说教套话",
            platform="B站",
            budget_minutes=60,
            production_mode="互动小工具演示",
        )
    )
    db.add(
        SeriesColumn(
            id="col_demo_01",
            project_id=demo.id,
            account_id=acc_career.id,
            name="栏目假设 A · 一张纸算清职场选择题",
            audience_desc="工作 1-4 年、面临跳槽/涨薪/租房具体取舍的职场新人",
            episode_promise="每期只用一张 A4 白纸和红笔，45 秒内算清一个常见选择的隐性账",
            unique_evidence="8 年业务带队面试与真实成本拆解口径",
            repeat_cost_minutes=30,
            follow_up_topics_json=json.dumps(
                ["两个 offer 通勤差价（教学算例）", "租房近贵 vs 远便宜临界点", "跳槽涨薪 20% 但取消年终奖怎么算"],
                ensure_ascii=False,
            ),
            schedule_json=json.dumps(
                [
                    {"episode": 1, "week": 1, "pair": "A1", "topic": "两千块买 55 小时：纸笔圈格版", "variable": "基线对照组"},
                    {"episode": 2, "week": 1, "pair": "A2", "topic": "面试怎么问清真实下班时间", "variable": "同形式换具体话术切入"},
                    {"episode": 3, "week": 2, "pair": "A-复验", "topic": "租房远近差 800 元怎么算", "variable": "复验纸笔圈格对千播涨粉的稳定性"},
                    {"episode": 4, "week": 2, "pair": "B1", "topic": "运营 3 行表去重只留最新一次", "variable": "栏目 B 实操收藏基线"},
                    {"episode": 5, "week": 3, "pair": "B2", "topic": "两张表核对手机号防串行", "variable": "同结构换第二高频任务"},
                    {"episode": 6, "week": 3, "pair": "B-复验", "topic": "批量改报价单防覆盖原表", "variable": "复验检查清单对收藏率的拉动"},
                ],
                ensure_ascii=False,
            ),
            decision_rules_json=json.dumps(
                {
                    "keep": "同栏目连续 2 条主指标高于本账号中位数且工时不超标则保留",
                    "supplement": "样本少于 5 条时不宣布定位跑通，继续按周产能补样",
                    "pivot": "若连续 2 条触达达标但主指标低于中位数 30%，只改开头人群限定或结尾承诺",
                },
                ensure_ascii=False,
            ),
        )
    )

    # 2 complete shot-by-shot production examples (1. Interactive tool / offer math; 2. Practical tutorial / 3-row table dedup)
    d1 = ProductionDraft(
        id="drf_demo_offer_tool",
        project_id=demo.id,
        account_id=acc_tool.id,
        title="【教学示例】两千块，买你 55 小时，卖吗？两个 offer 真实时薪计算演示",
        platform="B站",
        format_id="fmt_interactive_tool",
        kernel_ids_json=json.dumps(["krn_demo_01"], ensure_ascii=False),
        asset_ids_json=json.dumps(["ast_demo_calc"], ensure_ascii=False),
        current_version_num=1,
    )
    d1_payload = {
        "angles": [{"index": 0, "name": "先看结果反差再代入计算器", "core_point": "每月多 2000 元换走 55 小时，增量仅 36.36 元/小时（教学算例）"}],
        "selected_angle": {"index": 0, "name": "先看结果反差再代入计算器"},
        "titles": ["两千块买你 55 小时卖吗？两个 offer 真实时薪演示【教学算例】"],
        "cover_text": "多拿2000元 vs 多耗55小时",
        "first_frame_sketch": "左右两条时间条对比：左 242h/月（49.59元/h），右 187h/月（53.48元/h）",
        "hooks": [
            {"type": "结果反差", "text": "两千块，买你 55 小时，卖吗？先看这两条时间条。"},
            {"type": "具体问题", "text": "手里有两个 offer 明天中午回复，月薪多两千但每天多通勤两小时半怎么算？"},
            {"type": "视觉动作", "text": "拖动通勤滑块从 0.5 小时拉到 3 小时，真实时薪直接从 53.48 掉到 49.59。"},
        ],
        "recommended_hook_index": 0,
        "storyboard": [
            {"index": 1, "start_sec": 0, "end_sec": 5, "camera_action": "全屏时间条对比动画：A 242h vs B 187h", "spoken_text": "两千块，买你 55 小时，卖吗？先别看月薪，看这两条时间条。", "screen_text": "2000元 换 55小时？", "asset_ref": "ast_demo_calc", "emotion_sound": "干脆直接，配时间条拉长音效", "viewer_question": "55 小时是怎么算出来的？", "payoff_flag": False, "locked": True},
            {"index": 2, "start_sec": 5, "end_sec": 18, "camera_action": "录屏填入教学算例：22天×8h，A=12000/3h，B=10000/0.5h", "spoken_text": "按每月 22 天、每天 8 小时这个教学算例口径：A 往返 3 小时总占 242 小时，每小时 49.59 元；B 往返半小时总占 187 小时，每小时 53.48 元。", "screen_text": "教学算例口径（仅计工作+通勤）", "asset_ref": "ast_demo_calc", "emotion_sound": "清晰报数，右下角标明教学算例", "viewer_question": "多出来的两千块划不划算？", "payoff_flag": True, "locked": False},
            {"index": 3, "start_sec": 18, "end_sec": 32, "camera_action": "高亮增量时薪 36.36 元，并拖动通勤滑块实时刷新", "spoken_text": "算增量更直白：A 每月多占你 55 小时，多出来的 2000 块折合每小时只有 36.36 元。把滑块换成你自己的往返分钟数，结果立刻跳出来。", "screen_text": "增量收入：36.36 元/小时", "asset_ref": "ast_demo_calc", "emotion_sound": "滑块拖动清脆提示音", "viewer_question": "这能代表所有 offer 吗？", "payoff_flag": False, "locked": False},
            {"index": 4, "start_sec": 32, "end_sec": 44, "camera_action": "展示前提说明框 + 下期预览「加班频率开关」", "spoken_text": "注意这个口径只算工作和通勤，不含成长背书和隐性加班。你可以先套自己的数字测一下，下一期我只加一个变量：每周加班频率。", "screen_text": "口径前提 + 下期新增：加班频率", "asset_ref": "ast_demo_calc", "emotion_sound": "平和收尾，留 2 秒卡片截图", "viewer_question": "加上加班怎么反转？", "payoff_flag": False, "locked": False},
        ],
        "prep_checklist": ["确认计算器成品可正常打开", "核对 49.59 / 53.48 / 36.36 三组数字无误", "屏幕固定显示「教学算例口径」标注"],
        "shoot_order": ["1. 录制计算器滑块交互全屏画面", "2. 录制口播配音并校准时间轴"],
        "estimated_minutes": 40,
        "pinned_comment": "算例仅计工作与通勤（22天×8h）。你手上的两个选项差多少通勤？测完可以把差额留在评论区，下期我们加上加班变量一起算。",
        "next_episode_promise": "下一期只新增一个变量：加班频率，看真实时薪何时再次反转。",
        "audit_report": {"passed": True, "total_duration_sec": 44, "cliches_found": [], "issues": []},
    }

    d2 = ProductionDraft(
        id="drf_demo_excel_dedup",
        project_id=demo.id,
        account_id=acc_tutorial.id,
        title="【教学示例】同一客户多次填表只留最新一次：3 行样例 40 秒讲透",
        platform="小红书",
        format_id="fmt_practical_tutorial",
        kernel_ids_json=json.dumps(["krn_demo_02"], ensure_ascii=False),
        asset_ids_json=json.dumps(["ast_demo_table3"], ensure_ascii=False),
        current_version_num=1,
    )
    d2_payload = {
        "angles": [{"index": 0, "name": "三行脱敏样例防错演示（不强行升华）", "core_point": "直接点去重会留成最早一条；按时间+序号降序后再去重才稳"}],
        "selected_angle": {"index": 0, "name": "三行脱敏样例防错演示"},
        "titles": ["同一客户多次填表只留最新一次：3 行脱敏样例防删错"],
        "cover_text": "客户多次填表｜只留最新一条",
        "first_frame_sketch": "高清放大 3 行脱敏表格，红框标出默认去重留错 10:01 的旧记录",
        "hooks": [
            {"type": "结果反差", "text": "同一客户填了三次表，直接点删除重复项会留成最早那条旧记录。"},
            {"type": "具体问题", "text": "运营导出的填表记录里同一客户有多条，怎么稳稳只留最新一次？"},
            {"type": "视觉动作", "text": "先复制一份原表，看这 3 行脱敏样例两步搞定去重。"},
        ],
        "recommended_hook_index": 0,
        "storyboard": [
            {"index": 1, "start_sec": 0, "end_sec": 6, "camera_action": "录屏特写 3 行脱敏样例（C01 10:01 / 14:20 / 14:20），演示直接去重结果错误", "spoken_text": "同一客户多次填表只想留最新一次？别直接点删除重复项，它默认保留从上往下第一条，会把 10 点的旧记录留下来。", "screen_text": "错误示范：直接去重留错旧记录", "asset_ref": "ast_demo_table3", "emotion_sound": "干脆演示报错红框", "viewer_question": "那正确顺序是什么？", "payoff_flag": False, "locked": False},
            {"index": 2, "start_sec": 6, "end_sec": 22, "camera_action": "录屏演示：1.复制原表备份 -> 2.添加辅助行号 -> 3.按「提交时间降序+行号降序」自定义排序", "spoken_text": "正确做三步：先复制一份原表防止误覆盖；接着新增一列原始行号；然后打开自定义排序，主关键字按提交时间降序，次关键字按行号降序。", "screen_text": "核心：提交时间降序 + 行号降序", "asset_ref": "ast_demo_table3", "emotion_sound": "清晰步骤提示音", "viewer_question": "两条时间一模一样怎么办？", "payoff_flag": True, "locked": False},
            {"index": 3, "start_sec": 22, "end_sec": 34, "camera_action": "点按「客户ID」删除重复项，放大核对 14:20 后填的那条被准确留下", "spoken_text": "为什么要加行号作为第二排序？因为一旦客户在同一分钟提交两次，行号大的才是真正最后那次。排完再按客户ID去重，最新一条稳稳留住。", "screen_text": "同时间戳兜底：保留更大行号", "asset_ref": "ast_demo_table3", "emotion_sound": "绿框核对通过", "viewer_question": "我怎么检查自己没删错？", "payoff_flag": False, "locked": False},
            {"index": 4, "start_sec": 34, "end_sec": 42, "camera_action": "定格 3 步检查清单页面供截图收藏", "spoken_text": "最后按这张 3 步检查单抽查任意 2 个客户确认时间最大即可，截图存下来下次导表直接照做。", "screen_text": "3 步防错检查清单（截图收藏）", "asset_ref": "ast_demo_table3", "emotion_sound": "利落收尾，不喊口号不升华", "viewer_question": "下期讲什么表格防错？", "payoff_flag": False, "locked": False},
        ],
        "prep_checklist": ["准备 3 行完全脱敏样例表（不含任何真实客户姓名电话）", "测试同时间戳两行排序行为"],
        "shoot_order": ["1. 录制错误结果与正确排序去重两段录屏", "2. 配 42 秒清晰口播"],
        "estimated_minutes": 35,
        "pinned_comment": "步骤总结：备份原表 -> 补行号 -> 提交时间降序+行号降序 -> 按客户ID去重 -> 抽检2个客户。你导表还常卡在哪一步？",
        "next_episode_promise": "下一期同模板拆解：两张表按手机号匹配最新跟进人防串行。",
        "audit_report": {"passed": True, "total_duration_sec": 42, "cliches_found": [], "issues": []},
    }

    db.add_all([d1, d2])
    db.flush()
    db.add_all(
        [
            DraftVersion(draft_id=d1.id, project_id=demo.id, version_num=1, change_summary="演示成品 v1", payload_json=json.dumps(d1_payload, ensure_ascii=False)),
            DraftVersion(draft_id=d2.id, project_id=demo.id, version_num=1, change_summary="演示成品 v1", payload_json=json.dumps(d2_payload, ensure_ascii=False)),
        ]
    )

    # Demo Kanban & 2 demo publish records (Example 4: A 100k views +20 followers vs B 10k views +30 followers)
    k1 = KanbanItem(id="kbn_demo_1", project_id=demo.id, account_id=acc_career.id, title="【示例复盘甲】泛职场焦虑吐槽（10万播/+20粉）", column_status="published_review", platform="抖音", cover_color="violet", scheduled_date=(now - timedelta(days=5)).strftime("%Y-%m-%d"), primary_goal="followers", hypothesis="泛职场情绪能拉高播放，测试千播涨粉效率")
    k2 = KanbanItem(id="kbn_demo_2", project_id=demo.id, account_id=acc_career.id, title="【示例复盘乙】一张纸圈55格算两个offer（1万播/+30粉）", column_status="published_review", platform="抖音", cover_color="emerald", scheduled_date=(now - timedelta(days=3)).strftime("%Y-%m-%d"), primary_goal="followers", hypothesis="具体处境+纸笔算法虽然播量更小，但每千播涨粉更高")
    k3 = KanbanItem(id="kbn_demo_3", project_id=demo.id, account_id=acc_tutorial.id, draft_id=d2.id, title="同一客户多次填表只留最新一次（3行样例）", column_status="to_shoot", platform="小红书", cover_color="rose", scheduled_date=(now + timedelta(days=1)).strftime("%Y-%m-%d"), primary_goal="saves", hypothesis="3行防错样例带动高收藏率")
    db.add_all([k1, k2, k3])
    db.flush()

    snap_json = json.dumps(freeze_persona_snapshot(acc_career), ensure_ascii=False)
    p1 = PublishRecord(
        id="pub_demo_a",
        project_id=demo.id,
        account_id=acc_career.id,
        kanban_item_id=k1.id,
        publish_date=now - timedelta(days=5),
        platform="抖音",
        format_type="真人口播",
        actual_title="【示例甲】为什么打工人越来越累（泛情绪版）",
        actual_duration_sec=52,
        actual_cost_minutes=40,
        promotion_type="organic",
        hypothesis="测试泛情绪触达与涨粉效率",
        primary_goal="followers",
        primary_metric_key="followers_per_1k_views",
        attribution_scope="per_video",
        persona_snapshot_json=snap_json,
    )
    p2 = PublishRecord(
        id="pub_demo_b",
        project_id=demo.id,
        account_id=acc_career.id,
        kanban_item_id=k2.id,
        publish_date=now - timedelta(days=3),
        platform="抖音",
        format_type="真人口播",
        actual_title="【示例乙】一张纸圈掉55格算出两个offer真实差价",
        actual_duration_sec=44,
        actual_cost_minutes=30,
        promotion_type="organic",
        hypothesis="测试具体处境纸笔版对千播涨粉的提升",
        primary_goal="followers",
        primary_metric_key="followers_per_1k_views",
        attribution_scope="per_video",
        persona_snapshot_json=snap_json,
    )
    db.add_all([p1, p2])
    db.flush()

    db.add_all(
        [
            MetricSnapshot(project_id=demo.id, publish_record_id=p1.id, window_label="72h", is_window_complete=True, impressions=420000, views=100000, likes=1900, comments=86, completion_rate=31.5, new_followers=20, account_daily_new_followers=45, saves=280, source_note="演示样例（教学复盘反转）"),
            MetricSnapshot(project_id=demo.id, publish_record_id=p2.id, window_label="72h", is_window_complete=True, impressions=58000, views=10000, likes=520, comments=64, completion_rate=44.2, new_followers=30, account_daily_new_followers=38, saves=420, source_note="演示样例（教学复盘反转）"),
        ]
    )

    from app.services.video_analyzer import analyze_video_skeleton

    demo_transcript = (
        "两千块买你每个月五十五个小时，你卖不卖？先别急着看月薪数字，拿出一张白纸跟我算这笔账。\n"
        "很多人选 offer 只看税前多两千，但每天多通勤两小时半，一个月 22 天就多耗掉 55 个小时。\n"
        "结果一除你会发现，这多出来的两千块折合时薪只有 36 块 3，比你原来的时薪还低一大截！\n"
        "你手上最近有没有纠结的选择？把通勤时间和差价报在评论区，下期我加上加班频率继续帮大家算。"
    )
    demo_style = analyze_video_skeleton(
        title="【示例拆解】一张白纸算清两个 Offer 真实时薪：多拿 2000 反而亏了？",
        platform="B站",
        duration_sec=52,
        transcript_text=demo_transcript,
        segments=[
            {"start_sec": 0.0, "end_sec": 3.5, "text": "两千块买你每个月五十五个小时，你卖不卖？"},
            {"start_sec": 3.5, "end_sec": 18.0, "text": "很多人选 offer 只看税前多两千，但每天多通勤两小时半，一个月就多耗掉 55 个小时。"},
            {"start_sec": 18.0, "end_sec": 38.0, "text": "结果一除你会发现，多出来的两千块折合时薪只有 36 块 3，比原来还低一大截！"},
            {"start_sec": 38.0, "end_sec": 52.0, "text": "把你的通勤时间和差价报在评论区，下期加上加班频率继续帮大家算。"},
        ],
        hot_comments=[
            {"text": "看到 55 小时那一秒直接破防，原来我每天通勤都在倒贴", "likes": 1280, "author": "打工人阿木"},
            {"text": "白纸画格子比干讲道理直观十倍，建议出租房通勤版！", "likes": 640, "author": "小陈算账"},
        ],
        tags=["职场避坑", "算账反差", "口播模板"],
        stats={"views": 245000, "views_text": "24.5万播放", "likes": 18600, "low_follower_hit": True},
        transcript_source="bilibili_subtitle",
    )
    db.add(
        VideoReference(
            id="vref_demo_offer_skeleton",
            project_id=demo.id,
            platform="B站",
            url="https://www.bilibili.com/video/BV1demoOffer01",
            author_name="纸笔算账示范号",
            title="【示例拆解】一张白纸算清两个 Offer 真实时薪：多拿 2000 反而亏了？",
            cover_url="",
            duration_sec=52,
            transcript_json=json.dumps(
                {
                    "text": demo_transcript,
                    "segments": [
                        {"start_sec": 0.0, "end_sec": 3.5, "text": "两千块买你每个月五十五个小时，你卖不卖？"},
                        {"start_sec": 3.5, "end_sec": 18.0, "text": "很多人选 offer 只看税前多两千，但每天多通勤两小时半，一个月就多耗掉 55 个小时。"},
                        {"start_sec": 18.0, "end_sec": 38.0, "text": "结果一除你会发现，多出来的两千块折合时薪只有 36 块 3，比原来还低一大截！"},
                        {"start_sec": 38.0, "end_sec": 52.0, "text": "把你的通勤时间和差价报在评论区，下期加上加班频率继续帮大家算。"},
                    ],
                    "source": "bilibili_subtitle",
                    "source_label": "内置爆款拆解示范",
                    "description": "展示如何用 0~3 秒反常识数字钩子 + 白纸算账反转完成高互动口播。",
                    "tags": ["职场避坑", "算账反差", "口播模板"],
                    "hot_comments": [
                        {"text": "看到 55 小时那一秒直接破防，原来我每天通勤都在倒贴", "likes": 1280, "author": "打工人阿木"},
                        {"text": "白纸画格子比干讲道理直观十倍，建议出租房通勤版！", "likes": 640, "author": "小陈算账"},
                    ],
                    "stats": {"views": 245000, "views_text": "24.5万播放", "likes": 18600, "low_follower_hit": True},
                    "degraded_reason": "",
                    "warnings": [],
                },
                ensure_ascii=False,
            ),
            keyframe_grid_path="",
            style_analysis_json=json.dumps(demo_style, ensure_ascii=False),
            is_saved=True,
        )
    )

    db.add(
        WatchSubscription(
            project_id=demo.id,
            name="订阅：offer 通勤算账 × B站 × 互动演示",
            problem_keyword="offer",
            platform="B站",
            format_id="fmt_interactive_tool",
            min_independent_authors=1,
            min_baseline_multiplier=1.5,
            prepped_asset_ids_json=json.dumps(["ast_demo_prepped_rec", "ast_demo_calc"], ensure_ascii=False),
            pending_evidence_slots_json=json.dumps(["最新一线城市平均通勤报告数据", "开头3秒当周热点钩子"], ensure_ascii=False),
            scratch_minutes=120,
            reuse_minutes=25,
        )
    )

    db.commit()
    return demo
