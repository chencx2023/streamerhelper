from __future__ import annotations

import json
from statistics import median
from typing import Any

from sqlalchemy.orm import Session

from app.models import (
    Account,
    CanvasGraph,
    KanbanItem,
    MetricSnapshot,
    PublishRecord,
    Recommendation,
    ReviewNote,
    utcnow,
)
from app.services.canvas import archive_source_nodes_to_assets, normalize_node, serialize_canvas_graph
from app.services.compliance import normalize_platform


def freeze_persona_snapshot(account: Account) -> dict[str, Any]:
    """Capture immutable snapshot of account persona at publish time."""
    return {
        "snapshot_at": utcnow().isoformat(),
        "account_id": account.id,
        "name": account.name,
        "platform": account.platform,
        "handle": account.handle,
        "followers_count": account.followers_count,
        "target_audience": account.target_audience,
        "value_promise": account.value_promise,
        "primary_goal": account.primary_goal,
        "camera_privacy_limits": account.camera_privacy_limits,
        "style_sliders": {
            "empathy": account.style_empathy,
            "sharpness": account.style_sharpness,
            "absurdity": account.style_absurdity,
            "reflection": account.style_reflection,
            "practicality": account.style_practicality,
        },
    }


def compute_snapshot_metrics(
    pub: PublishRecord,
    snap: MetricSnapshot,
    attribution_scope_override: str | None = None,
) -> dict[str, Any]:
    """
    Calculate derived metrics rigorously:
    - Distinguishes None (未知/未填) from 0 (真实为零)
    - Handles zero denominator safely (returns None + explicit flag)
    - Incomplete window -> status '观察中', never backfills today into yesterday
    - When attribution_scope == 'account_level', cancels per-video follower attribution!
    """
    effective_scope = attribution_scope_override or pub.attribution_scope
    if not snap.is_window_complete:
        return {
            "window_label": snap.window_label,
            "status": "观察中",
            "impressions": snap.impressions,
            "views": snap.views,
            "likes": snap.likes,
            "comments": snap.comments,
            "completion_rate": snap.completion_rate,
            "retention_3s_rate": snap.retention_3s_rate,
            "new_followers": snap.new_followers,
            "saves": snap.saves,
            "followers_per_1k_views": None,
            "saves_per_1k_views": None,
            "valid_discussion_rate": None,
            "tool_completion_rate": None,
            "attribution_note": "观察窗口未满，仅记录当前观测中状态，不将今日累计值倒填为前一日数据",
        }

    views = snap.views
    flags: list[str] = []

    # Followers per 1k views (ONLY if attribution_scope == 'per_video')
    f_per_1k: float | None = None
    if effective_scope == "account_level":
        flags.append("当前口径为账号日总增粉，已取消单条视频涨粉归因，单列为账号级数据")
    elif effective_scope == "unknown":
        flags.append("无单条涨粉追踪链路，记为未知")
    elif snap.new_followers is not None and views is not None:
        if views == 0:
            flags.append("播放量分母为零，无法计算每千播放新增关注")
        else:
            f_per_1k = round((snap.new_followers / views) * 1000.0, 3)

    # Saves per 1k views
    s_per_1k: float | None = None
    if snap.saves is not None and views is not None:
        if views == 0:
            flags.append("播放量分母为零，无法计算每千播放收藏数")
        else:
            s_per_1k = round((snap.saves / views) * 1000.0, 3)

    # Discussion rate
    disc_rate: float | None = None
    if snap.valid_discussions is not None and snap.discussion_sample_denominator is not None:
        if snap.discussion_sample_denominator == 0:
            flags.append("评论抽样分母为零")
        else:
            disc_rate = round(snap.valid_discussions / snap.discussion_sample_denominator, 4)

    # Tool completion rate
    tool_rate: float | None = None
    if snap.tool_first_completions is not None and snap.tool_unique_opens is not None:
        if snap.tool_unique_opens == 0:
            flags.append("工具独立打开人数为零")
        else:
            tool_rate = round(snap.tool_first_completions / snap.tool_unique_opens, 4)

    ctr_pct: float | None = None
    if snap.impressions is not None and snap.impressions > 0 and views is not None:
        ctr_pct = round((views / snap.impressions) * 100.0, 2)

    like_rate_pct: float | None = None
    if snap.likes is not None and views is not None and views > 0:
        like_rate_pct = round((snap.likes / views) * 100.0, 2)

    comment_rate_pct: float | None = None
    if snap.comments is not None and views is not None and views > 0:
        comment_rate_pct = round((snap.comments / views) * 100.0, 2)

    return {
        "window_label": snap.window_label,
        "status": "已满窗",
        "attribution_scope": effective_scope,
        "impressions": snap.impressions,
        "views": views,
        "likes": snap.likes,
        "comments": snap.comments,
        "completion_rate": snap.completion_rate,
        "retention_3s_rate": snap.retention_3s_rate,
        "ctr_pct": ctr_pct,
        "like_rate_pct": like_rate_pct,
        "comment_rate_pct": comment_rate_pct,
        "new_followers": snap.new_followers if effective_scope == "per_video" else None,
        "account_daily_new_followers": snap.account_daily_new_followers,
        "saves": snap.saves,
        "followers_per_1k_views": f_per_1k,
        "saves_per_1k_views": s_per_1k,
        "valid_discussions": snap.valid_discussions,
        "discussion_sample_denominator": snap.discussion_sample_denominator,
        "valid_discussion_rate": disc_rate,
        "tool_first_completions": snap.tool_first_completions,
        "tool_unique_opens": snap.tool_unique_opens,
        "tool_completion_rate": tool_rate,
        "conversions": snap.conversions,
        "unfollows": snap.unfollows,
        "flags": flags,
    }


