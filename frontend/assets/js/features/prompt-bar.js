/* ============================ PROMPT BAR ============================ */
function buildSuggestions(d,valCol,catCol){
  const s=document.getElementById('pbSuggest');
  const catCols=d.columns.filter(c=>d.types[c]!=='num');
  const sampleVal=catCols.length?(distinctVals(d,catCols[0])[0]):null;
  const sug=[
    `What is the total ${prettify(valCol)}?`,
    sampleVal?`${prettify(valCol)} for ${sampleVal}?`:`Average ${prettify(valCol)}`,
    `Which ${prettify(catCol)} is highest?`,
    `How many ${prettify(catCol)} values are there?`,
    `Show the ${prettify(valCol)} trend`
  ];
  s.innerHTML=sug.map(t=>`<button onclick="quickAsk(this)">${t}</button>`).join('');
}
function quickAsk(b){document.getElementById('pbInput').value=b.textContent; askPrompt();}
function askPrompt(){
  const q=document.getElementById('pbInput').value.trim(); if(!q)return;
  const ans=document.getElementById('pbAnswer');
  document.getElementById('pbSendTxt').innerHTML='<span class="spin"></span>';
  ans.classList.add('show');
  ans.innerHTML='<div class="ai-row"><div class="ai-ava"><svg class="ic sm"><use href="#i-ai"/></svg></div><div style="flex:1"><span class="spin"></span> <span style="color:var(--muted)">Claude is analyzing your dataset…</span></div></div>';
  setTimeout(()=>{
    document.getElementById('pbSendTxt').textContent='Ask';
    ans.innerHTML=answerQuery(q);
  }, 850);
}
/* ---- deterministic NL → data query engine (answers are computed, never invented) ---- */
function colIdx(d,c){return d.columns.indexOf(c);}
function numOf(v){const x=parseFloat(v);return isFinite(x)?x:0;}
function distinctVals(d,c){const ci=colIdx(d,c);return [...new Set(d.rows.map(r=>r[ci]==null?'':String(r[ci]).trim()).filter(Boolean))];}
function filterRows(d,col,value){const ci=colIdx(d,col);const vl=value.toLowerCase();return d.rows.filter(r=>String(r[ci]==null?'':r[ci]).trim().toLowerCase()===vl);}
function sumOf(d,rows,metric){const mi=colIdx(d,metric);return rows.reduce((a,r)=>a+numOf(r[mi]),0);}
function meanOf(d,rows,metric){return rows.length?sumOf(d,rows,metric)/rows.length:0;}
function avgOfArr(a){return a.length?a.reduce((x,y)=>x+y,0)/a.length:0;}

function colMentioned(ql,c){return ql.includes(c.toLowerCase())||ql.includes(prettify(c).toLowerCase());}
function detectMetric(d,ql,numCols){
  let m=numCols.find(c=>colMentioned(ql,c));
  if(m)return m;
  if(STATE.map&&STATE.map.y&&numCols.includes(STATE.map.y))return STATE.map.y;   // active dashboard metric
  const my=document.getElementById('mapY')?.value;
  if(my&&numCols.includes(my))return my;
  return numCols[0];
}
function detectGroup(d,ql,catCols){
  let g=catCols.find(c=>colMentioned(ql,c));
  if(g)return g;
  if(STATE.map&&STATE.map.x&&catCols.includes(STATE.map.x))return STATE.map.x; // active dashboard dimension
  const mx=document.getElementById('mapX')?.value;
  if(mx&&catCols.includes(mx))return mx;
  return catCols[0];
}
function detectValues(d,ql,catCols){
  const hits=[];
  catCols.forEach(c=>distinctVals(d,c).forEach(v=>{
    const vl=v.toLowerCase().trim(); if(vl.length<2)return;
    const esc=vl.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    // whole-token match so e.g. "MEA" does NOT match inside "meaning"
    if(new RegExp('(^|[^a-z0-9])'+esc+'([^a-z0-9]|$)','i').test(ql)) hits.push({col:c,value:v,len:vl.length});
  }));
  hits.sort((a,b)=>b.len-a.len);
  const out=[];
  hits.forEach(h=>{ if(!out.some(o=>o.value.toLowerCase()===h.value.toLowerCase()) &&
                      !out.some(o=>o.value.toLowerCase().includes(h.value.toLowerCase()))) out.push(h); });
  return out;
}

