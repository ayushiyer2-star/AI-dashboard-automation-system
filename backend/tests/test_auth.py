from __future__ import annotations

import os

import pytest
from conftest import SALES, FakeAnthropic
from fastapi.testclient import TestClient

from app.ai.client import ClaudeGateway
from app.core.config import Settings, get_settings
from app.main import create_app


def _auth_app():
    settings = get_settings().model_copy(update={"auth_enabled": True})
    app = create_app(settings, claude=ClaudeGateway(settings, client=FakeAnthropic()))
    app.dependency_overrides[get_settings] = lambda: settings
    return app


def test_auth_flow_and_rbac():
    with TestClient(_auth_app()) as c:
        assert c.get("/api/v1/auth/config").json() == {"auth_enabled": True}
        assert c.get("/api/v1/datasets").status_code == 401
        assert c.post("/api/v1/auth/login", json={"email": "admin@dashboard.local", "password": "nope"}).status_code == 401

        tok = c.post("/api/v1/auth/login", json={"email": "admin@dashboard.local", "password": os.environ["ADMIN_PASSWORD"]}).json()
        admin = {"Authorization": f"Bearer {tok['access_token']}"}
        assert c.get("/api/v1/auth/me", headers=admin).json()["role"] == "admin"

        r = c.post("/api/v1/users", headers=admin,
                   json={"email": "viewer@acme.com", "name": "Vee", "role": "viewer", "password": "password123"})
        assert r.status_code == 201
        vt = c.post("/api/v1/auth/login", json={"email": "viewer@acme.com", "password": "password123"}).json()
        viewer = {"Authorization": f"Bearer {vt['access_token']}"}
        assert c.put("/api/v1/datasets", headers=viewer, json=SALES).status_code == 403  # viewers can't write
        assert c.get("/api/v1/users", headers=viewer).status_code == 403
        assert c.put("/api/v1/datasets", headers=admin, json=SALES).status_code == 200


@pytest.mark.parametrize("value", ["", "too-short", "replace-with-a-long-random-string-of-at-least-32-chars"])
def test_auth_refuses_to_start_without_a_private_jwt_secret(value):
    settings = Settings(auth_enabled=True, jwt_secret=value)
    app = create_app(settings, claude=ClaudeGateway(settings, client=FakeAnthropic()))
    with pytest.raises(RuntimeError, match="JWT_SECRET"), TestClient(app):
        pass


def test_first_admin_needs_a_private_password():
    settings = Settings(auth_enabled=True, admin_email="new@dashboard.local", admin_password="change-me-now")
    app = create_app(settings, claude=ClaudeGateway(settings, client=FakeAnthropic()))
    with pytest.raises(RuntimeError, match="ADMIN_PASSWORD"), TestClient(app):
        pass


def test_settings_repr_hides_secrets():
    url = "postgresql+psycopg://u:hunter2secret@db/x"
    assert "hunter2secret" not in repr(Settings(database_url=url, jwt_secret="hunter2secret" * 3))
