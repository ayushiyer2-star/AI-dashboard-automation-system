/* ============================ EDITABLE DASHBOARD ============================
 * Replaces the fixed chart grid with editable widgets: add from a chart gallery, change type,
 * edit data/aggregation/sort/filter/style in a side panel, rename inline, resize, duplicate,
 * drag to reorder, undo/redo, editable KPI cards and a dashboard-wide filter.
 * Widgets, KPIs and the filter are stored inside the dashboard's mapping JSON (map.widgets/kpis/filter).
 */
STATE.widgets = null; STATE.kpis = null; STATE.dashFilter = null;
STATE.wHandles = {};
const DASH_HISTORY = { undo: [], redo: [] };
const KPI_ICONS = ['i-bolt', 'i-grid', 'i-user', 'i-trend-up', 'i-target', 'i-spark'];

function dashSig() { return JSON.stringify([STATE.selectedCharts, (STATE.map || {}).x, (STATE.map || {}).y, (STATE.map || {}).g]); }
function wFind(id) { return (STATE.widgets || []).find(w => w.id === id); }
function wClone(o) { return JSON.parse(JSON.stringify(o)); }
function dashMapForStore() {
  const m = Object.assign({}, STATE.map || {});
  delete m.widgets; delete m.kpis; delete m.filter;
  if (STATE.widgets) m.widgets = wClone(STATE.widgets);
  if (STATE.kpis) m.kpis = wClone(STATE.kpis);
  if (STATE.dashFilter && STATE.dashFilter.col) m.filter = wClone(STATE.dashFilter);
  return m;
}
function syncSelected() {
  if (!STATE.widgets) return;
  STATE.selectedCharts = STATE.widgets.map(w => w.type);
  STATE.widgetSig = dashSig();
}
function defaultKpis(d) {
  return ceCols(d, 'num').slice(0, 5).map(c => ({ id: 'k' + Math.random().toString(36).slice(2, 8), col: c, agg: ceDefaultAgg(d, c), format: ceIsRate(d, c) && ceAgg(d.rows.map(r => r[d.columns.indexOf(c)]), 'max') <= 1 ? 'decimal' : 'auto' }));
}
/* Widgets follow the dashboard: regenerate when another flow (wizard, AI, builder) changed the selection. */
function ensureWidgets() {
  const d = STATE.cleanData;
  if (STATE.widgets && STATE.widgetsOwner === STATE.dashboard && STATE.widgetSig === dashSig()) return;
  const types = STATE.selectedCharts && STATE.selectedCharts.length ? STATE.selectedCharts : ['bar'];
  const m = STATE.map || {};
  STATE.widgets = types.filter(t => t !== 'insight').map(t => defaultWidget(d, t, m.x, m.y, m.g));
  dashDefaultLayout(d, m);
  if (STATE.widgetsOwner !== STATE.dashboard || !STATE.kpis) { STATE.kpis = defaultKpis(d); STATE.dashFilter = null; }
  STATE.widgetsOwner = STATE.dashboard;
  DASH_HISTORY.undo = []; DASH_HISTORY.redo = [];
  syncSelected();
}

/* First row: the lead chart (¾) beside an AI insight tile (¼); then quarter-width charts, with the
 * last row widened so it ends flush. Tables and heatmaps keep at least half a row. */
function dashDefaultLayout(d, m) {
  const ws = STATE.widgets;
  if (!ws.length) return;
  const lead = ws[0];
  lead.cols = 3; lead.height = 'l';
  const ins = defaultWidget(d, 'insight', lead.x, lead.y, m.g);
  ins.cols = 1; ins.height = 'l';
  ws.splice(1, 0, ins);
  const rest = ws.slice(2);
  rest.forEach(w => { w.cols = ['table', 'heatmap'].includes(w.type) ? 2 : 1; });
  let spare = (4 - rest.reduce((a, w) => a + w.cols, 0) % 4) % 4;   // empty quarters on the last row
  for (let i = rest.length - 1; spare > 0 && i >= 0; i--) {
    const add = Math.min(spare, 4 - rest[i].cols);
    rest[i].cols += add; spare -= add;
  }
}

/* ---------- undo / redo ---------- */
function dashSnapshot() { return JSON.stringify({ w: STATE.widgets, k: STATE.kpis, f: STATE.dashFilter }); }
function pushUndo() { DASH_HISTORY.undo.push(dashSnapshot()); if (DASH_HISTORY.undo.length > 60) DASH_HISTORY.undo.shift(); DASH_HISTORY.redo = []; updateUndoButtons(); }
function dashRestore(s) { const o = JSON.parse(s); STATE.widgets = o.w; STATE.kpis = o.k; STATE.dashFilter = o.f; closeWidgetEditor(); renderKpis(); renderVizToolbar(); renderCharts(); persistCurrentDashboard(); }
function dashUndo() { if (!DASH_HISTORY.undo.length) return; DASH_HISTORY.redo.push(dashSnapshot()); dashRestore(DASH_HISTORY.undo.pop()); toast('Undone'); }
function dashRedo() { if (!DASH_HISTORY.redo.length) return; DASH_HISTORY.undo.push(dashSnapshot()); dashRestore(DASH_HISTORY.redo.pop()); toast('Redone'); }
function updateUndoButtons() {
  const u = document.getElementById('vtUndo'), r = document.getElementById('vtRedo');
  if (u) u.disabled = !DASH_HISTORY.undo.length; if (r) r.disabled = !DASH_HISTORY.redo.length;
}
document.addEventListener('keydown', e => {
  const view = document.getElementById('view-dashboard');
  if (!view || !view.classList.contains('show') || !(e.ctrlKey || e.metaKey)) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || document.activeElement.isContentEditable) return;
  if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); dashUndo(); }
  else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); dashRedo(); }
});

