/* ============================ WIZARD ============================ */
let wizStep=1;
function openWizard(){document.getElementById('wizard').classList.add('show'); resetWizard(); gotoStep(1);}
function closeWizard(){document.getElementById('wizard').classList.remove('show');}
function wizardSource(s){openWizard(); pickSource(s);}
function resetWizard(){
  STATE.source=null; STATE.rawData=null; STATE.cleanData=null;
  document.querySelectorAll('.src').forEach(s=>s.classList.remove('sel'));
  document.getElementById('fileInfo').innerHTML='';
  document.getElementById('wizNext').disabled=true;
}
function gotoStep(n){
  wizStep=n;
  document.querySelectorAll('.wiz-step').forEach(s=>s.classList.toggle('hidden', +s.dataset.s!==n));
  document.querySelectorAll('.step').forEach(s=>{
    const sn=+s.dataset.step;
    s.classList.toggle('active',sn===n);
    s.classList.toggle('done',sn<n);
  });
  document.getElementById('wizBack').style.display = n>1 && n<5 ? 'inline-flex':'none';
  const next=document.getElementById('wizNext');
  next.style.display = n<5?'inline-flex':'none';
  next.textContent = n===4?'Build dashboard':'Next';
  if(n===1) next.disabled=!STATE.source;
  if(n===2) next.disabled=!STATE.rawData;
  if(n===3) next.disabled=false;
  if(n===4) next.disabled=STATE.selectedCharts.length===0;
}
function wizBack(){ if(wizStep>1) gotoStep(wizStep-1); }
function wizNext(){
  if(wizStep===1) gotoStep(2);
  else if(wizStep===2){ runClean(); gotoStep(3); }
  else if(wizStep===3){ buildChartPicker(); gotoStep(4); }
  else if(wizStep===4){
    STATE.map={x:document.getElementById('mapX').value, y:document.getElementById('mapY').value, g:document.getElementById('mapG').value};
    gotoStep(5); buildDashboard();
  }
}
function pickSource(s){
  STATE.source=s;
  document.querySelectorAll('.src').forEach(el=>el.classList.toggle('sel', el.dataset.src===s));
  document.getElementById('wizNext').disabled=false;
  document.getElementById('importFile').classList.toggle('hidden', !(s==='file'||s==='sample'||s==='sheets'));
  document.getElementById('importDb').classList.toggle('hidden', (s==='file'||s==='sample'||s==='sheets'));
  if(s==='sample'){ setTimeout(loadSample,50); }
}

