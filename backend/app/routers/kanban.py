from __future__ import annotations

import csv
import io
import json

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import (
    Account,
    DraftVersion,
    KanbanItem,
    MetricSnapshot,
    ProductionDraft,
    PublishRecord,
    Recommendation,
    utcnow,
)
from app.schemas import KanbanCreate, KanbanMove, MetricSnapshotCreate, PublishRecordCreate
from app.services.kanban import (
    compare_publish_records,
    compute_eval_dashboard,
    compute_snapshot_metrics,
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
            "parent_kanban_id": k.parent_kanban_id,
            "title": k.title,
            "column_status": k.column_status,
            "position": k.position,
            "platform": k.platform,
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
