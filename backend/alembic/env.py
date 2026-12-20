from __future__ import annotations

import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, pool

from app.config import settings
from app.db import Base, init_fts_tables
from app import models  # noqa: F401

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def get_url() -> str:
    env_db = os.getenv("KERNELSTUDIO_DB_PATH")
    if env_db:
        from pathlib import Path

        p = Path(env_db)
        if not p.is_absolute():
            p = settings.resolved_db_path.parent.parent / p
        p.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{p.as_posix()}"
    return f"sqlite:///{settings.resolved_db_path.as_posix()}"


def _include_object(_object, name, type_, _reflected, _compare_to):
    if type_ == "table" and name and (name == "search_index" or name.startswith("search_index_")):
        return False
    return True


def run_migrations_offline() -> None:
    url = get_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        include_object=_include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = get_url()
    connectable = engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_object=_include_object,
        )
        with context.begin_transaction():
            context.run_migrations()
    init_fts_tables(connectable)


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
