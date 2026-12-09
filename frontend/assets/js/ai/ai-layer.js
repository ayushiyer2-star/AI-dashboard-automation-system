/* ============================ AI LAYER (Claude via the backend) ============================
 * Every AI surface in the app calls the FastAPI backend, which calls the Claude API with data tools
 * over the stored dataset. The browser never holds an API key. When Claude is unavailable, each
 * surface falls back to the deterministic local engine, so the dashboard keeps working.
 */
const AIEngine = {
  ready: false,
  status: null,
  insightsCache: {},

  available() { return Backend.online && this.ready; },
  opts() { const o = { model: STATE.model }; if (STATE.effort) o.effort = STATE.effort; return o; },

  async refreshStatus(probe) {
    let st = null;
    if (Backend.online) { try { st = await Backend.get('/ai/status' + (probe ? '?probe=true' : ''), { timeout: 20000 }); } catch (e) { st = null; } }
    this.status = st;
    this.ready = !!(st && st.configured && (probe ? st.reachable : true));
    if (st && st.allowed_models && !st.allowed_models.includes(STATE.model)) setModelQuiet(st.default_model);
    const dot = document.getElementById('aiDot'); if (dot) dot.classList.toggle('off', !this.ready);
    const sb = document.getElementById('sbAiStatus');
    if (sb) sb.textContent = !Backend.online ? 'Backend offline · local engine' : this.ready ? 'Connected · grounded answers' : 'API key not set · local engine';
    const box = document.getElementById('aiStatusBox');
    if (box) box.innerHTML = !Backend.online ? '<span style="color:var(--danger)">●</span> Backend offline — AI answers use the local rule-based engine.'
      : st && st.configured ? `<span style="color:var(--accent)">●</span> ${escapeHtml(st.detail || 'Claude API configured')} · default ${escapeHtml(st.default_model)} · effort ${escapeHtml(st.default_effort)}`
      : `<span style="color:var(--warn)">●</span> ${escapeHtml((st && st.detail) || 'Claude API not configured')}`;
    if (typeof renderConnections === 'function') renderConnections();
    return st;
  },

  /* Make sure the dataset the user is looking at exists on the server; returns its id. */
  async ensureDataset() {
    const d = STATE.cleanData; if (!d) return null;
    let rec = STATE.datasetId && STORE.datasets.find(x => x.id === STATE.datasetId);
    if (!rec) {
      rec = { id: STATE.datasetId || uid(), name: STATE.datasetName || 'Working dataset', source: STATE.source, columns: d.columns, rows: d.rows, types: d.types };
      STATE.datasetId = rec.id;
    }
    if (!Backend.known.has(rec.id)) await Backend.saveDataset(rec);
    return rec.id;
  },

  async ask(question, o) {
    o = o || {};
    const body = Object.assign({ question, section: o.section || 'general' }, this.opts());
    if (o.context) body.context = String(o.context).slice(0, 60000);
    if (o.focus) body.focus = o.focus;
    if (o.useDataset !== false && STATE.cleanData) body.dataset_id = await this.ensureDataset();
    return Backend.post('/ai/ask', body, { timeout: 180000 });
  },
  async dashboardSpec(prompt) {
    return Backend.post('/ai/dashboard-spec', Object.assign({ prompt, dataset_id: await this.ensureDataset() }, this.opts()), { timeout: 120000 });
  },
  async insights(extra) {
    return Backend.post('/ai/insights', Object.assign({ dataset_id: await this.ensureDataset() }, extra || {}, this.opts()), { timeout: 180000 });
  },
  async report(type, title) {
    return Backend.post('/ai/report', Object.assign({ dataset_id: await this.ensureDataset(), report_type: type, title }, this.opts()), { timeout: 180000 });
  }
};

function setModelQuiet(m) {
  STATE.model = m;
  ['aiModelLabel', 'pbModel', 'sbModel'].forEach(id => { const e = document.getElementById(id); if (e) e.textContent = m; });
  const sel = document.getElementById('modelSelect'); if (sel && [...sel.options].some(o => o.value === m)) sel.value = m;
}

