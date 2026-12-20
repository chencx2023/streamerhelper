from __future__ import annotations

import json
import uuid
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import db as app_db
from app.db import get_db
from app.models import Account, Asset, DraftVersion, FormatTemplate, JobTask, ProductionDraft, utcnow
from app.schemas import DraftGenerateRequest, DraftRewriteRequest
from app.services.llm import get_llm_engine_status
from app.services.studio import (
    apply_draft_rewrite_smart,
    build_three_angles_smart,
    export_draft_csv,
    export_draft_markdown,
    generate_production_draft_smart,
)
from app.services.tasks import create_or_get_job, emit_job_event

router = APIRouter(prefix="/api", tags=["studio"])


def _serialize_draft(d: ProductionDraft, ver: DraftVersion | None, all_versions: list[DraftVersion] | None = None) -> dict[str, Any]:
    return {
        "id": d.id,
        "project_id": d.project_id,
        "account_id": d.account_id,
        "recommendation_id": d.recommendation_id,
        "brief_id": d.brief_id,
        "title": d.title,
        "platform": d.platform,
        "format_id": d.format_id,
        "kernel_ids": json.loads(d.kernel_ids_json or "[]"),
        "asset_ids": json.loads(d.asset_ids_json or "[]"),
        "current_version_num": d.current_version_num,
        "needs_review": d.needs_review,
        "review_reason": d.review_reason,
        "published": d.published,
        "payload": json.loads(ver.payload_json) if ver else {},
        "versions": [
            {
                "id": v.id,
                "version_num": v.version_num,
                "change_summary": v.change_summary,
                "generation_mode": v.generation_mode,
                "created_at": v.created_at.isoformat(),
            }
            for v in (all_versions or [])
        ],
        "created_at": d.created_at.isoformat(),
        "updated_at": d.updated_at.isoformat(),
    }


@router.get("/projects/{project_id}/studio/drafts")
def list_drafts(project_id: str, db: Session = Depends(get_db)):
    rows = db.query(ProductionDraft).filter(ProductionDraft.project_id == project_id).order_by(ProductionDraft.updated_at.desc()).all()
    out = []
    for d in rows:
        ver = (
            db.query(DraftVersion)
            .filter(DraftVersion.draft_id == d.id, DraftVersion.version_num == d.current_version_num)
            .first()
        )
        out.append(_serialize_draft(d, ver))
    return out


class AnglesPreviewRequest(BaseModel):
    account_id: str
    custom_topic: str = ""
    format_id: str | None = None


@router.post("/projects/{project_id}/studio/angles/preview")
async def preview_three_angles(project_id: str, payload: AnglesPreviewRequest, db: Session = Depends(get_db)):
    acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账号不存在或不属于当前项目")
    fmt = None
    if payload.format_id:
        fmt = (
            db.query(FormatTemplate)
            .filter(
                FormatTemplate.id == payload.format_id,
                (FormatTemplate.project_id == project_id) | (FormatTemplate.project_id.is_(None)),
            )
            .first()
        )
    public_assets = (
        db.query(Asset)
        .filter(Asset.project_id == project_id, Asset.revoked.is_(False), Asset.visibility == "public_quotable")
        .order_by(Asset.created_at.desc())
        .all()
    )
    topic = payload.custom_topic.strip() or "把模糊选择折算成可比数字"
    angles, mode, fallback_scope = await build_three_angles_smart(
        db=db,
        project_id=project_id,
        account=acc,
        topic=topic,
        audience=acc.target_audience or "",
        goal=acc.primary_goal or "followers",
        public_assets=public_assets,
        fmt=fmt,
    )
    return {"topic": topic, "angles": angles, "generation_mode": mode, "fallback_scope": fallback_scope}


@router.post("/projects/{project_id}/studio/drafts/generate")
async def generate_draft_endpoint(project_id: str, payload: DraftGenerateRequest, db: Session = Depends(get_db)):
    try:
        draft, ver = await generate_production_draft_smart(
            db=db,
            project_id=project_id,
            account_id=payload.account_id,
            recommendation_id=payload.recommendation_id,
            brief_id=payload.brief_id,
            custom_topic=payload.custom_topic,
            kernel_ids=payload.kernel_ids,
            format_id=payload.format_id,
            platform=payload.platform,
            selected_angle_index=payload.selected_angle_index,
            custom_angle=payload.custom_angle,
            previewed_angles=payload.previewed_angles,
            include_interactive_tool=payload.include_interactive_tool,
            include_visual_prompts=payload.include_visual_prompts,
        )
        return _serialize_draft(draft, ver, [ver])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


