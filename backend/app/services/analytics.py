"""Deterministic analytics engine over a tabular dataset.

Everything the AI layer says about the data is grounded in numbers computed here: Claude
calls these functions as tools and never sees (or invents) values it did not get from them.
A dataset is the frontend's shape: ``{"columns": [...], "types": {col: "num"|"date"|"str"}, "rows": [[...]]}``.
"""

from __future__ import annotations

import math
import re
import statistics
from collections import OrderedDict
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

TIME_HINT = re.compile(r"month|date|day|week|quarter|year|period|time", re.I)
AGGS = ("sum", "avg", "count", "min", "max", "median", "distinct_count")


class AnalyticsError(ValueError):
    """Raised for invalid analytical requests (unknown column, wrong type...)."""


def to_num(v: Any) -> float | None:
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v) if math.isfinite(v) else None
    try:
        x = float(str(v).replace(",", "").strip())
        return x if math.isfinite(x) else None
    except ValueError:
        return None


def _key(v: Any) -> str:
    return "" if v is None else str(v).strip()


def round_n(x: float | None, nd: int = 4) -> float | None:
    if x is None:
        return None
    return round(x, nd) if abs(x) < 1e15 else x


@dataclass
class Table:
    columns: list[str]
    types: dict[str, str]
    rows: list[list[Any]]

    @classmethod
    def of(cls, columns: list[str], types: dict[str, str], rows: list[list[Any]]) -> Table:
        return cls(list(columns), dict(types or {}), rows)

    # ---- column helpers ----
    def idx(self, col: str) -> int:
        if col in self.columns:
            return self.columns.index(col)
        low = {c.lower(): i for i, c in enumerate(self.columns)}
        norm = col.lower().replace(" ", "_")
        if norm in low:
            return low[norm]
        raise AnalyticsError(f"Unknown column '{col}'. Available: {', '.join(self.columns)}")

    def resolve(self, col: str) -> str:
        return self.columns[self.idx(col)]

    @property
    def numeric(self) -> list[str]:
        return [c for c in self.columns if self.types.get(c) == "num"]

    @property
    def categorical(self) -> list[str]:
        return [c for c in self.columns if self.types.get(c) != "num"]

    def time_column(self) -> str | None:
        for c in self.columns:
            if self.types.get(c) == "date":
                return c
        for c in self.categorical:
            if TIME_HINT.search(c):
                return c
        return None

    def values(self, col: str, rows: Iterable[list[Any]] | None = None) -> list[Any]:
        i = self.idx(col)
        return [r[i] if i < len(r) else None for r in (self.rows if rows is None else rows)]

    def nums(self, col: str, rows: Iterable[list[Any]] | None = None) -> list[float]:
        return [x for x in (to_num(v) for v in self.values(col, rows)) if x is not None]

    # ---- filtering ----
    def filter(self, filters: list[dict[str, Any]] | None) -> list[list[Any]]:
        rows = self.rows
        for f in filters or []:
            i = self.idx(f["column"])
            op = f.get("op", "eq")
            val = f.get("value")
            rows = [r for r in rows if _match(r[i] if i < len(r) else None, op, val)]
        return rows


def _match(cell: Any, op: str, val: Any) -> bool:
    if op in ("eq", "neq"):
        same = _key(cell).lower() == _key(val).lower()
        return same if op == "eq" else not same
    if op == "contains":
        return _key(val).lower() in _key(cell).lower()
    if op == "in":
        opts = {_key(v).lower() for v in (val if isinstance(val, list) else [val])}
        return _key(cell).lower() in opts
    a, b = to_num(cell), to_num(val)
    if a is None or b is None:
        return False
    return {"gt": a > b, "gte": a >= b, "lt": a < b, "lte": a <= b}.get(op, False)


def _agg(values: list[Any], agg: str) -> float | None:
    if agg == "count":
        return float(len(values))
    if agg == "distinct_count":
        return float(len({_key(v) for v in values}))
    nums = [x for x in (to_num(v) for v in values) if x is not None]
    if not nums:
        return None
    if agg == "sum":
        return math.fsum(nums)
    if agg == "avg":
        return math.fsum(nums) / len(nums)
    if agg == "min":
        return min(nums)
    if agg == "max":
        return max(nums)
    if agg == "median":
        return statistics.median(nums)
    raise AnalyticsError(f"Unsupported aggregation '{agg}'. Use one of {AGGS}")


