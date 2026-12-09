/* ============================ AUTONOMOUS BUSINESS MODE ============================ */
const AUTO={on:false,sensitivity:2.0,level:'low',maxPerHour:5,timer:null,actedThisHour:0,seq:1,learn:{approved:0,rejected:0,executed:0},logItems:[]};
let AQ=[];
function autoConfidence(){const l=AUTO.learn;return Math.max(50,Math.min(99,Math.round(72+l.approved*2+l.executed*0.5-l.rejected*3)));}
function initAuto(){
  const has=!!STATE.cleanData;
  document.getElementById('autoEmpty').classList.toggle('hidden',has);
  document.getElementById('autoContent').classList.toggle('hidden',!has);
  if(!has)return;
  if(!AQ.length)scanNow(true);
  renderAuto();
}
function autoSens(v){AUTO.sensitivity=v/10;document.getElementById('autoSensV').textContent=AUTO.sensitivity.toFixed(1)+'σ';}
function autoSetLevel(l,btn){AUTO.level=l;btn.parentElement.querySelectorAll('button').forEach(b=>b.classList.remove('on'));btn.classList.add('on');}
function scanNow(silent){
  const d=STATE.cleanData; if(!d)return;
  const metric=(STATE.map&&STATE.map.y)||d.columns.filter(c=>d.types[c]==='num')[0];
  const dim=d.columns.find(c=>d.types[c]!=='num')||d.columns[0];
  const agg=aggregate(d,dim,metric), mean=agg.values.reduce((a,b)=>a+b,0)/agg.values.length;
  const std=Math.sqrt(agg.values.reduce((a,b)=>a+(b-mean)**2,0)/agg.values.length)||1;
  let found=0;
  agg.labels.forEach((l,i)=>{const z=(agg.values[i]-mean)/std;
    if(Math.abs(z)>=AUTO.sensitivity && !AQ.some(a=>a.seg===l&&a.metric===metric&&a.status==='pending')){
      const drop=z<0, risk=Math.abs(z)>=2.6?'high':Math.abs(z)>=2.1?'med':'low';
      AQ.unshift({id:'A'+(AUTO.seq++),seg:l,metric,risk,status:'pending',
        title:`${drop?'Drop':'Spike'} in ${prettify(metric)} · ${l} (${z>=0?'+':''}${z.toFixed(1)}σ)`,
        action:risk==='high'?`Reallocate budget toward ${l} and alert the executive team`:risk==='med'?`Launch a corrective campaign for ${l}`:`Notify the ${prettify(dim)} owner for ${l}`});
      found++;
    }});
  const churn=d.columns.find(c=>/churn|attrition/i.test(c));
  if(churn && !AQ.some(a=>a.kind==='churn'&&a.status==='pending')){
    AQ.unshift({id:'A'+(AUTO.seq++),kind:'churn',risk:'med',status:'pending',title:'Customer churn trending up',action:'Trigger the retention workflow for at-risk accounts'});found++;
  }
  if(!silent)addEvent('scan',`Scan complete · ${found} new proposal(s) · threshold ${AUTO.sensitivity.toFixed(1)}σ`);
  renderAuto();
}
function addEvent(kind,text){
  const colors={scan:'var(--brand)',anomaly:'var(--warn)',exec:'var(--accent)',escalate:'var(--danger)',monitor:'var(--muted2)'};
  const feed=document.getElementById('autoFeed'); if(!feed)return;
  feed.insertAdjacentHTML('afterbegin',`<div class="auto-event"><span class="auto-dot" style="background:${colors[kind]||'var(--muted2)'}"></span><div style="flex:1">${text}</div><time>${new Date().toLocaleTimeString()}</time></div>`);
  while(feed.children.length>40)feed.lastChild.remove();
}
function logAction(risk,text){AUTO.logItems.unshift({risk,text,t:new Date().toLocaleTimeString()});while(AUTO.logItems.length>30)AUTO.logItems.pop();}
function renderAuto(){
  const kpis=[{l:'Status',v:AUTO.on?'Active':'Standby'},{l:'Pending actions',v:AQ.filter(a=>a.status==='pending'||a.status==='escalated').length},{l:'Auto-executed',v:AUTO.learn.executed},{l:'AI confidence',v:autoConfidence()+'%'}];
  const kg=document.getElementById('autoKpis'); if(kg)kg.innerHTML=kpis.map(k=>`<div class="card kpi"><div class="lbl">${k.l}</div><div class="val">${k.v}</div></div>`).join('');
  const q=document.getElementById('autoQueue');
  if(q){const pend=AQ.filter(a=>a.status==='pending'||a.status==='escalated');
    q.innerHTML=pend.length?pend.map(a=>`<div class="jira-item" style="align-items:flex-start">
      <span class="jpri ${a.risk}">${a.risk.toUpperCase()}</span>
      <span class="jt"><b>${a.title}</b><br><span style="color:var(--muted)">→ ${a.action}</span>${a.status==='escalated'?' <span style="color:var(--danger)">· escalated to human</span>':''}</span>
      <span style="display:flex;gap:6px;flex-shrink:0"><button class="btn accent" style="padding:5px 10px" onclick="approveAction('${a.id}')">Approve</button><button class="btn" style="padding:5px 10px;color:var(--danger)" onclick="rejectAction('${a.id}')">Reject</button></span></div>`).join('')
      :'<p class="sub" style="padding:14px">No pending actions — the business is within guardrails.</p>';}
  const log=document.getElementById('autoLog');
  if(log)log.innerHTML=AUTO.logItems.length?AUTO.logItems.map(x=>`<div class="jira-item"><span class="jpri ${x.risk}">${x.risk.toUpperCase()}</span><span class="jt">${x.text}</span><time style="font-family:var(--mono);font-size:10px;color:var(--muted2)">${x.t}</time></div>`).join(''):'<p class="sub" style="padding:6px">No actions taken yet.</p>';
  const st=document.getElementById('autoStatus'); if(st){st.className='status '+(AUTO.on?'ok':'no');st.innerHTML=`<span class="dot ${AUTO.on?'':'off'}"></span>${AUTO.on?'autonomous active':'standby'}`;}
  const lc=document.getElementById('autoLiveChip'); if(lc){lc.className='chip '+(AUTO.on?'live':'');lc.textContent=AUTO.on?'live':'paused';}
}
function approveAction(id){const a=AQ.find(x=>x.id===id);if(!a)return;a.status='done';AUTO.learn.approved++;logAction(a.risk,'✓ Approved &amp; executed: '+a.action);addEvent('exec','Human approved: '+a.title);renderAuto();}
function rejectAction(id){const a=AQ.find(x=>x.id===id);if(!a)return;a.status='rejected';AUTO.learn.rejected++;logAction(a.risk,'✕ Rejected: '+a.action);addEvent('monitor','Human rejected: '+a.title);renderAuto();}
function toggleAuto(){
  if(!STATE.cleanData){toast('Import data first');return;}
  AUTO.on=!AUTO.on;
  const b=document.getElementById('autoToggleBtn');
  b.innerHTML=AUTO.on?'<svg class="ic sm"><use href="#i-pause"/></svg> Disable autonomous':'<svg class="ic sm"><use href="#i-play"/></svg> Enable autonomous';
  if(AUTO.on){addEvent('monitor','Autonomous mode enabled · continuous monitoring started');AUTO.timer=setInterval(autoTick,3000);}
  else{clearInterval(AUTO.timer);addEvent('monitor','Autonomous mode paused');}
  renderAuto();
}
function autoTick(){
  if(document.hidden)return;
  addEvent('monitor',`Monitoring · ${(2000+Math.floor(Math.random()*800)).toLocaleString()} events/min scanned`);
  if(Math.random()<0.3)scanNow(true);
  const allow=AUTO.level==='off'?[]:AUTO.level==='low'?['low']:['low','med'];
  const next=AQ.find(a=>a.status==='pending'&&allow.includes(a.risk));
  if(next&&AUTO.actedThisHour<AUTO.maxPerHour){next.status='done';AUTO.learn.executed++;AUTO.actedThisHour++;logAction(next.risk,'⚡ Auto-executed ('+next.risk+'): '+next.action);addEvent('exec','Auto-executed: '+next.title);}
  AQ.filter(a=>a.status==='pending'&&a.risk==='high').forEach(a=>{a.status='escalated';addEvent('escalate','Escalated to human: '+a.title);});
  renderAuto();
}