def _extract_goal_value(computed: dict[str, Any], goal: str) -> tuple[float | None, str]:
    if goal == "reach":
        v = computed.get("views")
        return (float(v) if v is not None else None), "有效播放量"
    if goal == "followers":
        return computed.get("followers_per_1k_views"), "每千播放可归因新增关注"
    if goal == "saves":
        return computed.get("saves_per_1k_views"), "每千播放收藏数"
    if goal == "discussion":
        return computed.get("valid_discussion_rate"), "抽样有效讨论占比"
    if goal == "tool_use":
        return computed.get("tool_completion_rate"), "工具首次完成率"
    if goal == "conversion":
        v = computed.get("conversions")
        return (float(v) if v is not None else None), "确认有效咨询/成交数"
    return computed.get("followers_per_1k_views"), "每千播放可归因新增关注"


def compare_publish_records(
    db: Session,
    project_id: str,
    account_id: str,
    goal: str = "followers",
    window_label: str = "72h",
    platform: str | None = None,
    format_type: str | None = None,
    attribution_override: str | None = None,
) -> dict[str, Any]:
    """
    Compare comparable organic publish records for an account under a chosen goal & window:
    - Separates paid promotion & external interference from organic baseline
    - Default baseline: recent 10 comparable organic publishes; if < 5 -> case-by-case & suggest re-verification!
    - Switching goal (e.g. reach vs followers) dynamically flips ranking!
    - Switching attribution_override to 'account_level' cancels per-video follower attribution!
    """
    q = db.query(PublishRecord).filter(
        PublishRecord.project_id == project_id,
        PublishRecord.account_id == account_id,
    )
    if platform:
        q = q.filter(PublishRecord.platform == platform)
    if format_type:
        q = q.filter(PublishRecord.format_type == format_type)
    pubs = q.order_by(PublishRecord.publish_date.desc()).all()

    organic_items: list[dict[str, Any]] = []
    excluded_items: list[dict[str, Any]] = []

    for pub in pubs:
        snap = (
            db.query(MetricSnapshot)
            .filter(MetricSnapshot.publish_record_id == pub.id, MetricSnapshot.window_label == window_label)
            .first()
        )
        if not snap:
            continue
        effective_scope = attribution_override or pub.attribution_scope
        computed = compute_snapshot_metrics(pub, snap, attribution_scope_override=effective_scope)

        val, metric_label = _extract_goal_value(computed, goal)
        entry = {
            "publish_id": pub.id,
            "actual_title": pub.actual_title,
            "platform": pub.platform,
            "format_type": pub.format_type,
            "promotion_type": pub.promotion_type,
            "attribution_scope": effective_scope,
            "primary_metric_label": metric_label,
            "primary_metric_value": val,
            "computed": computed,
            "publish_date": pub.publish_date.isoformat(),
        }
        if pub.promotion_type == "organic":
            organic_items.append(entry)
        else:
            excluded_items.append(entry)

    recent_organic = organic_items[:10]
    valid_vals = [x["primary_metric_value"] for x in recent_organic if x["primary_metric_value"] is not None]
    sample_count = len(recent_organic)
    baseline_median = round(float(median(valid_vals)), 3) if (len(valid_vals) >= 5) else None

    ranked = sorted(
        recent_organic,
        key=lambda x: (-1 if x["primary_metric_value"] is None else 0, x["primary_metric_value"] if x["primary_metric_value"] is not None else -1.0),
        reverse=True,
    )
    winner = ranked[0] if (ranked and ranked[0]["primary_metric_value"] is not None) else None

    if sample_count < 5:
        baseline_note = (
            f"当前同口径自然样本仅 {sample_count} 条（少于 5 条），不建立稳定基线、不自动改写长期人设，仅列个案并建议继续复验。"
        )
    else:
        baseline_note = f"基于最近 {sample_count} 条同口径自然发布，中位数基线为 {baseline_median}（产品规则：阈值可调，单次异常不改长期人设）。"

    return {
        "goal": goal,
        "window_label": window_label,
        "attribution_scope_effective": attribution_override or "per_record",
        "comparable_organic_count": sample_count,
        "baseline_median": baseline_median,
        "baseline_note": baseline_note,
        "suggest_reverify": sample_count < 5,
        "winner": winner,
        "ranked_organic": ranked,
        "excluded_non_organic": excluded_items,
    }


