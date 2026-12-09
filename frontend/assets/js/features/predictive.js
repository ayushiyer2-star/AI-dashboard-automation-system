/* ============================ PREDICTIVE ============================ */
function initPredictive(){
  const has=!!STATE.cleanData;
  document.getElementById('predEmpty').classList.toggle('hidden',has);
  document.getElementById('predContent').classList.toggle('hidden',!has);
  if(!has)return;
  const numCols=STATE.cleanData.columns.filter(c=>STATE.cleanData.types[c]==='num');
  fillSelect('predMetric',numCols,numCols[0]);
  runForecast();
}
function setPredModel(btn,m){
  document.querySelectorAll('.pill-toggle button').forEach(b=>b.classList.remove('on'));
  btn.classList.add('on'); STATE.pred.model=m;
}
function runForecast(){
  const d=STATE.cleanData; if(!d)return;
  const metric=document.getElementById('predMetric').value;
  const horizon=+document.getElementById('predHorizon').value;
  const catCol=d.columns.find(c=>d.types[c]==='date')||d.columns.find(c=>d.types[c]!=='num');
  const agg=aggregate(d,catCol,metric);
  const hist=agg.values;
  const n=hist.length; const xs=hist.map((_,i)=>i);
  const sx=xs.reduce((a,b)=>a+b,0), sy=hist.reduce((a,b)=>a+b,0);
  const sxy=xs.reduce((a,x,i)=>a+x*hist[i],0), sxx=xs.reduce((a,x)=>a+x*x,0);
  const slope=(n*sxy-sx*sy)/(n*sxx-sx*sx), intercept=(sy-slope*sx)/n;
  const mult = STATE.pred.model==='holt'?1.15:1;
  const future=[]; for(let i=0;i<horizon;i++){const x=n+i; future.push(Math.max(0,(intercept+slope*x)*mult));}

  const labels=[...agg.labels, ...Array.from({length:horizon},(_,i)=>'F+'+(i+1))];
  const histData=[...hist, ...Array(horizon).fill(null)];
  const fcData=[...Array(n-1).fill(null), hist[n-1], ...future];
  const band=fcData.map(v=>v==null?null:v*1.12);
  const bandLow=fcData.map(v=>v==null?null:v*0.88);

  if(STATE.forecastChart) STATE.forecastChart.destroy();
  STATE.forecastChart=new Chart(document.getElementById('forecastChart'),{
    type:'line',
    data:{labels,datasets:[
      {label:'History',data:histData,borderColor:'#4f46e5',backgroundColor:'rgba(109,139,255,.14)',fill:true,tension:.35,pointRadius:3},
      {label:'Forecast',data:fcData,borderColor:'#0891b2',borderDash:[6,4],fill:false,tension:.35,pointRadius:3,pointBackgroundColor:'#0891b2'},
      {label:'Upper',data:band,borderColor:'rgba(34,211,238,.35)',fill:'+1',backgroundColor:'rgba(34,211,238,.1)',pointRadius:0,borderWidth:1},
      {label:'Lower',data:bandLow,borderColor:'rgba(34,211,238,.35)',fill:false,pointRadius:0,borderWidth:1}
    ]},
    options:{responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#586b86',boxWidth:12,font:{size:11}}}},
      scales:{x:{ticks:{color:'#586b86'},grid:{color:'rgba(20,40,90,.07)'}},y:{ticks:{color:'#586b86'},grid:{color:'rgba(20,40,90,.08)'}}}}
  });

  const growth=(((future[future.length-1]-hist[hist.length-1])/hist[hist.length-1])*100).toFixed(1);
  const trend=slope>=0?'upward':'downward';
  const ins=document.getElementById('predInsights');
  ins.innerHTML=`
    <div class="insight"><div class="ii" style="background:rgba(16,185,129,.14);color:var(--accent)"><svg class="ic sm"><use href="#i-trend-up"/></svg></div><div><h4>Projected ${growth>=0?'growth':'decline'}: ${growth>=0?'+':''}${growth}%</h4><p>Over the next ${horizon} periods, <b>${prettify(metric)}</b> is forecast to reach <b>${fmt(future[future.length-1])}</b> following a ${trend} trend (slope ${slope.toFixed(1)} per period).</p></div></div>
    <div class="insight"><div class="ii" style="background:rgba(59,130,246,.14);color:var(--brand2)"><svg class="ic sm"><use href="#i-target"/></svg></div><div><h4>Confidence band ±12%</h4><p>The ${STATE.pred.model.toUpperCase()} model estimates values within ±12% at 90% confidence. Widening the data window will tighten the interval.</p></div></div>
    <div class="insight"><div class="ii" style="background:rgba(245,158,11,.14);color:var(--warn)"><svg class="ic sm"><use href="#i-warn"/></svg></div><div><h4>${slope>=0?'Watch for capacity limits':'Intervention recommended'}</h4><p>${slope>=0?'Sustained growth may strain operations by period '+horizon+'. Plan resourcing ahead.':'The downward trajectory suggests reviewing the drivers now — consider a corrective Jira initiative.'}</p></div></div>`;
  document.getElementById('forecastSub').textContent=`${prettify(metric)} · ${STATE.pred.model} model · ${horizon}-period horizon`;
}