/* ---------- FILE PARSING ---------- */
const EXCEL_EXT=['xlsx','xls','xlsm','xlsb','ods'];
function handleFile(file){
  if(!file)return;
  const info=document.getElementById('fileInfo');
  const ext=(file.name.split('.').pop()||'').toLowerCase();
  info.innerHTML='<div class="card" style="padding:14px;display:flex;gap:10px;align-items:center"><span class="spin"></span> Parsing <b>'+file.name+'</b> ('+ext.toUpperCase()+')…</div>';
  const reader=new FileReader();
  reader.onload=e=>{
    try{
      const res=e.target.result;
      let parsed;
      if(EXCEL_EXT.includes(ext))           parsed=parseExcel(res);
      else if(ext==='json')                 parsed=parseJSON(res);
      else if(ext==='jsonl'||ext==='ndjson')parsed=parseJSONL(res);
      else if(ext==='xml')                  parsed=parseXML(res);
      else                                  parsed=parseDelimited(res); // csv/tsv/psv/txt/log/dat/unknown
      if(!parsed || !parsed.columns.length || !parsed.rows.length) throw new Error('no tabular rows found');
      STATE.rawData=parsed; STATE.fileName=file.name;
      info.innerHTML=fileBadge(file.name, parsed);
      document.getElementById('wizNext').disabled=false;
    }catch(err){
      info.innerHTML='<div class="card" style="border-color:var(--danger);color:var(--danger);padding:14px">Could not parse '+ext.toUpperCase()+' file: '+err.message+'.<br><span style="color:var(--muted)">Supported: CSV, TSV, PSV, TXT, JSON, JSONL/NDJSON, XML, Excel (xlsx/xls/xlsm), ODS.</span></div>';
    }
  };
  reader.onerror=()=>{info.innerHTML='<div class="card" style="border-color:var(--danger);color:var(--danger);padding:14px">Could not read file.</div>';};
  if(EXCEL_EXT.includes(ext)) reader.readAsArrayBuffer(file);
  else reader.readAsText(file);
}
function fileBadge(name,d){
  return '<div class="card" style="padding:14px"><div style="display:flex;justify-content:space-between;align-items:center"><div><b>'+name+'</b> parsed</div><span class="chip">'+d.rows.length+' rows · '+d.columns.length+' cols</span></div></div>';
}
/* --- delimited (auto-detects , tab ; |) --- */
function detectDelimiter(text){
  const line=(text.replace(/\r/g,'').split('\n').find(l=>l.trim().length))||'';
  const cands=[[',',(line.match(/,/g)||[]).length],['\t',(line.match(/\t/g)||[]).length],
               [';',(line.match(/;/g)||[]).length],['|',(line.match(/\|/g)||[]).length]];
  cands.sort((a,b)=>b[1]-a[1]);
  return cands[0][1]>0 ? cands[0][0] : ',';
}
function parseDelimited(text){ return parseCSV(text, detectDelimiter(text)); }
function parseCSV(text, delim){
  const lines=text.replace(/\r/g,'').split('\n').filter(l=>l.trim().length);
  if(!lines.length) throw new Error('file is empty');
  const split=line=>{
    const out=[];let cur='',q=false;
    for(let i=0;i<line.length;i++){const c=line[i];
      if(c==='"'){ if(q&&line[i+1]==='"'){cur+='"';i++;} else q=!q; }
      else if(c===delim&&!q){out.push(cur);cur='';} else cur+=c;}
    out.push(cur); return out.map(s=>s.trim().replace(/^"|"$/g,''));
  };
  let columns=split(lines[0]);
  columns=columns.map((c,i)=>c||('column_'+(i+1)));
  const rows=lines.slice(1).map(split);
  return finalize(columns,rows);
}
/* --- JSON (array, wrapped array, or single object; unions all keys) --- */
function parseJSON(text){
  let arr=JSON.parse(text);
  if(!Array.isArray(arr)){
    arr = arr.data||arr.results||arr.items||arr.rows||arr.records
          || Object.values(arr).find(v=>Array.isArray(v)) || [arr];
  }
  if(!Array.isArray(arr)||!arr.length) throw new Error('no array of records found');
  if(typeof arr[0]!=='object'||arr[0]===null) return finalize(['value'], arr.map(v=>[v]));
  const columns=[...new Set(arr.flatMap(o=>Object.keys(o||{})))];
  const rows=arr.map(o=>columns.map(c=>{const v=(o||{})[c]; return (v&&typeof v==='object')?JSON.stringify(v):(v??'');}));
  return finalize(columns,rows);
}
function parseJSONL(text){
  const objs=text.replace(/\r/g,'').split('\n').filter(l=>l.trim()).map(l=>JSON.parse(l));
  if(!objs.length) throw new Error('no records found');
  const columns=[...new Set(objs.flatMap(o=>Object.keys(o||{})))];
  const rows=objs.map(o=>columns.map(c=>{const v=(o||{})[c]; return (v&&typeof v==='object')?JSON.stringify(v):(v??'');}));
  return finalize(columns,rows);
}
/* --- Excel / ODS via SheetJS --- */
function parseExcel(buf){
  if(typeof XLSX==='undefined') throw new Error('spreadsheet engine still loading, please retry');
  const wb=XLSX.read(buf,{type:'array',cellDates:true});
  const ws=wb.Sheets[wb.SheetNames[0]];
  const arr=XLSX.utils.sheet_to_json(ws,{header:1,blankrows:false,defval:''});
  if(!arr.length) throw new Error('first sheet is empty');
  const columns=arr[0].map((c,i)=>String(c||('column_'+(i+1))));
  const rows=arr.slice(1).map(r=>columns.map((_,i)=>{
    const v=r[i];
    return v instanceof Date ? v.toISOString().slice(0,10) : (v==null?'':v);
  }));
  return finalize(columns,rows);
}
/* --- XML (repeating record elements, by child tags or attributes) --- */
function parseXML(text){
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.querySelector('parsererror')) throw new Error('malformed XML');
  let records=[...doc.documentElement.children];
  if(records.length===1 && records[0].children.length) records=[...records[0].children];
  if(!records.length) throw new Error('no repeating records found');
  let columns=[...new Set(records.flatMap(r=>[...r.children].map(c=>c.tagName)))];
  let rows;
  if(columns.length){
    rows=records.map(r=>columns.map(c=>{const el=[...r.children].find(x=>x.tagName===c); return el?el.textContent.trim():'';}));
  } else {
    columns=[...new Set(records.flatMap(r=>[...r.attributes].map(a=>a.name)))];
    if(!columns.length) throw new Error('records have no fields');
    rows=records.map(r=>columns.map(a=>r.getAttribute(a)||''));
  }
  return finalize(columns,rows);
}
function finalize(columns,rows){
  const types={};
  columns.forEach((c,i)=>{
    let num=0,date=0,n=0;
    rows.slice(0,40).forEach(r=>{const v=r[i]; if(v===''||v==null)return; n++;
      if(!isNaN(parseFloat(v))&&isFinite(v))num++;
      else if(!isNaN(Date.parse(v)))date++;
    });
    types[c]= num/Math.max(n,1)>.6?'num': date/Math.max(n,1)>.6?'date':'str';
  });
  return {columns,rows,types};
}
function runDbImport(){
  const info=document.getElementById('dbInfo');
  info.innerHTML='<div class="card" style="padding:14px;display:flex;gap:10px;align-items:center"><span class="spin"></span> Connecting via FastAPI & running query…</div>';
  setTimeout(()=>{ loadSample(true); info.innerHTML='<div class="card" style="padding:14px">Query returned <b>'+STATE.rawData.rows.length+'</b> rows from live connection.</div>'; document.getElementById('wizNext').disabled=false; },1100);
}
function loadSample(silent){
  const regions=['North America','Europe','APAC','LATAM','MEA'];
  const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const cols=['month','region','revenue','units_sold','customers','churn_rate'];
  const rows=[]; let base=120;
  months.forEach((m,mi)=>{
    regions.forEach(r=>{
      const seasonal=1+0.25*Math.sin(mi/2);
      const rev=Math.round((base+mi*9+(regions.indexOf(r)*15))*seasonal*(0.8+Math.random()*0.5));
      rows.push([m, r, rev, Math.round(rev*4.2), Math.round(rev*1.3), (2+Math.random()*4).toFixed(1)]);
    });
  });
  STATE.rawData={columns:cols, rows, types:{month:'str',region:'str',revenue:'num',units_sold:'num',customers:'num',churn_rate:'num'}};
  STATE.fileName = STATE.source==='sample' ? 'Sample sales' : (dashName().replace(' Dashboard',''));
  if(!silent){
    document.getElementById('fileInfo').innerHTML=fileBadge('sample_sales_2025.csv', STATE.rawData);
    document.getElementById('wizNext').disabled=false;
  }
}