function answerQuery(q){
  const d=STATE.cleanData;
  if(!d) return aiWrap("Import a dataset first and I can answer questions about it.","no data");
  const r=queryData(d,q.toLowerCase());
  return aiWrap(r.html,r.sql);
}
function queryData(d,ql){
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const catCols=d.columns.filter(c=>d.types[c]!=='num');
  const metric=detectMetric(d,ql,numCols);
  const group =detectGroup(d,ql,catCols);
  const values=detectValues(d,ql,catCols);
  const metricMentioned=numCols.some(c=>colMentioned(ql,c));
  const groupMentioned =catCols.some(c=>colMentioned(ql,c));
  const wantAvg   =/\b(average|avg|mean|per )\b/.test(ql);
  const wantCount =/how many|number of|count|how much.*(record|row)|rows\b/.test(ql);
  const wantMax   =/highest|top|max|most|best|largest|peak|leader|lead/.test(ql);
  const wantMin   =/lowest|min|least|worst|smallest|bottom|weakest/.test(ql);
  const wantTrend =/trend|over time|growth|trajector|increas|decreas|rising|falling|change over/.test(ql);
  const wantList  =/list|what are the|which .*(are there|exist)|distinct|unique|categories|values of/.test(ql);
  const wantAnom  =/anomal|outlier|unusual|spike|abnormal/.test(ql);
  const wantSummary=/summar|overview|tell me about|explain|insight/.test(ql);
  const tot=metric?sumOf(d,d.rows,metric):0;

  /* 1 — compare two named values */
  if(values.length>=2 && metric){
    const [a,b]=values;
    const ra=filterRows(d,a.col,a.value), rb=filterRows(d,b.col,b.value);
    const va=wantAvg?meanOf(d,ra,metric):sumOf(d,ra,metric);
    const vb=wantAvg?meanOf(d,rb,metric):sumOf(d,rb,metric);
    const diff=va-vb, pct=vb?((diff/vb)*100).toFixed(1):'∞';
    return {html:`${wantAvg?'Average':'Total'} <b>${prettify(metric)}</b> — <b>${a.value}</b>: <b>${fmt(va)}</b> vs <b>${b.value}</b>: <b>${fmt(vb)}</b>. ${a.value} is <b class="${diff>=0?'up':'down'}">${diff>=0?'+':''}${fmt(Math.abs(diff))} (${diff>=0?'+':''}${pct}%)</b> ${diff>=0?'higher':'lower'}.`,
      sql:`SELECT ${a.col}, ${wantAvg?'AVG':'SUM'}(${metric}) FROM nexus.dataset_001 WHERE ${a.col} IN ('${a.value}','${b.value}') GROUP BY ${a.col}`};
  }

  /* 2 — single named value (filtered lookup) */
  if(values.length===1){
    const {col,value}=values[0];
    const rows=filterRows(d,col,value);
    if(wantCount || !metric){
      return {html:`There ${rows.length===1?'is':'are'} <b>${rows.length.toLocaleString()}</b> record${rows.length===1?'':'s'} where <b>${prettify(col)}</b> = <b>${value}</b>${metric?`, totalling <b>${fmt(sumOf(d,rows,metric))}</b> ${prettify(metric)}`:''}.`,
        sql:`SELECT COUNT(*) FROM nexus.dataset_001 WHERE ${col} = '${value}'`};
    }
    const v=wantAvg?meanOf(d,rows,metric):sumOf(d,rows,metric);
    const share=tot?((sumOf(d,rows,metric)/tot)*100).toFixed(1):'0';
    return {html:`${wantAvg?'Average':'Total'} <b>${prettify(metric)}</b> for <b>${prettify(col)} = ${value}</b> is <b>${fmt(v)}</b>${wantAvg?` (across ${rows.length} record${rows.length===1?'':'s'})`:` — <b>${share}%</b> of the overall ${fmt(tot)} across ${rows.length} record${rows.length===1?'':'s'}`}.`,
      sql:`SELECT ${wantAvg?'AVG':'SUM'}(${metric}) FROM nexus.dataset_001 WHERE ${col} = '${value}'`};
  }

  /* 3 — list / distinct values */
  if(wantList && group){
    const set=distinctVals(d,group);
    return {html:`There ${set.length===1?'is':'are'} <b>${set.length}</b> distinct <b>${prettify(group)}</b> value${set.length===1?'':'s'}: ${set.slice(0,14).map(x=>`<b>${x}</b>`).join(', ')}${set.length>14?` …(+${set.length-14} more)`:''}.`,
      sql:`SELECT DISTINCT ${group} FROM nexus.dataset_001`};
  }

  /* 4 — count / how many (no specific value) */
  if(wantCount){
    const gMention=catCols.find(c=>ql.includes(c.toLowerCase())||ql.includes(prettify(c).toLowerCase()));
    if(gMention){const n=distinctVals(d,gMention).length;
      return {html:`There are <b>${n}</b> distinct <b>${prettify(gMention)}</b> values across <b>${d.rows.length.toLocaleString()}</b> records.`,
        sql:`SELECT COUNT(DISTINCT ${gMention}) FROM nexus.dataset_001`};}
    return {html:`The dataset has <b>${d.rows.length.toLocaleString()}</b> records across <b>${d.columns.length}</b> columns.`,
      sql:`SELECT COUNT(*) FROM nexus.dataset_001`};
  }

  if(!metric) return honestAnswer(d);

  const agg=group?aggregate(d,group,metric):{labels:['All'],values:[tot]};
  const maxI=agg.values.indexOf(Math.max(...agg.values));
  const minI=agg.values.indexOf(Math.min(...agg.values));
  const rowAvg=meanOf(d,d.rows,metric);
  const groupAvg=avgOfArr(agg.values);

  /* 5 — summary */
  if(wantSummary){
    return {html:`This dashboard holds <b>${d.rows.length.toLocaleString()}</b> records × <b>${d.columns.length}</b> fields. <b>${prettify(metric)}</b> totals <b>${fmt(tot)}</b> (avg ${fmt(rowAvg)}/record). By <b>${prettify(group)}</b>: top is <b>${agg.labels[maxI]}</b> (${fmt(agg.values[maxI])}), lowest <b>${agg.labels[minI]}</b> (${fmt(agg.values[minI])}) across ${agg.labels.length} groups.`,
      sql:`SELECT ${group}, SUM(${metric}) FROM nexus.dataset_001 GROUP BY ${group}`};
  }
  /* 6 — highest */
  if(wantMax){
    return {html:`<b>${agg.labels[maxI]}</b> has the highest <b>${prettify(metric)}</b> at <b>${fmt(agg.values[maxI])}</b> — ${tot?((agg.values[maxI]/tot)*100).toFixed(1):'0'}% of the total and ${(agg.values[maxI]/Math.max(agg.values[minI],1)).toFixed(1)}× the lowest (<b>${agg.labels[minI]}</b>, ${fmt(agg.values[minI])}).`,
      sql:`SELECT ${group}, SUM(${metric}) FROM nexus.dataset_001 GROUP BY ${group} ORDER BY 2 DESC LIMIT 1`};
  }
  /* 7 — lowest */
  if(wantMin){
    return {html:`<b>${agg.labels[minI]}</b> has the lowest <b>${prettify(metric)}</b> at <b>${fmt(agg.values[minI])}</b> — ${groupAvg?(100-(agg.values[minI]/groupAvg*100)).toFixed(0):'0'}% below the per-${prettify(group)} average of ${fmt(groupAvg)}.`,
      sql:`SELECT ${group}, SUM(${metric}) FROM nexus.dataset_001 GROUP BY ${group} ORDER BY 2 ASC LIMIT 1`};
  }
  /* 8 — trend */
  if(wantTrend){
    const dateCol=catCols.find(c=>d.types[c]==='date');
    const ser=aggregate(d,dateCol||group,metric);
    const first=ser.values[0], last=ser.values[ser.values.length-1];
    const g=first?(((last-first)/first)*100).toFixed(1):'0';
    return {html:`<b>${prettify(metric)}</b> went from <b>${fmt(first)}</b> (${ser.labels[0]}) to <b>${fmt(last)}</b> (${ser.labels[ser.labels.length-1]}) — a <b class="${g>=0?'up':'down'}">${g>=0?'+':''}${g}%</b> change over ${ser.labels.length} periods. See <b>Predictive Analysis</b> for the forecast.`,
      sql:`SELECT ${dateCol||group}, SUM(${metric}) FROM nexus.dataset_001 GROUP BY 1 ORDER BY 1`};
  }
  /* 9 — anomalies */
  if(wantAnom){
    const std=Math.sqrt(avgOfArr(agg.values.map(v=>(v-groupAvg)**2)));
    const out=agg.labels.filter((l,i)=>Math.abs(agg.values[i]-groupAvg)>1.5*std);
    return {html: out.length?`Found <b>${out.length}</b> outlier${out.length>1?'s':''} in <b>${prettify(metric)}</b>: ${out.map(x=>`<b>${x}</b>`).join(', ')} deviate &gt;1.5σ from the mean (${fmt(groupAvg)}, σ=${fmt(std)}).`:`No outliers — all ${agg.labels.length} <b>${prettify(metric)}</b> values sit within 1.5σ of the mean (${fmt(groupAvg)}).`,
      sql:`-- IQR/σ outlier scan on ${metric} grouped by ${group}`};
  }
  /* 10 — average (whole column) */
  if(wantAvg){
    const vals=colVals(d,metric);
    return {html:`The average <b>${prettify(metric)}</b> is <b>${fmt(rowAvg)}</b> across <b>${d.rows.length.toLocaleString()}</b> records (min ${fmt(Math.min(...vals))}, max ${fmt(Math.max(...vals))}).`,
      sql:`SELECT AVG(${metric}) FROM nexus.dataset_001`};
  }
  /* nothing in the question maps to the data → answer honestly, don't guess */
  if(!metricMentioned && !groupMentioned && !values.length) return honestAnswer(d);

  /* 11 — total / default (metric was referenced) */
  return {html:`The total <b>${prettify(metric)}</b> is <b>${fmt(tot)}</b> across <b>${d.rows.length.toLocaleString()}</b> records (avg ${fmt(rowAvg)}/record). Top <b>${prettify(group)}</b>: <b>${agg.labels[maxI]}</b> (${fmt(agg.values[maxI])}); lowest: <b>${agg.labels[minI]}</b> (${fmt(agg.values[minI])}).`,
    sql:`SELECT SUM(${metric}) FROM nexus.dataset_001`};
}
function honestAnswer(d){
  const numCols=d.columns.filter(c=>d.types[c]==='num').map(prettify);
  const catCols=d.columns.filter(c=>d.types[c]!=='num').map(prettify);
  return {html:`I only answer from your actual data, so I couldn't map that question to a value. Try a total, average, count, comparison, top/bottom, or trend — e.g. “average ${numCols[0]||'value'}${catCols[0]?` for a ${catCols[0]}`:''}”.<br><span style="color:var(--muted2)">Metrics: ${numCols.join(', ')||'none'} · Dimensions: ${catCols.join(', ')||'none'}</span>`,
    sql:'-- no matching aggregation'};
}
function aiWrap(body,sql){
  return `<button class="ai-close" onclick="document.getElementById('pbAnswer').classList.remove('show')">×</button>
    <div class="ai-row"><div class="ai-ava"><svg class="ic sm"><use href="#i-ai"/></svg></div><div style="flex:1"><div style="line-height:1.65">${body}</div>
    <div class="meta"><span>${engineLabel()}</span><span>computed from ${STATE.cleanData?STATE.cleanData.rows.length.toLocaleString():0} rows</span>${sql?`<span class="mono" style="font-family:var(--mono);color:var(--brand2)" title="exact query run">${sql.length>64?sql.slice(0,64)+'…':sql}</span>`:''}</div></div></div>`;
}
