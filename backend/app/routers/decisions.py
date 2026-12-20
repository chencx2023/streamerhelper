from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import (
    Account,
    Asset,
    EventCluster,
    FetchLog,
    FormatTemplate,
    KanbanItem,
    Kernel,
    ObservationSnapshot,
    Project,
    PublishRecord,
    RawSignalRecord,
    Recommendation,
    RecommendationFeedback,
    SeriesColumn,
    utcnow,
)
from app.schemas import RecommendationFeedbackRequest, RecommendationRequest
from app.services.collectors import ensure_default_sources
from app.services.decision import GOAL_META, compare_recommendation_runs, generate_recommendations

router = APIRouter(prefix="/api", tags=["decisions"])


def _serialize_rec(r: Recommendation) -> dict[str, Any]:
    return {
        "id": r.id,
        "project_id": r.project_id,
        "account_id": r.account_id,
        "brief_id": r.brief_id,
        "brief_version": r.brief_version,
        "rule_version": r.rule_version,
        "audience_job": r.audience_job,
        "kernel_ids": json.loads(r.kernel_ids_json or "[]"),
        "source_ids": json.loads(r.source_ids_json or "[]"),
        "asset_ids": json.loads(r.asset_ids_json or "[]"),
        "format_id": r.format_id,
        "first_frame": r.first_frame,
        "payoff": r.payoff,
        "cost_minutes": r.cost_minutes,
        "expires_at": r.expires_at.isoformat() if r.expires_at else None,
        "decision": r.decision,
        "reasons": json.loads(r.reasons_json or "[]"),
        "counterevidence": json.loads(r.counterevidence_json or "[]"),
        "primary_metric": r.primary_metric,
        "guardrail": r.guardrail,
        "window": r.window,
        "next_test": r.next_test,
        "card_payload": json.loads(r.card_payload_json or "{}"),
        "score_breakdown": json.loads(r.score_breakdown_json or "{}"),
        "feasibility": json.loads(r.feasibility_json or "{}"),
        "reverse_check": json.loads(r.reverse_check_json or "{}"),
        "evidence_snapshot": json.loads(r.evidence_snapshot_json or "{}"),
        "status": r.status,
        "created_at": r.created_at.isoformat(),
    }


