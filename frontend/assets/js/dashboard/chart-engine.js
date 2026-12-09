/* ============================ CHART ENGINE ============================
 * A widget = one dashboard tile, described by plain JSON (so it can be stored and re-rendered):
 *   {id, type, title, x, y, y2, size, group, agg, sort, limit, bins, target,
 *    palette, color, span, height, legend, labels, smooth, grid, format, sql}
 * renderWidget(widget, container) draws it with Chart.js (or HTML for table / heatmap / KPI / treemap)
 * and returns {chart, destroy()}. makeChart() keeps its old signature for the builder and AI views.
 */

/* ---------- catalogue ---------- */
const CHART_CATALOG = [
  // Comparison
  { id: 'bar', name: 'Bar', cat: 'Comparison', ic: 'i-bar' },
  { id: 'hbar', name: 'Horizontal bar', cat: 'Comparison', ic: 'i-hbar' },
  { id: 'stackedBar', name: 'Stacked bar', cat: 'Comparison', ic: 'i-stack', needs: 'group' },
  { id: 'stackedHBar', name: 'Stacked H-bar', cat: 'Comparison', ic: 'i-hbar', needs: 'group' },
  { id: 'percentBar', name: '100% stacked', cat: 'Comparison', ic: 'i-stack', needs: 'group' },
  { id: 'radar', name: 'Radar', cat: 'Comparison', ic: 'i-radar' },
  { id: 'pareto', name: 'Pareto', cat: 'Comparison', ic: 'i-combo' },
  // Trend
  { id: 'line', name: 'Line', cat: 'Trend', ic: 'i-line' },
  { id: 'area', name: 'Area', cat: 'Trend', ic: 'i-area' },
  { id: 'stackedArea', name: 'Stacked area', cat: 'Trend', ic: 'i-area', needs: 'group' },
  { id: 'stepline', name: 'Stepped line', cat: 'Trend', ic: 'i-step' },
  { id: 'cumulative', name: 'Running total', cat: 'Trend', ic: 'i-trend-up' },
  { id: 'combo', name: 'Bar + line', cat: 'Trend', ic: 'i-combo', needs: 'y2' },
  { id: 'waterfall', name: 'Waterfall', cat: 'Trend', ic: 'i-waterfall' },
  // Composition
  { id: 'pie', name: 'Pie', cat: 'Composition', ic: 'i-pie' },
  { id: 'doughnut', name: 'Doughnut', cat: 'Composition', ic: 'i-donut' },
  { id: 'halfDoughnut', name: 'Half doughnut', cat: 'Composition', ic: 'i-gauge' },
  { id: 'polarArea', name: 'Polar area', cat: 'Composition', ic: 'i-polar' },
  { id: 'treemap', name: 'Treemap', cat: 'Composition', ic: 'i-treemap' },
  { id: 'funnel', name: 'Funnel', cat: 'Composition', ic: 'i-funnel' },
  // Distribution & relationship
  { id: 'histogram', name: 'Histogram', cat: 'Distribution', ic: 'i-hist' },
  { id: 'scatter', name: 'Scatter', cat: 'Distribution', ic: 'i-scatter', needs: 'y2' },
  { id: 'bubble', name: 'Bubble', cat: 'Distribution', ic: 'i-scatter' },
  { id: 'heatmap', name: 'Heatmap', cat: 'Distribution', ic: 'i-heat', needs: 'group' },
  // Single value & tables
  { id: 'kpi', name: 'KPI + sparkline', cat: 'Single value', ic: 'i-kpi' },
  { id: 'gauge', name: 'Gauge', cat: 'Single value', ic: 'i-gauge' },
  { id: 'table', name: 'Table', cat: 'Single value', ic: 'i-table' },
  { id: 'insight', name: 'AI insight', cat: 'Single value', ic: 'i-spark' }
];
const CHART_CATS = ['Comparison', 'Trend', 'Composition', 'Distribution', 'Single value'];
const CHART_BY_ID = Object.fromEntries(CHART_CATALOG.map(c => [c.id, c]));
// Wizard picker / plate dropdown read CHART_TYPES: add the new types to it (it is a const array, so mutate).
CHART_CATALOG.forEach(c => { if (!CHART_TYPES.some(t => t.id === c.id)) CHART_TYPES.push({ id: c.id, name: c.name, ic: c.ic }); });
CHART_TYPES.forEach(t => { const c = CHART_BY_ID[t.id]; if (c) { t.name = c.name; t.ic = c.ic; } });

/* Nearest classic Chart.js type, for consumers that only know the original 11 (published page). */
const BASIC_TYPE = {
  stackedBar: 'bar', stackedHBar: 'hbar', percentBar: 'bar', pareto: 'bar', histogram: 'bar', waterfall: 'bar',
  heatmap: 'bar', table: 'bar', kpi: 'line', combo: 'bar', cumulative: 'area', stackedArea: 'area',
  halfDoughnut: 'doughnut', gauge: 'doughnut', treemap: 'pie', funnel: 'hbar', insight: 'bar'
};
function basicChartType(t) { return BASIC_TYPE[t] || t; }

const PALETTES = {
  ember: ['#f97316', '#3b82f6', '#a855f7', '#14b8a6', '#eab308', '#ef4444', '#22c55e', '#ec4899', '#64748b'],
  indigo: ['#4f46e5', '#0891b2', '#a855f7', '#34d399', '#f6c453', '#fb7185', '#60a5fa', '#7a5cd0', '#94a3b8'],
  ocean: ['#0c4a6e', '#0369a1', '#0891b2', '#06b6d4', '#22d3ee', '#67e8f9', '#38bdf8', '#7dd3fc', '#94a3b8'],
  sunset: ['#be123c', '#e11d48', '#f97316', '#f59e0b', '#facc15', '#fb7185', '#c026d3', '#7c3aed', '#94a3b8'],
  forest: ['#14532d', '#15803d', '#22c55e', '#84cc16', '#a3e635', '#65a30d', '#0d9488', '#2dd4bf', '#94a3b8'],
  mono: ['#312e81', '#3730a3', '#4338ca', '#4f46e5', '#6366f1', '#818cf8', '#a5b4fc', '#c7d2fe', '#cbd5e1'],
  vivid: ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#94a3b8']
};
const AGGS = { sum: 'Sum', avg: 'Average', count: 'Count', min: 'Min', max: 'Max', median: 'Median', distinct: 'Distinct count' };
const FORMATS = { auto: 'Auto (1.2K)', full: 'Full (1,234)', decimal: 'Decimal (1,234.56)', currency: 'Currency ($1.2K)', percent: 'Percent (12.3%)' };
const HEIGHTS = { s: 170, m: 220, l: 320, xl: 440 };
const INK = '#8a94a6', GRID = 'rgba(255,255,255,.06)';

