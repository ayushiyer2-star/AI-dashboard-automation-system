/* ============================ APP SHELL ============================
 * Collapsible / resizable sidebar (remembered per browser), tooltips for the icon-only rail,
 * keyboard access to the nav, the top search box (Ctrl+K) and dark-theme chart defaults.
 */
const SB_MIN = 200, SB_MAX = 360, SB_RAIL = 68, SB_DEFAULT = 244;

function sbPref(k, v) {
  try { if (v === undefined) return localStorage.getItem('app.sb.' + k); localStorage.setItem('app.sb.' + k, v); } catch (e) { return null; }
}
function sbWidth() { const w = parseInt(sbPref('width'), 10); return w >= SB_MIN && w <= SB_MAX ? w : SB_DEFAULT; }

function applySidebar(collapsed) {
  const app = document.querySelector('.app'); if (!app) return;
  app.classList.toggle('sb-collapsed', collapsed);
  app.style.setProperty('--sb-w', (collapsed ? SB_RAIL : sbWidth()) + 'px');
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  document.querySelectorAll('.sb-edge,.sb-collapse').forEach(b => { b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-expanded', String(!collapsed)); });
  const c = document.getElementById('sbCollapse'); if (c) c.dataset.tip = label;
  hideSbTip();
}
function toggleSidebar() {
  const collapsed = !document.querySelector('.app').classList.contains('sb-collapsed');
  applySidebar(collapsed);
  sbPref('state', collapsed ? 'collapsed' : 'expanded');
}

/* Drag the sidebar's right edge: 200–360 px; letting go below 140 px collapses it to the icon rail. */
function startSidebarResize(ev) {
  ev.preventDefault();
  const app = document.querySelector('.app');
  const wasCollapsed = app.classList.contains('sb-collapsed');
  app.classList.add('sb-resizing');
  let w = wasCollapsed ? SB_RAIL : sbWidth();
  const move = e => {
    w = Math.max(SB_RAIL, Math.min(SB_MAX, e.clientX));
    app.classList.toggle('sb-collapsed', w < 140);
    app.style.setProperty('--sb-w', (w < 140 ? SB_RAIL : Math.max(SB_MIN, w)) + 'px');
  };
  const up = () => {
    document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
    app.classList.remove('sb-resizing');
    document.body.style.cursor = ''; document.body.style.userSelect = '';
    if (w < 140) { applySidebar(true); sbPref('state', 'collapsed'); }
    else { sbPref('width', Math.max(SB_MIN, Math.round(w))); applySidebar(false); sbPref('state', 'expanded'); }
  };
  document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
  document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
}

/* Tooltips for the collapsed rail (names are hidden there). */
let SB_TIP = null;
function hideSbTip() { if (SB_TIP) { SB_TIP.remove(); SB_TIP = null; } }
document.addEventListener('mouseover', e => {
  const app = document.querySelector('.app');
  const el = e.target.closest && e.target.closest('.sidebar [data-tip]');
  if (!el || !app || !app.classList.contains('sb-collapsed')) { if (!el) hideSbTip(); return; }
  hideSbTip();
  const r = el.getBoundingClientRect();
  SB_TIP = document.createElement('div'); SB_TIP.className = 'sb-tip'; SB_TIP.textContent = el.dataset.tip;
  document.body.appendChild(SB_TIP);
  SB_TIP.style.left = (r.right + 10) + 'px';
  SB_TIP.style.top = (r.top + r.height / 2 - SB_TIP.offsetHeight / 2) + 'px';
});

/* Nav items are <div>s: make them reachable and usable from the keyboard. */
function initNavA11y() {
  document.querySelectorAll('.sidebar .nav-item').forEach(n => {
    n.setAttribute('role', 'button'); n.tabIndex = 0; if (n.dataset.tip) n.setAttribute('aria-label', n.dataset.tip);
    n.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); n.click(); } });
  });
}

/* ---------- top search: jump to a page, or ask the AI ---------- */
function topSearchKey(e) {
  const inp = e.target;
  if (e.key === 'Escape') { inp.value = ''; inp.blur(); return; }
  if (e.key !== 'Enter') return;
  const q = inp.value.trim(); if (!q) return;
  const ql = q.toLowerCase();
  const page = [...document.querySelectorAll('.sidebar .nav-item[data-tip]')].find(n => n.dataset.tip.toLowerCase() === ql)
    || (q.split(/\s+/).length <= 2 && [...document.querySelectorAll('.sidebar .nav-item[data-tip]')].find(n => n.dataset.tip.toLowerCase().includes(ql)));
  inp.value = ''; inp.blur();
  if (page) { page.click(); return; }
  if (STATE.cleanData && STATE.dashboard) {
    nav('dashboard');
    const pb = document.getElementById('pbInput'); pb.value = q; askPrompt();
  } else {
    nav('home');
    const hb = document.getElementById('homeBar'); if (hb) { hb.value = q; buildFromPrompt(); }
  }
}
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    const s = document.getElementById('topSearch');
    if (s && s.offsetParent !== null) { e.preventDefault(); s.focus(); s.select(); }
  }
});

/* ---------- charts drawn on dark panels ---------- */
if (window.Chart) {
  Chart.defaults.color = '#8a94a6';
  Chart.defaults.borderColor = 'rgba(255,255,255,.06)';
  Chart.defaults.font.family = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
}

(function initShell() {
  const pref = sbPref('state');
  applySidebar(pref ? pref === 'collapsed' : window.innerWidth < 1100);
  initNavA11y();
})();