/* ---------- rendering helpers ---------- */
function aiMeta(res) {
  const tc = res.tool_calls || [];
  const tok = res.usage ? (res.usage.input_tokens || 0) + (res.usage.output_tokens || 0) : 0;
  const trace = tc.length ? `<details style="margin-top:6px"><summary style="cursor:pointer;color:var(--muted2);font-size:11px">${tc.length} data quer${tc.length > 1 ? 'ies' : 'y'} run</summary>
    <div style="font-family:var(--mono);font-size:11px;color:var(--brand2);margin-top:4px;line-height:1.6">${tc.map(t => escapeHtml(t.summary)).join('<br>')}</div></details>` : '';
  return `<div class="meta"><span>${escapeHtml(res.model || STATE.model)}</span><span>grounded in your data</span>${tok ? `<span>${tok.toLocaleString()} tokens</span>` : ''}</div>${trace}`;
}
function aiThinking(label) {
  return `<div class="ai-row"><div class="ai-ava"><svg class="ic sm"><use href="#i-ai"/></svg></div><div style="flex:1"><span class="spin"></span> <span style="color:var(--muted)">${escapeHtml(label || 'Claude is analyzing your data…')}</span></div></div>`;
}
function aiFallbackNote(err) {
  return `<div style="color:var(--muted2);font-size:11px;margin-top:8px">Claude unavailable (${escapeHtml(err && err.message || 'offline')}) — answered by the local engine.</div>`;
}
function pageText(id, max) {
  const el = document.getElementById(id); if (!el) return '';
  return (el.innerText || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max || 12000);
}

/* ============ 1. Dashboard prompt bar (NL Q&A over the dataset) ============ */
(function () {
  const _askPrompt = askPrompt;
  askPrompt = async function () {
    if (!AIEngine.available() || !STATE.cleanData) return _askPrompt();
    const input = document.getElementById('pbInput'); const q = input.value.trim(); if (!q) return;
    const ans = document.getElementById('pbAnswer');
    document.getElementById('pbSendTxt').innerHTML = '<span class="spin"></span>';
    ans.classList.add('show'); ans.innerHTML = aiThinking();
    try {
      const res = await AIEngine.ask(q, { section: 'dashboard', focus: { metric: STATE.map.y, dimension: STATE.map.x } });
      ans.innerHTML = `<button class="ai-close" onclick="document.getElementById('pbAnswer').classList.remove('show')">×</button>
        <div class="ai-row"><div class="ai-ava"><svg class="ic sm"><use href="#i-ai"/></svg></div><div style="flex:1"><div style="line-height:1.65">${renderMarkdown(res.answer)}</div>${aiMeta(res)}</div></div>`;
    } catch (e) {
      ans.innerHTML = answerQuery(q) + aiFallbackNote(e);
    } finally { document.getElementById('pbSendTxt').textContent = 'Ask'; }
  };
})();

/* ============ 2. Section prompt bars (CFO, insights, predictive, comparison, what-if, Jira) ============ */
async function aiBar(ansId, question, section, context, opts) {
  const el = document.getElementById(ansId); if (!el) return false;
  el.innerHTML = aiThinking(); el.classList.add('show');
  try {
    const res = await AIEngine.ask(question, Object.assign({ section, context }, opts || {}));
    el.innerHTML = `<button class="ai-close" onclick="this.parentElement.classList.remove('show')">×</button>
      <div class="ai-row"><div class="ai-ava"><svg class="ic sm"><use href="#i-ai"/></svg></div><div style="flex:1"><div style="line-height:1.6">${renderMarkdown(res.answer)}</div>${aiMeta(res)}</div></div>`;
    return true;
  } catch (e) { toast('Claude unavailable — ' + e.message); return false; }
}

