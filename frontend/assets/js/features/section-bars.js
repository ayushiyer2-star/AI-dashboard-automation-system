/* ============================ AI PROMPT BARS (per-section) ============================ */
function barAnswer(ansId, html){
  const el=document.getElementById(ansId); if(!el)return;
  el.innerHTML=`<button class="ai-close" onclick="this.parentElement.classList.remove('show')">×</button>
    <div class="ai-row"><div class="ai-ava"><svg class="ic sm"><use href="#i-ai"/></svg></div><div style="flex:1"><div style="line-height:1.6">${html}</div>
    <div class="meta" style="margin-top:8px"><span>${engineLabel()}</span><span>data-grounded</span></div></div></div>`;
  el.classList.add('show');
}

/* ---- Home: build a dashboard from a prompt (uses your existing imported data) ---- */
function buildFromPrompt(){
  const q=(document.getElementById('homeBar').value||'').trim(); if(!q)return;
  if(!STATE.cleanData){
    if(STORE.datasets.length){const ds=STORE.datasets[0];STATE.cleanData={columns:ds.columns,rows:ds.rows,types:ds.types};STATE.datasetId=ds.id;STATE.datasetName=ds.name;STATE.source=ds.source;}
    else { barAnswer('ansHome','No data yet — import a file or connect a database first, then describe your dashboard.'); openWizard(); return; }
  }
  const d=STATE.cleanData, ql=q.toLowerCase();
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const catCols=d.columns.filter(c=>d.types[c]!=='num');
  const synonyms={bar:'bar','horizontal bar':'hbar','horizontal':'hbar','hbar':'hbar',line:'line',trend:'line','stepped':'stepline',step:'stepline',area:'area',pie:'pie',donut:'doughnut',doughnut:'doughnut',radar:'radar',scatter:'scatter',polar:'polarArea',bubble:'bubble'};
  let charts=[];
  Object.keys(synonyms).forEach(k=>{ if(new RegExp('\\b'+k.replace(/ /g,'\\s+')+'\\b').test(ql) && !charts.includes(synonyms[k])) charts.push(synonyms[k]); });
  if(charts.includes('hbar')) charts=charts.filter(c=>c!=='bar');         // specific variant wins
  if(charts.includes('stepline')) charts=charts.filter(c=>c!=='line');
  if(!charts.length) charts=['bar','line','pie'];
  const metric=detectMetric(d,ql,numCols)||numCols[0];
  const group =detectGroup(d,ql,catCols)||catCols[0];
  if(!metric){ barAnswer('ansHome','Your dataset has no numeric column to chart. Import data with at least one measure.'); return; }
  STATE.selectedCharts=charts;
  STATE.map={x:group,y:metric,g:'(none)'};
  let nm=q.replace(/^(make|create|build|show|give me|generate|design)\s+(me\s+)?(a\s+)?/i,'').trim();
  nm=nm?nm.charAt(0).toUpperCase()+nm.slice(1):'AI Dashboard';
  STATE.dashboard={name: nm.length>46?nm.slice(0,46)+'…':nm};
  nav('dashboard'); renderDashboard(); storeDashboard();
  document.getElementById('homeBar').value='';
  toast('Dashboard built from your prompt');
}

/* ---- Predictive ---- */
function setPredModelByKey(k){const btns=document.querySelectorAll('#view-predictive .pill-toggle button');const i={linear:0,holt:1,ai:2}[k];if(btns[i])setPredModel(btns[i],k);}
function askPredictiveBar(){
  const q=(document.getElementById('barPredictive').value||'').trim(); if(!q)return;
  if(!STATE.cleanData){barAnswer('ansPredictive','Import a dataset first to forecast.');return;}
  const d=STATE.cleanData, ql=q.toLowerCase();
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const metric=detectMetric(d,ql,numCols);
  const ms=document.getElementById('predMetric'); if(metric && [...ms.options].some(o=>o.value===metric)) ms.value=metric;
  const m=ql.match(/(\d+)\s*(period|month|week|day|quarter|year)?/);
  let hz=null;
  if(m){const n=+m[1]; hz=(n>=10?'12':n>=5?'6':'3');}
  else if(/year|annual/.test(ql))hz='12'; else if(/half/.test(ql))hz='6'; else if(/quarter/.test(ql))hz='3';
  if(hz)document.getElementById('predHorizon').value=hz;
  if(/holt/.test(ql))setPredModelByKey('holt'); else if(/\bai\b|claude|neural/.test(ql))setPredModelByKey('ai'); else if(/linear/.test(ql))setPredModelByKey('linear');
  runForecast();
  barAnswer('ansPredictive',`Forecasting <b>${prettify(ms.value)}</b> over the next <b>${document.getElementById('predHorizon').value}</b> periods (${STATE.pred?STATE.pred.model:'linear'} model). See the chart and AI insights below.`);
  document.getElementById('barPredictive').value='';
}

