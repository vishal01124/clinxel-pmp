export function moveField<T>(rows:T[],from:number,to:number){
 if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=rows.length||to>=rows.length||from===to)return rows;
 const copy=rows.slice();copy.splice(to,0,...copy.splice(from,1));return copy;
}
type Row=Record<string,any>;
export function monitoringQueue(study:Row){
 const stats=new Map<string,Row>((study.siteStats||[]).map((s:Row)=>[s.site_id,s]));
 const deadlines=new Map<string,Row>((study.overdue||[]).map((s:Row)=>[s.site_id,s]));
 return (study.sites as Row[]).map(site=>{
  const row=stats.get(site.id),due=Number(deadlines.get(site.id)?.overdue||0);
  const pending=Math.max(0,Number(row?.submitted||0)-Number(row?.sdv||0)),queries=Number(row?.queries||0);
  const rank=due?3:queries?2:pending?1:0;
  return {site,due,pending,queries,rank,label:rank===3?'High · overdue':rank===2?'Review queries':rank===1?'Review SDV':row?.screened?'No pending checks':'No subjects'};
 }).sort((a,b)=>b.rank-a.rank||b.due-a.due||b.queries-a.queries||b.pending-a.pending||String(a.site.code).localeCompare(String(b.site.code)));
}