@router.post("/projects/{project_id}/decisions/recommend")
def recommend_decisions(project_id: str, payload: RecommendationRequest, db: Session = Depends(get_db)):
    try:
        return generate_recommendations(
            db=db,
            project_id=project_id,
            account_id=payload.account_id,
            brief_id=payload.brief_id,
            entry_mode=payload.entry_mode,
            custom_topic=payload.custom_topic,
            past_publish_id=payload.past_publish_id,
            override_goal=payload.override_goal,
            override_budget_minutes=payload.override_budget_minutes,
            override_deadline_minutes=payload.override_deadline_minutes,
            override_platform=payload.override_platform,
            override_camera_limit=payload.override_camera_limit,
            exclude_asset_ids=payload.exclude_asset_ids,
            new_contradicting_evidence=payload.new_contradicting_evidence,
            persist=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


class WhatIfCompareRequest(BaseModel):
    base: RecommendationRequest
    variant: RecommendationRequest
    changed_condition: str = "切换目标或约束条件"


@router.post("/projects/{project_id}/decisions/compare")
def compare_what_if(project_id: str, payload: WhatIfCompareRequest, db: Session = Depends(get_db)):
    """Compare before/after recommendations when switching goal, budget, persona, assets, or deadline."""
    try:
        before = generate_recommendations(
            db=db,
            project_id=project_id,
            account_id=payload.base.account_id,
            brief_id=payload.base.brief_id,
            entry_mode=payload.base.entry_mode,
            custom_topic=payload.base.custom_topic,
            past_publish_id=payload.base.past_publish_id,
            override_goal=payload.base.override_goal,
            override_budget_minutes=payload.base.override_budget_minutes,
            override_deadline_minutes=payload.base.override_deadline_minutes,
            override_platform=payload.base.override_platform,
            override_camera_limit=payload.base.override_camera_limit,
            exclude_asset_ids=payload.base.exclude_asset_ids,
            new_contradicting_evidence=payload.base.new_contradicting_evidence,
            persist=False,
        )
        after = generate_recommendations(
            db=db,
            project_id=project_id,
            account_id=payload.variant.account_id,
            brief_id=payload.variant.brief_id,
            entry_mode=payload.variant.entry_mode,
            custom_topic=payload.variant.custom_topic,
            past_publish_id=payload.variant.past_publish_id,
            override_goal=payload.variant.override_goal,
            override_budget_minutes=payload.variant.override_budget_minutes,
            override_deadline_minutes=payload.variant.override_deadline_minutes,
            override_platform=payload.variant.override_platform,
            override_camera_limit=payload.variant.override_camera_limit,
            exclude_asset_ids=payload.variant.exclude_asset_ids,
            new_contradicting_evidence=payload.variant.new_contradicting_evidence,
            persist=False,
        )
        diff = compare_recommendation_runs(before, after, payload.changed_condition)
        return {"before": before, "after": after, "diff": diff}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/projects/{project_id}/decisions")
def list_recommendations(project_id: str, account_id: str | None = None, db: Session = Depends(get_db)):
    q = db.query(Recommendation).filter(Recommendation.project_id == project_id)
    if account_id:
        q = q.filter(Recommendation.account_id == account_id)
    rows = q.order_by(Recommendation.created_at.desc()).limit(30).all()
    return [_serialize_rec(r) for r in rows]


@router.post("/projects/{project_id}/decisions/{rec_id}/feedback")
def submit_recommendation_feedback(
    project_id: str,
    rec_id: str,
    payload: RecommendationFeedbackRequest,
    db: Session = Depends(get_db),
):
    """
    Record preference feedback SEPARATELY from publishing performance.
    Supports adopt, swap_format, adjust_goal, defer, reject (with structured reason), and score_override.
    """
    rec = db.query(Recommendation).filter(Recommendation.id == rec_id, Recommendation.project_id == project_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="推荐方案不存在或不属于当前项目")

    diff: dict[str, Any] = {}
    if payload.action == "adopt":
        rec.status = "adopted"
        rec.adopted_at = utcnow()
        # Resolve canonical goal key (never store display label in primary_goal!)
        ev_snap = json.loads(rec.evidence_snapshot_json or "{}")
        canonical_goal = ev_snap.get("goal")
        if canonical_goal not in GOAL_META:
            canonical_goal = next(
                (gk for gk, gm in GOAL_META.items() if gm["primary_metric"] == rec.primary_metric),
                "followers",
            )
        # Automatically create a kanban card in to_shoot if not yet created
        existing_k = db.query(KanbanItem).filter(KanbanItem.recommendation_id == rec.id, KanbanItem.project_id == project_id).first()
        if not existing_k:
            card = json.loads(rec.card_payload_json or "{}")
            k = KanbanItem(
                project_id=project_id,
                account_id=rec.account_id,
                recommendation_id=rec.id,
                title=card.get("what_to_shoot", {}).get("title") or rec.audience_job[:80],
                column_status="to_shoot",
                platform=card.get("how_to_shoot", {}).get("platform", "抖音"),
                primary_goal=canonical_goal,
                hypothesis=f"检验目标：{rec.primary_metric}（护栏：{rec.guardrail}，观察窗：{rec.window}）",
                changed_variable=rec.next_test,
            )
            db.add(k)
            db.flush()
            diff["created_kanban_id"] = k.id
            diff["primary_goal"] = canonical_goal
    elif payload.action == "swap_format":
        if not payload.new_format_id:
            raise HTTPException(status_code=400, detail="请指定要切换的表达形式 new_format_id")
        fmt = (
            db.query(FormatTemplate)
            .filter(
                FormatTemplate.id == payload.new_format_id,
                (FormatTemplate.project_id == project_id) | (FormatTemplate.project_id.is_(None)),
            )
            .first()
        )
        if not fmt:
            raise HTTPException(status_code=404, detail="目标表达形式不存在或不属于当前项目")
        old_fmt = rec.format_id
        old_cost = rec.cost_minutes
        rec.format_id = fmt.id
        rec.cost_minutes = fmt.default_cost_minutes
        card = json.loads(rec.card_payload_json or "{}")
        if "how_to_shoot" in card:
            card["how_to_shoot"]["format_name"] = fmt.name
            card["how_to_shoot"]["prep_and_shoot_minutes"] = fmt.default_cost_minutes
            if fmt.minimal_shoot_method:
                card["how_to_shoot"]["min_materials"] = fmt.minimal_shoot_method
            rec.card_payload_json = json.dumps(card, ensure_ascii=False)
        sb_fmt = json.loads(rec.score_breakdown_json or "{}")
        if sb_fmt:
            sb_fmt["cost_minutes"] = fmt.default_cost_minutes
            rec.score_breakdown_json = json.dumps(sb_fmt, ensure_ascii=False)
        diff = {
            "format_id": {"before": old_fmt, "after": fmt.id},
            "format_name": fmt.name,
            "cost_minutes": {"before": old_cost, "after": fmt.default_cost_minutes},
        }
    elif payload.action == "adjust_goal":
        if not payload.new_goal or payload.new_goal not in GOAL_META:
            raise HTTPException(status_code=400, detail="请提供合法的新目标 new_goal")
        gmeta = GOAL_META[payload.new_goal]
        old_metric = rec.primary_metric
        old_window = rec.window
        rec.primary_metric = gmeta["primary_metric"]
        rec.guardrail = gmeta["guardrail"]
        rec.window = gmeta["window"]
        ev_snap = json.loads(rec.evidence_snapshot_json or "{}")
        ev_snap["goal"] = payload.new_goal
        rec.evidence_snapshot_json = json.dumps(ev_snap, ensure_ascii=False)
        card = json.loads(rec.card_payload_json or "{}")
        if "what_to_learn" in card:
            card["what_to_learn"]["primary_metric"] = gmeta["primary_metric"]
            card["what_to_learn"]["guardrail_metric"] = gmeta["guardrail"]
            card["what_to_learn"]["window"] = gmeta["window"]
            rec.card_payload_json = json.dumps(card, ensure_ascii=False)
        diff = {
            "goal": payload.new_goal,
            "primary_metric": {"before": old_metric, "after": gmeta["primary_metric"]},
            "window": {"before": old_window, "after": gmeta["window"]},
        }
    elif payload.action == "defer":
        rec.status = "deferred"
        rec.decision = "defer"
    elif payload.action == "reject":
        rec.status = "rejected"
        diff["reject_reason"] = payload.reject_reason
    elif payload.action == "score_override" and payload.score_overrides:
        sb = json.loads(rec.score_breakdown_json or "{}")
        dims = sb.get("dimensions", {})
        for k, v in payload.score_overrides.items():
            if k in dims and v in (0, 1, 2):
                old_v = dims[k].get("score")
                dims[k]["score"] = v
                dims[k]["basis"] = f"人工纠正：{old_v} -> {v}（{payload.note or '用户手动校准'}）"
                diff[k] = {"before": old_v, "after": v}
        known_vals = [d["score"] for d in dims.values() if d.get("score") is not None]
        sb["dimensions"] = dims
        sb["known_score"] = sum(known_vals)
        sb["coverage_count"] = len(known_vals)
        sb["max_known_score"] = len(known_vals) * 2
        sb["unknown_fields"] = [k for k, d in dims.items() if d.get("score") is None]
        rec.score_breakdown_json = json.dumps(sb, ensure_ascii=False)

    fb = RecommendationFeedback(
        project_id=project_id,
        recommendation_id=rec.id,
        action=payload.action,
        reject_reason=payload.reject_reason,
        note=payload.note,
        diff_json=json.dumps(diff, ensure_ascii=False),
    )
    db.add(fb)
    db.commit()
    db.refresh(rec)
    return {"ok": True, "feedback_id": fb.id, "status": rec.status, "diff": diff, "recommendation": _serialize_rec(rec)}


@router.get("/projects/{project_id}/dashboard")
def get_home_dashboard(
    project_id: str,
    account_id: str | None = None,
    db: Session = Depends(get_db),
):
    """
    Home page `/` aggregated snapshot:
    - Project & active account context
    - Today's decision cards (primary, backup, experiment, defer)
    - Initial 6-episode schedule, pending reviews, per-source status
    - Today's raw / dedup / usable counts, curated 6 clusters, kernel & to_shoot counts
    - Trend chart series with coverage annotations
    - STRICT OFFLINE RULE: when offline_mode=True, do NOT display live hot boards on home!
    - STRICT DEMO ISOLATION: real projects never include demo project data.
    """
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="项目不存在")

    accounts = db.query(Account).filter(Account.project_id == project_id).order_by(Account.created_at.asc()).all()
    active_acc = None
    if account_id:
        active_acc = next((a for a in accounts if a.id == account_id), None)
    if active_acc is None and accounts:
        active_acc = accounts[0]

    decision_bundle = None
    if active_acc:
        decision_bundle = generate_recommendations(
            db=db,
            project_id=project_id,
            account_id=active_acc.id,
            persist=False,
        )

    sources = ensure_default_sources(db)
    source_statuses = [
        {
            "id": s.id,
            "display_name": s.display_name,
            "platform": s.platform,
            "board_type": s.board_type,
            "last_success_at": s.last_success_at.isoformat() if s.last_success_at else None,
            "failure_count": s.failure_count,
            "last_failure_reason": s.last_failure_reason,
            "status": (
                "offline"
                if settings.offline_mode
                else ("failed" if s.failure_count > 0 else ("ready" if s.last_success_at else "idle"))
            ),
        }
        for s in sources
    ]

    # Today's fetch metrics (scoped to current project only)
    start_day = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    logs_today = (
        db.query(FetchLog)
        .filter(FetchLog.project_id == project_id, FetchLog.created_at >= start_day)
        .all()
    )
    raw_today = sum(log.raw_count or 0 for log in logs_today)
    dedup_today = sum(log.dedup_count or 0 for log in logs_today)
    usable_today = sum(log.usable_count or 0 for log in logs_today)

    # Curated 6 signals/clusters — hide live public hot boards when offline_mode=True!
    cluster_q = db.query(EventCluster).filter(EventCluster.project_id == project_id)
    if settings.offline_mode:
        # In offline mode, only show user's local/manual/example items, never live public hot boards
        live_cluster_ids = {
            r.cluster_id
            for r in db.query(RawSignalRecord)
            .filter(
                RawSignalRecord.project_id == project_id,
                RawSignalRecord.sample_source == "public_board",
            )
            .all()
            if r.cluster_id
        }
        clusters_all = [c for c in cluster_q.order_by(EventCluster.updated_at.desc()).limit(20).all() if c.id not in live_cluster_ids]
        curated_6 = clusters_all[:6]
    else:
        curated_6 = cluster_q.order_by(EventCluster.updated_at.desc()).limit(6).all()

    # Schedule & pending reviews
    columns = db.query(SeriesColumn).filter(SeriesColumn.project_id == project_id).order_by(SeriesColumn.created_at.desc()).limit(2).all()
    schedule_items = json.loads(columns[0].schedule_json or "[]") if columns else []

    pending_reviews = (
        db.query(PublishRecord)
        .filter(PublishRecord.project_id == project_id)
        .order_by(PublishRecord.publish_date.desc())
        .limit(5)
        .all()
    )

    # Trend series for chart (real observation snapshots with coverage annotations & drill-down samples)
    snaps = (
        db.query(ObservationSnapshot)
        .filter(ObservationSnapshot.project_id == project_id)
        .order_by(ObservationSnapshot.observed_at.asc())
        .limit(120)
        .all()
    )
    snap_sig_ids = list({s.signal_id for s in snaps if s.signal_id})
    sig_title_map: dict[str, str] = {}
    if snap_sig_ids:
        for sig_row in (
            db.query(RawSignalRecord)
            .filter(RawSignalRecord.project_id == project_id, RawSignalRecord.id.in_(snap_sig_ids))
            .all()
        ):
            sig_title_map[sig_row.id] = sig_row.raw_title

    trend_points: list[dict[str, Any]] = []
    by_bucket: dict[str, list[ObservationSnapshot]] = {}
    for sn in snaps:
        b = sn.observed_at.strftime("%m-%d %H:%M")
        by_bucket.setdefault(b, []).append(sn)
    prev_platforms: int | None = None
    for b, b_snaps in list(by_bucket.items())[-12:]:
        valid_pos = [s.relative_position for s in b_snaps if s.relative_position is not None]
        plats_cov = len({s.platform for s in b_snaps})
        if prev_platforms is None:
            cov_note = f"首轮采样（覆盖 {plats_cov} 个平台）"
        elif plats_cov > prev_platforms:
            cov_note = f"覆盖扩大 +{plats_cov - prev_platforms} 平台（共 {plats_cov} 个）"
        elif plats_cov < prev_platforms:
            cov_note = f"覆盖收缩 {plats_cov - prev_platforms} 平台（注意采样缺口）"
        else:
            cov_note = f"覆盖稳定（{plats_cov} 个平台）"
        prev_platforms = plats_cov
        trend_points.append(
            {
                "time": b,
                "snapshot_count": len(b_snaps),
                "avg_relative_pos": round(sum(valid_pos) / len(valid_pos), 3) if valid_pos else None,
                "platforms_covered": plats_cov,
                "coverage_annotation": cov_note,
                "sample_signal_ids": [s.signal_id for s in b_snaps[:8]],
                "samples": [
                    {
                        "signal_id": s.signal_id,
                        "title": sig_title_map.get(s.signal_id, s.signal_id),
                        "platform": s.platform,
                        "source_board": s.source_board,
                        "rank": s.rank,
                        "board_length": s.board_length,
                        "state": s.state,
                        "observed_at": s.observed_at.isoformat(),
                    }
                    for s in b_snaps[:8]
                ],
            }
        )

    return {
        "project": {
            "id": proj.id,
            "name": proj.name,
            "is_demo": proj.is_demo,
            "client_label": proj.client_label,
        },
        "offline_mode": settings.offline_mode,
        "active_account": (
            {
                "id": active_acc.id,
                "name": active_acc.name,
                "platform": active_acc.platform,
                "primary_goal": active_acc.primary_goal,
                "today_time_minutes": active_acc.today_time_minutes,
                "camera_privacy_limits": active_acc.camera_privacy_limits,
            }
            if active_acc
            else None
        ),
        "decision_bundle": decision_bundle,
        "schedule": schedule_items,
        "pending_reviews": [
            {
                "id": p.id,
                "actual_title": p.actual_title,
                "platform": p.platform,
                "primary_goal": p.primary_goal,
                "publish_date": p.publish_date.isoformat(),
            }
            for p in pending_reviews
        ],
        "source_statuses": source_statuses,
        "stats": {
            "raw_today": raw_today,
            "dedup_today": dedup_today,
            "usable_today": usable_today,
            "kernel_count": db.query(Kernel).filter(Kernel.project_id == project_id).count(),
            "asset_count": db.query(Asset).filter(Asset.project_id == project_id, Asset.revoked.is_(False)).count(),
            "to_shoot_count": db.query(KanbanItem)
            .filter(KanbanItem.project_id == project_id, KanbanItem.column_status == "to_shoot")
            .count(),
        },
        "curated_six": [
            {
                "id": c.id,
                "title": c.title,
                "platforms": json.loads(c.platforms_json or "[]"),
                "lifecycle": c.lifecycle,
                "trend_status": c.trend_status,
                "evidence_count": c.evidence_count,
                "is_example": c.is_example,
            }
            for c in curated_6
        ],
        "trend_chart": trend_points,
    }
