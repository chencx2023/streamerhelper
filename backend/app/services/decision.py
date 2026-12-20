from __future__ import annotations

import json
from datetime import timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models import (
    Account,
    Asset,
    AudienceQuestion,
    Brief,
    EventCluster,
    FormatTemplate,
    Kernel,
    Project,
    PublishRecord,
    RawSignalRecord,
    Recommendation,
    SupplyGapAudit,
    utcnow,
)
from app.services.search import tfidf_cosine_similarity


GOAL_META: dict[str, dict[str, str]] = {
    "reach": {
        "label": "触达/破圈",
        "primary_metric": "同窗有效播放量（72h）",
        "primary_metric_key": "views",
        "guardrail": "前3秒完播率与负面反馈率",
        "window": "72h",
        "next_watch_reason": "结尾抛出一类观众明天就会遇到的延伸场景，降低点进主页的心理门槛",
    },
    "followers": {
        "label": "涨粉/留人",
        "primary_metric": "每千播放可归因新增关注",
        "primary_metric_key": "followers_per_1k_views",
        "guardrail": "取关率与目标人群评论占比",
        "window": "72h",
        "next_watch_reason": "片尾明确预告下一期连续拆解的同类具体难题，形成栏目期待",
    },
    "saves": {
        "label": "收藏/实用交付",
        "primary_metric": "每千播放收藏数",
        "primary_metric_key": "saves_per_1k_views",
        "guardrail": "评论区卡壳报错率与制作工时",
        "window": "7d",
        "next_watch_reason": "给出一套可复用的检查清单，下一期继续覆盖同工作流里的下一个高频步骤",
    },
    "discussion": {
        "label": "有效讨论",
        "primary_metric": "抽样有效提问/实质回复占比（附分母）",
        "primary_metric_key": "valid_discussion_rate",
        "guardrail": "情绪对立/跑题评论占比",
        "window": "72h",
        "next_watch_reason": "承诺下一期挑一条点赞最高的具体真实处境直接帮算/帮拆",
    },
    "tool_use": {
        "label": "工具使用",
        "primary_metric": "可归因首次完成数与完成/独立打开比",
        "primary_metric_key": "tool_completion_rate",
        "guardrail": "工具跳出率与错误输入反馈",
        "window": "7d",
        "next_watch_reason": "下一期只新增一个真实变量（如加班频率/税前税后）升级同一工具",
    },
    "conversion": {
        "label": "咨询或成交",
        "primary_metric": "用户确认的有效咨询/成交数（标注追踪口径）",
        "primary_metric_key": "confirmed_conversions",
        "guardrail": "低意向询单占比与交付工时",
        "window": "7d",
        "next_watch_reason": "展示完整解决前后的对比证据与透明适用边界，过滤非目标人群",
    },
}


def compute_offer_commute_example(
    salary_a: float = 12000.0,
    commute_a_h: float = 3.0,
    salary_b: float = 10000.0,
    commute_b_h: float = 0.5,
    work_days: int = 22,
    work_hours_per_day: float = 8.0,
) -> dict[str, Any]:
    """Code-computed teaching math example (never hallucinated, always labeled as example)."""
    base_hours = work_days * work_hours_per_day
    total_a = base_hours + work_days * commute_a_h
    total_b = base_hours + work_days * commute_b_h
    extra_salary = salary_a - salary_b
    extra_hours = total_a - total_b
    hourly_a = round(salary_a / total_a, 2)
    hourly_b = round(salary_b / total_b, 2)
    incremental_hourly = round(extra_salary / extra_hours, 2) if extra_hours != 0 else None
    return {
        "is_teaching_example": True,
        "assumptions": f"教学算例口径：每月工作 {work_days} 天、每天工作 {work_hours_per_day:g} 小时，仅计工作与往返通勤时间，不含隐性加班与成长溢价",
        "extra_salary": round(extra_salary, 2),
        "extra_hours": round(extra_hours, 2),
        "hourly_a": hourly_a,
        "hourly_b": hourly_b,
        "incremental_hourly": incremental_hourly,
    }


def _camera_restricted(limit_text: str) -> bool:
    t = (limit_text or "").strip()
    return any(k in t for k in ("不出镜", "不露脸", "仅手部", "纯录屏", "纯图文"))


def _build_asset_evidence_lines(
    assets: list[Asset],
    topic_text: str,
    allow_reasoning_only: bool = True,
) -> tuple[list[Asset], list[str], list[str]]:
    """
    Filter assets strictly by authorization:
    - revoked=True -> NEVER used
    - private_only -> NEVER quoted or used for external recommendations
    - reasoning_only -> can inform reasoning (noted as non-quotable), NEVER publicly quoted
    - public_quotable -> can be cited directly in '为什么是你'
    """
    usable = [a for a in assets if not a.revoked and a.visibility != "private_only"]
    scored: list[tuple[float, Asset]] = []
    for a in usable:
        sim = tfidf_cosine_similarity(topic_text, f"{a.title} {a.content} {a.tags_json}")
        bonus = 0.25 if a.asset_type in ("artifact", "prepped_recording", "table", "screenshot") else 0.0
        scored.append((sim + bonus, a))
    scored.sort(key=lambda x: x[0], reverse=True)

    public_assets: list[Asset] = []
    public_lines: list[str] = []
    reasoning_notes: list[str] = []

    for score, a in scored[:5]:
        if score < 0.05 and len(public_assets) >= 1:
            continue
        if a.visibility == "public_quotable":
            public_assets.append(a)
            public_lines.append(f"[{a.id}]（{a.asset_type}/可公开引用）{a.title}：{a.content[:90]}")
        elif allow_reasoning_only and a.visibility == "reasoning_only":
            reasoning_notes.append(f"[{a.id}]（仅限内部推理，禁止公开原话引用）用于校准判断边界")

    return public_assets, public_lines, reasoning_notes


def _classify_topic_kind(topic_text: str) -> str:
    lower = topic_text.lower()
    if any(k in lower for k in ("填表", "去重", "最新一次", "excel", "表格", "公式", "批量", "步骤", "教程", "报销")):
        return "practical_tutorial"
    if any(k in lower for k in ("offer", "通勤", "时薪", "月薪", "跳槽")):
        return "offer_commute"
    return "general_problem"


