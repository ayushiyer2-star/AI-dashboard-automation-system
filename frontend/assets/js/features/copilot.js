/* ============================ AI COPILOT EVERYWHERE (chart-scoped) ============================ */
let WIDGET={metric:null,dim:null};
function openWidgetAI(metric,dim){
  WIDGET={metric,dim};
  document.getElementById('widgetAITitle').textContent='Ask AI · '+prettify(metric)+' by '+prettify(dim);
  document.getElementById('widgetAIInput').value='';
  document.getElementById('widgetAIAnswer').innerHTML='';
  const sug=[`Why is ${prettify(metric).toLowerCase()} falling?`,`What is driving ${prettify(metric).toLowerCase()}?`,`Which ${prettify(dim).toLowerCase()} is highest?`,`Summarize this chart`];
  document.getElementById('widgetAISuggest').innerHTML=sug.map(s=>`<button class="vt-chip" onclick="widgetAsk('${s.replace(/'/g,'')}')">${s}</button>`).join('');
  document.getElementById('widgetAIModal').classList.add('show');
  setTimeout(()=>document.getElementById('widgetAIInput').focus(),60);
}
function closeWidgetAI(){document.getElementById('widgetAIModal').classList.remove('show');}
function widgetAsk(q){
  q=q||document.getElementById('widgetAIInput').value.trim(); if(!q)return;
  document.getElementById('widgetAIAnswer').innerHTML='<span style="color:var(--muted)">Analyzing this chart…</span>';
  setTimeout(()=>{document.getElementById('widgetAIAnswer').innerHTML=explainChart(WIDGET.metric,WIDGET.dim,q);},250);
}
function explainChart(metric,dim,q){
  const d=STATE.cleanData; if(!d)return 'No data loaded.';
  const ql=q.toLowerCase();
  const timeCol=d.columns.find(c=>d.types[c]==='date')||d.columns.find(c=>/month|date|day|week|quarter|year|period|time/i.test(c))||dim;
  const ser=aggregate(d,timeCol,metric), v=ser.values;
  const first=v[0],last=v[v.length-1], pct=first?((last-first)/first*100):0;
  const {slope}=linreg(v);
  // steepest period-over-period move
  let si=1,sd=0; for(let i=1;i<v.length;i++){const dd=v[i]-v[i-1]; if(Math.abs(dd)>Math.abs(sd)){sd=dd;si=i;}}
  // segment contribution (first vs last period) over a non-time dimension
  const segCol=d.columns.find(c=>d.types[c]!=='num'&&c!==timeCol)||dim;
  const sdg=segDeltas(d,segCol,timeCol,metric);
  const worst=sdg.deltas[sdg.deltas.length-1]||{seg:'—',delta:0};
  const best=sdg.deltas[0]||{seg:'—',delta:0};
  // strongest driver
  const drivers=d.columns.filter(c=>d.types[c]==='num'&&c!==metric).map(c=>({c,r:pearson(d,c,metric)})).sort((a,b)=>Math.abs(b.r)-Math.abs(a.r));
  const drv=drivers[0];
  const meta=`<div class="meta" style="color:var(--muted2);font-size:11px;margin-top:10px;font-family:var(--mono)">computed from ${d.rows.length.toLocaleString()} rows · metric ${metric}</div>`;

  if(/why|fall|drop|declin|down|decreas|rise|ris|grow|increas|driv|cause|explain/.test(ql)){
    const dir=pct>=0?'risen':'fallen';
    const mover=pct>=0?best:worst;
    let body=`<b>${prettify(metric)}</b> has ${dir} <b class="${pct>=0?'up':'down'}">${pct>=0?'+':''}${pct.toFixed(1)}%</b> from ${ser.labels[0]} (${fmt(first)}) to ${ser.labels[ser.labels.length-1]} (${fmt(last)}). `;
    body+=`The sharpest single move was in <b>${ser.labels[si]}</b> (<b class="${sd>=0?'up':'down'}">${sd>=0?'+':''}${fmt(sd)}</b>). `;
    body+=`By <b>${prettify(segCol)}</b>, the biggest ${pct>=0?'contributor':'drag'} was <b>${mover.seg}</b> (${mover.delta>=0?'+':''}${fmt(mover.delta)}). `;
    if(drv&&Math.abs(drv.r)>=0.3) body+=`It tracks most closely with <b>${prettify(drv.c)}</b> (r=${drv.r.toFixed(2)})${drv.r<0?` — inverse, so a rise there pulls ${prettify(metric)} down`:''}.`;
    return body+meta;
  }
  if(/highest|top|best|most|lowest|worst|least|bottom/.test(ql)){
    const agg=aggregate(d,dim,metric), mi=agg.values.indexOf(Math.max(...agg.values)), lo=agg.values.indexOf(Math.min(...agg.values));
    const hi=/low|worst|least|bottom/.test(ql);
    const idx=hi?lo:mi;
    return `<b>${agg.labels[idx]}</b> is the ${hi?'lowest':'highest'} ${prettify(dim)} for ${prettify(metric)} at <b>${fmt(agg.values[idx])}</b>.`+meta;
  }
  if(/summar|overview/.test(ql)){
    const agg=aggregate(d,dim,metric), mi=agg.values.indexOf(Math.max(...agg.values));
    return `This chart shows <b>${prettify(metric)}</b> across ${agg.labels.length} ${prettify(dim)} values, totalling <b>${fmt(v.reduce((a,b)=>a+b,0))}</b>. It is trending <b class="${pct>=0?'up':'down'}">${pct>=0?'+':''}${pct.toFixed(1)}%</b>; ${agg.labels[mi]} leads at ${fmt(agg.values[mi])}.`+meta;
  }
  // fall back to the grounded query engine, scoped to this metric
  const r=queryData(d,ql); return r.html+meta;
}
