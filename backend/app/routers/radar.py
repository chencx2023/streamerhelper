from __future__ import annotations

import csv
import hashlib
import io
import json
from datetime import timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import settings
from app import db as app_db
from app.db import get_db
from app.models import (
    AudienceQuestion,
    BenchmarkSample,
    EventCluster,
    FetchLog,
    ObservationSnapshot,
    RawSignalRecord,
    SourceConfig,
    SupplyGapAudit,
    WatchSubscription,
    utcnow,
)
from app.schemas import AudienceQuestionCreate, BenchmarkCreate, ManualSignalIngest, UrlIngestRequest
from app.services.analyzer import (
    analyze_benchmarks,
    audit_supply_gap,
    evaluate_watch_subscriptions,
    ingest_audience_questions,
    reanalyze_cluster_with_llm,
)
from app.services.collectors import (
    COLLECTOR_REGISTRY,
    NormalizedSignalItem,
    build_colloquial_angles,
    build_hotspot_one_liner,
    clean_signal_excerpt,
    enrich_clusters_with_llm,
    ensure_default_sources,
    ingest_normalized_items,
    ingest_public_webpage,
    ingest_rss_url,
    is_celebrity_gossip_signal,
    run_source_scan,
)
from app.services.security import SSRFBlockedError
from app.services.tasks import create_or_get_job, emit_job_event, scan_idempotency_key

router = APIRouter(prefix="/api", tags=["radar"])


@router.get("/sources")
def list_sources(db: Session = Depends(get_db)):
    sources = ensure_default_sources(db)
    now = utcnow()
    out = []
    for s in sources:
        cache_age = (
            int((now - s.last_success_at.replace(tzinfo=timezone.utc)).total_seconds())
            if s.last_success_at
            else None
        )
        out.append(
            {
                "id": s.id,
                "display_name": s.display_name,
                "platform": s.platform,
                "board_type": s.board_type,
                "adapter_type": s.adapter_type,
                "capabilities": json.loads(s.capabilities_json or "[]"),
                "license_note": s.license_note,
                "auth_conditions": s.auth_conditions,
                "enabled": s.enabled,
                "rate_limit_seconds": s.rate_limit_seconds,
                "timeout_seconds": s.timeout_seconds,
                "last_success_at": s.last_success_at.isoformat() if s.last_success_at else None,
                "upstream_updated_at": s.upstream_updated_at.isoformat() if s.upstream_updated_at else None,
                "cache_age_seconds": cache_age,
                "failure_count": s.failure_count,
                "circuit_open": bool(s.circuit_open_until and s.circuit_open_until.replace(tzinfo=timezone.utc) > now),
                "last_failure_reason": s.last_failure_reason,
                "available_fields": json.loads(s.available_fields_json or "[]"),
                "offline_mode": settings.offline_mode,
            }
        )
    return out


class SourceConfigUpdate(BaseModel):
    enabled: bool | None = None
    rate_limit_seconds: float | None = None
    timeout_seconds: float | None = None
    reset_circuit: bool = False


@router.patch("/sources/{source_id}")
def update_source_config(source_id: str, payload: SourceConfigUpdate, db: Session = Depends(get_db)):
    ensure_default_sources(db)
    s = db.query(SourceConfig).filter(SourceConfig.id == source_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="数据源不存在")
    if payload.enabled is not None:
        s.enabled = payload.enabled
    if payload.rate_limit_seconds is not None:
        s.rate_limit_seconds = max(0.5, min(60.0, payload.rate_limit_seconds))
    if payload.timeout_seconds is not None:
        s.timeout_seconds = max(2.0, min(60.0, payload.timeout_seconds))
    if payload.reset_circuit:
        s.circuit_open_until = None
        s.failure_count = 0
        s.last_failure_reason = ""
    db.commit()
    db.refresh(s)
    now = utcnow()
    return {
        "id": s.id,
        "display_name": s.display_name,
        "enabled": s.enabled,
        "rate_limit_seconds": s.rate_limit_seconds,
        "timeout_seconds": s.timeout_seconds,
        "failure_count": s.failure_count,
        "circuit_open": bool(s.circuit_open_until and s.circuit_open_until.replace(tzinfo=timezone.utc) > now),
    }


class ScanRequest(BaseModel):
    source_ids: list[str] | None = None
    idempotency_key: str | None = None
    force_offline: bool = False
    force_refresh: bool = False


