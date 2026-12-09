/* ============================ COMPARISON (two datasets) ============================ */
function initComparison(){
  const enough=STORE.datasets.length>=2;
  document.getElementById('cmpEmpty').classList.toggle('hidden',enough);
  document.getElementById('cmpContent').classList.toggle('hidden',!enough);
  if(!enough)return;
  const opts=STORE.datasets.map((ds,i)=>`<option value="${ds.id}">${ds.name}</option>`).join('');
  const a=document.getElementById('cmpA'), b=document.getElementById('cmpB');
  a.innerHTML=opts; b.innerHTML=opts;
  a.selectedIndex=0; b.selectedIndex=Math.min(1,STORE.datasets.length-1);
  refreshCmpMetrics();
  a.onchange=refreshCmpMetrics; b.onchange=refreshCmpMetrics;
  runComparison();
}
function refreshCmpMetrics(){
  const A=STORE.datasets.find(x=>x.id===document.getElementById('cmpA').value);
  const B=STORE.datasets.find(x=>x.id===document.getElementById('cmpB').value);
  if(!A||!B)return;
  const numA=A.columns.filter(c=>A.types[c]==='num');
  const shared=numA.filter(c=>B.columns.includes(c)&&B.types[c]==='num');
  const metrics=shared.length?shared:numA;
  fillSelect('cmpMetric',metrics,metrics[0]);
}
function dsAgg(ds,metric){
  const cat=ds.columns.find(c=>ds.types[c]!=='num')||ds.columns[0];
  const ci=ds.columns.indexOf(cat), vi=ds.columns.indexOf(metric);
  const map={};
  ds.rows.forEach(r=>{const k=r[ci]; map[k]=(map[k]||0)+(parseFloat(r[vi])||0);});
  return {cat,labels:Object.keys(map),values:Object.values(map)};
}
function runComparison(){
  const A=STORE.datasets.find(x=>x.id===document.getElementById('cmpA').value);
  const B=STORE.datasets.find(x=>x.id===document.getElementById('cmpB').value);
  const metric=document.getElementById('cmpMetric').value;
  if(!A||!B||!metric)return;
  const aa=dsAgg(A,metric), bb=dsAgg(B,metric);
  const totA=aa.values.reduce((x,y)=>x+y,0), totB=bb.values.reduce((x,y)=>x+y,0);
  const diff=totB-totA, pct=totA?((diff/totA)*100).toFixed(1):'0';
  const avgA=totA/aa.values.length, avgB=totB/bb.values.length;

  document.getElementById('cmpDelta').innerHTML=`
    <div class="delta-card"><div class="dl"><span class="legend-dot" style="background:#4f46e5"></span>${A.name}</div><div class="dv">${fmt(totA)}</div><div class="dd" style="color:var(--muted)">avg ${fmt(avgA)} · ${aa.labels.length} groups</div></div>
    <div class="delta-card"><div class="dl"><span class="legend-dot" style="background:#0891b2"></span>${B.name}</div><div class="dv">${fmt(totB)}</div><div class="dd" style="color:var(--muted)">avg ${fmt(avgB)} · ${bb.labels.length} groups</div></div>
    <div class="delta-card"><div class="dl">Difference (B − A)</div><div class="dv ${diff>=0?'up':'down'}">${diff>=0?'+':''}${fmt(diff)}</div><div class="dd ${diff>=0?'up':'down'}">${diff>=0?'▲':'▼'} ${Math.abs(pct)}% vs A</div></div>`;

  const labels=[...new Set([...aa.labels,...bb.labels])];
  const mapA=Object.fromEntries(aa.labels.map((l,i)=>[l,aa.values[i]]));
  const mapB=Object.fromEntries(bb.labels.map((l,i)=>[l,bb.values[i]]));
  Object.values(STATE.cmpCharts).forEach(c=>c&&c.destroy&&c.destroy());
  STATE.cmpCharts.bar=new Chart(document.getElementById('cmpChart'),{
    type:'bar',
    data:{labels,datasets:[
      {label:A.name,data:labels.map(l=>mapA[l]||0),backgroundColor:'#4f46e5'},
      {label:B.name,data:labels.map(l=>mapB[l]||0),backgroundColor:'#0891b2'}
    ]},
    options:{responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#586b86',boxWidth:12,font:{size:11}}}},
      scales:{x:{ticks:{color:'#586b86',font:{size:10}},grid:{color:'rgba(20,40,90,.07)'}},y:{ticks:{color:'#586b86'},grid:{color:'rgba(20,40,90,.08)'}}}}
  });
  STATE.cmpCharts.tot=new Chart(document.getElementById('cmpTotalChart'),{
    type:'doughnut',
    data:{labels:[A.name,B.name],datasets:[{data:[totA,totB],backgroundColor:['#4f46e5','#0891b2'],borderColor:'#ffffff',borderWidth:2}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom',labels:{color:'#586b86',boxWidth:12,font:{size:11}}}}}
  });
  document.getElementById('cmpSub').textContent=`${prettify(metric)} · ${A.name} vs ${B.name}`;
}
