from __future__ import annotations

import csv
import io
import json

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import (
    Account,
    CanvasGraph,
    DraftVersion,
    KanbanItem,
    MetricSnapshot,
    ProductionDraft,
    PublishRecord,
    Recommendation,
    utcnow,
)
from app.schemas import KanbanCreate, KanbanMove, KanbanUpdate, MetricSnapshotCreate, PublishRecordCreate
from app.services.kanban import (
    compare_publish_records,
    compute_eval_dashboard,
    compute_funnel_diagnosis,
    compute_snapshot_metrics,
    create_next_canvas_from_review,
    create_next_round_task_from_review,
    freeze_persona_snapshot,
    generate_review_diagnosis,
)

router = APIRouter(prefix="/api", tags=["kanban"])


@router.get("/projects/{project_id}/kanban")
def list_kanban_items(project_id: str, db: Session = Depends(get_db)):
    rows = (
        db.query(KanbanItem)
        .filter(KanbanItem.project_id == project_id)
        .order_by(KanbanItem.position.asc(), KanbanItem.created_at.desc())
        .all()
    )
    return [
        {
            "id": k.id,
            "project_id": k.project_id,
            "account_id": k.account_id,
            "recommendation_id": k.recommendation_id,
            "draft_id": k.draft_id,
            "canvas_graph_id": k.canvas_graph_id,
            "parent_kanban_id": k.parent_kanban_id,
            "title": k.title,
            "column_status": k.column_status,
            "position": k.position,
            "platform": k.platform,
            "cover_color": k.cover_color,
            "primary_goal": k.primary_goal,
            "hypothesis": k.hypothesis,
            "control_reference": k.control_reference,
            "changed_variable": k.changed_variable,
            "scheduled_date": k.scheduled_date,
            "notes": k.notes,
            "publish_count": db.query(PublishRecord).filter(PublishRecord.kanban_item_id == k.id).count(),
            "created_at": k.created_at.isoformat(),
            "updated_at": k.updated_at.isoformat(),
        }
        for k in rows
    ]


@router.post("/projects/{project_id}/kanban")
def create_kanban_item(project_id: str, payload: KanbanCreate, db: Session = Depends(get_db)):
    acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账号不存在或不属于当前项目")
    if payload.recommendation_id:
        if not db.query(Recommendation).filter(Recommendation.id == payload.recommendation_id, Recommendation.project_id == project_id).first():
            raise HTTPException(status_code=404, detail="关联推荐不存在或不属于当前项目")
    if payload.draft_id:
        if not db.query(ProductionDraft).filter(ProductionDraft.id == payload.draft_id, ProductionDraft.project_id == project_id).first():
            raise HTTPException(status_code=404, detail="关联草稿不存在或不属于当前项目")
    if payload.canvas_graph_id:
        if not db.query(CanvasGraph).filter(CanvasGraph.id == payload.canvas_graph_id, CanvasGraph.project_id == project_id).first():
            raise HTTPException(status_code=404, detail="关联画布不存在或不属于当前项目")
    if payload.parent_kanban_id:
        if not db.query(KanbanItem).filter(KanbanItem.id == payload.parent_kanban_id, KanbanItem.project_id == project_id).first():
            raise HTTPException(status_code=404, detail="父级看板任务不存在或不属于当前项目")
    k = KanbanItem(project_id=project_id, **payload.model_dump())
    db.add(k)
    db.commit()
    db.refresh(k)
    return {"id": k.id, "title": k.title, "column_status": k.column_status}


@router.patch("/projects/{project_id}/kanban/{item_id}/move")
def move_kanban_item(project_id: str, item_id: str, payload: KanbanMove, db: Session = Depends(get_db)):
    k = db.query(KanbanItem).filter(KanbanItem.id == item_id, KanbanItem.project_id == project_id).first()
    if not k:
        raise HTTPException(status_code=404, detail="看板卡片不存在或不属于当前项目")
    k.column_status = payload.column_status
    k.position = payload.position
    k.updated_at = utcnow()
    db.commit()
    return {"id": k.id, "column_status": k.column_status, "position": k.position}