async def _run_scan_background(job_id: str, project_id: str, source_ids: list[str], force_offline: bool) -> None:
    db = app_db.SessionLocal()
    try:
        from app.models import JobTask

        job = db.query(JobTask).filter(JobTask.id == job_id).first()
        if not job or job.status == "cancelled":
            return
        job.status = "running"
        db.commit()
        emit_job_event(db, job_id, project_id, "stage", {"stage": "scan_started", "total_sources": len(source_ids)})

        results = []
        for idx, sid in enumerate(source_ids, start=1):
            db.refresh(job)
            if job.status == "cancelled":
                return
            res = await run_source_scan(db, project_id, sid, force_offline=force_offline)
            results.append(res)
            emit_job_event(
                db,
                job_id,
                project_id,
                "source_status",
                {"index": idx, "total": len(source_ids), **res},
            )

        emit_job_event(db, job_id, project_id, "done", {"results": results})
        job = db.query(JobTask).filter(JobTask.id == job_id).first()
        if job:
            job.status = "completed"
            job.result_json = json.dumps({"results": results}, ensure_ascii=False)
            job.updated_at = utcnow()
            db.commit()
    except Exception as exc:
        from app.models import JobTask

        db.rollback()
        err_msg = str(exc)[:300]
        emit_job_event(db, job_id, project_id, "error", {"error": err_msg})
        job = db.query(JobTask).filter(JobTask.id == job_id).first()
        if job:
            job.status = "failed"
            job.error_message = err_msg
            job.updated_at = utcnow()
            db.commit()
    finally:
        db.close()


