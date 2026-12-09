/* ============================ JIRA AI · SPRINT INTELLIGENCE ============================ */
const SPRINT={
  name:'Sprint 24', daysTotal:10, daysElapsed:7,
  velocity:{Maya:[16,18,21], Leo:[24,20,15], Priya:[12,14,17], Sam:[15,15,9], Wei:[8,11,13]},
  tickets:[
    {key:'NEXUS-201',summary:'Checkout API timeout under load',type:'Bug',pri:'high',status:'In Progress',points:8,dev:'Maya',blocked:true,blockReason:'waiting on infra capacity',ageDays:9},
    {key:'NEXUS-202',summary:'Add SSO (Okta) to admin portal',type:'Story',pri:'high',status:'In Progress',points:13,dev:'Leo',blocked:false,ageDays:8},
    {key:'NEXUS-203',summary:'Fix revenue chart stale APAC data',type:'Bug',pri:'high',status:'Done',points:5,dev:'Priya',blocked:false,ageDays:6},
    {key:'NEXUS-204',summary:'Predictive view churn forecast',type:'Story',pri:'med',status:'In Review',points:8,dev:'Priya',blocked:false,ageDays:5},
    {key:'NEXUS-205',summary:'Optimize PostgreSQL live query',type:'Task',pri:'med',status:'In Progress',points:5,dev:'Sam',blocked:true,blockReason:'pending DBA review',ageDays:7},
    {key:'NEXUS-206',summary:'MCP sync drops issues over 500',type:'Bug',pri:'high',status:'To Do',points:5,dev:'Wei',blocked:false,ageDays:4},
    {key:'NEXUS-207',summary:'Dashboard export to PDF',type:'Story',pri:'low',status:'Done',points:3,dev:'Maya',blocked:false,ageDays:10},
    {key:'NEXUS-208',summary:'Role-based access controls',type:'Story',pri:'med',status:'To Do',points:8,dev:'Leo',blocked:false,ageDays:3},
    {key:'NEXUS-209',summary:'Anomaly alerts to Slack',type:'Task',pri:'med',status:'Done',points:3,dev:'Wei',blocked:false,ageDays:6},
    {key:'NEXUS-210',summary:'Mobile responsive sidebar',type:'Story',pri:'low',status:'In Progress',points:5,dev:'Sam',blocked:false,ageDays:4},
    {key:'NEXUS-211',summary:'Data cleaning edge cases',type:'Bug',pri:'med',status:'Done',points:2,dev:'Priya',blocked:false,ageDays:5},
    {key:'NEXUS-212',summary:'Grafana panel for MEA region',type:'Task',pri:'low',status:'To Do',points:3,dev:'Maya',blocked:false,ageDays:2},
    {key:'NEXUS-213',summary:'What-if scenario engine',type:'Story',pri:'high',status:'In Progress',points:13,dev:'Leo',blocked:false,ageDays:8},
    {key:'NEXUS-214',summary:'Audit log retention policy',type:'Task',pri:'low',status:'Done',points:2,dev:'Wei',blocked:false,ageDays:9},
    {key:'NEXUS-215',summary:'Fix CSV import encoding',type:'Bug',pri:'med',status:'To Do',points:3,dev:'Sam',blocked:true,blockReason:'cannot reproduce, awaiting sample',ageDays:6},
    {key:'NEXUS-216',summary:'SSO session refresh bug',type:'Bug',pri:'high',status:'To Do',points:5,dev:'Leo',blocked:false,ageDays:1}
  ]
};
const PRIW={high:3,med:2,medium:2,low:1};
const jsum=a=>a.reduce((x,y)=>x+(+y||0),0);
function jiraOut(h){const e=document.getElementById('jiraAiOut'); if(e){e.innerHTML=h; e.scrollIntoView({block:'nearest'});}}
function initJira(){
  if(!JIRA.length){SPRINT.tickets.forEach(t=>JIRA.push([t.key,t.summary,t.pri])); renderJira();}
  const sub=document.getElementById('jiraAiSub'); if(sub)sub.textContent=`${SPRINT.name} · day ${SPRINT.daysElapsed} of ${SPRINT.daysTotal} · ${SPRINT.tickets.length} tickets · ${jsum(SPRINT.tickets.map(t=>t.points))} pts`;
  const out=document.getElementById('jiraAiOut'); if(out && !out.innerHTML.trim()) execReport();
}
function sprintTotals(){const T=SPRINT.tickets;const total=jsum(T.map(t=>t.points));const done=jsum(T.filter(t=>t.status==='Done').map(t=>t.points));
  const perDay=SPRINT.daysElapsed?done/SPRINT.daysElapsed:0,left=SPRINT.daysTotal-SPRINT.daysElapsed,proj=Math.min(total,done+perDay*left),pct=total?proj/total*100:0;
  return {T,total,done,perDay,left,proj,pct};}