/* ---------- dashboard page ---------- */
renderDashboard = function () {
  const d = STATE.cleanData;
  ensureWidgets();
  const title = document.getElementById('dashTitle');
  title.textContent = STATE.dashboard.name;
  if (!title.dataset.editable) {
    title.dataset.editable = '1'; title.contentEditable = 'true'; title.spellcheck = false; title.title = 'Click to rename';
    title.classList.add('editable-title');
    title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } if (e.key === 'Escape') { title.textContent = STATE.dashboard.name; title.blur(); } });
    title.addEventListener('blur', () => {
      const v = title.textContent.trim().slice(0, 120);
      if (!v) { title.textContent = STATE.dashboard.name; return; }
      if (v !== STATE.dashboard.name) { STATE.dashboard.name = v; document.getElementById('dashCrumb').textContent = v; persistCurrentDashboard(); toast('Dashboard renamed'); }
    });
  }
  document.getElementById('dashCrumb').textContent = STATE.dashboard.name;
  dashSubtitle();
  renderKpis(); renderVizToolbar(); renderCharts();
  renderTable('liveTable', d, 12);
  document.getElementById('rowChip').textContent = d.rows.length + ' rows';
  buildSuggestions(d, dashVal(), dashCat());
};
function dashSubtitle() {
  const d = STATE.cleanData, n = ceRows(d).length;
  const f = STATE.dashFilter && STATE.dashFilter.col ? ` · filtered to ${prettify(STATE.dashFilter.col)} = ${STATE.dashFilter.value} (${n} rows)` : '';
  document.getElementById('dashSub').textContent = `${d.rows.length} rows · ${(STATE.widgets || []).length} charts · click any title to rename, ⚙ to edit${f}`;
}

/* ---------- KPI cards ---------- */
const KPI_TINTS = ['#f97316', '#3b82f6', '#a855f7', '#eab308', '#ef4444', '#14b8a6'];
function renderKpis() {
  const d = STATE.cleanData, row = document.getElementById('kpiRow');
  const num = ceCols(d, 'num');
  row.innerHTML = (STATE.kpis || []).map((k, i) => {
    if (!d.columns.includes(k.col)) k.col = num[0] || d.columns[0];
    const st = ceKpiStats(d, k.col, k.agg), up = st.delta != null && st.delta >= 0;
    const opts = (arr, val, lab) => arr.map(o => `<option value="${escapeHtml(o)}" ${o === val ? 'selected' : ''}>${escapeHtml(lab ? lab(o) : o)}</option>`).join('');
    const tint = KPI_TINTS[i % KPI_TINTS.length];
    return `<div class="card kpi kpi-e" data-k="${k.id}">
      <div class="kpi-top"><button class="w-icon" title="Edit KPI" onclick="kpiToggleEdit('${k.id}')"><svg class="ic sm"><use href="#i-settings"/></svg></button></div>
      <div class="lbl"><span class="ico" style="background:${ceHex(tint, .14)};color:${tint}"><svg class="ic"><use href="#${KPI_ICONS[i % KPI_ICONS.length]}"/></svg></span>${escapeHtml(k.label || (k.agg === 'sum' ? '' : AGGS[k.agg] + ' ') + prettify(k.col))}</div>
      <div class="kpi-main"><div class="val">${ceFormat(st.value, k.format)}</div>
        <div class="kpi-spark">${ceSparkSVG(st.spark, tint, true)}</div></div>
      ${st.delta == null ? '<div class="chg">&nbsp;</div>' : `<div class="chg ${up ? 'up' : 'down'}" title="Second half of the rows vs the first half">${up ? '↗' : '↘'} ${Math.abs(st.delta).toFixed(1)}% <span class="chg-note">vs prior half</span></div>`}
      <div class="kpi-edit" hidden>
        <label>Metric<select class="vt-sel" onchange="kpiSet('${k.id}','col',this.value)">${opts(k.agg === 'count' || k.agg === 'distinct' ? d.columns : num, k.col, prettify)}</select></label>
        <label>Aggregation<select class="vt-sel" onchange="kpiSet('${k.id}','agg',this.value)">${opts(Object.keys(AGGS), k.agg, a => AGGS[a])}</select></label>
        <label>Format<select class="vt-sel" onchange="kpiSet('${k.id}','format',this.value)">${opts(Object.keys(FORMATS), k.format || 'auto', f => FORMATS[f])}</select></label>
        <label>Label<input class="vt-sel" placeholder="Automatic" value="${escapeHtml(k.label || '')}" onchange="kpiSet('${k.id}','label',this.value.trim())"></label>
        <div class="kpi-edit-foot"><button class="btn sm danger-ghost" onclick="kpiRemove('${k.id}')">Remove</button><button class="btn sm" onclick="kpiToggleEdit('${k.id}')">Done</button></div>
      </div></div>`;
  }).join('') + ((STATE.kpis || []).length < 6 ? `<button class="kpi-add ${(STATE.kpis || []).length ? '' : 'empty'}" title="Add KPI" onclick="kpiAdd()"><svg class="ic sm"><use href="#i-plus"/></svg>${(STATE.kpis || []).length ? '' : 'Add KPI'}</button>` : '');
}
function kpiToggleEdit(id) {
  const card = document.querySelector(`.kpi-e[data-k="${id}"]`); if (!card) return;
  const ed = card.querySelector('.kpi-edit'); ed.hidden = !ed.hidden; card.classList.toggle('editing', !ed.hidden);
}
function kpiSet(id, key, val) {
  const k = (STATE.kpis || []).find(x => x.id === id); if (!k) return;
  pushUndo(); k[key] = val; renderKpis(); kpiToggleEdit(id); persistCurrentDashboard();
}
function kpiRemove(id) { pushUndo(); STATE.kpis = STATE.kpis.filter(k => k.id !== id); renderKpis(); persistCurrentDashboard(); }
function kpiAdd() {
  const d = STATE.cleanData, used = new Set((STATE.kpis || []).map(k => k.col));
  const col = ceCols(d, 'num').find(c => !used.has(c)) || ceCols(d, 'num')[0] || d.columns[0];
  pushUndo();
  const k = { id: 'k' + Math.random().toString(36).slice(2, 8), col, agg: ceCols(d, 'num').includes(col) ? ceDefaultAgg(d, col) : 'count', format: 'auto' };
  STATE.kpis = (STATE.kpis || []).concat([k]); renderKpis(); kpiToggleEdit(k.id); persistCurrentDashboard();
}