@router.post("/projects/{project_id}/radar/scan")
async def trigger_radar_scan(
    project_id: str,
    payload: ScanRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    sources = ensure_default_sources(db)
    enabled_ids = [s.id for s in sources if s.enabled and s.id in COLLECTOR_REGISTRY]
    source_ids = payload.source_ids or (enabled_ids if enabled_ids else list(COLLECTOR_REGISTRY.keys()))
    if payload.idempotency_key:
        ikey = payload.idempotency_key
    elif payload.force_refresh:
        ikey = f"scan:{project_id}:manual:{int(utcnow().timestamp() * 1000)}"
    else:
        ikey = scan_idempotency_key(project_id, bucket_minutes=10)
    job, created = create_or_get_job(db, project_id, ikey, "scan")
    if created:
        background_tasks.add_task(_run_scan_background, job.id, project_id, source_ids, payload.force_offline)
    return {
        "job_id": job.id,
        "idempotency_key": job.idempotency_key,
        "status": job.status,
        "created_new": created,
        "stream_url": f"/api/projects/{project_id}/tasks/{job.id}/stream",
    }


def _parse_hot_comments_for_signal(s: RawSignalRecord) -> list[dict[str, object]]:
    try:
        parsed = json.loads(s.hot_comments_json or "[]")
        if isinstance(parsed, list) and parsed:
            return [c for c in parsed if isinstance(c, dict) and str(c.get("text") or "").strip()]
    except Exception:
        pass
    # Legacy fallback: parse "[高赞热评] (赞123) text | ..."
    raw = s.raw_excerpt or ""
    if "[高赞热评]" not in raw:
        return []
    tail = raw.split("[高赞热评]", 1)[1].strip()
    out: list[dict[str, object]] = []
    for part in tail.split(" | "):
        chunk = part.strip()
        if not chunk:
            continue
        likes = 0
        if chunk.startswith("(赞") and ")" in chunk:
            head, rest = chunk.split(")", 1)
            digits = "".join(ch for ch in head if ch.isdigit())
            likes = int(digits) if digits else 0
            chunk = rest.strip()
        if chunk:
            out.append({"text": chunk[:160], "likes": likes, "author": ""})
    return out[:5]


def _serialize_rich_signal(s: RawSignalRecord, boards: list[str] | None = None) -> dict[str, object]:
    hot_comments = _parse_hot_comments_for_signal(s)
    clean_body = clean_signal_excerpt(s.raw_excerpt or "")
    one_liner = (s.summary_one_liner or "").strip() or build_hotspot_one_liner(
        s.raw_title,
        s.raw_excerpt or "",
        s.platform,
        s.category_tag or "",
        hot_comments,
        s.author_id or "",
        s.metric_raw_text or "",
    )
    angles: list[dict[str, str]] = []
    try:
        parsed_angles = json.loads(s.angles_json or "[]")
        if isinstance(parsed_angles, list) and parsed_angles:
            angles = parsed_angles
    except Exception:
        angles = []
    if not angles:
        angles = build_colloquial_angles(
            s.raw_title, s.raw_excerpt or "", s.platform, hot_comments, s.category_tag or ""
        )
    is_gossip = is_celebrity_gossip_signal(s.raw_title, s.category_tag or "", s.raw_excerpt or "")
    return {
        "id": s.id,
        "platform": s.platform,
        "source_board": s.source_board,
        "boards": boards or [s.source_board],
        "aggregator_channel": s.aggregator_channel,
        "raw_id": s.raw_id,
        "raw_title": s.raw_title,
        "raw_excerpt": s.raw_excerpt or "",
        "clean_excerpt": clean_body,
        "cover_url": s.cover_url or "",
        "hot_comments": hot_comments,
        "summary_one_liner": one_liner,
        "low_follower_hit": bool(s.low_follower_hit),
        "engagement_ratio": s.engagement_ratio,
        "category_tag": s.category_tag or "",
        "angles": angles,
        "author_id": s.author_id or "",
        "rank": s.rank,
        "board_length": s.board_length,
        "relative_position": s.relative_position,
        "metric_name": s.metric_name,
        "metric_unit": s.metric_unit,
        "metric_value": s.metric_value,
        "metric_raw_text": s.metric_raw_text or "",
        "canonical_url": s.canonical_url or "",
        "observed_at": s.observed_at.isoformat(),
        "is_example": bool(s.is_example),
        "is_gossip": is_gossip,
        "cluster_id": s.cluster_id,
    }


def _signal_richness_score(s: RawSignalRecord) -> tuple[int, int, int, int, int]:
    """Higher tuple means richer signal preferred during cross-board deduplication."""
    comments = _parse_hot_comments_for_signal(s)
    board_priority = 2 if s.source_board in ("bilibili_popular", "bilibili_rank") else 1
    return (
        1 if comments else 0,
        1 if (s.cover_url or "").strip() else 0,
        board_priority,
        len(clean_signal_excerpt(s.raw_excerpt or "")),
        -(s.rank if s.rank is not None else 999),
    )


@router.get("/projects/{project_id}/radar/signals")
def list_rich_signals(
    project_id: str,
    platform: str | None = None,
    keyword: str | None = None,
    low_follower_only: bool = False,
    hide_gossip: bool = False,
    dedupe_cross_board: bool = True,
    include_examples: bool = False,
    balanced: bool = False,
    limit: int = Query(default=80, ge=1, le=200),
    db: Session = Depends(get_db),
):
    """
    Unified enriched hotspot feed:
    - Merges & deduplicates cross-board entries (e.g. bilibili_popular + bilibili_rank + bilibili_hot)
      so Bilibili yields >= 25~30 rich unique items with covers, excerpts, low-follower badges, and hot comments.
    - Supports 'low_follower_only' (素人/低粉爆款) and 'hide_gossip' filters.
    """
    base_q = db.query(RawSignalRecord).filter(RawSignalRecord.project_id == project_id)
    live_count = base_q.filter(RawSignalRecord.is_example.is_(False)).count()

    q = base_q
    if not include_examples and live_count > 0:
        q = q.filter(RawSignalRecord.is_example.is_(False))
    if platform and platform != "全部":
        q = q.filter(RawSignalRecord.platform == platform)
    if low_follower_only:
        q = q.filter(RawSignalRecord.low_follower_hit.is_(True))

    rows = q.order_by(RawSignalRecord.observed_at.desc(), RawSignalRecord.rank.asc()).limit(450).all()

    kw = (keyword or "").strip().lower()
    if kw:
        rows = [
            r
            for r in rows
            if kw in (r.raw_title or "").lower()
            or kw in (r.raw_excerpt or "").lower()
            or kw in (r.summary_one_liner or "").lower()
            or kw in (r.category_tag or "").lower()
            or kw in (r.platform or "").lower()
        ]

    if hide_gossip:
        rows = [r for r in rows if not is_celebrity_gossip_signal(r.raw_title, r.category_tag or "", r.raw_excerpt or "")]

    if dedupe_cross_board:
        by_key: dict[str, RawSignalRecord] = {}
        boards_map: dict[str, list[str]] = {}
        key_order: list[str] = []
        for r in rows:
            norm_title = "".join((r.raw_title or "").lower().split())[:48]
            # Bilibili popular & rank share bvid; hot shares normalized title
            key_id = f"{r.platform}::id::{r.raw_id}" if (r.raw_id and r.raw_id.startswith("BV")) else f"{r.platform}::t::{norm_title}"
            if key_id not in by_key:
                by_key[key_id] = r
                boards_map[key_id] = [r.source_board]
                key_order.append(key_id)
            else:
                if r.source_board not in boards_map[key_id]:
                    boards_map[key_id].append(r.source_board)
                prev = by_key[key_id]
                if _signal_richness_score(r) > _signal_richness_score(prev):
                    # Preserve low_follower_hit if either board detected it
                    if prev.low_follower_hit and not r.low_follower_hit:
                        r.low_follower_hit = True
                    by_key[key_id] = r
                elif r.low_follower_hit and not prev.low_follower_hit:
                    prev.low_follower_hit = True
        deduped = [(by_key[k], boards_map[k]) for k in key_order]
    else:
        deduped = [(r, [r.source_board]) for r in rows]

    # Sort within each bucket: prefer real non-example, then richness (cover/comments), then rank
    def _rank_key(pair: tuple[RawSignalRecord, list[str]]) -> tuple[int, int, int, int, int]:
        s = pair[0]
        has_comments = 1 if _parse_hot_comments_for_signal(s) else 0
        has_cover = 1 if (s.cover_url or "").strip() else 0
        has_body = 1 if len(clean_signal_excerpt(s.raw_excerpt or "")) >= 15 else 0
        return (
            0 if not s.is_example else 1,
            -(has_comments * 2 + has_cover + has_body),
            -(1 if s.low_follower_hit else 0),
            s.rank if s.rank is not None else 999,
            -int(s.observed_at.timestamp()),
        )

    deduped.sort(key=_rank_key)

    if balanced and (not platform or platform == "全部"):
        # Interleave across platforms so the homepage 3x2 strip shows multi-platform diversity
        buckets: dict[str, list[tuple[RawSignalRecord, list[str]]]] = {}
        for pair in deduped:
            buckets.setdefault(pair[0].platform, []).append(pair)
        plat_priority = ["B站", "抖音", "知乎", "百度", "微博", "澎湃热榜", "豆瓣"]
        ordered_plats = [p for p in plat_priority if p in buckets] + [p for p in buckets if p not in plat_priority]
        interleaved: list[tuple[RawSignalRecord, list[str]]] = []
        idx = 0
        while len(interleaved) < limit:
            added_any = False
            for p in ordered_plats:
                if idx < len(buckets[p]):
                    interleaved.append(buckets[p][idx])
                    added_any = True
                    if len(interleaved) >= limit:
                        break
            if not added_any:
                break
            idx += 1
        final_pairs = interleaved
    else:
        final_pairs = deduped[:limit]

    return [_serialize_rich_signal(s, boards=b) for s, b in final_pairs]


@router.get("/projects/{project_id}/radar/signals/{signal_id}")
def get_rich_signal_detail(project_id: str, signal_id: str, db: Session = Depends(get_db)):
    sig = (
        db.query(RawSignalRecord)
        .filter(RawSignalRecord.id == signal_id, RawSignalRecord.project_id == project_id)
        .first()
    )
    if not sig:
        raise HTTPException(status_code=404, detail="热点条目不存在或不属于当前项目")
    return _serialize_rich_signal(sig)


@router.get("/projects/{project_id}/radar/clusters")
def list_event_clusters(
    project_id: str,
    platform: str | None = None,
    lifecycle: str | None = None,
    evidence_strength: str | None = None,
    amateur_only: bool = False,
    hide_celebrity: bool = False,
    db: Session = Depends(get_db),
):
    q = db.query(EventCluster).filter(EventCluster.project_id == project_id)
    if lifecycle and lifecycle != "all":
        q = q.filter(EventCluster.lifecycle == lifecycle)
    if evidence_strength == "strong":
        q = q.filter(EventCluster.evidence_count >= 2)
    elif evidence_strength == "weak":
        q = q.filter(EventCluster.evidence_count <= 1)
    if amateur_only:
        q = q.filter(EventCluster.amateur_friendly.is_(True))
    if hide_celebrity:
        q = q.filter(EventCluster.celebrity_downweighted.is_(False))
    rows = q.order_by(EventCluster.updated_at.desc()).limit(100).all()

    out = []
    for cl in rows:
        plats = json.loads(cl.platforms_json or "[]")
        if platform and platform != "全部" and platform not in plats:
            continue
        sigs = db.query(RawSignalRecord).filter(RawSignalRecord.cluster_id == cl.id).all()
        out.append(
            {
                "id": cl.id,
                "title": cl.title,
                "entities": json.loads(cl.entities_json or "[]"),
                "platforms": plats,
                "propagation_trail": json.loads(cl.propagation_trail_json or "[]"),
                "lifecycle": cl.lifecycle,
                "trend_status": cl.trend_status,
                "evidence_count": cl.evidence_count,
                "snapshot_count": cl.snapshot_count,
                "amateur_friendly": cl.amateur_friendly,
                "celebrity_downweighted": cl.celebrity_downweighted,
                "manual_locked": cl.manual_locked,
                "is_example": cl.is_example,
                "l1": json.loads(cl.l1_json or "{}"),
                "l2": json.loads(cl.l2_json or "{}"),
                "l3": json.loads(cl.l3_json or "{}"),
                "counterexamples": json.loads(cl.counterexamples_json or "[]"),
                "unknowns": json.loads(cl.unknowns_json or "[]"),
                "signals": [_serialize_rich_signal(s) for s in sigs],
                "updated_at": cl.updated_at.isoformat(),
            }
        )
    return out


def _recompute_cluster_aggregates(db: Session, project_id: str, cl: EventCluster) -> None:
    sigs = (
        db.query(RawSignalRecord)
        .filter(RawSignalRecord.cluster_id == cl.id, RawSignalRecord.project_id == project_id)
        .all()
    )
    cl.evidence_count = len({(s.platform, s.source_board, s.raw_id) for s in sigs})
    cl.platforms_json = json.dumps(sorted({s.platform for s in sigs}), ensure_ascii=False)
    sig_ids = [s.id for s in sigs]
    cl.snapshot_count = (
        db.query(ObservationSnapshot)
        .filter(ObservationSnapshot.project_id == project_id, ObservationSnapshot.signal_id.in_(sig_ids))
        .count()
        if sig_ids
        else 0
    )


class MergeClustersRequest(BaseModel):
    source_cluster_id: str
    target_cluster_id: str


@router.post("/projects/{project_id}/radar/clusters/merge")
def merge_clusters(project_id: str, payload: MergeClustersRequest, db: Session = Depends(get_db)):
    src = db.query(EventCluster).filter(EventCluster.id == payload.source_cluster_id, EventCluster.project_id == project_id).first()
    dst = db.query(EventCluster).filter(EventCluster.id == payload.target_cluster_id, EventCluster.project_id == project_id).first()
    if not src or not dst or src.id == dst.id:
        raise HTTPException(status_code=404, detail="待合并事件簇不存在")
    moved_sigs = (
        db.query(RawSignalRecord)
        .filter(RawSignalRecord.cluster_id == src.id, RawSignalRecord.project_id == project_id)
        .all()
    )
    moved_ids = [s.id for s in moved_sigs]
    for s in moved_sigs:
        s.cluster_id = dst.id
    db.flush()

    # Save undo snapshot in propagation_trail_json so merge can be undone
    trail = json.loads(dst.propagation_trail_json or "[]")
    trail.append(
        {
            "kind": "manual_merge",
            "merged_at": utcnow().isoformat(),
            "source_title": src.title,
            "moved_signal_ids": moved_ids,
        }
    )
    dst.propagation_trail_json = json.dumps(trail, ensure_ascii=False)
    dst.manual_locked = True
    _recompute_cluster_aggregates(db, project_id, dst)
    db.delete(src)
    db.commit()
    return {
        "merged_into": dst.id,
        "manual_locked": True,
        "evidence_count": dst.evidence_count,
        "platforms": json.loads(dst.platforms_json or "[]"),
        "moved_signal_ids": moved_ids,
    }


class SplitClusterRequest(BaseModel):
    signal_ids: list[str]
    new_title: str | None = None


@router.post("/projects/{project_id}/radar/clusters/{cluster_id}/split")
def split_cluster(project_id: str, cluster_id: str, payload: SplitClusterRequest, db: Session = Depends(get_db)):
    """Manually split selected signals out of an EventCluster into a new manual_locked EventCluster."""
    cl = db.query(EventCluster).filter(EventCluster.id == cluster_id, EventCluster.project_id == project_id).first()
    if not cl:
        raise HTTPException(status_code=404, detail="事件簇不存在或不属于当前项目")
    if not payload.signal_ids:
        raise HTTPException(status_code=400, detail="请至少选择一条待拆分线索")

    all_cluster_sigs = (
        db.query(RawSignalRecord)
        .filter(RawSignalRecord.project_id == project_id, RawSignalRecord.cluster_id == cl.id)
        .all()
    )
    sigs = [s for s in all_cluster_sigs if s.id in set(payload.signal_ids)]
    if not sigs:
        raise HTTPException(status_code=404, detail="未找到属于该事件簇的目标线索")
    if len(sigs) >= len(all_cluster_sigs):
        raise HTTPException(status_code=400, detail="不能拆出全部线索，原事件簇至少需保留 1 条线索")

    new_title = (payload.new_title or "").strip() or sigs[0].raw_title
    new_cl = EventCluster(
        project_id=project_id,
        title=new_title,
        entities_json=cl.entities_json,
        platforms_json=json.dumps(sorted({s.platform for s in sigs}), ensure_ascii=False),
        propagation_trail_json=json.dumps(
            [{"kind": "manual_split", "from_cluster_id": cl.id, "split_at": utcnow().isoformat()}],
            ensure_ascii=False,
        ),
        lifecycle=cl.lifecycle,
        trend_status="unknown",
        evidence_count=len(sigs),
        snapshot_count=len(sigs),
        amateur_friendly=cl.amateur_friendly,
        celebrity_downweighted=cl.celebrity_downweighted,
        manual_locked=True,
        is_example=cl.is_example,
        l1_json=cl.l1_json,
        l2_json=cl.l2_json,
        l3_json=cl.l3_json,
        counterexamples_json=cl.counterexamples_json,
        unknowns_json=cl.unknowns_json,
    )
    db.add(new_cl)
    db.flush()
    for s in sigs:
        s.cluster_id = new_cl.id
    db.flush()
    cl.manual_locked = True
    _recompute_cluster_aggregates(db, project_id, new_cl)
    _recompute_cluster_aggregates(db, project_id, cl)
    db.commit()
    return {
        "new_cluster_id": new_cl.id,
        "title": new_cl.title,
        "remaining_evidence_count": cl.evidence_count,
        "remaining_platforms": json.loads(cl.platforms_json or "[]"),
    }


@router.post("/projects/{project_id}/radar/clusters/{cluster_id}/merge/undo")
def undo_cluster_merge(project_id: str, cluster_id: str, db: Session = Depends(get_db)):
    """Undo the most recent manual merge on this cluster, restoring moved signals to a separate cluster."""
    cl = db.query(EventCluster).filter(EventCluster.id == cluster_id, EventCluster.project_id == project_id).first()
    if not cl:
        raise HTTPException(status_code=404, detail="事件簇不存在或不属于当前项目")
    trail = json.loads(cl.propagation_trail_json or "[]")
    merge_idx = next((i for i in range(len(trail) - 1, -1, -1) if isinstance(trail[i], dict) and trail[i].get("kind") == "manual_merge"), None)
    if merge_idx is None:
        raise HTTPException(status_code=400, detail="该事件簇没有可撤销的人工合并记录")
    rec = trail.pop(merge_idx)
    moved_ids = rec.get("moved_signal_ids") or []
    sigs = (
        db.query(RawSignalRecord)
        .filter(
            RawSignalRecord.project_id == project_id,
            RawSignalRecord.cluster_id == cl.id,
            RawSignalRecord.id.in_(moved_ids),
        )
        .all()
    )
    restored = EventCluster(
        project_id=project_id,
        title=rec.get("source_title") or (sigs[0].raw_title if sigs else "已撤销合并事件簇"),
        entities_json=cl.entities_json,
        platforms_json=json.dumps(sorted({s.platform for s in sigs}), ensure_ascii=False),
        propagation_trail_json="[]",
        lifecycle=cl.lifecycle,
        trend_status="unknown",
        evidence_count=len(sigs),
        snapshot_count=len(sigs),
        manual_locked=True,
        is_example=cl.is_example,
        l1_json=cl.l1_json,
        l2_json=cl.l2_json,
        l3_json=cl.l3_json,
        counterexamples_json=cl.counterexamples_json,
        unknowns_json=cl.unknowns_json,
    )
    db.add(restored)
    db.flush()
    for s in sigs:
        s.cluster_id = restored.id
    db.flush()
    cl.propagation_trail_json = json.dumps(trail, ensure_ascii=False)
    _recompute_cluster_aggregates(db, project_id, restored)
    _recompute_cluster_aggregates(db, project_id, cl)
    db.commit()
    return {
        "undone": True,
        "restored_cluster_id": restored.id,
        "restored_signals": len(sigs),
        "remaining_platforms": json.loads(cl.platforms_json or "[]"),
    }


@router.patch("/projects/{project_id}/radar/clusters/{cluster_id}/restore-weight")
def restore_celebrity_weight(project_id: str, cluster_id: str, db: Session = Depends(get_db)):
    cl = db.query(EventCluster).filter(EventCluster.id == cluster_id, EventCluster.project_id == project_id).first()
    if not cl:
        raise HTTPException(status_code=404, detail="事件簇不存在")
    cl.celebrity_downweighted = False
    cl.manual_locked = True
    db.commit()
    return {"id": cl.id, "celebrity_downweighted": False, "manual_locked": True}


@router.post("/projects/{project_id}/radar/clusters/{cluster_id}/reanalyze")
async def reanalyze_cluster_endpoint(project_id: str, cluster_id: str, db: Session = Depends(get_db)):
    cl = db.query(EventCluster).filter(EventCluster.id == cluster_id, EventCluster.project_id == project_id).first()
    if not cl:
        raise HTTPException(status_code=404, detail="事件簇不存在或不属于当前项目")
    return await reanalyze_cluster_with_llm(db, project_id, cl)


@router.get("/projects/{project_id}/radar/signals/{signal_id}/snapshots")
def get_signal_snapshots(project_id: str, signal_id: str, db: Session = Depends(get_db)):
    sig = db.query(RawSignalRecord).filter(RawSignalRecord.id == signal_id, RawSignalRecord.project_id == project_id).first()
    if not sig:
        raise HTTPException(status_code=404, detail="线索不存在或不属于当前项目")
    snaps = (
        db.query(ObservationSnapshot)
        .filter(ObservationSnapshot.signal_id == sig.id, ObservationSnapshot.project_id == project_id)
        .order_by(ObservationSnapshot.observed_at.asc())
        .all()
    )
    return {
        "signal_id": sig.id,
        "title": sig.raw_title,
        "platform": sig.platform,
        "source_board": sig.source_board,
        "snapshots": [
            {
                "id": s.id,
                "observed_at": s.observed_at.isoformat(),
                "rank": s.rank,
                "board_length": s.board_length,
                "relative_position": s.relative_position,
                "metric_name": s.metric_name,
                "metric_value": s.metric_value,
                "state": s.state,
                "aggregator_channel": s.aggregator_channel,
            }
            for s in snaps
        ],
    }


@router.post("/projects/{project_id}/radar/ingest/manual")
async def ingest_manual_signal(project_id: str, payload: ManualSignalIngest, db: Session = Depends(get_db)):
    digest = hashlib.sha256(f"{payload.title.strip()}|{payload.content.strip()}".encode("utf-8")).hexdigest()[:16]
    item = NormalizedSignalItem(
        platform=payload.platform,
        source_board=payload.source_board,
        aggregator_channel="manual_paste",
        raw_id=f"manual_{digest}",
        raw_title=payload.title.strip(),
        raw_excerpt=payload.content.strip()[:500],
        canonical_url=payload.canonical_url.strip(),
        author_id=payload.author_id.strip(),
        upstream_updated_at=utcnow(),
        sample_source=payload.sample_source,
        license_scope=payload.license_scope,
        is_example=payload.is_example,
    )
    stats = ingest_normalized_items(db, project_id, [item])
    if not payload.is_example:
        await enrich_clusters_with_llm(db, project_id, stats.get("new_cluster_ids") or [], max_items=1)
    return {"ok": True, **stats}


@router.post("/projects/{project_id}/radar/ingest/url")
async def ingest_url_endpoint(project_id: str, payload: UrlIngestRequest, db: Session = Depends(get_db)):
    try:
        return await ingest_public_webpage(db, project_id, payload.url, platform=payload.platform)
    except SSRFBlockedError as exc:
        raise HTTPException(status_code=400, detail=f"安全策略拦截：{exc}（若无法读取，请改用手动粘贴正文）") from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"网页抓取失败：{exc}（请改用手动粘贴正文）") from exc