async def _run_generate_draft_background(job_id: str, project_id: str, req_data: dict[str, Any]) -> None:
    db = app_db.SessionLocal()
    try:
        job = db.query(JobTask).filter(JobTask.id == job_id).first()
        if not job or job.status == "cancelled":
            return
        job.status = "running"
        db.commit()
        engine_status = get_llm_engine_status(db)
        live = engine_status["mode"] == "llm"
        provider_desc = (
            f"{engine_status['provider_label']} ({engine_status['model_name']})"
            if live
            else "本地规则引擎"
        )
        emit_job_event(
            db,
            job_id,
            project_id,
            "stage",
            {
                "stage": "loading_persona",
                "message": "正在融合博主长期档案、五维风格滑块、栏目容器与禁词表...",
                "engine": engine_status["mode"],
                "provider": engine_status["provider"],
                "model_name": engine_status["model_name"],
            },
        )
        emit_job_event(
            db,
            job_id,
            project_id,
            "stage",
            {
                "stage": "reasoning",
                "message": (
                    f"正在调用 {provider_desc} 推理 3 条生死钩子、分镜口播与互动工具提示词..."
                    if live
                    else "当前未配置密钥，正在使用本地规则引擎生成分镜..."
                ),
                "engine": engine_status["mode"],
                "provider": engine_status["provider"],
                "model_name": engine_status["model_name"],
            },
        )
        draft, ver = await generate_production_draft_smart(
            db=db,
            project_id=project_id,
            account_id=req_data["account_id"],
            recommendation_id=req_data.get("recommendation_id"),
            brief_id=req_data.get("brief_id"),
            custom_topic=req_data.get("custom_topic", ""),
            kernel_ids=req_data.get("kernel_ids") or [],
            format_id=req_data.get("format_id"),
            platform=req_data.get("platform", "抖音"),
            selected_angle_index=int(req_data.get("selected_angle_index") or 0),
            custom_angle=req_data.get("custom_angle"),
            previewed_angles=req_data.get("previewed_angles"),
            include_interactive_tool=bool(req_data.get("include_interactive_tool", False)),
            include_visual_prompts=bool(req_data.get("include_visual_prompts", False)),
        )
        payload_data = json.loads(ver.payload_json or "{}")
        gen_meta = payload_data.get("generation_meta") if isinstance(payload_data, dict) else {}
        fallback_scope = str((gen_meta or {}).get("fallback_scope") or "")
        fell_back_from_live = bool(live and ver.generation_mode == "local_rules" and fallback_scope)
        emit_job_event(
            db,
            job_id,
            project_id,
            "stage",
            {
                "stage": "auditing",
                "message": (
                    f"真模型调用未成功（{fallback_scope}），已由本地规则完成分镜与合规校验"
                    if fell_back_from_live
                    else "已完成时长重算、承诺检查与禁词黑名单校验"
                ),
                "generation_mode": ver.generation_mode,
                "fallback_scope": fallback_scope if fell_back_from_live else "",
            },
        )
        result_payload = {
            "draft_id": draft.id,
            "version_num": ver.version_num,
            "generation_mode": ver.generation_mode,
            "change_summary": ver.change_summary,
            "fallback_scope": fallback_scope if fell_back_from_live else "",
        }
        emit_job_event(db, job_id, project_id, "done", result_payload)
        job = db.query(JobTask).filter(JobTask.id == job_id).first()
        if job:
            job.status = "completed"
            job.result_json = json.dumps(result_payload, ensure_ascii=False)
            job.updated_at = utcnow()
            db.commit()
    except Exception as exc:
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