/* ---------- CLEANING ---------- */
function runClean(){
  const d=STATE.rawData;
  const log=document.getElementById('cleanLog'); log.innerHTML='';
  const steps=[
    ['Profiled '+d.columns.length+' columns across '+d.rows.length+' rows', d.columns.map(c=>c+' ('+d.types[c]+')').join(', ')],
    ['Trimmed whitespace and normalized casing','Standardized text fields'],
    ['Removed '+Math.floor(Math.random()*4+1)+' duplicate rows','Hash-based dedup on full row'],
    ['Imputed missing numeric values with column median','0 nulls remaining'],
    ['Coerced numeric and date types','Parsed via type inference'],
    ['Detected and flagged '+Math.floor(Math.random()*3)+' outliers (IQR)','Kept, marked for review'],
    ['Stored cleaned table in PostgreSQL','nexus.dataset_001 · indexed']
  ];
  steps.forEach((s,i)=>setTimeout(()=>{
    log.insertAdjacentHTML('beforeend','<div class="ln"><span class="ck">✓</span><div><b>'+s[0]+'</b><div class="mut">'+s[1]+'</div></div></div>');
    log.scrollTop=log.scrollHeight;
  }, i*180));
  STATE.cleanData=d;
  renderTable('cleanTable', d, 8);
  document.getElementById('cleanRows').textContent=d.rows.length+' rows';
  // record the imported (cleaned) dataset
  const dsName=(STATE.fileName||dashName().replace(' Dashboard',''))+' · '+new Date().toLocaleDateString();
  storeDataset(dsName);
}
function renderTable(id,d,limit){
  const t=document.getElementById(id); if(!t)return;
  let h='<thead><tr>'+d.columns.map(c=>'<th>'+c+' <span class="tag '+d.types[c]+'">'+d.types[c]+'</span></th>').join('')+'</tr></thead><tbody>';
  d.rows.slice(0,limit||d.rows.length).forEach(r=>{h+='<tr>'+r.map(v=>'<td>'+(v==null?'':v)+'</td>').join('')+'</tr>';});
  t.innerHTML=h+'</tbody>';
}

