"""Shared FastAPI dependencies: DB session, current user, RBAC guards, rate limiting, AI service."""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.ai.client import ClaudeGateway
from app.ai.service import AIService
from app.core.config import Settings, get_settings
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import User

DbDep = Annotated[Session, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]

_bearer = HTTPBearer(auto_error=False)

# Role hierarchy: higher index = more privileges.
ROLE_RANK = {"viewer": 0, "analyst": 1, "editor": 2, "admin": 3}
DEV_USER = User(id="dev-admin", email="dev@dashboard.local", name="Local Admin", role="admin", is_active=True)


def get_current_user(
    db: DbDep,
    settings: SettingsDep,
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    if not settings.auth_enabled:
        return DEV_USER
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", {"WWW-Authenticate": "Bearer"})
    try:
        payload = decode_access_token(creds.credentials)
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token", {"WWW-Authenticate": "Bearer"})
    user = db.get(User, payload.get("sub"))
    if not user or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User inactive or not found")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_role(min_role: str):
    def _guard(user: CurrentUser) -> User:
        if ROLE_RANK.get(user.role, -1) < ROLE_RANK[min_role]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Requires role '{min_role}' or higher")
        return user

    return _guard


def owner_scope(user: User) -> str | None:
    """Admins see everything; everyone else sees their own records. None = no owner filter."""
    return None if user.role == "admin" or user.id == DEV_USER.id else user.id


# ---------------- rate limiting (per user, sliding window, in-process) ----------------
class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window: float = 60.0) -> None:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > window:
                q.popleft()
            if len(q) >= limit:
                retry = int(window - (now - q[0])) + 1
                raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "AI rate limit exceeded",
                                    {"Retry-After": str(retry)})
            q.append(now)


_ai_limiter = RateLimiter()


def ai_rate_limit(user: CurrentUser, settings: SettingsDep) -> None:
    _ai_limiter.check(user.id, settings.ai_rate_limit_per_minute)


# ---------------- AI service ----------------
def get_gateway(request: Request) -> ClaudeGateway:
    return request.app.state.claude


def get_ai_service(
    db: DbDep, settings: SettingsDep, user: CurrentUser,
    gateway: Annotated[ClaudeGateway, Depends(get_gateway)],
) -> AIService:
    return AIService(settings, gateway, db, user)


AIServiceDep = Annotated[AIService, Depends(get_ai_service)]
