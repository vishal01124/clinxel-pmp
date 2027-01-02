import {summarize,count} from './platformMetrics';
type Row=Record<string,any>;
export function operational40(study:Row,now=new Date()){
 const s=summarize(study),stats=study.stats||{},ops=study.operationsStats||{};
 const ratio=(n:number|null,d:number|null)=>n!=null&&d!=null&&d>0?Math.max(0,Math.min(100,100*n/d)):null;
 const healthParts=[{metric:'Recruitment target achieved',value:ratio(s.enrolled,s.target),weight:30},{metric:'Source verification of submitted forms',value:ratio(s.sdv,s.submitted),weight:30},{metric:'Attested / verified submitted forms',value:ratio(count(stats.verified),s.submitted),weight:20},{metric:'Site activation',value:ratio(s.active,s.sites.length),weight:20}];
 const available=healthParts.filter(p=>p.value!==null),weight=available.reduce((a,b)=>a+b.weight,0),score=weight===100?Math.round(available.reduce((a,b)=>a+b.weight*b.value!,0)/weight):null;
 const alerts=[{label:'Open queries',value:s.queries,route:'Biostatistics & Reports'},{label:'Overdue queries',value:s.late,route:'Biostatistics & Reports'},{label:'Submitted forms pending final verification',value:s.submitted!==null&&count(stats.verified)!==null?Math.max(0,s.submitted-Number(stats.verified)):null,route:'Biostatistics & Reports'},{label:'Overdue operations',value:count(ops.overdue),route:'Study Operations'},{label:'Operations awaiting review',value:count(ops.awaiting_review),route:'Study Operations'}];
 const months=Array.from({length:3},(_,i)=>{const d=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-3+i,1));return d.toISOString().slice(0,7)});
 const trend:Row[]=Array.isArray(study.trend)?study.trend:[],earliest=trend.map(r=>String(r.month)).sort()[0],enrolledDated=trend.reduce((a,r)=>a+(count(r.enrolled)||0),0);
 // Require full 3-month observation span and complete dates. No forecast when data is partial.
 const forecast=earliest&&earliest<months[0]&&s.enrolled!==null&&enrolledDated===s.enrolled&&s.target!==null&&s.target>0?(()=>{const counts=months.map(m=>trend.filter(r=>r.month===m).reduce((a,r)=>a+(count(r.enrolled)||0),0)),rate=counts.reduce((a,b)=>a+b,0)/3;return {months,counts,rate,remaining:Math.max(0,s.target!-s.enrolled!),monthsToTarget:rate>0?Math.ceil(Math.max(0,s.target!-s.enrolled!)/rate):null}})():null;
 return {healthParts,score,alerts,forecast};
}
