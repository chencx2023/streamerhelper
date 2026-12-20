from __future__ import annotations

import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = os.getenv("KERNELSTUDIO_HOST", "127.0.0.1")
    port: int = int(os.getenv("KERNELSTUDIO_PORT", "8000"))
    db_path: str = os.getenv("KERNELSTUDIO_DB_PATH", str(ROOT_DIR / "data" / "kernelstudio.db"))
    backup_dir: str = os.getenv("KERNELSTUDIO_BACKUP_DIR", str(ROOT_DIR / "data" / "backups"))
    allowed_origins: str = os.getenv(
        "KERNELSTUDIO_ALLOWED_ORIGINS",
        "http://127.0.0.1:3000,http://localhost:3000,http://127.0.0.1:3001,http://localhost:3001",
    )
    offline_mode: bool = os.getenv("KERNELSTUDIO_OFFLINE_MODE", "false").lower() == "true"
    poll_interval_minutes: int = int(os.getenv("KERNELSTUDIO_POLL_INTERVAL_MINUTES", "30"))
    dsh_internal_url: str = os.getenv("DSH_INTERNAL_URL", "http://127.0.0.1:3080")

    # LLM defaults (read only on server; never echoed back in plaintext)
    llm_provider: str = os.getenv("LLM_PROVIDER", "local")
    llm_base_url: str = os.getenv("LLM_BASE_URL", "")
    llm_model: str = os.getenv("LLM_MODEL", "")
    llm_api_key: str = os.getenv("LLM_API_KEY", "")
    llm_daily_budget_usd: float = float(os.getenv("LLM_DAILY_BUDGET_USD", "2.0"))
    llm_per_task_budget_usd: float = float(os.getenv("LLM_PER_TASK_BUDGET_USD", "0.3"))

    @property
    def resolved_db_path(self) -> Path:
        p = Path(self.db_path)
        if not p.is_absolute():
            p = ROOT_DIR / p
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def resolved_backup_dir(self) -> Path:
        p = Path(self.backup_dir)
        if not p.is_absolute():
            p = ROOT_DIR / p
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def origins_list(self) -> list[str]:
        raw_parts = [self.allowed_origins, os.getenv("ALLOWED_ORIGINS", ""), os.getenv("KERNELSTUDIO_ALLOWED_ORIGINS", "")]
        merged: list[str] = []
        for chunk in raw_parts:
            for item in chunk.split(","):
                cleaned = item.strip().rstrip("/")
                if cleaned and cleaned not in merged:
                    merged.append(cleaned)
        return merged


settings = Settings()
