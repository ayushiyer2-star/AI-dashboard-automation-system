from __future__ import annotations

import os
import secrets
import tempfile
from types import SimpleNamespace
from typing import Any

import pytest

_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["ENVIRONMENT"] = "test"
os.environ["SERVE_FRONTEND"] = "false"
os.environ["JWT_SECRET"] = secrets.token_hex(32)
os.environ["ADMIN_PASSWORD"] = secrets.token_hex(8)
os.environ.pop("ANTHROPIC_API_KEY", None)

# Tests must not read the developer's .env (real API key, admin password, ...).
from app.core import config as _config  # noqa: E402

_config.Settings.model_config["env_file"] = None
_config.get_settings.cache_clear()

from fastapi.testclient import TestClient  # noqa: E402

from app.ai.client import ClaudeGateway  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.main import create_app  # noqa: E402

SALES = {
    "name": "Sales",
    "source": "sample",
    "columns": ["month", "region", "revenue", "units"],
    "types": {"month": "str", "region": "str", "revenue": "num", "units": "num"},
    "rows": [
        ["Jan", "North", 100, 10], ["Jan", "South", 80, 9],
        ["Feb", "North", 120, 12], ["Feb", "South", 70, 8],
        ["Mar", "North", 150, 15], ["Mar", "South", 60, 7],
    ],
}


def block(type_: str, **kw: Any) -> SimpleNamespace:
    return SimpleNamespace(type=type_, **kw)


def message(content: list, stop_reason: str = "end_turn", model: str = "claude-opus-5-5") -> SimpleNamespace:
    return SimpleNamespace(content=content, stop_reason=stop_reason, model=model, stop_details=None,
                           usage=SimpleNamespace(input_tokens=100, output_tokens=20,
                                                 cache_read_input_tokens=0, cache_creation_input_tokens=0))


class FakeMessages:
    def __init__(self, script: list):
        self.script = script
        self.calls: list[dict] = []

    async def create(self, **kwargs):
        self.calls.append(kwargs)
        return self.script.pop(0)


class FakeAnthropic:
    """Stands in for anthropic.AsyncAnthropic; returns scripted responses in order."""

    def __init__(self, script: list | None = None):
        self.messages = FakeMessages(script if script is not None else [])
        self.beta = SimpleNamespace(messages=self.messages)
        self.models = SimpleNamespace(retrieve=self._retrieve)

    async def _retrieve(self, model):
        return SimpleNamespace(id=model, display_name="Claude Opus 5.5")


@pytest.fixture
def fake():
    return FakeAnthropic()


@pytest.fixture
def client(fake):
    settings = get_settings()
    app = create_app(settings, claude=ClaudeGateway(settings, client=fake))
    with TestClient(app) as c:
        yield c


@pytest.fixture
def dataset(client):
    r = client.put("/api/v1/datasets", json=SALES)
    assert r.status_code == 200, r.text
    return r.json()