/* ---------- toolbar ---------- */
renderVizToolbar = function () {
  const d = STATE.cleanData, num = ceCols(d, 'num'), cat = ceCols(d, 'cat');
  const f = STATE.dashFilter || {};
  const opt = (arr, val, lab) => arr.map(o => `<option value="${escapeHtml(o)}" ${o === val ? 'selected' : ''}>${escapeHtml(lab ? lab(o) : o)}</option>`).join('');
  let values = [];
  if (f.col) { const i = d.columns.indexOf(f.col); values = [...new Set(d.rows.map(r => String(r[i])))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 300); }
  document.getElementById('vizToolbar').innerHTML = `
    <div class="vt-group">
      <button class="btn primary sm" onclick="openChartGallery()"><svg class="ic sm"><use href="#i-plus"/></svg> Add chart</button>
      <button class="vt-icon" id="vtUndo" title="Undo (Ctrl+Z)" onclick="dashUndo()"><svg class="ic sm"><use href="#i-undo"/></svg></button>
      <button class="vt-icon" id="vtRedo" title="Redo (Ctrl+Y)" onclick="dashRedo()"><svg class="ic sm"><use href="#i-redo"/></svg></button>
    </div>
    <div class="vt-divider"></div>
    <div class="vt-group" title="Applies to every chart and KPI">
      <span class="vt-label"><svg class="ic sm"><use href="#i-filter"/></svg> Filter</span>
      <select class="vt-sel" onchange="setDashFilter(this.value,'')"><option value="">No filter</option>${opt(cat, f.col, prettify)}</select>
      ${f.col ? `<select class="vt-sel" onchange="setDashFilter(STATE.dashFilter.col,this.value)"><option value="">All values</option>${opt(values, f.value)}</select>` : ''}
    </div>
    <div class="vt-divider"></div>
    <div class="vt-group" title="Change the field on every chart at once">
      <span class="vt-label">All charts</span>
      <select class="vt-sel" title="Dimension (X)" onchange="setGlobalField('x',this.value)">${opt(d.columns, dashCat(), prettify)}</select>
      <select class="vt-sel" title="Metric (Y)" onchange="setGlobalField('y',this.value)">${opt(num, dashVal(), prettify)}</select>
      <select class="vt-sel" title="Split by" onchange="setGlobalField('g',this.value)"><option value="(none)">No split</option>${opt(cat, (STATE.map || {}).g, c => 'Split: ' + prettify(c))}</select>
    </div>
    <div class="vt-spacer"></div>
    <div class="vt-group"><button class="btn sm ghost" title="Rebuild the default layout for this data" onclick="resetDashboardLayout()">Reset layout</button></div>`;
  updateUndoButtons();
};
function setDashFilter(col, value) {
  pushUndo();
  STATE.dashFilter = col ? { col, value } : null;
  renderVizToolbar(); renderKpis(); renderCharts(); dashSubtitle(); persistCurrentDashboard();
}
function setGlobalField(field, val) {
  pushUndo();
  STATE.map = Object.assign({}, STATE.map, { [field]: val });
  const grouping = new Set(['bar', 'hbar', 'line', 'area', 'stepline', 'radar', 'scatter', 'table', 'stackedBar', 'stackedHBar', 'percentBar', 'stackedArea', 'heatmap']);
  STATE.widgets.forEach(w => {
    if (field === 'x') w.x = val;
    if (field === 'y') { w.y = val; if (w.y2 === val) w.y2 = ceCols(STATE.cleanData, 'num').find(c => c !== val) || ''; }
    if (field === 'g' && grouping.has(w.type)) w.group = val;
  });
  renderCharts(); persistCurrentDashboard();
  buildSuggestions(STATE.cleanData, dashVal(), dashCat());
}
function resetDashboardLayout() {
  if (!confirm('Replace all charts and KPIs with the default layout?')) return;
  pushUndo();
  const keep = DASH_HISTORY.undo.slice();
  STATE.widgets = null; STATE.kpis = null; STATE.widgetsOwner = null; STATE.dashFilter = null;
  STATE.selectedCharts = ['bar', 'line', 'doughnut', 'table'];
  ensureWidgets(); DASH_HISTORY.undo = keep;
  renderKpis(); renderVizToolbar(); renderCharts(); dashSubtitle(); persistCurrentDashboard();
}

