/* ============================ NAV ============================ */
function nav(view){
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('show'));
  const el=document.getElementById('view-'+view); if(el)el.classList.add('show');
  document.querySelectorAll('.nav-item').forEach(n=>n.classList.toggle('active', n.dataset.view===view));
  document.getElementById('main').scrollTop=0;
  if(view==='predictive') initPredictive();
  if(view==='comparison') initComparison();
  if(view==='whatif') initWhatIf();
  if(view==='cfo') initCFO();
  if(view==='insights') initInsights();
  if(view==='jira') initJira();
  if(view==='builder') initBuilder();
  if(view==='rbac') initRBAC();
  if(view==='reports') initReports();
  if(view==='lineage') initLineage();
  if(view==='auto') initAuto();
}

/* ============================ TOAST ============================ */
let toastT;
function toast(msg){
  const t=document.getElementById('toast');
  document.getElementById('toastMsg').textContent=msg;
  t.classList.add('show'); clearTimeout(toastT);
  toastT=setTimeout(()=>t.classList.remove('show'),3400);
}
