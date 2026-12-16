"""Runtime configuration. Every setting can be overridden by an environment variable."""

from __future__ import annotations

import secrets
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

API_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = API_ROOT.parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", API_ROOT / ".env"),
        env_prefix="HUMSAFAR_",
        extra="ignore",
        populate_by_name=True,
    )

    # demo: in-process transactional store, no database. supabase: PostgreSQL.
    mode: Literal["demo", "supabase"] = "demo"
    data_dir: Path = API_ROOT / ".data"
    persist: bool = True

    session_secret: str = ""
    session_hours: int = 12
    cookie_secure: bool = False
    allowed_origins: str = "http://localhost:3100,http://127.0.0.1:3100"

    presenter_key: str = "humsafar-stage"
    demo_pin: str = "2580"
    demo_login: bool = True
    seed: int = 20260
    # Pin the demo to a date (YYYY-MM-DD). Empty means "today".
    demo_date: str = ""

    ai_provider: Literal["auto", "gemini", "openai", "none"] = "auto"
    ai_timeout_seconds: float = 12.0
    gemini_api_key: str = Field(default="", validation_alias="GEMINI_API_KEY")
    gemini_model: str = Field(default="gemini-3.5-flash-lite", validation_alias="GEMINI_MODEL")
    openai_api_key: str = Field(default="", validation_alias="OPENAI_API_KEY")
    openai_model: str = Field(default="gpt-6-luna", validation_alias="OPENAI_MODEL")
    openai_stt_model: str = Field(default="gpt-transcribe", validation_alias="OPENAI_STT_MODEL")

    database_url: str = Field(default="", validation_alias="DATABASE_URL")
    supabase_url: str = Field(default="", validation_alias="SUPABASE_URL")
    supabase_anon_key: str = Field(default="", validation_alias="SUPABASE_ANON_KEY")
    supabase_jwt_secret: str = Field(default="", validation_alias="SUPABASE_JWT_SECRET")

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    def resolved_secret(self) -> str:
        """Use the configured secret, or create one per install for local demo mode."""
        if self.session_secret:
            return self.session_secret
        if self.mode != "demo":
            raise RuntimeError("HUMSAFAR_SESSION_SECRET must be set outside demo mode")
        if not self.persist:
            return _EPHEMERAL_SECRET
        path = self.data_dir / "session.key"
        if not path.exists():
            self.data_dir.mkdir(parents=True, exist_ok=True)
            path.write_text(secrets.token_urlsafe(48), encoding="utf-8")
        return path.read_text(encoding="utf-8").strip()


_EPHEMERAL_SECRET = secrets.token_urlsafe(48)


@lru_cache
def get_settings() -> Settings:
    return Settings()