/* ---------- chart grid ---------- */
function widgetCardHTML(w, i) {
  const meta = CHART_BY_ID[w.type] || CHART_BY_ID.bar, id = w.id;
  return `<div class="card chart-card w-card wc-${wCols(w)}" id="wc_${id}" data-wid="${id}">
    <div class="plate-head">
      <div class="w-head-l">
        <span class="w-drag" title="Drag to reorder" onmousedown="wArmDrag(this)"><svg class="ic sm"><use href="#i-drag"/></svg></span>
        <div style="min-width:0;flex:1">
          <div class="plate-label">Plate ${String(i + 1).padStart(2, '0')} · ${escapeHtml(meta.name)}</div>
          <div class="plate-title" contenteditable="true" spellcheck="false" title="Click to rename"
               onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur()}" onblur="wRename('${id}',this)">${escapeHtml(widgetTitle(w))}</div>
        </div>
      </div>
      <div class="w-actions">
        <button class="w-icon ai" title="Ask AI about this chart" onclick="wAsk('${id}')"><svg class="ic sm"><use href="#i-spark"/></svg></button>
        <button class="w-icon" title="Change chart type" onclick="openChartGallery('${id}')"><svg class="ic sm"><use href="#${meta.ic}"/></svg></button>
        <button class="w-icon" title="Edit chart" onclick="openWidgetEditor('${id}')"><svg class="ic sm"><use href="#i-settings"/></svg></button>
        <button class="w-icon" title="More" onclick="wMenu(event,'${id}')"><svg class="ic sm"><use href="#i-more"/></svg></button>
      </div>
    </div>
    <div class="chart-box w-box" id="wb_${id}" style="height:${HEIGHTS[w.height] || HEIGHTS.m}px"></div>
    ${w.sql !== false ? `<pre class="plate-cap">${escapeHtml(widgetSQL(w))}</pre>` : ''}
  </div>`;
}
function drawWidget(w) {
  const box = document.getElementById('wb_' + w.id); if (!box) return;
  const old = STATE.wHandles[w.id]; if (old) { try { old.destroy(); } catch (e) {} }
  delete STATE.charts[w.id];
  const h = renderWidget(STATE.cleanData, w, box);
  STATE.wHandles[w.id] = h; if (h.chart) STATE.charts[w.id] = h.chart;
}
renderCharts = function () {
  const grid = document.getElementById('chartGrid');
  Object.values(STATE.wHandles).forEach(h => { try { h.destroy(); } catch (e) {} });
  Object.values(STATE.charts).forEach(c => { try { c && c.destroy && c.destroy(); } catch (e) {} });
  STATE.wHandles = {}; STATE.charts = {};
  grid.classList.add('w-grid');
  STATE.widgets.forEach(wCols);
  grid.innerHTML = STATE.widgets.map(widgetCardHTML).join('') +
    `<button class="w-add" onclick="openChartGallery()"><svg class="ic"><use href="#i-plus"/></svg><b>Add a chart</b><span>${CHART_CATALOG.length} chart types</span></button>`;
  STATE.widgets.forEach(drawWidget);
  wBindDnD(grid);
  dashSubtitle();
};
function rerenderWidget(id) {
  const w = wFind(id), card = document.getElementById('wc_' + id); if (!w || !card) return;
  const i = STATE.widgets.indexOf(w);
  card.outerHTML = widgetCardHTML(w, i);
  drawWidget(w);
  const nc = document.getElementById('wc_' + id); if (STATE.editing === id) nc.classList.add('w-editing');
}
changePlateType = function (idx, val) { const w = STATE.widgets && STATE.widgets[idx]; if (w) wUpdate(w.id, { type: val }); };
dashToggleChart = function (type) { addWidget(type); };