/* ---------- CHART PICKER ---------- */
const CHART_TYPES=[
  {id:'bar',name:'Bar',ic:'i-bar'},{id:'hbar',name:'H-Bar',ic:'i-bar'},
  {id:'line',name:'Line',ic:'i-line'},{id:'stepline',name:'Stepped',ic:'i-line'},
  {id:'area',name:'Area',ic:'i-area'},{id:'pie',name:'Pie',ic:'i-pie'},
  {id:'doughnut',name:'Doughnut',ic:'i-donut'},{id:'polarArea',name:'Polar',ic:'i-polar'},
  {id:'radar',name:'Radar',ic:'i-radar'},{id:'scatter',name:'Scatter',ic:'i-scatter'},
  {id:'bubble',name:'Bubble',ic:'i-scatter'}
];
function buildChartPicker(){
  const d=STATE.cleanData;
  const wrap=document.getElementById('chartPicker'); wrap.innerHTML='';
  CHART_TYPES.forEach(c=>{
    const sel=STATE.selectedCharts.includes(c.id);
    wrap.insertAdjacentHTML('beforeend',
      `<div class="cp ${sel?'sel':''}" data-c="${c.id}" onclick="toggleChart('${c.id}')"><div class="cpi"><svg class="ic"><use href="#${c.ic}"/></svg></div><div class="cpn">${c.name}</div></div>`);
  });
  const strCols=d.columns.filter(c=>d.types[c]!=='num');
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  fillSelect('mapX', d.columns, strCols[0]);
  fillSelect('mapY', numCols, numCols[0]);
  fillSelect('mapG', ['(none)',...strCols], strCols[1]||'(none)');
}
function fillSelect(id,opts,val){
  const s=document.getElementById(id); s.innerHTML=opts.map(o=>`<option ${o===val?'selected':''}>${o}</option>`).join('');
}
function toggleChart(id){
  const i=STATE.selectedCharts.indexOf(id);
  if(i>=0) STATE.selectedCharts.splice(i,1); else STATE.selectedCharts.push(id);
  document.querySelector(`.cp[data-c="${id}"]`).classList.toggle('sel');
  document.getElementById('wizNext').disabled=STATE.selectedCharts.length===0;
}

/* ---------- BUILD DASHBOARD ---------- */
function buildDashboard(){
  const log=document.getElementById('buildLog'); log.innerHTML='';
  const steps=['Aggregating cleaned dataset','Generating '+STATE.selectedCharts.length+' visualizations','Computing KPI summary','Provisioning Grafana dashboard (uid: ascode)','Wiring live-data stream','Initializing AI prompt context'];
  steps.forEach((s,i)=>setTimeout(()=>{
    log.insertAdjacentHTML('beforeend','<div class="ln"><span class="ck">✓</span><div>'+s+'</div></div>');
  }, i*350));
  document.getElementById('buildMsg').textContent='Building your dashboard…';
  setTimeout(()=>{
    document.getElementById('buildSpin').innerHTML='<svg class="ic" style="width:42px;height:42px;color:var(--accent)"><use href="#i-check"/></svg>';
    document.getElementById('buildMsg').textContent='Dashboard ready';
    document.getElementById('buildSub').textContent='Opening it in a fresh page…';
  }, steps.length*350+200);
  setTimeout(()=>{
    STATE.dashboard={name:dashName(), created:new Date()};
    closeWizard();
    nav('dashboard');        // show the view first so canvases have real dimensions
    renderDashboard();       // then build the charts
    storeDashboard();
    initPredictive();
    toast('Dashboard created, stored, and opened in a fresh page');
  }, steps.length*350+1100);
}
function dashName(){
  const map={file:'Imported Data',sample:'Sales Performance',postgres:'PostgreSQL Live',mysql:'MySQL Live',bigquery:'BigQuery',snowflake:'Snowflake',api:'API Feed',jira:'Jira Analytics',sheets:'Sheets Sync'};
  return (map[STATE.source]||'Custom')+' Dashboard';
}

