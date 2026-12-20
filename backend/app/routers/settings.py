from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import settings
from app.db import create_sqlite_backup, get_db, restore_sqlite_backup, verify_sqlite_backup
from app.models import (
    Account,
    Asset,
    JobTask,
    KanbanItem,
    Kernel,
    LlmUsageLog,
    Project,
    SystemSetting,
    utcnow,
)
from app.schemas import LlmConfigUpdate
from app.services.llm import ensure_llm_config, get_llm_engine_status, test_llm_connection, update_llm_config
from app.services.search import upsert_search_doc
from app.services.tasks import cancel_job, sse_event_stream

router = APIRouter(prefix="/api", tags=["settings-and-tasks"])


@router.get("/health")
def health_check(db: Session = Depends(get_db)):
    proj_count = db.query(Project).count()
    return {
        "status": "ok",
        "offline_mode": settings.offline_mode,
        "db_path": str(settings.resolved_db_path),
        "project_count": proj_count,
        "llm_status": get_llm_engine_status(db),
        "timestamp": utcnow().isoformat(),
    }


class OfflineToggle(BaseModel):
    offline_mode: bool


@router.post("/settings/offline")
def toggle_offline_mode(payload: OfflineToggle):
    settings.offline_mode = payload.offline_mode
    return {"offline_mode": settings.offline_mode}


class SchedulerConfigUpdate(BaseModel):
    poll_interval_minutes: int


def _get_persisted_poll_interval(db: Session) -> int:
    row = db.query(SystemSetting).filter(SystemSetting.key == "poll_interval_minutes").first()
    if row:
        try:
            val = int(row.value)
            if 5 <= val <= 1440:
                return val
        except ValueError:
            pass
    return settings.poll_interval_minutes


@router.get("/settings/scheduler")
def get_scheduler_settings(db: Session = Depends(get_db)):
    interval = _get_persisted_poll_interval(db)
    settings.poll_interval_minutes = interval
    return {"poll_interval_minutes": interval}


@router.put("/settings/scheduler")
def put_scheduler_settings(payload: SchedulerConfigUpdate, db: Session = Depends(get_db)):
    if payload.poll_interval_minutes < 5 or payload.poll_interval_minutes > 1440:
        raise HTTPException(status_code=400, detail="刷新间隔需在 5 至 1440 分钟之间")
    row = db.query(SystemSetting).filter(SystemSetting.key == "poll_interval_minutes").first()
    if row:
        row.value = str(payload.poll_interval_minutes)
        row.updated_at = utcnow()
    else:
        db.add(SystemSetting(key="poll_interval_minutes", value=str(payload.poll_interval_minutes)))
    db.commit()
    settings.poll_interval_minutes = payload.poll_interval_minutes
    return {"poll_interval_minutes": payload.poll_interval_minutes}


# ============================================================================
# 模型配置（绝不回显明文密钥；切换域名解绑原密钥）
# ============================================================================


@router.get("/settings/llm")
def get_llm_settings(db: Session = Depends(get_db)):
    cfg = ensure_llm_config(db)
    status = get_llm_engine_status(db)
    return {
        "provider": cfg.provider,
        "base_url": cfg.base_url,
        "model_name": cfg.model_name,
        "api_key_masked": cfg.api_key_masked,
        "has_key": cfg.has_key,
        "persisted": status["persisted"],
        "engine_status": status,
        "daily_budget_usd": cfg.daily_budget_usd,
        "per_task_budget_usd": cfg.per_task_budget_usd,
        "timeout_seconds": cfg.timeout_seconds,
        "capabilities": json.loads(cfg.capabilities_json or "{}"),
        "last_tested_at": cfg.last_tested_at.isoformat() if cfg.last_tested_at else None,
    }


@router.put("/settings/llm")
def put_llm_settings(payload: LlmConfigUpdate, db: Session = Depends(get_db)):
    return update_llm_config(
        db=db,
        provider=payload.provider,
        base_url=payload.base_url,
        model_name=payload.model_name,
        api_key=payload.api_key,
        daily_budget_usd=payload.daily_budget_usd,
        per_task_budget_usd=payload.per_task_budget_usd,
        timeout_seconds=payload.timeout_seconds,
    )


@router.post("/settings/llm/test")
async def test_llm_endpoint(db: Session = Depends(get_db)):
    return await test_llm_connection(db)