/* ---- Comparison ---- */
function askComparisonBar(){
  const q=(document.getElementById('barComparison').value||'').trim(); if(!q)return;
  if(STORE.datasets.length<2){barAnswer('ansComparison','Import at least two datasets to compare.');return;}
  const ql=q.toLowerCase();
  const aSel=document.getElementById('cmpA'), bSel=document.getElementById('cmpB');
  const named=STORE.datasets.filter(ds=>ql.includes(ds.name.toLowerCase())).map(ds=>ds.id);
  if(named[0])aSel.value=named[0]; if(named[1])bSel.value=named[1];
  if(typeof refreshCmpMetrics==='function')refreshCmpMetrics();
  const metricSel=document.getElementById('cmpMetric');
  [...metricSel.options].forEach(o=>{ if(ql.includes(o.value.toLowerCase())||ql.includes(prettify(o.value).toLowerCase())) metricSel.value=o.value; });
  runComparison();
  barAnswer('ansComparison',`Comparing <b>${aSel.options[aSel.selectedIndex].text}</b> vs <b>${bSel.options[bSel.selectedIndex].text}</b> on <b>${prettify(metricSel.value)}</b>. See the deltas and chart below.`);
  document.getElementById('barComparison').value='';
}

/* ---- What-If ---- */
function askWhatIfBar(){
  const q=(document.getElementById('barWhatif').value||'').trim(); if(!q)return;
  if(!STATE.cleanData){barAnswer('ansWhatif','Import a dataset first.');return;}
  const ql=q.toLowerCase();
  const numCols=STATE.cleanData.columns.filter(c=>STATE.cleanData.types[c]==='num');
  const target=document.getElementById('wifTarget').value;
  const levers=[...document.querySelectorAll('#wifLevers .wif-lever')];
  let applied=0;
  ql.split(/,|;|\band\b/).forEach(cl=>{
    const col=numCols.find(c=>cl.includes(c.toLowerCase())||cl.includes(prettify(c).toLowerCase()));
    const pm=cl.match(/(-?\d+)\s*%/); if(!col||!pm)return;
    let num=parseInt(pm[1]);
    if(/decrease|cut|reduce|drop|lower|down|less|fewer/.test(cl)) num=-Math.abs(num);
    const key=(col===target)?'__direct__':col;
    const L=levers.find(x=>x.dataset.driver===key);
    if(L){const s=L.querySelector('input');s.value=Math.max(-50,Math.min(100,num));updateLeverLabel(s);applied++;}
  });
  if(!applied){barAnswer('ansWhatif','Tell me a driver and a change, e.g. “increase units sold by 20% and reduce churn rate by 10%”.');return;}
  recomputeWIF();
  const proj=document.querySelector('#wifOut .wif-stat.proj .v');
  barAnswer('ansWhatif',`Applied <b>${applied}</b> driver change${applied>1?'s':''}. Projected <b>${prettify(target)}</b>: <b>${proj?proj.textContent:''}</b>. Sliders and contributions updated below.`);
  document.getElementById('barWhatif').value='';
}

/* ---- Jira: raise an insight as a ticket via prompt ---- */
function jiraRaise(){
  let q=(document.getElementById('barJira').value||'').trim(); if(!q)return;
  q=(q.replace(/^(raise|create|log|file|open|add)\b[:\s-]*/i,'').replace(/^(a\s+)?ticket\b[:\s-]*/i,'').trim())||q;
  const ql=q.toLowerCase(); let pri='med';
  if(/urgent|critical|high|asap|severe|blocker|p0|p1/.test(ql))pri='high';
  else if(/low|minor|nice to have|backlog|whenever|p3|p4/.test(ql))pri='low';
  const key='NEXUS-'+(217+Math.floor(Math.random()*60));
  JIRA.unshift([key, q.length>90?q.slice(0,90)+'…':q, pri]);
  renderJira();
  if(typeof jiraOut==='function')jiraOut(`<p>Raised <b>${key}</b> · priority <b>${pri.toUpperCase()}</b> via <code class="k">jira.create_issue</code>:</p><div class="jira-item"><span class="jira-key">${key}</span><span class="jt">${q}</span><span class="jpri ${pri}">${pri.toUpperCase()}</span></div>`);
  document.getElementById('barJira').value='';
  toast('Insight raised as Jira ticket '+key);
}
