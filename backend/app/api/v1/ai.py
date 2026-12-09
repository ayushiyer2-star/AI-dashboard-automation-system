"""AI endpoints (Claude). All grounded in stored datasets; every call is rate limited and audited."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select

from app.api.deps import AIServiceDep, CurrentUser, DbDep, ai_rate_limit, require_role
from app.api.v1.data import get_owned_dataset
from app.models import AIRequestLog
from app.schemas import (
    AIStatus,
    AskRequest,
    AskResponse,
    DashboardSpec,
    DashboardSpecRequest,
    InsightsRequest,
    InsightsResponse,
    ReportRequest,
    ReportResponse,
)

router = APIRouter(prefix="/ai", tags=["ai"])
limited = [Depends(ai_rate_limit)]


@router.get("/status", response_model=AIStatus)
async def ai_status(svc: AIServiceDep, probe: bool = False) -> AIStatus:
    return await svc.status(probe=probe)


@router.post("/ask", response_model=AskResponse, dependencies=limited)
async def ask(body: AskRequest, svc: AIServiceDep, db: DbDep, user: CurrentUser) -> AskResponse:
    ds = get_owned_dataset(db, user, body.dataset_id) if body.dataset_id else None
    return await svc.ask(body, ds)


@router.post("/dashboard-spec", response_model=DashboardSpec, dependencies=limited)
async def dashboard_spec(body: DashboardSpecRequest, svc: AIServiceDep, db: DbDep, user: CurrentUser) -> DashboardSpec:
    return await svc.dashboard_spec(body, get_owned_dataset(db, user, body.dataset_id))


@router.post("/insights", response_model=InsightsResponse, dependencies=limited)
async def insights(body: InsightsRequest, svc: AIServiceDep, db: DbDep, user: CurrentUser) -> InsightsResponse:
    return await svc.insights(body, get_owned_dataset(db, user, body.dataset_id))


@router.post("/report", response_model=ReportResponse, dependencies=limited)
async def report(body: ReportRequest, svc: AIServiceDep, db: DbDep, user: CurrentUser) -> ReportResponse:
    return await svc.report(body, get_owned_dataset(db, user, body.dataset_id))


@router.get("/usage", dependencies=[Depends(require_role("admin"))])
def usage(db: DbDep, days: int = 30) -> dict:
    """Token usage and outcomes per model/task over the last N days (admin)."""
    since = datetime.now(UTC) - timedelta(days=days)
    rows = db.execute(
        select(AIRequestLog.model, AIRequestLog.task, AIRequestLog.status, func.count(),
               func.sum(AIRequestLog.input_tokens), func.sum(AIRequestLog.output_tokens), func.avg(AIRequestLog.latency_ms))
        .where(AIRequestLog.created_at >= since)
        .group_by(AIRequestLog.model, AIRequestLog.task, AIRequestLog.status)
    ).all()
    return {"since": since.isoformat(), "rows": [
        {"model": m, "task": t, "status": s, "calls": c, "input_tokens": i or 0, "output_tokens": o or 0,
         "avg_latency_ms": round(lat or 0, 1)} for m, t, s, c, i, o, lat in rows]}