@router.patch("/projects/{project_id}/kanban/{item_id}")
def update_kanban_item(project_id: str, item_id: str, payload: KanbanUpdate, db: Session = Depends(get_db)):
    k = db.query(KanbanItem).filter(KanbanItem.id == item_id, KanbanItem.project_id == project_id).first()
    if not k:
        raise HTTPException(status_code=404, detail="日历卡片不存在或不属于当前项目")
    updates = payload.model_dump(exclude_unset=True)
    if "canvas_graph_id" in updates and updates["canvas_graph_id"]:
        if not db.query(CanvasGraph).filter(CanvasGraph.id == updates["canvas_graph_id"], CanvasGraph.project_id == project_id).first():
            raise HTTPException(status_code=404, detail="关联画布不存在或不属于当前项目")
    for field_name, value in updates.items():
        setattr(k, field_name, value)
    k.updated_at = utcnow()
    db.commit()
    db.refresh(k)
    return {
        "id": k.id,
        "title": k.title,
        "column_status": k.column_status,
        "platform": k.platform,
        "cover_color": k.cover_color,
        "scheduled_date": k.scheduled_date,
        "canvas_graph_id": k.canvas_graph_id,
        "notes": k.notes,
    }


class CalendarFromCanvasRequest(BaseModel):
    account_id: str | None = None
    column_status: Literal["idea", "to_shoot", "in_production", "published_review"] = "to_shoot"
    scheduled_date: str = ""
    cover_color: str = ""
    notes: str = ""