function wAsk(id) { const w = wFind(id); if (w) openWidgetAI(w.y, w.x); }
function wRename(id, el) {
  const w = wFind(id); if (!w) return;
  const v = el.textContent.trim().slice(0, 140);
  if (v === widgetTitle(w)) return;
  pushUndo(); w.title = v; if (!v) el.textContent = widgetTitle(w);
  persistCurrentDashboard();
}
function wUpdate(id, patch) {
  const w = wFind(id); if (!w) return;
  pushUndo();
  const typeChanged = patch.type && patch.type !== w.type;
  Object.assign(w, patch);
  if (typeChanged) {
    const meta = CHART_BY_ID[w.type];
    if (meta && meta.needs === 'group' && (!w.group || w.group === '(none)')) w.group = ceCols(STATE.cleanData, 'cat').find(c => c !== w.x) || '(none)';
    if (meta && meta.needs === 'y2' && !w.y2) w.y2 = ceCols(STATE.cleanData, 'num').find(c => c !== w.y) || '';
    if (['table', 'heatmap'].includes(w.type) && wCols(w) < 2) w.cols = 2;
  }
  rerenderWidget(id);
  if (STATE.editing === id) renderWidgetEditor();
  persistCurrentDashboard();
}
function addWidget(type, afterId) {
  const d = STATE.cleanData, m = STATE.map || {};
  pushUndo();
  const w = defaultWidget(d, type, m.x || dashCat(), m.y || dashVal(), m.g);
  const at = afterId ? STATE.widgets.findIndex(x => x.id === afterId) + 1 : STATE.widgets.length;
  STATE.widgets.splice(at, 0, w);
  renderCharts(); persistCurrentDashboard();
  const card = document.getElementById('wc_' + w.id);
  if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); card.classList.add('w-flash'); }
  openWidgetEditor(w.id);
  return w;
}
function duplicateWidget(id) {
  const w = wFind(id); if (!w) return;
  pushUndo();
  const c = Object.assign(wClone(w), { id: 'w' + Math.random().toString(36).slice(2, 9), title: w.title ? w.title + ' (copy)' : '' });
  STATE.widgets.splice(STATE.widgets.indexOf(w) + 1, 0, c);
  renderCharts(); persistCurrentDashboard(); toast('Chart duplicated');
}
function deleteWidget(id) {
  if (STATE.widgets.length <= 1) { toast('Keep at least one chart'); return; }
  pushUndo();
  STATE.widgets = STATE.widgets.filter(w => w.id !== id);
  if (STATE.editing === id) closeWidgetEditor();
  renderCharts(); persistCurrentDashboard();
  toast('Chart removed — Ctrl+Z to undo');
}
function moveWidget(id, delta) {
  const i = STATE.widgets.findIndex(w => w.id === id), j = i + delta;
  if (i < 0 || j < 0 || j >= STATE.widgets.length) return;
  pushUndo();
  const [w] = STATE.widgets.splice(i, 1); STATE.widgets.splice(j, 0, w);
  renderCharts(); persistCurrentDashboard();
}
function downloadWidget(id) {
  const w = wFind(id), ch = STATE.charts[id];
  if (!ch) { toast('PNG export is available for canvas charts'); return; }
  const a = document.createElement('a');
  a.href = ch.toBase64Image('image/png', 1);
  a.download = (widgetTitle(w) || 'chart').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') + '.png';
  a.click();
}
function downloadWidgetCSV(id) {
  const w = wFind(id); if (!w) return;
  const s = ceSeries(STATE.cleanData, w);
  const q = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  const lines = [[w.x].concat(s.series.map(x => x.name)).map(q).join(',')].concat(s.labels.map((l, i) => [l].concat(s.series.map(x => x.values[i])).map(q).join(',')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  a.download = (widgetTitle(w) || 'chart').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') + '.csv';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- "more" menu ---------- */
function wMenu(ev, id) {
  ev.stopPropagation();
  closeWMenu();
  const w = wFind(id), r = ev.currentTarget.getBoundingClientRect();
  const seg = (key, vals, labels) => `<div class="wm-seg">${vals.map((v, i) => `<button class="${String(w[key]) === String(v) ? 'on' : ''}" onclick="wUpdate('${id}',{${key}:${JSON.stringify(v).replace(/"/g, '&quot;')}});closeWMenu()">${labels[i]}</button>`).join('')}</div>`;
  const m = document.createElement('div');
  m.className = 'w-menu'; m.id = 'wMenu';
  m.innerHTML = `
    <button onclick="closeWMenu();openWidgetEditor('${id}')"><svg class="ic sm"><use href="#i-settings"/></svg> Edit chart…</button>
    <button onclick="closeWMenu();openChartGallery('${id}')"><svg class="ic sm"><use href="#i-chart"/></svg> Change type…</button>
    <button onclick="closeWMenu();duplicateWidget('${id}')"><svg class="ic sm"><use href="#i-copy"/></svg> Duplicate</button>
    <div class="wm-sep"></div>
    <div class="wm-lbl">Width</div>${seg('cols', [1, 2, 3, 4], ['¼', '½', '¾', 'Full'])}
    <div class="wm-lbl">Height</div>${seg('height', ['s', 'm', 'l', 'xl'], ['S', 'M', 'L', 'XL'])}
    <div class="wm-sep"></div>
    <button onclick="closeWMenu();moveWidget('${id}',-1)"><svg class="ic sm"><use href="#i-left"/></svg> Move earlier</button>
    <button onclick="closeWMenu();moveWidget('${id}',1)"><svg class="ic sm"><use href="#i-right"/></svg> Move later</button>
    <button onclick="closeWMenu();downloadWidget('${id}')"><svg class="ic sm"><use href="#i-down"/></svg> Download PNG</button>
    <button onclick="closeWMenu();downloadWidgetCSV('${id}')"><svg class="ic sm"><use href="#i-sheet"/></svg> Download data (CSV)</button>
    <div class="wm-sep"></div>
    <button class="danger" onclick="closeWMenu();deleteWidget('${id}')"><svg class="ic sm"><use href="#i-trash"/></svg> Delete</button>`;
  document.body.appendChild(m);
  const mw = 220, left = Math.min(window.innerWidth - mw - 10, r.right - mw);
  m.style.left = Math.max(10, left) + 'px';
  const top = r.bottom + 6, h = m.offsetHeight;
  m.style.top = (top + h > window.innerHeight - 10 ? Math.max(10, r.top - h - 6) : top) + 'px';
  setTimeout(() => document.addEventListener('click', closeWMenu, { once: true }), 0);
}
function closeWMenu() { const m = document.getElementById('wMenu'); if (m) m.remove(); }

