from __future__ import annotations

import asyncio
import json
from typing import Any, AsyncGenerator

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import db as app_db
from app.models import JobEvent, JobTask, utcnow


def scan_idempotency_key(project_id: str, bucket_minutes: int = 10) -> str:
    """Shared idempotency key between manual scans and APScheduler to prevent concurrent duplicate scans."""
    now = utcnow()
    slot = (now.minute // bucket_minutes) * bucket_minutes
    bucket = f"{now.strftime('%Y%m%d%H')}{slot:02d}"
    return f"scan:{project_id}:{bucket}"


def create_or_get_job(
    db: Session,
    project_id: str,
    idempotency_key: str,
    task_type: str,
    lease_owner: str = "api_worker",
) -> tuple[JobTask, bool]:
    """
    Idempotent persistent task creation with unique key & lease.
    Returns (job, created_new).
    Handles concurrent race conditions safely via IntegrityError fallback.
    """
    existing = db.query(JobTask).filter(JobTask.idempotency_key == idempotency_key).first()
    if existing is not None:
        return existing, False

    job = JobTask(
        project_id=project_id,
        idempotency_key=idempotency_key,
        task_type=task_type,
        status="pending",
        lease_owner=lease_owner,
        heartbeat_at=utcnow(),
    )
    db.add(job)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raced = db.query(JobTask).filter(JobTask.idempotency_key == idempotency_key).first()
        if raced is not None:
            return raced, False
        raise
    db.refresh(job)
    return job, True


def emit_job_event(
    db: Session,
    job_id: str,
    project_id: str,
    event_type: str,
    payload: dict[str, Any],
) -> JobEvent:
    last = (
        db.query(JobEvent)
        .filter(JobEvent.job_id == job_id)
        .order_by(JobEvent.seq.desc())
        .first()
    )
    next_seq = (last.seq + 1) if last else 1
    ev = JobEvent(
        job_id=job_id,
        project_id=project_id,
        seq=next_seq,
        event_type=event_type,
        payload_json=json.dumps(payload, ensure_ascii=False),
    )
    db.add(ev)
    job = db.query(JobTask).filter(JobTask.id == job_id).first()
    if job:
        job.heartbeat_at = utcnow()
    db.commit()
    db.refresh(ev)
    return ev


def cancel_job(db: Session, project_id: str, job_id: str) -> JobTask | None:
    job = db.query(JobTask).filter(JobTask.id == job_id, JobTask.project_id == project_id).first()
    if not job:
        return None
    if job.status in ("pending", "running"):
        emit_job_event(db, job.id, project_id, "cancelled", {"message": "用户已中止任务"})
        job = db.query(JobTask).filter(JobTask.id == job_id, JobTask.project_id == project_id).first()
        if job:
            job.status = "cancelled"
            job.updated_at = utcnow()
            db.commit()
    return job


async def sse_event_stream(
    project_id: str,
    job_id: str,
    last_event_id: int = 0,
    max_wait_seconds: float = 180.0,
) -> AsyncGenerator[str, None]:
    """
    SSE generator strictly scoped to project_id with Last-Event-ID sequence resume!
    Supports disconnect recovery, page refresh recovery, and periodic keepalives for long scans/LLM jobs.
    """
    cursor_seq = last_event_id
    elapsed = 0.0
    since_last_yield = 0.0
    poll_interval = 0.25

    while elapsed <= max_wait_seconds:
        db = app_db.SessionLocal()
        try:
            job = db.query(JobTask).filter(JobTask.id == job_id, JobTask.project_id == project_id).first()
            if not job:
                yield f"event: error\ndata: {json.dumps({'error': '任务不存在或不属于当前项目'}, ensure_ascii=False)}\n\n"
                return

            events = (
                db.query(JobEvent)
                .filter(
                    JobEvent.job_id == job_id,
                    JobEvent.project_id == project_id,
                    JobEvent.seq > cursor_seq,
                )
                .order_by(JobEvent.seq.asc())
                .all()
            )
            for ev in events:
                cursor_seq = ev.seq
                since_last_yield = 0.0
                yield f"id: {ev.seq}\nevent: {ev.event_type}\ndata: {ev.payload_json}\n\n"

            if job.status in ("completed", "failed", "cancelled"):
                return
        finally:
            db.close()

        if since_last_yield >= 10.0:
            since_last_yield = 0.0
            yield ": keepalive\n\n"

        await asyncio.sleep(poll_interval)
        elapsed += poll_interval
        since_last_yield += poll_interval