def generate_review_diagnosis(db: Session, project_id: str, publish_id: str, window_label: str = "72h") -> dict[str, Any]:
    """
    Generate structured review: 已知现象、替代解释、下一条只改什么.
    """
    pub = db.query(PublishRecord).filter(PublishRecord.id == publish_id, PublishRecord.project_id == project_id).first()
    if not pub:
        raise ValueError("发布记录不存在或不属于当前项目")
    snap = (
        db.query(MetricSnapshot)
        .filter(MetricSnapshot.publish_record_id == pub.id, MetricSnapshot.window_label == window_label)
        .first()
    )
    if not snap:
        return {
            "publish_id": pub.id,
            "known_phenomena": f"尚未录入 {window_label} 观察窗数据，当前无法复盘。",
            "alternative_explanations": "请等待观察窗满后录入真实播放、收藏、关注等分子分母。",
            "next_single_change": "先补齐观察窗数据，再决定下一条改动变量。",
            "suggest_preference_change": False,
        }

    computed = compute_snapshot_metrics(pub, snap)
    comp = compare_publish_records(db, project_id, pub.account_id, goal=pub.primary_goal, window_label=window_label)
    views = computed.get("views")
    f1k = computed.get("followers_per_1k_views")
    s1k = computed.get("saves_per_1k_views")

    if computed["status"] == "观察中":
        phenomena = f"《{pub.actual_title}》{window_label} 窗口仍在观察中（当前播放 {views if views is not None else '未知'}），暂不做成败结论。"
        alt = "窗口未满前的早期流量波动较大，不可倒填或过早下判断。"
        nxt = "待窗口满后重新运行复盘，期间保持观察记录。"
    elif views is not None and views < 5000 and s1k is not None and s1k >= 15:
        phenomena = f"播放偏低（{views}），但每千播放收藏较高（{s1k}），说明实用交付本身被认可。"
        alt = "可能是曝光阶段封面字、首帧画面或前 3 秒钩子筛选面过窄，而非正文干货不行。"
        nxt = "保留正文实用步骤不变，下一条只改「封面标题 + 前 3 秒视觉开场」做一次包装对照测试。"
    elif views is not None and views >= 50000 and f1k is not None and f1k < 0.8:
        phenomena = f"播放高（{views}），但每千播放新增关注偏低（{f1k}），高触达未转化为留人。"
        alt = "1）泛流量人群与账号长期受众不匹配；2）片尾缺少明确的下一期连续承诺，观众看完即走。"
        nxt = "保持同类高点击场景不变，下一条只改「前 3 秒目标人群限定句 + 结尾下期连续预告」。"
    else:
        phenomena = (
            f"《{pub.actual_title}》{window_label} 观测：播放={views if views is not None else '未知'}，"
            f"每千播涨粉={f1k if f1k is not None else '未知/未单条归因'}，"
            f"每千播收藏={s1k if s1k is not None else '未知'}。{comp['baseline_note']}"
        )
        alt = "样本量有限或受发布时间段、同日平台热点分流等外部因素影响，不能把单条结果直接归因为单一原因。"
        nxt = "保持账号与表达形式不变，下一条只调整一个变量（如前三秒切入角度或新增一个现实算例变量）复验。"

    return {
        "publish_id": pub.id,
        "window_label": window_label,
        "computed": computed,
        "baseline_context": comp["baseline_note"],
        "known_phenomena": phenomena,
        "alternative_explanations": alt,
        "next_single_change": nxt,
        "suggest_preference_change": comp["comparable_organic_count"] >= 5,
        "preference_guard_note": "单次高播放或低样本不得自动改写长期人设；需多次同向实测并经用户确认后方可生效且可回滚。",
    }


