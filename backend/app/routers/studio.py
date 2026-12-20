from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Account, Asset, DraftVersion, ProductionDraft, utcnow
from app.schemas import DraftGenerateRequest, DraftRewriteRequest
from app.services.studio import (
    apply_draft_rewrite,
    build_three_angles,
    export_draft_csv,
    export_draft_markdown,
    generate_production_draft,
)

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


@router.post("/projects/{project_id}/studio/angles/preview")
def preview_three_angles(project_id: str, payload: AnglesPreviewRequest, db: Session = Depends(get_db)):
    acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账号不存在或不属于当前项目")
    public_assets = (
        db.query(Asset)
        .filter(Asset.project_id == project_id, Asset.revoked.is_(False), Asset.visibility == "public_quotable")
        .order_by(Asset.created_at.desc())
        .all()
    )
    topic = payload.custom_topic.strip() or "把模糊选择折算成可比数字"
    angles = build_three_angles(topic, acc.target_audience or "", acc.primary_goal or "followers", [a.title for a in public_assets])
    return {"topic": topic, "angles": angles}


@router.post("/projects/{project_id}/studio/drafts/generate")
def generate_draft_endpoint(project_id: str, payload: DraftGenerateRequest, db: Session = Depends(get_db)):
    try:
        draft, ver = generate_production_draft(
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
            include_interactive_tool=payload.include_interactive_tool,
            include_visual_prompts=payload.include_visual_prompts,
        )
        return _serialize_draft(draft, ver, [ver])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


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
def rewrite_draft(project_id: str, draft_id: str, payload: DraftRewriteRequest, db: Session = Depends(get_db)):
    try:
        return apply_draft_rewrite(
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