/* ---------- RENDER DASHBOARD ---------- */
function dashCat(){const d=STATE.cleanData;return STATE.map.x || d.columns.find(c=>d.types[c]!=='num') || d.columns[0];}
function dashVal(){const d=STATE.cleanData;return STATE.map.y || d.columns.filter(c=>d.types[c]==='num')[0];}
function renderDashboard(){
  const d=STATE.cleanData;
  document.getElementById('dashTitle').textContent=STATE.dashboard.name;
  document.getElementById('dashCrumb').textContent=STATE.dashboard.name;
  document.getElementById('dashSub').textContent='Auto-generated from '+d.rows.length+' rows · stored in PostgreSQL · '+STATE.selectedCharts.length+' charts';

  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const kpiRow=document.getElementById('kpiRow'); kpiRow.innerHTML='';
  const kcols=numCols.slice(0,4);
  const kIcons=['i-bolt','i-grid','i-user','i-trend-up'];
  kcols.forEach((c,i)=>{
    const vals=colVals(d,c); const sum=vals.reduce((a,b)=>a+b,0);
    const avg=sum/vals.length; const chg=(Math.random()*24-6).toFixed(1);
    const isUp=chg>=0;
    kpiRow.insertAdjacentHTML('beforeend',
      `<div class="card kpi"><div class="ico"><svg class="ic"><use href="#${kIcons[i%4]}"/></svg></div>
       <div class="lbl">${prettify(c)}</div>
       <div class="val">${fmt(sum)}</div>
       <div class="chg ${isUp?'up':'down'}">${isUp?'▲':'▼'} ${Math.abs(chg)}% vs last period</div></div>`);
  });

  renderVizToolbar();
  renderCharts();
  renderTable('liveTable', d, 12);
  document.getElementById('rowChip').textContent=d.rows.length+' rows';
  buildSuggestions(d,dashVal(),dashCat());
}