/* ---------- data helpers ---------- */
function ceNum(v) { if (typeof v === 'number') return v; const n = parseFloat(String(v).replace(/[,$%\s]/g, '')); return isFinite(n) ? n : NaN; }
function ceCols(d, kind) { return d.columns.filter(c => kind === 'num' ? d.types[c] === 'num' : d.types[c] !== 'num'); }
function ceAgg(vals, agg) {
  if (agg === 'count') return vals.length;
  if (agg === 'distinct') return new Set(vals).size;
  const v = vals.map(ceNum).filter(x => !isNaN(x));
  if (!v.length) return 0;
  switch (agg) {
    case 'avg': return v.reduce((a, b) => a + b, 0) / v.length;
    case 'min': return Math.min(...v);
    case 'max': return Math.max(...v);
    case 'median': { const s = v.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
    default: return v.reduce((a, b) => a + b, 0);
  }
}
function ceFormat(v, format) {
  if (v == null || isNaN(v)) return '—';
  const a = Math.abs(v);
  const short = n => { const x = Math.abs(n); return (n < 0 ? '-' : '') + (x >= 1e9 ? (x / 1e9).toFixed(1) + 'B' : x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : (x % 1 ? x.toFixed(x < 10 ? 2 : 1) : x)); };
  switch (format) {
    case 'full': return Math.round(v).toLocaleString();
    case 'decimal': return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'currency': return (v < 0 ? '-$' : '$') + short(a);
    case 'percent': return v.toFixed(1) + '%';
    default: return short(v);
  }
}
/* Rates, percentages and ratios should be averaged, not summed. */
function ceIsRate(d, col) {
  if (/(rate|pct|percent|ratio|margin|share|score|avg|average|mean|probability|conversion)/i.test(col)) return true;
  const i = d.columns.indexOf(col), v = d.rows.slice(0, 200).map(r => ceNum(r[i])).filter(x => !isNaN(x));
  return v.length > 0 && v.every(x => x >= 0 && x <= 1) && v.some(x => x % 1 !== 0);
}
function ceDefaultAgg(d, col) { return ceIsRate(d, col) ? 'avg' : 'sum'; }
/* Rows after the dashboard-wide filter. */
function ceRows(d) {
  const f = STATE.dashFilter;
  if (!f || !f.col || f.value == null || f.value === '') return d.rows;
  const i = d.columns.indexOf(f.col); if (i < 0) return d.rows;
  return d.rows.filter(r => String(r[i]) === String(f.value));
}
function ceLooksTemporal(d, col) {
  if (d.types[col] === 'date') return true;
  const i = d.columns.indexOf(col);
  const sample = d.rows.slice(0, 20).map(r => String(r[i]));
  return sample.length > 0 && sample.every(s => /^\d{4}[-/]\d{1,2}([-/]\d{1,2})?/.test(s) || /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(s) || /^q[1-4]/i.test(s));
}

/* Aggregate y (by agg) per x category, optionally split by a group column.
 * Returns {labels, series:[{name, values}], total:[...]} with sort/limit applied to labels and top-8 groups. */
function ceSeries(d, w) {
  const rows = ceRows(d), xi = d.columns.indexOf(w.x), yi = d.columns.indexOf(w.y);
  const gi = w.group && w.group !== '(none)' ? d.columns.indexOf(w.group) : -1;
  const agg = w.agg || 'sum';
  const cells = new Map(), groups = new Map(), labels = [];
  rows.forEach(r => {
    const k = String(r[xi] ?? '(blank)');
    if (!cells.has(k)) { cells.set(k, new Map()); labels.push(k); }
    const g = gi >= 0 ? String(r[gi] ?? '(blank)') : '__all';
    const m = cells.get(k); if (!m.has(g)) m.set(g, []);
    m.get(g).push(yi >= 0 ? r[yi] : 1);
    if (gi >= 0) groups.set(g, (groups.get(g) || 0) + (ceNum(yi >= 0 ? r[yi] : 1) || 0));
  });
  let groupNames = gi >= 0 ? [...groups.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]) : ['__all'];
  const other = groupNames.length > 8 ? groupNames.slice(7) : [];
  if (other.length) groupNames = groupNames.slice(0, 7).concat(['Other']);
  const value = (k, g) => {
    const m = cells.get(k);
    if (g === 'Other') { const all = [].concat(...other.map(o => m.get(o) || [])); return all.length ? ceAgg(all, agg) : 0; }
    const v = m.get(g); return v ? ceAgg(v, agg) : 0;
  };
  const allVals = k => ceAgg([].concat(...[...cells.get(k).values()]), agg);
  let order = labels.slice();
  const totals = Object.fromEntries(order.map(k => [k, allVals(k)]));
  const sort = w.sort || (ceLooksTemporal(d, w.x) ? 'label' : 'none');
  if (sort === 'desc') order.sort((a, b) => totals[b] - totals[a]);
  else if (sort === 'asc') order.sort((a, b) => totals[a] - totals[b]);
  else if (sort === 'label') order.sort((a, b) => { const na = ceNum(a), nb = ceNum(b); return !isNaN(na) && !isNaN(nb) ? na - nb : a.localeCompare(b, undefined, { numeric: true }); });
  if (w.limit > 0) order = order.slice(0, w.limit);
  return {
    labels: order,
    total: order.map(k => totals[k]),
    series: groupNames.map(g => ({ name: g === '__all' ? prettify(w.agg === 'count' ? 'count' : w.y) : g, values: order.map(k => value(k, g)) }))
  };
}
function ceHex(c, a) {
  const h = c.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function cePalette(w) { const p = (PALETTES[w.palette] || PALETTES.ember).slice(); if (w.color) p[0] = w.color; return p; }
function ceSafeId(s) { return String(s).replace(/[^\w-]/g, '_'); }

/* ---------- inline plugin: value labels ---------- */
const ceValueLabels = {
  id: 'ceValueLabels',
  afterDatasetsDraw(chart, args, opts) {
    if (!opts || !opts.enabled) return;
    const { ctx } = chart; ctx.save();
    ctx.font = '600 10.5px Inter, system-ui, sans-serif'; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    const circ = ['pie', 'doughnut', 'polarArea'].includes(chart.config.type);
    const visible = chart.data.datasets.map((ds, di) => di).filter(di => !chart.getDatasetMeta(di).hidden && !chart.data.datasets[di].ceNoLabels);
    const crowded = !circ && visible.reduce((a, di) => a + chart.getDatasetMeta(di).data.length, 0) > 40;
    chart.data.datasets.forEach((ds, di) => {
      const meta = chart.getDatasetMeta(di); if (meta.hidden || ds.ceNoLabels) return;
      if (crowded && di !== visible[visible.length - 1]) return;   // only label the last series when busy
      meta.data.forEach((el, i) => {
        let v = ds.data[i]; if (v == null) return;
        if (ds.ceRaw) v = ds.ceRaw[i];
        else if (Array.isArray(v)) v = v[1] - v[0];
        else if (typeof v === 'object') v = v.y;
        if (meta.data.length > 30 && i % Math.ceil(meta.data.length / 30)) return;   // avoid clutter
        const txt = ceFormat(v, opts.format);
        if (circ) { const p = el.tooltipPosition(); ctx.fillStyle = '#fff'; ctx.fillText(txt, p.x, p.y); ctx.fillStyle = '#cbd5e1'; return; }
        const horiz = chart.options.indexAxis === 'y';
        if (horiz) { ctx.textAlign = 'left'; ctx.fillText(txt, el.x + 4, el.y + 3.5); ctx.textAlign = 'center'; }
        else ctx.fillText(txt, el.x, el.y - 5);
      });
    });
    ctx.restore();
  }
};

/* ---------- Chart.js config builders ---------- */
function ceBaseOptions(w, opts) {
  const o = opts || {};
  const fmtTick = v => ceFormat(v, w.format);
  const grid = w.grid !== false;
  const axis = (extra) => Object.assign({ ticks: { color: INK, font: { size: 11 } }, grid: { color: GRID, display: grid }, border: { display: false } }, extra || {});
  const options = {
    responsive: true, maintainAspectRatio: false, animation: { duration: 450 },
    interaction: { mode: o.circ ? 'nearest' : 'index', intersect: !!o.circ },
    plugins: {
      legend: { display: o.legend, position: o.circ ? 'right' : 'top', align: 'end', labels: { color: INK, boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11 } } },
      tooltip: { backgroundColor: '#1a2130', borderColor: '#2b3446', borderWidth: 1, titleColor: '#e7ebf2', bodyColor: '#c4cbd8', padding: 10, cornerRadius: 8, titleFont: { weight: '600' },
        callbacks: { label: c => { const raw = c.dataset.ceRaw ? c.dataset.ceRaw[c.dataIndex] : (c.parsed && typeof c.parsed === 'object' ? (c.chart.options.indexAxis === 'y' ? c.parsed.x : (c.parsed.y ?? c.parsed.r ?? c.parsed)) : c.parsed);
          const name = c.dataset.label || c.label || ''; return ' ' + (name ? name + ': ' : '') + (o.percent ? Number(raw).toFixed(1) + '%' : ceFormat(Number(raw), w.format)); } } },
      ceValueLabels: { enabled: !!w.labels, format: o.percent ? 'percent' : w.format }
    }
  };
  if (!o.circ) {
    const valueAxis = axis({ beginAtZero: true, stacked: !!o.stacked, ticks: { color: INK, font: { size: 11 }, callback: o.percent ? v => v + '%' : fmtTick } });
    const catAxis = axis({ stacked: !!o.stacked, grid: { display: false }, ticks: { color: INK, font: { size: 11 }, autoSkip: true, maxRotation: 40 } });
    if (o.percent) valueAxis.max = 100;
    options.scales = o.horizontal ? { x: valueAxis, y: catAxis } : { x: catAxis, y: valueAxis };
    if (o.horizontal) options.indexAxis = 'y';
    if (o.hideValueAxis) options.scales[o.horizontal ? 'x' : 'y'].display = false;
  } else if (o.radar) {
    options.scales = { r: { angleLines: { color: GRID }, grid: { color: GRID, display: grid }, pointLabels: { color: INK, font: { size: 11 } }, ticks: { display: false } } };
  }
  return options;
}

