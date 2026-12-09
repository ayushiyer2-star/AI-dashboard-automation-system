/* ============================ PUBLISH (standalone read-only snapshot) ============================ */
function publishDashboard(){
  if(!STATE.cleanData||!STATE.dashboard){toast('Open or create a dashboard first');return;}
  const d=STATE.cleanData, cat=dashCat(), metric=dashVal();
  const charts=(STATE.widgets&&typeof ceSeries==='function')
    ? STATE.widgets.filter(w=>w.type!=='insight').map(w=>{const s=ceSeries(d,Object.assign({},w,{group:'(none)'}));return {type:basicChartType(w.type),labels:s.labels,values:s.total,title:widgetTitle(w)};})
    : STATE.selectedCharts.map(t=>{const agg=aggregate(d,cat,metric);return {type:t,labels:agg.labels,values:agg.values,title:plateTitle(t,metric,cat)};});
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const kpis=numCols.slice(0,4).map(c=>{const v=colVals(d,c);return {label:prettify(c),val:fmt(v.reduce((a,b)=>a+b,0))};});
  const payload={name:STATE.dashboard.name,cat:prettify(cat),metric:prettify(metric),rows:d.rows.length,charts,kpis,colors:CHART_COLORS};
  const blob=new Blob([publishedHTML(payload)],{type:'text/html'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download=(STATE.dashboard.name||'dashboard').replace(/[^\w]+/g,'_')+'_published.html'; a.click();
  const db=STORE.dashboards.find(x=>x.datasetId===STATE.datasetId && x.name===STATE.dashboard.name);
  if(db){db.published=true; db.publishedAt=Date.now(); saveStore(); if(typeof renderRecents==='function')renderRecents();}
  toast('Published — shareable read-only HTML downloaded');
}
function publishedHTML(p){
  const dataJSON=JSON.stringify(p.charts), colJSON=JSON.stringify(p.colors);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${p.name} — Published</title>
<scr`+`ipt src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></scr`+`ipt>
<style>body{margin:0;font-family:Inter,system-ui,Segoe UI,Arial,sans-serif;background:#eef2f9;color:#11203a}
.wrap{max-width:1180px;margin:0 auto;padding:30px 22px}
h1{margin:0 0 4px;font-size:24px;letter-spacing:-.3px}.sub{color:#5b6b86;font-size:13px}
.badge{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;color:#0a8a63;background:#d6f5e8;padding:5px 11px;border-radius:20px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:22px 0}
.kpi{background:#fff;border:1px solid #e3e8f2;border-radius:13px;padding:15px;box-shadow:0 6px 18px rgba(20,40,90,.05)}
.kpi .l{color:#5b6b86;font-size:12px;font-weight:600}.kpi .v{font-size:26px;font-weight:800;margin-top:6px;letter-spacing:-1px}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:18px}
.card{background:#fff;border:1px solid #e3e8f2;border-radius:14px;padding:16px;box-shadow:0 6px 20px rgba(20,40,90,.06)}
.card h3{margin:0 0 12px;font-size:15px}.box{height:270px;position:relative}
.foot{color:#8995ad;font-size:12px;margin-top:26px;text-align:center}
@media(max-width:760px){.kpis,.grid{grid-template-columns:1fr}}</style></head>
<body><div class="wrap">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap">
<div><h1>${p.name}</h1><div class="sub">${p.metric} by ${p.cat} · ${p.rows.toLocaleString()} records · published ${new Date().toLocaleString()}</div></div>
<span class="badge">● PUBLISHED</span></div>
<div class="kpis">${p.kpis.map(k=>`<div class="kpi"><div class="l">${k.label}</div><div class="v">${k.val}</div></div>`).join('')}</div>
<div class="grid">${p.charts.map((c,i)=>`<div class="card"><h3>${c.title}</h3><div class="box"><canvas id="c${i}"></canvas></div></div>`).join('')}</div>
<div class="foot">Published with Dashboard Automation · read-only snapshot · regenerate from the source dashboard to update</div></div>
<scr`+`ipt>const P=${dataJSON},CO=${colJSON};
P.forEach((c,i)=>{const circ=['pie','doughnut','polarArea','radar'].includes(c.type),al=['area','line','stepline'].includes(c.type);
const bt=(c.type==='area'||c.type==='stepline')?'line':(c.type==='hbar'?'bar':c.type);let ds;
if(c.type==='scatter'||c.type==='bubble'){const mx=Math.max.apply(null,c.values.concat(1));ds=[{data:c.values.map((v,j)=>({x:j,y:v,r:c.type==='bubble'?Math.max(4,v/mx*22):4})),backgroundColor:'rgba(79,70,229,.5)',borderColor:'#4f46e5'}];}
else ds=[{data:c.values,backgroundColor:circ?CO:(c.type==='area'?'rgba(34,211,238,.18)':'#4f46e5'),borderColor:circ?'#fff':(al?'#0891b2':'#4f46e5'),borderWidth:circ?2:(al?2.4:0),fill:c.type==='area',stepped:c.type==='stepline',tension:.4,pointRadius:0,borderRadius:(!circ&&!al)?3:0}];
new Chart(document.getElementById('c'+i),{type:bt,data:{labels:c.labels,datasets:ds},options:{indexAxis:c.type==='hbar'?'y':'x',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:circ,position:'right',labels:{color:'#586b86',font:{size:11}}}},scales:circ?{}:{x:{ticks:{color:'#586b86'},grid:{display:false}},y:{ticks:{color:'#586b86'},grid:{color:'rgba(20,40,90,.08)'}}}}});});
</scr`+`ipt></body></html>`;
}
