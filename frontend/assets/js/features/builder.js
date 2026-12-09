/* ============================ CREATE WITH AI (prompt-based dashboard builder) ============================ */
function initBuilder(){
  const has=!!STATE.cleanData;
  document.getElementById('builderEmpty').classList.toggle('hidden',has);
  document.getElementById('builderContent').classList.toggle('hidden',!has);
  if(!has)return;
  const d=STATE.cleanData;
  const num=d.columns.filter(c=>d.types[c]==='num'), cat=d.columns.filter(c=>d.types[c]!=='num');
  const m=prettify(num[0]||d.columns[0]), c=prettify(cat[0]||d.columns[0]);
  document.getElementById('builderExamples').innerHTML=[
    `Show ${m} by ${c} as a bar chart and a pie of share`,
    `Line of ${m} trend over time`,
    `${m} by ${c} with bar, line and donut`,
    `Compare ${m} across ${c}`
  ].map(t=>`<button class="vt-chip" onclick="document.getElementById('barBuilder').value=this.textContent;promptBuild()">${t}</button>`).join('');
}
const CHART_WORDS=[['doughnut',['doughnut','donut']],['pie',['pie',' share','proportion','breakdown']],['area',['area','filled']],
  ['line',['line','trend','over time','time series']],['radar',['radar','spider']],['scatter',['scatter','correlation']],
  ['polarArea',['polar']],['bar',['bar','column','compare','comparison',' by ']]];
function promptBuild(){
  const d=STATE.cleanData; if(!d){toast('Import data first');return;}
  const q=(document.getElementById('barBuilder').value||'').trim(); if(!q)return;
  const ql=' '+q.toLowerCase()+' ';
  const num=d.columns.filter(c=>d.types[c]==='num'), cat=d.columns.filter(c=>d.types[c]!=='num');
  let charts=[]; CHART_WORDS.forEach(([type,words])=>{ if(words.some(w=>ql.includes(w))&&!charts.includes(type))charts.push(type); });
  if(!charts.length)charts=['bar'];
  const metric=num.find(c=>ql.includes(c.toLowerCase())||ql.includes(prettify(c).toLowerCase()))||num[0]||d.columns[0];
  const dim=cat.find(c=>ql.includes(c.toLowerCase())||ql.includes(prettify(c).toLowerCase()))||d.columns.find(c=>d.types[c]==='date')||cat[0]||d.columns[0];
  STATE.selectedCharts=[...charts]; STATE.map={x:dim,y:metric,g:'(none)'};
  document.getElementById('builderInterp').innerHTML=`<div class="card"><div class="ph"><div class="t"><div class="pi"><svg class="ic sm"><use href="#i-ai"/></svg></div><h3>What I built</h3></div></div>
    <p style="font-size:13.5px;line-height:1.6">From “<i>${q}</i>” I created <b>${charts.length}</b> chart${charts.length>1?'s':''} — ${charts.map(c=>'<b>'+c+'</b>').join(', ')} — showing <b>${prettify(metric)}</b> by <b>${prettify(dim)}</b>.</p>
    <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
      <button class="btn primary" onclick="openBuiltDashboard()"><svg class="ic sm"><use href="#i-chart"/></svg> Open as dashboard</button>
      <button class="btn accent" onclick="buildAndShare()"><svg class="ic sm"><use href="#i-up"/></svg> Build &amp; share</button></div></div>`;
  const grid=document.getElementById('builderGrid'); grid.innerHTML='';
  charts.forEach((ct,i)=>{const id='bld_'+i+'_'+ct;
    grid.insertAdjacentHTML('beforeend',`<div class="card chart-card"><div class="plate-label" style="font-size:10px">${ct.toUpperCase()}</div><h3 class="plate-title" style="font-size:15px">${prettify(metric)} by ${prettify(dim)}</h3><div class="chart-box"><canvas id="${id}"></canvas></div></div>`);
    makeChart(id,ct,d,dim,metric);});
  toast('Dashboard generated from your prompt');
}
function builderName(){const q=(document.getElementById('barBuilder').value||'').trim();return (q.length>42?q.slice(0,42)+'…':q)||'AI Dashboard';}
function openBuiltDashboard(){STATE.dashboard={name:builderName(),created:new Date()};renderDashboard();storeDashboard();nav('dashboard');}
function buildAndShare(){STATE.dashboard={name:builderName(),created:new Date()};renderDashboard();storeDashboard();shareCurrent();}