/* ---------- drag to reorder ---------- */
let W_DRAG = null;
function wArmDrag(handle) {
  const card = handle.closest('.w-card'); card.draggable = true;
  document.addEventListener('mouseup', () => { if (!W_DRAG) card.draggable = false; }, { once: true });
}
function wBindDnD(grid) {
  if (grid.dataset.dnd) return; grid.dataset.dnd = '1';
  grid.addEventListener('dragstart', e => {
    const card = e.target.closest && e.target.closest('.w-card'); if (!card) return;
    W_DRAG = card.dataset.wid; card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', W_DRAG);
  });
  grid.addEventListener('dragover', e => {
    if (!W_DRAG) return; e.preventDefault();
    const card = e.target.closest('.w-card');
    grid.querySelectorAll('.drop-before,.drop-after').forEach(c => c.classList.remove('drop-before', 'drop-after'));
    if (!card || card.dataset.wid === W_DRAG) return;
    const r = card.getBoundingClientRect();
    card.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
  });
  grid.addEventListener('drop', e => {
    if (!W_DRAG) return; e.preventDefault();
    const card = grid.querySelector('.drop-before,.drop-after');
    if (card) {
      const after = card.classList.contains('drop-after');
      pushUndo();
      const from = STATE.widgets.findIndex(w => w.id === W_DRAG);
      const [w] = STATE.widgets.splice(from, 1);
      let to = STATE.widgets.findIndex(x => x.id === card.dataset.wid); if (after) to++;
      STATE.widgets.splice(to, 0, w);
      W_DRAG = null; renderCharts(); persistCurrentDashboard();
    }
  });
  grid.addEventListener('dragend', () => {
    W_DRAG = null;
    grid.querySelectorAll('.w-card').forEach(c => { c.draggable = false; c.classList.remove('dragging', 'drop-before', 'drop-after'); });
  });
}

/* ---------- chart gallery ---------- */
const CHART_HINTS = {
  bar: 'Compare values across categories', hbar: 'Long category names, rankings', stackedBar: 'Totals and their parts',
  stackedHBar: 'Ranked totals and their parts', percentBar: 'Mix of a group within each category', radar: 'Profile across many categories',
  pareto: 'Which few categories drive most of the total', line: 'Change over time', area: 'Volume over time', stackedArea: 'Parts of a total over time',
  stepline: 'Values that change in steps', cumulative: 'Running total to date', combo: 'Two metrics on two axes', waterfall: 'How each step adds or subtracts',
  pie: 'Share of a whole (few slices)', doughnut: 'Share of a whole', halfDoughnut: 'Compact share of a whole', polarArea: 'Share with magnitude',
  treemap: 'Share of a whole, many categories', funnel: 'Stages that narrow', histogram: 'How values are distributed', scatter: 'Relationship between two metrics',
  bubble: 'Categories on two metrics, sized by rows', heatmap: 'Two categories × one metric', kpi: 'Headline number with trend', gauge: 'Progress against a target',
  table: 'Exact numbers with inline bars', insight: 'Biggest spike or drop, and what moved with it'
};
function openChartGallery(targetId) {
  closeChartGallery();
  const w = targetId && wFind(targetId);
  const bg = document.createElement('div');
  bg.className = 'cg-bg'; bg.id = 'chartGallery';
  bg.onclick = e => { if (e.target === bg) closeChartGallery(); };
  bg.innerHTML = `<div class="cg" role="dialog" aria-label="Chart gallery">
    <div class="cg-head"><div><h3>${w ? 'Change chart type' : 'Add a chart'}</h3><p>${CHART_CATALOG.length} chart types · ${w ? 'your fields and styling are kept' : 'uses the dashboard’s current fields; edit anything afterwards'}</p></div>
      <input class="vt-sel cg-search" placeholder="Search charts…" oninput="filterChartGallery(this.value)">
      <button class="x" onclick="closeChartGallery()" aria-label="Close">✕</button></div>
    <div class="cg-body">${CHART_CATS.map(cat => `<div class="cg-cat" data-cat="${cat}"><div class="cg-cat-t">${cat}</div><div class="cg-grid">${CHART_CATALOG.filter(c => c.cat === cat).map(c => `
      <button class="cg-item ${w && w.type === c.id ? 'on' : ''}" data-q="${(c.name + ' ' + c.id + ' ' + CHART_HINTS[c.id]).toLowerCase()}" onclick="pickChartType('${c.id}','${targetId || ''}')">
        <span class="cg-ic"><svg class="ic"><use href="#${c.ic}"/></svg></span><b>${c.name}</b><small>${CHART_HINTS[c.id] || ''}</small></button>`).join('')}</div></div>`).join('')}</div></div>`;
  document.body.appendChild(bg);
  requestAnimationFrame(() => { bg.classList.add('show'); const s = bg.querySelector('.cg-search'); if (s) s.focus(); });
  document.addEventListener('keydown', cgEsc);
}
function cgEsc(e) { if (e.key === 'Escape') closeChartGallery(); }
function closeChartGallery() { const g = document.getElementById('chartGallery'); if (g) g.remove(); document.removeEventListener('keydown', cgEsc); }
function filterChartGallery(q) {
  q = q.trim().toLowerCase();
  document.querySelectorAll('#chartGallery .cg-item').forEach(b => { b.style.display = !q || b.dataset.q.includes(q) ? '' : 'none'; });
  document.querySelectorAll('#chartGallery .cg-cat').forEach(c => { c.style.display = [...c.querySelectorAll('.cg-item')].some(b => b.style.display !== 'none') ? '' : 'none'; });
}
function pickChartType(type, targetId) {
  closeChartGallery();
  if (targetId) wUpdate(targetId, { type }); else addWidget(type);
}

