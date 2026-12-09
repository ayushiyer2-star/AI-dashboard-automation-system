from __future__ import annotations

import json

from conftest import SALES, block, message

from app.services import analytics as an


# ---------------------------------------------------------------- analytics engine
def _t():
    return an.Table.of(SALES["columns"], SALES["types"], SALES["rows"])


def test_aggregate_grouped_and_filtered():
    res = an.aggregate(_t(), "revenue", "sum", group_by="region")
    assert res["total"] == 580
    assert res["groups"][0] == {"group": "North", "value": 370, "rows": 3}
    one = an.aggregate(_t(), "revenue", "avg", filters=[{"column": "region", "op": "eq", "value": "south"}])
    assert one["value"] == 70


def test_time_series_and_segment_change():
    ts = an.time_series(_t(), "revenue")
    assert ts["time_column"] == "month"
    assert ts["summary"]["first"]["value"] == 180 and ts["summary"]["last"]["value"] == 210
    sc = an.segment_change(_t(), "revenue", "region")
    assert sc["total_change"] == 30
    assert sc["segments"][0]["segment"] == "North" and sc["segments"][0]["delta"] == 50


def test_clean_pipeline():
    out = an.clean(["a", "b"], [[" x ", "1"], [" x ", "1"], ["y", None], ["z", "3"]], {"a": "str", "b": "num"})
    assert out["stats"]["duplicates_removed"] == 1
    assert out["rows"][0] == ["x", 1]
    assert out["rows"][1][1] == 2  # median of [1, 3]


def test_unknown_column_is_reported():
    try:
        an.aggregate(_t(), "profit", "sum")
    except an.AnalyticsError as exc:
        assert "Unknown column" in str(exc)
    else:
        raise AssertionError("expected AnalyticsError")


# ---------------------------------------------------------------- REST API
def test_health(client):
    assert client.get("/api/v1/health").json()["status"] == "ok"
    ready = client.get("/api/v1/health/ready").json()
    assert ready["status"] == "ready" and ready["ai"]["provider"] == "anthropic"


def test_dataset_and_dashboard_crud(client, dataset):
    ds_id = dataset["id"]
    assert dataset["row_count"] == 6
    assert any(d["id"] == ds_id for d in client.get("/api/v1/datasets").json())
    assert client.get(f"/api/v1/datasets/{ds_id}").json()["rows"][0] == ["Jan", "North", 100, 10]
    db = client.put("/api/v1/dashboards", json={"name": "Rev", "dataset_id": ds_id, "charts": ["bar"],
                                                 "mapping": {"x": "region", "y": "revenue"}, "rows": 6}).json()
    assert db["dataset_id"] == ds_id
    assert client.delete(f"/api/v1/datasets/{ds_id}").status_code == 204
    assert client.get(f"/api/v1/datasets/{ds_id}").status_code == 404
    assert all(d["id"] != db["id"] for d in client.get("/api/v1/dashboards").json())


def test_client_supplied_ids_are_upserted(client):
    body = {**SALES, "id": "idclient01"}
    assert client.put("/api/v1/datasets", json=body).json()["id"] == "idclient01"
    body["name"] = "Renamed"
    assert client.put("/api/v1/datasets", json=body).json()["name"] == "Renamed"


# ---------------------------------------------------------------- AI layer (Claude faked)
def test_ask_runs_tool_loop_and_grounds_answer(client, fake, dataset):
    fake.messages.script[:] = [
        message([block("tool_use", id="tu_1", name="aggregate",
                       input={"metric": "revenue", "agg": "sum", "group_by": "region"})], stop_reason="tool_use"),
        message([block("text", text="**North** leads with **370** revenue.")]),
    ]
    r = client.post("/api/v1/ai/ask", json={"question": "Which region leads?", "dataset_id": dataset["id"]})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["answer"].startswith("**North**")
    assert body["tool_calls"][0]["tool"] == "aggregate"
    assert body["usage"]["input_tokens"] == 200

    first, second = fake.messages.calls
    assert first["model"] == "claude-opus-5-5"
    assert first["fallbacks"] == "default" and first["betas"] == ["server-side-fallback-2026-07-01"]
    assert {t["name"] for t in first["tools"]} >= {"aggregate", "time_series"}
    tool_result = second["messages"][-1]["content"][0]
    assert tool_result["type"] == "tool_result" and tool_result["tool_use_id"] == "tu_1"
    assert json.loads(tool_result["content"])["groups"][0]["group"] == "North"


def test_ask_without_dataset_uses_context_only(client, fake):
    fake.messages.script[:] = [message([block("text", text="Sprint is **80%** complete.")])]
    r = client.post("/api/v1/ai/ask", json={"question": "on track?", "section": "jira", "context": "{\"done\": 8}"})
    assert r.status_code == 200
    assert "tools" not in fake.messages.calls[0]


def test_dashboard_spec_is_validated_against_columns(client, fake, dataset):
    spec = {"name": "Revenue by region", "charts": ["bar", "pie"], "x": "Region", "y": "nonexistent",
            "group": "", "rationale": "Compare regions."}
    fake.messages.script[:] = [message([block("text", text=json.dumps(spec))])]
    r = client.post("/api/v1/ai/dashboard-spec", json={"prompt": "revenue by region", "dataset_id": dataset["id"]})
    out = r.json()
    assert out["x"] == "region" and out["y"] == "revenue" and out["group"] is None
    assert out["charts"] == ["bar", "pie"]
    fmt = fake.messages.calls[0]["output_config"]["format"]
    assert fmt["type"] == "json_schema" and fmt["schema"]["additionalProperties"] is False


def test_insights_structured(client, fake, dataset):
    payload = {"headline": "h", "trend": "t", "correlation": "c", "root_cause": "r", "recommendations": ["a", "b"]}
    fake.messages.script[:] = [message([block("text", text=json.dumps(payload))])]
    r = client.post("/api/v1/ai/insights", json={"dataset_id": dataset["id"]})
    assert r.status_code == 200 and r.json()["recommendations"] == ["a", "b"]
    prompt = fake.messages.calls[0]["messages"][0]["content"]
    assert '"metric": "revenue"' in prompt and "segment_change" in prompt


def test_refusal_maps_to_422(client, fake, dataset):
    refused = message([], stop_reason="refusal")
    fake.messages.script[:] = [refused]
    r = client.post("/api/v1/ai/ask", json={"question": "x", "dataset_id": dataset["id"]})
    assert r.status_code == 422 and r.json()["code"] == "ai_refusal"


def test_disallowed_model_rejected(client, dataset):
    r = client.post("/api/v1/ai/ask", json={"question": "x", "dataset_id": dataset["id"], "model": "gpt-4"})
    assert r.status_code == 400 and r.json()["code"] == "model_not_allowed"


def test_haiku_skips_server_side_fallback(client, fake, dataset):
    fake.messages.script[:] = [message([block("text", text="ok")], model="claude-haiku-5-5")]
    client.post("/api/v1/ai/ask", json={"question": "x", "dataset_id": dataset["id"], "model": "claude-haiku-5-5"})
    assert "fallbacks" not in fake.messages.calls[0]


def test_ai_status_probe(client):
    st = client.get("/api/v1/ai/status?probe=true").json()
    assert st["reachable"] is True and st["default_model"] == "claude-opus-5-5"
