/* Set by the AI layer while a report is generated: Claude's narrative (ReportResponse), else null. */
let AI_REPORT=null;
/* ============================ AI PRESENTATION / REPORT GENERATOR ============================ */
function initReports(){
  const has=!!STATE.cleanData;
  document.getElementById('reportsEmpty').classList.toggle('hidden',has);
  document.getElementById('reportsContent').classList.toggle('hidden',!has);
}
function reportFacts(){
  const d=STATE.cleanData;
  const metric=cfoPick(d,['revenue','sales','amount','income','value'],true)||d.columns.filter(c=>d.types[c]==='num')[0];
  const segCol=d.columns.find(c=>d.types[c]!=='num')||d.columns[0];
  const timeCol=d.columns.find(c=>d.types[c]==='date')||d.columns.find(c=>/month|date|period|time|quarter|year/i.test(c))||segCol;
  const seg=aggregate(d,segCol,metric), tot=colVals(d,metric).reduce((a,b)=>a+b,0);
  const mx=seg.values.indexOf(Math.max(...seg.values)), mn=seg.values.indexOf(Math.min(...seg.values));
  const ser=aggregate(d,timeCol,metric); const g=ser.values[0]?((ser.values[ser.values.length-1]-ser.values[0])/ser.values[0]*100):0;
  return {d,metric,segCol,timeCol,seg,tot,mx,mn,ser,g};
}
async function genPPTX(){
  if(!STATE.cleanData){toast('Create a dashboard first');return;}
  if(typeof PptxGenJS==='undefined'){toast('Presentation engine still loading — retry');return;}
  toast('Generating PowerPoint…');
  const f=reportFacts(), name=(STATE.dashboard&&STATE.dashboard.name)||'Dashboard';
  const pptx=new PptxGenJS(); pptx.layout='LAYOUT_WIDE';
  const NAVY='1A2233', BLUE='6D8BFF', PUR='A855F7', GREY='8893A8';
  // 1 title
  let s=pptx.addSlide(); s.background={color:'0B1020'};
  s.addText(name,{x:0.6,y:2.1,w:12,h:1,fontSize:40,bold:true,color:'FFFFFF',fontFace:'Arial'});
  s.addText('AI-generated executive presentation',{x:0.6,y:3.2,w:12,fontSize:16,color:'9FB0E8'});
  s.addText(new Date().toLocaleDateString(),{x:0.6,y:6.6,w:12,fontSize:12,color:GREY});
  // 2 executive summary
  s=pptx.addSlide(); s.addText('Executive Summary',{x:0.6,y:0.4,fontSize:26,bold:true,color:NAVY});
  s.addText([
    {text:`${prettify(f.metric)} totals `,options:{}},{text:fmt(f.tot),options:{bold:true}},
    {text:` across ${f.d.rows.length} records, trending ${f.g>=0?'+':''}${f.g.toFixed(1)}%.`,options:{}},
  ],{x:0.6,y:1.4,w:12,h:0.6,fontSize:16,color:'333333'});
  s.addText([
    {text:'Leading '+prettify(f.segCol)+': ',options:{}},{text:`${f.seg.labels[f.mx]} (${fmt(f.seg.values[f.mx])})`,options:{bold:true,color:BLUE}},
    {text:'   ·   Lagging: ',options:{}},{text:`${f.seg.labels[f.mn]} (${fmt(f.seg.values[f.mn])})`,options:{bold:true,color:'D94436'}},
  ],{x:0.6,y:2.2,w:12,fontSize:15,color:'333333'});
  if(AI_REPORT){
    s.addText(AI_REPORT.executive_summary,{x:0.6,y:3.0,w:12,h:1.6,fontSize:14,color:'333333',valign:'top'});
    s.addText(AI_REPORT.key_findings.map(t=>({text:t,options:{bullet:true}})),{x:0.6,y:4.7,w:12,h:2.3,fontSize:13,color:'333333',valign:'top'});
  }
  // 3 KPIs
  s=pptx.addSlide(); s.addText('Key Metrics',{x:0.6,y:0.4,fontSize:26,bold:true,color:NAVY});
  const nums=f.d.columns.filter(c=>f.d.types[c]==='num').slice(0,4);
  nums.forEach((c,i)=>{const x=0.6+i*3.05; const sum=colVals(f.d,c).reduce((a,b)=>a+b,0);
    s.addShape(pptx.ShapeType.roundRect,{x,y:1.5,w:2.8,h:1.8,fill:{color:'F1F4FB'},line:{color:'DDE3F0'},rectRadius:0.1});
    s.addText(prettify(c),{x,y:1.65,w:2.8,fontSize:11,color:GREY,align:'center'});
    s.addText(fmt(sum),{x,y:2.05,w:2.8,fontSize:26,bold:true,color:NAVY,align:'center'});});
  // 4 chart image (from a live dashboard chart if available)
  const chart=Object.values(STATE.charts).find(Boolean);
  if(chart){ try{ const img=chart.toBase64Image('image/png',1);
    s=pptx.addSlide(); s.addText(prettify(f.metric)+' overview',{x:0.6,y:0.4,fontSize:26,bold:true,color:NAVY});
    s.addImage({data:img,x:1.2,y:1.4,w:10.6,h:5.2}); }catch(e){} }
  // 5 insights + recommendations
  s=pptx.addSlide(); s.addText('AI Insights & Recommendations',{x:0.6,y:0.4,fontSize:26,bold:true,color:NAVY});
  let recs=[]; try{recs=(genRecommendations(insCtx()).match(/<li>([\s\S]*?)<\/li>/g)||[]).map(x=>x.replace(/<[^>]+>/g,''));}catch(e){}
  if(AI_REPORT&&AI_REPORT.recommendations.length)recs=AI_REPORT.recommendations;
  if(!recs.length)recs=['Reinforce the leading segment and address the laggard.'];
  try{ s.addText(AI_REPORT?AI_REPORT.outlook:genTrend(insCtx()).replace(/<[^>]+>/g,''),{x:0.6,y:1.3,w:12,h:1,fontSize:14,color:'333333'}); }catch(e){}
  s.addText((recs||[]).map(r=>({text:r.replace(/<[^>]+>/g,''),options:{bullet:true}})),{x:0.6,y:2.6,w:12,h:3.5,fontSize:14,color:'333333'});
  await pptx.writeFile({fileName:name.replace(/\s+/g,'_')+'_Presentation.pptx'});
  toast('PowerPoint downloaded');
}
function genReport(type){
  if(!STATE.cleanData){toast('Create a dashboard first');return;}
  const f=reportFacts(), name=(STATE.dashboard&&STATE.dashboard.name)||'Dashboard';
  const META={
    board:{t:'Board Report',intro:'Prepared for the Board of Directors — governance, performance and key risks.'},
    investor:{t:'Investor Report',intro:'Prepared for investors — growth, financial performance and outlook.'},
    quarterly:{t:'Quarterly Report',intro:'Performance for the reporting period.'},
    annual:{t:'Annual Report',intro:'Full-year performance and strategic review.'},
  }[type]||{t:'Report',intro:''};
  let trendTxt='',recs=[];
  try{trendTxt=genTrend(insCtx()).replace(/<[^>]+>/g,'');}catch(e){}
  try{recs=(genRecommendations(insCtx()).match(/<li>([\s\S]*?)<\/li>/g)||[]).map(x=>x.replace(/<[^>]+>/g,''));}catch(e){}
  const ai=AI_REPORT;
  if(ai){trendTxt=escapeHtml(ai.outlook); recs=ai.recommendations.map(escapeHtml);}
  const segRows=f.seg.labels.map((l,i)=>`<tr><td>${l}</td><td>${fmt(f.seg.values[i])}</td><td>${(f.seg.values[i]/f.tot*100).toFixed(1)}%</td></tr>`).join('');
  let extra='';
  if(type==='board') extra=`<h3>Risk &amp; controls</h3><p>${trendTxt}</p><p>Recommend ongoing monitoring of anomalies and segment concentration.</p>`;
  if(type==='investor') extra=`<h3>Outlook</h3><p>On the current trajectory (${f.g>=0?'+':''}${f.g.toFixed(1)}%), ${prettify(f.metric)} momentum is ${f.g>=0?'positive':'softening'}. See Predictive Analysis for the forecast.</p>`;
  if(type==='quarterly') extra=`<h3>Period highlights</h3><p>${trendTxt}</p>`;
  if(type==='annual') extra=`<h3>Year in review</h3><p>${trendTxt} Leading ${prettify(f.segCol)}: ${f.seg.labels[f.mx]}.</p>`;
  const doc=`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${name} — ${META.t}</title>
  <style>body{font-family:Georgia,'Times New Roman',serif;max-width:860px;margin:32px auto;padding:0 26px;color:#1a2233;line-height:1.6}
  h1{font-size:30px;margin:0}h2{color:#6d8bff;font-size:13px;letter-spacing:2px;text-transform:uppercase;font-family:Arial}
  h3{border-bottom:1px solid #e3e8f2;padding-bottom:5px;margin-top:26px}
  table{width:100%;border-collapse:collapse;margin:10px 0}th,td{border:1px solid #d9dee8;padding:8px 12px;text-align:left;font-family:Arial;font-size:13px}th{background:#f1f4fb}
  .cover{border-bottom:3px solid #6d8bff;padding-bottom:14px;margin-bottom:18px}.muted{color:#6b7689}ul{line-height:1.9}</style></head><body>
  <div class="cover"><h2>${META.t}</h2><h1>${name}</h1><p class="muted">${META.intro} · Generated ${new Date().toLocaleString()}</p></div>
  <h3>Executive summary</h3>
  ${ai?`<p>${escapeHtml(ai.executive_summary)}</p><h3>Key findings</h3><ul>${ai.key_findings.map(f=>`<li>${escapeHtml(f)}</li>`).join('')}</ul><h3>Headline figures</h3>`:''}
  <p><b>${prettify(f.metric)}</b> totals <b>${fmt(f.tot)}</b> across ${f.d.rows.length} records, trending <b>${f.g>=0?'+':''}${f.g.toFixed(1)}%</b>. Leading ${prettify(f.segCol)} is <b>${f.seg.labels[f.mx]}</b> (${fmt(f.seg.values[f.mx])}); lagging is <b>${f.seg.labels[f.mn]}</b> (${fmt(f.seg.values[f.mn])}).</p>
  <h3>Performance by ${prettify(f.segCol)}</h3>
  <table><thead><tr><th>${prettify(f.segCol)}</th><th>${prettify(f.metric)}</th><th>% of total</th></tr></thead><tbody>${segRows}</tbody></table>
  ${extra}
  ${ai&&ai.risks.length?`<h3>Key risks</h3><ul>${ai.risks.map(r=>`<li>${escapeHtml(r)}</li>`).join('')}</ul>`:''}
  <h3>Recommendations</h3><ol>${(recs.length?recs:['Reinforce the leading segment; address the laggard.']).map(r=>`<li>${r}</li>`).join('')}</ol>
  <p class="muted" style="margin-top:28px;font-size:11px;font-family:Arial">Generated by Dashboard Automation from ${f.d.rows.length} records. Figures are computed from the loaded dataset${ai?`; narrative written by ${escapeHtml(ai.model)} from those figures`:''}.</p>
  </body></html>`;
  const blob=new Blob([doc],{type:'text/html'}); const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=name.replace(/\s+/g,'_')+'_'+META.t.replace(/\s+/g,'_')+'.html'; a.click();
  document.getElementById('reportsOut').innerHTML=`<div class="card"><b>${META.t}</b> generated and downloaded. Open it and use your browser's Print → Save as PDF for a PDF copy.</div>`;
  toast(META.t+' downloaded');
}