@router.post("/projects/{project_id}/radar/ingest/rss")
async def ingest_rss_endpoint(project_id: str, payload: UrlIngestRequest, db: Session = Depends(get_db)):
    try:
        return await ingest_rss_url(db, project_id, payload.url)
    except SSRFBlockedError as exc:
        raise HTTPException(status_code=400, detail=f"安全策略拦截：{exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"RSS 解析失败：{exc}") from exc


class BatchSignalsImport(BaseModel):
    format: str = "json"  # json / csv
    content: str


@router.post("/projects/{project_id}/radar/ingest/batch")
async def ingest_batch_signals(project_id: str, payload: BatchSignalsImport, db: Session = Depends(get_db)):
    items: list[NormalizedSignalItem] = []
    now = utcnow()
    raw_content = payload.content.lstrip("\ufeff").strip()
    if not raw_content:
        raise HTTPException(status_code=400, detail="导入内容不能为空")
    if payload.format == "csv":
        reader = csv.DictReader(io.StringIO(raw_content))
        for idx, row in enumerate(reader, start=1):
            t = (row.get("title") or row.get("标题") or "").strip()
            if not t:
                continue
            items.append(
                NormalizedSignalItem(
                    platform=(row.get("platform") or row.get("平台") or "批量导入").strip(),
                    source_board=(row.get("source_board") or "csv_import").strip(),
                    aggregator_channel="csv_import",
                    raw_id=str(row.get("id") or f"csv_{idx}_{t[:12]}"),
                    raw_title=t,
                    raw_excerpt=(row.get("excerpt") or row.get("正文") or "").strip()[:400],
                    canonical_url=(row.get("url") or "").strip(),
                    upstream_updated_at=now,
                    sample_source="csv_import",
                    license_scope="user_owned",
                )
            )
    else:
        try:
            data = json.loads(raw_content)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail=f"JSON 格式错误：{exc.msg}（第 {exc.lineno} 行）") from exc
        if not isinstance(data, list):
            raise HTTPException(status_code=400, detail="JSON 导入必须为对象数组，如 [{\"title\": \"...\"}]")
        for idx, row in enumerate(data, start=1):
            if not isinstance(row, dict):
                raise HTTPException(status_code=400, detail=f"JSON 第 {idx} 项必须为对象，不能是纯字符串或数字")
            t = str(row.get("title") or "").strip()
            if not t:
                continue
            items.append(
                NormalizedSignalItem(
                    platform=str(row.get("platform") or "JSON导入"),
                    source_board=str(row.get("source_board") or "json_import"),
                    aggregator_channel="json_import",
                    raw_id=str(row.get("raw_id") or row.get("id") or f"json_{idx}_{t[:12]}"),
                    raw_title=t,
                    raw_excerpt=str(row.get("excerpt") or row.get("content") or "")[:400],
                    canonical_url=str(row.get("url") or ""),
                    upstream_updated_at=now,
                    sample_source="json_import",
                    license_scope="user_owned",
                )
            )
    if not items:
        raise HTTPException(status_code=400, detail="未解析到包含有效标题（title/标题）的线索行")
    stats = ingest_normalized_items(db, project_id, items, observed_at=now)
    await enrich_clusters_with_llm(db, project_id, stats.get("new_cluster_ids") or [], max_items=3)
    return {"ok": True, **stats}