/* ---------- editor side panel ---------- */
function openWidgetEditor(id) {
  STATE.editing = id;
  let p = document.getElementById('wEditor');
  if (!p) { p = document.createElement('aside'); p.id = 'wEditor'; p.className = 'w-editor'; document.body.appendChild(p); }
  document.querySelectorAll('.w-card.w-editing').forEach(c => c.classList.remove('w-editing'));
  const card = document.getElementById('wc_' + id); if (card) card.classList.add('w-editing');
  renderWidgetEditor();
  requestAnimationFrame(() => p.classList.add('show'));
  document.body.classList.add('editor-open');
}
function closeWidgetEditor() {
  STATE.editing = null;
  const p = document.getElementById('wEditor'); if (p) p.classList.remove('show');
  document.body.classList.remove('editor-open');
  document.querySelectorAll('.w-card.w-editing').forEach(c => c.classList.remove('w-editing'));
}
function renderWidgetEditor() {
  const p = document.getElementById('wEditor'), w = wFind(STATE.editing);
  if (!p || !w) { closeWidgetEditor(); return; }
  const d = STATE.cleanData, num = ceCols(d, 'num'), cat = ceCols(d, 'cat'), id = w.id;
  const tab = p.dataset.tab || 'data';
  const opt = (arr, val, lab) => arr.map(o => `<option value="${escapeHtml(o)}" ${String(o) === String(val) ? 'selected' : ''}>${escapeHtml(lab ? lab(o) : o)}</option>`).join('');
  const set = (k, expr) => `wUpdate('${id}',{${k}:${expr}},{keepEditor:true})`;
  const T = w.type;
  const usesX = !['histogram', 'kpi', 'gauge', 'scatter'].includes(T);
  const usesGroup = ['insight', 'bar', 'hbar', 'line', 'area', 'stepline', 'radar', 'scatter', 'table', 'stackedBar', 'stackedHBar', 'percentBar', 'stackedArea', 'heatmap', 'cumulative'].includes(T);
  const usesY2 = ['combo', 'scatter', 'bubble'].includes(T);
  const usesAgg = !['histogram', 'scatter'].includes(T);
  const usesSort = usesX && !['waterfall', 'insight'].includes(T);
  const lineish = ['line', 'area', 'stackedArea', 'cumulative', 'combo', 'radar', 'pareto'].includes(T);
  const htmlType = ['table', 'heatmap', 'treemap', 'kpi', 'insight'].includes(T);
  const metricCols = w.agg === 'count' || w.agg === 'distinct' ? d.columns : num;
  const field = (label, html, hint) => `<label class="we-f"><span>${label}</span>${html}${hint ? `<small>${hint}</small>` : ''}</label>`;
  const toggle = (k, label, def) => { const on = w[k] == null ? def : !!w[k]; return `<button class="we-toggle ${on ? 'on' : ''}" onclick="${set(k, String(!on))}"><i></i>${label}</button>`; };
  const seg = (k, vals, labels) => `<div class="we-seg">${vals.map((v, i) => `<button class="${String(w[k]) === String(v) ? 'on' : ''}" onclick="${set(k, JSON.stringify(v).replace(/"/g, '&quot;'))}">${labels[i]}</button>`).join('')}</div>`;

  const dataTab = `
    ${field('Title', `<input class="inp" value="${escapeHtml(w.title || '')}" placeholder="${escapeHtml(widgetTitle(Object.assign({}, w, { title: '' })))}" onchange="${set('title', 'this.value.trim()')}">`, 'Leave empty for an automatic title')}
    ${usesX ? field(T === 'heatmap' ? 'Rows' : 'Dimension (X axis)', `<select class="inp" onchange="${set('x', 'this.value')}">${opt(d.columns, w.x, prettify)}</select>`) : ''}
    ${field(T === 'histogram' ? 'Value to bin' : 'Metric (Y axis)', `<select class="inp" onchange="${set('y', 'this.value')}">${opt(T === 'histogram' || T === 'scatter' ? num : metricCols, w.y, prettify)}</select>`)}
    ${usesAgg ? field('Aggregation', `<select class="inp" onchange="${set('agg', 'this.value')}">${opt(Object.keys(AGGS), w.agg || 'sum', a => AGGS[a])}</select>`) : ''}
    ${usesY2 ? field(T === 'combo' ? 'Line metric (right axis)' : 'X axis metric', `<select class="inp" onchange="${set('y2', 'this.value')}"><option value="">${T === 'combo' ? 'None' : 'Row order / rank'}</option>${opt(num, w.y2, prettify)}</select>`) : ''}
    ${usesGroup ? field(T === 'heatmap' ? 'Columns' : T === 'scatter' ? 'Colour by' : 'Split into series by', `<select class="inp" onchange="${set('group', 'this.value')}"><option value="(none)">None</option>${opt(cat.filter(c => c !== w.x), w.group, prettify)}</select>`, 'Top 7 series are kept, the rest become “Other”') : ''}
    ${usesSort ? `<div class="we-row">${field('Sort', `<select class="inp" onchange="${set('sort', 'this.value')}">${opt(['none', 'desc', 'asc', 'label'], w.sort || 'none', s => ({ none: 'Data order', desc: 'Largest first', asc: 'Smallest first', label: 'A → Z / time' })[s])}</select>`)}
      ${field('Show top', `<input class="inp" type="number" min="0" max="500" value="${w.limit || 0}" onchange="${set('limit', 'Math.max(0,parseInt(this.value)||0)')}">`, '0 = all')}</div>` : ''}
    ${T === 'histogram' ? field('Bins', `<input class="inp" type="number" min="3" max="60" value="${w.bins || ''}" placeholder="Auto" onchange="${set('bins', 'parseInt(this.value)||0')}">`) : ''}
    ${T === 'gauge' ? field('Target', `<input class="inp" type="number" value="${w.target || ''}" placeholder="Max of the column" onchange="${set('target', 'parseFloat(this.value)||0')}">`) : ''}
    <div class="we-note"><svg class="ic sm"><use href="#i-filter"/></svg> Dashboard filter: ${STATE.dashFilter && STATE.dashFilter.col ? `<b>${escapeHtml(prettify(STATE.dashFilter.col))} = ${escapeHtml(STATE.dashFilter.value || 'all')}</b>` : 'none'} (set it in the toolbar)</div>`;

  const pal = Object.keys(PALETTES).map(k => `<button class="we-pal ${(w.palette || 'ember') === k ? 'on' : ''}" title="${k}" onclick="${set('palette', `'${k}'`)};"><span>${PALETTES[k].slice(0, 5).map(c => `<i style="background:${c}"></i>`).join('')}</span>${k}</button>`).join('');
  const styleTab = `
    ${field('Colour palette', `<div class="we-pals">${pal}</div>`)}
    ${field('Main colour', `<div class="we-color"><input type="color" value="${w.color || cePalette(Object.assign({}, w, { color: '' }))[0]}" onchange="${set('color', 'this.value')}"><button class="btn sm ghost" onclick="${set('color', "''")}">Use palette</button></div>`)}
    ${field('Width', seg('cols', [1, 2, 3, 4], ['¼', '½', '¾', 'Full']), 'Rows show up to 4 columns, fewer when the screen is narrow')}
    ${field('Height', seg('height', ['s', 'm', 'l', 'xl'], ['S', 'M', 'L', 'XL']))}
    ${field('Number format', `<select class="inp" onchange="${set('format', 'this.value')}">${opt(Object.keys(FORMATS), w.format || 'auto', f => FORMATS[f])}</select>`)}
    ${htmlType ? '' : field('Legend', seg('legend', [null, true, false], ['Auto', 'Show', 'Hide']))}
    <div class="we-toggles">
      ${htmlType ? '' : toggle('labels', 'Data labels', false)}
      ${htmlType ? '' : toggle('grid', 'Grid lines', true)}
      ${lineish ? toggle('smooth', 'Smooth lines', true) : ''}
      ${toggle('sql', 'Show query', true)}
    </div>`;

  p.innerHTML = `
    <div class="we-head"><div><div class="we-kicker">Edit chart</div><div class="we-title">${escapeHtml(widgetTitle(w))}</div></div>
      <button class="x" onclick="closeWidgetEditor()" aria-label="Close">✕</button></div>
    <div class="we-types">${CHART_CATALOG.map(c => `<button class="${c.id === T ? 'on' : ''}" title="${c.name} — ${CHART_HINTS[c.id] || ''}" onclick="wUpdate('${id}',{type:'${c.id}'})"><svg class="ic sm"><use href="#${c.ic}"/></svg></button>`).join('')}</div>
    <div class="we-typename">${escapeHtml(CHART_BY_ID[T].name)} <span>${escapeHtml(CHART_HINTS[T] || '')}</span></div>
    <div class="we-tabs"><button class="${tab === 'data' ? 'on' : ''}" onclick="weTab('data')">Data</button><button class="${tab === 'style' ? 'on' : ''}" onclick="weTab('style')">Style</button></div>
    <div class="we-body">${tab === 'data' ? dataTab : styleTab}</div>
    <div class="we-foot">
      <button class="btn sm" onclick="duplicateWidget('${id}')"><svg class="ic sm"><use href="#i-copy"/></svg> Duplicate</button>
      <button class="btn sm" onclick="downloadWidget('${id}')"><svg class="ic sm"><use href="#i-down"/></svg> PNG</button>
      <button class="btn sm danger-ghost" onclick="deleteWidget('${id}')"><svg class="ic sm"><use href="#i-trash"/></svg> Delete</button>
      <button class="btn sm primary" style="margin-left:auto" onclick="closeWidgetEditor()">Done</button>
    </div>`;
}
function weTab(t) { const p = document.getElementById('wEditor'); p.dataset.tab = t; renderWidgetEditor(); }