(function () {
  const wrap = (name, barId, ansId, section, ctxFn, mode) => {
    const orig = window[name];
    window[name] = async function () {
      const q = (document.getElementById(barId).value || '').trim();
      if (!q || !AIEngine.available()) return orig();
      if (mode === 'after') {                      // let the local handler drive the UI first, then explain
        orig();
        await aiBar(ansId, q, section, ctxFn());
      } else {
        if (!STATE.cleanData) return orig();
        const ok = await aiBar(ansId, q, section, ctxFn());
        if (!ok) { document.getElementById(barId).value = q; orig(); return; }
        document.getElementById(barId).value = '';
      }
    };
  };
  wrap('askCFO', 'barCfo', 'ansCfo', 'cfo', () => pageText('view-cfo'), 'replace');
  wrap('askInsights', 'barIns', 'ansIns', 'insights', () => pageText('view-insights'), 'replace');
  wrap('askPredictiveBar', 'barPredictive', 'ansPredictive', 'predictive',
    () => pageText('forecastSub', 500) + '\n' + pageText('predInsights'), 'after');
  wrap('askComparisonBar', 'barComparison', 'ansComparison', 'comparison', () => pageText('view-comparison'), 'after');
  wrap('askWhatIfBar', 'barWhatif', 'ansWhatif', 'whatif', () => pageText('view-whatif'), 'after');
})();

/* Jira sprint intelligence: Claude reasons over the sprint tickets; "raise …" commands stay local. */
(function () {
  const _askJiraAI = askJiraAI;
  askJiraAI = async function () {
    const bar = document.getElementById('barJira'); const q = (bar.value || '').trim();
    if (!q || !AIEngine.available() || /^(raise|create|log|file|open|add)\b/i.test(q)) return _askJiraAI();
    jiraOut(aiThinking('Claude is analyzing the sprint…'));
    try {
      const res = await AIEngine.ask(q, { section: 'jira', useDataset: false, context: JSON.stringify(SPRINT) });
      jiraOut(`<div style="line-height:1.65">${renderMarkdown(res.answer)}</div>${aiMeta(res)}`);
      bar.value = '';
    } catch (e) { toast('Claude unavailable — ' + e.message); _askJiraAI(); }
  };
})();

/* ============ 3. AI Analysis page (structured insights from computed statistics) ============ */
(function () {
  const _generateInsights = generateInsights;
  const apply = (r) => {
    const md = (s) => renderMarkdown(s);
    document.getElementById('insRoot').innerHTML = `<p style="font-weight:600;margin-bottom:8px">${mdInline(r.headline)}</p>${md(r.root_cause)}`;
    document.getElementById('insTrend').innerHTML = md(r.trend);
    const corr = document.getElementById('insCorr');
    const bars = corr.querySelector('div'); // keep the computed correlation bars, replace the narrative
    corr.innerHTML = (bars && bars.querySelector('.ins-corr') ? bars.outerHTML : '') + md(r.correlation);
    document.getElementById('insRec').innerHTML = '<ol style="margin:0;padding-left:18px;line-height:1.9">' + r.recommendations.map(x => `<li>${mdInline(x)}</li>`).join('') + '</ol>';
    document.getElementById('insSub').textContent = 'From ' + STATE.cleanData.rows.length.toLocaleString() + ' records · ' + r.model;
  };
  generateInsights = async function (opts) {
    _generateInsights();                          // instant, deterministic baseline
    if (!STATE.cleanData || !AIEngine.available()) return;
    const key = (STATE.datasetId || '') + '|' + STATE.model;
    if (opts && opts.cached && AIEngine.insightsCache[key]) return apply(AIEngine.insightsCache[key]);
    const sub = document.getElementById('insSub'); if (sub) sub.innerHTML = '<span class="spin"></span> Claude is writing the analysis…';
    try {
      const c = insCtx();
      const r = await AIEngine.insights({ metric: c.metric, time_column: c.timeCol, segment_column: c.segCol !== c.timeCol ? c.segCol : null });
      AIEngine.insightsCache[key] = r; apply(r);
    } catch (e) {
      if (sub) sub.textContent = 'From ' + STATE.cleanData.rows.length.toLocaleString() + ' records · local engine';
      toast('Claude analysis unavailable — ' + e.message);
    }
  };
  initInsights = function () {
    const has = !!STATE.cleanData;
    document.getElementById('insEmpty').classList.toggle('hidden', has);
    document.getElementById('insContent').classList.toggle('hidden', !has);
    if (has) generateInsights({ cached: true });
  };
})();