@router.get("/settings/llm/usage")
def list_llm_usage(project_id: str | None = None, db: Session = Depends(get_db)):
    q = db.query(LlmUsageLog)
    if project_id:
        q = q.filter(LlmUsageLog.project_id == project_id)
    rows = q.order_by(LlmUsageLog.created_at.desc()).limit(50).all()
    return [
        {
            "id": r.id,
            "project_id": r.project_id,
            "step_name": r.step_name,
            "provider": r.provider,
            "model_name": r.model_name,
            "status": r.status,
            "fallback_scope": r.fallback_scope,
            "latency_ms": r.latency_ms,
            "estimated_cost_usd": r.estimated_cost_usd,
            "repair_attempts": r.repair_attempts,
            "error_stage": r.error_stage,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


# ============================================================================
# 持久任务状态、取消与 SSE 断线续传流（严格 project_id 隔离）
# ============================================================================


@router.get("/projects/{project_id}/tasks/{job_id}")
def get_job_status(project_id: str, job_id: str, db: Session = Depends(get_db)):
    job = db.query(JobTask).filter(JobTask.id == job_id, JobTask.project_id == project_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="任务不存在或不属于当前项目")
    return {
        "id": job.id,
        "project_id": job.project_id,
        "idempotency_key": job.idempotency_key,
        "task_type": job.task_type,
        "status": job.status,
        "retry_count": job.retry_count,
        "result": json.loads(job.result_json or "{}"),
        "error_message": job.error_message,
        "created_at": job.created_at.isoformat(),
        "updated_at": job.updated_at.isoformat(),
    }


@router.post("/projects/{project_id}/tasks/{job_id}/cancel")
def cancel_job_endpoint(project_id: str, job_id: str, db: Session = Depends(get_db)):
    job = cancel_job(db, project_id, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="任务不存在或不属于当前项目")
    return {"id": job.id, "status": job.status}


@router.get("/projects/{project_id}/tasks/{job_id}/stream")
async def stream_job_events(
    project_id: str,
    job_id: str,
    last_event_id: int = Query(default=0, ge=0),
    last_event_id_header: str | None = Header(default=None, alias="Last-Event-ID"),
    db: Session = Depends(get_db),
):
    job = db.query(JobTask).filter(JobTask.id == job_id, JobTask.project_id == project_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="任务不存在或不属于当前项目")
    resume_seq = last_event_id
    if last_event_id_header and last_event_id_header.isdigit():
        resume_seq = max(resume_seq, int(last_event_id_header))
    return StreamingResponse(
        sse_event_stream(project_id, job_id, last_event_id=resume_seq),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ============================================================================
# 项目级脱敏 JSON 导出 / 导入（严格单客户授权边界，绝不含密钥或私有素材）
# ============================================================================


@router.get("/projects/{project_id}/export-json")
def export_project_json(project_id: str, include_private: bool = False, db: Session = Depends(get_db)):
    """
    Export single-project JSON backup.
    - NEVER contains LLM API keys or other projects' records.
    - By default redacts client_label and EXCLUDES private_only and revoked assets!
    """
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="项目不存在")

    accounts = db.query(Account).filter(Account.project_id == project_id).all()
    asset_q = db.query(Asset).filter(Asset.project_id == project_id, Asset.revoked.is_(False))
    if not include_private:
        asset_q = asset_q.filter(Asset.visibility == "public_quotable")
    assets = asset_q.all()
    kernels = db.query(Kernel).filter(Kernel.project_id == project_id).all()
    kanbans = db.query(KanbanItem).filter(KanbanItem.project_id == project_id).all()

    return {
        "schema_version": "kernelstudio_export_v2",
        "exported_at": utcnow().isoformat(),
        "redacted": not include_private,
        "project": {
            "name": proj.name,
            "description": proj.description,
            "client_label": "【已脱敏】" if not include_private else proj.client_label,
        },
        "accounts": [
            {
                "name": a.name,
                "platform": a.platform,
                "target_audience": a.target_audience,
                "value_promise": a.value_promise,
                "primary_goal": a.primary_goal,
                "today_time_minutes": a.today_time_minutes,
                "weekly_capacity": a.weekly_capacity,
                "camera_privacy_limits": a.camera_privacy_limits,
                "style_sliders": {
                    "empathy": a.style_empathy,
                    "sharpness": a.style_sharpness,
                    "absurdity": a.style_absurdity,
                    "reflection": a.style_reflection,
                    "practicality": a.style_practicality,
                },
            }
            for a in accounts
        ],
        "assets": [
            {
                "asset_type": a.asset_type,
                "title": a.title,
                "content": a.content,
                "source_ref": a.source_ref,
                "visibility": a.visibility,
                "tags": json.loads(a.tags_json or "[]"),
            }
            for a in assets
        ],
        "kernels": [
            {
                "name": k.name,
                "category": k.category,
                "life_insight": k.life_insight,
                "counterexample": k.counterexample,
                "scenarios": json.loads(k.scenarios_json or "[]"),
            }
            for k in kernels
        ],
        "kanban_items": [
            {
                "title": k.title,
                "column_status": k.column_status,
                "platform": k.platform,
                "primary_goal": k.primary_goal,
                "hypothesis": k.hypothesis,
                "changed_variable": k.changed_variable,
            }
            for k in kanbans
        ],
    }


class ProjectImportPayload(BaseModel):
    schema_version: str
    project: dict[str, Any]
    accounts: list[dict[str, Any]] = []
    assets: list[dict[str, Any]] = []
    kernels: list[dict[str, Any]] = []
    kanban_items: list[dict[str, Any]] = []


@router.post("/projects/import-json")
def import_project_json(payload: ProjectImportPayload, db: Session = Depends(get_db)):
    if payload.schema_version != "kernelstudio_export_v2":
        raise HTTPException(status_code=400, detail="不支持的导入文件版本号")
    name = (payload.project.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="导入项目缺少名称")

    proj = Project(
        name=f"{name}（导入）",
        description=str(payload.project.get("description") or ""),
        client_label=str(payload.project.get("client_label") or ""),
        is_demo=False,
    )
    db.add(proj)
    db.flush()

    first_acc_id: str | None = None
    for a in payload.accounts:
        sl = a.get("style_sliders") or {}
        acc_row = Account(
            project_id=proj.id,
            name=str(a.get("name") or "导入账号"),
            platform=str(a.get("platform") or "抖音"),
            target_audience=str(a.get("target_audience") or ""),
            value_promise=str(a.get("value_promise") or ""),
            primary_goal=str(a.get("primary_goal") or "followers"),
            today_time_minutes=int(a.get("today_time_minutes") or 60),
            weekly_capacity=int(a.get("weekly_capacity") or 3),
            camera_privacy_limits=str(a.get("camera_privacy_limits") or "可出镜"),
            style_empathy=int(sl.get("empathy", 60)),
            style_sharpness=int(sl.get("sharpness", 55)),
            style_absurdity=int(sl.get("absurdity", 20)),
            style_reflection=int(sl.get("reflection", 50)),
            style_practicality=int(sl.get("practicality", 75)),
        )
        db.add(acc_row)
        db.flush()
        if first_acc_id is None:
            first_acc_id = acc_row.id
    allowed_vis = {"private_only", "reasoning_only", "public_quotable"}
    for ast in payload.assets:
        vis = str(ast.get("visibility") or "public_quotable")
        if vis not in allowed_vis:
            vis = "public_quotable"
        row = Asset(
            project_id=proj.id,
            asset_type=str(ast.get("asset_type") or "story"),
            title=str(ast.get("title") or "导入素材"),
            content=str(ast.get("content") or ""),
            source_ref=str(ast.get("source_ref") or "JSON导入"),
            visibility=vis,
            tags_json=json.dumps(ast.get("tags") or [], ensure_ascii=False),
        )
        db.add(row)
        db.flush()
        upsert_search_doc(db, proj.id, "asset", row.id, row.title, row.content)

    for k in payload.kernels:
        row = Kernel(
            project_id=proj.id,
            name=str(k.get("name") or "导入母题"),
            category=str(k.get("category") or "实用任务"),
            life_insight=str(k.get("life_insight") or ""),
            counterexample=str(k.get("counterexample") or ""),
            scenarios_json=json.dumps(k.get("scenarios") or [], ensure_ascii=False),
        )
        db.add(row)
        db.flush()
        upsert_search_doc(db, proj.id, "kernel", row.id, row.name, row.life_insight)

    allowed_cols = {"idea", "to_shoot", "in_production", "published_review"}
    for ki in payload.kanban_items:
        col_st = str(ki.get("column_status") or "idea")
        if col_st not in allowed_cols:
            col_st = "idea"
        db.add(
            KanbanItem(
                project_id=proj.id,
                account_id=first_acc_id,
                title=str(ki.get("title") or "导入任务")[:240],
                column_status=col_st,
                platform=str(ki.get("platform") or "抖音"),
                primary_goal=str(ki.get("primary_goal") or "followers"),
                hypothesis=str(ki.get("hypothesis") or ""),
                changed_variable=str(ki.get("changed_variable") or ""),
            )
        )

    db.commit()
    return {"ok": True, "project_id": proj.id, "name": proj.name, "imported_kanban_count": len(payload.kanban_items)}


# ============================================================================
# 整机 SQLite 一致性快照备份与校验恢复（独立于客户项目边界）
# ============================================================================


@router.get("/system/backups")
def list_system_backups():
    bdir = settings.resolved_backup_dir
    files = sorted(bdir.glob("*.sqlite"), key=lambda p: p.stat().st_mtime, reverse=True)
    return [
        {
            "filename": f.name,
            "size_bytes": f.stat().st_size,
            "path": str(f),
        }
        for f in files
    ]


@router.post("/system/backups")
def create_system_backup(label: str = "manual"):
    dest = create_sqlite_backup(settings.resolved_db_path, settings.resolved_backup_dir, label=label)
    check = verify_sqlite_backup(dest)
    return {"filename": dest.name, "path": str(dest), "verification": check}


class RestoreRequest(BaseModel):
    filename: str


@router.post("/system/backups/restore")
def restore_system_backup(payload: RestoreRequest):
    safe_name = Path(payload.filename).name
    target = settings.resolved_backup_dir / safe_name
    if not target.exists():
        raise HTTPException(status_code=404, detail="指定备份文件不存在")
    try:
        res = restore_sqlite_backup(target, settings.resolved_db_path)
        return {"ok": True, "restored_from": safe_name, "verification": res}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"备份恢复失败：{exc}") from exc