def create_next_round_task_from_review(
    db: Session,
    project_id: str,
    publish_id: str,
    changed_variable: str,
    title: str | None = None,
) -> KanbanItem:
    """One-click next round experiment task preserving full lineage (parent kanban, rec, control, variable)."""
    pub = db.query(PublishRecord).filter(PublishRecord.id == publish_id, PublishRecord.project_id == project_id).first()
    if not pub:
        raise ValueError("发布记录不存在或不属于当前项目")

    next_title = (title or "").strip() or f"【复验】{pub.actual_title[:42]}（单变量对照）"
    control_ref = (
        f"对照基准：发布记录 [{pub.id}]《{pub.actual_title}》（平台={pub.platform}，形式={pub.format_type}，目标={pub.primary_goal}）"
    )
    item = KanbanItem(
        project_id=project_id,
        account_id=pub.account_id,
        recommendation_id=pub.recommendation_id,
        parent_kanban_id=pub.kanban_item_id,
        title=next_title,
        column_status="to_shoot",
        platform=pub.platform,
        primary_goal=pub.primary_goal,
        hypothesis=f"保持原受众与主题不变，仅改动「{changed_variable}」，观察主指标相对对照 [{pub.id}] 的变化。",
        control_reference=control_ref,
        changed_variable=changed_variable,
        notes=f"由复盘一键生成；可追溯至原发布 {pub.id}、原推荐 {pub.recommendation_id or '无'} 与原稿版本 {pub.draft_version_id or '无'}。",
    )
    db.add(item)
    db.flush()

    note = ReviewNote(
        project_id=project_id,
        publish_record_id=pub.id,
        next_single_change=changed_variable,
        next_kanban_item_id=item.id,
    )
    db.add(note)
    db.commit()
    db.refresh(item)
    return item


def compute_eval_dashboard(db: Session, project_id: str) -> dict[str, Any]:
    """
    Separate evaluation of:
    1. Decision time savings (opened_at -> adopted_at, 7-day publish ratio, reject reasons)
    2. Creation decision metrics (adoption rate, production rate, organic sample records)
    3. Zero-work user first milestone check
    """
    recs = db.query(Recommendation).filter(Recommendation.project_id == project_id).all()
    pubs = db.query(PublishRecord).filter(PublishRecord.project_id == project_id).all()
    kanbans = db.query(KanbanItem).filter(KanbanItem.project_id == project_id).all()

    adopted = [r for r in recs if r.status == "adopted" and r.adopted_at is not None]
    decision_secs = [
        max(0.0, (r.adopted_at - r.opened_at).total_seconds())
        for r in adopted
        if r.adopted_at and r.opened_at
    ]
    avg_decision_min = round((sum(decision_secs) / len(decision_secs)) / 60.0, 2) if decision_secs else None

    first_goal_publish_done = any(bool(p.hypothesis or p.primary_goal) for p in pubs)

    return {
        "total_recommendations": len(recs),
        "adopted_count": len(adopted),
        "adoption_rate": round(len(adopted) / len(recs), 3) if recs else None,
        "published_count": len(pubs),
        "kanban_count": len(kanbans),
        "avg_decision_minutes": avg_decision_min,
        "zero_to_one_milestone_achieved": first_goal_publish_done,
        "milestone_note": (
            "已完成首条带明确目标的真实发布！"
            if first_goal_publish_done
            else "对零作品用户，第一项成功是完成一次有明确目标与观察指标的真实发布。"
        ),
        "causality_disclaimer": "样本量较少且选题存在自选偏差，以上仅展示原始实测记录，不将相关性写作因果结论。",
    }


# ============================================================================
# V3 阶梯推流 4 层漏斗归因诊断（曝光点击 → 前3秒完播 → 情绪互动 → 转粉留存）
# ============================================================================


def _platform_cn_label(platform: str) -> str:
    p = (platform or "").lower()
    if "小红书" in p or p == "xiaohongshu":
        return "小红书"
    if "b站" in p or "bilibili" in p:
        return "B站"
    return "抖音"