@router.post("/projects/{project_id}/kanban/from-canvas/{graph_id}")
def add_canvas_to_calendar(
    project_id: str,
    graph_id: str,
    payload: CalendarFromCanvasRequest,
    db: Session = Depends(get_db),
):
    """One-click '加入发布计划' from a Canvas graph into the Release Calendar."""
    graph = db.query(CanvasGraph).filter(CanvasGraph.id == graph_id, CanvasGraph.project_id == project_id).first()
    if not graph:
        raise HTTPException(status_code=404, detail="画布不存在或不属于当前项目")

    account_id = payload.account_id or graph.account_id
    if not account_id:
        first_acc = (
            db.query(Account)
            .filter(Account.project_id == project_id)
            .order_by(Account.created_at.asc())
            .first()
        )
        if not first_acc:
            raise HTTPException(status_code=400, detail="当前项目尚无账号，无法加入发布计划")
        account_id = first_acc.id
    else:
        acc = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
        if not acc:
            raise HTTPException(status_code=404, detail="指定账号不属于当前项目")

    plat_map = {"douyin": "抖音", "xiaohongshu": "小红书", "bilibili": "B站"}
    plat_cn = plat_map.get((graph.platform or "").lower(), graph.platform or "抖音")
    default_color = "violet" if plat_cn == "抖音" else "rose" if plat_cn == "小红书" else "sky"

    existing = (
        db.query(KanbanItem)
        .filter(KanbanItem.project_id == project_id, KanbanItem.canvas_graph_id == graph.id)
        .first()
    )
    if existing:
        existing.title = graph.title
        existing.platform = plat_cn
        if payload.scheduled_date:
            existing.scheduled_date = payload.scheduled_date
        if payload.cover_color:
            existing.cover_color = payload.cover_color
        if payload.notes:
            existing.notes = payload.notes
        if payload.column_status and existing.column_status != "published_review":
            existing.column_status = payload.column_status
        existing.updated_at = utcnow()
        db.commit()
        db.refresh(existing)
        return {
            "id": existing.id,
            "title": existing.title,
            "platform": existing.platform,
            "column_status": existing.column_status,
            "scheduled_date": existing.scheduled_date,
            "canvas_graph_id": existing.canvas_graph_id,
            "cover_color": existing.cover_color,
            "already_existed": True,
        }

    item = KanbanItem(
        project_id=project_id,
        account_id=account_id,
        canvas_graph_id=graph.id,
        title=graph.title,
        column_status=payload.column_status,
        platform=plat_cn,
        cover_color=payload.cover_color or default_color,
        scheduled_date=payload.scheduled_date or utcnow().strftime("%Y-%m-%d"),
        notes=payload.notes or "由自由画布一键加入发布计划",
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return {
        "id": item.id,
        "title": item.title,
        "platform": item.platform,
        "column_status": item.column_status,
        "scheduled_date": item.scheduled_date,
        "canvas_graph_id": item.canvas_graph_id,
        "cover_color": item.cover_color,
        "already_existed": False,
    }


class QuickPublishMetricsRequest(BaseModel):
    window_label: Literal["24h", "72h", "7d", "30d"] = "72h"
    impressions: int | None = Field(default=None, ge=0)
    views: int | None = Field(default=None, ge=0)
    likes: int | None = Field(default=None, ge=0)
    comments: int | None = Field(default=None, ge=0)
    completion_rate: float | None = Field(default=None, ge=0.0, le=100.0)
    retention_3s_rate: float | None = Field(default=None, ge=0.0, le=100.0)
    new_followers: int | None = Field(default=None, ge=0)
    saves: int | None = Field(default=None, ge=0)
    actual_title: str | None = None
    platform: str | None = None


@router.post("/projects/{project_id}/kanban/{item_id}/quick-publish")
def quick_publish_and_record_metrics(
    project_id: str,
    item_id: str,
    payload: QuickPublishMetricsRequest,
    db: Session = Depends(get_db),
):
    """Streamlined calendar publish + 4-layer funnel metric save with automatic immutable persona snapshot."""
    k = db.query(KanbanItem).filter(KanbanItem.id == item_id, KanbanItem.project_id == project_id).first()
    if not k:
        raise HTTPException(status_code=404, detail="日历卡片不存在或不属于当前项目")

    pub = (
        db.query(PublishRecord)
        .filter(PublishRecord.project_id == project_id, PublishRecord.kanban_item_id == k.id)
        .order_by(PublishRecord.publish_date.desc())
        .first()
    )
    if not pub:
        acc = db.query(Account).filter(Account.id == k.account_id, Account.project_id == project_id).first()
        if not acc:
            acc = db.query(Account).filter(Account.project_id == project_id).first()
        if not acc:
            raise HTTPException(status_code=400, detail="当前项目尚无可用账号")
        frozen = freeze_persona_snapshot(acc)
        pub = PublishRecord(
            project_id=project_id,
            account_id=acc.id,
            kanban_item_id=k.id,
            recommendation_id=k.recommendation_id,
            publish_date=utcnow(),
            platform=(payload.platform or k.platform or "抖音"),
            format_type="自由画布实拍",
            actual_title=(payload.actual_title or k.title).strip()[:240],
            hypothesis=k.hypothesis or "",
            primary_goal=k.primary_goal or "followers",
            attribution_scope="per_video",
            persona_snapshot_json=json.dumps(frozen, ensure_ascii=False),
        )
        db.add(pub)
        db.flush()

    k.column_status = "published_review"
    if not k.scheduled_date:
        k.scheduled_date = utcnow().strftime("%Y-%m-%d")
    k.updated_at = utcnow()

    snap = (
        db.query(MetricSnapshot)
        .filter(MetricSnapshot.publish_record_id == pub.id, MetricSnapshot.window_label == payload.window_label)
        .first()
    )
    if snap:
        snap.impressions = payload.impressions
        snap.views = payload.views
        snap.likes = payload.likes
        snap.comments = payload.comments
        snap.valid_discussions = payload.comments
        snap.completion_rate = payload.completion_rate
        snap.retention_3s_rate = payload.retention_3s_rate
        snap.new_followers = payload.new_followers
        snap.saves = payload.saves
        snap.is_window_complete = True
        snap.recorded_at = utcnow()
        snap.source_note = "发布日历快速复盘录入"
    else:
        snap = MetricSnapshot(
            project_id=project_id,
            publish_record_id=pub.id,
            window_label=payload.window_label,
            is_window_complete=True,
            impressions=payload.impressions,
            views=payload.views,
            likes=payload.likes,
            comments=payload.comments,
            valid_discussions=payload.comments,
            completion_rate=payload.completion_rate,
            retention_3s_rate=payload.retention_3s_rate,
            new_followers=payload.new_followers,
            saves=payload.saves,
            source_note="发布日历快速复盘录入",
        )
        db.add(snap)

    db.commit()
    db.refresh(pub)
    diagnosis = compute_funnel_diagnosis(db, project_id, pub.id, window_label=payload.window_label)
    return {
        "publish_id": pub.id,
        "kanban_item_id": k.id,
        "diagnosis": diagnosis,
    }


@router.delete("/projects/{project_id}/kanban/{item_id}")
def delete_kanban_item(project_id: str, item_id: str, db: Session = Depends(get_db)):
    k = db.query(KanbanItem).filter(KanbanItem.id == item_id, KanbanItem.project_id == project_id).first()
    if not k:
        raise HTTPException(status_code=404, detail="看板卡片不存在")
    db.delete(k)
    db.commit()
    return {"deleted": True, "id": item_id}


# ---- 发布记录（绑定不可变档案快照）与多窗口指标快照 ----


@router.get("/projects/{project_id}/publishes")
def list_publish_records(project_id: str, account_id: str | None = None, db: Session = Depends(get_db)):
    q = db.query(PublishRecord).filter(PublishRecord.project_id == project_id)
    if account_id:
        q = q.filter(PublishRecord.account_id == account_id)
    pubs = q.order_by(PublishRecord.publish_date.desc()).all()
    out = []
    for p in pubs:
        snaps = (
            db.query(MetricSnapshot)
            .filter(MetricSnapshot.publish_record_id == p.id)
            .order_by(MetricSnapshot.created_at.asc())
            .all()
        )
        out.append(
            {
                "id": p.id,
                "project_id": p.project_id,
                "account_id": p.account_id,
                "kanban_item_id": p.kanban_item_id,
                "recommendation_id": p.recommendation_id,
                "draft_version_id": p.draft_version_id,
                "publish_date": p.publish_date.isoformat(),
                "platform": p.platform,
                "format_type": p.format_type,
                "actual_title": p.actual_title,
                "actual_cover": p.actual_cover,
                "actual_hook": p.actual_hook,
                "actual_duration_sec": p.actual_duration_sec,
                "actual_cost_minutes": p.actual_cost_minutes,
                "promotion_type": p.promotion_type,
                "hypothesis": p.hypothesis,
                "primary_goal": p.primary_goal,
                "primary_metric_key": p.primary_metric_key,
                "guardrail_key": p.guardrail_key,
                "attribution_scope": p.attribution_scope,
                "persona_snapshot": json.loads(p.persona_snapshot_json or "{}"),
                "snapshots": [compute_snapshot_metrics(p, s) for s in snaps],
            }
        )
    return out


@router.post("/projects/{project_id}/publishes")
def create_publish_record(project_id: str, payload: PublishRecordCreate, db: Session = Depends(get_db)):
    """Create PublishRecord and FREEZE current account persona snapshot (immutable thereafter)."""
    acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账号不存在或不属于当前项目")
    if payload.kanban_item_id:
        if not db.query(KanbanItem).filter(KanbanItem.id == payload.kanban_item_id, KanbanItem.project_id == project_id).first():
            raise HTTPException(status_code=404, detail="关联看板任务不存在或不属于当前项目")
    if payload.recommendation_id:
        if not db.query(Recommendation).filter(Recommendation.id == payload.recommendation_id, Recommendation.project_id == project_id).first():
            raise HTTPException(status_code=404, detail="关联推荐不存在或不属于当前项目")
    if payload.draft_version_id:
        if not db.query(DraftVersion).filter(DraftVersion.id == payload.draft_version_id, DraftVersion.project_id == project_id).first():
            raise HTTPException(status_code=404, detail="关联稿件版本不存在或不属于当前项目")

    frozen = freeze_persona_snapshot(acc)
    pub = PublishRecord(
        project_id=project_id,
        account_id=acc.id,
        kanban_item_id=payload.kanban_item_id,
        recommendation_id=payload.recommendation_id,
        draft_version_id=payload.draft_version_id,
        publish_date=payload.publish_date or utcnow(),
        platform=payload.platform,
        format_type=payload.format_type,
        actual_title=payload.actual_title.strip(),
        actual_cover=payload.actual_cover,
        actual_hook=payload.actual_hook,
        actual_duration_sec=payload.actual_duration_sec,
        actual_cost_minutes=payload.actual_cost_minutes,
        promotion_type=payload.promotion_type,
        hypothesis=payload.hypothesis,
        primary_goal=payload.primary_goal,
        primary_metric_key=payload.primary_metric_key,
        guardrail_key=payload.guardrail_key,
        attribution_scope=payload.attribution_scope,
        persona_snapshot_json=json.dumps(frozen, ensure_ascii=False),
    )
    db.add(pub)
    if payload.kanban_item_id:
        k = db.query(KanbanItem).filter(KanbanItem.id == payload.kanban_item_id, KanbanItem.project_id == project_id).first()
        if k:
            k.column_status = "published_review"
            if k.draft_id:
                d = (
                    db.query(ProductionDraft)
                    .filter(ProductionDraft.id == k.draft_id, ProductionDraft.project_id == project_id)
                    .first()
                )
                if d:
                    d.published = True
    db.commit()
    db.refresh(pub)
    return {
        "id": pub.id,
        "actual_title": pub.actual_title,
        "persona_snapshot": frozen,
        "attribution_scope": pub.attribution_scope,
    }


@router.patch("/projects/{project_id}/publishes/{publish_id}/attribution")
def update_publish_attribution(
    project_id: str,
    publish_id: str,
    attribution_scope: str = Query(..., pattern="^(per_video|account_level|unknown)$"),
    db: Session = Depends(get_db),
):
    pub = db.query(PublishRecord).filter(PublishRecord.id == publish_id, PublishRecord.project_id == project_id).first()
    if not pub:
        raise HTTPException(status_code=404, detail="发布记录不存在")
    pub.attribution_scope = attribution_scope
    db.commit()
    return {"id": pub.id, "attribution_scope": pub.attribution_scope}


@router.post("/projects/{project_id}/publishes/{publish_id}/snapshots")
def upsert_metric_snapshot(
    project_id: str,
    publish_id: str,
    payload: MetricSnapshotCreate,
    db: Session = Depends(get_db),
):
    pub = db.query(PublishRecord).filter(PublishRecord.id == publish_id, PublishRecord.project_id == project_id).first()
    if not pub:
        raise HTTPException(status_code=404, detail="发布记录不存在或不属于当前项目")

    existing = (
        db.query(MetricSnapshot)
        .filter(MetricSnapshot.publish_record_id == pub.id, MetricSnapshot.window_label == payload.window_label)
        .first()
    )
    if existing:
        for k, v in payload.model_dump(exclude={"metric_definitions"}).items():
            setattr(existing, k, v)
        existing.metric_definitions_json = json.dumps(payload.metric_definitions, ensure_ascii=False)
        existing.recorded_at = utcnow()
        snap = existing
    else:
        snap = MetricSnapshot(
            project_id=project_id,
            publish_record_id=pub.id,
            metric_definitions_json=json.dumps(payload.metric_definitions, ensure_ascii=False),
            **payload.model_dump(exclude={"metric_definitions"}),
        )
        db.add(snap)

    db.commit()
    db.refresh(snap)
    return compute_snapshot_metrics(pub, snap)


class MetricCsvImport(BaseModel):
    csv_text: str


@router.post("/projects/{project_id}/publishes/{publish_id}/snapshots/import-csv")
def import_metric_snapshots_csv(project_id: str, publish_id: str, payload: MetricCsvImport, db: Session = Depends(get_db)):
    pub = db.query(PublishRecord).filter(PublishRecord.id == publish_id, PublishRecord.project_id == project_id).first()
    if not pub:
        raise HTTPException(status_code=404, detail="发布记录不存在")

    def _opt_int(val: str | None, col_name: str, row_num: int) -> int | None:
        if val is None or val.strip() == "":
            return None
        try:
            parsed = int(float(val.strip()))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"CSV 第 {row_num} 行「{col_name}」不是合法数字：{val!r}") from exc
        if parsed < 0:
            raise HTTPException(status_code=400, detail=f"CSV 第 {row_num} 行「{col_name}」不能为负数：{parsed}")
        return parsed

    cleaned_csv = payload.csv_text.lstrip("\ufeff").strip()
    if not cleaned_csv:
        raise HTTPException(status_code=400, detail="CSV 内容不能为空")

    reader = csv.DictReader(io.StringIO(cleaned_csv))
    imported = 0
    for row_num, row in enumerate(reader, start=2):
        win = (row.get("window_label") or row.get("窗口") or "72h").strip()
        if win not in ("24h", "72h", "7d", "30d"):
            continue
        snap_data = MetricSnapshotCreate(
            window_label=win,  # type: ignore[arg-type]
            is_window_complete=((row.get("is_window_complete") or "true").strip().lower() != "false"),
            impressions=_opt_int(row.get("impressions") or row.get("曝光量"), "impressions", row_num),
            views=_opt_int(row.get("views") or row.get("播放量"), "views", row_num),
            new_followers=_opt_int(row.get("new_followers") or row.get("新增关注"), "new_followers", row_num),
            account_daily_new_followers=_opt_int(row.get("account_daily_new_followers"), "account_daily_new_followers", row_num),
            saves=_opt_int(row.get("saves") or row.get("收藏"), "saves", row_num),
            valid_discussions=_opt_int(row.get("valid_discussions") or row.get("有效讨论"), "valid_discussions", row_num),
            discussion_sample_denominator=_opt_int(row.get("discussion_sample_denominator") or row.get("抽样评论数"), "discussion_sample_denominator", row_num),
            tool_unique_opens=_opt_int(row.get("tool_unique_opens") or row.get("工具打开数"), "tool_unique_opens", row_num),
            tool_first_completions=_opt_int(row.get("tool_first_completions") or row.get("工具完成数"), "tool_first_completions", row_num),
            conversions=_opt_int(row.get("conversions") or row.get("咨询成交数"), "conversions", row_num),
            unfollows=_opt_int(row.get("unfollows") or row.get("取关数"), "unfollows", row_num),
            negative_feedback=_opt_int(row.get("negative_feedback") or row.get("负面反馈"), "negative_feedback", row_num),
            source_note="CSV批量导入",
        )
        upsert_metric_snapshot(project_id, publish_id, snap_data, db)
        imported += 1
    if imported == 0:
        raise HTTPException(status_code=400, detail="未解析到有效时间窗（需为 24h / 72h / 7d / 30d）的指标行")
    return {"imported_windows": imported}


