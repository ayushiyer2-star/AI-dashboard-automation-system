from __future__ import annotations

from conftest import SALES, FakeAnthropic
from fastapi.testclient import TestClient

from app.ai.client import ClaudeGateway
from app.core.config import get_settings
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

        tok = c.post("/api/v1/auth/login", json={"email": "admin@dashboard.local", "password": "admin"}).json()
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
