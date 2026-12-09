/* ============================ BACKEND API CLIENT ============================
 * Talks to the FastAPI backend (/api/v1). Handles auth tokens, timeouts and errors.
 * The app keeps working offline (browser storage + local analytics) when the backend is unreachable.
 */
class ApiError extends Error {
  constructor(status, detail, code) {
    super(detail || ('HTTP ' + status));
    this.status = status; this.code = code || 'http_' + status; this.detail = detail;
  }
}

const Backend = {
  base: (window.APP_CONFIG && window.APP_CONFIG.apiBase) || '/api/v1',
  online: false,
  health: null,
  authEnabled: false,
  user: null,
  known: new Set(),          // dataset ids known to exist on the server

  token() { try { return localStorage.getItem('app.token'); } catch (e) { return null; } },
  setToken(t) { try { t ? localStorage.setItem('app.token', t) : localStorage.removeItem('app.token'); } catch (e) {} },

  async request(method, path, body, opts) {
    const o = opts || {};
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), o.timeout || 30000);
    const headers = { 'Accept': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const tok = this.token(); if (tok) headers['Authorization'] = 'Bearer ' + tok;
    let res;
    try {
      res = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
    } catch (e) {
      throw new ApiError(0, e.name === 'AbortError' ? 'Request timed out' : 'Backend unreachable', e.name === 'AbortError' ? 'timeout' : 'offline');
    } finally { clearTimeout(timer); }
    if (res.status === 401 && this.authEnabled && !o.noRedirect) {
      this.setToken(null); location.href = 'login.html?next=' + encodeURIComponent(location.pathname);
    }
    if (res.status === 204) return null;
    let data = null; try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      let detail = data && data.detail;
      if (Array.isArray(detail)) detail = detail.map(d => (d.loc || []).slice(-1)[0] + ': ' + d.msg).join('; ');
      throw new ApiError(res.status, detail || res.statusText, data && data.code);
    }
    return data;
  },
  get(p, o) { return this.request('GET', p, undefined, o); },
  post(p, b, o) { return this.request('POST', p, b, o); },
  put(p, b, o) { return this.request('PUT', p, b, o); },
  del(p, o) { return this.request('DELETE', p, undefined, o); },

  /* ---- boot: detect backend, enforce login when auth is enabled ---- */
  async init() {
    try {
      this.health = await this.get('/health/ready', { timeout: 5000 });
      this.online = true;
    } catch (e) { this.online = false; return false; }
    try {
      const cfg = await this.get('/auth/config', { timeout: 5000 });
      this.authEnabled = !!cfg.auth_enabled;
      if (this.authEnabled && !this.token()) { location.href = 'login.html?next=' + encodeURIComponent(location.pathname); return false; }
      this.user = await this.get('/auth/me');
    } catch (e) { /* 401 handled by request() */ }
    return true;
  },
  logout() { this.setToken(null); location.href = this.authEnabled ? 'login.html' : 'index.html'; },

  /* ---- persistence ---- */
  toDatasetPayload(rec) {
    return { id: rec.id, name: rec.name, source: rec.source || null, columns: rec.columns, types: rec.types, rows: rec.rows };
  },
  async saveDataset(rec) {
    if (!this.online || !rec) return null;
    const out = await this.put('/datasets', this.toDatasetPayload(rec), { timeout: 120000 });
    this.known.add(out.id); return out;
  },
  async saveDashboard(rec) {
    if (!this.online || !rec) return null;
    if (rec.datasetId && !this.known.has(rec.datasetId)) {
      const ds = STORE.datasets.find(x => x.id === rec.datasetId); if (ds) await this.saveDataset(ds);
    }
    return this.put('/dashboards', { id: rec.id, name: rec.name, dataset_id: rec.datasetId || null,
      charts: rec.charts || [], mapping: rec.map || {}, rows: rec.rows || 0 });
  },
  async clearWorkspace() { if (this.online) await this.del('/workspace'); this.known.clear(); },

  /* Pull the server's datasets/dashboards into STORE; push any browser-only records up (one-time migration). */
  async hydrate() {
    if (!this.online) return;
    const [summaries, dashboards] = await Promise.all([this.get('/datasets'), this.get('/dashboards')]);
    const full = await Promise.all(summaries.map(s => this.get('/datasets/' + encodeURIComponent(s.id), { timeout: 120000 })));
    const serverIds = new Set(full.map(d => d.id));
    full.forEach(d => this.known.add(d.id));
    const localOnly = STORE.datasets.filter(d => !serverIds.has(d.id));
    const localDash = STORE.dashboards.filter(d => !dashboards.some(x => x.id === d.id));
    STORE.datasets = full.map(d => ({ id: d.id, name: d.name, source: d.source, columns: d.columns, rows: d.rows,
      types: d.types, createdAt: Date.parse(d.created_at) })).concat(localOnly);
    STORE.dashboards = dashboards.map(d => ({ id: d.id, name: d.name, datasetId: d.dataset_id, charts: d.charts,
      map: d.mapping, rows: d.rows, createdAt: Date.parse(d.created_at) })).concat(localDash);
    for (const d of localOnly) { try { await this.saveDataset(d); } catch (e) { console.warn('dataset sync failed', e); } }
    for (const d of localDash) { try { await this.saveDashboard(d); } catch (e) { console.warn('dashboard sync failed', e); } }
  }
};

/* ============================ SAFE MARKDOWN → HTML ============================
 * AI output is untrusted: escape everything first, then allow a small markdown subset.
 */
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function mdInline(s) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
}
function renderMarkdown(md) {
  const lines = String(md || '').replace(/\r/g, '').split('\n');
  let html = '', list = null, para = [];
  const flushPara = () => { if (para.length) { html += '<p>' + para.map(mdInline).join('<br>') + '</p>'; para = []; } };
  const closeList = () => { if (list) { html += '</' + list + '>'; list = null; } };
  lines.forEach(raw => {
    const line = raw.trim();
    const ul = line.match(/^[-*•]\s+(.*)$/), ol = line.match(/^\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      flushPara();
      const want = ul ? 'ul' : 'ol';
      if (list !== want) { closeList(); html += '<' + want + ' style="margin:6px 0;padding-left:20px;line-height:1.7">'; list = want; }
      html += '<li>' + mdInline((ul || ol)[1]) + '</li>';
    } else if (!line) { flushPara(); closeList(); }
    else { closeList(); para.push(line.replace(/^#+\s*/, '')); }
  });
  flushPara(); closeList();
  return html;
}