@router.get("/projects/{project_id}/review/compare")
def compare_reviews_endpoint(
    project_id: str,
    account_id: str,
    goal: str = "followers",
    window_label: str = "72h",
    platform: str | None = None,
    format_type: str | None = None,
    attribution_override: str | None = None,
    db: Session = Depends(get_db),
):
    return compare_publish_records(
        db=db,
        project_id=project_id,
        account_id=account_id,
        goal=goal,
        window_label=window_label,
        platform=platform,
        format_type=format_type,
        attribution_override=attribution_override,
    )


@router.get("/projects/{project_id}/review/{publish_id}/diagnosis")
def get_review_diagnosis(project_id: str, publish_id: str, window_label: str = "72h", db: Session = Depends(get_db)):
    try:
        return generate_review_diagnosis(db, project_id, publish_id, window_label=window_label)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/projects/{project_id}/review/{publish_id}/funnel-diagnosis")
def get_funnel_review_diagnosis(
    project_id: str,
    publish_id: str,
    window_label: str | None = None,
    db: Session = Depends(get_db),
):
    try:
        return compute_funnel_diagnosis(db, project_id, publish_id, window_label=window_label)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


class NextCanvasRequest(BaseModel):
    optimization_focus: str = Field(..., min_length=2, max_length=600)
    title: str | None = Field(default=None, max_length=240)
    platform: str | None = None
    create_calendar_card: bool = True


