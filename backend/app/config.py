"""Environment-backed configuration for CampusOps AI."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(REPO_ROOT / ".env", override=False)


def _default_model_for_provider(provider: str) -> str:
    if provider == "gemini":
        return "gemini-2.5-flash"
    if provider == "openai":
        return "gpt-4o-mini"
    return ""


@dataclass(frozen=True)
class Settings:
    database_path: Path
    frontend_dist_dir: Path
    ai_provider: str
    ai_model: str
    ai_api_key: str
    ai_timeout_seconds: float
    cors_origins: tuple[str, ...]

    @property
    def ai_configured(self) -> bool:
        return bool(self.ai_provider and self.ai_api_key)

    @property
    def sqlite_url(self) -> str:
        return f"sqlite:///{self.database_path.resolve().as_posix()}"


def get_settings() -> Settings:
    raw_db = os.getenv("DATABASE_PATH", "").strip()
    db_path = Path(raw_db) if raw_db else REPO_ROOT / "data" / "campusops.db"

    raw_dist = os.getenv("FRONTEND_DIST_DIR", "").strip()
    dist_dir = Path(raw_dist) if raw_dist else REPO_ROOT / "frontend" / "dist"

    provider = os.getenv("AI_PROVIDER", "").strip().lower()
    model = os.getenv("AI_MODEL", "").strip() or _default_model_for_provider(provider)
    api_key = os.getenv("AI_API_KEY", "").strip()

    try:
        timeout = float(os.getenv("AI_TIMEOUT_SECONDS", "20"))
    except ValueError:
        timeout = 20.0
    timeout = max(1.0, min(timeout, 60.0))

    raw_origins = os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    )
    origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip())

    return Settings(
        database_path=db_path,
        frontend_dist_dir=dist_dir,
        ai_provider=provider,
        ai_model=model,
        ai_api_key=api_key,
        ai_timeout_seconds=timeout,
        cors_origins=origins,
    )