def compute_funnel_diagnosis(
    db: Session,
    project_id: str,
    publish_id: str,
    window_label: str | None = None,
) -> dict[str, Any]:
    """Compute 4-layer step-push funnel attribution (exposure -> retention -> interaction -> conversion)."""
    pub = db.query(PublishRecord).filter(PublishRecord.id == publish_id, PublishRecord.project_id == project_id).first()
    if not pub:
        raise ValueError("发布记录不存在或不属于当前项目")

    snaps = (
        db.query(MetricSnapshot)
        .filter(MetricSnapshot.publish_record_id == pub.id)
        .order_by(MetricSnapshot.recorded_at.desc())
        .all()
    )
    snap: MetricSnapshot | None = None
    if window_label:
        snap = next((s for s in snaps if s.window_label == window_label), None)
    if snap is None and snaps:
        # Prefer 72h, then latest
        snap = next((s for s in snaps if s.window_label == "72h"), snaps[0])

    plat = _platform_cn_label(pub.platform)
    thresholds = {
        "抖音": {"cold_views": 800, "good_views": 5000, "ctr_low": 6.0, "comp_low": 25.0, "comp_good": 38.0, "eng_low": 2.5, "f1k_low": 1.2, "s1k_low": 8.0},
        "小红书": {"cold_views": 500, "good_views": 3000, "ctr_low": 8.0, "comp_low": 20.0, "comp_good": 32.0, "eng_low": 3.5, "f1k_low": 1.5, "s1k_low": 18.0},
        "B站": {"cold_views": 600, "good_views": 4000, "ctr_low": 5.5, "comp_low": 18.0, "comp_good": 30.0, "eng_low": 3.0, "f1k_low": 1.8, "s1k_low": 15.0},
    }[plat]

    if snap is None:
        empty_layers = [
            {"key": "exposure_click", "step": 1, "name": "曝光点击", "status": "missing", "metric_display": "待录入", "verdict": "先填入播放量（可选曝光量），即可判断是否冲破冷启动流量池。"},
            {"key": "retention_completion", "step": 2, "name": "前3秒完播", "status": "missing", "metric_display": "待录入", "verdict": "填入完播率或点赞数，定位是否在前 3 秒或中段掉人。"},
            {"key": "emotion_interaction", "step": 3, "name": "情绪互动", "status": "missing", "metric_display": "待录入", "verdict": "填入评论数或点赞数，评估情绪共鸣与吐槽钩子。"},
            {"key": "follow_retention", "step": 4, "name": "转粉留存", "status": "missing", "metric_display": "待录入", "verdict": "填入涨粉数与收藏数，判断观众是否愿意长期追更。"},
        ]
        return {
            "publish_id": pub.id,
            "title": pub.actual_title,
            "platform": plat,
            "window_label": window_label or "72h",
            "has_metrics": False,
            "computed": None,
            "layers": empty_layers,
            "bottleneck_key": "missing",
            "bottleneck_title": "待录入发布数据",
            "plain_reason": "还没有录入这条作品的播放、完播/点赞、评论与涨粉/收藏数字。花 10 秒填完后即可定位卡在哪一层流量池。",
            "next_single_change": "先补齐发布后 24h 或 72h 关键数据，再锁定下期优化变量。",
            "suggested_next_title": f"【续拍】{pub.actual_title[:28]}",
            "ai_prompt": f"我刚在{plat}发布了《{pub.actual_title}》，暂时还没满观察窗，请先按「曝光点击 → 前3秒完播 → 情绪互动 → 转粉留存」四层漏斗告诉我 24h 后重点盯哪几个数字。",
        }

    computed = compute_snapshot_metrics(pub, snap)
    views = snap.views
    impressions = snap.impressions
    likes = snap.likes
    comments = snap.comments if snap.comments is not None else snap.valid_discussions
    completion = snap.completion_rate
    ret3s = snap.retention_3s_rate
    saves = snap.saves
    new_followers = snap.new_followers

    ctr_pct = computed.get("ctr_pct")
    f1k = computed.get("followers_per_1k_views")
    s1k = computed.get("saves_per_1k_views")

    # Layer 1: Exposure & Click
    if views is None:
        l1_status, l1_metric, l1_verdict = "missing", "未填播放", "未录入播放量，暂无法评估冷启动曝光层级。"
    elif views < thresholds["cold_views"] or (ctr_pct is not None and ctr_pct < thresholds["ctr_low"]):
        l1_status = "weak"
        l1_metric = f"播放 {views:,}" + (f" · 点击率 {ctr_pct}%" if ctr_pct is not None else "")
        l1_verdict = (
            f"{plat}冷启动未冲破基础池（{views:,} 播放），大概率卡在选题切口不够聚焦、封面大字不够抓眼或标题没直击痛点。"
        )
    elif views >= thresholds["good_views"]:
        l1_status = "strong"
        l1_metric = f"播放 {views:,}" + (f" · 点击率 {ctr_pct}%" if ctr_pct is not None else "")
        l1_verdict = f"曝光点击表现亮眼（{views:,} 播放），说明选题与封面成功撬动了下一级流量池。"
    else:
        l1_status = "ok"
        l1_metric = f"播放 {views:,}" + (f" · 点击率 {ctr_pct}%" if ctr_pct is not None else "")
        l1_verdict = f"已跑出基础流量池（{views:,} 播放），能否冲大池主要取决于完播与互动反馈。"

    # Layer 2: 3s Retention & Completion
    if completion is not None:
        l2_metric = f"完播 {completion:.1f}%" + (f" · 3秒留存 {ret3s:.0f}%" if ret3s is not None else "")
        if completion < thresholds["comp_low"] or (ret3s is not None and ret3s < 45.0):
            l2_status = "weak"
            l2_verdict = f"完播率 {completion:.1f}% 低于{plat}常见冲池线（约 {thresholds['comp_low']:.0f}%），前 3 秒铺垫太慢或中段缺少转折留人。"
        elif completion >= thresholds["comp_good"]:
            l2_status = "strong"
            l2_verdict = f"完播率 {completion:.1f}% 表现优秀，说明开头钩子与中段节奏抓得很紧。"
        else:
            l2_status = "ok"
            l2_verdict = f"完播率 {completion:.1f}% 处于及格区间，压缩前 3 秒寒暄可进一步放大推流。"
    elif likes is not None and views is not None and views > 0:
        like_pct = round((likes / views) * 100.0, 2)
        l2_metric = f"点赞率 {like_pct}%（未填完播）"
        if like_pct < 1.5:
            l2_status = "weak"
            l2_verdict = f"尚未填写完播率；按点赞率 {like_pct}% 推算中前段吸引力偏弱，建议重点改造第 1 镜 3 秒钩子。"
        else:
            l2_status = "ok"
            l2_verdict = f"尚未填写完播率；点赞率 {like_pct}% 反馈尚可，补填后台完播率可更精准诊断前 3 秒留存。"
    else:
        l2_status, l2_metric, l2_verdict = "missing", "未填完播", "填入后台完播率或点赞数后即可判断前 3 秒是否留住观众。"

    # Layer 3: Emotion & Interaction (likes + comments + saves)
    if views is not None and views > 0 and (likes is not None or comments is not None or saves is not None):
        weighted = (likes or 0) + (comments or 0) * 3 + (saves or 0) * 2
        eng_pct = round((weighted / views) * 100.0, 2)
        parts_m = []
        if likes is not None:
            parts_m.append(f"赞 {likes:,}")
        if comments is not None:
            parts_m.append(f"评 {comments:,}")
        if saves is not None:
            parts_m.append(f"藏 {saves:,}")
        l3_metric = " · ".join(parts_m)
        if eng_pct < thresholds["eng_low"] or (comments is not None and views >= 1000 and comments < 3):
            l3_status = "weak"
            l3_verdict = f"互动加权比约 {eng_pct}%（评论 {comments if comments is not None else '未填'}），观众看完容易划走，缺一个引发站队/接梗的结尾互动问题。"
        elif eng_pct >= thresholds["eng_low"] * 2.2:
            l3_status = "strong"
            l3_verdict = f"情绪互动很旺（{l3_metric}），评论与收藏信号强，天然具备二次破圈潜力。"
        else:
            l3_status = "ok"
            l3_verdict = f"互动表现稳定（{l3_metric}），在中后段加一句观点反差或置顶提问还能再提评论。"
    else:
        l3_status, l3_metric, l3_verdict = "missing", "未填互动", "填入点赞、评论或收藏数，诊断情绪共鸣与互动钩子。"

    # Layer 4: Follow & Save Retention
    if f1k is not None or s1k is not None:
        m_bits = []
        if new_followers is not None:
            m_bits.append(f"涨粉 {new_followers:,}" + (f" ({f1k}/千播)" if f1k is not None else ""))
        if saves is not None:
            m_bits.append(f"收藏 {saves:,}" + (f" ({s1k}/千播)" if s1k is not None else ""))
        l4_metric = " · ".join(m_bits)
        weak_follow = f1k is not None and f1k < thresholds["f1k_low"]
        weak_save = s1k is not None and s1k < thresholds["s1k_low"]
        if weak_follow and (s1k is None or weak_save):
            l4_status = "weak"
            l4_verdict = f"千播涨粉 {f1k} 偏低，有流量但没沉淀成粉丝——结尾缺少明确的人设辨识点或下期连载期待。"
        elif (f1k is not None and f1k >= thresholds["f1k_low"] * 2.5) or (s1k is not None and s1k >= thresholds["s1k_low"] * 2.0):
            l4_status = "strong"
            l4_verdict = f"转粉/留存效率高（{l4_metric}），说明内容精准击中目标粉丝，值得做成固定系列栏目！"
        else:
            l4_status = "ok"
            l4_verdict = f"转粉与收藏处于正常区间（{l4_metric}），片尾加上一句“下期继续拆同类案例”可进一步提升关注率。"
    else:
        l4_status, l4_metric, l4_verdict = "missing", "未填涨粉/收藏", "填入新增关注或收藏数，判断泛流量是否真正沉淀为你的人设粉丝。"

    layers = [
        {"key": "exposure_click", "step": 1, "name": "曝光点击", "status": l1_status, "metric_display": l1_metric, "verdict": l1_verdict},
        {"key": "retention_completion", "step": 2, "name": "前3秒完播", "status": l2_status, "metric_display": l2_metric, "verdict": l2_verdict},
        {"key": "emotion_interaction", "step": 3, "name": "情绪互动", "status": l3_status, "metric_display": l3_metric, "verdict": l3_verdict},
        {"key": "follow_retention", "step": 4, "name": "转粉留存", "status": l4_status, "metric_display": l4_metric, "verdict": l4_verdict},
    ]

    first_weak = next((ly for ly in layers if ly["status"] == "weak"), None)
    if first_weak is None:
        any_present = any(ly["status"] != "missing" for ly in layers)
        if not any_present:
            bottleneck_key = "missing"
            bottleneck_title = "数据尚不完整"
            plain_reason = "当前只建了发布记录但数字还没填全，建议先补齐播放量、完播/点赞与涨粉数。"
            next_single_change = "补齐本期 4 项核心数据后，再确定下一期唯一改动变量。"
        else:
            bottleneck_key = "healthy"
            bottleneck_title = "4 层推流漏斗整体健康，适合乘胜追击做系列！"
            plain_reason = f"《{pub.actual_title}》在{plat}的曝光、完播与转化表现都跑通了当前流量池，说明这个选题切口和表达节奏已经过验证。"
            next_single_change = "保留本期验证过的开头结构与表达形式，下一期换一个同人群高频痛点场景做成系列第 2 集。"
    else:
        bottleneck_key = first_weak["key"]
        bottleneck_title = f"最大卡点在第 {first_weak['step']} 层 · {first_weak['name']}"
        plain_reason = first_weak["verdict"]
        change_map = {
            "exposure_click": "正文核心干货先保留，下一期只改「封面大字（≤10字数字反差）+ 标题痛点人群词」，先把点击率拉起来。",
            "retention_completion": "保留核心主题，下一期砍掉开头铺垫，前 3 秒直接用「反常识结果画面 + 一句扎心反问」起手，每 8 秒换一次画面动作。",
            "emotion_interaction": "保留现有节奏，下一期在中后段塞一个真实吐槽反差，并在结尾最后 5 秒加一句观众 3 秒就能回答的评论区二选一问题。",
            "follow_retention": "保留同类高点击选题，下一期在前 3 秒限定目标人群身份，并在片尾给一个具体的「下期连载预告」把过路观众变成粉丝。",
        }
        next_single_change = change_map[bottleneck_key]

    metrics_summary_bits = [
        f"播放 {views:,}" if views is not None else "播放未知",
        f"曝光 {impressions:,}" if impressions is not None else "",
        f"完播率 {completion:.1f}%" if completion is not None else "",
        f"点赞 {likes:,}" if likes is not None else "",
        f"评论 {comments:,}" if comments is not None else "",
        f"收藏 {saves:,}" if saves is not None else "",
        f"涨粉 {new_followers:,}" if new_followers is not None else "",
    ]
    metrics_sentence = "，".join(b for b in metrics_summary_bits if b)
    ai_prompt = (
        f"请帮我对刚发布的{plat}作品《{pub.actual_title}》做一次 4 层阶梯推流漏斗诊断。\n"
        f"实测数据（{snap.window_label}）：{metrics_sentence}。\n"
        "请严格按「曝光点击 → 前3秒完播 → 情绪互动 → 转粉留存」帮我用大白话点破最卡脖子的那一层，说明原因，并给我下一期只改 1 个变量就能立刻验证的新画布起点建议。"
    )

    return {
        "publish_id": pub.id,
        "title": pub.actual_title,
        "platform": plat,
        "window_label": snap.window_label,
        "has_metrics": True,
        "computed": computed,
        "layers": layers,
        "bottleneck_key": bottleneck_key,
        "bottleneck_title": bottleneck_title,
        "plain_reason": plain_reason,
        "next_single_change": next_single_change,
        "suggested_next_title": f"【优化复拍】{pub.actual_title[:24]}",
        "ai_prompt": ai_prompt,
    }