function ceConfig(d, w) {
  const pal = cePalette(w), type = w.type, smooth = w.smooth !== false ? 0.38 : 0;
  const multi = w.group && w.group !== '(none)';
  const S = () => ceSeries(d, w);
  const barDs = (s, i, extra) => Object.assign({ label: s.name, data: s.values, backgroundColor: pal[i % pal.length], borderRadius: 4, maxBarThickness: 46 }, extra || {});
  const lineDs = (s, i, extra) => Object.assign({ label: s.name, data: s.values, borderColor: pal[i % pal.length], backgroundColor: ceHex(pal[i % pal.length], .14),
    borderWidth: 2.4, tension: smooth, pointRadius: s.values.length > 40 ? 0 : 2.5, pointHoverRadius: 5, pointBackgroundColor: pal[i % pal.length] }, extra || {});

  switch (type) {
    case 'bar': case 'hbar': case 'stackedBar': case 'stackedHBar': case 'percentBar': {
      const s = S(), stacked = type !== 'bar' && type !== 'hbar', horiz = type === 'hbar' || type === 'stackedHBar';
      let series = s.series;
      if (type === 'percentBar') series = series.map(x => ({ name: x.name, values: x.values.map((v, j) => { const t = s.series.reduce((a, y) => a + y.values[j], 0); return t ? v / t * 100 : 0; }) }));
      const single = series.length === 1;
      const ds = series.map((x, i) => barDs(x, i, single && !w.color && !multi && type === 'bar' ? { backgroundColor: x.values.map((_, j) => j === 0 ? pal[0] : ceHex(pal[0], .78)) } : {}));
      return { type: 'bar', data: { labels: s.labels, datasets: ds }, options: ceBaseOptions(w, { stacked: stacked || undefined, horizontal: horiz, percent: type === 'percentBar', legend: w.legend ?? !single }) };
    }
    case 'line': case 'area': case 'stepline': case 'stackedArea': {
      const s = S();
      const ds = s.series.map((x, i) => lineDs(x, i, { fill: type === 'area' ? 'origin' : type === 'stackedArea' ? (i ? '-1' : 'origin') : false, stepped: type === 'stepline' ? 'middle' : false,
        backgroundColor: ceHex(pal[i % pal.length], type === 'stackedArea' ? .35 : .14) }));
      return { type: 'line', data: { labels: s.labels, datasets: ds }, options: ceBaseOptions(w, { stacked: type === 'stackedArea', legend: w.legend ?? s.series.length > 1 }) };
    }
    case 'cumulative': {
      const s = S();
      const ds = s.series.map((x, i) => { let run = 0; return lineDs({ name: x.name + ' (running)', values: x.values.map(v => (run += v)) }, i, { fill: 'origin' }); });
      return { type: 'line', data: { labels: s.labels, datasets: ds }, options: ceBaseOptions(w, { legend: w.legend ?? s.series.length > 1 }) };
    }
    case 'combo': {
      const s = S(), y2 = w.y2 && w.y2 !== w.y ? w.y2 : null;
      const s2 = y2 ? ceSeries(d, Object.assign({}, w, { y: y2, group: '(none)', limit: 0 })) : null;
      const map2 = s2 ? Object.fromEntries(s2.labels.map((l, i) => [l, s2.series[0].values[i]])) : null;
      const opt = ceBaseOptions(w, { legend: w.legend ?? true });
      const ds = [barDs({ name: prettify(w.y), values: s.total }, 0, { order: 2, yAxisID: 'y' })];
      if (map2) {
        ds.push(lineDs({ name: prettify(y2), values: s.labels.map(l => map2[l] ?? 0) }, 1, { type: 'line', order: 1, yAxisID: 'y1' }));
        opt.scales.y1 = { position: 'right', beginAtZero: true, grid: { display: false }, border: { display: false }, ticks: { color: INK, font: { size: 11 }, callback: v => ceFormat(v, w.format) } };
      }
      return { type: 'bar', data: { labels: s.labels, datasets: ds }, options: opt };
    }
    case 'pareto': {
      const s = ceSeries(d, Object.assign({}, w, { sort: 'desc', group: '(none)' }));
      const tot = s.total.reduce((a, b) => a + b, 0) || 1; let run = 0;
      const cum = s.total.map(v => (run += v) / tot * 100);
      const opt = ceBaseOptions(w, { legend: w.legend ?? true });
      opt.scales.y1 = { position: 'right', min: 0, max: 100, grid: { display: false }, border: { display: false }, ticks: { color: INK, font: { size: 11 }, callback: v => v + '%' } };
      return { type: 'bar', data: { labels: s.labels, datasets: [
        barDs({ name: prettify(w.y), values: s.total }, 0, { order: 2 }),
        lineDs({ name: 'Cumulative %', values: cum }, 5, { type: 'line', yAxisID: 'y1', order: 1, ceNoLabels: true, ceRaw: undefined, tension: 0.2 })
      ] }, options: opt };
    }
    case 'waterfall': {
      const s = ceSeries(d, Object.assign({}, w, { group: '(none)' }));
      // each bar shows the change from the previous category; last bar is the closing total
      const deltas = s.total.map((v, i) => i === 0 ? v : v - s.total[i - 1]);
      let run = 0; const data = [], colors = [], raw = [];
      deltas.forEach(v => { data.push([run, run + v]); raw.push(v); colors.push(v >= 0 ? '#10b981' : '#ef4444'); run += v; });
      data.push([0, run]); raw.push(run); colors.push(pal[0]);
      colors[0] = pal[0];
      const opt = ceBaseOptions(w, { legend: false });
      opt.scales.y.beginAtZero = false;
      return { type: 'bar', data: { labels: s.labels.concat(['Closing']), datasets: [{ label: prettify(w.y) + ' change', data, ceRaw: raw, backgroundColor: colors, borderRadius: 3, maxBarThickness: 46 }] }, options: opt };
    }
    case 'funnel': {
      const s = ceSeries(d, Object.assign({}, w, { sort: w.sort && w.sort !== 'none' ? w.sort : 'desc', group: '(none)' }));
      const mx = Math.max(...s.total, 1);
      const opt = ceBaseOptions(w, { horizontal: true, hideValueAxis: true, legend: false });
      opt.scales.x.min = 0; opt.scales.x.max = mx; opt.scales.x.beginAtZero = false; opt.scales.x.grid.display = false;
      return { type: 'bar', data: { labels: s.labels, datasets: [{ label: prettify(w.y), data: s.total.map(v => [(mx - v) / 2, (mx + v) / 2]), ceRaw: s.total,
        backgroundColor: s.total.map((_, i) => ceHex(pal[0], Math.max(.28, 1 - i * .11))), borderRadius: 4, barPercentage: .96, categoryPercentage: .96 }] }, options: opt };
    }
    case 'pie': case 'doughnut': case 'polarArea': case 'halfDoughnut': {
      const s = ceSeries(d, Object.assign({}, w, { group: '(none)', limit: w.limit || 8, sort: w.sort && w.sort !== 'none' ? w.sort : 'desc' }));
      const opt = ceBaseOptions(w, { circ: true, legend: w.legend ?? true });
      if (type === 'halfDoughnut') { opt.rotation = -90; opt.circumference = 180; opt.cutout = '62%'; }
      if (type === 'doughnut') opt.cutout = '62%';
      if (type === 'polarArea') opt.scales = { r: { grid: { color: GRID }, ticks: { display: false } } };
      return { type: type === 'halfDoughnut' ? 'doughnut' : type, data: { labels: s.labels, datasets: [{ label: prettify(w.y), data: s.total,
        backgroundColor: s.labels.map((_, i) => type === 'polarArea' ? ceHex(pal[i % pal.length], .72) : pal[i % pal.length]), borderColor: '#fff', borderWidth: 2 }] }, options: opt };
    }
    case 'radar': {
      const s = ceSeries(d, Object.assign({}, w, { limit: w.limit || 10 }));
      const ds = s.series.map((x, i) => ({ label: x.name, data: x.values, borderColor: pal[i % pal.length], backgroundColor: ceHex(pal[i % pal.length], .16), borderWidth: 2, pointRadius: 2.5, pointBackgroundColor: pal[i % pal.length] }));
      return { type: 'radar', data: { labels: s.labels, datasets: ds }, options: ceBaseOptions(w, { circ: true, radar: true, legend: w.legend ?? s.series.length > 1 }) };
    }
    case 'scatter': {
      const rows = ceRows(d).slice(0, 4000);
      const yi = d.columns.indexOf(w.y), xcol = w.y2 && d.types[w.y2] === 'num' ? w.y2 : null, xi = xcol ? d.columns.indexOf(xcol) : -1;
      const gi = multi ? d.columns.indexOf(w.group) : -1;
      const buckets = new Map();
      rows.forEach((r, j) => { const g = gi >= 0 ? String(r[gi]) : prettify(w.y); if (!buckets.has(g)) buckets.set(g, []);
        const y = ceNum(r[yi]), x = xi >= 0 ? ceNum(r[xi]) : j; if (!isNaN(x) && !isNaN(y)) buckets.get(g).push({ x, y }); });
      const ds = [...buckets.entries()].slice(0, 8).map(([g, pts], i) => ({ label: g, data: pts, backgroundColor: ceHex(pal[i % pal.length], .65), borderColor: pal[i % pal.length], pointRadius: 3.5, pointHoverRadius: 6 }));
      const opt = ceBaseOptions(w, { legend: w.legend ?? ds.length > 1 });
      opt.interaction = { mode: 'nearest', intersect: true };
      opt.scales.x = { type: 'linear', title: { display: true, text: xcol ? prettify(xcol) : 'Row', color: INK, font: { size: 11 } }, ticks: { color: INK, font: { size: 11 }, callback: v => ceFormat(v, w.format) }, grid: { color: GRID, display: w.grid !== false }, border: { display: false } };
      opt.scales.y.title = { display: true, text: prettify(w.y), color: INK, font: { size: 11 } };
      opt.plugins.tooltip.callbacks.label = c => ` ${c.dataset.label}: (${ceFormat(c.parsed.x, w.format)}, ${ceFormat(c.parsed.y, w.format)})`;
      return { type: 'scatter', data: { datasets: ds }, options: opt };
    }
    case 'bubble': {
      // one bubble per category: x = aggregate of y2 (or rank), y = aggregate of y, radius = row count
      const s = ceSeries(d, Object.assign({}, w, { group: '(none)', limit: w.limit || 20 }));
      const cnt = ceSeries(d, Object.assign({}, w, { agg: 'count', group: '(none)', limit: 0 }));
      const cmap = Object.fromEntries(cnt.labels.map((l, i) => [l, cnt.total[i]]));
      const y2 = w.y2 && d.types[w.y2] === 'num' && w.y2 !== w.y ? w.y2 : null;
      const s2 = y2 ? ceSeries(d, Object.assign({}, w, { y: y2, group: '(none)', limit: 0 })) : null;
      const x2 = s2 ? Object.fromEntries(s2.labels.map((l, i) => [l, s2.total[i]])) : null;
      const mxc = Math.max(...Object.values(cmap), 1);
      const ds = s.labels.map((l, i) => ({ label: l, data: [{ x: x2 ? x2[l] : i + 1, y: s.total[i], r: 4 + Math.sqrt(cmap[l] / mxc) * 14 }],
        backgroundColor: ceHex(pal[i % pal.length], .55), borderColor: pal[i % pal.length], borderWidth: 1.5 }));
      const opt = ceBaseOptions(w, { legend: w.legend ?? false });
      opt.interaction = { mode: 'nearest', intersect: true };
      opt.scales.x = { type: 'linear', title: { display: true, text: y2 ? prettify(y2) : 'Rank', color: INK, font: { size: 11 } }, ticks: { color: INK, font: { size: 11 } }, grid: { color: GRID, display: w.grid !== false }, border: { display: false } };
      opt.plugins.tooltip.callbacks.label = c => ` ${c.dataset.label}: ${prettify(w.y)} ${ceFormat(c.parsed.y, w.format)}${y2 ? ', ' + prettify(y2) + ' ' + ceFormat(c.parsed.x, w.format) : ''}, ${cmap[c.dataset.label]} rows`;
      return { type: 'bubble', data: { datasets: ds }, options: opt };
    }
    case 'histogram': {
      const vals = ceRows(d).map(r => ceNum(r[d.columns.indexOf(w.y)])).filter(v => !isNaN(v));
      const bins = Math.max(3, Math.min(60, w.bins || Math.ceil(Math.sqrt(vals.length)) || 10));
      const mn = Math.min(...vals), mx = Math.max(...vals), step = (mx - mn) / bins || 1;
      const counts = new Array(bins).fill(0);
      vals.forEach(v => { counts[Math.min(bins - 1, Math.floor((v - mn) / step))]++; });
      const labels = counts.map((_, i) => ceFormat(mn + i * step, w.format) + '–' + ceFormat(mn + (i + 1) * step, w.format));
      const opt = ceBaseOptions(Object.assign({}, w, { format: 'full' }), { legend: false });
      return { type: 'bar', data: { labels, datasets: [{ label: 'Rows', data: counts, backgroundColor: ceHex(pal[0], .85), borderRadius: 2, barPercentage: 1, categoryPercentage: .98 }] }, options: opt };
    }
    case 'gauge': {
      const val = ceAgg(ceRows(d).map(r => r[d.columns.indexOf(w.y)]), w.agg || 'avg');
      const all = ceRows(d).map(r => ceNum(r[d.columns.indexOf(w.y)])).filter(v => !isNaN(v));
      const target = w.target > 0 ? w.target : (Math.max(...all, 1));
      const pct = Math.max(0, Math.min(100, val / target * 100));
      const color = pct >= 75 ? '#10b981' : pct >= 45 ? pal[0] : '#f59e0b';
      return { type: 'doughnut', ceGauge: { val, target, pct }, data: { datasets: [{ data: [pct, 100 - pct], backgroundColor: [color, 'rgba(255,255,255,.07)'], borderWidth: 0, ceNoLabels: true }] },
        options: { rotation: -120, circumference: 240, cutout: '76%', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { enabled: false } } } };
    }
  }
  return null;
}

