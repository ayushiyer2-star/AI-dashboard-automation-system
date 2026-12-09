/* ============================ WHAT-IF ANALYSIS ============================ */
function initWhatIf(){
  const has=!!STATE.cleanData;
  document.getElementById('wifEmpty').classList.toggle('hidden',has);
  document.getElementById('wifContent').classList.toggle('hidden',!has);
  if(!has)return;
  const numCols=STATE.cleanData.columns.filter(c=>STATE.cleanData.types[c]==='num');
  const def=(STATE.map&&STATE.map.y&&numCols.includes(STATE.map.y))?STATE.map.y:numCols[0];
  fillSelect('wifTarget',numCols,def);
  buildLevers();
}
function pearson(d,a,b){
  const ai=d.columns.indexOf(a), bi=d.columns.indexOf(b);
  const xs=d.rows.map(r=>parseFloat(r[ai])||0), ys=d.rows.map(r=>parseFloat(r[bi])||0);
  const n=xs.length||1, mx=xs.reduce((s,v)=>s+v,0)/n, my=ys.reduce((s,v)=>s+v,0)/n;
  let num=0,dx=0,dy=0;
  for(let i=0;i<xs.length;i++){const a2=xs[i]-mx,b2=ys[i]-my;num+=a2*b2;dx+=a2*a2;dy+=b2*b2;}
  const den=Math.sqrt(dx*dy); return den?Math.max(-1,Math.min(1,num/den)):0;
}
function leverHTML(driver,name,r,isDirect){
  const er=(r>=0?'+':'')+r.toFixed(2);
  return `<div class="wif-lever" data-driver="${driver}" data-elastic="${isDirect?1:r.toFixed(4)}">
    <div class="wif-lh"><span class="nm">${name}</span><span class="wif-elastic ${(!isDirect&&r<0)?'neg':''}">${isDirect?'direct':'r '+er}</span></div>
    <div class="wif-row"><input type="range" class="wif" min="-50" max="100" value="0" step="1" oninput="updateLeverLabel(this);recomputeWIF()"><span class="wif-lv">0%</span></div></div>`;
}
function buildLevers(){
  const d=STATE.cleanData; const target=document.getElementById('wifTarget').value;
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const drivers=numCols.filter(c=>c!==target);
  let html=leverHTML('__direct__','Direct change to '+prettify(target),1,true);
  drivers.forEach(c=>html+=leverHTML(c,prettify(c),pearson(d,c,target),false));
  document.getElementById('wifLevers').innerHTML=html;
  recomputeWIF();
}
function updateLeverLabel(s){
  const v=+s.value, lab=s.parentElement.querySelector('.wif-lv');
  lab.textContent=(v>0?'+':'')+v+'%'; lab.className='wif-lv '+(v>0?'up':v<0?'down':'');
}
function recomputeWIF(){
  const d=STATE.cleanData; if(!d)return;
  const target=document.getElementById('wifTarget').value;
  const base=colVals(d,target).reduce((a,b)=>a+b,0);
  let effect=0; const contrib=[];
  document.querySelectorAll('#wifLevers .wif-lever').forEach(L=>{
    const el=parseFloat(L.dataset.elastic)||0, pct=(+L.querySelector('input').value)/100;
    const c=el*pct; effect+=c;
    contrib.push({name:L.querySelector('.nm').textContent,c});
  });
  const eff=Math.max(-0.95,effect);
  const proj=base*(1+eff), delta=proj-base, pct=base?((delta/base)*100).toFixed(1):'0';
  document.getElementById('wifOut').innerHTML=`
    <div class="wif-stat"><div class="l">Baseline ${prettify(target)}</div><div class="v">${fmt(base)}</div><div class="wif-delta" style="color:var(--muted)">current total</div></div>
    <div class="wif-stat proj"><div class="l">Projected</div><div class="v">${fmt(proj)}</div><div class="wif-delta ${delta>=0?'up':'down'}">${delta>=0?'▲':'▼'} ${delta>=0?'+':''}${fmt(delta)} (${delta>=0?'+':''}${pct}%)</div></div>`;
  document.getElementById('wifSub').textContent=`Net ${(eff*100>=0?'+':'')}${(eff*100).toFixed(1)}% modelled change to ${prettify(target)}`;

  // baseline vs scenario by dimension
  let group=(STATE.map&&STATE.map.x&&d.types[STATE.map.x]!=='num')?STATE.map.x:d.columns.find(c=>d.types[c]!=='num');
  const agg=group?aggregate(d,group,target):{labels:['Total'],values:[base]};
  if(window._wifChart)window._wifChart.destroy();
  window._wifChart=new Chart(document.getElementById('wifChart'),{type:'bar',
    data:{labels:agg.labels,datasets:[
      {label:'Baseline',data:agg.values,backgroundColor:'rgba(255,255,255,.16)',borderRadius:4},
      {label:'Scenario',data:agg.values.map(v=>v*(1+eff)),backgroundColor:'#4f46e5',borderRadius:4}
    ]},
    options:{responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#586b86',boxWidth:12,font:{size:11}}}},
      scales:{x:{ticks:{color:'#586b86',font:{size:10}},grid:{display:false}},y:{ticks:{color:'#586b86'},grid:{color:'rgba(20,40,90,.07)'}}}}
  });

  // driver contributions (center-origin bars)
  const maxAbs=Math.max(0.0001,...contrib.map(c=>Math.abs(c.c)));
  document.getElementById('wifContrib').innerHTML=contrib.map(c=>{
    const w=(Math.abs(c.c)/maxAbs*48).toFixed(1), pos=c.c>=0;
    return `<div class="wif-contrib-row"><div class="cn">${c.name}</div>
      <div class="wif-cbar"><i style="${pos?`left:50%;width:${w}%;background:var(--accent)`:`right:50%;width:${w}%;background:var(--danger)`}"></i></div>
      <div class="wif-cv" style="color:${c.c===0?'var(--muted)':pos?'var(--accent)':'var(--danger)'}">${pos?'+':''}${fmt(base*c.c)}</div></div>`;
  }).join('');
}
function wifPreset(kind,btn){
  document.querySelectorAll('#view-whatif .pill-toggle button').forEach(b=>b.classList.remove('on'));
  btn.classList.add('on');
  const mag={pessimistic:-20,base:0,optimistic:25}[kind];
  document.querySelectorAll('#wifLevers .wif-lever').forEach(L=>{
    const el=parseFloat(L.dataset.elastic)||0, s=L.querySelector('input');
    let v=mag;
    if(kind!=='base' && L.dataset.driver!=='__direct__' && el<0) v=-v; // move negatively-correlated drivers the helpful way
    s.value=v; updateLeverLabel(s);
  });
  recomputeWIF();
}
function wifReset(){
  document.querySelectorAll('#wifLevers input[type=range]').forEach(s=>{s.value=0;updateLeverLabel(s);});
  document.querySelectorAll('#view-whatif .pill-toggle button').forEach(b=>b.classList.toggle('on',b.textContent==='Base'));
  recomputeWIF();
}
