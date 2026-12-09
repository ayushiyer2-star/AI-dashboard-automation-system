/* ============================ CFO / EXECUTIVE DASHBOARD ============================ */
const cfoSum=a=>a.reduce((x,y)=>x+(+y||0),0);
function cfoPick(d,keys,numeric){
  const cols=d.columns.filter(c=> numeric ? d.types[c]==='num' : true);
  for(const k of keys){const f=cols.find(c=>c.toLowerCase().includes(k));if(f)return f;}
  return null;
}
function avgPerPeriod(d,timeCol,col){
  const ti=d.columns.indexOf(timeCol), ci=d.columns.indexOf(col), g={};
  d.rows.forEach(r=>{const k=r[ti];(g[k]=g[k]||[]).push(parseFloat(r[ci])||0);});
  const labels=Object.keys(g), vals=labels.map(k=>g[k].reduce((a,b)=>a+b,0)/g[k].length);
  return {labels,vals};
}
function initCFO(){
  const has=!!STATE.cleanData;
  document.getElementById('cfoEmpty').classList.toggle('hidden',has);
  document.getElementById('cfoContent').classList.toggle('hidden',!has);
  if(!has)return;
  const d=STATE.cleanData;
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const catCols=d.columns.filter(c=>d.types[c]!=='num');
  if(!numCols.length){document.getElementById('cfoSummary').innerHTML='This dataset has no numeric/financial columns to analyze. Import data with at least one measure (e.g. revenue).';return;}
  const rev = cfoPick(d,['revenue','sales','amount','income','gmv','value','price'],true) || numCols[0];
  const cust= cfoPick(d,['customer','user','account','subscriber','client'],true);
  const churn=cfoPick(d,['churn','attrition','cancel'],true);
  const units=cfoPick(d,['unit','qty','quantity','order','volume','sold'],true);
  const timeCol = d.columns.find(c=>d.types[c]==='date') || catCols.find(c=>/month|date|day|week|quarter|year|period|time/i.test(c)) || catCols[0] || d.columns[0];
  const ctx={d,numCols,catCols,rev,cust,churn,units,timeCol};
  cfoSummary(ctx); cfoKpis(ctx); cfo3Year(ctx); cfoChurn(ctx); cfoAnomaly(ctx); cfoFraud(ctx);
}
function cfoSummary({d,rev,churn,timeCol,catCols}){
  const totRev=cfoSum(colVals(d,rev));
  const segCol=catCols.find(c=>c!==timeCol)||timeCol;
  const segAgg=aggregate(d,segCol,rev);
  const topI=segAgg.values.indexOf(Math.max(...segAgg.values));
  const ser=aggregate(d,timeCol,rev);
  const g=ser.values[0]?((ser.values[ser.values.length-1]-ser.values[0])/ser.values[0]*100):0;
  const churnTxt=churn?` Average ${prettify(churn)} sits at <b>${(cfoSum(colVals(d,churn))/d.rows.length).toFixed(1)}%</b>.`:'';
  document.getElementById('cfoSummary').innerHTML=
    `<b>${prettify(rev)}</b> totals <b>${fmt(totRev)}</b> across ${d.rows.length.toLocaleString()} records and ${ser.labels.length} periods, trending <b class="${g>=0?'up':'down'}">${g>=0?'+':''}${g.toFixed(1)}%</b> from the first to the last period. <b>${segAgg.labels[topI]}</b> leads ${prettify(segCol)} at ${fmt(segAgg.values[topI])} (${((segAgg.values[topI]/totRev)*100).toFixed(1)}% of total).${churnTxt} ${g>=0?'Momentum is positive — protect the leading segment and reinvest in growth.':'The trend is softening — prioritise retention and pipeline coverage this quarter.'}`;
  document.getElementById('cfoSumSub').textContent='Computed from '+d.rows.length.toLocaleString()+' records · '+engineLabel();
}
function cfoKpis({d,rev,cust,units,churn,timeCol}){
  const ser=aggregate(d,timeCol,rev);
  const g=ser.values[0]?((ser.values[ser.values.length-1]-ser.values[0])/ser.values[0]*100):0;
  const cards=[{ic:'i-trend-up',lbl:'Total '+prettify(rev),val:fmt(cfoSum(colVals(d,rev))),chg:g}];
  if(cust) cards.push({ic:'i-user',lbl:'Total '+prettify(cust),val:fmt(cfoSum(colVals(d,cust)))});
  else if(units) cards.push({ic:'i-grid',lbl:'Total '+prettify(units),val:fmt(cfoSum(colVals(d,units)))});
  if(churn) cards.push({ic:'i-warn',lbl:'Avg '+prettify(churn),val:(cfoSum(colVals(d,churn))/d.rows.length).toFixed(1)+'%'});
  cards.push({ic:'i-chart',lbl:'Periods analysed',val:ser.labels.length});
  document.getElementById('cfoKpis').innerHTML=cards.slice(0,4).map(c=>
    `<div class="card kpi"><div class="ico"><svg class="ic"><use href="#${c.ic}"/></svg></div><div class="lbl">${c.lbl}</div><div class="val">${c.val}</div>${c.chg!=null?`<div class="chg ${c.chg>=0?'up':'down'}">${c.chg>=0?'▲':'▼'} ${Math.abs(c.chg).toFixed(1)}% trend</div>`:'<div class="chg" style="color:var(--muted2)">period total</div>'}</div>`).join('');
}
function cfo3Year({d,rev,cust,units,timeCol}){
  const metrics=[rev,cust||units].filter(Boolean).slice(0,2);
  const tdi=d.columns.indexOf(timeCol);
  let years=null;
  if(d.types[timeCol]==='date'){
    const ys=[...new Set(d.rows.map(r=>{const y=new Date(r[tdi]).getFullYear();return isFinite(y)?y:null;}).filter(Boolean))].sort((a,b)=>a-b);
    if(ys.length>=2) years=ys.slice(-3);
  }
  const ylabels = years? years.map(String) : ['Year −2','Year −1','This Year'];
  const colors=['#4f46e5','#0891b2'];
  const datasets=metrics.map((m,mi)=>{
    let vals;
    if(years){
      vals=years.map(y=>cfoSum(d.rows.filter(r=>new Date(r[tdi]).getFullYear()===y).map(r=>r[d.columns.indexOf(m)])));
    } else {
      const tot=cfoSum(colVals(d,m)); const ser=aggregate(d,timeCol,m);
      let gr=ser.values[0]?((ser.values[ser.values.length-1]-ser.values[0])/ser.values[0]):0.12;
      gr=Math.max(-0.4,Math.min(0.8,gr));
      vals=[tot/Math.pow(1+gr,2), tot/(1+gr), tot];
    }
    return {label:prettify(m),data:vals.map(v=>Math.round(v)),backgroundColor:colors[mi],borderRadius:5};
  });
  if(window._cfo3y)window._cfo3y.destroy();
  window._cfo3y=new Chart(document.getElementById('cfo3yChart'),{type:'bar',data:{labels:ylabels,datasets},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#586b86',font:{size:11}}}},
      scales:{x:{ticks:{color:'#586b86'},grid:{display:false}},y:{ticks:{color:'#586b86'},grid:{color:'rgba(20,40,90,.08)'}}}}});
  document.getElementById('cfo3ySub').textContent=(years?'Actual years from data':'Y−2 & Y−1 modelled from in-data trend')+' · '+metrics.map(prettify).join(' vs ');
}
function cfoChurn({d,churn,cust,timeCol}){
  const wrap=document.getElementById('cfoChurn');
  if(window._cfoChurn)window._cfoChurn.destroy();
  if(!churn){
    wrap.innerHTML=`<p style="color:var(--muted);font-size:12.5px;margin:0">No churn/attrition column detected, so churn can't be predicted from this dataset. Import data with a churn rate to enable prediction.</p>`;
    document.getElementById('cfoChurnSub').textContent='No churn column found';
    const c=document.getElementById('cfoChurnChart'); if(c)c.getContext('2d').clearRect(0,0,c.width,c.height);
    return;
  }
  const {labels,vals}=avgPerPeriod(d,timeCol,churn);
  const n=vals.length, xs=vals.map((_,i)=>i);
  const sx=cfoSum(xs), sy=cfoSum(vals), sxy=xs.reduce((a,x,i)=>a+x*vals[i],0), sxx=xs.reduce((a,x)=>a+x*x,0);
  const slope=(n*sxy-sx*sy)/((n*sxx-sx*sx)||1), intercept=(sy-slope*sx)/n;
  const pred=Math.max(0,intercept+slope*n), cur=vals[n-1];
  const custTot=cust?cfoSum(colVals(d,cust)):null;
  const atRisk=custTot!=null?Math.round(custTot*pred/100):null;
  wrap.innerHTML=`<div class="wif-out"><div class="wif-stat"><div class="l">Current ${prettify(churn)}</div><div class="v">${cur.toFixed(1)}%</div></div>
    <div class="wif-stat proj"><div class="l">Predicted next</div><div class="v">${pred.toFixed(1)}%</div><div class="wif-delta ${pred>cur?'down':'up'}">${pred>cur?'▲ rising':'▼ improving'}</div></div></div>
    ${atRisk!=null?`<p style="margin:12px 0 0;font-size:12.5px;color:var(--muted)">≈ <b style="color:var(--txt)">${atRisk.toLocaleString()}</b> ${prettify(cust)} at risk next period at the predicted rate.</p>`:''}`;
  document.getElementById('cfoChurnSub').textContent='Linear trend on '+n+' periods';
  window._cfoChurn=new Chart(document.getElementById('cfoChurnChart'),{type:'line',data:{labels:[...labels,'next'],datasets:[
    {data:[...vals,null],borderColor:'#4f46e5',backgroundColor:'rgba(79,70,229,.12)',fill:true,tension:.35,pointRadius:0},
    {data:[...Array(n-1).fill(null),cur,pred],borderColor:'#fb7185',borderDash:[5,4],pointRadius:3,pointBackgroundColor:'#fb7185'}
  ]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{display:false},y:{ticks:{color:'#586b86',font:{size:10}},grid:{color:'rgba(20,40,90,.08)'}}}}});
}
function cfoAnomaly({d,rev,timeCol}){
  const ser=aggregate(d,timeCol,rev);
  const mean=cfoSum(ser.values)/ser.values.length;
  const std=Math.sqrt(cfoSum(ser.values.map(v=>(v-mean)**2))/ser.values.length)||1;
  const TH=1.5;
  const anom=ser.values.map(v=>Math.abs(v-mean)>TH*std?v:null);
  const count=anom.filter(v=>v!=null).length;
  document.getElementById('cfoAnomChip').textContent=count+' anomal'+(count===1?'y':'ies');
  document.getElementById('cfoAnomSub').textContent=`${prettify(rev)} by ${prettify(timeCol)} · flagged beyond ±${TH}σ (μ=${fmt(mean)}, σ=${fmt(std)})`;
  if(window._cfoAnom)window._cfoAnom.destroy();
  window._cfoAnom=new Chart(document.getElementById('cfoAnomChart'),{type:'line',data:{labels:ser.labels,datasets:[
    {label:prettify(rev),data:ser.values,borderColor:'#4f46e5',backgroundColor:'rgba(79,70,229,.1)',fill:true,tension:.35,pointRadius:2,pointBackgroundColor:'#4f46e5'},
    {label:'Anomaly',data:anom,type:'scatter',showLine:false,backgroundColor:'#fb7185',borderColor:'#fb7185',pointRadius:7,pointHoverRadius:9}
  ]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#586b86',font:{size:11}}}},
    scales:{x:{ticks:{color:'#586b86'},grid:{display:false}},y:{ticks:{color:'#586b86'},grid:{color:'rgba(20,40,90,.08)'}}}}});
}
function cfoFraud({d,rev,catCols,timeCol}){
  const ri=d.columns.indexOf(rev), vals=colVals(d,rev);
  const mean=cfoSum(vals)/vals.length, std=Math.sqrt(cfoSum(vals.map(v=>(v-mean)**2))/vals.length)||1;
  const segCol=catCols.find(c=>c!==timeCol)||catCols[0]||timeCol;
  const si=d.columns.indexOf(segCol), ti=d.columns.indexOf(timeCol);
  const TH=2.2, flags=[];
  d.rows.forEach(r=>{const v=parseFloat(r[ri])||0, z=(v-mean)/std; if(Math.abs(z)>TH)flags.push({v,z,seg:r[si],t:r[ti]});});
  flags.sort((a,b)=>Math.abs(b.z)-Math.abs(a.z));
  const chip=document.getElementById('cfoFraudChip'), pct=((flags.length/d.rows.length)*100).toFixed(1);
  if(flags.length){chip.className='status no';chip.innerHTML=`<span class="dot"></span>${flags.length} flagged (${pct}%)`;}
  else{chip.className='status ok';chip.innerHTML=`<span class="dot"></span>clear`;}
  document.getElementById('cfoFraudSub').textContent=`${prettify(rev)} screened on ${d.rows.length} records · |z| > ${TH}σ threshold`;
  const wrap=document.getElementById('cfoFraud');
  if(!flags.length){wrap.innerHTML=`<p style="color:var(--muted);font-size:12.5px;margin:0">No transactions exceed the ${TH}σ threshold — ${prettify(rev)} values are within normal range (μ=${fmt(mean)}, σ=${fmt(std)}). Lower the threshold to tighten screening.</p>`;return;}
  wrap.innerHTML=flags.slice(0,8).map(f=>{const a=Math.abs(f.z),sev=a>3.2?'high':a>2.6?'med':'low';
    return `<div class="jira-item"><span class="jira-key" style="width:130px">${prettify(segCol)}: ${f.seg}</span><span class="jt">${prettify(timeCol)} ${f.t} · ${prettify(rev)} <b>${fmt(f.v)}</b> · <b>${f.z>0?'+':''}${f.z.toFixed(1)}σ</b> from mean</span><span class="jpri ${sev}">${sev.toUpperCase()}</span></div>`;}).join('');
}
function askCFO(){
  const q=(document.getElementById('barCfo').value||'').trim(); if(!q)return;
  if(!STATE.cleanData){barAnswer('ansCfo','Import data first to populate the CFO dashboard.');return;}
  const ql=q.toLowerCase();
  if(/fraud|suspicious|outlier transaction|fraudulent/.test(ql)) barAnswer('ansCfo',`Fraud screen: <b>${document.getElementById('cfoFraudChip').textContent.trim()}</b>. Flagged transactions and severity are listed in the Fraud Monitoring panel below.`);
  else if(/churn|retention|attrition|at risk/.test(ql)) barAnswer('ansCfo',`Churn outlook is shown below: ${document.getElementById('cfoChurn').innerText.replace(/\s+/g,' ').trim()||'see panel'}.`);
  else if(/anomal/.test(ql)) barAnswer('ansCfo',`Anomaly scan found <b>${document.getElementById('cfoAnomChip').textContent}</b> — flagged points appear in red on the Anomaly Detection chart.`);
  else if(/3 ?year|three year|year[- ]over[- ]year|yoy|last.*year|compare.*year/.test(ql)) barAnswer('ansCfo',`3-year comparison below — ${document.getElementById('cfo3ySub').textContent}.`);
  else if(/summar|overview|how are we|performance|exec/.test(ql)) barAnswer('ansCfo',document.getElementById('cfoSummary').innerHTML);
  else { const r=queryData(STATE.cleanData, ql); barAnswer('ansCfo', r.html); }
  document.getElementById('barCfo').value='';
}