# ---- 观众问题、垂类样本、供给缺口与订阅 ----


@router.get("/projects/{project_id}/radar/questions")
def list_questions(project_id: str, db: Session = Depends(get_db)):
    rows = (
        db.query(AudienceQuestion)
        .filter(AudienceQuestion.project_id == project_id)
        .order_by(AudienceQuestion.hit_count.desc(), AudienceQuestion.created_at.desc())
        .all()
    )
    return [
        {
            "id": q.id,
            "question_text": q.question_text,
            "source_type": q.source_type,
            "source_scope": q.source_scope,
            "author_ref": q.author_ref,
            "platform": q.platform,
            "cluster_topic": q.cluster_topic,
            "hit_count": q.hit_count,
            "total_sample_size": q.total_sample_size,
            "dedup_method": q.dedup_method,
            "comment_analysis_warning": (
                "仅来源于标题，未分析评论区" if q.source_type == "title_only" else ""
            ),
            "created_at": q.created_at.isoformat(),
        }
        for q in rows
    ]


@router.post("/projects/{project_id}/radar/questions")
def add_questions(project_id: str, items: list[AudienceQuestionCreate], db: Session = Depends(get_db)):
    return ingest_audience_questions(db, project_id, [i.model_dump() for i in items])


@router.get("/projects/{project_id}/radar/benchmarks")
def list_benchmarks(project_id: str, author_handle: str | None = None, db: Session = Depends(get_db)):
    return analyze_benchmarks(db, project_id, author_handle=author_handle)