def _build_candidate_pool(
    db: Session,
    project_id: str,
    account: Account,
    brief: Brief | None,
    entry_mode: str,
    custom_topic: str,
    past_publish_id: str | None,
) -> list[dict[str, Any]]:
    """Construct distinct candidate directions (no synonym rewrites) from real project inputs."""
    proj = db.query(Project).filter(Project.id == project_id).first()
    is_demo_project = bool(proj and proj.is_demo)

    cluster_q = db.query(EventCluster).filter(EventCluster.project_id == project_id)
    if not is_demo_project:
        cluster_q = cluster_q.filter(EventCluster.is_example.is_(False))
    clusters = cluster_q.order_by(EventCluster.updated_at.desc()).limit(12).all()
    questions = (
        db.query(AudienceQuestion)
        .filter(AudienceQuestion.project_id == project_id)
        .order_by(AudienceQuestion.hit_count.desc(), AudienceQuestion.created_at.desc())
        .limit(12)
        .all()
    )
    audits = (
        db.query(SupplyGapAudit)
        .filter(SupplyGapAudit.project_id == project_id)
        .order_by(SupplyGapAudit.created_at.desc())
        .limit(10)
        .all()
    )
    kernels = db.query(Kernel).filter(Kernel.project_id == project_id).all()
    sig_q = db.query(RawSignalRecord).filter(RawSignalRecord.project_id == project_id)
    if not is_demo_project:
        sig_q = sig_q.filter(RawSignalRecord.is_example.is_(False))
    signals = sig_q.order_by(RawSignalRecord.observed_at.desc()).limit(30).all()

    seeds: list[dict[str, Any]] = []

    if entry_mode == "own_topic" and custom_topic.strip():
        seeds.append(
            {
                "title": custom_topic.strip(),
                "scene": brief.required_scene if (brief and brief.required_scene) else f"受众正在面对「{custom_topic.strip()[:36]}」这一具体操作或决定",
                "origin": "创作者自带主题",
                "source_ids": [],
                "cluster": None,
                "trend_status": "unknown",
                "evidence_count": 0,
                "snapshot_count": 0,
                "is_timely": False,
                "is_example": False,
            }
        )
    elif entry_mode == "from_past_work" and past_publish_id:
        pub = (
            db.query(PublishRecord)
            .filter(PublishRecord.id == past_publish_id, PublishRecord.project_id == project_id)
            .first()
        )
        if pub:
            seeds.append(
                {
                    "title": f"《{pub.actual_title}》的下一期单变量验证版",
                    "scene": f"承接上一期「{pub.actual_title}」吸引到的受众，针对评论区/复盘缺口做连续推进",
                    "origin": f"旧作品续作（{pub.id}）",
                    "source_ids": [pub.id],
                    "cluster": None,
                    "trend_status": "evergreen",
                    "evidence_count": 1,
                    "snapshot_count": 1,
                    "is_timely": False,
                    "is_example": False,
                }
            )

    # Sort clusters by relevance to the active account's positioning & brief first!
    account_focus = f"{account.target_audience} {account.value_promise} {brief.core_judgment if brief else ''}"
    clusters.sort(
        key=lambda cl: tfidf_cosine_similarity(account_focus, f"{cl.title} {cl.l2_json}"),
        reverse=True,
    )

    # From event clusters
    for cl in clusters[:4]:
        cl_sigs = [s for s in signals if s.cluster_id == cl.id]
        seeds.append(
            {
                "title": cl.title,
                "scene": json.loads(cl.l2_json or "{}").get("audience_wants") or f"正在关注「{cl.title[:32]}」的具体处境",
                "origin": f"机会雷达事件簇（{cl.id}）",
                "source_ids": [s.id for s in cl_sigs] or [cl.id],
                "cluster": cl,
                "trend_status": cl.trend_status,
                "evidence_count": cl.evidence_count,
                "snapshot_count": cl.snapshot_count,
                "is_timely": cl.lifecycle in ("new", "rising"),
                "is_example": cl.is_example,
            }
        )

    # From high-frequency audience questions if not already covered
    for aq in questions[:3]:
        if any(tfidf_cosine_similarity(aq.question_text, s["title"]) >= 0.5 for s in seeds):
            continue
        seeds.append(
            {
                "title": aq.question_text[:80],
                "scene": f"来自「{aq.source_scope}」的真实受众提问（去重命中 {aq.hit_count} 次）",
                "origin": f"观众原话（{aq.id}）",
                "source_ids": [aq.id],
                "cluster": None,
                "trend_status": "unknown",
                "evidence_count": aq.hit_count,
                "snapshot_count": 0,
                "is_timely": False,
                "is_example": False,
            }
        )

    # If still empty (brand-new offline creator with only personal assets or brief), derive from brief or assets
    if not seeds:
        if brief and (brief.core_judgment or brief.raw_input):
            t = (brief.core_judgment or brief.raw_input)[:80]
            seeds.append(
                {
                    "title": t,
                    "scene": brief.required_scene or "基于本期任务描述生成的首期验证选题",
                    "origin": f"本期任务（{brief.id}）",
                    "source_ids": [brief.id],
                    "cluster": None,
                    "trend_status": "unknown",
                    "evidence_count": 0,
                    "snapshot_count": 0,
                    "is_timely": False,
                    "is_example": False,
                }
            )
        else:
            # Derive from creator's own public assets (evergreen without hot search!)
            own_assets = (
                db.query(Asset)
                .filter(
                    Asset.project_id == project_id,
                    Asset.revoked.is_(False),
                    Asset.visibility == "public_quotable",
                )
                .order_by(Asset.created_at.desc())
                .limit(3)
                .all()
            )
            for ast in own_assets:
                seeds.append(
                    {
                        "title": ast.title,
                        "scene": f"从创作者自有证据「{ast.title}」反推对应的常青受众需求（无热搜亦可拍）",
                        "origin": f"个人素材反推（{ast.id}）",
                        "source_ids": [ast.id],
                        "cluster": None,
                        "trend_status": "evergreen",
                        "evidence_count": 1,
                        "snapshot_count": 0,
                        "is_timely": False,
                        "is_example": False,
                    }
                )

    # Attach matching audience questions, supply audits, and kernels to each seed
    for seed in seeds:
        text_s = f"{seed['title']} {seed['scene']}"
        matched_qs = [
            q for q in questions if tfidf_cosine_similarity(text_s, q.question_text) >= 0.15 or any(w in q.question_text for w in text_s.split()[:2])
        ]
        matched_audits = [a for a in audits if a.keyword.lower() in text_s.lower() or tfidf_cosine_similarity(text_s, a.keyword) >= 0.2]
        matched_kernels = [
            k for k in kernels if tfidf_cosine_similarity(text_s, f"{k.name} {k.life_insight} {k.scenarios_json}") >= 0.12
        ]
        seed["matched_questions"] = matched_qs
        seed["matched_audits"] = matched_audits
        seed["matched_kernels"] = matched_kernels[:2]

    return seeds


