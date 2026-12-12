"""Password hashing (PBKDF2, stdlib) and JWT access tokens."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from datetime import UTC, datetime, timedelta

import jwt

from app.core.config import get_settings

_ITERATIONS = 390_000
_EPHEMERAL_KEY = secrets.token_urlsafe(48)


def _signing_key() -> str:
    """JWT_SECRET, or a per-process random key when unset (startup requires it if auth is on)."""
    configured = get_settings().jwt_secret
    return configured.get_secret_value() if configured else _EPHEMERAL_KEY


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _ITERATIONS)
    return f"pbkdf2_sha256${_ITERATIONS}${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        algo, iters, salt_b64, digest_b64 = encoded.split("$")
        if algo != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(salt_b64), int(iters))
        return hmac.compare_digest(digest, base64.b64decode(digest_b64))
    except (ValueError, TypeError):
        return False


def create_access_token(subject: str, role: str) -> str:
    s = get_settings()
    now = datetime.now(UTC)
    payload = {"sub": subject, "role": role, "iat": now, "exp": now + timedelta(minutes=s.jwt_expire_minutes)}
    return jwt.encode(payload, _signing_key(), algorithm=s.jwt_algorithm)


def decode_access_token(token: str) -> dict:
    s = get_settings()
    return jwt.decode(token, _signing_key(), algorithms=[s.jwt_algorithm])
