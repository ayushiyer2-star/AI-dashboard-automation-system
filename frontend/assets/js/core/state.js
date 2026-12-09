/* ============================ STATE ============================ */
const STATE = {
  model:'claude-opus-5-5', effort:'', source:null,
  rawData:null, cleanData:null, datasetId:null, datasetName:null,
  selectedCharts:['bar','line','pie','area'], map:{x:null,y:null,g:null},
  dashboard:null, live:false, liveTimer:null,
  charts:{}, forecastChart:null, cmpCharts:{}, pred:{model:'linear'}
};

/* ============================ PERSISTENCE (records every dataset & dashboard) ============================ */
const STORE={datasets:[],dashboards:[]};
function loadStore(){
  try{const r=JSON.parse(localStorage.getItem('nexusbi')||'{}');
    STORE.datasets=r.datasets||[]; STORE.dashboards=r.dashboards||[];}catch(e){}
}
function saveStore(){
  try{localStorage.setItem('nexusbi',JSON.stringify(STORE));}
  catch(e){toast('Storage limit reached — older data may not be saved');}
}
function uid(){return 'id'+Math.random().toString(36).slice(2,9);}
function storeDataset(name){
  const d=STATE.cleanData;
  const rec={id:uid(),name,source:STATE.source,columns:d.columns,rows:d.rows,types:d.types,createdAt:Date.now()};
  STORE.datasets.unshift(rec); STATE.datasetId=rec.id; STATE.datasetName=name;
  saveStore(); renderSources(); return rec.id;
}
function storeDashboard(){
  if(typeof syncSelected==='function') syncSelected();
  const rec={id:uid(),name:STATE.dashboard.name,datasetId:STATE.datasetId,
    charts:[...STATE.selectedCharts],map:(typeof dashMapForStore==='function'?dashMapForStore():{...STATE.map}),rows:STATE.cleanData.rows.length,createdAt:Date.now()};
  STATE.dashboard.id=rec.id;
  STORE.dashboards.unshift(rec); saveStore(); renderRecents();
}
function openStoredDashboard(id){
  const db=STORE.dashboards.find(x=>x.id===id); if(!db)return;
  const ds=STORE.datasets.find(x=>x.id===db.datasetId); if(!ds){toast('Source dataset not found');return;}
  STATE.cleanData={columns:ds.columns,rows:ds.rows,types:ds.types};
  STATE.datasetId=ds.id; STATE.datasetName=ds.name; STATE.source=ds.source;
  const {widgets,kpis,filter,...m}=db.map||{};
  STATE.selectedCharts=[...db.charts]; STATE.map=m;
  STATE.dashboard={name:db.name,id:db.id};
  if(Array.isArray(widgets)&&widgets.length){
    STATE.widgets=JSON.parse(JSON.stringify(widgets)); STATE.kpis=kpis?JSON.parse(JSON.stringify(kpis)):null;
    STATE.dashFilter=filter||null; STATE.widgetsOwner=STATE.dashboard;
    STATE.selectedCharts=STATE.widgets.map(w=>w.type); STATE.widgetSig=dashSig();
    if(!STATE.kpis) STATE.kpis=defaultKpis(STATE.cleanData);
  } else { STATE.widgets=null; STATE.kpis=null; STATE.dashFilter=null; }
  nav('dashboard'); renderDashboard();
}
function clearStore(){
  if(!confirm('Remove all stored dashboards and imported data?'))return;
  STORE.datasets=[]; STORE.dashboards=[]; saveStore(); renderRecents(); renderSources();
  toast('All stored data cleared');
}

/* Label for which engine produced an answer: the Claude model when the AI layer is live, else the local engine. */
function engineLabel(){return (typeof AIEngine!=='undefined'&&AIEngine.available())?STATE.model:'local engine';}