def generate_recommendations(
    db: Session,
    project_id: str,
    account_id: str,
    brief_id: str | None = None,
    entry_mode: str = "rising_opportunity",
    custom_topic: str = "",
    past_publish_id: str | None = None,
    override_goal: str | None = None,
    override_budget_minutes: int | None = None,
    override_deadline_minutes: int | None = None,
    override_platform: str | None = None,
    override_camera_limit: str | None = None,
    exclude_asset_ids: list[str] | None = None,
    new_contradicting_evidence: str = "",
    persist: bool = True,
) -> dict[str, Any]:
    """
    Core Explainable Decision Engine:
    1. Combine audience demand + kernel + authorized creator assets + formats
    2. Feasibility Gate FIRST (budget, deadline, scratch vs reuse prep, asset auth/revocation, camera limits, contradicting evidence)
    3. 0-2 tier scoring across 5 dimensions with unknowns separated (NEVER treat unknown as 0 or 2)
    4. Reverse check (failure mode, falsifying evidence, half-time validation)
    5. Return primary, backup, defer, experiment, plus missing_evidence_checklist when needed.
    """
    account = (
        db.query(Account)
        .filter(Account.id == account_id, Account.project_id == project_id)
        .first()
    )
    if not account:
        raise ValueError("账号不存在或不属于当前项目")

    brief: Brief | None = None
    if brief_id:
        brief = db.query(Brief).filter(Brief.id == brief_id, Brief.project_id == project_id).first()
    if brief is None:
        brief = (
            db.query(Brief)
            .filter(Brief.project_id == project_id, Brief.account_id == account_id)
            .order_by(Brief.created_at.desc())
            .first()
        )

    goal = override_goal or (brief.primary_goal if brief else account.primary_goal) or "followers"
    goal_info = GOAL_META.get(goal, GOAL_META["followers"])
    budget_minutes = override_budget_minutes or (brief.budget_minutes if brief else account.today_time_minutes) or 60
    deadline_minutes = override_deadline_minutes if override_deadline_minutes is not None else (brief.deadline_minutes if brief else None)
    platform = override_platform or (brief.platform if brief else account.platform) or "抖音"
    camera_limit = override_camera_limit or account.camera_privacy_limits or "可出镜"
    no_camera = _camera_restricted(camera_limit)
    excluded = set(exclude_asset_ids or [])

    all_assets = (
        db.query(Asset)
        .filter(Asset.project_id == project_id)
        .order_by(Asset.created_at.desc())
        .all()
    )
    active_assets = [a for a in all_assets if a.id not in excluded]
    available_artifacts = [
        a for a in active_assets if not a.revoked and a.visibility == "public_quotable" and a.asset_type == "artifact"
    ]
    prepped_assets = [
        a for a in active_assets if not a.revoked and a.visibility == "public_quotable" and (a.reusable_prep or a.asset_type == "prepped_recording")
    ]

    formats = (
        db.query(FormatTemplate)
        .filter((FormatTemplate.project_id == project_id) | (FormatTemplate.project_id.is_(None)))
        .all()
    )
    fmt_by_name = {f.name: f for f in formats}

    seeds = _build_candidate_pool(db, project_id, account, brief, entry_mode, custom_topic, past_publish_id)
    if not seeds:
        return {
            "project_id": project_id,
            "account_id": account_id,
            "goal": goal,
            "budget_minutes": budget_minutes,
            "deadline_minutes": deadline_minutes,
            "primary": None,
            "backup": None,
            "experiment": None,
            "defer": None,
            "all_candidates": [],
            "missing_evidence_checklist": [
                "当前既没有个人素材，也没有导入受众问题或雷达线索。为避免硬凑推荐，请先完成以下任一项：",
                "1. 在「资产库」添加 1 条你的亲身经历、失败记录、实测表格或可拍物件；",
                "2. 在「机会雷达」粘贴 3 条真实评论/提问，或输入今天想聊的具体主题；",
                "3. 在「人设与任务」填写「最近三次别人找你帮什么忙」，由系统反推首批选题。",
            ],
        }

    # Build format options tailored to candidate topics
    evaluated: list[dict[str, Any]] = []
    seen_pairs: set[tuple[str, str]] = set()

    for seed in seeds[:3]:
        topic_text = f"{seed['title']} {seed['scene']}"
        topic_kind = _classify_topic_kind(topic_text)
        public_assets, public_lines, reasoning_notes = _build_asset_evidence_lines(active_assets, topic_text)

        # Pick 2~3 genuinely different formats to compare (never synonym rewrites!)
        candidate_formats: list[dict[str, Any]] = []
        if goal == "tool_use" or available_artifacts:
            tool_fmt = fmt_by_name.get("互动小工具演示")
            candidate_formats.append(
                {
                    "format_obj": tool_fmt,
                    "format_name": tool_fmt.name if tool_fmt else "互动小工具演示",
                    "requires_artifact": True,
                    "requires_camera": False,
                    "scratch_minutes": 90 if not available_artifacts else 40,
                    "mode_tag": "interactive_tool",
                }
            )
        if topic_kind == "practical_tutorial":
            tut_fmt = fmt_by_name.get("实用演示教程")
            candidate_formats.append(
                {
                    "format_obj": tut_fmt,
                    "format_name": tut_fmt.name if tut_fmt else "实用演示教程",
                    "requires_artifact": False,
                    "requires_camera": False,
                    "scratch_minutes": 35,
                    "mode_tag": "tutorial_screen",
                }
            )
        # Paper-and-pen / low-cost spoken format
        paper_fmt = fmt_by_name.get("真人口播")
        candidate_formats.append(
            {
                "format_obj": paper_fmt,
                "format_name": "纸笔白板/手部演示口播" if no_camera else (paper_fmt.name if paper_fmt else "真人口播"),
                "requires_artifact": False,
                "requires_camera": not no_camera and not (budget_minutes <= 30),
                "scratch_minutes": 25 if budget_minutes <= 30 else 35,
                "mode_tag": "paper_talk",
            }
        )
        # High-cost deep verification / documentary format (shows realistic deadline/prep tradeoff)
        deep_fmt = fmt_by_name.get("《三分钟人生切片》") or fmt_by_name.get("《当代人类心理标本馆》")
        candidate_formats.append(
            {
                "format_obj": deep_fmt,
                "format_name": deep_fmt.name if deep_fmt else "深度实测/场景复盘",
                "requires_artifact": False,
                "requires_camera": not no_camera,
                "scratch_minutes": 120,
                "mode_tag": "deep_verify",
            }
        )

        for fspec in candidate_formats:
            pair_key = (seed["title"][:40], fspec["mode_tag"])
            if pair_key in seen_pairs:
                continue
            seen_pairs.add(pair_key)

            # Check reusable prepped assets for this candidate
            matched_prepped = [
                a for a in prepped_assets
                if a.reuse_minutes_saved > 0
                and (
                    tfidf_cosine_similarity(topic_text, f"{a.title} {a.content} {a.tags_json}") >= 0.08
                    or a.asset_type == "prepped_recording"
                )
            ]
            scratch_minutes = fspec["scratch_minutes"]
            reuse_used = None
            if matched_prepped and fspec["mode_tag"] in ("deep_verify", "tutorial_screen", "paper_talk"):
                best_prep = max(matched_prepped, key=lambda x: x.reuse_minutes_saved)
                effective_minutes = max(15, scratch_minutes - best_prep.reuse_minutes_saved)
                reuse_used = best_prep
            else:
                effective_minutes = scratch_minutes

            # ---- STEP 1: FEASIBILITY GATE ----
            gate_passed = True
            gate_blockers: list[str] = []
            gate_adaptations: list[str] = []
            must_correct_content = False

            if fspec["requires_artifact"] and not available_artifacts:
                if goal == "tool_use":
                    gate_passed = False
                    gate_blockers.append(
                        "主目标要求真实「工具使用」，但当前账号没有可用/已授权的成品互动工具；系统无权将评论数换算为工具使用数，必须暂缓或切换为纸笔/表格小验证目标。"
                    )
                    gate_adaptations.append("建议：先将主目标改为「收藏/有效讨论」，用 20 分钟纸笔或现有表格做小验证；待成品上线后再测工具使用。")
                else:
                    gate_passed = False
                    gate_blockers.append("当前无可用网页/计算器成品且预算不支持临时开发网页，不应推荐搭建互动工具。")
                    gate_adaptations.append("改法：改用纸笔可视化或表格演示口播，零开发成本即可交付。")

            if effective_minutes > budget_minutes:
                gate_passed = False
                gate_blockers.append(
                    f"预计耗时 {effective_minutes} 分钟超出本期工时预算 {budget_minutes} 分钟"
                    + (f"（从头制作需 {scratch_minutes} 分钟）" if reuse_used else "")
                )
                gate_adaptations.append(f"最小调整：压缩为 20~30 分钟的纸笔单点验证版，或将预算提高至 {effective_minutes} 分钟。")

            if deadline_minutes is not None and effective_minutes > deadline_minutes:
                gate_passed = False
                gate_blockers.append(
                    f"距本期截止仅剩 {deadline_minutes} 分钟，当前方案需 {effective_minutes} 分钟（从头制作 {scratch_minutes} 分钟），赶不上发布窗口。"
                )
                gate_adaptations.append("最小调整：若无已授权的可复用实测素材，请暂缓或去掉时效承诺改拍常青需求。")

            if no_camera and fspec["requires_camera"]:
                gate_passed = False
                gate_blockers.append(f"触发出镜/隐私限制（{camera_limit}），不能直接采用露脸口播形式。")
                gate_adaptations.append("改法：切换为手部纸笔特写、录屏演示或图文页序。")

            # Check forbidden_zones in Brief
            if brief and brief.forbidden_zones:
                for fw in [w.strip() for w in brief.forbidden_zones.replace("，", ",").split(",") if w.strip()]:
                    if fw in topic_text:
                        gate_passed = False
                        gate_blockers.append(f"候选主题触碰本期任务禁区「{fw}」。")
                        gate_adaptations.append("改法：避开禁区词或更换其他未触发禁区的选题方向。")

            # Hard goal guard: tool_use without live artifact cannot silently pass non-tool formats as primary
            if goal == "tool_use" and not available_artifacts and not fspec["requires_artifact"]:
                gate_passed = False
                gate_blockers.append(
                    "主目标仍锁定为真实「工具使用」，但当前无可用成品工具；纸笔/口播不能替代真实工具完成数（系统无权把评论数换算为工具使用数）。"
                )
                gate_adaptations.append("建议：若改做 20 分钟纸笔/表格小验证，请先将主目标切换为「收藏」或「有效讨论」。")

            if new_contradicting_evidence.strip():
                must_correct_content = True
                gate_adaptations.append(
                    f"【强制内容更正】新证据「{new_contradicting_evidence.strip()[:80]}」与原判断冲突：即使时间来得及，也必须先更正原结论与数据口径，不得照旧发布。"
                )

            # ---- STEP 2: EXPLAINABLE 0-2 TIER SCORING (unknowns NEVER 0 or 2) ----
            matched_qs: list[AudienceQuestion] = seed["matched_questions"]
            matched_audits: list[SupplyGapAudit] = seed["matched_audits"]
            matched_kernels: list[Kernel] = seed["matched_kernels"]

            # 1. problem_specificity
            if topic_kind in ("offer_commute", "practical_tutorial") or matched_qs:
                s_problem: int | None = 2
                b_problem = "受众处于明确可执行的具体处境/操作卡点，而非宽泛情绪词"
            elif len(seed["title"]) >= 12:
                s_problem = 1
                b_problem = "有具体事件载体，但受众行动场景尚需进一步收窄"
            else:
                s_problem = None
                b_problem = "未知：缺少受众具体处境描述"

            # 2. goal_alignment
            if fspec["mode_tag"] == "interactive_tool":
                if goal == "tool_use" and available_artifacts:
                    s_goal: int | None = 2
                    b_goal = "有可用互动工具成品，直接对应「工具使用」主目标与完成率口径"
                elif goal == "tool_use":
                    s_goal = 0
                    b_goal = "缺少可用工具成品，无法兑现「工具使用」目标"
                else:
                    s_goal = 1
                    b_goal = f"互动演示可辅助，但并非「{goal_info['label']}」的最短路径"
            elif fspec["mode_tag"] == "tutorial_screen":
                if goal == "saves":
                    s_goal = 2
                    b_goal = "三行样例+检查步骤直接驱动「收藏」主指标"
                elif goal in ("followers", "discussion"):
                    s_goal = 1
                    b_goal = "实用教程可带来一定关注/提问，但核心动作偏向收藏"
                else:
                    s_goal = 1
                    b_goal = "具备实用交付，但需观察目标转化效率"
            elif fspec["mode_tag"] == "paper_talk":
                if goal in ("followers", "reach", "discussion"):
                    s_goal = 2
                    b_goal = f"低成本强节奏纸笔/口播形式直接服务「{goal_info['label']}」主目标"
                elif goal == "tool_use":
                    s_goal = 0 if not available_artifacts else 1
                    b_goal = "纸笔口播无法替代真实工具完成数，仅适合作为前置需求验证"
                else:
                    s_goal = 1
                    b_goal = "可完成单点验证，但交付密度略低于录屏/工具"
            else:
                s_goal = 2 if goal in ("followers", "conversion", "saves") else 1
                b_goal = "深度实测/切片有助于建立信任与连续关注，但制作成本较高"

            # 3. creator_evidence
            if public_assets:
                s_evidence: int | None = 2
                b_evidence = f"已引用 {len(public_assets)} 条已授权可公开个人素材（{[a.id for a in public_assets]}）"
            elif reasoning_notes or account.available_resources:
                s_evidence = 1
                b_evidence = "具备创作者背景或内部推理素材，但尚缺直接可拍的公开实证，需补充镜头取证"
            else:
                s_evidence = None
                b_evidence = "未知：尚未录入该创作者的可公开实证素材（禁止编造亲历，需先进验证或补证）"

            # 4. format_payoff
            if gate_passed and (
                (fspec["mode_tag"] == "interactive_tool" and available_artifacts)
                or (fspec["mode_tag"] == "tutorial_screen" and topic_kind == "practical_tutorial")
                or (fspec["mode_tag"] == "paper_talk")
                or (fspec["mode_tag"] == "deep_verify" and reuse_used is not None)
            ):
                s_format: int | None = 2
                b_format = "形式可在当前预算内明确兑现首帧承诺"
            elif gate_passed:
                s_format = 1
                b_format = "形式可行但兑现链路较长，建议控制信息密度"
            else:
                s_format = 0
                b_format = "受限于当前硬约束，该形式暂无法直接兑现"

            # 5. series_potential
            if matched_kernels or topic_kind in ("offer_commute", "practical_tutorial"):
                s_series: int | None = 2
                b_series = "具备可复用的母题结构，下一期只需改一个变量即可连续产出"
            else:
                s_series = None
                b_series = "未知：尚未验证是否具备稳定连载母题"

            dims = {
                "problem_specificity": {"score": s_problem, "basis": b_problem},
                "goal_alignment": {"score": s_goal, "basis": b_goal},
                "creator_evidence": {"score": s_evidence, "basis": b_evidence},
                "format_payoff": {"score": s_format, "basis": b_format},
                "series_potential": {"score": s_series, "basis": b_series},
            }
            known_vals = [d["score"] for d in dims.values() if d["score"] is not None]
            unknown_keys = [k for k, d in dims.items() if d["score"] is None]
            known_score = sum(known_vals)
            coverage_count = len(known_vals)
            core_unknown = dims["goal_alignment"]["score"] is None or dims["creator_evidence"]["score"] is None

            # External demand evidence strength (strictly separate from fit score!)
            trend_status = seed["trend_status"]
            if seed["snapshot_count"] <= 1 and trend_status in ("accelerating", "rising"):
                trend_status = "unknown"  # Hard invariant: 1 snapshot can NEVER claim accelerating/rising!

            if matched_qs and any(a.competition_level == "low_verifiable" for a in matched_audits):
                ext_strength = "中强（有重复受众提问 + 样本内供给缺口，但榜单趋势仍按实测标注）"
            elif matched_qs or seed["evidence_count"] >= 2:
                ext_strength = "中等（存在已记录线索/提问，尚需更多供给对照）"
            elif seed["evidence_count"] == 1:
                ext_strength = "弱/单点（仅有单份证据，趋势未知）"
            else:
                ext_strength = "未知（尚无外部实测样本，建议先作小成本验证）"

            # ---- STEP 3: BUILD FIVE-PART DECISION CARD ----
            card = _compose_five_part_card(
                seed=seed,
                topic_kind=topic_kind,
                fspec=fspec,
                account=account,
                goal=goal,
                goal_info=goal_info,
                platform=platform,
                effective_minutes=effective_minutes,
                scratch_minutes=scratch_minutes,
                reuse_used=reuse_used,
                public_assets=public_assets,
                public_lines=public_lines,
                reasoning_notes=reasoning_notes,
                trend_status=trend_status,
                matched_qs=matched_qs,
                matched_audits=matched_audits,
                new_contradicting_evidence=new_contradicting_evidence,
                must_correct_content=must_correct_content,
            )

            reverse_check = {
                "most_likely_failure": (
                    "开头停留在泛泛概念，前 3 秒没给出具体数字、错误样本或画面动作导致划走"
                    if topic_kind != "offer_commute"
                    else "把教学算例讲成说教大道理，或漏掉口径前提（如未说明不含加班与成长溢价）引发评论区质疑"
                ),
                "falsifying_evidence": (
                    "若同类作品中已有大量高赞视频给出了完全相同的可验证步骤/计算器且评论区不再追问，则应推翻首选。"
                ),
                "half_time_validation": (
                    f"花约 {max(10, effective_minutes // 2)} 分钟先用手机拍一段 20 秒粗剪或发一条图文算例卡片测试收藏/追问，再决定是否扩拍。"
                ),
                "must_correct_content": must_correct_content,
            }

            evaluated.append(
                {
                    "seed": seed,
                    "topic_kind": topic_kind,
                    "fspec": fspec,
                    "gate_passed": gate_passed,
                    "gate_blockers": gate_blockers,
                    "gate_adaptations": gate_adaptations,
                    "must_correct_content": must_correct_content,
                    "effective_minutes": effective_minutes,
                    "scratch_minutes": scratch_minutes,
                    "reuse_asset_id": reuse_used.id if reuse_used else None,
                    "dims": dims,
                    "known_score": known_score,
                    "coverage_count": coverage_count,
                    "unknown_keys": unknown_keys,
                    "core_unknown": core_unknown,
                    "core_pair_score": (dims["goal_alignment"]["score"] or 0) + (dims["creator_evidence"]["score"] or 0),
                    "external_demand_strength": ext_strength,
                    "trend_status": trend_status,
                    "public_asset_ids": [a.id for a in public_assets],
                    "kernel_ids": [k.id for k in matched_kernels],
                    "source_ids": list(dict.fromkeys(seed["source_ids"] + [q.id for q in matched_qs[:3]])),
                    "card": card,
                    "reverse_check": reverse_check,
                }
            )

    # ---- STEP 4: RANKING (Feasible first; explicit goal conflict != primary; core_unknown -> experiment; fair avg when coverage differs) ----
    feasible = [
        c
        for c in evaluated
        if c["gate_passed"] and not c["core_unknown"] and c["dims"]["goal_alignment"]["score"] != 0
    ]
    experiments = [
        c
        for c in evaluated
        if c["gate_passed"] and c["core_unknown"] and c["dims"]["goal_alignment"]["score"] != 0
    ]
    deferred = [
        c
        for c in evaluated
        if (not c["gate_passed"]) or c["dims"]["goal_alignment"]["score"] == 0
    ]

    feasible.sort(
        key=lambda c: (
            c["core_pair_score"],
            round(c["known_score"] / max(c["coverage_count"], 1), 4),
            c["coverage_count"],
            -c["effective_minutes"],
        ),
        reverse=True,
    )
    experiments.sort(
        key=lambda c: (round(c["known_score"] / max(c["coverage_count"], 1), 4), -c["effective_minutes"]),
        reverse=True,
    )
    deferred.sort(
        key=lambda c: (round(c["known_score"] / max(c["coverage_count"], 1), 4), -c["effective_minutes"]),
        reverse=True,
    )

    primary_c = feasible[0] if feasible else None
    backup_c = None
    experiment_c = None
    if primary_c is not None:
        if len(feasible) >= 2:
            # Pick a lower-cost or different-direction feasible option as backup
            others = feasible[1:]
            others.sort(key=lambda c: (c["effective_minutes"], -c["known_score"]))
            backup_c = others[0]
        if experiments:
            experiment_c = experiments[0]
    else:
        # When no primary exists (e.g., core_unknown), surface experiments[0] as 'experiment' (今日小实验)
        if experiments:
            experiment_c = experiments[0]
            if len(experiments) >= 2:
                backup_c = experiments[1]

    defer_c = deferred[0] if deferred else None

    # Assign final decisions
    assignments: list[tuple[str, dict[str, Any]]] = []
    if primary_c:
        assignments.append(("primary", primary_c))
    if backup_c and backup_c is not primary_c:
        assignments.append(("backup", backup_c))
    if experiment_c and experiment_c not in (primary_c, backup_c):
        assignments.append(("experiment", experiment_c))
    if defer_c:
        assignments.append(("defer", defer_c))

    brief_ver = brief.version if brief else 1
    serialized: dict[str, Any] = {
        "primary": None,
        "backup": None,
        "experiment": None,
        "defer": None,
    }
    all_saved: list[dict[str, Any]] = []

    for decision_label, cand in assignments:
        expires_at = (
            utcnow() + timedelta(minutes=deadline_minutes)
            if deadline_minutes is not None
            else (utcnow() + timedelta(hours=48) if cand["seed"]["is_timely"] else None)
        )
        reasons = [
            f"目标匹配（{cand['dims']['goal_alignment']['score'] if cand['dims']['goal_alignment']['score'] is not None else '未知'}/2）：{cand['dims']['goal_alignment']['basis']}",
            f"个人证据（{cand['dims']['creator_evidence']['score'] if cand['dims']['creator_evidence']['score'] is not None else '未知'}/2）：{cand['dims']['creator_evidence']['basis']}",
            f"形式与耗时：{cand['fspec']['format_name']}，预计 {cand['effective_minutes']} 分钟（预算 {budget_minutes} 分钟）",
        ]
        if cand["reuse_asset_id"]:
            reasons.append(f"复用提前准备素材 [{cand['reuse_asset_id']}]，耗时从 {cand['scratch_minutes']} 分钟降至 {cand['effective_minutes']} 分钟")
        if cand["gate_blockers"]:
            reasons = cand["gate_blockers"] + cand["gate_adaptations"]

        counterevidence = [cand["reverse_check"]["most_likely_failure"], cand["reverse_check"]["falsifying_evidence"]]
        if cand["must_correct_content"]:
            counterevidence.insert(0, f"新证据冲突：{new_contradicting_evidence.strip()}")

        rec_dict = {
            "id": f"rec_preview_{decision_label}",
            "project_id": project_id,
            "account_id": account_id,
            "brief_id": brief.id if brief else None,
            "brief_version": brief_ver,
            "audience_job": cand["card"]["what_to_shoot"]["concrete_scene"],
            "kernel_ids": cand["kernel_ids"],
            "source_ids": cand["source_ids"],
            "asset_ids": cand["public_asset_ids"],
            "format_id": cand["fspec"]["format_obj"].id if cand["fspec"]["format_obj"] else None,
            "format_name": cand["fspec"]["format_name"],
            "first_frame": cand["card"]["how_to_shoot"]["first_frame"],
            "payoff": cand["card"]["how_to_shoot"]["end_payoff"],
            "cost_minutes": cand["effective_minutes"],
            "scratch_minutes": cand["scratch_minutes"],
            "expires_at": expires_at.isoformat() if expires_at else None,
            "decision": decision_label,
            "reasons": reasons,
            "counterevidence": counterevidence,
            "primary_metric": goal_info["primary_metric"],
            "guardrail": goal_info["guardrail"],
            "window": goal_info["window"],
            "next_test": cand["card"]["what_to_learn"]["next_single_variable"],
            "card_payload": cand["card"],
            "score_breakdown": {
                "dimensions": cand["dims"],
                "known_score": cand["known_score"],
                "max_known_score": cand["coverage_count"] * 2,
                "coverage_count": cand["coverage_count"],
                "unknown_fields": cand["unknown_keys"],
                "external_demand_strength": cand["external_demand_strength"],
                "trend_status": cand["trend_status"],
                "cost_minutes": cand["effective_minutes"],
                "note": "分项得分仅反映约束与证据适配度，不代表爆火概率；未知项单独列示，不按 0 分或满分计算。",
            },
            "feasibility": {
                "passed": cand["gate_passed"],
                "blockers": cand["gate_blockers"],
                "adaptations": cand["gate_adaptations"],
                "must_correct_content": cand["must_correct_content"],
            },
            "reverse_check": cand["reverse_check"],
            "status": "active",
        }

        if persist:
            rec_row = Recommendation(
                project_id=project_id,
                account_id=account_id,
                brief_id=brief.id if brief else None,
                brief_version=brief_ver,
                audience_job=rec_dict["audience_job"],
                kernel_ids_json=json.dumps(rec_dict["kernel_ids"], ensure_ascii=False),
                source_ids_json=json.dumps(rec_dict["source_ids"], ensure_ascii=False),
                asset_ids_json=json.dumps(rec_dict["asset_ids"], ensure_ascii=False),
                format_id=rec_dict["format_id"],
                first_frame=rec_dict["first_frame"],
                payoff=rec_dict["payoff"],
                cost_minutes=rec_dict["cost_minutes"],
                expires_at=expires_at,
                decision=decision_label,
                reasons_json=json.dumps(rec_dict["reasons"], ensure_ascii=False),
                counterevidence_json=json.dumps(rec_dict["counterevidence"], ensure_ascii=False),
                primary_metric=rec_dict["primary_metric"],
                guardrail=rec_dict["guardrail"],
                window=rec_dict["window"],
                next_test=rec_dict["next_test"],
                card_payload_json=json.dumps(rec_dict["card_payload"], ensure_ascii=False),
                score_breakdown_json=json.dumps(rec_dict["score_breakdown"], ensure_ascii=False),
                feasibility_json=json.dumps(rec_dict["feasibility"], ensure_ascii=False),
                reverse_check_json=json.dumps(rec_dict["reverse_check"], ensure_ascii=False),
                evidence_snapshot_json=json.dumps(
                    {
                        "captured_at": utcnow().isoformat(),
                        "goal": goal,
                        "budget_minutes": budget_minutes,
                        "deadline_minutes": deadline_minutes,
                        "platform": platform,
                        "camera_limit": camera_limit,
                        "source_ids": rec_dict["source_ids"],
                        "asset_ids": rec_dict["asset_ids"],
                    },
                    ensure_ascii=False,
                ),
                is_example=cand["seed"]["is_example"],
            )
            db.add(rec_row)
            db.flush()
            rec_dict["id"] = rec_row.id

        serialized[decision_label] = rec_dict
        all_saved.append(rec_dict)

    if persist:
        db.commit()

    missing_checklist: list[str] = []
    if serialized["primary"] is None:
        missing_checklist.append("当前约束下没有可直接作为「首选」的方案（不强行凑数）。")
        if deferred:
            missing_checklist.extend(deferred[0]["gate_blockers"])
            missing_checklist.extend(deferred[0]["gate_adaptations"])
        if experiments:
            missing_checklist.append("已为你准备了一条可在今天完成的低成本验证小实验（见「今日小实验」），同时建议补充 1 条可公开个人实证素材。")

    return {
        "project_id": project_id,
        "account_id": account_id,
        "goal": goal,
        "goal_label": goal_info["label"],
        "budget_minutes": budget_minutes,
        "deadline_minutes": deadline_minutes,
        "platform": platform,
        "primary": serialized["primary"],
        "backup": serialized["backup"],
        "experiment": serialized["experiment"],
        "defer": serialized["defer"],
        "all_candidates": all_saved,
        "missing_evidence_checklist": missing_checklist,
    }


