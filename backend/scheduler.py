"""
独立 APScheduler 3.x 巡检调度进程（与 FastAPI API worker 严格分离，避免多 worker 重复调度）。
使用与手动巡检相同的幂等键与租约逻辑，避免并发重复写入或重复付费。
"""
from __future__ import annotations

import asyncio
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from apscheduler.schedulers.blocking import BlockingScheduler

from app.config import settings
from app import db as app_db
from app.models import Project, SystemSetting
from app.services.collectors import COLLECTOR_REGISTRY, ensure_default_sources, run_source_scan
from app.services.tasks import create_or_get_job, emit_job_event, scan_idempotency_key

logging.basicConfig(level=logging.INFO, format="%(asctime)s [scheduler] %(levelname)s %(message)s")
logger = logging.getLogger("kernelstudio.scheduler")

_active_scheduler: BlockingScheduler | None = None
_active_interval_minutes: int | None = None


def _read_configured_interval(db) -> int:
    row = db.query(SystemSetting).filter(SystemSetting.key == "poll_interval_minutes").first()
    if row:
        try:
            val = int(row.value)
            if 5 <= val <= 1440:
                return val
        except ValueError:
            pass
    return max(5, settings.poll_interval_minutes)


async def _poll_once() -> None:
    if settings.offline_mode:
        logger.info("当前为离线模式，跳过定时外网巡检")
        return

    db = app_db.SessionLocal()
    try:
        global _active_interval_minutes
        configured_interval = _read_configured_interval(db)
        if _active_scheduler is not None and _active_interval_minutes != configured_interval:
            _active_scheduler.reschedule_job("kernelstudio_radar_poll", trigger="interval", minutes=configured_interval)
            _active_interval_minutes = configured_interval
            logger.info("检测到配置变更，已动态调整定时巡检间隔为 %d 分钟", configured_interval)

        sources = ensure_default_sources(db)
        enabled_ids = [s.id for s in sources if s.enabled and s.id in COLLECTOR_REGISTRY]
        if not enabled_ids:
            logger.info("所有数据源均已停用，跳过本轮定时巡检")
            return

        real_projects = db.query(Project).filter(Project.is_demo.is_(False), Project.archived.is_(False)).all()
        if not real_projects:
            logger.info("暂无活跃真实项目，跳过巡检")
            return

        for proj in real_projects:
            ikey = scan_idempotency_key(proj.id, bucket_minutes=10)
            job, created = create_or_get_job(db, proj.id, ikey, "scan", lease_owner="apscheduler_process")
            if not created:
                logger.info("项目 %s 本时段已存在巡检任务 %s（含手动或定时），跳过重复执行", proj.id, job.id)
                continue
            try:
                job.status = "running"
                db.commit()
                for sid in enabled_ids:
                    db.refresh(job)
                    if job.status == "cancelled":
                        logger.info("项目 %s 定时巡检任务 %s 已被取消", proj.id, job.id)
                        break
                    res = await run_source_scan(db, proj.id, sid)
                    emit_job_event(db, job.id, proj.id, "source_status", res)
                else:
                    job.status = "completed"
                    db.commit()
                    emit_job_event(db, job.id, proj.id, "done", {"scheduled": True})
                    logger.info("完成项目 %s 定时巡检（启用源 %d 个）", proj.id, len(enabled_ids))
            except Exception as exc:
                logger.exception("项目 %s 定时巡检异常: %s", proj.id, exc)
                job.status = "failed"
                job.error_message = str(exc)[:300]
                db.commit()
                emit_job_event(db, job.id, proj.id, "error", {"error": str(exc)[:300]})
    finally:
        db.close()


def run_poll_job() -> None:
    asyncio.run(_poll_once())


def main() -> None:
    global _active_scheduler, _active_interval_minutes
    app_db.init_db()
    db = app_db.SessionLocal()
    try:
        interval = _read_configured_interval(db)
    finally:
        db.close()
    sched = BlockingScheduler(timezone="UTC")
    _active_scheduler = sched
    _active_interval_minutes = interval
    sched.add_job(run_poll_job, "interval", minutes=interval, id="kernelstudio_radar_poll", max_instances=1)
    logger.info("KernelStudio 独立调度进程已启动，巡检间隔 %d 分钟", interval)
    try:
        sched.start()
    except (KeyboardInterrupt, SystemExit):
        logger.info("调度进程已安全退出")


if __name__ == "__main__":
    main()
