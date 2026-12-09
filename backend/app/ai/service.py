"""AI use cases. Orchestrates Claude calls, grounds them in the analytics engine, and audits every call."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any

from sqlalchemy.orm import Session

from app.ai import prompts
from app.ai.client import AIError, ClaudeGateway, text_of, usage_of
from app.ai.tools import TOOLS, run_tool
from app.core.config import Settings
from app.core.logging import request_id_var
from app.models import AIRequestLog, Dataset, User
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
    ToolTrace,
)
from app.services import analytics as an

log = logging.getLogger("app.ai")

_MAX_TOOL_RESULT_CHARS = 20_000


def table_of(ds: Dataset) -> an.Table:
    return an.Table.of(ds.columns, ds.types, ds.rows)


def _profile_block(ds: Dataset, table: an.Table) -> str:
    prof = an.profile(table)
    return f"Dataset: {ds.name!r} (id {ds.id}, source {ds.source or 'upload'})\nProfile (JSON):\n{json.dumps(prof, default=str)}"


class AIService:
    def __init__(self, settings: Settings, gateway: ClaudeGateway, db: Session, user: User):
        self.s = settings
        self.gw = gateway
        self.db = db
        self.user = user

    # ------------------------------------------------------------------ audit
    def _audit(self, *, task: str, model: str, prompt: str, started: float, usage: dict[str, int] | None = None,
               dataset_id: str | None = None, status: str = "ok", error: str | None = None, tool_calls: int = 0) -> None:
        usage = usage or {}
        try:
            self.db.add(AIRequestLog(
                user_id=self.user.id, task=task, model=model, dataset_id=dataset_id, prompt=prompt[:2000],
                status=status, error=error, input_tokens=usage.get("input_tokens", 0),
                output_tokens=usage.get("output_tokens", 0), tool_calls=tool_calls,
                latency_ms=round((time.perf_counter() - started) * 1000, 1), request_id=request_id_var.get(),
            ))
            self.db.commit()
        except Exception:  # auditing must never break the user-facing call
            self.db.rollback()
            log.exception("failed to write AI audit log")

    async def _run(self, task: str, model: str, prompt: str, dataset_id: str | None, fn):
        started = time.perf_counter()
        try:
            result, usage, n_tools = await fn()
        except AIError as exc:
            self._audit(task=task, model=model, prompt=prompt, started=started, dataset_id=dataset_id,
                        status="refusal" if exc.code == "ai_refusal" else "error", error=exc.message)
            raise
        self._audit(task=task, model=model, prompt=prompt, started=started, usage=usage,
                    dataset_id=dataset_id, tool_calls=n_tools)
        return result

    @staticmethod
    def _add_usage(total: dict[str, int], resp: Any) -> None:
        for k, v in usage_of(resp).items():
            total[k] = total.get(k, 0) + v

    # ------------------------------------------------------------------ status
    async def status(self, probe: bool = False) -> AIStatus:
        st = AIStatus(configured=self.gw.configured, default_model=self.s.claude_model,
                      allowed_models=self.s.claude_allowed_models, default_effort=self.s.claude_effort)
        if not st.configured:
            st.detail = "Set ANTHROPIC_API_KEY in the server .env file."
        if probe:
            st.reachable, st.detail = await self.gw.ping(self.s.claude_model)
        return st

    # ------------------------------------------------------------------ ask (agentic, tool-using)
    async def ask(self, req: AskRequest, ds: Dataset | None) -> AskResponse:
        model = self.gw.resolve_model(req.model)

        async def go():
            parts: list[str] = []
            table = table_of(ds) if ds else None
            if ds and table:
                parts.append(_profile_block(ds, table))
            if req.focus:
                parts.append(f"Current focus: {json.dumps(req.focus)}")
            hint = prompts.SECTION_HINTS.get(req.section)
            if hint:
                parts.append(hint)
            if req.context:
                parts.append(f"Page facts (computed by the app):\n{req.context}")
            parts.append(f"Question: {req.question}")
            messages: list[dict[str, Any]] = [{"role": "user", "content": "\n\n".join(parts)}]

            system = prompts.ANALYST_SYSTEM if table else prompts.CONTEXT_ONLY_SYSTEM
            tools = TOOLS if table else None
            usage: dict[str, int] = {}
            trace: list[ToolTrace] = []
            resp = None
            for i in range(self.s.ai_max_tool_iterations):
                last = i == self.s.ai_max_tool_iterations - 1
                resp = await self.gw.create(
                    model=model, system=system, messages=messages, effort=req.effort, tools=tools,
                    tool_choice={"type": "none"} if (tools and last) else None,
                )
                self._add_usage(usage, resp)
                if resp.stop_reason == "pause_turn":
                    messages.append({"role": "assistant", "content": resp.content})
                    continue
                calls = [b for b in resp.content if getattr(b, "type", None) == "tool_use"]
                if resp.stop_reason != "tool_use" or not calls or table is None:
                    break
                messages.append({"role": "assistant", "content": resp.content})
                results = []
                for call in calls:
                    args = call.input if isinstance(call.input, dict) else {}
                    out, is_err, summary = await asyncio.to_thread(run_tool, table, call.name, args)
                    if len(out) > _MAX_TOOL_RESULT_CHARS:
                        out = out[:_MAX_TOOL_RESULT_CHARS] + '..."} (truncated: narrow the query with filters/limit)'
                    trace.append(ToolTrace(tool=call.name, input=args, summary=summary))
                    results.append({"type": "tool_result", "tool_use_id": call.id, "content": out, "is_error": is_err})
                messages.append({"role": "user", "content": results})

            answer = text_of(resp) if resp is not None else ""
            if not answer:
                answer = "I couldn't produce an answer for that. Try rephrasing, or ask about a specific metric."
            if resp is not None and resp.stop_reason == "max_tokens":
                answer += "\n\n*(answer truncated)*"
            return AskResponse(answer=answer, model=resp.model if resp else model, tool_calls=trace, usage=usage), usage, len(trace)

        return await self._run("ask:" + req.section, model, req.question, ds.id if ds else None, go)

    # ------------------------------------------------------------------ dashboard spec (structured output)
    async def dashboard_spec(self, req: DashboardSpecRequest, ds: Dataset) -> DashboardSpec:
        model = self.gw.resolve_model(req.model)
        table = table_of(ds)

        async def go():
            msg = (f"{_profile_block(ds, table)}\n\nAllowed chart types: {', '.join(prompts.CHART_TYPES)}\n\n"
                   f"Request: {req.prompt}")
            resp = await self.gw.create(model=model, system=prompts.DASHBOARD_SYSTEM,
                                        messages=[{"role": "user", "content": msg}],
                                        effort=req.effort or "low", json_schema=prompts.DASHBOARD_SCHEMA, max_tokens=4000)
            data = _parse_json(resp)
            spec = _validate_spec(data, table)
            spec.model = resp.model
            return spec, usage_of(resp), 0

        return await self._run("dashboard_spec", model, req.prompt, ds.id, go)

    # ------------------------------------------------------------------ insights (structured output)
    def _facts(self, table: an.Table, metric: str | None, time_col: str | None, seg_col: str | None) -> dict[str, Any]:
        nums = table.numeric
        metric = table.resolve(metric) if metric else (
            next((c for c in nums if any(k in c.lower() for k in ("revenue", "sales", "amount", "income", "value"))), None)
            or (nums[0] if nums else None))
        if not metric:
            raise AIError("This dataset has no numeric column to analyse", status_code=422, code="no_metric")
        time_col = table.resolve(time_col) if time_col else table.time_column()
        seg_col = table.resolve(seg_col) if seg_col else next((c for c in table.categorical if c != time_col), None)
        facts: dict[str, Any] = {"metric": metric, "profile": an.profile(table, max_categories=8)}
        try:
            if time_col:
                ts = an.time_series(table, metric, time_col)
                facts["trend"] = {"time_column": time_col, **ts.get("summary", {})}
        except an.AnalyticsError as exc:
            facts["trend_error"] = str(exc)
        facts["correlations"] = an.correlations(table, limit=8)["pairs"]
        if seg_col:
            facts["by_segment"] = an.aggregate(table, metric, "sum", group_by=seg_col, limit=15)
            if time_col and seg_col != time_col:
                try:
                    facts["segment_change"] = an.segment_change(table, metric, seg_col, time_col)
                except an.AnalyticsError:
                    pass
        return facts

    async def insights(self, req: InsightsRequest, ds: Dataset) -> InsightsResponse:
        model = self.gw.resolve_model(req.model)
        table = table_of(ds)

        async def go():
            facts = await asyncio.to_thread(self._facts, table, req.metric, req.time_column, req.segment_column)
            msg = f"Dataset: {ds.name!r}\nComputed statistics (JSON):\n{json.dumps(facts, default=str)}"
            if req.context:
                msg += f"\n\nAdditional page facts:\n{req.context}"
            resp = await self.gw.create(model=model, system=prompts.INSIGHTS_SYSTEM,
                                        messages=[{"role": "user", "content": msg}],
                                        effort=req.effort, json_schema=prompts.INSIGHTS_SCHEMA, max_tokens=8000)
            out = InsightsResponse(**_parse_json(resp), model=resp.model)
            return out, usage_of(resp), 0

        return await self._run("insights", model, f"insights:{req.metric or ''}", ds.id, go)

    # ------------------------------------------------------------------ executive report (structured output)
    async def report(self, req: ReportRequest, ds: Dataset) -> ReportResponse:
        model = self.gw.resolve_model(req.model)
        table = table_of(ds)

        async def go():
            facts = await asyncio.to_thread(self._facts, table, None, None, None)
            audience = {
                "board": "the Board of Directors (governance, performance, key risks)",
                "investor": "investors (growth, financial performance, outlook)",
                "quarterly": "management, quarterly performance review",
                "annual": "management, full-year strategic review",
                "presentation": "an executive slide presentation",
            }[req.report_type]
            msg = (f"Write a report for {audience}. Title hint: {req.title or ds.name}.\n"
                   f"Computed statistics (JSON):\n{json.dumps(facts, default=str)}")
            if req.context:
                msg += f"\n\nAdditional page facts:\n{req.context}"
            resp = await self.gw.create(model=model, system=prompts.REPORT_SYSTEM,
                                        messages=[{"role": "user", "content": msg}],
                                        effort=req.effort, json_schema=prompts.REPORT_SCHEMA, max_tokens=8000)
            out = ReportResponse(**_parse_json(resp), model=resp.model)
            return out, usage_of(resp), 0

        return await self._run("report:" + req.report_type, model, req.title or ds.name, ds.id, go)


def _parse_json(resp: Any) -> dict[str, Any]:
    raw = text_of(resp)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        if resp.stop_reason == "max_tokens":
            raise AIError("Claude's structured answer was cut off (max_tokens)", status_code=502, code="ai_truncated")
        raise AIError("Claude returned malformed JSON", status_code=502, code="ai_bad_output")


def _validate_spec(data: dict[str, Any], table: an.Table) -> DashboardSpec:
    """Never trust model output blindly: coerce the spec onto real columns and allowed chart types."""
    def col(name: str | None, pool: list[str]) -> str | None:
        if not name:
            return None
        try:
            c = table.resolve(name)
            return c if c in pool else None
        except an.AnalyticsError:
            return None

    dims = table.categorical or table.columns
    nums = table.numeric or table.columns
    x = col(data.get("x"), dims) or table.time_column() or dims[0]
    y = col(data.get("y"), nums) or nums[0]
    group = col(data.get("group"), dims)
    if group == x:
        group = None
    charts = [c for c in data.get("charts", []) if c in prompts.CHART_TYPES
              and (group or c not in prompts.GROUPED_CHART_TYPES)][:6] or ["bar", "line", "doughnut"]
    name = (data.get("name") or "AI Dashboard").strip()[:60]
    return DashboardSpec(name=name, charts=list(dict.fromkeys(charts)), x=x, y=y, group=group,
                         rationale=(data.get("rationale") or "").strip())
