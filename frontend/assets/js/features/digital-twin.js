/* ============================ BUSINESS DIGITAL TWIN (knowledge graph + simulation) ============================ */
const TWIN={
  nodes:[
    {id:'jira',label:'Jira',g:'src',x:70,y:55},{id:'conf',label:'Confluence',g:'src',x:70,y:120},
    {id:'crm',label:'CRM',g:'src',x:70,y:185},{id:'erp',label:'ERP',g:'src',x:70,y:250},
    {id:'db',label:'Databases',g:'src',x:70,y:315},{id:'email',label:'Emails',g:'src',x:70,y:380},
    {id:'docs',label:'Documents',g:'src',x:70,y:445},{id:'meet',label:'Meetings',g:'src',x:70,y:505},
    {id:'core',label:'Live Business Model',g:'core',x:410,y:280},
    {id:'teams',label:'Teams',g:'ent',x:610,y:75},{id:'depts',label:'Departments',g:'ent',x:650,y:160},
    {id:'proc',label:'Processes',g:'ent',x:665,y:280},{id:'cust',label:'Customers',g:'ent',x:650,y:400},
    {id:'vend',label:'Vendors',g:'ent',x:605,y:490},{id:'fin',label:'Financial Flows',g:'ent',x:455,y:490},
    {id:'revenue',label:'Revenue',g:'kpi',x:905,y:110},{id:'risk',label:'Risk',g:'kpi',x:905,y:240},
    {id:'acquisition',label:'Customer Acq.',g:'kpi',x:905,y:370},{id:'operations',label:'Operations',g:'kpi',x:905,y:480}
  ],
  edges:[['jira','core'],['conf','core'],['crm','core'],['erp','core'],['db','core'],['email','core'],['docs','core'],['meet','core'],
    ['core','teams'],['core','depts'],['core','proc'],['core','cust'],['core','vend'],['core','fin'],
    ['cust','revenue'],['cust','acquisition'],['fin','revenue'],['fin','risk'],
    ['proc','operations'],['proc','risk'],['vend','operations'],['vend','risk'],
    ['teams','operations'],['depts','operations'],['depts','revenue']]
};
const SIM_KPIS=[
  {id:'revenue',label:'Revenue',goodUp:true,ic:'i-trend-up'},
  {id:'risk',label:'Risk Exposure',goodUp:false,ic:'i-warn'},
  {id:'acquisition',label:'Customer Acquisition',goodUp:true,ic:'i-user'},
  {id:'operations',label:'Operations Load',goodUp:false,ic:'i-grid'}
];
const DRIVERS={
  'loan approvals':{revenue:0.9,risk:0.6,acquisition:0.75,operations:0.5,kw:['loan approval','approval','loans approved','lending','originat']},
  'marketing spend':{revenue:0.4,risk:0.05,acquisition:0.85,operations:0.2,kw:['marketing','ad spend','campaign','advertis','demand gen']},
  'interest rate':{revenue:0.5,risk:-0.4,acquisition:-0.5,operations:0.05,kw:['interest rate','rate hike','rates','apr']},
  'headcount':{revenue:0.3,risk:-0.1,acquisition:0.25,operations:0.8,kw:['headcount','staff','hiring','employee','layoff','workforce','team size']},
  'customer churn':{revenue:-0.7,risk:0.1,acquisition:-0.3,operations:0.15,kw:['churn','attrition','retention','cancellation']},
  'vendor cost':{revenue:-0.2,risk:0.1,acquisition:0,operations:0.6,kw:['vendor','supplier','procurement','cost of goods','cogs']},
  'support load':{revenue:-0.1,risk:0.2,acquisition:-0.2,operations:0.7,kw:['support','tickets','sla','service','call volume']},
  'default rate':{revenue:-0.5,risk:0.9,acquisition:-0.1,operations:0.3,kw:['default','delinquen','npl','bad debt','charge-off','write-off']},
  'sales pipeline':{revenue:0.7,risk:0.05,acquisition:0.8,operations:0.3,kw:['pipeline','sales','deals','bookings','conversion']}
};
function twinNode(id){return TWIN.nodes.find(n=>n.id===id);}
function kpiColor(id,val){const k=SIM_KPIS.find(x=>x.id===id); if(Math.abs(val)<0.5)return '#8893a8'; const good=(val>=0)===k.goodUp; return good?'#34d399':'#fb7185';}
function buildTwinSVG(impacts){
  const gcol={src:'#22d3ee',ent:'#a855f7',kpi:'#6d8bff'};
  const edges=TWIN.edges.map(([a,b])=>{const A=twinNode(a),B=twinNode(b);
    let stroke='rgba(255,255,255,.13)',w=1.2,dash='',op=0.5;
    if(impacts&&B.g==='kpi'){stroke=kpiColor(b,impacts[b]);w=2.6;dash='6 5';op=0.95;}
    return `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="${stroke}" stroke-width="${w}" ${dash?`stroke-dasharray="${dash}"`:''} opacity="${op}"/>`;}).join('');
  const nodes=TWIN.nodes.map(n=>{
    const r=n.g==='core'?27:n.g==='kpi'?13:n.g==='ent'?8:6;
    let fill=gcol[n.g]||'#6d8bff', glow='', badge='';
    if(impacts&&n.g==='kpi'){const v=impacts[n.id];fill=kpiColor(n.id,v);glow=`filter:drop-shadow(0 0 9px ${fill})`;
      badge=`<text x="${n.x}" y="${n.y-r-8}" text-anchor="middle" font-size="13" font-weight="800" fill="${fill}">${v>=0?'+':''}${v.toFixed(0)}%</text>`;}
    const labelAnchor=n.g==='src'?'start':'middle', labelX=n.g==='src'?n.x+13:n.x, labelY=n.g==='src'?n.y+4:n.y+r+14;
    return `<g style="${glow}">
      <circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${n.g==='core'?'url(#coreGrad)':fill}" fill-opacity="${n.g==='core'?1:.9}" stroke="rgba(255,255,255,.28)" stroke-width="1"/>
      ${n.g==='core'?`<circle cx="${n.x}" cy="${n.y}" r="${r+6}" fill="none" stroke="rgba(109,139,255,.4)" stroke-width="1"/><text x="${n.x}" y="${n.y+4}" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">AI</text>`:''}
      ${badge}
      <text x="${labelX}" y="${labelY}" text-anchor="${labelAnchor}" font-size="${n.g==='core'?12:11}" font-weight="${(n.g==='kpi'||n.g==='core')?700:500}" fill="${n.g==='kpi'?fill:'#aab3cc'}">${n.label}</text>
    </g>`;}).join('');
  return `<svg viewBox="0 0 1000 540" class="twin-svg" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="coreGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6d8bff"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>
    ${edges}${nodes}</svg>`;
}
function renderTwinSources(){
  const srcs=[['Jira','i-jira'],['Confluence','i-file'],['CRM','i-user'],['ERP','i-db'],['Databases','i-db'],['Emails','i-globe'],['Documents','i-file'],['Meetings','i-grid']];
  document.getElementById('twinSources').innerHTML=srcs.map(s=>`<span class="vt-chip on"><svg class="ic sm"><use href="#${s[1]}"/></svg> ${s[0]} <span style="width:6px;height:6px;border-radius:50%;background:var(--accent);box-shadow:0 0 6px var(--accent);display:inline-block;margin-left:3px"></span></span>`).join('');
}
function initTwin(){renderTwinSources(); document.getElementById('twinGraph').innerHTML=buildTwinSVG(null);}
function parseScenario(t){
  const ql=t.toLowerCase(); let driver=null,key=null;
  for(const [k,v] of Object.entries(DRIVERS)){ if(v.kw.some(w=>ql.includes(w))){driver=k;key=v;break;} }
  let sign=1;
  if(/drop|decreas|fall|fell|down|cut|reduc|declin|lower|lose|loss|fewer|less|slow|weak/.test(ql))sign=-1;
  if(/increas|rise|rising|rises|grow|grew|up\b|boost|gain|more|higher|surg|spike|jump/.test(ql))sign=1;
  let mag=10; const m=ql.match(/(\d+(?:\.\d+)?)\s*%/)||ql.match(/by\s+(\d+(?:\.\d+)?)/); if(m)mag=parseFloat(m[1]);
  if(/double|2x|twice/.test(ql)){mag=100;sign=1;} if(/halv|cut in half|half/.test(ql)){mag=50;sign=-1;}
  return {driver,key,delta:sign*mag};
}
function simulateScenario(){
  const t=(document.getElementById('barTwin').value||'').trim()||'What happens if loan approvals drop by 20%?';
  const sc=parseScenario(t);
  if(!sc.driver){
    document.getElementById('twinGraph').innerHTML=buildTwinSVG(null);
    document.getElementById('twinImpacts').innerHTML=`<div class="card"><p>I couldn't map that to a known business driver. I can simulate: ${Object.keys(DRIVERS).map(k=>`<b>${k}</b>`).join(', ')}.<br>Try “What happens if loan approvals drop by 20%?”.</p></div>`;
    return;
  }
  const impacts={revenue:sc.delta*sc.key.revenue,risk:sc.delta*sc.key.risk,acquisition:sc.delta*sc.key.acquisition,operations:sc.delta*sc.key.operations};
  document.getElementById('twinGraph').innerHTML=buildTwinSVG(impacts);
  document.getElementById('twinSub').textContent=`Scenario: ${sc.driver} ${sc.delta>=0?'+':''}${sc.delta}% → propagated to 4 outcomes`;
  renderTwinImpacts(sc,impacts);
  document.getElementById('barTwin').value='';
}
function quickSim(t){document.getElementById('barTwin').value=t; simulateScenario();}
function renderTwinImpacts(sc,impacts){
  let revBase=null, revCol=null;
  if(STATE.cleanData){revCol=cfoPick(STATE.cleanData,['revenue','sales','amount','income','value'],true); if(revCol)revBase=cfoSum(colVals(STATE.cleanData,revCol));}
  const assumed=revBase==null; if(assumed)revBase=48200000;
  const cards=SIM_KPIS.map(k=>{const v=impacts[k.id],good=(v>=0)===k.goodUp,col=Math.abs(v)<0.5?'var(--muted2)':good?'var(--accent)':'var(--danger)';
    const detail=k.id==='revenue'?`${fmt(revBase)} → <b>${fmt(revBase*(1+v/100))}</b>`:`index ${(100+v).toFixed(1)} <span style="color:var(--muted2)">(base 100)</span>`;
    return `<div class="card kpi"><div class="ico"><svg class="ic"><use href="#${k.ic}"/></svg></div><div class="lbl">${k.label}</div><div class="val" style="color:${col}">${v>=0?'+':''}${v.toFixed(1)}%</div><div class="chg" style="color:var(--muted)">${detail}</div></div>`;}).join('');
  const contraction=impacts.revenue<0;
  const concl=contraction?'Net effect is <b>contractionary</b> — the revenue decline is the headline; lower risk exposure and ops load are partial offsets, not wins.':'Net effect is <b>expansionary</b> — capture the upside but watch the rise in risk and operational load as you scale.';
  document.getElementById('twinImpacts').innerHTML=`<div class="section-title">Simulated impact</div><div class="grid kpi-row">${cards}</div>
    <div class="card" style="margin-top:14px"><div class="ph"><div class="t"><div class="pi"><svg class="ic sm"><use href="#i-ai"/></svg></div><h3>AI interpretation</h3></div></div>
    <p style="font-size:13.5px;line-height:1.65">A <b>${sc.delta>=0?'+':''}${sc.delta}%</b> change in <b>${sc.driver}</b> propagates through the business graph: Revenue <b class="${impacts.revenue>=0?'up':'down'}">${impacts.revenue>=0?'+':''}${impacts.revenue.toFixed(1)}%</b>, Risk <b class="${impacts.risk>=0?'down':'up'}">${impacts.risk>=0?'+':''}${impacts.risk.toFixed(1)}%</b>, Customer acquisition <b class="${impacts.acquisition>=0?'up':'down'}">${impacts.acquisition>=0?'+':''}${impacts.acquisition.toFixed(1)}%</b>, Operations load <b>${impacts.operations>=0?'+':''}${impacts.operations.toFixed(1)}%</b>. ${concl}</p>
    <p style="font-size:11.5px;color:var(--muted2);margin-top:8px">Modelled via signed elasticities across the business graph${assumed?' · revenue base assumed (load data with a revenue column to ground it)':` · revenue base from your “${prettify(revCol)}” data`}. Directional estimate for planning, not a financial forecast.</p></div>`;
}
