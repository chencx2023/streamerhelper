from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Account, Asset, Brief, ProductionDraft, utcnow
from app.schemas import AssetCreate, AssetUpdate, BriefCreate
from app.services.search import delete_search_doc, search_project_docs, upsert_search_doc

router = APIRouter(prefix="/api", tags=["assets-and-briefs"])


def _serialize_asset(a: Asset) -> dict[str, Any]:
    return {
        "id": a.id,
        "project_id": a.project_id,
        "account_id": a.account_id,
        "asset_type": a.asset_type,
        "title": a.title,
        "content": a.content,
        "source_ref": a.source_ref,
        "visibility": a.visibility,
        "usage_conditions": a.usage_conditions,
        "revoked": a.revoked,
        "revoked_at": a.revoked_at.isoformat() if a.revoked_at else None,
        "tags": json.loads(a.tags_json or "[]"),
        "reusable_prep": a.reusable_prep,
        "reuse_minutes_saved": a.reuse_minutes_saved,
        "created_at": a.created_at.isoformat(),
        "updated_at": a.updated_at.isoformat(),
    }


@router.get("/projects/{project_id}/assets")
def list_assets(
    project_id: str,
    asset_type: str | None = None,
    visibility: str | None = None,
    include_revoked: bool = True,
    db: Session = Depends(get_db),
):
    q = db.query(Asset).filter(Asset.project_id == project_id)
    if asset_type:
        q = q.filter(Asset.asset_type == asset_type)
    if visibility:
        q = q.filter(Asset.visibility == visibility)
    if not include_revoked:
        q = q.filter(Asset.revoked.is_(False))
    rows = q.order_by(Asset.created_at.desc()).all()
    return [_serialize_asset(a) for a in rows]


@router.post("/projects/{project_id}/assets")
def create_asset(project_id: str, payload: AssetCreate, db: Session = Depends(get_db)):
    if payload.account_id:
        acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
        if not acc:
            raise HTTPException(status_code=404, detail="指定账号不存在或不属于当前项目")
    a = Asset(
        project_id=project_id,
        account_id=payload.account_id,
        asset_type=payload.asset_type,
        title=payload.title.strip(),
        content=payload.content.strip(),
        source_ref=payload.source_ref.strip(),
        visibility=payload.visibility,
        usage_conditions=payload.usage_conditions.strip(),
        tags_json=json.dumps(payload.tags, ensure_ascii=False),
        reusable_prep=payload.reusable_prep,
        reuse_minutes_saved=payload.reuse_minutes_saved,
    )
    db.add(a)
    db.flush()
    upsert_search_doc(db, project_id, "asset", a.id, a.title, f"{a.content} {' '.join(payload.tags)}")
    db.commit()
    db.refresh(a)
    return _serialize_asset(a)


@router.patch("/projects/{project_id}/assets/{asset_id}")
def update_asset(project_id: str, asset_id: str, payload: AssetUpdate, db: Session = Depends(get_db)):
    """
    Update asset metadata or revoke permission.
    When revoked=True OR visibility downgraded from public_quotable:
    - Immediately prevents new generation from quoting it
    - Automatically flags all unpublished ProductionDrafts referencing this asset with needs_review=True!
    """
    a = db.query(Asset).filter(Asset.id == asset_id, Asset.project_id == project_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="素材不存在或不属于当前项目")

    was_public = (not a.revoked) and a.visibility == "public_quotable"
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        if k == "tags":
            a.tags_json = json.dumps(v, ensure_ascii=False)
        else:
            setattr(a, k, v)

    if data.get("revoked") is True:
        a.revoked_at = utcnow()
    elif data.get("revoked") is False:
        a.revoked_at = None

    now_restricted = a.revoked or a.visibility != "public_quotable"
    flagged_draft_ids: list[str] = []

    if was_public and now_restricted:
        drafts = (
            db.query(ProductionDraft)
            .filter(ProductionDraft.project_id == project_id, ProductionDraft.published.is_(False))
            .all()
        )
        for d in drafts:
            used_ids = json.loads(d.asset_ids_json or "[]")
            if a.id in used_ids:
                d.needs_review = True
                d.review_reason = (
                    f"引用素材 [{a.id}]（{a.title}）已被{'撤回权限' if a.revoked else f'降级为 {a.visibility}'}，"
                    "请复核并删除/替换相关未发布稿引用后再拍摄。"
                )
                flagged_draft_ids.append(d.id)

    upsert_search_doc(db, project_id, "asset", a.id, a.title, f"{a.content} {' '.join(json.loads(a.tags_json or '[]'))}")
    a.updated_at = utcnow()
    db.commit()
    db.refresh(a)

    out = _serialize_asset(a)
    out["flagged_unpublished_draft_ids"] = flagged_draft_ids
    return out


@router.delete("/projects/{project_id}/assets/{asset_id}")
def delete_asset(project_id: str, asset_id: str, db: Session = Depends(get_db)):
    a = db.query(Asset).filter(Asset.id == asset_id, Asset.project_id == project_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="素材不存在或不属于当前项目")
    delete_search_doc(db, project_id, "asset", a.id)
    db.delete(a)
    db.commit()
    return {"deleted": True, "id": asset_id}