def _compose_five_part_card(
    seed: dict[str, Any],
    topic_kind: str,
    fspec: dict[str, Any],
    account: Account,
    goal: str,
    goal_info: dict[str, str],
    platform: str,
    effective_minutes: int,
    scratch_minutes: int,
    reuse_used: Asset | None,
    public_assets: list[Asset],
    public_lines: list[str],
    reasoning_notes: list[str],
    trend_status: str,
    matched_qs: list[AudienceQuestion],
    matched_audits: list[SupplyGapAudit],
    new_contradicting_evidence: str,
    must_correct_content: bool,
) -> dict[str, Any]:
    title_base = seed["title"]
    mode = fspec["mode_tag"]

    if topic_kind == "offer_commute":
        calc = compute_offer_commute_example()
        if mode == "interactive_tool":
            title = "两千块买你 55 小时卖吗？两个 offer 真实时薪算给你看【教学算例】"
            first_frame = "屏幕左右两条对比时间条：左条 242h/月（时薪 49.59 元），右条 187h/月（时薪 53.48 元）"
            hook_3s = "两千块，买你 55 小时，卖吗？先别看月薪，看这两条时间条。"
            mid_evidence = (
                f"{calc['assumptions']}。A 每月多拿 {calc['extra_salary']:g} 元但多占 {calc['extra_hours']:g} 小时，"
                f"多占每小时仅换 {calc['incremental_hourly']} 元。镜头直接演示输入观众自己的通勤分钟数实时跳出差额。"
            )
            end_payoff = "演示完整计算结果后，引导观众代入自己的月薪和通勤时间测一测；明确说明此为教学算例口径，不含加班与平台背书。"
            next_var = "下一期只新增一个变量：加班频率（例如每周多加 6 小时后的真实时薪反转）"
            first_step = "打开已测试好的计算器，录一段 15 秒滑块拖动演示画面"
            min_materials = "可用计算器页面 + 录屏工具 + 教学算例核对表"
        else:
            title = "两千块换 55 小时值吗？一张纸圈完两个 offer 的真实差价【教学算例】"
            first_frame = "桌面俯拍：一张白纸画满 55 个小方格，红笔直接圈掉整块通勤消耗区"
            hook_3s = "手上有两个 offer，明天中午要回复：A 多两千块但每天多通勤两小时半，拿张纸 30 秒算清。"
            mid_evidence = (
                f"{calc['assumptions']}。A 时薪 {calc['hourly_a']} 元、B 时薪 {calc['hourly_b']} 元，"
                f"多出来的 55 小时每小时折合 {calc['incremental_hourly']} 元；红笔逐行写出对比，绝不冒充本人亲历。"
            )
            end_payoff = "最后交代下一期继续教「怎样在终面不招烦地问清团队真实下班时间」，直接给出关注理由。"
            next_var = "下一期只改一个变量：保持纸笔形式不变，测「问清下班时间的 3 句面试原话」对每千播涨粉的拉动"
            first_step = "拿一张 A4 白纸和粗黑/红笔，先画出 55 个格子和三行算式"
            min_materials = "A4 白纸 1 张 + 粗笔 2 支 + 手机支架（无需开发网页）"
        concrete_scene = "手里有两个 offer（例如月薪 12000 往返 3h vs 月薪 10000 往返 0.5h），明天中午前要给 HR 回复"
        takeaway = "一套 30 秒可复算的真实时薪与增量时薪口径（明确标为教学算例，不含隐性加班）"
        audience = account.target_audience or "正在对比多个工作机会、在薪资与通勤间纠结的职场人"
    elif topic_kind == "practical_tutorial":
        title = "同一客户多次填表只留最新一次：3 行样例 40 秒讲透（含同时间处理）"
        concrete_scene = "运营/业务同事拿到导出的多批次客户填表记录，需要去重只留最新一条，又怕误删或覆盖原表"
        takeaway = "脱敏 3 行样例对照 + 错/对结果 + 时间戳相同时的兜底规则 + 一步检查清单（可直接收藏照做）"
        audience = account.target_audience or "每天处理导出表格的运营、客服与业务执行同事"
        first_frame = "录屏放大 3 行脱敏客户表：同一客户出现 3 条时间记录，标红「直接点删除重复项会留错最早那条」"
        hook_3s = "客户多次填表只想留最新一条？直接点表格去重会留成最早那条，用这 3 行样例 40 秒防踩坑。"
        mid_evidence = (
            "1）先复制原表备份；2）按「提交时间」降序排序（若时间完全相同，增加「行号/表单序号」作为第二降序键）；"
            "3）再按「客户ID」去重；4）用这 3 行脱敏样例核对错误结果 vs 正确结果。"
        )
        end_payoff = "屏幕停在 3 步检查清单供截图收藏，不强行升华职场大道理，也不虚构评论区案例。"
        next_var = "下一期只改一个任务：同套三行对照结构，演示「两张表按手机号匹配最新跟进人」"
        first_step = "先准备 3 行脱敏样例表（含两条相同客户、两条完全相同时间戳），确认错误与正确结果"
        min_materials = "脱敏 3 行样例表 + 屏幕录制软件（无需出镜）"
    else:
        short_title = title_base if len(title_base) <= 36 else f"{title_base[:36]}…"
        title = f"{short_title}｜可验证实操方案"
        concrete_scene = seed["scene"]
        takeaway = "一个具体可执行的判断步骤与立刻能检查的对照样例"
        audience = account.target_audience or "遇到同类具体困扰的普通观众"
        first_frame = f"镜头直给核心物件或关键数字卡片，屏幕大字点出「{title_base[:18]}」的直接代价"
        hook_3s = f"别再只看泛泛建议了，碰到「{title_base[:20]}」，先拿这一个数字/动作测 30 秒。"
        mid_evidence = (
            "用已授权证据或现场小实验拆开核心卡点；"
            + (f"重点注意：必须先更正与新证据「{new_contradicting_evidence[:50]}」冲突的原判断。" if must_correct_content else "每段只加一个具体动作或可验证细节。")
        )
        end_payoff = "给出今晚 5 分钟就能照做完的第一步，并兑现开头承诺的结果检查方式。"
        next_var = "下一期保持同一受众与形式，只调整开头 3 秒的切入角度做 A/B 对照"
        first_step = "先把最能证明观点的 1 张截图、实物或 3 行数字摆到镜头前"
        min_materials = "手机 + 1 件可拍实证/纸笔 + 提纲便签"

    if must_correct_content:
        title = f"【按新证据更正】{title}"

    # 为什么是现在
    trend_label_map = {
        "unknown": "趋势未知（缺少 >=2 次同源独立快照，严禁宣称正在加速）",
        "steady": "榜内持平（仅反映同榜位置变化）",
        "rising": "同榜排名上升（基于 >=2 次独立快照）",
        "accelerating": "同榜排名加速上升（基于 >=3 次独立快照）",
        "cooling": "同榜排名回落",
        "evergreen": "常青需求（不依赖热搜时效窗口）",
        "fetch_failed": "采集失败（不代表热度下降）",
    }
    demand_summary = (
        f"匹配到 {len(matched_qs)} 组受众真实提问（累计去重命中 {sum(q.hit_count for q in matched_qs)} 次）"
        if matched_qs
        else "暂无受众提问样本（需求强度需小实验补证）"
    )
    supply_summary = (
        matched_audits[0].summary
        if matched_audits
        else "尚未完成同类作品供给抽样，竞争程度记为未知"
    )

    why_now = {
        "source_refs": seed["source_ids"] or [seed["origin"]],
        "observed_at": utcnow().isoformat(),
        "trend_statement": trend_label_map.get(trend_status, "趋势未知"),
        "heat_vs_demand_vs_inference": {
            "heat": f"榜单状态：{trend_label_map.get(trend_status, '未知')}（样本数={seed['evidence_count']}，快照数={seed['snapshot_count']}）",
            "demand": demand_summary,
            "supply_gap": supply_summary,
            "author_inference": "结合创作者当前目标与工时预算判断，适合作为本轮可验证决策（推断项，非既定事实）",
        },
        "sample_boundary": "仅基于当前项目已入库信号与抽样样本，不外推全网大盘",
        "counterexample": "若实测发现受众更关心其他衍生变量，或该问题在目标平台已有高覆盖清晰教程，则需调整角度",
        "abandon_timeliness_rule": (
            "若距截止不足所需制作工时且无已备可复用素材，立即放弃追时效承诺，改为无时效常青演示。"
        ),
    }

    # 为什么是你
    if public_lines:
        why_you = {
            "confirmed_assets": public_lines,
            "reasoning_only_notes": reasoning_notes,
            "what_others_miss": f"换一个没有这些已确认实证/工具（{len(public_lines)} 项）的博主拍，只能讲泛泛道理，无法在镜头里直接交付可核验画面。",
            "evidence_gathering_method": "无需编造；拍摄时直接展示上述已授权素材编号对应实物/录屏。",
        }
    else:
        why_you = {
            "confirmed_assets": [],
            "reasoning_only_notes": reasoning_notes,
            "what_others_miss": f"目前尚未绑定可公开实证素材；你的切入优势暂依赖「{account.value_promise or account.background or '当前设定定位'}」。",
            "evidence_gathering_method": "【禁止编造亲历】拍前先做 10 分钟取证：用公开教学算例/脱敏 3 行样本/现场小测试拿到真实画面，再明确口播说明口径。",
        }

    # 怎么拍
    alt_tradeoff = (
        f"备选形式对比：若改为深度实测需约 {max(scratch_minutes, 90)} 分钟（证据更厚但可能超预算）；"
        f"若改为纯图文/纸笔仅需约 25 分钟（上手快但信息展示维度较窄）。"
    )
    if reuse_used:
        alt_tradeoff = (
            f"已命中可复用提前准备素材「{reuse_used.title}」，耗时从头制作 {scratch_minutes} 分钟降至 {effective_minutes} 分钟。"
        )

    how_to_shoot = {
        "first_frame": first_frame,
        "hook_3s": hook_3s,
        "mid_evidence": mid_evidence,
        "end_payoff": end_payoff,
        "format_name": fspec["format_name"],
        "platform": platform,
        "estimated_duration_sec": 45 if effective_minutes <= 35 else 65,
        "prep_and_shoot_minutes": effective_minutes,
        "scratch_minutes": scratch_minutes,
        "min_materials": min_materials,
        "first_step": first_step,
        "alt_format_tradeoff": alt_tradeoff,
    }

    # 发完学什么
    what_to_learn = {
        "primary_metric": goal_info["primary_metric"],
        "guardrail_metric": goal_info["guardrail"],
        "window": goal_info["window"],
        "baseline_comparison": "优先对比同账号、同平台、同形式、同观察窗最近 10 条自然发布中位数；不足 5 条时仅记录个案并安排下一次复验。",
        "failure_signal": f"观察窗满后「{goal_info['primary_metric']}」低于基线中位数 30% 以上，或护栏指标出现异常恶化。",
        "next_single_variable": next_var,
        "why_watch_next": goal_info["next_watch_reason"],
    }

    return {
        "what_to_shoot": {
            "title": title,
            "target_audience": audience,
            "concrete_scene": concrete_scene,
            "takeaway": takeaway,
        },
        "why_now": why_now,
        "why_you": why_you,
        "how_to_shoot": how_to_shoot,
        "what_to_learn": what_to_learn,
    }