def create_next_canvas_from_review(
    db: Session,
    project_id: str,
    publish_id: str,
    *,
    optimization_focus: str,
    title: str | None = None,
    platform: str | None = None,
    create_calendar_card: bool = True,
) -> dict[str, Any]:
    """Turn a publish review optimization direction into a ready-to-shoot CanvasGraph starting point."""
    pub = db.query(PublishRecord).filter(PublishRecord.id == publish_id, PublishRecord.project_id == project_id).first()
    if not pub:
        raise ValueError("发布记录不存在或不属于当前项目")

    diag = compute_funnel_diagnosis(db, project_id, publish_id)
    plat_code = normalize_platform(platform or pub.platform)
    plat_cn = _platform_cn_label(plat_code)
    focus_text = (optimization_focus or "").strip() or diag["next_single_change"]
    canvas_title = (title or "").strip() or f"【下期优化】{pub.actual_title[:26]}"

    metrics_brief = " · ".join(
        f"{ly['name']}:{ly['metric_display']}" for ly in diag["layers"] if ly["status"] != "missing"
    ) or "基于上期发布经验迭代"

    source_node = normalize_node(
        {
            "id": "node_review_ref",
            "type": "source",
            "position": {"x": 56, "y": 130},
            "data": {
                "title": f"上期复盘 · {pub.actual_title[:36]}",
                "platform": plat_cn,
                "coverUrl": "",
                "summary": f"【{diag['bottleneck_title']}】{diag['plain_reason']}（实测：{metrics_brief}）",
                "hotComments": [f"下期只改 1 个变量：{focus_text}"],
                "styleTags": ["推流复盘", diag["layers"][0]["name"] if diag["bottleneck_key"] == "exposure_click" else "单变量迭代"],
                "url": "",
                "publishId": pub.id,
            },
        }
    )

    algo_focus_map = {
        "exposure_click": ["封面点击率", "标题痛点词", "冷启动破圈"],
        "retention_completion": ["前3秒留存", "完播率", "节奏压缩"],
        "emotion_interaction": ["评论互动钩子", "情绪反差", "干货收藏率"],
        "follow_retention": ["人设辨识度", "连载预告", "转粉转化"],
    }
    default_algo = (
        ["前3秒留存", "完播率", "评论互动"]
        if plat_code == "douyin"
        else ["封面点击率", "搜索关键词", "干货收藏率"]
        if plat_code == "xiaohongshu"
        else ["信息密度", "章节完播", "弹幕与三连"]
    )
    strategy_node = normalize_node(
        {
            "id": "node_strategy_main",
            "type": "strategy",
            "position": {"x": 440, "y": 130},
            "data": {
                "platform": plat_code,
                "targetAudience": "承接上期精准观众，放大已验证痛点",
                "coreMessage": focus_text,
                "recommendedDuration": "45秒" if plat_code == "douyin" else "60秒 / 6图卡" if plat_code == "xiaohongshu" else "3分钟",
                "algorithmFocus": algo_focus_map.get(diag["bottleneck_key"], default_algo),
                "formatName": pub.format_type or "单变量优化复拍",
            },
        }
    )
    edge = {
        "id": "edge_node_review_ref_to_node_strategy_main",
        "source": "node_review_ref",
        "target": "node_strategy_main",
        "label": "复盘优化",
    }

    graph = CanvasGraph(
        project_id=project_id,
        account_id=pub.account_id,
        title=canvas_title[:240],
        platform=plat_code,
        dsh_session_id="",
        nodes_json=json.dumps([source_node, strategy_node], ensure_ascii=False),
        edges_json=json.dumps([edge], ensure_ascii=False),
        viewport_json='{"x": 0, "y": 0, "zoom": 1}',
        version=1,
    )
    db.add(graph)
    db.flush()
    archive_source_nodes_to_assets(db, project_id, pub.account_id, [source_node])

    kanban_item_id: str | None = None
    if create_calendar_card:
        k_item = KanbanItem(
            project_id=project_id,
            account_id=pub.account_id,
            recommendation_id=pub.recommendation_id,
            parent_kanban_id=pub.kanban_item_id,
            canvas_graph_id=graph.id,
            title=canvas_title[:240],
            column_status="to_shoot",
            platform=plat_cn,
            cover_color="violet" if plat_code == "douyin" else "rose" if plat_code == "xiaohongshu" else "sky",
            primary_goal=pub.primary_goal,
            hypothesis=f"基于《{pub.actual_title}》复盘，下期专注优化：{focus_text}",
            control_reference=f"对照作品：[{pub.id}]《{pub.actual_title}》",
            changed_variable=focus_text,
            notes="由发布日历 4 层推流诊断一键创建的下期画布起点。",
        )
        db.add(k_item)
        db.flush()
        kanban_item_id = k_item.id

    note = ReviewNote(
        project_id=project_id,
        publish_record_id=pub.id,
        known_phenomena=diag["bottleneck_title"],
        alternative_explanations=diag["plain_reason"],
        next_single_change=focus_text,
        next_kanban_item_id=kanban_item_id,
    )
    db.add(note)
    db.commit()
    db.refresh(graph)

    return {
        "canvas": serialize_canvas_graph(graph, include_upstream=True),
        "kanban_item_id": kanban_item_id,
        "optimization_focus": focus_text,
        "starter_prompt": (
            f"这是我根据上一期《{pub.actual_title}》的 4 层推流诊断新建的下期画布起点。"
            f"请沿连线读取画布里的复盘参照与策略节点，围绕「{focus_text}」这个核心优化点，帮我直接生成 4~5 镜全新可开拍分镜并写入画布！"
        ),
    }