function sprintCompletion(){
  const {total,done,perDay,left,proj,pct}=sprintTotals();
  const spill=Math.max(0,total-proj), v=pct>=95?['On track','up']:pct>=80?['At risk','down']:['Off track','down'];
  jiraOut(`<div class="wif-out"><div class="wif-stat"><div class="l">Completed</div><div class="v">${done}/${total}</div><div class="wif-delta" style="color:var(--muted)">${(done/total*100).toFixed(0)}% of scope · pts</div></div>
   <div class="wif-stat proj"><div class="l">Projected at sprint end</div><div class="v">${pct.toFixed(0)}%</div><div class="wif-delta ${v[1]}">${v[0]}</div></div>
   <div class="wif-stat"><div class="l">Velocity</div><div class="v">${perDay.toFixed(1)}</div><div class="wif-delta" style="color:var(--muted)">pts/day · ${left}d left</div></div></div>
   <p style="margin-top:12px">At the current burn rate, ~<b>${spill.toFixed(0)} pts</b> are likely to spill into the next sprint. ${pct<80?'<b>Recommend de-scoping low-priority items and clearing blockers now.</b>':pct<95?'Tighten focus on high-priority tickets to land the commitment.':'Commitment looks achievable.'}</p>`);
}
function sprintRisks(){
  const {T,total,done,perDay,left}=sprintTotals();
  const remaining=total-done, capacity=perDay*left;
  const blocked=T.filter(t=>t.blocked), blockedPts=jsum(blocked.map(t=>t.points));
  const hiOpen=T.filter(t=>t.pri==='high'&&t.status!=='Done');
  const load={}; T.filter(t=>t.status!=='Done').forEach(t=>load[t.dev]=(load[t.dev]||0)+t.points);
  const devN=Object.keys(load).length||1, over=Object.entries(load).sort((a,b)=>b[1]-a[1])[0];
  const aging=T.filter(t=>t.status!=='Done'&&t.ageDays>=SPRINT.daysTotal);
  const risks=[];
  if(remaining>capacity*1.05)risks.push(['high',`<b>Scope exceeds capacity</b> — ${remaining} pts remain but only ~${capacity.toFixed(0)} pts of capacity left (${left}d × ${perDay.toFixed(1)}/day).`]);
  if(blocked.length)risks.push([blockedPts>=10?'high':'med',`<b>${blocked.length} blocked tickets</b> (${blockedPts} pts, ${(blockedPts/total*100).toFixed(0)}% of sprint) stalling progress.`]);
  if(hiOpen.length)risks.push(['high',`<b>${hiOpen.length} high-priority tickets open</b> (${jsum(hiOpen.map(t=>t.points))} pts): ${hiOpen.slice(0,3).map(t=>t.key).join(', ')}.`]);
  if(over&&over[1]>remaining/devN*1.4)risks.push(['med',`<b>${over[0]} is overloaded</b> with ${over[1]} open pts — a single-person bottleneck.`]);
  if(aging.length)risks.push(['med',`<b>${aging.length} tickets older than the sprint length</b>: ${aging.slice(0,3).map(t=>t.key).join(', ')}.`]);
  jiraOut(`<p>Detected <b>${risks.length}</b> sprint risk${risks.length===1?'':'s'}:</p>`+(risks.length?risks.map(r=>`<div class="jira-item"><span class="jpri ${r[0]}">${r[0].toUpperCase()}</span><span class="jt">${r[1]}</span></div>`).join(''):'<p>No material risks — the sprint looks healthy.</p>'));
}
function analyzeBlockers(){
  const T=SPRINT.tickets, b=T.filter(t=>t.blocked), pts=jsum(b.map(t=>t.points)), total=jsum(T.map(t=>t.points));
  if(!b.length){jiraOut('<p>No blocked tickets right now — the sprint is unblocked.</p>');return;}
  jiraOut(`<p><b>${b.length} blockers</b> holding <b>${pts} pts</b> (${(pts/total*100).toFixed(0)}% of the sprint):</p>`+
    b.sort((x,y)=>y.points-x.points).map(t=>`<div class="jira-item"><span class="jira-key">${t.key}</span><span class="jt">${t.summary} · <b>${t.points} pts</b> · ${t.dev} · <i style="color:var(--muted)">${t.blockReason||'blocked'}</i></span><span class="jpri ${t.pri}">${t.pri.toUpperCase()}</span></div>`).join('')+
    `<p style="margin-top:10px;color:var(--muted)">Most are external dependencies — escalate the infra/DBA reviews and request the missing reproduction sample today.</p>`);
}
function releaseSummary(){
  const T=SPRINT.tickets, done=T.filter(t=>t.status==='Done'), pts=jsum(done.map(t=>t.points));
  const byType=k=>done.filter(t=>t.type===k).length, openBugs=T.filter(t=>t.type==='Bug'&&t.status!=='Done');
  jiraOut(`<p style="font-weight:700">${SPRINT.name} — Release Notes (in progress)</p>
   <p><b>${done.length} items shipped</b> · <b>${pts} story points</b> · ${byType('Story')} features, ${byType('Bug')} bug fixes, ${byType('Task')} tasks.</p>
   <p style="font-weight:600;margin:8px 0 4px">Shipped</p>`+
   done.map(t=>`<div class="jira-item"><span class="jira-key">${t.key}</span><span class="jt">${t.summary}</span><span class="chip">${t.type}</span></div>`).join('')+
   (openBugs.length?`<p style="margin-top:10px;color:var(--muted)">Known issues still open: ${openBugs.map(t=>t.key).join(', ')}.</p>`:''));
}
function delayRootCause(){
  const open=SPRINT.tickets.filter(t=>t.status!=='Done');
  const blocked=open.filter(t=>t.blocked), big=open.filter(t=>t.points>=8), aging=open.filter(t=>t.ageDays>=SPRINT.daysTotal);
  const load={}; open.forEach(t=>load[t.dev]=(load[t.dev]||0)+t.points);
  const mean=jsum(Object.values(load))/(Object.keys(load).length||1);
  const over=Object.entries(load).filter(([,p])=>p>=mean*1.4);
  const causes=[];
  if(blocked.length)causes.push(`<b>External dependencies (${blocked.length}):</b> ${blocked.map(t=>t.key+' — '+(t.blockReason||'blocked')).join('; ')}.`);
  if(big.length)causes.push(`<b>Oversized work-in-progress (${big.length}):</b> ${big.map(t=>t.key+' ('+t.points+'pts)').join(', ')} — large stories that should be split.`);
  if(over.length)causes.push(`<b>Concurrency bottleneck:</b> ${over.map(o=>o[0]+' ('+o[1]+' open pts)').join(', ')} is handling too many tickets at once.`);
  if(aging.length)causes.push(`<b>Carry-over (${aging.length}):</b> ${aging.map(t=>t.key).join(', ')} have aged beyond the sprint window.`);
  jiraOut(`<p>Root causes of delay — inferred from ticket age, blockers, size and load:</p><ol style="padding-left:18px;line-height:1.9">${causes.map(c=>`<li>${c}</li>`).join('')}</ol>`);
}
function resourceAllocation(){
  const load={}; SPRINT.tickets.forEach(t=>{load[t.dev]=load[t.dev]||{open:0,done:0}; if(t.status==='Done')load[t.dev].done+=t.points; else load[t.dev].open+=t.points;});
  const devs=Object.keys(load), opens=devs.map(d=>load[d].open), mean=jsum(opens)/devs.length, mx=Math.max(...opens,1);
  const rows=devs.sort((a,b)=>load[b].open-load[a].open).map(d=>{const o=load[d].open,st=o>mean*1.3?'over':o<mean*0.6?'under':'ok',col=st==='over'?'var(--danger)':st==='under'?'var(--warn)':'var(--accent)';
    return `<div class="ins-corr"><span class="cc">${d}</span><span class="cbar"><i style="width:${(o/mx*100).toFixed(0)}%;background:${col}"></i></span><span class="cv mono" style="color:${col}">${o} open · ${st}</span></div>`;}).join('');
  const over=devs.filter(d=>load[d].open>mean*1.3), under=devs.filter(d=>load[d].open<mean*0.6);
  const sug=over.length&&under.length?`<b>Rebalance:</b> move ~${Math.round(load[over[0]].open-mean)} pts from <b>${over[0]}</b> to <b>${under.join(' / ')}</b> to even out delivery risk.`:'Load is reasonably balanced across the team.';
  jiraOut(`<p>Open workload by developer (team mean ${mean.toFixed(0)} pts):</p>${rows}<p style="margin-top:10px">${sug}</p>`);
}
function criticalTickets(){
  const open=SPRINT.tickets.filter(t=>t.status!=='Done');
  const scored=open.map(t=>({t,s:(PRIW[t.pri]||1)*10+(t.blocked?15:0)+t.points+t.ageDays})).sort((a,b)=>b.s-a.s).slice(0,6);
  jiraOut(`<p>Tickets ranked by criticality (priority + blocked + size + age):</p>`+
    scored.map(({t,s})=>`<div class="jira-item"><span class="jira-key">${t.key}</span><span class="jt">${t.summary} · ${t.points}pts · ${t.dev} · age ${t.ageDays}d${t.blocked?' · <span style="color:var(--danger)">blocked</span>':''}</span><span class="jpri ${t.pri}">★ ${s}</span></div>`).join(''));
}
function devProductivity(){
  const v=SPRINT.velocity, devs=Object.keys(v), mx=Math.max(...devs.flatMap(d=>v[d]),1);
  const curDone={}; SPRINT.tickets.filter(t=>t.status==='Done').forEach(t=>curDone[t.dev]=(curDone[t.dev]||0)+t.points);
  const rows=devs.map(d=>{const h=v[d],trend=h[h.length-1]-h[h.length-2],pct=h[h.length-2]?(trend/h[h.length-2]*100):0;
    const bars=h.map(x=>`<span title="${x} pts" style="display:inline-block;width:10px;height:${Math.max(4,Math.round(x/mx*26))}px;background:var(--brand);border-radius:2px;margin-right:3px;vertical-align:bottom"></span>`).join('');
    return `<div class="ins-corr"><span class="cc">${d}</span><span class="cbar" style="background:none;overflow:visible;display:flex;align-items:flex-end;height:28px">${bars}</span><span class="cv mono" style="color:${trend>=0?'var(--accent)':'var(--danger)'}">${trend>=0?'▲':'▼'} ${Math.abs(pct).toFixed(0)}% · ${curDone[d]||0} this spr</span></div>`;}).join('');
  jiraOut(`<p>Completed story points across the last 3 sprints (trend vs prior sprint):</p>${rows}<p style="margin-top:10px;color:var(--muted)">Rising: ${devs.filter(d=>v[d][2]>=v[d][1]).join(', ')||'—'} · Declining: ${devs.filter(d=>v[d][2]<v[d][1]).join(', ')||'—'}. Pair declining devs with rising ones and check their queues for blockers.</p>`);
}
function execReport(){
  const {T,total,done,perDay,left,pct}=sprintTotals();
  const blocked=T.filter(t=>t.blocked), hiOpen=T.filter(t=>t.pri==='high'&&t.status!=='Done');
  const load={}; T.filter(t=>t.status!=='Done').forEach(t=>load[t.dev]=(load[t.dev]||0)+t.points);
  const over=Object.entries(load).sort((a,b)=>b[1]-a[1])[0];
  const verdict=pct>=95?'On track':pct>=80?'At risk':'Off track';
  jiraOut(`<p style="font-weight:700;font-size:15px">${SPRINT.name} — Executive Project Report</p>
   <p style="color:var(--muted);font-size:12px;margin-top:2px">Day ${SPRINT.daysElapsed} of ${SPRINT.daysTotal} · generated ${new Date().toLocaleDateString()}</p>
   <ul style="line-height:1.9;padding-left:18px">
   <li><b>Status — ${verdict}:</b> ${done}/${total} pts done (${(done/total*100).toFixed(0)}%), projected <b>${pct.toFixed(0)}%</b> by sprint end at ${perDay.toFixed(1)} pts/day (${left}d left).</li>
   <li><b>Risk:</b> ${blocked.length} blockers (${jsum(blocked.map(t=>t.points))} pts) and ${hiOpen.length} high-priority tickets still open.</li>
   <li><b>Bottleneck:</b> ${over?over[0]+' carries '+over[1]+' open pts':'load balanced'}.</li>
   <li><b>Recommendation:</b> ${pct<80?'De-scope low-priority items, clear external blockers, and rebalance load to protect high-priority commitments.':'Maintain focus on high-priority tickets and monitor blockers daily.'}</li>
   </ul>`);
}
function askJiraAI(){
  const q=(document.getElementById('barJira').value||'').trim(); if(!q)return; const ql=q.toLowerCase();
  if(/^(raise|create|log|file|open|add)\b/.test(ql)){jiraRaise();return;}
  if(/risk/.test(ql))sprintRisks();
  else if(/complet|finish|will we|on track|burn|deliver/.test(ql))sprintCompletion();
  else if(/block/.test(ql))analyzeBlockers();
  else if(/release|ship|notes/.test(ql))releaseSummary();
  else if(/delay|late|behind|root cause|why.*slow/.test(ql))delayRootCause();
  else if(/resource|allocat|capacity|workload|rebalanc|who.*work/.test(ql))resourceAllocation();
  else if(/critical|important|priorit|urgent/.test(ql))criticalTickets();
  else if(/productiv|velocity|developer|throughput|dev /.test(ql))devProductivity();
  else if(/exec|report|status report|summary|overview/.test(ql))execReport();
  else { const T=SPRINT.tickets; jiraOut(`<p>${SPRINT.name}: <b>${T.length}</b> tickets · <b>${jsum(T.map(t=>t.points))}</b> pts · ${T.filter(t=>t.status==='Done').length} done · ${T.filter(t=>t.blocked).length} blocked. Try: sprint risks, predict completion, blockers, release summary, delay root causes, resource allocation, critical tickets, dev productivity, or exec report.</p>`); }
  document.getElementById('barJira').value='';
}
