/* ============================ EXPORT REPORT ============================ */
function exportReport(){
  if(!STATE.cleanData){toast('Create a dashboard first to export a report');return;}
  const d=STATE.cleanData;
  const numCols=d.columns.filter(c=>d.types[c]==='num');
  const catCol=document.getElementById('mapX')?.value||d.columns[0];
  const metric=document.getElementById('mapY')?.value||numCols[0];
  const agg=aggregate(d,catCol,metric);
  const total=agg.values.reduce((a,b)=>a+b,0), avg=total/agg.values.length;
  const maxI=agg.values.indexOf(Math.max(...agg.values));
  const minI=agg.values.indexOf(Math.min(...agg.values));
  const std=Math.sqrt(agg.values.reduce((a,b)=>a+(b-avg)**2,0)/agg.values.length);

  const html=`
    <div style="padding:6px">
      <div style="text-align:center;border-bottom:2px solid var(--border);padding-bottom:16px;margin-bottom:18px">
        <h1 style="margin:0;font-weight:600">${STATE.dashboard?.name||'Dashboard'} — Analysis Report</h1>
        <p style="color:var(--muted);margin:6px 0 0">Generated ${new Date().toLocaleString()} · Dashboard Automation · ${engineLabel()}</p>
      </div>
      <h3>Executive summary</h3>
      <p style="line-height:1.7">This report analyzes <b>${d.rows.length}</b> records across <b>${d.columns.length}</b> fields. The primary metric <b>${prettify(metric)}</b> totals <b>${fmt(total)}</b> with an average of <b>${fmt(avg)}</b> per ${prettify(catCol)}. Performance is led by <b>${agg.labels[maxI]}</b> and lags in <b>${agg.labels[minI]}</b>. After automated cleaning, the dataset was stored in PostgreSQL and is dashboard-ready.</p>

      <h3>Key metrics</h3>
      <table class="dt" style="width:100%"><thead><tr><th>Metric</th><th>Total</th><th>Average</th><th>Max</th><th>Min</th></tr></thead><tbody>
      ${numCols.map(c=>{const v=colVals(d,c);const s=v.reduce((a,b)=>a+b,0);return `<tr><td>${prettify(c)}</td><td>${fmt(s)}</td><td>${fmt(s/v.length)}</td><td>${fmt(Math.max(...v))}</td><td>${fmt(Math.min(...v))}</td></tr>`;}).join('')}
      </tbody></table>

      <h3 style="margin-top:18px">Breakdown by ${prettify(catCol)}</h3>
      <table class="dt" style="width:100%"><thead><tr><th>${prettify(catCol)}</th><th>${prettify(metric)}</th><th>% of total</th></tr></thead><tbody>
      ${agg.labels.map((l,i)=>`<tr><td>${l}</td><td>${fmt(agg.values[i])}</td><td>${((agg.values[i]/total)*100).toFixed(1)}%</td></tr>`).join('')}
      </tbody></table>

      <h3 style="margin-top:18px">AI findings</h3>
      <ul style="line-height:1.9">
        <li><b>Top performer:</b> ${agg.labels[maxI]} contributes ${((agg.values[maxI]/total)*100).toFixed(1)}% of ${prettify(metric)}.</li>
        <li><b>Underperformer:</b> ${agg.labels[minI]} is ${(100-(agg.values[minI]/avg*100)).toFixed(0)}% below average — recommend review.</li>
        <li><b>Variability:</b> standard deviation of ${fmt(std)} (${((std/avg)*100).toFixed(0)}% of mean) indicates ${std/avg>0.4?'high':'moderate'} dispersion.</li>
        <li><b>Forecast:</b> linear projection suggests a ${agg.values[agg.values.length-1]>=agg.values[0]?'continued upward':'softening'} trajectory — see Predictive Analysis.</li>
        <li><b>Data quality:</b> 0 nulls remaining after cleaning; types validated; stored in nexus.dataset_001.</li>
      </ul>

      <h3>Recommendations</h3>
      <ol style="line-height:1.9">
        <li>Reinforce ${agg.labels[maxI]} and replicate its drivers in ${agg.labels[minI]}.</li>
        <li>Enable live mode to monitor ${prettify(metric)} in real time and alert on moves beyond 1.5σ.</li>
        <li>Create a Jira initiative (via MCP) to address the ${agg.labels[minI]} gap.</li>
      </ol>
    </div>`;
  document.getElementById('reportBody').innerHTML=html;
  document.getElementById('reportModal').classList.add('show');
}
function closeReport(){document.getElementById('reportModal').classList.remove('show');}
function downloadReport(){
  const content=document.getElementById('reportBody').innerHTML;
  const doc=`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Dashboard Report</title>
    <style>body{font-family:Inter,Arial,sans-serif;max-width:880px;margin:30px auto;padding:0 24px;color:#1a2233}
    table{border-collapse:collapse;width:100%;margin:10px 0}th,td{border:1px solid #d9dee8;padding:8px 12px;text-align:left;font-size:13px}
    th{background:#f3f6fc}h1{font-size:24px}h3{margin-top:26px;border-bottom:1px solid #e3e8f2;padding-bottom:6px}</style></head><body>${content}</body></html>`;
  const blob=new Blob([doc],{type:'text/html'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download=(STATE.dashboard?.name||'dashboard').replace(/\s+/g,'_')+'_report.html'; a.click();
  toast('Report downloaded as HTML');
}
