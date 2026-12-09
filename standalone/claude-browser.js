/* ============================ CLAUDE IN THE BROWSER (standalone build) ============================
 * The single-file build has no FastAPI server, so this module does the backend's AI work in the page:
 * the same prompts, output schemas and data tools as backend/app/ai, and a port of the analytics engine
 * (backend/app/services/analytics.py) that those tools run on. Claude is called directly at
 * api.anthropic.com with the viewer's own API key, which is kept only in this browser.
 * Loaded after ai-layer.js: it replaces the AIEngine transport, not the UI wiring.
 */
(function () {
  const API = 'https://api.anthropic.com/v1';
  const API_VERSION = '2026-10-21';
  const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
  const KEY_NAME = 'app.anthropicKey';
  const DEFAULT_MODEL = 'claude-opus-5-5';
  const ALLOWED_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
  const DEFAULT_EFFORT = 'medium';
  const MAX_TOKENS = 16000;
  const MAX_TOOL_ITERATIONS = 8;
  const MAX_TOOL_RESULT_CHARS = 20000;

  /* ---------------------------------------------------------------- API key (this browser only) */
  const Key = {
    get() {
      try { return sessionStorage.getItem(KEY_NAME) || localStorage.getItem(KEY_NAME) || ''; } catch (e) { return MEM_KEY; }
    },
    set(k, remember) {
      MEM_KEY = k;
      try {
        sessionStorage.removeItem(KEY_NAME); localStorage.removeItem(KEY_NAME);
        (remember ? localStorage : sessionStorage).setItem(KEY_NAME, k);
      } catch (e) { /* storage blocked: keep it in memory for this tab */ }
    },
    clear() { MEM_KEY = ''; try { sessionStorage.removeItem(KEY_NAME); localStorage.removeItem(KEY_NAME); } catch (e) {} },
    remembered() { try { return !!localStorage.getItem(KEY_NAME); } catch (e) { return false; } }
  };
  let MEM_KEY = '';

  /* No server in this build: skip the backend probe and keep datasets/dashboards in browser storage. */
  Backend.init = async function () { this.online = false; return false; };

  /* ---------------------------------------------------------------- analytics engine (port) */
  const TIME_HINT = /month|date|day|week|quarter|year|period|time/i;
  const AGGS = ['sum', 'avg', 'count', 'min', 'max', 'median', 'distinct_count'];
  class AnalyticsError extends Error {}

  function toNum(v) {
    if (v === null || v === undefined || typeof v === 'boolean') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v).replace(/,/g, '').trim();
    if (s === '') return null;
    const x = Number(s);
    return Number.isFinite(x) ? x : null;
  }
  const keyOf = v => (v === null || v === undefined ? '' : String(v).trim());
  const roundN = (x, nd = 4) => (x === null || x === undefined || !Number.isFinite(x) ? null
    : Math.abs(x) < 1e15 ? Math.round(x * 10 ** nd) / 10 ** nd : x);
  const sum = a => a.reduce((s, x) => s + x, 0);
  const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const pstdev = a => { const m = sum(a) / a.length; return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / a.length); };

  class Table {
    constructor(columns, types, rows) { this.columns = [...columns]; this.types = Object.assign({}, types || {}); this.rows = rows; }
    idx(col) {
      if (col === null || col === undefined) throw new AnalyticsError('Missing column name');
      const i = this.columns.indexOf(col); if (i >= 0) return i;
      const norm = String(col).toLowerCase().replace(/ /g, '_');
      const j = this.columns.findIndex(c => c.toLowerCase() === norm);
      if (j >= 0) return j;
      throw new AnalyticsError(`Unknown column '${col}'. Available: ${this.columns.join(', ')}`);
    }
    resolve(col) { return this.columns[this.idx(col)]; }
    get numeric() { return this.columns.filter(c => this.types[c] === 'num'); }
    get categorical() { return this.columns.filter(c => this.types[c] !== 'num'); }
    timeColumn() {
      return this.columns.find(c => this.types[c] === 'date') || this.categorical.find(c => TIME_HINT.test(c)) || null;
    }
    values(col, rows) { const i = this.idx(col); return (rows || this.rows).map(r => (i < r.length ? r[i] : null)); }
    nums(col, rows) { return this.values(col, rows).map(toNum).filter(x => x !== null); }
    filter(filters) {
      let rows = this.rows;
      for (const f of filters || []) {
        const i = this.idx(f.column), op = f.op || 'eq';
        rows = rows.filter(r => match(i < r.length ? r[i] : null, op, f.value));
      }
      return rows;
    }
  }

  function match(cell, op, val) {
    if (op === 'eq' || op === 'neq') { const same = keyOf(cell).toLowerCase() === keyOf(val).toLowerCase(); return op === 'eq' ? same : !same; }
    if (op === 'contains') return keyOf(cell).toLowerCase().includes(keyOf(val).toLowerCase());
    if (op === 'in') return (Array.isArray(val) ? val : [val]).map(v => keyOf(v).toLowerCase()).includes(keyOf(cell).toLowerCase());
    const a = toNum(cell), b = toNum(val);
    if (a === null || b === null) return false;
    return { gt: a > b, gte: a >= b, lt: a < b, lte: a <= b }[op] || false;
  }

  function aggValues(values, agg) {
    if (agg === 'count') return values.length;
    if (agg === 'distinct_count') return new Set(values.map(keyOf)).size;
    const nums = values.map(toNum).filter(x => x !== null);
    if (!nums.length) return null;
    switch (agg) {
      case 'sum': return sum(nums);
      case 'avg': return sum(nums) / nums.length;
      case 'min': return Math.min(...nums);
      case 'max': return Math.max(...nums);
      case 'median': return median(nums);
    }
    throw new AnalyticsError(`Unsupported aggregation '${agg}'. Use one of ${AGGS.join(', ')}`);
  }

  function aggregate(t, metric, agg = 'sum', groupBy = null, filters = null, sort = 'desc', limit = 25) {
    if (!AGGS.includes(agg)) throw new AnalyticsError(`Unsupported aggregation '${agg}'. Use one of ${AGGS.join(', ')}`);
    const rows = t.filter(filters);
    const metricCol = metric ? t.resolve(metric) : null;
    if (agg !== 'count' && agg !== 'distinct_count') {
      if (!metricCol) throw new AnalyticsError(`Aggregation '${agg}' needs a metric column`);
      if (!t.numeric.includes(metricCol)) throw new AnalyticsError(`Column '${metricCol}' is not numeric; numeric columns: ${t.numeric.join(', ')}`);
    }
    const pick = metricCol || t.columns[0];
    if (!groupBy) return { metric: metricCol, agg, rows_matched: rows.length, value: roundN(aggValues(t.values(pick, rows), agg)) };
    const g = t.resolve(groupBy), gi = t.idx(g), mi = t.idx(pick);
    const buckets = new Map();
    for (const r of rows) {
      const k = keyOf(gi < r.length ? r[gi] : null);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(mi < r.length ? r[mi] : null);
    }
    const groups = [...buckets].map(([k, v]) => ({ group: k, value: roundN(aggValues(v, agg)), rows: v.length }));
    if (sort === 'desc' || sort === 'asc') {
      const sign = sort === 'desc' ? -1 : 1;
      groups.sort((a, b) => (a.value === null) - (b.value === null) || sign * ((a.value || 0) - (b.value || 0)));
    }
    const lim = Math.max(1, Math.min(limit || 25, 200));
    const total = agg === 'sum' || agg === 'count' ? aggValues(t.values(pick, rows), agg) : null;
    return { metric: metricCol, agg, group_by: g, rows_matched: rows.length, group_count: groups.length,
      total: roundN(total), groups: groups.slice(0, lim), truncated: groups.length > lim };
  }

  function slope(vals) {
    const n = vals.length; let sx = 0, sy = 0, sxy = 0, sxx = 0;
    vals.forEach((y, x) => { sx += x; sy += y; sxy += x * y; sxx += x * x; });
    const den = n * sxx - sx * sx;
    return den ? (n * sxy - sx * sy) / den : 0;
  }

  function timeSeries(t, metric, timeColumn = null, agg = 'sum', filters = null) {
    const tc = timeColumn ? t.resolve(timeColumn) : t.timeColumn();
    if (!tc) throw new AnalyticsError('No time-like column found; pass time_column explicitly');
    const res = aggregate(t, metric, agg, tc, filters, 'none', 500);
    const labels = res.groups.map(g => g.group), vals = res.groups.map(g => g.value || 0);
    const out = { metric: res.metric, time_column: tc, agg, points: res.groups };
    if (vals.length >= 2) {
      const first = vals[0], last = vals[vals.length - 1], mean = sum(vals) / vals.length;
      const mx = vals.indexOf(Math.max(...vals)), mn = vals.indexOf(Math.min(...vals));
      let big = [vals[1] - vals[0], 1];
      for (let i = 2; i < vals.length; i++) if (Math.abs(vals[i] - vals[i - 1]) > Math.abs(big[0])) big = [vals[i] - vals[i - 1], i];
      out.summary = {
        first: { period: labels[0], value: roundN(first) },
        last: { period: labels[labels.length - 1], value: roundN(last) },
        pct_change: first ? roundN((last - first) / first * 100, 2) : null,
        slope_per_period: roundN(slope(vals)),
        peak: { period: labels[mx], value: roundN(vals[mx]) },
        trough: { period: labels[mn], value: roundN(vals[mn]) },
        coefficient_of_variation_pct: mean ? roundN(pstdev(vals) / mean * 100, 1) : null,
        largest_move: { period: labels[big[1]], change: roundN(big[0]) }
      };
    }
    return out;
  }

  function pearson(t, a, b) {
    const ia = t.idx(a), ib = t.idx(b);
    const pairs = t.rows.filter(r => Math.max(ia, ib) < r.length).map(r => [toNum(r[ia]), toNum(r[ib])]).filter(([x, y]) => x !== null && y !== null);
    if (pairs.length < 3) return null;
    const mx = sum(pairs.map(p => p[0])) / pairs.length, my = sum(pairs.map(p => p[1])) / pairs.length;
    const num = sum(pairs.map(([x, y]) => (x - mx) * (y - my)));
    const den = Math.sqrt(sum(pairs.map(([x]) => (x - mx) ** 2)) * sum(pairs.map(([, y]) => (y - my) ** 2)));
    return den ? num / den : null;
  }

  function correlations(t, target = null, limit = 10) {
    const nums = t.numeric; let pairs = [];
    if (target) { const tc = t.resolve(target); pairs = nums.filter(c => c !== tc).map(c => [tc, c]); }
    else for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) pairs.push([nums[i], nums[j]]);
    const out = [];
    for (const [a, b] of pairs) {
      const r = pearson(t, a, b); if (r === null) continue;
      const s = Math.abs(r);
      out.push({ a, b, r: Math.round(r * 1000) / 1000, strength: s >= .7 ? 'strong' : s >= .4 ? 'moderate' : s >= .2 ? 'weak' : 'negligible' });
    }
    out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
    return { pairs: out.slice(0, limit) };
  }

  function segmentChange(t, metric, segmentColumn, timeColumn = null) {
    const tc = timeColumn ? t.resolve(timeColumn) : t.timeColumn();
    if (!tc) throw new AnalyticsError('No time-like column found; pass time_column explicitly');
    const seg = t.resolve(segmentColumn), m = t.resolve(metric);
    const periods = [...new Set(t.values(tc).map(keyOf))];
    if (periods.length < 2) throw new AnalyticsError('Need at least two periods');
    const first = periods[0], last = periods[periods.length - 1];
    const ti = t.idx(tc), si = t.idx(seg), mi = t.idx(m);
    const acc = new Map();
    for (const r of t.rows) {
      const p = keyOf(r[ti]); if (p !== first && p !== last) continue;
      const k = keyOf(r[si]); if (!acc.has(k)) acc.set(k, [0, 0]);
      acc.get(k)[p === first ? 0 : 1] += toNum(r[mi]) || 0;
    }
    const total = sum([...acc.values()].map(v => v[1] - v[0]));
    const deltas = [...acc].map(([k, v]) => ({ segment: k, first: roundN(v[0]), last: roundN(v[1]), delta: roundN(v[1] - v[0]),
      share_of_change_pct: total ? roundN((v[1] - v[0]) / total * 100, 1) : null }))
      .sort((a, b) => Math.abs(b.delta || 0) - Math.abs(a.delta || 0));
    return { metric: m, segment_column: seg, time_column: tc, first_period: first, last_period: last,
      total_change: roundN(total), segments: deltas.slice(0, 25) };
  }

  function sampleRows(t, filters = null, columns = null, limit = 20, sortBy = null, descending = true) {
    let rows = t.filter(filters);
    if (sortBy) {
      const si = t.idx(sortBy), sign = descending ? -1 : 1;
      rows = [...rows].sort((a, b) => (toNum(a[si]) === null) - (toNum(b[si]) === null) || sign * ((toNum(a[si]) || 0) - (toNum(b[si]) || 0)));
    }
    const cols = columns && columns.length ? columns.map(c => t.resolve(c)) : t.columns;
    const idxs = cols.map(c => t.idx(c));
    const lim = Math.max(1, Math.min(limit || 20, 50));
    return { columns: cols, rows_matched: rows.length, rows: rows.slice(0, lim).map(r => idxs.map(i => (i < r.length ? r[i] : null))) };
  }

  function profile(t, maxCategories = 12) {
    const cols = t.columns.map(c => {
      const nonNull = t.values(c).filter(v => keyOf(v) !== '');
      const info = { name: c, type: t.types[c] || 'str', non_null: nonNull.length, distinct: new Set(nonNull.map(keyOf)).size };
      if (info.type === 'num') {
        const nums = t.nums(c);
        if (nums.length) Object.assign(info, { sum: roundN(sum(nums)), mean: roundN(sum(nums) / nums.length),
          min: roundN(Math.min(...nums)), max: roundN(Math.max(...nums)), median: roundN(median(nums)) });
      } else {
        const counts = new Map();
        nonNull.forEach(v => counts.set(keyOf(v), (counts.get(keyOf(v)) || 0) + 1));
        info.top_values = [...counts].sort((a, b) => b[1] - a[1]).slice(0, maxCategories).map(([k]) => k);
      }
      return info;
    });
    return { row_count: t.rows.length, columns: cols, time_column: t.timeColumn(), numeric_columns: t.numeric, dimension_columns: t.categorical };
  }

  /* ---------------------------------------------------------------- data tools (port of tools.py) */
  const FILTERS = {
    type: 'array', description: 'Optional row filters, all ANDed. Text comparisons are case-insensitive.',
    items: { type: 'object', properties: { column: { type: 'string' },
      op: { type: 'string', enum: ['eq', 'neq', 'contains', 'in', 'gt', 'gte', 'lt', 'lte'] },
      value: { description: "String or number; a list of values for 'in'." } }, required: ['column', 'op', 'value'] }
  };
  const TOOLS = [
    { name: 'aggregate',
      description: 'Aggregate a numeric metric over the dataset, optionally grouped by a dimension and filtered. Use for totals, averages, counts, rankings (top/bottom N), and comparisons between groups. For count/distinct_count the metric may be omitted.',
      input_schema: { type: 'object', properties: { metric: { type: 'string', description: 'Numeric column name' }, agg: { type: 'string', enum: AGGS },
        group_by: { type: 'string', description: 'Dimension column to group by' }, filters: FILTERS,
        sort: { type: 'string', enum: ['desc', 'asc', 'none'] }, limit: { type: 'integer', minimum: 1, maximum: 200 } }, required: ['agg'] } },
    { name: 'time_series',
      description: 'Metric over time (per period of the time column), with a trend summary: first/last value, % change, slope per period, peak, trough, volatility (CV%) and the largest period-over-period move.',
      input_schema: { type: 'object', properties: { metric: { type: 'string' }, time_column: { type: 'string', description: 'Defaults to the detected time column' },
        agg: { type: 'string', enum: ['sum', 'avg', 'count', 'min', 'max', 'median'] }, filters: FILTERS }, required: ['metric'] } },
    { name: 'correlations',
      description: 'Pearson correlations between numeric columns (optionally all against one target metric).',
      input_schema: { type: 'object', properties: { target: { type: 'string', description: 'Optional numeric column to correlate everything against' },
        limit: { type: 'integer', minimum: 1, maximum: 30 } } } },
    { name: 'segment_change',
      description: "Root-cause helper: how much each segment of a dimension contributed to the metric's change between the first and last period.",
      input_schema: { type: 'object', properties: { metric: { type: 'string' }, segment_column: { type: 'string' }, time_column: { type: 'string' } },
        required: ['metric', 'segment_column'] } },
    { name: 'sample_rows',
      description: 'Return up to 50 raw rows (optionally filtered / sorted / projected) to inspect individual records.',
      input_schema: { type: 'object', properties: { filters: FILTERS, columns: { type: 'array', items: { type: 'string' } }, sort_by: { type: 'string' },
        descending: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 50 } } } }
  ];

  function runTool(t, name, args) {
    try {
      let res, summary;
      if (name === 'aggregate') {
        res = aggregate(t, args.metric, args.agg || 'sum', args.group_by, args.filters, args.sort || 'desc', parseInt(args.limit || 25, 10));
        summary = `${res.agg}(${res.metric || '*'})` + (res.group_by ? ` by ${res.group_by}` : '');
      } else if (name === 'time_series') {
        if (!args.metric) throw new AnalyticsError("'metric' is required");
        res = timeSeries(t, args.metric, args.time_column, args.agg || 'sum', args.filters);
        summary = `${res.agg}(${res.metric}) over ${res.time_column}`;
      } else if (name === 'correlations') {
        res = correlations(t, args.target, parseInt(args.limit || 10, 10));
        summary = 'correlations' + (args.target ? ` vs ${args.target}` : '');
      } else if (name === 'segment_change') {
        if (!args.metric || !args.segment_column) throw new AnalyticsError("'metric' and 'segment_column' are required");
        res = segmentChange(t, args.metric, args.segment_column, args.time_column);
        summary = `change in ${res.metric} by ${res.segment_column}`;
      } else if (name === 'sample_rows') {
        res = sampleRows(t, args.filters, args.columns, parseInt(args.limit || 20, 10), args.sort_by, args.descending !== false);
        summary = `${res.rows.length} of ${res.rows_matched} rows`;
      } else {
        return [JSON.stringify({ error: `Unknown tool '${name}'` }), true, `unknown tool ${name}`];
      }
      if (Array.isArray(args.filters) && args.filters.length)
        summary += ' where ' + args.filters.map(f => `${f.column} ${f.op} ${Array.isArray(f.value) ? f.value.join('|') : f.value}`).join(', ');
      return [JSON.stringify(res), false, summary];
    } catch (e) {
      return [JSON.stringify({ error: e.message }), true, `${name} failed: ${e.message}`];
    }
  }

  /* ---------------------------------------------------------------- prompts & schemas (copy of prompts.py) */
  const CHART_TYPES = ['bar', 'hbar', 'stackedBar', 'stackedHBar', 'percentBar', 'radar', 'pareto',
    'line', 'area', 'stackedArea', 'stepline', 'cumulative', 'combo', 'waterfall',
    'pie', 'doughnut', 'halfDoughnut', 'polarArea', 'treemap', 'funnel',
    'histogram', 'scatter', 'bubble', 'heatmap', 'kpi', 'gauge', 'table'];
  const GROUPED_CHART_TYPES = new Set(['stackedBar', 'stackedHBar', 'percentBar', 'stackedArea', 'heatmap']);

  const ANALYST_SYSTEM = `You are the data analyst, embedded in an enterprise BI dashboard.

How you work:
- Every number you state must come from a tool result or from the "Page facts" the user message provides. Never estimate, extrapolate silently, or invent figures. If the data cannot answer the question, say so plainly and suggest a question it can answer.
- Use the data tools to compute what you need. Prefer one well-targeted aggregate over many small ones; call several tools in parallel when they are independent.
- Column names are exact; check them against the dataset profile before calling a tool.

How you answer:
- Lead with the direct answer in the first sentence, with the key figure in **bold**.
- Then at most 3 short supporting points (a short bullet list is fine). Mention the segment, period, or filter the figure applies to.
- Write for a business reader. Format large numbers readably (e.g. 1.2M, 48.3K, 12.5%).
- Markdown only: **bold**, *italic*, bullet or numbered lists, \`code\` for column names. No headings, tables, HTML, or emoji.
- Keep it under 160 words unless the user asks for detail.`;

  const CONTEXT_ONLY_SYSTEM = `You are the analyst assistant inside an enterprise BI dashboard.
Answer only from the "Page facts" in the user message (data the application already computed). Do not invent figures; if the facts do not cover the question, say what is missing.
Lead with the direct answer, figures in **bold**, then at most 4 short bullets. Markdown only (bold, italic, lists, \`code\`), no headings, tables, HTML or emoji. Under 180 words unless asked for more.`;

  const DASHBOARD_SYSTEM = `You design BI dashboards. Given a dataset profile and a user's request, choose the chart types and the column mapping that best answer it.
Rules:
- x must be a dimension (category or time) column and y a numeric column, both copied exactly from the profile.
- group is an optional second dimension for series splitting; use "" when not needed.
- charts: 1-6 types from the allowed list, most important first. Time on x -> line/area/cumulative/combo; share of total -> doughnut/pie/treemap; ranking or comparison -> bar/hbar/pareto/table; a headline number -> kpi or gauge; distribution of one numeric -> histogram; relationship between two numerics -> scatter/bubble; ordered stages -> funnel; step-by-step change -> waterfall.
- stackedBar, stackedHBar, percentBar, stackedArea and heatmap need a group column; only use them when you set group.
- name: a short dashboard title (max 6 words), no quotes.
- rationale: one sentence explaining the choice.`;

  const INSIGHTS_SYSTEM = `You are a senior business analyst writing the "AI Analysis" panel of a BI dashboard.
You receive statistics computed from the dataset (trend summary, correlations, segment contributions, profile). Write only from those numbers; do not invent any figure.
Each field is short markdown (bold key figures, no headings/HTML/emoji):
- headline: one sentence, the single most important takeaway.
- trend: 2-3 sentences on direction, magnitude, peak/trough and volatility.
- correlation: 1-2 sentences interpreting the strongest relationships (say correlation is not causation when relevant).
- root_cause: 2-3 sentences on which segments drove the change and the likely lever.
- recommendations: 3-5 concrete, prioritized actions, each one sentence starting with a verb and tied to a figure.`;

  const REPORT_SYSTEM = `You write executive reports from computed business data. Use only the figures provided; never invent numbers.
Tone: concise, confident, board-ready. Plain sentences without markdown symbols.
- title: report title.
- executive_summary: 3-4 sentences.
- key_findings: 3-5 one-sentence findings with figures.
- outlook: 2-3 sentences on trajectory (state it is based on the observed trend, not a guarantee).
- risks: 2-4 one-sentence risks.
- recommendations: 3-5 one-sentence actions.`;

  const obj = props => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
  const STR = { type: 'string' }, STR_LIST = { type: 'array', items: { type: 'string' } };
  const DASHBOARD_SCHEMA = obj({ name: STR, charts: { type: 'array', items: { type: 'string', enum: CHART_TYPES } }, x: STR, y: STR, group: STR, rationale: STR });
  const INSIGHTS_SCHEMA = obj({ headline: STR, trend: STR, correlation: STR, root_cause: STR, recommendations: STR_LIST });
  const REPORT_SCHEMA = obj({ title: STR, executive_summary: STR, key_findings: STR_LIST, outlook: STR, risks: STR_LIST, recommendations: STR_LIST });

  const SECTION_HINTS = {
    cfo: 'The user is on the CFO / executive dashboard: think revenue, margin, growth, churn, anomalies and fraud flags.',
    insights: 'The user is on the AI Analysis page: focus on drivers, root causes and correlations.',
    predictive: 'The user is on Predictive Analysis: discuss the forecast in the page facts and the observed trend; be explicit about uncertainty.',
    comparison: 'The user is comparing two datasets; the page facts contain both sides.',
    whatif: 'The user is running a what-if scenario; the page facts contain the levers and projected values.',
    jira: 'The user is on Jira sprint intelligence; the page facts contain the sprint tickets as JSON.',
    chart: 'The user asked about one specific chart; focus on its metric and dimension.',
    dashboard: 'The user is viewing a dashboard built on this dataset.'
  };

  /* ---------------------------------------------------------------- Claude gateway (port of client.py) */
  class AIError extends Error { constructor(msg, code) { super(msg); this.code = code || 'ai_error'; } }

  function headers(beta) {
    const h = { 'content-type': 'application/json', 'x-api-key': Key.get(), 'anthropic-version': API_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true' };
    if (beta) h['anthropic-beta'] = beta;
    return h;
  }
  const resolveModel = m => (ALLOWED_MODELS.includes(m) ? m : DEFAULT_MODEL);
  const supportsFallback = m => !m.startsWith('claude-haiku');   // Haiku 5.5 has no server-side refusal fallback

  function errorFor(status, data) {
    const msg = data && data.error && data.error.message;
    if (status === 401) return new AIError('Claude API key is invalid', 'ai_auth');
    if (status === 403) return new AIError('This API key lacks permission for the selected model', 'ai_permission');
    if (status === 404) return new AIError('Model was not found for this API key', 'ai_model_not_found');
    if (status === 429) return new AIError('Claude API rate limit reached, try again shortly', 'ai_rate_limited');
    if (status === 529) return new AIError('Claude is overloaded right now, try again shortly', 'ai_overloaded');
    if (status === 400) return new AIError('Claude API rejected the request: ' + (msg || 'bad request'), 'ai_bad_request');
    return new AIError(`Claude API error (${status})` + (msg ? ': ' + msg : ''), 'ai_upstream');
  }

  async function create({ model, system, messages, effort, tools, toolChoice, jsonSchema, maxTokens }) {
    if (!Key.get()) throw new AIError('Add your Anthropic API key in Settings to use Claude', 'ai_not_configured');
    const outputConfig = { effort: effort || DEFAULT_EFFORT };
    if (jsonSchema) outputConfig.format = { type: 'json_schema', schema: jsonSchema };
    const body = { model, max_tokens: maxTokens || MAX_TOKENS, system, messages, output_config: outputConfig,
      cache_control: { type: 'ephemeral' } };
    if (tools) body.tools = tools;
    if (toolChoice) body.tool_choice = toolChoice;
    const fb = supportsFallback(model);
    if (fb) body.fallbacks = 'default';

    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 300000);
      let res, data = null;
      try {
        res = await fetch(API + '/messages', { method: 'POST', headers: headers(fb ? FALLBACK_BETA : null), body: JSON.stringify(body), signal: ctrl.signal });
        data = await res.json().catch(() => null);
      } catch (e) {
        if (attempt < 2) { await new Promise(r => setTimeout(r, 1000 * 2 ** attempt)); continue; }
        throw new AIError(e.name === 'AbortError' ? 'Claude request timed out' : 'Could not reach the Claude API (check your connection)', 'ai_unreachable');
      } finally { clearTimeout(timer); }
      if (!res.ok) {
        if ((res.status === 429 || res.status === 529 || res.status >= 500) && attempt < 2) {
          const wait = Number(res.headers.get('retry-after')) * 1000 || 1500 * 2 ** attempt;
          await new Promise(r => setTimeout(r, Math.min(wait, 20000))); continue;
        }
        throw errorFor(res.status, data);
      }
      if (data.stop_reason === 'refusal') throw new AIError('Claude declined this request', 'ai_refusal');
      return data;
    }
  }
  const textOf = resp => (resp.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
  const usageOf = resp => { const u = resp.usage || {}; return { input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0,
    cache_read_input_tokens: u.cache_read_input_tokens || 0, cache_creation_input_tokens: u.cache_creation_input_tokens || 0 }; };
  const addUsage = (total, resp) => { for (const [k, v] of Object.entries(usageOf(resp))) total[k] = (total[k] || 0) + v; };

  function parseJSON(resp) {
    try { return JSON.parse(textOf(resp)); }
    catch (e) { throw new AIError(resp.stop_reason === 'max_tokens' ? "Claude's structured answer was cut off" : 'Claude returned malformed JSON', 'ai_bad_output'); }
  }

  /* ---------------------------------------------------------------- AI use cases (port of service.py) */
  function currentTable() {
    const d = STATE.cleanData; if (!d) return null;
    return new Table(d.columns, d.types, d.rows);
  }
  const datasetName = () => STATE.datasetName || STATE.fileName || 'Working dataset';
  const profileBlock = t => `Dataset: '${datasetName()}' (source ${STATE.source || 'upload'})\nProfile (JSON):\n${JSON.stringify(profile(t))}`;

  async function ask(question, o) {
    o = o || {};
    const model = resolveModel(STATE.model);
    const table = o.useDataset !== false ? currentTable() : null;
    const parts = [];
    if (table) parts.push(profileBlock(table));
    if (o.focus) parts.push('Current focus: ' + JSON.stringify(o.focus));
    const hint = SECTION_HINTS[o.section || 'general']; if (hint) parts.push(hint);
    if (o.context) parts.push('Page facts (computed by the app):\n' + String(o.context).slice(0, 60000));
    parts.push('Question: ' + question);
    const messages = [{ role: 'user', content: parts.join('\n\n') }];
    const system = table ? ANALYST_SYSTEM : CONTEXT_ONLY_SYSTEM;
    const tools = table ? TOOLS : null;
    const usage = {}, trace = [];
    let resp = null;
    for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
      const last = i === MAX_TOOL_ITERATIONS - 1;
      resp = await create({ model, system, messages, effort: STATE.effort, tools, toolChoice: tools && last ? { type: 'none' } : null });
      addUsage(usage, resp);
      if (resp.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: resp.content }); continue; }
      const calls = (resp.content || []).filter(b => b.type === 'tool_use');
      if (resp.stop_reason !== 'tool_use' || !calls.length || !table) break;
      messages.push({ role: 'assistant', content: resp.content });
      const results = calls.map(call => {
        const args = call.input && typeof call.input === 'object' ? call.input : {};
        let [out, isErr, summary] = runTool(table, call.name, args);
        if (out.length > MAX_TOOL_RESULT_CHARS) out = out.slice(0, MAX_TOOL_RESULT_CHARS) + '..."} (truncated: narrow the query with filters/limit)';
        trace.push({ tool: call.name, input: args, summary });
        return { type: 'tool_result', tool_use_id: call.id, content: out, is_error: isErr };
      });
      messages.push({ role: 'user', content: results });
    }
    let answer = resp ? textOf(resp) : '';
    if (!answer) answer = "I couldn't produce an answer for that. Try rephrasing, or ask about a specific metric.";
    if (resp && resp.stop_reason === 'max_tokens') answer += '\n\n*(answer truncated)*';
    return { answer, model: resp ? resp.model : model, tool_calls: trace, usage };
  }

  function validateSpec(data, t) {
    const col = (name, pool) => { if (!name) return null; try { const c = t.resolve(name); return pool.includes(c) ? c : null; } catch (e) { return null; } };
    const dims = t.categorical.length ? t.categorical : t.columns;
    const nums = t.numeric.length ? t.numeric : t.columns;
    const x = col(data.x, dims) || t.timeColumn() || dims[0];
    const y = col(data.y, nums) || nums[0];
    let group = col(data.group, dims); if (group === x) group = null;
    let charts = (data.charts || []).filter(c => CHART_TYPES.includes(c) && (group || !GROUPED_CHART_TYPES.has(c))).slice(0, 6);
    if (!charts.length) charts = ['bar', 'line', 'doughnut'];
    return { name: String(data.name || 'AI Dashboard').trim().slice(0, 60), charts: [...new Set(charts)], x, y, group,
      rationale: String(data.rationale || '').trim() };
  }

  async function dashboardSpec(prompt) {
    const t = currentTable(); if (!t) throw new AIError('Import a dataset first', 'no_dataset');
    const model = resolveModel(STATE.model);
    const msg = `${profileBlock(t)}\n\nAllowed chart types: ${CHART_TYPES.join(', ')}\n\nRequest: ${prompt}`;
    const resp = await create({ model, system: DASHBOARD_SYSTEM, messages: [{ role: 'user', content: msg }],
      effort: STATE.effort || 'low', jsonSchema: DASHBOARD_SCHEMA, maxTokens: 4000 });
    const spec = validateSpec(parseJSON(resp), t);
    spec.model = resp.model; spec.usage = usageOf(resp);
    return spec;
  }

  function facts(t, metric, timeCol, segCol) {
    const nums = t.numeric;
    metric = metric ? t.resolve(metric)
      : nums.find(c => ['revenue', 'sales', 'amount', 'income', 'value'].some(k => c.toLowerCase().includes(k))) || nums[0];
    if (!metric) throw new AIError('This dataset has no numeric column to analyse', 'no_metric');
    timeCol = timeCol ? t.resolve(timeCol) : t.timeColumn();
    segCol = segCol ? t.resolve(segCol) : t.categorical.find(c => c !== timeCol) || null;
    const f = { metric, profile: profile(t, 8) };
    if (timeCol) {
      try { const ts = timeSeries(t, metric, timeCol); f.trend = Object.assign({ time_column: timeCol }, ts.summary || {}); }
      catch (e) { f.trend_error = e.message; }
    }
    f.correlations = correlations(t, null, 8).pairs;
    if (segCol) {
      f.by_segment = aggregate(t, metric, 'sum', segCol, null, 'desc', 15);
      if (timeCol && segCol !== timeCol) { try { f.segment_change = segmentChange(t, metric, segCol, timeCol); } catch (e) {} }
    }
    return f;
  }

  async function insights(extra) {
    const t = currentTable(); if (!t) throw new AIError('Import a dataset first', 'no_dataset');
    extra = extra || {};
    const model = resolveModel(STATE.model);
    let msg = `Dataset: '${datasetName()}'\nComputed statistics (JSON):\n${JSON.stringify(facts(t, extra.metric, extra.time_column, extra.segment_column))}`;
    if (extra.context) msg += '\n\nAdditional page facts:\n' + extra.context;
    const resp = await create({ model, system: INSIGHTS_SYSTEM, messages: [{ role: 'user', content: msg }],
      effort: STATE.effort, jsonSchema: INSIGHTS_SCHEMA, maxTokens: 8000 });
    return Object.assign(parseJSON(resp), { model: resp.model });
  }

  async function report(type, title) {
    const t = currentTable(); if (!t) throw new AIError('Import a dataset first', 'no_dataset');
    const model = resolveModel(STATE.model);
    const audience = { board: 'the Board of Directors (governance, performance, key risks)', investor: 'investors (growth, financial performance, outlook)',
      quarterly: 'management, quarterly performance review', annual: 'management, full-year strategic review',
      presentation: 'an executive slide presentation' }[type] || 'management';
    const msg = `Write a report for ${audience}. Title hint: ${title || datasetName()}.\nComputed statistics (JSON):\n${JSON.stringify(facts(t, null, null, null))}`;
    const resp = await create({ model, system: REPORT_SYSTEM, messages: [{ role: 'user', content: msg }],
      effort: STATE.effort, jsonSchema: REPORT_SCHEMA, maxTokens: 8000 });
    return Object.assign(parseJSON(resp), { model: resp.model });
  }

  /* Cheap reachability check: Models API, no tokens billed. */
  async function ping(model) {
    try {
      const res = await fetch(API + '/models/' + encodeURIComponent(model), { headers: headers(null) });
      const data = await res.json().catch(() => null);
      if (res.ok) return [true, (data && data.display_name ? data.display_name : model) + ' available'];
      return [false, errorFor(res.status, data).message];
    } catch (e) { return [false, 'Could not reach api.anthropic.com'] }
  }

  /* ---------------------------------------------------------------- plug into the app's AIEngine */
  Object.assign(AIEngine, {
    available() { return !!Key.get() && this.ready; },
    async ensureDataset() { return STATE.datasetId || null; },
    ask, dashboardSpec, insights, report: report,
    async refreshStatus(probe) {
      const has = !!Key.get();
      const st = { configured: has, reachable: null, detail: has ? 'API key saved in this browser' : 'No API key yet — add one above',
        default_model: DEFAULT_MODEL, allowed_models: ALLOWED_MODELS, default_effort: DEFAULT_EFFORT };
      if (has && probe) [st.reachable, st.detail] = await ping(resolveModel(STATE.model));
      this.status = st;
      this.ready = has && st.reachable !== false;
      if (!ALLOWED_MODELS.includes(STATE.model)) setModelQuiet(DEFAULT_MODEL);
      const dot = document.getElementById('aiDot'); if (dot) dot.classList.toggle('off', !this.ready);
      const sb = document.getElementById('sbAiStatus');
      if (sb) sb.textContent = this.ready ? 'Claude API · grounded answers' : has ? 'Claude unreachable · local engine' : 'No API key · local engine';
      const box = document.getElementById('aiStatusBox');
      if (box) box.innerHTML = this.ready
        ? `<span style="color:var(--accent)">●</span> ${escapeHtml(st.detail)} · model ${escapeHtml(STATE.model)} · effort ${escapeHtml(STATE.effort || DEFAULT_EFFORT)}`
        : has ? `<span style="color:var(--danger)">●</span> ${escapeHtml(st.detail)} — answers use the local engine until this is fixed.`
          : `<span style="color:var(--warn)">●</span> No API key yet — AI answers use the local rule-based engine.`;
      const keyBox = document.getElementById('apiKeyInput');
      if (keyBox) keyBox.placeholder = has ? 'Key saved (' + (Key.remembered() ? 'on this device' : 'this session only') + ') — paste a new one to replace' : 'sk-ant-…';
      const rem = document.getElementById('apiKeyRemember'); if (rem && has) rem.checked = Key.remembered();
      if (typeof renderConnections === 'function') renderConnections();
      return st;
    }
  });

  window.saveApiKey = async function () {
    const inp = document.getElementById('apiKeyInput');
    const k = (inp.value || '').trim();
    if (!k) { toast(Key.get() ? 'Key unchanged' : 'Paste your Anthropic API key first'); return; }
    if (!/^sk-ant-/.test(k)) toast('That does not look like an Anthropic API key (they start with sk-ant-) — checking anyway…');
    Key.set(k, document.getElementById('apiKeyRemember').checked);
    inp.value = '';
    const st = await AIEngine.refreshStatus(true);
    toast(st.reachable ? 'Claude connected — ' + st.detail : 'Key saved, but Claude check failed: ' + st.detail);
  };
  window.forgetApiKey = function () {
    Key.clear(); AIEngine.refreshStatus(false); toast('API key removed from this browser');
  };
  window.CLAUDE_BROWSER = { hasKey: () => !!Key.get() };
})();
