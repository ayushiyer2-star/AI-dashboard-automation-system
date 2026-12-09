from __future__ import annotations

from fastapi import APIRouter, Request
from sqlalchemy import text

from app.api.deps import DbDep, SettingsDep

router = APIRouter(tags=["health"])


@router.get("/health")
def health(settings: SettingsDep) -> dict:
    """Liveness: the process is up."""
    return {"status": "ok", "app": settings.app_name, "environment": settings.environment}


@router.get("/health/ready")
def ready(db: DbDep, settings: SettingsDep, request: Request) -> dict:
    """Readiness: database reachable; reports AI configuration (without calling the API)."""
    db.execute(text("SELECT 1"))
    return {
        "status": "ready",
        "database": "postgresql" if not settings.is_sqlite else "sqlite",
        "ai": {"provider": "anthropic", "model": settings.claude_model,
               "configured": request.app.state.claude.configured},
    }
