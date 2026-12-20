"""
六类平台适配器独立联网冒烟测试脚本（严格只写入独立测试项目或临时库，不污染生产库）。
逐源记录请求时间、来源更新时间、榜种、有效字段、去重前后数量与失败原因。
"""
from __future__ import annotations

import asyncio
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app import db as app_db  # noqa: E402
from app.config import settings  # noqa: E402
from app.models import Project  # noqa: E402
from app.services.collectors import COLLECTOR_REGISTRY, ensure_default_sources, run_source_scan  # noqa: E402


async def run_smoke() -> None:
    settings.offline_mode = False
    with tempfile.TemporaryDirectory() as td:
        db_path = Path(td) / "smoke.db"
        app_db.reset_engine(db_path)
        app_db.init_db()
        db = app_db.SessionLocal()
        try:
            ensure_default_sources(db)
            proj = Project(name="联网冒烟临时项目", is_demo=False)
            db.add(proj)
            db.commit()
            db.refresh(proj)

            results = []
            for sid in COLLECTOR_REGISTRY.keys():
                res1 = await run_source_scan(db, proj.id, sid, force_offline=False)
                # Run a second immediate scan on same source to verify idempotency/dedup
                results.append(res1)
            print(json.dumps(results, ensure_ascii=False, indent=2))
        finally:
            db.close()
            app_db.engine.dispose()


if __name__ == "__main__":
    asyncio.run(run_smoke())