@router.post("/projects/{project_id}/review/{publish_id}/next-canvas")
def create_next_canvas_endpoint(
    project_id: str,
    publish_id: str,
    payload: NextCanvasRequest,
    db: Session = Depends(get_db),
):
    try:
        return create_next_canvas_from_review(
            db,
            project_id,
            publish_id,
            optimization_focus=payload.optimization_focus,
            title=payload.title,
            platform=payload.platform,
            create_calendar_card=payload.create_calendar_card,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


class NextRoundRequest(BaseModel):
    changed_variable: str
    title: str | None = None


@router.post("/projects/{project_id}/review/{publish_id}/next-task")
def create_next_task_endpoint(project_id: str, publish_id: str, payload: NextRoundRequest, db: Session = Depends(get_db)):
    try:
        item = create_next_round_task_from_review(db, project_id, publish_id, payload.changed_variable, payload.title)
        return {
            "id": item.id,
            "title": item.title,
            "column_status": item.column_status,
            "control_reference": item.control_reference,
            "changed_variable": item.changed_variable,
            "parent_kanban_id": item.parent_kanban_id,
            "recommendation_id": item.recommendation_id,
        }
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/projects/{project_id}/eval/summary")
def get_eval_summary(project_id: str, db: Session = Depends(get_db)):
    return compute_eval_dashboard(db, project_id)
