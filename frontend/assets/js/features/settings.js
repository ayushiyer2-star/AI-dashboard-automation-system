/* ============================ SETTINGS ============================ */
function openSettings(){nav('settings');}
function changeModel(){
  const v=document.getElementById('modelSelect').value;
  document.getElementById('customModelFld').classList.toggle('hidden', v!=='__custom');
  if(v!=='__custom') setModel(v);
}
function customModelApply(){const v=document.getElementById('customModel').value.trim(); if(v)setModel(v);}
function setModel(m){
  STATE.model=m;
  ['aiModelLabel','pbModel','sbModel'].forEach(id=>{const e=document.getElementById(id); if(e)e.textContent=m;});
  try{localStorage.setItem('app.model',m);}catch(e){}
  toast('AI model set to '+m);
}
function setEffort(v){STATE.effort=v; try{localStorage.setItem('app.effort',v);}catch(e){} toast('Reasoning effort: '+(v||'server default'));}
async function testClaude(){
  toast('Checking Claude API…');
  const st=await AIEngine.refreshStatus(true);
  toast(st&&st.reachable?('Claude OK — '+STATE.model):('Claude unavailable — '+((st&&st.detail)||'backend offline')));
}