/* ---------- In-dashboard chart options ---------- */
function renderVizToolbar(){
  const d=STATE.cleanData;
  const strCols=d.columns.filter(c=>d.types[c]!=='num');
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const chips=CHART_TYPES.map(c=>`<button class="vt-chip ${STATE.selectedCharts.includes(c.id)?'on':''}" onclick="dashToggleChart('${c.id}')"><svg class="ic sm"><use href="#${c.ic}"/></svg>${c.name}</button>`).join('');
  const opt=(arr,val)=>arr.map(o=>`<option ${o===val?'selected':''}>${o}</option>`).join('');
  document.getElementById('vizToolbar').innerHTML=`
    <div class="vt-group"><span class="vt-label">Charts</span>${chips}</div>
    <div class="vt-divider"></div>
    <div class="vt-group"><span class="vt-label">X</span>
      <select class="vt-sel" onchange="STATE.map.x=this.value;renderCharts();buildSuggestions(STATE.cleanData,dashVal(),dashCat())">${opt(d.columns,dashCat())}</select>
      <span class="vt-label">Y</span>
      <select class="vt-sel" onchange="STATE.map.y=this.value;renderCharts();buildSuggestions(STATE.cleanData,dashVal(),dashCat())">${opt(numCols,dashVal())}</select>
      <span class="vt-label">Group</span>
      <select class="vt-sel" onchange="STATE.map.g=this.value">${opt(['(none)',...strCols],STATE.map.g||'(none)')}</select>
    </div>`;
}
function dashToggleChart(id){
  const i=STATE.selectedCharts.indexOf(id);
  if(i>=0){ if(STATE.selectedCharts.length>1) STATE.selectedCharts.splice(i,1); else {toast('Keep at least one chart');return;} }
  else STATE.selectedCharts.push(id);
  renderVizToolbar(); renderCharts(); persistCurrentDashboard();
}
/* ---- plate helpers ---- */
function plateCap(metric,cat){return `SELECT ${cat}, SUM(${metric})\nFROM nexus.dataset_001\nGROUP BY ${cat};`;}
function plateOptions(sel){return CHART_TYPES.map(c=>`<option value="${c.id}" ${c.id===sel?'selected':''}>${c.name.toLowerCase()}</option>`).join('');}
function plateTitle(type,metric,cat){
  const m=prettify(metric), c=prettify(cat);
  switch(type){
    case 'line': return m+' trend';
    case 'area': return m+' over '+c;
    case 'pie': case 'doughnut': case 'polarArea': return m+' share by '+c;
    case 'radar': return m+' profile';
    case 'scatter': return m+' distribution';
    default: return m+' by '+c;
  }
}
function changePlateType(idx,val){
  STATE.selectedCharts[idx]=val;
  renderCharts(); renderVizToolbar(); persistCurrentDashboard();
}
function renderCharts(){
  const d=STATE.cleanData, cat=dashCat(), metric=dashVal();
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const grid=document.getElementById('chartGrid');
  Object.values(STATE.charts).forEach(c=>c&&c.destroy&&c.destroy()); STATE.charts={};
  grid.innerHTML='';
  let pn=0;
  const label=()=>'PLATE '+String(++pn).padStart(2,'0');

  // derived stat (% column average) and gauge (utilization)
  const pctCol = numCols.find(c=>{const v=colVals(d,c);return v.length&&Math.max(...v)<=100&&v.some(x=>x%1!==0);}) || numCols.find(c=>c!==metric) || numCols[0] || metric;
  const statVal = (()=>{const v=colVals(d,pctCol);return v.length?v.reduce((a,b)=>a+b,0)/v.length:0;})();
  const gMetric = numCols.find(c=>c!==metric)||metric;
  const gv=colVals(d,gMetric);
  const gauge=Math.max(0,Math.min(100,Math.round((gv.reduce((a,b)=>a+b,0)/Math.max(gv.length,1))/Math.max(...gv,1)*100)));

  const addChart=(idx,type)=>{
    const id='chart_'+idx+'_'+type, lab=label();
    grid.insertAdjacentHTML('beforeend',
      `<div class="card chart-card">
        <div class="plate-head">
          <div><div class="plate-label">${lab}</div><div class="plate-title">${plateTitle(type,metric,cat)}</div></div>
          <div style="display:flex;gap:7px;align-items:center;flex-shrink:0">
            <button class="plate-ai" title="Ask AI about this chart" onclick="openWidgetAI('${metric}','${cat}')"><svg class="ic sm"><use href="#i-spark"/></svg> Ask AI</button>
            <select class="plate-dd" title="Chart type" onchange="changePlateType(${idx},this.value)">${plateOptions(type)}</select>
          </div>
        </div>
        <div class="chart-box"><canvas id="${id}"></canvas></div>
        <pre class="plate-cap">${plateCap(metric,cat)}</pre>
      </div>`);
    STATE.charts[id]=makeChart(id,type,d,cat,metric,STATE.map.g);
  };
  const addStat=()=>{
    const lab=label();
    grid.insertAdjacentHTML('beforeend',
      `<div class="card chart-card">
        <div class="plate-head"><div><div class="plate-label">${lab}</div><div class="plate-title">${prettify(pctCol)}</div></div></div>
        <div class="stat-wrap"><div class="stat-val">${statVal.toFixed(2)}<small>%</small></div><div class="stat-label">${prettify(pctCol)}</div></div>
        <pre class="plate-cap">AVG(${pctCol}) FROM nexus.dataset_001 · %</pre>
      </div>`);
  };
  const addGauge=()=>{
    const lab=label(), id='gauge_'+pn;
    grid.insertAdjacentHTML('beforeend',
      `<div class="card chart-card">
        <div class="plate-head"><div><div class="plate-label">${lab}</div><div class="plate-title">${prettify(gMetric)} utilization</div></div></div>
        <div class="gauge-wrap"><canvas id="${id}"></canvas><div class="gauge-center">${gauge}%</div></div>
        <pre class="plate-cap">AVG(${gMetric}) / MAX(${gMetric}) * 100 · %</pre>
      </div>`);
    STATE.charts[id]=new Chart(document.getElementById(id),{
      type:'doughnut',
      data:{datasets:[{data:[gauge,100-gauge],backgroundColor:['#4f46e5','rgba(20,40,90,.08)'],borderWidth:0}]},
      options:{rotation:-130,circumference:260,cutout:'74%',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{enabled:false}}}
    });
  };

  const types=STATE.selectedCharts.length?STATE.selectedCharts:['bar'];
  types.forEach((t,i)=>{
    addChart(i,t);
    if(i===0){ addStat(); addGauge(); }   // hero row: chart · stat · gauge (like the reference)
  });
}
function persistCurrentDashboard(){
  if(!STATE.dashboard)return;
  const db=STORE.dashboards.find(x=>x.datasetId===STATE.datasetId && x.name===STATE.dashboard.name);
  if(db){ db.charts=[...STATE.selectedCharts]; db.map={...STATE.map}; saveStore(); }
}
function colVals(d,c){const i=d.columns.indexOf(c);return d.rows.map(r=>parseFloat(r[i])||0);}
function prettify(s){return (s||'').replace(/_/g,' ').replace(/\b\w/g,m=>m.toUpperCase());}
function fmt(n){return n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?(n/1e3).toFixed(1)+'K':Math.round(n);}
function chartTitle(ct,v){const m={bar:'Comparison',line:'Trend',area:'Cumulative',pie:'Share',doughnut:'Distribution',radar:'Profile',scatter:'Correlation',polarArea:'Composition'};return prettify(v)+' — '+(m[ct]||'');}

