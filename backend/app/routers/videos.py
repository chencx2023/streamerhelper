from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import ROOT_DIR
from app.db import get_db
from app.models import Account, Project, VideoReference
from app.services.security import SSRFBlockedError
from app.services.video_analyzer import (
    KEYFRAME_DIR,
    attach_video_reference_to_canvas,
    detect_media_capabilities,
    extract_and_analyze_video,
    reanalyze_video_reference,
    serialize_video_reference,
)

router = APIRouter(prefix="/api", tags=["video-references"])


class VideoExtractRequest(BaseModel):
    url: str = Field(default="", max_length=1500)
    manual_transcript: str = Field(default="", max_length=20000)
    title: str = Field(default="", max_length=240)
    platform: str = Field(default="", max_length=40)
    enable_asr: bool = True
    extract_keyframes: bool = True
    save_to_library: bool = True


class VideoReferencePatch(BaseModel):
    title: str | None = Field(default=None, max_length=240)
    transcript_text: str | None = Field(default=None, max_length=20000)
    is_saved: bool | None = None


class VideoToCanvasRequest(BaseModel):
    graph_id: str | None = None
    platform: str = "douyin"
    canvas_title: str | None = None
    account_id: str | None = None
    actor: str = "user"


def _require_project(db: Session, project_id: str) -> Project:
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="项目不存在")
    return proj


def _require_video_ref(db: Session, project_id: str, ref_id: str) -> VideoReference:
    ref = (
        db.query(VideoReference)
        .filter(VideoReference.id == ref_id, VideoReference.project_id == project_id)
        .first()
    )
    if not ref:
        raise HTTPException(status_code=404, detail="对标视频记录不存在或不属于当前项目")
    return ref


@router.get("/video-tools/capabilities")
def get_video_tool_capabilities():
    """Report local ffmpeg / whisper / yt-dlp readiness and install guide."""
    return detect_media_capabilities()


@router.get("/projects/{project_id}/video-references")
def list_video_references(
    project_id: str,
    platform: str | None = Query(default=None),
    keyword: str | None = Query(default=None),
    saved_only: bool = Query(default=True),
    limit: int = Query(default=40, ge=1, le=100),
    db: Session = Depends(get_db),
):
    _require_project(db, project_id)
    q = db.query(VideoReference).filter(VideoReference.project_id == project_id)
    if saved_only:
        q = q.filter(VideoReference.is_saved.is_(True))
    if platform and platform != "全部":
        q = q.filter(VideoReference.platform == platform)
    rows = q.order_by(VideoReference.updated_at.desc(), VideoReference.created_at.desc()).limit(limit).all()

    items = [serialize_video_reference(r) for r in rows]
    if keyword and keyword.strip():
        kw = keyword.strip().lower()
        items = [
            it
            for it in items
            if kw in it["title"].lower()
            or kw in it["author_name"].lower()
            or kw in (it["transcript"].get("text") or "").lower()
            or any(kw in str(t).lower() for t in (it["style_analysis"].get("style_tags") or []))
        ]
    return items


@router.post("/projects/{project_id}/video-references/extract")
async def extract_video_reference(
    project_id: str,
    payload: VideoExtractRequest,
    db: Session = Depends(get_db),
):
    _require_project(db, project_id)
    try:
        ref = await extract_and_analyze_video(
            db,
            project_id,
            raw_url=payload.url,
            manual_transcript=payload.manual_transcript,
            title_override=payload.title,
            platform_hint=payload.platform,
            enable_asr=payload.enable_asr,
            extract_keyframes=payload.extract_keyframes,
            save_to_library=payload.save_to_library,
        )
        return serialize_video_reference(ref)
    except SSRFBlockedError as exc:
        raise HTTPException(status_code=400, detail=f"链接安全校验拦截：{exc}") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"视频解析失败：{exc}") from exc


@router.get("/projects/{project_id}/video-references/{ref_id}")
def get_video_reference(project_id: str, ref_id: str, db: Session = Depends(get_db)):
    ref = _require_video_ref(db, project_id, ref_id)
    return serialize_video_reference(ref)


@router.patch("/projects/{project_id}/video-references/{ref_id}")
def patch_video_reference(
    project_id: str,
    ref_id: str,
    payload: VideoReferencePatch,
    db: Session = Depends(get_db),
):
    ref = _require_video_ref(db, project_id, ref_id)
    updated = reanalyze_video_reference(
        db,
        ref,
        transcript_text=payload.transcript_text,
        title=payload.title,
        is_saved=payload.is_saved,
    )
    return serialize_video_reference(updated)


@router.delete("/projects/{project_id}/video-references/{ref_id}")
def delete_video_reference(project_id: str, ref_id: str, db: Session = Depends(get_db)):
    ref = _require_video_ref(db, project_id, ref_id)
    # Clean up keyframe image safely if present
    if ref.keyframe_grid_path:
        try:
            candidate = (ROOT_DIR / ref.keyframe_grid_path).resolve()
            if candidate.is_relative_to(KEYFRAME_DIR.resolve()) and candidate.exists():
                candidate.unlink()
        except Exception:
            pass
    db.delete(ref)
    db.commit()
    return {"deleted": True, "id": ref_id}


@router.get("/projects/{project_id}/video-references/{ref_id}/keyframe-grid")
def get_video_keyframe_grid(project_id: str, ref_id: str, db: Session = Depends(get_db)):
    ref = _require_video_ref(db, project_id, ref_id)
    if not ref.keyframe_grid_path:
        raise HTTPException(status_code=404, detail="该视频尚未生成关键帧网格图")
    candidate = (ROOT_DIR / Path(ref.keyframe_grid_path)).resolve()
    allowed_dir = KEYFRAME_DIR.resolve()
    if not candidate.is_relative_to(allowed_dir) or not candidate.exists():
        raise HTTPException(status_code=404, detail="关键帧文件不存在")
    return FileResponse(str(candidate), media_type="image/jpeg")


@router.post("/projects/{project_id}/video-references/{ref_id}/to-canvas")
def send_video_reference_to_canvas(
    project_id: str,
    ref_id: str,
    payload: VideoToCanvasRequest,
    db: Session = Depends(get_db),
):
    ref = _require_video_ref(db, project_id, ref_id)
    account_id = payload.account_id
    if account_id:
        acc = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
        if not acc:
            raise HTTPException(status_code=404, detail="指定账号不属于当前项目")
    else:
        first_acc = (
            db.query(Account)
            .filter(Account.project_id == project_id)
            .order_by(Account.created_at.asc())
            .first()
        )
        account_id = first_acc.id if first_acc else None

    try:
        return attach_video_reference_to_canvas(
            db,
            project_id,
            ref,
            graph_id=payload.graph_id,
            platform=payload.platform,
            canvas_title=payload.canvas_title,
            account_id=account_id,
            actor=payload.actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
