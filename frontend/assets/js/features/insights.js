/* ============================ AI ANALYSIS (root cause · correlation · trend · recommendations) ============================ */
function linreg(vals){const n=vals.length,xs=vals.map((_,i)=>i);const sx=cfoSum(xs),sy=cfoSum(vals),sxy=xs.reduce((a,x,i)=>a+x*vals[i],0),sxx=xs.reduce((a,x)=>a+x*x,0);const slope=(n*sxy-sx*sy)/((n*sxx-sx*sx)||1);return {slope,intercept:(sy-slope*sx)/n};}
function corrStrength(r){const a=Math.abs(r);return a>=.7?'strong':a>=.4?'moderate':a>=.2?'weak':'negligible';}
function corrPairs(d,numCols){const out=[];for(let i=0;i<numCols.length;i++)for(let j=i+1;j<numCols.length;j++){out.push({a:numCols[i],b:numCols[j],r:pearson(d,numCols[i],numCols[j])});}return out.sort((x,y)=>Math.abs(y.r)-Math.abs(x.r));}
function segDeltas(d,segCol,timeCol,metric){
  const ser=aggregate(d,timeCol,metric); const firstP=String(ser.labels[0]), lastP=String(ser.labels[ser.labels.length-1]);
  const ti=d.columns.indexOf(timeCol), si=d.columns.indexOf(segCol), mi=d.columns.indexOf(metric), segs={};
  d.rows.forEach(r=>{const s=r[si]; segs[s]=segs[s]||{first:0,last:0}; const t=String(r[ti]); const v=parseFloat(r[mi])||0; if(t===firstP)segs[s].first+=v; if(t===lastP)segs[s].last+=v;});
  return {firstP,lastP,deltas:Object.entries(segs).map(([s,o])=>({seg:s,delta:o.last-o.first})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))};
}
function insCtx(){
  const d=STATE.cleanData;
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const catCols=d.columns.filter(c=>d.types[c]!=='num');
  const metric=cfoPick(d,['revenue','sales','amount','income','value','price'],true)||numCols[0];
  const timeCol=d.columns.find(c=>d.types[c]==='date')||catCols.find(c=>/month|date|day|week|quarter|year|period|time/i.test(c))||catCols[0]||d.columns[0];
  const segCol=catCols.find(c=>c!==timeCol)||timeCol;
  const churn=cfoPick(d,['churn','attrition','cancel'],true);
  return {d,numCols,catCols,metric,timeCol,segCol,churn};
}
function initInsights(){
  const has=!!STATE.cleanData;
  document.getElementById('insEmpty').classList.toggle('hidden',has);
  document.getElementById('insContent').classList.toggle('hidden',!has);
  if(has)generateInsights();
}
function generateInsights(){
  if(!STATE.cleanData)return;
  const c=insCtx();
  if(!c.metric){document.getElementById('insRoot').innerHTML='<p style="color:var(--muted)">No numeric metric to analyse — import data with at least one measure.</p>';return;}
  document.getElementById('insRoot').innerHTML=genRootCause(c);
  document.getElementById('insCorr').innerHTML=genCorrelation(c);
  document.getElementById('insTrend').innerHTML=genTrend(c);
  document.getElementById('insRec').innerHTML=genRecommendations(c);
  document.getElementById('insSub').textContent='From '+c.d.rows.length.toLocaleString()+' records · '+engineLabel();
}
function genTrend({d,metric,timeCol}){
  const ser=aggregate(d,timeCol,metric), v=ser.values, n=v.length, first=v[0], last=v[n-1];
  const pct=first?((last-first)/first*100):0, {slope}=linreg(v);
  const maxI=v.indexOf(Math.max(...v)), minI=v.indexOf(Math.min(...v));
  const mean=cfoSum(v)/n, std=Math.sqrt(cfoSum(v.map(x=>(x-mean)**2))/n), cv=mean?std/mean*100:0;
  const vol=cv<10?'low':cv<25?'moderate':'high';
  return `<p><b>${prettify(metric)}</b> moved from <b>${fmt(first)}</b> (${ser.labels[0]}) to <b>${fmt(last)}</b> (${ser.labels[n-1]}) over ${n} periods — a <b class="${pct>=0?'up':'down'}">${pct>=0?'+':''}${pct.toFixed(1)}%</b> change, averaging <b>${slope>=0?'+':''}${fmt(slope)}</b>/period.</p>
  <p>It peaked in <b>${ser.labels[maxI]}</b> (${fmt(v[maxI])}) and bottomed in <b>${ser.labels[minI]}</b> (${fmt(v[minI])}). Volatility is <b>${vol}</b> (CV ${cv.toFixed(0)}%), so the ${pct>=0?'upward':'downward'} trend is ${vol==='low'?'steady and reliable':vol==='high'?'erratic — treat with caution':'fairly consistent'}.</p>`;
}
function genCorrelation({d,numCols}){
  if(numCols.length<2)return '<p style="color:var(--muted)">Need at least two numeric columns to compute correlations.</p>';
  const pairs=corrPairs(d,numCols).slice(0,6);
  const rows=pairs.map(p=>{const s=corrStrength(p.r),col=Math.abs(p.r)>=.7?'var(--accent)':Math.abs(p.r)>=.4?'var(--brand)':'var(--muted2)';
    return `<div class="ins-corr"><span class="cc">${prettify(p.a)} ↔ ${prettify(p.b)}</span><span class="cbar"><i style="width:${(Math.abs(p.r)*100).toFixed(0)}%;background:${col}"></i></span><span class="cv mono" style="color:${col}">${p.r>=0?'+':''}${p.r.toFixed(2)} · ${s}</span></div>`;}).join('');
  const top=pairs[0];
  const note=`Strongest link: <b>${prettify(top.a)} ↔ ${prettify(top.b)}</b> (r=${top.r.toFixed(2)}, ${corrStrength(top.r)} ${top.r>=0?'positive':'negative'}). `+
    (pairs.some(p=>p.r<-0.4)?`Note the inverse relationships (negative r) — one rises as the other falls.`:`Measures largely move together, pointing to shared underlying drivers.`);
  return `<div style="margin-bottom:12px">${rows}</div><p>${note}</p>`;
}
function genRootCause({d,metric,timeCol,segCol,numCols}){
  const sd=segDeltas(d,segCol,timeCol,metric);
  const ser=aggregate(d,timeCol,metric), totChange=ser.values[ser.values.length-1]-ser.values[0];
  const top=sd.deltas[0]||{seg:'—',delta:0};
  const share=totChange?(top.delta/totChange*100):NaN;
  const drivers=numCols.filter(x=>x!==metric).map(x=>({c:x,r:pearson(d,x,metric)})).sort((a,b)=>Math.abs(b.r)-Math.abs(a.r));
  const drv=drivers[0];
  let html=`<p>Between <b>${sd.firstP}</b> and <b>${sd.lastP}</b>, ${prettify(metric)} changed by <b class="${totChange>=0?'up':'down'}">${totChange>=0?'+':''}${fmt(totChange)}</b>. The largest contributor is <b>${top.seg}</b> (${prettify(segCol)}), which moved <b class="${top.delta>=0?'up':'down'}">${top.delta>=0?'+':''}${fmt(top.delta)}</b>${isFinite(share)?` — about <b>${Math.abs(share).toFixed(0)}%</b> of the total swing`:''}.</p>`;
  if(drv&&Math.abs(drv.r)>=0.3) html+=`<p>The movement tracks most closely with <b>${prettify(drv.c)}</b> (r=${drv.r.toFixed(2)}, ${corrStrength(drv.r)}), making it a likely lever${drv.r<0?` — it's inverse, so reducing it lifts ${prettify(metric)}`:''}.</p>`;
  const others=sd.deltas.slice(1,3).filter(o=>Math.abs(o.delta)>0).map(o=>`${o.seg} (${o.delta>=0?'+':''}${fmt(o.delta)})`).join(', ');
  if(others)html+=`<p style="color:var(--muted);font-size:12.5px;margin-top:8px">Secondary movers: ${others}.</p>`;
  return html;
}
function genRecommendations({d,metric,timeCol,segCol,numCols,churn}){
  const seg=aggregate(d,segCol,metric);
  const maxI=seg.values.indexOf(Math.max(...seg.values)), minI=seg.values.indexOf(Math.min(...seg.values));
  const recs=[];
  recs.push(`<b>Double down on ${seg.labels[maxI]}.</b> It leads ${prettify(segCol)} at ${fmt(seg.values[maxI])} — protect it and replicate its playbook.`);
  if(minI!==maxI) recs.push(`<b>Fix ${seg.labels[minI]}.</b> It trails at ${fmt(seg.values[minI])} (${(seg.values[minI]/seg.values[maxI]*100).toFixed(0)}% of the leader) — the biggest upside if closed.`);
  const drivers=numCols.filter(x=>x!==metric).map(x=>({c:x,r:pearson(d,x,metric)})).sort((a,b)=>Math.abs(b.r)-Math.abs(a.r));
  if(drivers[0]&&Math.abs(drivers[0].r)>=.4){const dv=drivers[0];recs.push(`<b>Pull the ${prettify(dv.c)} lever.</b> It correlates ${dv.r.toFixed(2)} with ${prettify(metric)} — a 10% ${dv.r>=0?'increase':'decrease'} is associated with ≈${Math.abs(dv.r*10).toFixed(0)}% higher ${prettify(metric)} (model it in What-If).`);}
  if(churn){const a=avgPerPeriod(d,timeCol,churn);const {slope}=linreg(a.vals);if(slope>0)recs.push(`<b>Act on rising ${prettify(churn)}.</b> It is trending up (+${slope.toFixed(2)}/period) — launch a retention play before it compounds.`);}
  const ser=aggregate(d,timeCol,metric), mean=cfoSum(ser.values)/ser.values.length, std=Math.sqrt(cfoSum(ser.values.map(v=>(v-mean)**2))/ser.values.length);
  if(mean&&std/mean>0.25) recs.push(`<b>Stabilise volatility.</b> ${prettify(metric)} swings ${(std/mean*100).toFixed(0)}% around its mean — investigate the anomaly periods on the CFO dashboard.`);
  return '<ol style="margin:0;padding-left:18px;line-height:1.9">'+recs.map(r=>`<li>${r}</li>`).join('')+'</ol>';
}
function askInsights(){
  const q=(document.getElementById('barIns').value||'').trim(); if(!q)return;
  if(!STATE.cleanData){barAnswer('ansIns','Import data first to generate analysis.');return;}
  const ql=q.toLowerCase(), c=insCtx();
  if(/root cause|why|driver|caused|cause/.test(ql)) barAnswer('ansIns',genRootCause(c));
  else if(/correlat|relationship|related|associat/.test(ql)) barAnswer('ansIns',genCorrelation(c));
  else if(/trend|over time|trajector|growth/.test(ql)) barAnswer('ansIns',genTrend(c));
  else if(/recommend|should|action|advice|next step|do about/.test(ql)) barAnswer('ansIns',genRecommendations(c));
  else { const r=queryData(STATE.cleanData, ql); barAnswer('ansIns', r.html); }
  document.getElementById('barIns').value='';
}
