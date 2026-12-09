/* ============================ ACCESS CONTROL (RBAC) — role-based sharing ============================ */
const ROLE_PERM={
  Admin:{view:1,edit:1,share:1,delete:1,manage:1},
  Editor:{view:1,edit:1,share:1,delete:0,manage:0},
  Viewer:{view:1,edit:0,share:0,delete:0,manage:0}
};
const PERMS=[['view','View'],['edit','Edit'],['share','Share'],['delete','Delete'],['manage','Manage members']];
let ME_EMAIL='aria@acme.com';
function switchUser(email){
  const m=STORE.members.find(x=>x.email===email); if(!m)return;
  if(m.status==='invited'){m.status='active';toast(m.name+' accepted the invitation');}
  ME_EMAIL=email; saveStore(); updateTopbarUser();
  if(document.getElementById('view-rbac').classList.contains('show'))renderRBAC();
  toast('Signed in as '+m.name+' · '+m.role);
}
function activateMember(email){const m=STORE.members.find(x=>x.email===email);if(m){m.status='active';saveStore();renderRBAC();toast(m.name+' activated');}}
function updateTopbarUser(){
  const me=(STORE.members||[]).find(x=>x.email===ME_EMAIL);
  const av=document.getElementById('topAvatar'); if(!av)return;
  av.textContent=me?initials(me.name):'AR';
  av.title=me?(me.name+' · '+me.role):'';
}
function ensureRBAC(){
  if(!STORE.members||!STORE.members.length)STORE.members=[
    {name:'Aria Reyes',email:'aria@acme.com',role:'Admin'},
    {name:'Marcus Kim',email:'marcus@acme.com',role:'Editor'},
    {name:'Lena Ortiz',email:'lena@acme.com',role:'Viewer'},
    {name:'Sam Rao',email:'sam@acme.com',role:'Viewer'}];
  if(!STORE.shares)STORE.shares={};
  saveStore();
}
function myRole(){const m=(STORE.members||[]).find(x=>x.email===ME_EMAIL);return m?m.role:'Admin';}
function can(p){return !!(ROLE_PERM[myRole()]||{})[p];}
function roleClass(r){r=(r||'').toLowerCase();return r==='admin'?'high':r==='editor'?'med':'low';}
function initials(n){return (n||'?').split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();}
function avatar(n){return `<div style="width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:700;color:#fff;background:linear-gradient(135deg,#6d8bff,#a855f7);flex-shrink:0">${initials(n)}</div>`;}
function shareLink(id){return location.origin+'/s/'+id;}
function copyShare(id){try{navigator.clipboard.writeText(shareLink(id));}catch(e){}toast('Link copied · '+shareLink(id));}
function viewShared(id){if(!can('view')){toast('You do not have view access');return;}openStoredDashboard(id);toast('Opened shared dashboard');}
function initRBAC(){ensureRBAC();renderRBAC();}
function renderRBAC(){
  const role=myRole(), me=STORE.members.find(x=>x.email===ME_EMAIL);
  document.getElementById('rbacMe').innerHTML=`<div class="card"><div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">${avatar(me?me.name:'You')}
    <div style="flex:1;min-width:220px"><span id="rbacMyName"><b style="font-size:15px">${me?me.name:'You'}</b>
      <button class="btn" style="padding:3px 9px;font-size:11px;margin-left:6px" title="Edit your username" onclick="editMyName()">✎ Edit name</button></span>
      <span class="jpri ${roleClass(role)}" style="margin-left:6px">${role.toUpperCase()}</span>
      <div style="font-size:12px;color:var(--muted);margin-top:3px">You can: ${PERMS.filter(p=>can(p[0])).map(p=>p[1]).join(' · ')||'—'}</div></div>
    <label style="font-size:11px;color:var(--muted2);text-align:right">Signed in as<br>
      <select class="inp" style="width:210px;height:36px;margin-top:4px" onchange="switchUser(this.value)">${STORE.members.map(x=>`<option value="${x.email}" ${x.email===ME_EMAIL?'selected':''}>${x.name} · ${x.role}</option>`).join('')}</select></label>
    </div></div>`;
  document.getElementById('rbacMatrix').innerHTML=`<table class="dt" style="width:100%"><thead><tr><th>Role</th>${PERMS.map(p=>`<th style="text-align:center">${p[1]}</th>`).join('')}</tr></thead><tbody>
    ${Object.keys(ROLE_PERM).map(r=>`<tr><td><b>${r}</b></td>${PERMS.map(p=>`<td style="text-align:center;color:${ROLE_PERM[r][p[0]]?'var(--accent)':'var(--muted2)'};font-weight:700">${ROLE_PERM[r][p[0]]?'✓':'—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const canManage=can('manage');
  document.getElementById('rbacMembersSub').textContent=canManage?'Assign a role to each person':'Only Admins can change roles';
  document.getElementById('rbacMembers').innerHTML=STORE.members.map(m=>{const invited=m.status==='invited';
    return `<div class="jira-item" style="align-items:center;gap:11px">${avatar(m.name)}
    <span class="jt"><b>${m.name}</b>${m.email===ME_EMAIL?' <span style="color:var(--brand2)">(you)</span>':''}${invited?' <span class="jpri med" style="margin-left:4px">INVITED</span>':''}<br><span style="color:var(--muted);font-size:11px">${m.email}</span></span>
    ${canManage?`<select class="inp" style="width:118px;height:34px;padding:0 10px" onchange="setMemberRole('${m.email}',this.value)">${Object.keys(ROLE_PERM).map(r=>`<option ${m.role===r?'selected':''}>${r}</option>`).join('')}</select>`:`<span class="jpri ${roleClass(m.role)}">${m.role.toUpperCase()}</span>`}
    ${canManage&&invited?`<button class="btn" style="padding:5px 9px" onclick="resendInvite('${m.email}')">Resend</button><button class="btn accent" style="padding:5px 9px" onclick="activateMember('${m.email}')">Activate</button>`:''}
    ${canManage&&m.email!==ME_EMAIL?`<button class="btn" style="padding:5px 9px;color:var(--danger)" onclick="removeMember('${m.email}')">Remove</button>`:''}</div>`;}).join('')
    +(canManage?`<button class="btn primary" style="margin-top:14px" onclick="openInviteModal()"><svg class="ic sm"><use href="#i-plus"/></svg> Invite user by email</button>`:'');
  const el=document.getElementById('rbacShares'), dbs=STORE.dashboards||[];
  if(!dbs.length){el.innerHTML='<p class="sub" style="padding:6px">No dashboards yet — create one, then share it with a role.</p>';return;}
  el.innerHTML=dbs.map(db=>{
    const grants=STORE.shares[db.id]||[];
    const opts=STORE.members.filter(m=>m.email!==ME_EMAIL&&!grants.some(g=>g.email===m.email)).map(m=>`<option value="${m.email}">${m.name}</option>`).join('');
    return `<div class="conn" style="align-items:stretch;margin-bottom:12px;flex-direction:column">
      <div style="display:flex;align-items:center;gap:12px;width:100%">
        <div class="ci"><svg class="ic"><use href="#i-chart"/></svg></div>
        <div class="cinfo"><b>${db.name}</b><div>${db.rows} rows · ${db.charts.length} charts · <code class="k">${shareLink(db.id)}</code></div></div>
        <div style="display:flex;gap:6px"><button class="btn" style="padding:5px 10px" onclick="copyShare('${db.id}')">Copy link</button><button class="btn accent" style="padding:5px 10px" onclick="viewShared('${db.id}')">Open</button></div></div>
      <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)">
        <div style="font-size:11px;color:var(--muted2);font-weight:700;letter-spacing:.5px;text-transform:uppercase;margin-bottom:8px">Who has access</div>
        <div style="display:flex;align-items:center;gap:10px;padding:4px 0"><span style="flex:1;font-size:12.5px">${me?me.name:'You'} <span style="color:var(--muted)">· owner</span></span><span class="jpri high">OWNER</span></div>
        ${grants.map(g=>{const mm=STORE.members.find(x=>x.email===g.email)||{name:g.email};return `<div style="display:flex;align-items:center;gap:10px;padding:4px 0"><span style="flex:1;font-size:12.5px">${mm.name} <span style="color:var(--muted)">· ${g.email}</span></span><span class="jpri ${roleClass(g.role)}">${g.role.toUpperCase()}</span>${can('share')?`<button class="btn" style="padding:3px 8px;color:var(--danger)" onclick="revokeAccess('${db.id}','${g.email}')">Revoke</button>`:''}</div>`;}).join('')}
        ${can('share')?`<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><select class="inp" id="gm_${db.id}" style="flex:1;min-width:140px">${opts||'<option value="">Everyone added</option>'}</select><select class="inp" id="gr_${db.id}" style="width:110px"><option>Viewer</option><option>Editor</option></select><button class="btn primary" onclick="grantAccess('${db.id}')">Grant access</button></div>`:'<p style="font-size:11.5px;color:var(--muted2);margin-top:8px">Your role does not permit sharing.</p>'}
      </div></div>`;}).join('');
}
function setMemberRole(email,role){if(!can('manage')){toast('Only Admins can change roles');renderRBAC();return;}const m=STORE.members.find(x=>x.email===email);if(m){m.role=role;saveStore();renderRBAC();toast(m.name+' is now '+role);}}
function inviteRoleDesc(role){return role==='Admin'?'Full control — manage members, dashboards and sharing.':role==='Editor'?'Can view, edit and share dashboards.':'Can only view dashboards shared with them.';}
function openInviteModal(){
  if(!can('manage')){toast('Only Admins can invite users');return;}
  document.getElementById('inviteEmail').value='';
  document.getElementById('inviteRole').value='Viewer';
  document.getElementById('inviteMsg').value='';
  document.getElementById('inviteRoleHint').textContent=inviteRoleDesc('Viewer');
  document.getElementById('inviteModal').classList.add('show');
  setTimeout(()=>document.getElementById('inviteEmail').focus(),60);
}
function closeInviteModal(){document.getElementById('inviteModal').classList.remove('show');}
function sendInviteFromModal(){
  if(!can('manage')){toast('Only Admins can invite users');return;}
  const email=(document.getElementById('inviteEmail').value||'').trim();
  const role=document.getElementById('inviteRole').value;
  const msg=(document.getElementById('inviteMsg').value||'').trim();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){toast('Enter a valid email address');return;}
  if(STORE.members.some(m=>m.email.toLowerCase()===email.toLowerCase())){toast('That person is already a member');return;}
  const name=email.split('@')[0].replace(/[._]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  STORE.members.push({name,email,role,status:'invited',invitedAt:Date.now()});
  saveStore(); renderRBAC(); closeInviteModal();
  sendInvite(email,role,msg);
}
/* ---- profile: edit your own username ---- */
function editMyName(){
  const me=STORE.members.find(x=>x.email===ME_EMAIL); if(!me)return;
  document.getElementById('rbacMyName').innerHTML=
    `<input class="inp" id="myNameInput" value="${me.name.replace(/"/g,'&quot;')}" maxlength="40" style="width:190px;height:34px;display:inline-block">
     <button class="btn primary" style="padding:6px 12px;margin-left:6px" onclick="saveMyName()">Save</button>`;
  const inp=document.getElementById('myNameInput');
  inp.focus(); inp.select();
  inp.onkeydown=e=>{if(e.key==='Enter')saveMyName(); if(e.key==='Escape')renderRBAC();};
}
function saveMyName(){
  const v=(document.getElementById('myNameInput').value||'').trim();
  if(v.length<2){toast('Enter a name (at least 2 characters)');return;}
  const me=STORE.members.find(x=>x.email===ME_EMAIL); if(!me)return;
  me.name=v; saveStore(); updateTopbarUser(); renderRBAC();
  toast('Username updated to '+v);
}

/* ---- invitation delivery: email app · Gmail · copy ---- */
let MAIL={to:'',subject:'',body:''};
function sendInvite(email,role,msg){
  const inviter=(STORE.members.find(m=>m.email===ME_EMAIL)||{}).name||'A workspace admin';
  const link=location.origin+'/join?e='+encodeURIComponent(email)+'&role='+encodeURIComponent(role);
  const subject='You’re invited to the analytics workspace · Role: '+role;
  const body=`Hi,\n\n${inviter} has invited you to the analytics workspace as a ${role}.\n${inviteRoleDesc(role)}\n\nAccept your invitation:\n${link}\n`+
    (msg?`\nMessage from ${inviter}:\n"${msg}"\n`:'')+`\n— Sent from Dashboard Automation`;
  MAIL={to:email,subject,body};
  document.getElementById('mailTo').textContent=email;
  document.getElementById('mailSubject').textContent=subject;
  document.getElementById('mailBody').value=body;
  document.getElementById('mailPreviewModal').classList.add('show');
}
function mailCurrentBody(){MAIL.body=document.getElementById('mailBody').value;return MAIL;}
function mailViaApp(){
  const m=mailCurrentBody();
  window.location.href='mailto:'+m.to+'?subject='+encodeURIComponent(m.subject)+'&body='+encodeURIComponent(m.body);
  toast('Opening your email app… press Send there');
}
function mailViaGmail(){
  const m=mailCurrentBody();
  window.open('https://mail.google.com/mail/?view=cm&fs=1&to='+encodeURIComponent(m.to)+'&su='+encodeURIComponent(m.subject)+'&body='+encodeURIComponent(m.body),'_blank');
  toast('Opening Gmail compose in a new tab');
}
function mailCopy(){
  const m=mailCurrentBody();
  const text='To: '+m.to+'\nSubject: '+m.subject+'\n\n'+m.body;
  const done=()=>toast('Invitation copied — paste into any email');
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(done).catch(()=>{fallbackCopy(done);});}
  else fallbackCopy(done);
  function fallbackCopy(cb){const ta=document.getElementById('mailBody');ta.focus();ta.select();try{document.execCommand('copy');}catch(e){}cb();}
}
function closeMailPreview(){document.getElementById('mailPreviewModal').classList.remove('show');}
function resendInvite(email){const m=STORE.members.find(x=>x.email===email);if(m){sendInvite(email,m.role,'');}}
function removeMember(email){if(!can('manage')){toast('Only Admins can remove members');return;}STORE.members=STORE.members.filter(m=>m.email!==email);Object.keys(STORE.shares).forEach(k=>STORE.shares[k]=(STORE.shares[k]||[]).filter(g=>g.email!==email));saveStore();renderRBAC();toast('Member removed');}
function grantAccess(dashId){if(!can('share')){toast('Your role does not permit sharing');return;}const email=document.getElementById('gm_'+dashId).value,role=document.getElementById('gr_'+dashId).value;if(!email){toast('No member to add');return;}STORE.shares[dashId]=STORE.shares[dashId]||[];if(!STORE.shares[dashId].some(g=>g.email===email))STORE.shares[dashId].push({email,role});saveStore();renderRBAC();const mm=STORE.members.find(x=>x.email===email);toast('Shared with '+(mm?mm.name:email)+' as '+role);}
function revokeAccess(dashId,email){if(!can('share')){toast('Your role does not permit this');return;}STORE.shares[dashId]=(STORE.shares[dashId]||[]).filter(g=>g.email!==email);saveStore();renderRBAC();toast('Access revoked');}
function shareCurrent(){
  ensureRBAC();
  if(!can('share')){toast('Your role ('+myRole()+') does not permit sharing');return;}
  if(!STATE.cleanData||!STATE.dashboard){toast('Create or open a dashboard first');nav('dashboard');return;}
  let rec=STORE.dashboards.find(x=>x.datasetId===STATE.datasetId && x.name===STATE.dashboard.name);
  if(!rec){storeDashboard();rec=STORE.dashboards.find(x=>x.datasetId===STATE.datasetId && x.name===STATE.dashboard.name);}
  if(rec){STORE.shares[rec.id]=STORE.shares[rec.id]||[];saveStore();}
  nav('rbac'); toast('Dashboard added to Access Control — grant roles below');
}