# ============================================================ public API
def aggregate(
    t: Table,
    metric: str | None,
    agg: str = "sum",
    group_by: str | None = None,
    filters: list[dict[str, Any]] | None = None,
    sort: str = "desc",
    limit: int = 25,
) -> dict[str, Any]:
    if agg not in AGGS:
        raise AnalyticsError(f"Unsupported aggregation '{agg}'. Use one of {AGGS}")
    rows = t.filter(filters)
    metric_col = t.resolve(metric) if metric else None
    if agg not in ("count", "distinct_count"):
        if not metric_col:
            raise AnalyticsError(f"Aggregation '{agg}' needs a metric column")
        if metric_col not in t.numeric:
            raise AnalyticsError(f"Column '{metric_col}' is not numeric; numeric columns: {', '.join(t.numeric)}")
    pick = metric_col or t.columns[0]

    if not group_by:
        val = _agg(t.values(pick, rows), agg)
        return {"metric": metric_col, "agg": agg, "rows_matched": len(rows), "value": round_n(val)}

    g = t.resolve(group_by)
    gi, mi = t.idx(g), t.idx(pick)
    buckets: OrderedDict[str, list[Any]] = OrderedDict()
    for r in rows:
        buckets.setdefault(_key(r[gi] if gi < len(r) else None), []).append(r[mi] if mi < len(r) else None)
    groups = [{"group": k, "value": round_n(_agg(v, agg)), "rows": len(v)} for k, v in buckets.items()]
    if sort in ("desc", "asc"):
        sign = -1 if sort == "desc" else 1
        groups.sort(key=lambda x: (x["value"] is None, sign * (x["value"] or 0)))  # None always last
    total = _agg(t.values(pick, rows), agg) if agg in ("sum", "count") else None
    return {
        "metric": metric_col,
        "agg": agg,
        "group_by": g,
        "rows_matched": len(rows),
        "group_count": len(groups),
        "total": round_n(total),
        "groups": groups[: max(1, min(limit, 200))],
        "truncated": len(groups) > limit,
    }