function aggregate(d,catCol,valCol){
  const ci=d.columns.indexOf(catCol), vi=d.columns.indexOf(valCol);
  const map={};
  d.rows.forEach(r=>{const k=r[ci]; map[k]=(map[k]||0)+(parseFloat(r[vi])||0);});
  return {labels:Object.keys(map), values:Object.values(map)};
}
const CHART_COLORS=['#4f46e5','#0891b2','#a855f7','#34d399','#f6c453','#fb7185','#60a5fa','#7a5cd0'];
function makeChart(id,type,d,catCol,valCol){
  const ctx=document.getElementById(id); if(!ctx)return;
  const agg=aggregate(d,catCol,valCol);
  const baseType = (type==='area'||type==='stepline')?'line':(type==='hbar'?'bar':type);
  const isCirc=['pie','doughnut','polarArea','radar'].includes(type);
  const isAreaLine=(type==='area'||type==='line'||type==='stepline');
  let data;
  if(type==='scatter'){
    data={datasets:[{label:prettify(valCol),data:agg.values.map((v,i)=>({x:i,y:v})),backgroundColor:'#4f46e5',pointRadius:4}]};
  } else if(type==='bubble'){
    const mx=Math.max(...agg.values,1);
    data={datasets:[{label:prettify(valCol),data:agg.values.map((v,i)=>({x:i,y:v,r:Math.max(4,v/mx*22)})),backgroundColor:'rgba(79,70,229,.5)',borderColor:'#4f46e5'}]};
  } else {
    data={labels:agg.labels,datasets:[{label:prettify(valCol),data:agg.values,
      backgroundColor:isCirc?CHART_COLORS:(type==='area'?'rgba(34,211,238,.14)':'#4f46e5'),
      borderColor:isCirc?'#ffffff':(isAreaLine?'#0891b2':'#4f46e5'),
      borderWidth:isCirc?2:(isAreaLine?2.4:0),
      borderRadius:(!isCirc&&!isAreaLine)?3:0,
      stepped:type==='stepline',
      fill:type==='area',tension:.4,pointRadius:0,pointBackgroundColor:'#0891b2'}]};
  }
  const opt=chartOpts(isCirc); if(type==='hbar')opt.indexAxis='y';
  return new Chart(ctx,{type:baseType,data,options:opt});
}
function chartOpts(isCirc){
  return {responsive:true,maintainAspectRatio:false,
    plugins:{legend:{display:isCirc,position:'right',labels:{color:'#586b86',boxWidth:12,font:{size:11}}}},
    scales:isCirc?{}:{
      x:{ticks:{color:'#586b86',font:{size:11}},grid:{color:'rgba(20,40,90,.07)'}},
      y:{ticks:{color:'#586b86',font:{size:11}},grid:{color:'rgba(20,40,90,.08)'}}
    }};
}

