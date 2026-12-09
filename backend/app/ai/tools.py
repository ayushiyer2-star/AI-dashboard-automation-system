"""Data tools Claude can call. Each one runs the deterministic analytics engine over the stored dataset."""

from __future__ import annotations

import json
from typing import Any

from app.services import analytics as an

_FILTERS = {
    "type": "array",
    "description": "Optional row filters, all ANDed. Text comparisons are case-insensitive.",
    "items": {
        "type": "object",
        "properties": {
            "column": {"type": "string"},
            "op": {"type": "string", "enum": ["eq", "neq", "contains", "in", "gt", "gte", "lt", "lte"]},
            "value": {"description": "String or number; a list of values for 'in'."},
        },
        "required": ["column", "op", "value"],
    },
}

TOOLS: list[dict[str, Any]] = [
    {
        "name": "aggregate",
        "description": (
            "Aggregate a numeric metric over the dataset, optionally grouped by a dimension and filtered. "
            "Use for totals, averages, counts, rankings (top/bottom N), and comparisons between groups. "
            "For count/distinct_count the metric may be omitted."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "metric": {"type": "string", "description": "Numeric column name"},
                "agg": {"type": "string", "enum": list(an.AGGS)},
                "group_by": {"type": "string", "description": "Dimension column to group by"},
                "filters": _FILTERS,
                "sort": {"type": "string", "enum": ["desc", "asc", "none"]},
                "limit": {"type": "integer", "minimum": 1, "maximum": 200},
            },
            "required": ["agg"],
        },
    },
    {
        "name": "time_series",
        "description": (
            "Metric over time (per period of the time column), with a trend summary: first/last value, "
            "% change, slope per period, peak, trough, volatility (CV%) and the largest period-over-period move."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "metric": {"type": "string"},
                "time_column": {"type": "string", "description": "Defaults to the detected time column"},
                "agg": {"type": "string", "enum": ["sum", "avg", "count", "min", "max", "median"]},
                "filters": _FILTERS,
            },
            "required": ["metric"],
        },
    },
    {
        "name": "correlations",
        "description": "Pearson correlations between numeric columns (optionally all against one target metric).",
        "input_schema": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "description": "Optional numeric column to correlate everything against"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 30},
            },
        },
    },
    {
        "name": "segment_change",
        "description": (
            "Root-cause helper: how much each segment of a dimension contributed to the metric's change "
            "between the first and last period."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "metric": {"type": "string"},
                "segment_column": {"type": "string"},
                "time_column": {"type": "string"},
            },
            "required": ["metric", "segment_column"],
        },
    },
    {
        "name": "sample_rows",
        "description": "Return up to 50 raw rows (optionally filtered / sorted / projected) to inspect individual records.",
        "input_schema": {
            "type": "object",
            "properties": {
                "filters": _FILTERS,
                "columns": {"type": "array", "items": {"type": "string"}},
                "sort_by": {"type": "string"},
                "descending": {"type": "boolean"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50},
            },
        },
    },
]


def run_tool(table: an.Table, name: str, args: dict[str, Any]) -> tuple[str, bool, str]:
    """Execute one tool call. Returns (json_result, is_error, one-line summary for the UI trace)."""
    try:
        if name == "aggregate":
            res = an.aggregate(table, args.get("metric"), agg=args.get("agg", "sum"), group_by=args.get("group_by"),
                               filters=args.get("filters"), sort=args.get("sort", "desc"), limit=int(args.get("limit", 25)))
            summary = f"{res['agg']}({res.get('metric') or '*'})" + (f" by {res['group_by']}" if res.get("group_by") else "")
        elif name == "time_series":
            res = an.time_series(table, args["metric"], args.get("time_column"), agg=args.get("agg", "sum"),
                                 filters=args.get("filters"))
            summary = f"{res['agg']}({res['metric']}) over {res['time_column']}"
        elif name == "correlations":
            res = an.correlations(table, args.get("target"), limit=int(args.get("limit", 10)))
            summary = "correlations" + (f" vs {args['target']}" if args.get("target") else "")
        elif name == "segment_change":
            res = an.segment_change(table, args["metric"], args["segment_column"], args.get("time_column"))
            summary = f"change in {res['metric']} by {res['segment_column']}"
        elif name == "sample_rows":
            res = an.sample_rows(table, args.get("filters"), args.get("columns"), int(args.get("limit", 20)),
                                 args.get("sort_by"), bool(args.get("descending", True)))
            summary = f"{len(res['rows'])} of {res['rows_matched']} rows"
        else:
            return json.dumps({"error": f"Unknown tool '{name}'"}), True, f"unknown tool {name}"
        if args.get("filters"):
            summary += " where " + ", ".join(f"{f.get('column')} {f.get('op')} {f.get('value')}" for f in args["filters"])
        return json.dumps(res, default=str), False, summary
    except (an.AnalyticsError, KeyError, TypeError, ValueError) as exc:
        return json.dumps({"error": str(exc)}), True, f"{name} failed: {exc}"
