/** V3.4: summaries operate exclusively on already-authorized server aggregates. */
type Row=Record<string,any>;
const number=(x:unknown)=>Number.isFinite(Number(x))?Number(x):0;
const money=(x:number)=>Math.round((x+Number.EPSILON)*100)/100;
const financialKeys=['budget','invoiced','paid','pending_amount','pending_count','pending_budget_count','budget_count','unpaid_count','overdue_count','overdue_amount','undated_count'] as const;
type FinanceGroup={currency:string}&Record<typeof financialKeys[number],number>;
export function financeGroups(rows:Row[],site:string='all'){
 const groups=new Map<string,FinanceGroup>();
 for(const r of rows){
  if(site!=='all'&&(r.site_id??'central')!==site)continue;
  const currency=r.currency||'Unspecified (legacy)';
  const g:FinanceGroup=groups.get(currency)||{currency,budget:0,invoiced:0,paid:0,pending_amount:0,pending_count:0,pending_budget_count:0,budget_count:0,unpaid_count:0,overdue_count:0,overdue_amount:0,undated_count:0};
  for(const k of financialKeys)g[k]=number(g[k])+number(r[k]);
  groups.set(currency,g);
 }
 return [...groups.values()].map(g=>{const budget=money(number(g.budget)),invoiced=money(number(g.invoiced)),paid=money(number(g.paid));return {...g,budget,invoiced,paid,pending_amount:money(number(g.pending_amount)),overdue_amount:money(number(g.overdue_amount)),outstanding:money(invoiced-paid),remaining:number(g.budget_count)>0?money(budget-invoiced):null,utilization:budget>0?Math.round(invoiced/budget*1000)/10:null};}).sort((a,b)=>String(a.currency).localeCompare(String(b.currency)));
}
export function sitePerformance(sites:Row[],stats:Row[],deadlines:Row[],cro='all',status='all'){
 return sites.filter(s=>(cro==='all'||(s.cro_id||'direct')===cro)&&(status==='all'||s.status===status)).map(s=>{
 const a=stats.find(r=>r.site_id===s.id)||{},d=deadlines.find(r=>r.site_id===s.id)||{};
 const target=number(s.target),enrolled=number(a.enrolled),submitted=number(a.submitted),sdv=number(a.sdv);
 return {id:s.id,Site:s.code,Hospital:s.hospital,CRO:s.cro_id||'direct',Status:s.status,Target:target,Enrolled:enrolled,Recruitment:target>0?Math.round(enrolled/target*1000)/10:null,Gap:Math.max(0,target-enrolled),Submitted:submitted,SDV:sdv,SDVPercent:submitted>0?Math.round(sdv/submitted*1000)/10:null,Queries:number(a.queries),Overdue:number(d.overdue)};
 });
}
export function accessReview(members:Row[],today:string,horizon=30):(Row&{date:string;state:string})[]{
 const end=new Date(today+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+horizon);const cutoff=end.toISOString().slice(0,10);
 return members.map(m=>{
  const date=String(m.valid_to||'').slice(0,10),parsed=new Date(date+'T00:00:00Z');
  const valid=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===date;
  const state=m.active===false?'Suspended':!valid?'Unknown':date<today?'Expired':date<=cutoff?'Expiring':'Current';
  return {...m,date:valid?date:'',state};
 });
}