/* ============ 4. Prompt → dashboard (Home bar and "Create with AI") ============ */
let AI_BUILDER_NAME = null;
(function () {
  const _buildFromPrompt = buildFromPrompt, _promptBuild = promptBuild, _builderName = builderName;

  buildFromPrompt = async function () {
    const bar = document.getElementById('homeBar'); const q = (bar.value || '').trim();
    if (!q || !AIEngine.available()) return _buildFromPrompt();
    if (!STATE.cleanData) {
      if (!STORE.datasets.length) return _buildFromPrompt();          // shows the "import first" message
      const ds = STORE.datasets[0];
      STATE.cleanData = { columns: ds.columns, rows: ds.rows, types: ds.types };
      STATE.datasetId = ds.id; STATE.datasetName = ds.name; STATE.source = ds.source;
    }
    barAnswer('ansHome', '<span class="spin"></span> Claude is designing your dashboard…');
    try {
      const spec = await AIEngine.dashboardSpec(q);
      STATE.selectedCharts = spec.charts; STATE.map = { x: spec.x, y: spec.y, g: spec.group || '(none)' };
      STATE.dashboard = { name: spec.name };
      nav('dashboard'); renderDashboard(); storeDashboard();
      bar.value = '';
      barAnswer('ansHome', escapeHtml(spec.rationale));
      toast('Dashboard designed by ' + spec.model);
    } catch (e) { toast('Claude unavailable — ' + e.message); _buildFromPrompt(); }
  };

  promptBuild = async function () {
    const d = STATE.cleanData; const q = (document.getElementById('barBuilder').value || '').trim();
    if (!d || !q || !AIEngine.available()) return _promptBuild();
    const interp = document.getElementById('builderInterp');
    interp.innerHTML = '<div class="card">' + aiThinking('Claude is designing your dashboard…') + '</div>';
    try {
      const spec = await AIEngine.dashboardSpec(q);
      AI_BUILDER_NAME = spec.name;
      STATE.selectedCharts = [...spec.charts]; STATE.map = { x: spec.x, y: spec.y, g: spec.group || '(none)' };
      interp.innerHTML = `<div class="card"><div class="ph"><div class="t"><div class="pi"><svg class="ic sm"><use href="#i-ai"/></svg></div><h3>${escapeHtml(spec.name)}</h3></div></div>
        <p style="font-size:13.5px;line-height:1.6">${escapeHtml(spec.rationale)}</p>
        <p style="font-size:12.5px;color:var(--muted)">${spec.charts.map(c => '<b>' + escapeHtml(c) + '</b>').join(', ')} · ${escapeHtml(prettify(spec.y))} by ${escapeHtml(prettify(spec.x))}${spec.group ? ' split by ' + escapeHtml(prettify(spec.group)) : ''} · ${escapeHtml(spec.model)}</p>
        <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
          <button class="btn primary" onclick="openBuiltDashboard()"><svg class="ic sm"><use href="#i-chart"/></svg> Open as dashboard</button>
          <button class="btn accent" onclick="buildAndShare()"><svg class="ic sm"><use href="#i-up"/></svg> Build &amp; share</button></div></div>`;
      const grid = document.getElementById('builderGrid'); grid.innerHTML = '';
      spec.charts.forEach((ct, i) => {
        const id = 'bld_' + i + '_' + ct;
        grid.insertAdjacentHTML('beforeend', `<div class="card chart-card"><div class="plate-label" style="font-size:10px">${escapeHtml(ct.toUpperCase())}</div><h3 class="plate-title" style="font-size:15px">${escapeHtml(prettify(spec.y))} by ${escapeHtml(prettify(spec.x))}</h3><div class="chart-box"><canvas id="${id}"></canvas></div></div>`);
        makeChart(id, ct, d, spec.x, spec.y);
      });
      toast('Dashboard designed by ' + spec.model);
    } catch (e) { toast('Claude unavailable — ' + e.message); _promptBuild(); }
  };

  builderName = function () { return AI_BUILDER_NAME || _builderName(); };
  document.addEventListener('input', ev => { if (ev.target && ev.target.id === 'barBuilder') AI_BUILDER_NAME = null; });
})();

