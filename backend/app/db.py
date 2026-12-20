from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


class Base(DeclarativeBase):
    pass


def _configure_sqlite_pragma(dbapi_connection, _connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL;")
    cursor.execute("PRAGMA foreign_keys=ON;")
    cursor.execute("PRAGMA busy_timeout=5000;")
    cursor.execute("PRAGMA synchronous=NORMAL;")
    cursor.close()


def make_engine(db_path: Path | str | None = None) -> Engine:
    path = Path(db_path) if db_path is not None else settings.resolved_db_path
    path.parent.mkdir(parents=True, exist_ok=True)
    url = f"sqlite:///{path.as_posix()}"
    eng = create_engine(
        url,
        connect_args={"check_same_thread": False, "timeout": 10},
        pool_pre_ping=True,
    )
    event.listen(eng, "connect", _configure_sqlite_pragma)
    return eng


engine: Engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def reset_engine(db_path: Path | str) -> Engine:
    """Rebind global engine/SessionLocal (used for tests and verified backup restore)."""
    global engine, SessionLocal
    engine.dispose()
    engine = make_engine(db_path)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    return engine


def init_fts_tables(target_engine: Engine | None = None) -> None:
    eng = target_engine or engine
    with eng.begin() as conn:
        conn.execute(
            text(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
                    project_id UNINDEXED,
                    entity_type UNINDEXED,
                    entity_id UNINDEXED,
                    title,
                    body,
                    tokens,
                    tokenize = 'unicode61'
                );
                """
            )
        )


def init_db(target_engine: Engine | None = None) -> None:
    from app import models  # noqa: F401

    eng = target_engine or engine
    Base.metadata.create_all(bind=eng)
    init_fts_tables(eng)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def session_scope() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def create_sqlite_backup(src_path: Path, backup_dir: Path, label: str = "manual") -> Path:
    """Create a consistent SQLite snapshot using sqlite3 online backup API."""
    backup_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    safe_label = "".join(c for c in label if c.isalnum() or c in ("-", "_"))[:32] or "manual"
    dest = backup_dir / f"kernelstudio_{safe_label}_{ts}.sqlite"
    src_conn = sqlite3.connect(str(src_path))
    dst_conn = sqlite3.connect(str(dest))
    try:
        src_conn.backup(dst_conn)
        dst_conn.execute("PRAGMA integrity_check;")
    finally:
        dst_conn.close()
        src_conn.close()
    return dest


def verify_sqlite_backup(backup_path: Path) -> dict:
    if not backup_path.exists():
        raise FileNotFoundError(f"备份文件不存在: {backup_path}")
    conn = sqlite3.connect(str(backup_path))
    try:
        integrity = conn.execute("PRAGMA integrity_check;").fetchone()[0]
        tables = [
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
            ).fetchall()
        ]
        counts = {}
        for t in ("projects", "accounts", "assets", "recommendations", "kanban_items", "publish_records"):
            if t in tables:
                counts[t] = conn.execute(f"SELECT COUNT(*) FROM {t};").fetchone()[0]
        return {"ok": integrity == "ok", "integrity": integrity, "tables": len(tables), "counts": counts}
    finally:
        conn.close()


def restore_sqlite_backup(backup_path: Path, dest_path: Path) -> dict:
    """Verify backup integrity, then atomically restore into dest_path using SQLite backup API."""
    check = verify_sqlite_backup(backup_path)
    if not check["ok"]:
        raise ValueError(f"备份校验失败: {check['integrity']}")
    engine.dispose()
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    # Remove lingering WAL/SHM files when unlocked; sqlite3.backup() remains safe even if locked on Windows
    for suffix in ("-wal", "-shm"):
        p = Path(str(dest_path) + suffix)
        if p.exists():
            try:
                p.unlink()
            except PermissionError:
                pass
    src_conn = sqlite3.connect(str(backup_path))
    dst_conn = sqlite3.connect(str(dest_path))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()
    reset_engine(dest_path)
    init_fts_tables()
    return verify_sqlite_backup(dest_path)