/* ---------- persistence ---------- */
let DASH_SAVE_TIMER = null;
persistCurrentDashboard = function () {
  if (!STATE.dashboard) return;
  syncSelected();
  const db = (STATE.dashboard.id && STORE.dashboards.find(x => x.id === STATE.dashboard.id)) ||
    STORE.dashboards.find(x => x.datasetId === STATE.datasetId && x.name === STATE.dashboard.name);
  if (!db) return;
  STATE.dashboard.id = db.id;
  db.name = STATE.dashboard.name; db.charts = [...STATE.selectedCharts]; db.map = dashMapForStore();
  saveStore();
  clearTimeout(DASH_SAVE_TIMER);
  DASH_SAVE_TIMER = setTimeout(() => {
    try { renderRecents(); } catch (e) {}
    if (Backend.online) Backend.saveDashboard(db).catch(e => toast('Change saved in browser only — ' + e.message));
  }, 700);
};

/* ---------- live mode: only jitter charts where it makes sense ---------- */
tickLive = function () {
  const skip = new Set(['gauge', 'waterfall', 'funnel', 'histogram', 'percentBar', 'pareto', 'bubble']);
  Object.entries(STATE.charts).forEach(([id, ch]) => {
    if (!ch || !ch.data || id.startsWith('gauge') || skip.has(ch.$ceType)) return;
    ch.data.datasets.forEach(ds => {
      if (!Array.isArray(ds.data)) return;
      ds.data = ds.data.map(v => v == null ? v : typeof v === 'number' ? Math.max(0, v * (1 + (Math.random() * .08 - .04)))
        : Array.isArray(v) ? v : Object.assign({}, v, { y: Math.max(0, v.y * (1 + (Math.random() * .1 - .05))) }));
    });
    ch.update('none');
  });
};

window.addEventListener('resize', () => { if (window.innerWidth < 900) closeWMenu(); });