@router.post("/projects/{project_id}/studio/drafts/generate-async")
async def generate_draft_async_endpoint(
    project_id: str,
    payload: DraftGenerateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Async SSE-backed draft generation so frontend can show real-time LLM reasoning progress."""
    acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=400, detail="账号不存在或不属于当前项目")

    if payload.recommendation_id:
        base_key = f"draft_gen_rec:{project_id}:{payload.recommendation_id}"
        inflight = (
            db.query(JobTask)
            .filter(
                JobTask.project_id == project_id,
                JobTask.task_type == "generate_draft",
                (JobTask.idempotency_key == base_key)
                | JobTask.idempotency_key.startswith(f"{base_key}:retry_", autoescape=True),
                JobTask.status.in_(("pending", "running")),
            )
            .order_by(JobTask.created_at.desc())
            .first()
        )
        if inflight is not None:
            return {
                "job_id": inflight.id,
                "status": inflight.status,
                "reused": True,
                "stream_url": f"/api/projects/{project_id}/tasks/{inflight.id}/stream",
            }
        job, created = create_or_get_job(db, project_id, base_key, "generate_draft")
        if not created:
            if job.status in ("pending", "running", "completed"):
                return {
                    "job_id": job.id,
                    "status": job.status,
                    "reused": True,
                    "stream_url": f"/api/projects/{project_id}/tasks/{job.id}/stream",
                }
            # Previous job failed or was cancelled -> allow a clean retry
            retry_key = f"{base_key}:retry_{uuid.uuid4().hex[:8]}"
            job, created = create_or_get_job(db, project_id, retry_key, "generate_draft")
    else:
        ikey = f"draft_gen_{project_id}_{uuid.uuid4().hex[:12]}"
        job, created = create_or_get_job(db, project_id, ikey, "generate_draft")

    if created:
        background_tasks.add_task(_run_generate_draft_background, job.id, project_id, payload.model_dump())
    return {
        "job_id": job.id,
        "status": job.status,
        "reused": not created,
        "stream_url": f"/api/projects/{project_id}/tasks/{job.id}/stream",
    }


@router.get("/projects/{project_id}/studio/drafts/{draft_id}")
def get_draft(project_id: str, draft_id: str, db: Session = Depends(get_db)):
    draft = db.query(ProductionDraft).filter(ProductionDraft.id == draft_id, ProductionDraft.project_id == project_id).first()
    if not draft:
        raise HTTPException(status_code=404, detail="草稿不存在或不属于当前项目")
    versions = (
        db.query(DraftVersion)
        .filter(DraftVersion.draft_id == draft.id, DraftVersion.project_id == project_id)
        .order_by(DraftVersion.version_num.desc())
        .all()
    )
    current = next((v for v in versions if v.version_num == draft.current_version_num), versions[0] if versions else None)
    return _serialize_draft(draft, current, versions)


@router.post("/projects/{project_id}/studio/drafts/{draft_id}/rewrite")
async def rewrite_draft(project_id: str, draft_id: str, payload: DraftRewriteRequest, db: Session = Depends(get_db)):
    try:
        return await apply_draft_rewrite_smart(
            db=db,
            project_id=project_id,
            draft_id=draft_id,
            action=payload.action,
            segment_index=payload.segment_index,
            asset_id=payload.asset_id,
            manual_text=payload.manual_text,
            manual_screen_text=payload.manual_screen_text,
            locked=payload.locked,
            force_unlock=payload.force_unlock,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/projects/{project_id}/studio/drafts/{draft_id}/diff")
def diff_draft_versions(
    project_id: str,
    draft_id: str,
    from_ver: int = Query(..., ge=1),
    to_ver: int = Query(..., ge=1),
    db: Session = Depends(get_db),
):
    draft = db.query(ProductionDraft).filter(ProductionDraft.id == draft_id, ProductionDraft.project_id == project_id).first()
    if not draft:
        raise HTTPException(status_code=404, detail="草稿不存在或不属于当前项目")
    v_from = (
        db.query(DraftVersion)
        .filter(DraftVersion.draft_id == draft.id, DraftVersion.project_id == project_id, DraftVersion.version_num == from_ver)
        .first()
    )
    v_to = (
        db.query(DraftVersion)
        .filter(DraftVersion.draft_id == draft.id, DraftVersion.project_id == project_id, DraftVersion.version_num == to_ver)
        .first()
    )
    if not v_from or not v_to:
        raise HTTPException(status_code=404, detail="指定对比版本不存在")

    p_from = json.loads(v_from.payload_json or "{}")
    p_to = json.loads(v_to.payload_json or "{}")
    sb_from = p_from.get("storyboard") or []
    sb_to = p_to.get("storyboard") or []
    max_len = max(len(sb_from), len(sb_to))
    segment_diffs = []
    for i in range(max_len):
        s1 = sb_from[i] if i < len(sb_from) else None
        s2 = sb_to[i] if i < len(sb_to) else None
        changed = (
            (s1 is None) != (s2 is None)
            or (s1 and s2 and (
                s1.get("spoken_text") != s2.get("spoken_text")
                or s1.get("screen_text") != s2.get("screen_text")
                or s1.get("start_sec") != s2.get("start_sec")
                or s1.get("end_sec") != s2.get("end_sec")
                or bool(s1.get("locked")) != bool(s2.get("locked"))
            ))
        )
        segment_diffs.append(
            {
                "index": i + 1,
                "changed": bool(changed),
                "before": s1,
                "after": s2,
            }
        )
    return {
        "draft_id": draft.id,
        "from_version": {"version_num": v_from.version_num, "change_summary": v_from.change_summary, "duration_sec": (p_from.get("audit_report") or {}).get("total_duration_sec")},
        "to_version": {"version_num": v_to.version_num, "change_summary": v_to.change_summary, "duration_sec": (p_to.get("audit_report") or {}).get("total_duration_sec")},
        "changed_segment_count": sum(1 for d in segment_diffs if d["changed"]),
        "segments": segment_diffs,
    }


@router.post("/projects/{project_id}/studio/drafts/{draft_id}/rollback/{version_num}")
def rollback_draft(project_id: str, draft_id: str, version_num: int, db: Session = Depends(get_db)):
    draft = db.query(ProductionDraft).filter(ProductionDraft.id == draft_id, ProductionDraft.project_id == project_id).first()
    if not draft:
        raise HTTPException(status_code=404, detail="草稿不存在")
    target = (
        db.query(DraftVersion)
        .filter(DraftVersion.draft_id == draft.id, DraftVersion.version_num == version_num)
        .first()
    )
    if not target:
        raise HTTPException(status_code=404, detail=f"版本 v{version_num} 不存在")
    next_num = draft.current_version_num + 1
    new_ver = DraftVersion(
        draft_id=draft.id,
        project_id=project_id,
        version_num=next_num,
        change_summary=f"回滚至 v{version_num}",
        generation_mode="rollback",
        payload_json=target.payload_json,
    )
    draft.current_version_num = next_num
    draft.updated_at = utcnow()
    db.add(new_ver)
    db.commit()
    return {"ok": True, "version_num": next_num, "payload": json.loads(new_ver.payload_json)}


@router.get("/projects/{project_id}/studio/drafts/{draft_id}/export/markdown")
def export_md(project_id: str, draft_id: str, db: Session = Depends(get_db)):
    draft = db.query(ProductionDraft).filter(ProductionDraft.id == draft_id, ProductionDraft.project_id == project_id).first()
    if not draft:
        raise HTTPException(status_code=404, detail="草稿不存在")
    ver = db.query(DraftVersion).filter(DraftVersion.draft_id == draft.id, DraftVersion.version_num == draft.current_version_num).first()
    if not ver:
        raise HTTPException(status_code=404, detail="草稿版本不存在")
    return PlainTextResponse(export_draft_markdown(draft, ver), media_type="text/markdown; charset=utf-8")


@router.get("/projects/{project_id}/studio/drafts/{draft_id}/export/csv")
def export_csv(project_id: str, draft_id: str, db: Session = Depends(get_db)):
    draft = db.query(ProductionDraft).filter(ProductionDraft.id == draft_id, ProductionDraft.project_id == project_id).first()
    if not draft:
        raise HTTPException(status_code=404, detail="草稿不存在")
    ver = db.query(DraftVersion).filter(DraftVersion.draft_id == draft.id, DraftVersion.version_num == draft.current_version_num).first()
    if not ver:
        raise HTTPException(status_code=404, detail="草稿版本不存在")
    return PlainTextResponse(
        export_draft_csv(draft, ver),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="storyboard_{draft.id}_v{ver.version_num}.csv"'},
    )