@router.post("/projects/{project_id}/radar/benchmarks")
def add_benchmark(project_id: str, payload: BenchmarkCreate, db: Session = Depends(get_db)):
    b = BenchmarkSample(project_id=project_id, **payload.model_dump())
    db.add(b)
    db.commit()
    db.refresh(b)
    return {"id": b.id, "title": b.title}


class SupplyAuditRequest(BaseModel):
    keyword: str
    platform: str = "全平台"
    window_days: int = 30


@router.post("/projects/{project_id}/radar/supply-audit")
def run_supply_audit(project_id: str, payload: SupplyAuditRequest, db: Session = Depends(get_db)):
    a = audit_supply_gap(db, project_id, payload.keyword, payload.platform, payload.window_days)
    return {
        "id": a.id,
        "keyword": a.keyword,
        "platform": a.platform,
        "total_sampled": a.total_sampled,
        "verifiable_answer_count": a.verifiable_answer_count,
        "anxiety_or_vague_count": a.anxiety_or_vague_count,
        "unjudgeable_count": a.unjudgeable_count,
        "competition_level": a.competition_level,
        "sampling_bias_note": a.sampling_bias_note,
        "summary": a.summary,
    }


@router.get("/projects/{project_id}/radar/supply-audits")
def list_supply_audits(project_id: str, db: Session = Depends(get_db)):
    rows = db.query(SupplyGapAudit).filter(SupplyGapAudit.project_id == project_id).order_by(SupplyGapAudit.created_at.desc()).all()
    return [
        {
            "id": a.id,
            "keyword": a.keyword,
            "platform": a.platform,
            "total_sampled": a.total_sampled,
            "verifiable_answer_count": a.verifiable_answer_count,
            "anxiety_or_vague_count": a.anxiety_or_vague_count,
            "unjudgeable_count": a.unjudgeable_count,
            "competition_level": a.competition_level,
            "sampling_bias_note": a.sampling_bias_note,
            "summary": a.summary,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]


class SubscriptionCreate(BaseModel):
    name: str
    problem_keyword: str
    platform: str = "全平台"
    format_id: str | None = None
    min_independent_authors: int = 2
    min_baseline_multiplier: float = 1.5
    prepped_asset_ids: list[str] = []
    pending_evidence_slots: list[str] = []
    scratch_minutes: int = 120
    reuse_minutes: int = 25


@router.get("/projects/{project_id}/radar/subscriptions")
def list_subscriptions(project_id: str, db: Session = Depends(get_db)):
    return evaluate_watch_subscriptions(db, project_id)


@router.post("/projects/{project_id}/radar/subscriptions")
def create_subscription(project_id: str, payload: SubscriptionCreate, db: Session = Depends(get_db)):
    sub = WatchSubscription(
        project_id=project_id,
        name=payload.name.strip(),
        problem_keyword=payload.problem_keyword.strip(),
        platform=payload.platform,
        format_id=payload.format_id,
        min_independent_authors=payload.min_independent_authors,
        min_baseline_multiplier=payload.min_baseline_multiplier,
        prepped_asset_ids_json=json.dumps(payload.prepped_asset_ids, ensure_ascii=False),
        pending_evidence_slots_json=json.dumps(payload.pending_evidence_slots, ensure_ascii=False),
        scratch_minutes=payload.scratch_minutes,
        reuse_minutes=payload.reuse_minutes,
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return {"id": sub.id, "name": sub.name}


@router.get("/projects/{project_id}/radar/fetch-logs")
def list_fetch_logs(project_id: str, db: Session = Depends(get_db)):
    rows = (
        db.query(FetchLog)
        .filter(FetchLog.project_id == project_id)
        .order_by(FetchLog.created_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": r.id,
            "source_id": r.source_id,
            "status": r.status,
            "raw_count": r.raw_count,
            "dedup_count": r.dedup_count,
            "usable_count": r.usable_count,
            "error_message": r.error_message,
            "duration_ms": r.duration_ms,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
