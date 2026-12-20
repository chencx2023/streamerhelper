from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Asset, FormatTemplate, Kernel, ProductionDraft, utcnow
from app.services.search import delete_search_doc, upsert_search_doc

router = APIRouter(prefix="/api", tags=["vault"])


class KernelCreate(BaseModel):
    name: str
    category: str = "实用任务"
    parent_category: str = "核心需求"
    life_insight: str
    psych_mechanism: str = ""
    counterexample: str = ""
    scenarios: list[str] = []
    angles: list[str] = []
    tags: list[str] = []
    annotations: str = ""


class KernelUpdate(BaseModel):
    name: str | None = None
    category: str | None = None
    life_insight: str | None = None
    psych_mechanism: str | None = None
    counterexample: str | None = None
    scenarios: list[str] | None = None
    angles: list[str] | None = None
    tags: list[str] | None = None
    annotations: str | None = None
    timeline_note: str | None = None
    timeline: list[dict[str, str]] | None = None


class FormatCreate(BaseModel):
    name: str
    suitable_topics: str = ""
    fixed_opening: str = ""
    visual_rules: str = ""
    narrative_beats: list[str] = []
    interactive_ending: str = ""
    title_first_frame_promise: str = ""
    retention_reason: str = ""
    suspense_progression: str = ""
    payoff_timing: str = "第25-35秒"
    share_save_trigger: str = ""
    follow_reason: str = ""
    default_cost_minutes: int = 45
    minimal_shoot_method: str = ""
    requires_camera: bool = False
    requires_interactive_artifact: bool = False


def _serialize_kernel(k: Kernel) -> dict[str, Any]:
    return {
        "id": k.id,
        "project_id": k.project_id,
        "name": k.name,
        "category": k.category,
        "parent_category": k.parent_category,
        "life_insight": k.life_insight,
        "psych_mechanism": k.psych_mechanism,
        "counterexample": k.counterexample,
        "scenarios": json.loads(k.scenarios_json or "[]"),
        "angles": json.loads(k.angles_json or "[]"),
        "timeline": json.loads(k.timeline_json or "[]"),
        "tags": json.loads(k.tags_json or "[]"),
        "annotations": k.annotations,
        "usage_count": k.usage_count,
        "created_at": k.created_at.isoformat(),
        "updated_at": k.updated_at.isoformat(),
    }


@router.get("/projects/{project_id}/vault/kernels")
def list_kernels(project_id: str, category: str | None = None, db: Session = Depends(get_db)):
    q = db.query(Kernel).filter(Kernel.project_id == project_id)
    if category and category != "全部":
        q = q.filter(Kernel.category == category)
    rows = q.order_by(Kernel.usage_count.desc(), Kernel.created_at.desc()).all()
    return [_serialize_kernel(k) for k in rows]


@router.post("/projects/{project_id}/vault/kernels")
def create_kernel(project_id: str, payload: KernelCreate, db: Session = Depends(get_db)):
    k = Kernel(
        project_id=project_id,
        name=payload.name.strip(),
        category=payload.category,
        parent_category=payload.parent_category,
        life_insight=payload.life_insight.strip(),
        psych_mechanism=payload.psych_mechanism.strip(),
        counterexample=payload.counterexample.strip(),
        scenarios_json=json.dumps(payload.scenarios, ensure_ascii=False),
        angles_json=json.dumps(payload.angles, ensure_ascii=False),
        timeline_json=json.dumps([{"date": utcnow().strftime("%Y-%m-%d"), "note": "首次建档"}], ensure_ascii=False),
        tags_json=json.dumps(payload.tags, ensure_ascii=False),
        annotations=payload.annotations.strip(),
    )
    db.add(k)
    db.flush()
    upsert_search_doc(db, project_id, "kernel", k.id, k.name, f"{k.life_insight} {' '.join(payload.scenarios)}")
    db.commit()
    db.refresh(k)
    return _serialize_kernel(k)


@router.patch("/projects/{project_id}/vault/kernels/{kernel_id}")
def update_kernel(project_id: str, kernel_id: str, payload: KernelUpdate, db: Session = Depends(get_db)):
    k = db.query(Kernel).filter(Kernel.id == kernel_id, Kernel.project_id == project_id).first()
    if not k:
        raise HTTPException(status_code=404, detail="母题不存在或不属于当前项目")
    data = payload.model_dump(exclude_unset=True)
    timeline_note = data.pop("timeline_note", None)
    explicit_timeline = data.pop("timeline", None)
    for field, val in data.items():
        if field in ("scenarios", "angles", "tags"):
            setattr(k, f"{field}_json", json.dumps(val, ensure_ascii=False))
        else:
            setattr(k, field, val)
    if explicit_timeline is not None:
        k.timeline_json = json.dumps(explicit_timeline[-20:], ensure_ascii=False)
    else:
        tl = json.loads(k.timeline_json or "[]")
        note_text = (timeline_note or "").strip() or "人工批注或更新"
        tl.append({"date": utcnow().strftime("%Y-%m-%d"), "note": note_text})
        k.timeline_json = json.dumps(tl[-20:], ensure_ascii=False)
    scenarios_text = " ".join(json.loads(k.scenarios_json or "[]"))
    upsert_search_doc(db, project_id, "kernel", k.id, k.name, f"{k.life_insight} {k.annotations} {scenarios_text}")
    k.updated_at = utcnow()
    db.commit()
    db.refresh(k)
    return _serialize_kernel(k)


