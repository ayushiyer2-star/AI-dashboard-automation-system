/* ============================ SERVER PERSISTENCE ============================
 * Wraps the local store so every dataset/dashboard is also written to the backend (PostgreSQL),
 * and routes data cleaning through the server pipeline. Falls back to browser-only when offline.
 */
(function () {
  const _storeDataset = storeDataset, _storeDashboard = storeDashboard, _clearStore = clearStore, _runClean = runClean;

  storeDataset = function (name) {
    const id = _storeDataset(name);
    const rec = STORE.datasets.find(d => d.id === id);
    if (Backend.online) Backend.saveDataset(rec).catch(e => toast('Saved in browser only — server sync failed: ' + e.message));
    return id;
  };

  storeDashboard = function () {
    _storeDashboard();
    const rec = STORE.dashboards[0];
    if (Backend.online) Backend.saveDashboard(rec).catch(e => toast('Dashboard saved in browser only — ' + e.message));
  };

  clearStore = function () {
    const before = STORE.datasets.length + STORE.dashboards.length;
    _clearStore();                                   // asks for confirmation itself
    const cleared = STORE.datasets.length + STORE.dashboards.length === 0 && before > 0;
    if (cleared && Backend.online) Backend.clearWorkspace().catch(e => toast('Server cleanup failed: ' + e.message));
  };

  /* Real cleaning on the server: trim, dedupe, type coercion, median imputation, IQR outlier flags. */
  runClean = async function () {
    if (!Backend.online) return _runClean();
    const d = STATE.rawData;
    const log = document.getElementById('cleanLog');
    const next = document.getElementById('wizNext');
    log.innerHTML = '<div class="ln"><span class="spin"></span><div><b>Running cleaning pipeline on the server…</b></div></div>';
    if (next) next.disabled = true;
    try {
      const r = await Backend.post('/datasets/clean', { columns: d.columns, rows: d.rows, types: d.types }, { timeout: 120000 });
      STATE.rawData = { columns: r.columns, rows: r.rows, types: r.types };
      const db = Backend.health && Backend.health.database === 'postgresql' ? 'PostgreSQL' : 'the database';
      const steps = r.log.map(s => [s.step, s.detail]).concat([['Stored cleaned table in ' + db, r.rows.length + ' rows · ' + r.columns.length + ' columns']]);
      log.innerHTML = '';
      steps.forEach((s, i) => setTimeout(() => {
        log.insertAdjacentHTML('beforeend', '<div class="ln"><span class="ck">✓</span><div><b>' + escapeHtml(s[0]) + '</b><div class="mut">' + escapeHtml(s[1]) + '</div></div></div>');
        log.scrollTop = log.scrollHeight;
      }, i * 120));
      STATE.cleanData = STATE.rawData;
      renderTable('cleanTable', STATE.cleanData, 8);
      document.getElementById('cleanRows').textContent = STATE.cleanData.rows.length + ' rows';
      const dsName = (STATE.fileName || dashName().replace(' Dashboard', '')) + ' · ' + new Date().toLocaleDateString();
      storeDataset(dsName);
    } catch (e) {
      toast('Server cleaning unavailable (' + e.message + ') — using local pipeline');
      _runClean();
    } finally { if (next) next.disabled = false; }
  };
})();
