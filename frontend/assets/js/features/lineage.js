/* ============================ AI DATA LINEAGE EXPLORER ============================ */
function initLineage(){
  const has=!!STATE.cleanData;
  document.getElementById('linEmpty').classList.toggle('hidden',has);
  document.getElementById('linContent').classList.toggle('hidden',!has);
  if(!has)return;
  const num=STATE.cleanData.columns.filter(c=>STATE.cleanData.types[c]==='num');
  fillSelect('linMetric',num,(STATE.map&&STATE.map.y&&num.includes(STATE.map.y))?STATE.map.y:num[0]);
  renderLineage();
}
function renderLineage(){
  const d=STATE.cleanData; if(!d)return;
  const metric=document.getElementById('linMetric').value;
  const dim=(STATE.map&&STATE.map.x)||d.columns.find(c=>d.types[c]!=='num')||d.columns[0];
  const total=colVals(d,metric).reduce((a,b)=>a+b,0);
  const srcName=STATE.datasetName||STATE.fileName||'Imported data';
  const charts=(STATE.selectedCharts&&STATE.selectedCharts.length)?STATE.selectedCharts.join(', '):'bar';
  const stages=[
    {ic:'i-db',sn:'Source',st:srcName,sd:(STATE.source||'file'),detail:`Origin system: <b>${STATE.source||'file upload'}</b>. Ingested <b>${d.rows.length.toLocaleString()}</b> rows × <b>${d.columns.length}</b> columns — the <code class="k">${metric}</code> field arrives raw here.`},
    {ic:'i-bolt',sn:'ETL / Clean',st:'Profile & clean',sd:'dedupe · impute · type',detail:`Whitespace trimmed, duplicate rows removed, missing <code class="k">${metric}</code> values median-imputed, and the column typed as <b>numeric</b> by the cleaning service.`},
    {ic:'i-spark',sn:'Transformation',st:`SUM(${metric})`,sd:`GROUP BY ${dim}`,detail:`Aggregated to the dashboard grain: <code class="k">SELECT ${dim}, SUM(${metric}) FROM nexus.dataset_001 GROUP BY ${dim}</code>.`},
    {ic:'i-source',sn:'Warehouse',st:'nexus.dataset_001',sd:'PostgreSQL',detail:`Cleaned, typed table persisted in PostgreSQL (<code class="k">nexus.dataset_001</code>), indexed on <code class="k">${dim}</code>.`},
    {ic:'i-chart',sn:'Dashboard',st:'Visualized',sd:charts,detail:`Rendered in <b>${(STATE.selectedCharts||['bar']).length}</b> chart(s) [${charts}], mapping <b>${prettify(dim)}</b> → <b>${prettify(metric)}</b>.`},
    {ic:'i-trend-up',sn:'KPI',st:fmt(total),sd:prettify(metric),detail:`Final KPI: <b>${prettify(metric)} = ${fmt(total)}</b> (SUM across ${d.rows.length.toLocaleString()} rows) — the number shown on the dashboard.`}
  ];
  document.getElementById('linFlow').innerHTML=stages.map((s,i)=>
    `<div class="lin-stage" onclick="linDetail(${i})"><div class="si"><svg class="ic sm"><use href="#${s.ic}"/></svg></div><div class="sn">${s.sn}</div><div class="st">${s.st}</div><div class="sd">${s.sd}</div></div>`+
    (i<stages.length-1?'<div class="lin-arrow">→</div>':'')).join('');
  window._linStages=stages; linDetail(stages.length-1);
}
function linDetail(i){
  const s=window._linStages[i];
  document.querySelectorAll('#linFlow .lin-stage').forEach((e,idx)=>e.classList.toggle('on',idx===i));
  document.getElementById('linDetail').innerHTML=`<div class="card"><div class="ph"><div class="t"><div class="pi"><svg class="ic sm"><use href="#${s.ic}"/></svg></div><div><h3>${s.sn} · ${s.st}</h3><div class="sub">Lineage stage ${i+1} of ${window._linStages.length}</div></div></div></div><p style="font-size:13.5px;line-height:1.6">${s.detail}</p></div>`;
}