@router.delete("/projects/{project_id}/vault/kernels/{kernel_id}")
def delete_kernel(project_id: str, kernel_id: str, db: Session = Depends(get_db)):
    k = db.query(Kernel).filter(Kernel.id == kernel_id, Kernel.project_id == project_id).first()
    if not k:
        raise HTTPException(status_code=404, detail="母题不存在")
    delete_search_doc(db, project_id, "kernel", k.id)
    db.delete(k)
    db.commit()
    return {"deleted": True, "id": kernel_id}


@router.get("/projects/{project_id}/vault/formats")
def list_formats(project_id: str, db: Session = Depends(get_db)):
    rows = (
        db.query(FormatTemplate)
        .filter((FormatTemplate.project_id == project_id) | (FormatTemplate.project_id.is_(None)))
        .order_by(FormatTemplate.is_builtin.desc(), FormatTemplate.created_at.asc())
        .all()
    )
    return [
        {
            "id": f.id,
            "project_id": f.project_id,
            "name": f.name,
            "is_builtin": f.is_builtin,
            "suitable_topics": f.suitable_topics,
            "fixed_opening": f.fixed_opening,
            "visual_rules": f.visual_rules,
            "narrative_beats": json.loads(f.narrative_beats_json or "[]"),
            "interactive_ending": f.interactive_ending,
            "title_first_frame_promise": f.title_first_frame_promise,
            "retention_reason": f.retention_reason,
            "suspense_progression": f.suspense_progression,
            "payoff_timing": f.payoff_timing,
            "share_save_trigger": f.share_save_trigger,
            "follow_reason": f.follow_reason,
            "observed_vs_hypothesized": f.observed_vs_hypothesized,
            "default_cost_minutes": f.default_cost_minutes,
            "minimal_shoot_method": f.minimal_shoot_method,
            "requires_camera": f.requires_camera,
            "requires_interactive_artifact": f.requires_interactive_artifact,
        }
        for f in rows
    ]


@router.post("/projects/{project_id}/vault/formats")
def create_custom_format(project_id: str, payload: FormatCreate, db: Session = Depends(get_db)):
    f = FormatTemplate(
        project_id=project_id,
        name=payload.name.strip(),
        is_builtin=False,
        suitable_topics=payload.suitable_topics,
        fixed_opening=payload.fixed_opening,
        visual_rules=payload.visual_rules,
        narrative_beats_json=json.dumps(payload.narrative_beats, ensure_ascii=False),
        interactive_ending=payload.interactive_ending,
        title_first_frame_promise=payload.title_first_frame_promise,
        retention_reason=payload.retention_reason,
        suspense_progression=payload.suspense_progression,
        payoff_timing=payload.payoff_timing,
        share_save_trigger=payload.share_save_trigger,
        follow_reason=payload.follow_reason,
        default_cost_minutes=payload.default_cost_minutes,
        minimal_shoot_method=payload.minimal_shoot_method,
        requires_camera=payload.requires_camera,
        requires_interactive_artifact=payload.requires_interactive_artifact,
    )
    db.add(f)
    db.commit()
    db.refresh(f)
    return {"id": f.id, "name": f.name, "is_builtin": False}


@router.get("/projects/{project_id}/vault/asset-reuse")
def get_asset_reuse_records(project_id: str, db: Session = Depends(get_db)):
    """Track which drafts reference each asset, preserving citation status even after revocation."""
    assets = db.query(Asset).filter(Asset.project_id == project_id).all()
    drafts = db.query(ProductionDraft).filter(ProductionDraft.project_id == project_id).all()
    records = []
    for a in assets:
        refs = [
            {"draft_id": d.id, "title": d.title, "published": d.published, "needs_review": d.needs_review}
            for d in drafts
            if a.id in json.loads(d.asset_ids_json or "[]")
        ]
        records.append(
            {
                "asset_id": a.id,
                "title": a.title,
                "visibility": a.visibility,
                "revoked": a.revoked,
                "reference_count": len(refs),
                "references": refs,
            }
        )
    return records