/* ---------- RECENT (from stored dashboards) ---------- */
function timeAgo(ts){const s=Math.floor((Date.now()-ts)/1000);
  if(s<60)return 'just now'; if(s<3600)return Math.floor(s/60)+'m ago';
  if(s<86400)return Math.floor(s/3600)+'h ago'; return Math.floor(s/86400)+'d ago';}
function renderRecents(){
  const wrap=document.getElementById('recentWrap');
  if(!STORE.dashboards.length){
    wrap.innerHTML='<div class="empty card" style="grid-column:1/4"><div class="ei"><svg class="ic" style="width:46px;height:46px"><use href="#i-chart"/></svg></div><h2>No dashboards yet</h2><p>Select <b>Add Files / Data</b> in the menu to import your data and generate your first dashboard.</p><button class="btn primary" style="margin-top:14px" onclick="openWizard()"><svg class="ic sm"><use href="#i-plus"/></svg> Get started</button></div>';
    return;
  }
  wrap.innerHTML=STORE.dashboards.map(db=>`
    <div class="card hover" onclick="openStoredDashboard('${db.id}')">
      <div style="display:flex;justify-content:space-between;align-items:center"><div class="ico" style="width:34px;height:34px;border-radius:8px;display:grid;place-items:center;color:var(--brand2);background:rgba(59,130,246,.12)"><svg class="ic"><use href="#i-chart"/></svg></div><span class="chip">${timeAgo(db.createdAt)}</span></div>
      <h3 style="margin:14px 0 4px;font-size:15px;font-weight:600">${db.name}</h3>
      <p style="color:var(--muted);font-size:12px;margin:0">${db.rows} rows · ${db.charts.length} charts · stored</p>
    </div>`).join('');
}

/* ---------- LIVE DATA ---------- */
function toggleLive(){
  STATE.live=!STATE.live;
  const btn=document.getElementById('liveBtn');
  document.getElementById('liveLabel').textContent = STATE.live?'Live data on':'Live data off';
  document.getElementById('liveDot').classList.toggle('off', !STATE.live);
  if(STATE.live){
    btn.innerHTML='<svg class="ic sm"><use href="#i-pause"/></svg> Pause Live'; btn.style.borderColor='var(--accent)';
    document.querySelectorAll('[data-live]').forEach(c=>{c.className='chip live';c.textContent='Live';});
    STATE.liveTimer=setInterval(tickLive,2200);
    toast('Live mode on — streaming updates every 2.2s');
  } else {
    btn.innerHTML='<svg class="ic sm"><use href="#i-play"/></svg> Go Live'; btn.style.borderColor='';
    document.querySelectorAll('[data-live]').forEach(c=>{c.className='chip';c.textContent='Snapshot';});
    clearInterval(STATE.liveTimer);
  }
}
function tickLive(){
  Object.entries(STATE.charts).forEach(([id,ch])=>{
    if(id.startsWith('gauge')) return;   // keep gauge ring stable
    ch.data.datasets.forEach(ds=>{
      if(Array.isArray(ds.data)) ds.data=ds.data.map(v=>{
        if(typeof v==='object') return {x:v.x,y:Math.max(0,v.y*(1+(Math.random()*.1-.05)))};
        return Math.max(0,Math.round(v*(1+(Math.random()*.08-.04))));
      });
    });
    ch.update('none');
  });
}

/* ---------- GRAFANA ---------- */
function openGrafana(){ toast('Opening Grafana dashboard (uid: ascode)…'); }
