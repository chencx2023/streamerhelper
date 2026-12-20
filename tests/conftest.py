from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app import db as app_db  # noqa: E402
from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services.llm import reset_llm_memory_cache  # noqa: E402
from app.services.seed import ensure_demo_project  # noqa: E402


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_kernelstudio.db"
    backup_dir = tmp_path / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    orig_db_path = settings.db_path
    orig_backup_dir = settings.backup_dir
    orig_offline = settings.offline_mode

    settings.db_path = str(db_file)
    settings.backup_dir = str(backup_dir)
    settings.offline_mode = True  # Default offline during unit tests to prove 100% offline capability
    reset_llm_memory_cache()

    app_db.reset_engine(db_file)
    app_db.init_db()
    with app_db.session_scope() as session:
        ensure_demo_project(session)

    with TestClient(app) as c:
        yield c

    reset_llm_memory_cache()
    settings.db_path = orig_db_path
    settings.backup_dir = orig_backup_dir
    settings.offline_mode = orig_offline