def compare_recommendation_runs(before: dict[str, Any], after: dict[str, Any], changed_condition: str) -> dict[str, Any]:
    """Compute human-readable diff between two decision runs and state which condition caused the shift."""
    p1 = before.get("primary") or before.get("experiment") or before.get("defer")
    p2 = after.get("primary") or after.get("experiment") or after.get("defer")

    diffs: list[dict[str, str]] = []
    if (p1 or {}).get("decision") != (p2 or {}).get("decision"):
        diffs.append(
            {
                "field": "主决策状态",
                "before": (p1 or {}).get("decision", "无"),
                "after": (p2 or {}).get("decision", "无"),
            }
        )
    if (p1 or {}).get("format_name") != (p2 or {}).get("format_name"):
        diffs.append(
            {
                "field": "推荐形式",
                "before": (p1 or {}).get("format_name", "无"),
                "after": (p2 or {}).get("format_name", "无"),
            }
        )
    if (p1 or {}).get("primary_metric") != (p2 or {}).get("primary_metric"):
        diffs.append(
            {
                "field": "主指标口径",
                "before": (p1 or {}).get("primary_metric", "无"),
                "after": (p2 or {}).get("primary_metric", "无"),
            }
        )
    if (p1 or {}).get("cost_minutes") != (p2 or {}).get("cost_minutes"):
        diffs.append(
            {
                "field": "预计制作耗时",
                "before": f"{(p1 or {}).get('cost_minutes', '-')} 分钟",
                "after": f"{(p2 or {}).get('cost_minutes', '-')} 分钟",
            }
        )
    t1 = ((p1 or {}).get("card_payload") or {}).get("what_to_shoot", {}).get("title", "")
    t2 = ((p2 or {}).get("card_payload") or {}).get("what_to_shoot", {}).get("title", "")
    if t1 != t2:
        diffs.append({"field": "推荐标题/切入", "before": t1, "after": t2})

    return {
        "changed_condition": changed_condition,
        "has_substantive_change": len(diffs) > 0,
        "diffs": diffs,
        "before_summary": {
            "primary_decision": (p1 or {}).get("decision"),
            "format": (p1 or {}).get("format_name"),
            "metric": (p1 or {}).get("primary_metric"),
            "cost_minutes": (p1 or {}).get("cost_minutes"),
        },
        "after_summary": {
            "primary_decision": (p2 or {}).get("decision"),
            "format": (p2 or {}).get("format_name"),
            "metric": (p2 or {}).get("primary_metric"),
            "cost_minutes": (p2 or {}).get("cost_minutes"),
        },
    }