@router.get("/projects/{project_id}/search")
def search_project(
    project_id: str,
    q: str = Query(..., min_length=1),
    entity_types: str | None = None,
    include_synonyms: bool = True,
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    etypes = [e.strip() for e in entity_types.split(",") if e.strip()] if entity_types else None
    results = search_project_docs(db, project_id, q, entity_types=etypes, include_synonyms=include_synonyms, limit=limit)
    return {"project_id": project_id, "query": q, "count": len(results), "results": results}


# ============================================================================
# 本期任务（Brief）与硬约束冲突检测
# ============================================================================


def _detect_brief_conflicts(account: Account, payload: BriefCreate, has_public_artifact: bool) -> list[dict[str, str]]:
    conflicts: list[dict[str, str]] = []
    if payload.deadline_minutes is not None and payload.budget_minutes > payload.deadline_minutes:
        conflicts.append(
            {
                "conflict": f"计划投入工时（{payload.budget_minutes} 分钟）大于距截止剩余时间（{payload.deadline_minutes} 分钟）",
                "minimal_adjustment": f"将本期可用工时收窄至 {payload.deadline_minutes} 分钟以内，或启用提前准备的可复用底材，否则去掉时效承诺。",
            }
        )
    if payload.primary_goal == "tool_use" and not has_public_artifact:
        conflicts.append(
            {
                "conflict": "主目标选择了「工具使用」，但当前账号资产库中没有可公开引用的成品小工具",
                "minimal_adjustment": "若今天无法上线成品，建议先将主目标改为「收藏/有效讨论」做 20 分钟纸笔/表格小验证，系统不会把评论数算作工具使用数。",
            }
        )
    if any(k in (account.camera_privacy_limits or "") for k in ("不出镜", "不露脸", "纯录屏", "纯图文")) and "真人" in payload.production_mode:
        conflicts.append(
            {
                "conflict": f"账号隐私/出镜限制为「{account.camera_privacy_limits}」，与制作方式「{payload.production_mode}」冲突",
                "minimal_adjustment": "将制作方式改为「手部纸笔/录屏演示」或「图文页序」。",
            }
        )
    return conflicts


@router.get("/projects/{project_id}/briefs")
def list_briefs(project_id: str, account_id: str | None = None, db: Session = Depends(get_db)):
    q = db.query(Brief).filter(Brief.project_id == project_id)
    if account_id:
        q = q.filter(Brief.account_id == account_id)
    rows = q.order_by(Brief.created_at.desc()).limit(20).all()
    return [
        {
            "id": b.id,
            "project_id": b.project_id,
            "account_id": b.account_id,
            "version": b.version,
            "raw_input": b.raw_input,
            "summary": json.loads(b.summary_json or "{}"),
            "primary_goal": b.primary_goal,
            "guardrail_metric": b.guardrail_metric,
            "core_judgment": b.core_judgment,
            "required_scene": b.required_scene,
            "forbidden_zones": b.forbidden_zones,
            "platform": b.platform,
            "budget_minutes": b.budget_minutes,
            "deadline_minutes": b.deadline_minutes,
            "production_mode": b.production_mode,
            "locked_items": json.loads(b.locked_items_json or "[]"),
            "conflicts": json.loads(b.conflicts_json or "[]"),
            "created_at": b.created_at.isoformat(),
        }
        for b in rows
    ]


@router.post("/projects/{project_id}/briefs")
def create_brief(project_id: str, payload: BriefCreate, db: Session = Depends(get_db)):
    acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账号不存在或不属于当前项目")

    has_artifact = (
        db.query(Asset)
        .filter(
            Asset.project_id == project_id,
            Asset.revoked.is_(False),
            Asset.visibility == "public_quotable",
            Asset.asset_type == "artifact",
        )
        .count()
        > 0
    )

    prev_count = (
        db.query(Brief).filter(Brief.project_id == project_id, Brief.account_id == acc.id).count()
    )
    core_judgment = payload.core_judgment.strip() or payload.raw_input.strip()[:120]
    conflicts = _detect_brief_conflicts(acc, payload, has_artifact)
    summary = {
        "goal": payload.primary_goal,
        "guardrail": payload.guardrail_metric,
        "judgment": core_judgment,
        "scene": payload.required_scene or acc.audience_situation or "待在创作台进一步具象化",
        "forbidden": payload.forbidden_zones,
        "platform": payload.platform,
        "budget_minutes": payload.budget_minutes,
        "deadline_minutes": payload.deadline_minutes,
        "production_mode": payload.production_mode,
    }

    b = Brief(
        project_id=project_id,
        account_id=acc.id,
        version=prev_count + 1,
        raw_input=payload.raw_input.strip(),
        summary_json=json.dumps(summary, ensure_ascii=False),
        primary_goal=payload.primary_goal,
        guardrail_metric=payload.guardrail_metric,
        core_judgment=core_judgment,
        required_scene=payload.required_scene.strip(),
        forbidden_zones=payload.forbidden_zones.strip(),
        platform=payload.platform,
        budget_minutes=payload.budget_minutes,
        deadline_minutes=payload.deadline_minutes,
        production_mode=payload.production_mode,
        locked_items_json=json.dumps(payload.locked_items, ensure_ascii=False),
        conflicts_json=json.dumps(conflicts, ensure_ascii=False),
    )
    db.add(b)
    db.commit()
    db.refresh(b)
    return {
        "id": b.id,
        "version": b.version,
        "summary": summary,
        "conflicts": conflicts,
        "locked_items": payload.locked_items,
        "created_at": b.created_at.isoformat(),
    }
