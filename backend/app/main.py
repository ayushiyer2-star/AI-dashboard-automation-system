"""FastAPI application factory."""

from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from app.ai.client import AIError, AIRefusal, ClaudeGateway
from app.api.v1 import ai, auth, data, health
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging, request_id_var
from app.core.security import hash_password
from app.db.session import SessionLocal, init_db
from app.models import User
from app.services.analytics import AnalyticsError

log = logging.getLogger("app")


def _seed_admin(settings: Settings) -> None:
    if not settings.auth_enabled:
        return
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == settings.admin_email.lower())):
            return
        db.add(User(email=settings.admin_email.lower(), name=settings.admin_name, role="admin",
                    password_hash=hash_password(settings.admin_password.get_secret_value())))
        db.commit()
        log.info("seeded admin user %s", settings.admin_email)


def create_app(settings: Settings | None = None, claude: ClaudeGateway | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        init_db()
        _seed_admin(settings)
        if settings.environment == "production" and settings.jwt_secret.get_secret_value().startswith("dev-only-insecure"):
            log.warning("JWT_SECRET is the default value; set a strong secret in production")
        log.info("API started (model=%s, auth=%s)", settings.claude_model, settings.auth_enabled)
        yield

    app = FastAPI(
        title=f"{settings.app_name} API",
        version="2.0.0",
        description="Enterprise AI dashboard automation: datasets, dashboards and a Claude-powered analytics layer.",
        lifespan=lifespan,
        docs_url=f"{settings.api_prefix}/docs",
        openapi_url=f"{settings.api_prefix}/openapi.json",
    )
    app.state.settings = settings
    app.state.claude = claude or ClaudeGateway(settings)

    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
        allow_methods=["*"], allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
        token = request_id_var.set(rid)
        start = time.perf_counter()
        try:
            response = await call_next(request)
            response.headers["x-request-id"] = rid
            response.headers["x-content-type-options"] = "nosniff"
            response.headers["referrer-policy"] = "same-origin"
            if request.url.path.startswith(settings.api_prefix):
                log.info("request", extra={"method": request.method, "path": request.url.path,
                                           "status": response.status_code,
                                           "duration_ms": round((time.perf_counter() - start) * 1000, 1)})
            return response
        finally:
            request_id_var.reset(token)

    @app.exception_handler(AIError)
    async def _ai_error(_: Request, exc: AIError):
        body = {"detail": exc.message, "code": exc.code}
        if isinstance(exc, AIRefusal):
            body["category"] = exc.category
        return JSONResponse(body, status_code=exc.status_code)

    @app.exception_handler(AnalyticsError)
    async def _analytics_error(_: Request, exc: AnalyticsError):
        return JSONResponse({"detail": str(exc), "code": "analytics_error"}, status_code=422)

    for r in (health.router, auth.router, data.router, ai.router):
        app.include_router(r, prefix=settings.api_prefix)

    # Serve the SPA from the same origin in dev / single-container deployments (nginx serves it in docker-compose).
    if settings.serve_frontend and settings.frontend_dir.exists():
        app.mount("/", StaticFiles(directory=settings.frontend_dir, html=True), name="frontend")

    return app


app = create_app()
