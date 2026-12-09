/* ============================ DRAG & DROP ============================ */
const dz=document.getElementById('dropzone');
['dragover','dragenter'].forEach(e=>dz.addEventListener(e,ev=>{ev.preventDefault();dz.classList.add('drag');}));
['dragleave','drop'].forEach(e=>dz.addEventListener(e,ev=>{ev.preventDefault();dz.classList.remove('drag');}));
dz.addEventListener('drop',ev=>{const f=ev.dataTransfer.files[0]; if(f)handleFile(f);});

/* ============================ INIT ============================ */
loadStore();
ensureRBAC(); updateTopbarUser();
renderConnections(); renderJira(); renderSources(); renderRecents();
document.getElementById('sbBar').style.width='0%';

/* restore AI preferences */
try{
  const m=localStorage.getItem('app.model'); if(m) setModelQuiet(m);
  const ef=localStorage.getItem('app.effort'); if(ef!==null){STATE.effort=ef; const s=document.getElementById('effortSelect'); if(s)s.value=ef;}
}catch(e){}

/* connect to the backend: auth, server-side storage, Claude status */
(async function boot(){
  const ok=await Backend.init();
  if(ok){
    try{ await Backend.hydrate(); saveStore(); renderSources(); renderRecents(); }
    catch(e){ toast('Could not load server data — showing browser copy ('+e.message+')'); }
    if(Backend.authEnabled && Backend.user){
      const av=document.getElementById('topAvatar');
      av.title=Backend.user.name+' ('+Backend.user.role+') — click to sign out';
      av.style.cursor='pointer'; av.onclick=()=>{ if(confirm('Sign out?')) Backend.logout(); };
    }
  }else if(!Backend.authEnabled){
    toast('Backend offline — working in browser-only mode');
  }
  await AIEngine.refreshStatus(false);
  document.getElementById('sbBar').style.width=AIEngine.ready?'100%':'8%';
})();
