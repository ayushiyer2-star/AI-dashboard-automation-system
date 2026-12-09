"""Application settings, loaded from environment variables / .env (12-factor)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[3]  # project root (contains backend/, frontend/)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(BASE_DIR / ".env", BASE_DIR / "backend" / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ---- app ----
    app_name: str = "Dashboard Automation"
    environment: Literal["development", "staging", "production", "test"] = "development"
    log_level: str = "INFO"
    api_prefix: str = "/api/v1"
    # NoDecode: comma-separated values in .env are split by _split_csv instead of being parsed as JSON
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=lambda: ["http://localhost:8000", "http://localhost:8080"])
    serve_frontend: bool = True
    frontend_dir: Path = BASE_DIR / "frontend"

    # ---- database ----
    # PostgreSQL in docker/prod, e.g. postgresql+psycopg://dashboard:dashboard@db:5432/dashboard
    database_url: str = f"sqlite:///{(BASE_DIR / 'backend' / 'app.db').as_posix()}"
    db_echo: bool = False
    max_dataset_rows: int = 250_000

    # ---- auth / RBAC ----
    auth_enabled: bool = False  # off = every request runs as a local dev admin
    jwt_secret: SecretStr = SecretStr("dev-only-insecure-secret-change-me-in-production")
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 8
    admin_email: str = "admin@dashboard.local"
    admin_password: SecretStr = SecretStr("admin")
    admin_name: str = "Admin"

    # ---- AI layer (Claude API) ----
    anthropic_api_key: SecretStr | None = None  # falls back to the SDK's own credential resolution
    claude_model: str = "claude-opus-5-5"
    claude_allowed_models: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]
    )
    claude_effort: Literal["low", "medium", "high", "xhigh", "max"] = "medium"
    claude_max_tokens: int = 16000
    claude_timeout_seconds: float = 120.0
    claude_max_retries: int = 2
    claude_refusal_fallback: bool = True  # server-side fallbacks="default" on refusal
    ai_max_tool_iterations: int = 8
    ai_rate_limit_per_minute: int = 30

    @field_validator("cors_origins", "claude_allowed_models", mode="before")
    @classmethod
    def _split_csv(cls, v):
        if isinstance(v, str) and not v.strip().startswith("["):
            return [s.strip() for s in v.split(",") if s.strip()]
        return v

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
