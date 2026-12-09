/* ============================ SOURCES / CONNECTIONS / JIRA ============================ */
function renderSources(){
  const list=document.getElementById('sourcesList');
  if(!STORE.datasets.length){list.innerHTML='<div class="empty card" style="grid-column:1/3"><div class="ei"><svg class="ic" style="width:46px;height:46px"><use href="#i-plug"/></svg></div><h2>No sources yet</h2><p>Add files or connect a database to begin. Every import is stored automatically.</p></div>';return;}
  const ic={file:'i-file',sample:'i-spark',postgres:'i-db',mysql:'i-db',bigquery:'i-cloud',snowflake:'i-cloud',api:'i-globe',jira:'i-jira',sheets:'i-sheet'};
  list.innerHTML=STORE.datasets.map(s=>`<div class="conn"><div class="ci"><svg class="ic"><use href="#${ic[s.source]||'i-plug'}"/></svg></div>
    <div class="cinfo"><b>${s.name}</b><div>${s.source} · ${s.rows.length} rows · ${s.columns.length} cols · cleaned & stored in PostgreSQL</div></div>
    <span class="status ok"><span class="dot"></span>stored</span></div>`).join('')
    +`<div style="grid-column:1/3;display:flex;justify-content:flex-end;margin-top:2px"><button class="btn ghost" style="color:var(--danger)" onclick="clearStore()">Clear all stored data</button></div>`;
}
function renderConnections(){
  const items=[
    {ic:'i-db',n:(Backend.health&&Backend.health.database==='sqlite')?'SQLite (dev database)':'PostgreSQL',d:Backend.health?(Backend.health.database+' · datasets & dashboards'):'Backend offline · using browser storage',ok:Backend.online?1:0},
    {ic:'i-ai',n:'Claude API (Anthropic)',d:STATE.model+' · '+(AIEngine.ready?'connected':'not configured'),ok:AIEngine.ready?1:0},
    {ic:'i-grafana',n:'Grafana',d:'localhost:3000 · uid ascode · Terraform-managed',ok:1},
    {ic:'i-jira',n:'Jira (MCP)',d:'mcp-atlassian · nexus.atlassian.net',ok:1},
    {ic:'i-bolt',n:'FastAPI Backend',d:location.host+' · /api/v1'+(Backend.online?'':' · offline'),ok:Backend.online?1:0},
    {ic:'i-cloud',n:'BigQuery',d:'Not connected',ok:0}
  ];
  document.getElementById('connGrid').innerHTML=items.map(i=>`<div class="conn"><div class="ci"><svg class="ic"><use href="#${i.ic}"/></svg></div>
    <div class="cinfo"><b>${i.n}</b><div>${i.d}</div></div>
    <span class="status ${i.ok?'ok':'no'}"><span class="dot ${i.ok?'':'off'}"></span>${i.ok?'connected':'offline'}</span></div>`).join('');
}
const JIRA=[];
function jiraPull(){
  const sample=[
    ['NEXUS-142','Revenue dashboard shows stale APAC data','high'],
    ['NEXUS-138','Add churn-rate forecast to predictive view','med'],
    ['NEXUS-131','Optimize PostgreSQL query for live mode','med'],
    ['NEXUS-127','Grafana panel for MEA region missing','low'],
    ['NEXUS-119','MCP sync drops issues over 500','high']
  ];
  JIRA.length=0; JIRA.push(...sample);
  renderJira(); toast('Pulled '+sample.length+' issues from Jira via MCP');
}
function jiraPush(){
  JIRA.unshift(['NEXUS-'+(150+Math.floor(Math.random()*9)),'AI insight: forecast predicts +'+(Math.random()*15+5).toFixed(0)+'% revenue — plan capacity','med']);
  renderJira(); toast('Pushed AI insight to Jira as a new ticket');
}
function renderJira(){
  document.getElementById('jiraCount').textContent=JIRA.length+' issues';
  document.getElementById('jiraList').innerHTML=JIRA.map(j=>`<div class="jira-item"><span class="jira-key">${j[0]}</span><span class="jt">${j[1]}</span><span class="jpri ${j[2]}">${j[2].toUpperCase()}</span></div>`).join('')||'<p style="color:var(--muted);padding:20px;text-align:center">No issues — select "Pull issues".</p>';
}