/* ============ 5. Chart copilot ("Ask AI" on any chart) ============ */
(function () {
  const _widgetAsk = widgetAsk;
  widgetAsk = async function (q) {
    q = q || document.getElementById('widgetAIInput').value.trim(); if (!q) return;
    if (!AIEngine.available() || !STATE.cleanData) return _widgetAsk(q);
    const out = document.getElementById('widgetAIAnswer');
    out.innerHTML = aiThinking('Claude is analyzing this chart…');
    try {
      const res = await AIEngine.ask(q, { section: 'chart', focus: { metric: WIDGET.metric, dimension: WIDGET.dim } });
      out.innerHTML = `<div style="line-height:1.65">${renderMarkdown(res.answer)}</div>${aiMeta(res)}`;
    } catch (e) { out.innerHTML = explainChart(WIDGET.metric, WIDGET.dim, q) + aiFallbackNote(e); }
  };
})();

/* ============ 6. Reports & presentations (Claude writes the narrative from computed figures) ============ */
(function () {
  const _genReport = genReport, _genPPTX = genPPTX;
  async function withNarrative(type, fn) {
    if (!STATE.cleanData || !AIEngine.available()) return fn();
    const out = document.getElementById('reportsOut');
    if (out) out.innerHTML = '<div class="card">' + aiThinking('Claude is writing the report narrative…') + '</div>';
    try {
      AI_REPORT = await AIEngine.report(type, (STATE.dashboard && STATE.dashboard.name) || STATE.datasetName);
    } catch (e) { toast('Claude unavailable — report uses computed text only (' + e.message + ')'); AI_REPORT = null; }
    try { return await fn(); } finally { AI_REPORT = null; if (out && /Claude is writing/.test(out.innerHTML)) out.innerHTML = ''; }
  }
  genReport = function (type) { return withNarrative(type, () => _genReport(type)); };
  genPPTX = function () { return withNarrative('presentation', () => _genPPTX()); };
})();

/* ============ 7. Predictive: Claude commentary on the forecast (AI mode) ============ */
(function () {
  const _runForecast = runForecast;
  let seq = 0;
  runForecast = function () {
    _runForecast();
    if (!STATE.pred || STATE.pred.model !== 'ai' || !AIEngine.available() || !STATE.cleanData) return;
    const my = ++seq;
    const ins = document.getElementById('predInsights');
    const holder = document.createElement('div'); holder.className = 'insight'; holder.innerHTML = aiThinking('Claude is reviewing the forecast…');
    ins.prepend(holder);
    AIEngine.ask('Explain this forecast for an executive: what it projects, how reliable the trend looks given the history, and the main risk to it.',
      { section: 'predictive', context: pageText('forecastSub', 500) + '\n' + pageText('predInsights') })
      .then(res => { if (my === seq) holder.innerHTML = `<div style="flex:1"><h4>Claude's read on this forecast</h4><div style="line-height:1.6">${renderMarkdown(res.answer)}</div>${aiMeta(res)}</div>`; })
      .catch(e => { if (my === seq) holder.remove(); toast('Claude unavailable — ' + e.message); });
  };
})();
