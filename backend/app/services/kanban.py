from __future__ import annotations

from statistics import median
from typing import Any

from sqlalchemy.orm import Session

from app.models import (
    Account,
    KanbanItem,
    MetricSnapshot,
    PublishRecord,
    Recommendation,
    ReviewNote,
    utcnow,
)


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
            "views": snap.views,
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

    return {
        "window_label": snap.window_label,
        "status": "已满窗",
        "attribution_scope": effective_scope,
        "views": views,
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