/* ---------- HTML widgets ---------- */
function ceTableHTML(d, w) {
  const s = ceSeries(d, Object.assign({}, w, { sort: w.sort && w.sort !== 'none' ? w.sort : 'desc', limit: w.limit || 25 }));
  const multi = s.series.length > 1;
  const mx = Math.max(...s.total.map(Math.abs), 1);
  const head = `<tr><th>${escapeHtml(prettify(w.x))}</th>${multi ? s.series.map(x => `<th class="num">${escapeHtml(x.name)}</th>`).join('') : ''}<th class="num">${escapeHtml((AGGS[w.agg || 'sum'] || '') + ' of ' + prettify(w.y))}</th></tr>`;
  const body = s.labels.map((l, i) => `<tr><td>${escapeHtml(l)}</td>${multi ? s.series.map(x => `<td class="num">${ceFormat(x.values[i], w.format)}</td>`).join('') : ''}
    <td class="num"><div class="wt-bar"><span style="width:${(Math.abs(s.total[i]) / mx * 100).toFixed(1)}%;background:${cePalette(w)[0]}"></span><b>${ceFormat(s.total[i], w.format)}</b></div></td></tr>`).join('');
  return `<div class="wt-wrap"><table class="wt"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
}
function ceHeatmapHTML(d, w) {
  const gcol = w.group && w.group !== '(none)' ? w.group : ceCols(d, 'cat').find(c => c !== w.x);
  if (!gcol) return '<div class="w-empty">Heatmap needs a second category column (set <b>Group</b>).</div>';
  const s = ceSeries(d, Object.assign({}, w, { group: gcol, limit: w.limit || 14 }));
  const all = [].concat(...s.series.map(x => x.values)); const mn = Math.min(...all), mx = Math.max(...all);
  const base = cePalette(w)[0];
  const cell = v => { const t = mx > mn ? (v - mn) / (mx - mn) : .5; return `<td style="background:${ceHex(base, .06 + t * .86)};color:${t > .55 ? '#fff' : '#d5dbe5'}" title="${ceFormat(v, w.format)}">${ceFormat(v, w.format)}</td>`; };
  return `<div class="wt-wrap"><table class="wt heat"><thead><tr><th>${escapeHtml(prettify(w.x))} \\ ${escapeHtml(prettify(gcol))}</th>${s.series.map(x => `<th>${escapeHtml(x.name)}</th>`).join('')}</tr></thead>
    <tbody>${s.labels.map((l, i) => `<tr><th>${escapeHtml(l)}</th>${s.series.map(x => cell(x.values[i])).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function ceTreemapHTML(d, w) {
  const s = ceSeries(d, Object.assign({}, w, { group: '(none)', sort: 'desc', limit: w.limit || 16 }));
  const items = s.labels.map((l, i) => ({ l, v: Math.max(0, s.total[i]) })).filter(x => x.v > 0);
  const total = items.reduce((a, b) => a + b.v, 0) || 1, pal = cePalette(w), out = [];
  // binary split layout: divide items into two halves of ~equal weight, along the longer side
  const lay = (arr, x, y, wd, ht, depth) => {
    if (!arr.length) return;
    if (arr.length === 1) { out.push({ ...arr[0], x, y, wd, ht, depth }); return; }
    const sum = arr.reduce((a, b) => a + b.v, 0); let acc = 0, k = 0;
    while (k < arr.length - 1 && acc + arr[k].v < sum / 2) acc += arr[k++].v;
    if (k === 0) { acc = arr[0].v; k = 1; }
    const f = acc / sum;
    if (wd >= ht) { lay(arr.slice(0, k), x, y, wd * f, ht, depth + 1); lay(arr.slice(k), x + wd * f, y, wd * (1 - f), ht, depth + 1); }
    else { lay(arr.slice(0, k), x, y, wd, ht * f, depth + 1); lay(arr.slice(k), x, y + ht * f, wd, ht * (1 - f), depth + 1); }
  };
  lay(items, 0, 0, 100, 100, 0);
  return `<div class="tm">${out.map((r, i) => `<div class="tm-cell" style="left:${r.x}%;top:${r.y}%;width:${r.wd}%;height:${r.ht}%;background:${pal[i % (pal.length - 1)]}" title="${escapeHtml(r.l)}: ${ceFormat(r.v, w.format)} (${(r.v / total * 100).toFixed(1)}%)">
    <span>${escapeHtml(r.l)}</span><b>${ceFormat(r.v, w.format)}</b></div>`).join('')}</div>`;
}
/* KPI: big number + delta (second half of the rows vs the first half, in data order) + sparkline. */
function ceKpiStats(d, col, agg) {
  const rows = ceRows(d), i = d.columns.indexOf(col);
  const vals = rows.map(r => r[i]);
  const value = ceAgg(vals, agg);
  const half = Math.floor(vals.length / 2);
  const a = ceAgg(vals.slice(0, half), agg), b = ceAgg(vals.slice(half), agg);
  const delta = half && a ? (b - a) / Math.abs(a) * 100 : null;
  const n = Math.min(16, vals.length), spark = [];
  for (let k = 0; k < n; k++) { const s = vals.slice(Math.floor(k * vals.length / n), Math.floor((k + 1) * vals.length / n)); spark.push(ceAgg(s, agg === 'count' ? 'count' : agg === 'sum' ? 'sum' : 'avg')); }
  return { value, delta, spark };
}
function ceSparkSVG(vals, color, fill) {
  if (vals.length < 2) return '';
  const mn = Math.min(...vals), mx = Math.max(...vals), r = mx - mn || 1;
  const pts = vals.map((v, i) => [(i / (vals.length - 1) * 100).toFixed(2), (28 - (v - mn) / r * 24).toFixed(2)]);
  const line = pts.map(p => p.join(',')).join(' ');
  return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none">${fill ? `<polygon points="0,30 ${line} 100,30" fill="${ceHex(color, .12)}"/>` : ''}<polyline points="${line}" fill="none" stroke="${color}" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}
function ceKpiHTML(d, w) {
  const st = ceKpiStats(d, w.y, w.agg || 'sum'), color = cePalette(w)[0];
  const up = st.delta != null && st.delta >= 0;
  return `<div class="wk"><div class="wk-val">${ceFormat(st.value, w.format)}</div>
    <div class="wk-lbl">${escapeHtml((AGGS[w.agg || 'sum'] || 'Sum') + ' of ' + prettify(w.y))}</div>
    ${st.delta == null ? '' : `<div class="chg ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(st.delta).toFixed(1)}% <span>second half vs first half</span></div>`}
    <div class="wk-spark">${ceSparkSVG(st.spark, color, true)}</div></div>`;
}


/* Width in quarter columns (1-4). Layouts saved before the 4-column grid used span 1-3 (thirds). */
function wCols(w) {
  if (!(w.cols >= 1 && w.cols <= 4)) w.cols = { 1: 1, 2: 2, 3: 4 }[w.span] || 1;
  return w.cols;
}

/* AI insight tile: the most unusual point in the metric across the dimension, and what moved with it.
 * Everything is computed from the rows on screen (z-score against the mean of all points); nothing is guessed. */
function ceInsightStats(d, w) {
  const s = ceSeries(d, Object.assign({}, w, { group: '(none)', limit: 0, sort: w.sort || (ceLooksTemporal(d, w.x) ? 'label' : 'none') }));
  const vals = s.total, n = vals.length;
  if (n < 3) return null;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  let k = 0; vals.forEach((v, i) => { if (Math.abs(v - mean) > Math.abs(vals[k] - mean)) k = i; });
  const z = sd ? (vals[k] - mean) / sd : 0;
  const label = s.labels[k], xi = d.columns.indexOf(w.x), rows = ceRows(d);
  const at = rows.filter(r => String(r[xi] ?? '(blank)') === label);
  const factors = [];
  if (w.group && w.group !== '(none)' && d.columns.includes(w.group)) {
    // which segments of the split moved most at that point, vs their own average per point
    const gs = ceSeries(d, Object.assign({}, w, { limit: 0 }));
    gs.series.forEach(g => {
      const avg = g.values.reduce((a, b) => a + b, 0) / g.values.length, v = g.values[gs.labels.indexOf(label)];
      if (avg && v != null) factors.push({ name: g.name, pct: (v - avg) / Math.abs(avg) * 100 });
    });
  } else {
    // the other numeric columns at that point vs their average point
    ceCols(d, 'num').filter(c => c !== w.y).forEach(c => {
      const ww = Object.assign({}, w, { y: c, agg: ceDefaultAgg(d, c), group: '(none)', limit: 0 });
      const cs = ceSeries(d, ww), avg = cs.total.reduce((a, b) => a + b, 0) / cs.total.length, v = cs.total[cs.labels.indexOf(label)];
      if (avg && v != null) factors.push({ name: prettify(c), pct: (v - avg) / Math.abs(avg) * 100 });
    });
  }
  factors.sort((a, b) => (z >= 0 ? b.pct - a.pct : a.pct - b.pct));
  return { label, value: vals[k], mean, z, pct: mean ? (vals[k] - mean) / Math.abs(mean) * 100 : 0, rows: at.length, factors: factors.slice(0, 3), points: n };
}
function ceInsightHTML(d, w) {
  const st = ceInsightStats(d, w);
  const metric = prettify(w.y), dim = prettify(w.x);
  if (!st) return `<div class="wi"><span class="wi-badge low">Not enough data</span><p>Needs at least three ${escapeHtml(dim)} values to spot unusual points.</p></div>`;
  const az = Math.abs(st.z), up = st.z >= 0;
  const level = az >= 2 ? ['high', 'High impact'] : az >= 1.5 ? ['med', 'Medium impact'] : ['low', 'Within normal range'];
  const head = az < 1.5 ? `${escapeHtml(metric)} is steady across ${escapeHtml(dim)}`
    : `Unusual ${up ? 'spike' : 'drop'} in ${escapeHtml(metric)} at ${escapeHtml(st.label)}`;
  const q = az < 1.5 ? `What drives ${metric} across ${dim}?` : `Why did ${metric} ${up ? 'spike' : 'drop'} at ${st.label}?`;
  const maxF = Math.max(1, ...st.factors.map(f => Math.abs(f.pct)));
  return `<div class="wi">
    <span class="wi-badge ${level[0]}">${level[1]}</span>
    <h4>${head}</h4>
    <p><b>${escapeHtml(st.label)}</b> recorded <b>${ceFormat(st.value, w.format)}</b>, ${Math.abs(st.pct).toFixed(1)}% ${up ? 'above' : 'below'} the average of ${ceFormat(st.mean, w.format)} across ${st.points} ${escapeHtml(dim)} values (${az.toFixed(1)}σ).</p>
    ${st.factors.length ? `<div class="wi-sub">Moved with it</div>${st.factors.map(f => `<div class="wi-f"><span>${escapeHtml(f.name)}</span><b class="${f.pct >= 0 ? 'up' : 'down'}">${f.pct >= 0 ? '+' : ''}${f.pct.toFixed(0)}%</b><i><em style="width:${(Math.abs(f.pct) / maxF * 100).toFixed(0)}%"></em></i></div>`).join('')}` : ''}
    <div class="wi-acts">
      <button class="btn" onclick="nav('insights')">Full analysis</button>
      <button class="btn primary" data-q="${escapeHtml(q)}" onclick="ceAskInsight(this.dataset.q)">Ask AI why</button>
    </div></div>`;
}
function ceAskInsight(q) {
  const pb = document.getElementById('pbInput'); if (!pb) return;
  pb.value = q; askPrompt();
}

/* ---------- render ---------- */
function renderWidget(d, w, box) {
  box.innerHTML = '';
  try {
    if (!d.columns.includes(w.y) && !['heatmap', 'table'].includes(w.type)) w.y = ceCols(d, 'num')[0] || d.columns[0];
    if (!d.columns.includes(w.x)) w.x = ceCols(d, 'cat')[0] || d.columns[0];
    if (!ceRows(d).length) { box.innerHTML = '<div class="w-empty">No rows match the current filter.</div>'; return { destroy() {} }; }
    if (w.type === 'table') { box.innerHTML = ceTableHTML(d, w); return { destroy() {} }; }
    if (w.type === 'heatmap') { box.innerHTML = ceHeatmapHTML(d, w); return { destroy() {} }; }
    if (w.type === 'treemap') { box.innerHTML = ceTreemapHTML(d, w); return { destroy() {} }; }
    if (w.type === 'kpi') { box.innerHTML = ceKpiHTML(d, w); return { destroy() {} }; }
    if (w.type === 'insight') { box.innerHTML = ceInsightHTML(d, w); return { destroy() {} }; }
    const cfg = ceConfig(d, w) || ceConfig(d, Object.assign({}, w, { type: 'bar' }));
    const canvas = document.createElement('canvas'); box.appendChild(canvas);
    if (cfg.ceGauge) {
      const g = cfg.ceGauge;
      box.insertAdjacentHTML('beforeend', `<div class="wg-center"><b>${ceFormat(g.val, w.format)}</b><span>${g.pct.toFixed(0)}% of target ${ceFormat(g.target, w.format)}</span></div>`);
    }
    cfg.plugins = [ceValueLabels];
    const chart = new Chart(canvas, cfg);
    chart.$ceType = w.type;
    return { chart, destroy() { chart.destroy(); } };
  } catch (e) {
    console.error('widget render failed', w, e);
    box.innerHTML = `<div class="w-empty">Couldn't draw this chart: ${escapeHtml(e.message)}</div>`;
    return { destroy() {} };
  }
}

/* Legacy entry point (builder grid, AI builder): draw a chart type into an existing <canvas id>. */
makeChart = function (id, type, d, catCol, valCol, group) {
  const canvas = document.getElementById(id); if (!canvas) return;
  const box = canvas.parentElement;
  const w = Object.assign(defaultWidget(d, type, catCol, valCol, group), {});
  const r = renderWidget(d, w, box);
  if (r.chart) STATE.charts[id] = r.chart;
  return r.chart;
};

/* Sensible defaults for a new widget of a given type. */
function defaultWidget(d, type, x, y, group) {
  const num = ceCols(d, 'num'), cat = ceCols(d, 'cat');
  const meta = CHART_BY_ID[type] || CHART_BY_ID.bar;
  const yy = y && d.columns.includes(y) ? y : num[0] || d.columns[0];
  const xx = x && d.columns.includes(x) ? x : cat[0] || d.columns[0];
  let g = group && group !== '(none)' && d.columns.includes(group) ? group : '(none)';
  if (meta.needs === 'group' && g === '(none)') g = cat.find(c => c !== xx) || '(none)';
  const w = {
    id: 'w' + Math.random().toString(36).slice(2, 9), type: meta.id, title: '', x: xx, y: yy,
    y2: num.find(c => c !== yy) || '', group: ['bar', 'hbar', 'line', 'area', 'radar', 'scatter', 'table', 'stepline'].includes(meta.id) || meta.needs === 'group' ? g : '(none)',
    agg: type === 'gauge' ? 'avg' : ceDefaultAgg(d, yy), sort: 'none', limit: 0, bins: 0, target: 0,
    palette: 'ember', color: '', cols: ['table', 'heatmap', 'combo', 'stackedArea'].includes(meta.id) ? 2 : 1, height: 'm',
    legend: null, labels: false, smooth: true, grid: true, format: 'auto', sql: false
  };
  if (['pie', 'doughnut', 'halfDoughnut', 'polarArea', 'funnel', 'pareto', 'treemap'].includes(w.type)) w.limit = 8;
  return w;
}
function widgetTitle(w) {
  if (w.title) return w.title;
  const m = prettify(w.y), c = prettify(w.x), ag = w.agg && w.agg !== 'sum' ? (AGGS[w.agg] + ' ').replace('Count ', '') : '';
  switch (w.type) {
    case 'line': case 'stepline': case 'area': return ag + m + ' trend';
    case 'cumulative': return 'Running total of ' + m;
    case 'stackedArea': case 'stackedBar': case 'stackedHBar': return m + ' by ' + c + ' and ' + prettify(w.group);
    case 'percentBar': return 'Mix of ' + prettify(w.group) + ' by ' + c;
    case 'pie': case 'doughnut': case 'halfDoughnut': case 'polarArea': case 'treemap': return m + ' share by ' + c;
    case 'combo': return m + ' vs ' + prettify(w.y2) + ' by ' + c;
    case 'pareto': return 'Pareto of ' + m + ' by ' + c;
    case 'waterfall': return m + ' bridge across ' + c;
    case 'funnel': return m + ' funnel by ' + c;
    case 'histogram': return 'Distribution of ' + m;
    case 'scatter': return m + ' vs ' + prettify(w.y2);
    case 'bubble': return c + ' — ' + m + (w.y2 ? ' vs ' + prettify(w.y2) : '');
    case 'heatmap': return m + ' heatmap';
    case 'kpi': return (AGGS[w.agg] || 'Total') + ' ' + m;
    case 'gauge': return m + ' vs target';
    case 'table': return 'Top ' + c + ' by ' + m;
    case 'insight': return 'AI insight';
    case 'radar': return m + ' profile by ' + c;
    default: return ag + m + ' by ' + c;
  }
}
function widgetSQL(w) {
  const fn = { sum: 'SUM', avg: 'AVG', count: 'COUNT', min: 'MIN', max: 'MAX', median: 'MEDIAN', distinct: 'COUNT(DISTINCT' }[w.agg || 'sum'];
  const m = w.agg === 'count' ? 'COUNT(*)' : w.agg === 'distinct' ? `COUNT(DISTINCT ${w.y})` : `${fn}(${w.y})`;
  const f = STATE.dashFilter && STATE.dashFilter.col && STATE.dashFilter.value !== '' && STATE.dashFilter.value != null ? `\nWHERE ${STATE.dashFilter.col} = '${STATE.dashFilter.value}'` : '';
  if (['kpi', 'gauge'].includes(w.type)) return `SELECT ${m} FROM dataset${f};`;
  if (w.type === 'histogram') return `SELECT WIDTH_BUCKET(${w.y}, …) AS bin, COUNT(*)\nFROM dataset${f}\nGROUP BY bin;`;
  if (w.type === 'scatter') return `SELECT ${w.y2 || 'row_number'}, ${w.y}${w.group !== '(none)' ? ', ' + w.group : ''}\nFROM dataset${f};`;
  const g = w.group && w.group !== '(none)' ? ', ' + w.group : '';
  const sort = ['pareto', 'table', 'treemap'].includes(w.type) || (['pie', 'doughnut', 'halfDoughnut', 'polarArea', 'funnel'].includes(w.type) && (!w.sort || w.sort === 'none')) ? 'desc' : w.sort;
  const ord = sort === 'desc' ? '\nORDER BY 2 DESC' : sort === 'asc' ? '\nORDER BY 2' : '';
  return `SELECT ${w.x}${g}, ${m}\nFROM dataset${f}\nGROUP BY ${w.x}${g}${ord}${w.limit ? '\nLIMIT ' + w.limit : ''};`;
}