def time_series(t: Table, metric: str, time_column: str | None = None, agg: str = "sum",
                filters: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    tc = t.resolve(time_column) if time_column else t.time_column()
    if not tc:
        raise AnalyticsError("No time-like column found; pass time_column explicitly")
    res = aggregate(t, metric, agg=agg, group_by=tc, filters=filters, sort="none", limit=500)
    labels = [g["group"] for g in res["groups"]]
    vals = [g["value"] or 0.0 for g in res["groups"]]
    out: dict[str, Any] = {"metric": res["metric"], "time_column": tc, "agg": agg, "points": res["groups"]}
    if len(vals) >= 2:
        first, last = vals[0], vals[-1]
        slope = _slope(vals)
        mean = math.fsum(vals) / len(vals)
        std = statistics.pstdev(vals)
        mx, mn = vals.index(max(vals)), vals.index(min(vals))
        moves = [(vals[i] - vals[i - 1], i) for i in range(1, len(vals))]
        big = max(moves, key=lambda m: abs(m[0]))
        out["summary"] = {
            "first": {"period": labels[0], "value": round_n(first)},
            "last": {"period": labels[-1], "value": round_n(last)},
            "pct_change": round_n((last - first) / first * 100, 2) if first else None,
            "slope_per_period": round_n(slope),
            "peak": {"period": labels[mx], "value": round_n(vals[mx])},
            "trough": {"period": labels[mn], "value": round_n(vals[mn])},
            "coefficient_of_variation_pct": round_n(std / mean * 100, 1) if mean else None,
            "largest_move": {"period": labels[big[1]], "change": round_n(big[0])},
        }
    return out


def _slope(vals: list[float]) -> float:
    n = len(vals)
    xs = range(n)
    sx, sy = sum(xs), math.fsum(vals)
    sxy = math.fsum(x * y for x, y in zip(xs, vals))
    sxx = sum(x * x for x in xs)
    den = n * sxx - sx * sx
    return (n * sxy - sx * sy) / den if den else 0.0


def pearson(t: Table, a: str, b: str) -> float | None:
    ia, ib = t.idx(a), t.idx(b)
    pairs = [(to_num(r[ia]), to_num(r[ib])) for r in t.rows if max(ia, ib) < len(r)]
    pairs = [(x, y) for x, y in pairs if x is not None and y is not None]
    if len(pairs) < 3:
        return None
    xs, ys = zip(*pairs)
    mx, my = statistics.fmean(xs), statistics.fmean(ys)
    num = math.fsum((x - mx) * (y - my) for x, y in pairs)
    den = math.sqrt(math.fsum((x - mx) ** 2 for x in xs) * math.fsum((y - my) ** 2 for y in ys))
    return num / den if den else None


def correlations(t: Table, target: str | None = None, limit: int = 10) -> dict[str, Any]:
    nums = t.numeric
    pairs = []
    if target:
        tc = t.resolve(target)
        pairs = [(tc, c) for c in nums if c != tc]
    else:
        pairs = [(nums[i], nums[j]) for i in range(len(nums)) for j in range(i + 1, len(nums))]
    out = []
    for a, b in pairs:
        r = pearson(t, a, b)
        if r is not None:
            s = abs(r)
            out.append({"a": a, "b": b, "r": round(r, 3),
                        "strength": "strong" if s >= .7 else "moderate" if s >= .4 else "weak" if s >= .2 else "negligible"})
    out.sort(key=lambda p: abs(p["r"]), reverse=True)
    return {"pairs": out[:limit]}


def segment_change(t: Table, metric: str, segment_column: str, time_column: str | None = None) -> dict[str, Any]:
    """How much each segment contributed to the metric's change between the first and last period."""
    tc = t.resolve(time_column) if time_column else t.time_column()
    if not tc:
        raise AnalyticsError("No time-like column found; pass time_column explicitly")
    seg = t.resolve(segment_column)
    m = t.resolve(metric)
    periods = list(OrderedDict.fromkeys(_key(v) for v in t.values(tc)))
    if len(periods) < 2:
        raise AnalyticsError("Need at least two periods")
    first, last = periods[0], periods[-1]
    ti, si, mi = t.idx(tc), t.idx(seg), t.idx(m)
    acc: dict[str, list[float]] = {}
    for r in t.rows:
        p = _key(r[ti])
        if p not in (first, last):
            continue
        a = acc.setdefault(_key(r[si]), [0.0, 0.0])
        a[0 if p == first else 1] += to_num(r[mi]) or 0.0
    total = math.fsum(v[1] - v[0] for v in acc.values())
    deltas = sorted(
        ({"segment": k, "first": round_n(v[0]), "last": round_n(v[1]), "delta": round_n(v[1] - v[0]),
          "share_of_change_pct": round_n((v[1] - v[0]) / total * 100, 1) if total else None}
         for k, v in acc.items()),
        key=lambda d: abs(d["delta"] or 0), reverse=True)
    return {"metric": m, "segment_column": seg, "time_column": tc, "first_period": first,
            "last_period": last, "total_change": round_n(total), "segments": deltas[:25]}


def sample_rows(t: Table, filters: list[dict[str, Any]] | None = None, columns: list[str] | None = None,
                limit: int = 20, sort_by: str | None = None, descending: bool = True) -> dict[str, Any]:
    rows = t.filter(filters)
    if sort_by:
        si = t.idx(sort_by)
        sign = -1 if descending else 1
        rows = sorted(rows, key=lambda r: (to_num(r[si]) is None, sign * (to_num(r[si]) or 0)))
    cols = [t.resolve(c) for c in columns] if columns else t.columns
    idxs = [t.idx(c) for c in cols]
    limit = max(1, min(limit, 50))
    return {"columns": cols, "rows_matched": len(rows),
            "rows": [[r[i] if i < len(r) else None for i in idxs] for r in rows[:limit]]}


def profile(t: Table, max_categories: int = 12) -> dict[str, Any]:
    """Compact schema + statistics: this is what Claude sees first about a dataset (never the raw rows)."""
    cols = []
    for c in t.columns:
        vals = t.values(c)
        non_null = [v for v in vals if _key(v) != ""]
        info: dict[str, Any] = {"name": c, "type": t.types.get(c, "str"), "non_null": len(non_null),
                                "distinct": len({_key(v) for v in non_null})}
        if info["type"] == "num":
            nums = t.nums(c)
            if nums:
                info.update(sum=round_n(math.fsum(nums)), mean=round_n(statistics.fmean(nums)),
                            min=round_n(min(nums)), max=round_n(max(nums)), median=round_n(statistics.median(nums)))
        else:
            counts: dict[str, int] = {}
            for v in non_null:
                counts[_key(v)] = counts.get(_key(v), 0) + 1
            top = sorted(counts.items(), key=lambda kv: kv[1], reverse=True)[:max_categories]
            info["top_values"] = [k for k, _ in top]
        cols.append(info)
    return {"row_count": len(t.rows), "columns": cols, "time_column": t.time_column(),
            "numeric_columns": t.numeric, "dimension_columns": t.categorical}


# ============================================================ cleaning
def infer_types(columns: list[str], rows: list[list[Any]]) -> dict[str, str]:
    types = {}
    for i, c in enumerate(columns):
        sample = [r[i] for r in rows[:200] if i < len(r) and _key(r[i]) != ""]
        n = max(len(sample), 1)
        num = sum(1 for v in sample if to_num(v) is not None)
        date = sum(1 for v in sample if to_num(v) is None and _looks_date(_key(v)))
        types[c] = "num" if num / n > .6 else "date" if date / n > .6 else "str"
    return types


_DATE = re.compile(r"^\d{4}-\d{1,2}-\d{1,2}([ T].*)?$|^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$")


def _looks_date(s: str) -> bool:
    return bool(_DATE.match(s))


def clean(columns: list[str], rows: list[list[Any]], types: dict[str, str] | None = None) -> dict[str, Any]:
    """Real cleaning pipeline: trim, dedupe, type coercion, median imputation, IQR outlier flagging."""
    log: list[dict[str, str]] = []
    width = len(columns)
    types = types or infer_types(columns, rows)
    log.append({"step": f"Profiled {width} columns across {len(rows)} rows",
                "detail": ", ".join(f"{c} ({types.get(c, 'str')})" for c in columns)})

    trimmed = 0
    norm: list[list[Any]] = []
    for r in rows:
        r = list(r[:width]) + [None] * max(0, width - len(r))
        out = []
        for v in r:
            if isinstance(v, str):
                s = v.strip()
                trimmed += s != v
                out.append(s if s != "" else None)
            else:
                out.append(v)
        norm.append(out)
    log.append({"step": "Trimmed whitespace and normalized empty cells", "detail": f"{trimmed} cells trimmed"})

    seen, deduped = set(), []
    for r in norm:
        k = tuple(_key(v) for v in r)
        if k not in seen:
            seen.add(k)
            deduped.append(r)
    log.append({"step": f"Removed {len(norm) - len(deduped)} duplicate rows", "detail": "Exact match on full row"})

    imputed, coerced, outliers = 0, 0, 0
    for i, c in enumerate(columns):
        if types.get(c) != "num":
            continue
        nums = [to_num(r[i]) for r in deduped]
        valid = sorted(x for x in nums if x is not None)
        med = statistics.median(valid) if valid else 0.0
        for r, x in zip(deduped, nums):
            if x is None:
                r[i] = med
                imputed += 1
            elif not isinstance(r[i], (int, float)):
                r[i] = int(x) if x.is_integer() else x
                coerced += 1
        if len(valid) >= 8:
            q1, q3 = valid[len(valid) // 4], valid[(3 * len(valid)) // 4]
            iqr = q3 - q1
            lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
            outliers += sum(1 for x in valid if x < lo or x > hi)
    log.append({"step": "Imputed missing numeric values with column median", "detail": f"{imputed} cells imputed"})
    log.append({"step": "Coerced numeric types", "detail": f"{coerced} text values converted to numbers"})
    log.append({"step": f"Flagged {outliers} outliers (1.5×IQR)", "detail": "Kept in data, reported for review"})
    return {"columns": columns, "types": types, "rows": deduped, "log": log,
            "stats": {"duplicates_removed": len(norm) - len(deduped), "imputed": imputed, "outliers": outliers}}
