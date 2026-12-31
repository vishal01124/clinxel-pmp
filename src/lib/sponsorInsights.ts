export type Row=Record<string,any>;
export type Insight={study:string;target:number;asOf:string;cohort:Row;trend:Row[];siteRows:Row[];demographics?:Row[];disposition?:Row[];endpoints?:Row;safety?:Row;queryStatus?:Row[];formQuality?:Row[];platform?:boolean;demo?:boolean};
export const percent=(n:number,d:number):number|null=>d>0&&n>=0&&Number.isFinite(n)&&Number.isFinite(d)?Math.round(1000*n/d)/10:null;
export const sum=(rows:Row[],key:string)=>rows.reduce((n,r)=>n+Number(r[key]||0),0);
export function wilson(n:number,d:number):[number,number]|null{
 if(!Number.isInteger(n)||!Number.isInteger(d)||d<=0||n<0||n>d)return null;
 const z=1.959963984540054,p=n/d,den=1+z*z/d,center=(p+z*z/(2*d))/den,half=z*Math.sqrt(p*(1-p)/d+z*z/(4*d*d))/den;
 return [Math.max(0,100*(center-half)),Math.min(100,100*(center+half))].map(v=>Math.round(v*10)/10) as [number,number];
}
export function platformInsights(study:Row):Insight{
 const st=study.study,rows=(study.sites||[]).map((s:Row)=>{
 const k=(study.siteStats||[]).find((r:Row)=>r.site_id===s.id)||{},q=(study.overdue||[]).find((r:Row)=>r.site_id===s.id)||{};
 return {site:s.code,hospital:s.hospital,target:Number(s.target||0),screened:Number(k.screened||0),enrolled:Number(k.enrolled||0),submitted:Number(k.submitted||0),sdv:Number(k.sdv||0),verified:Number(k.verified||0),queries:Number(k.queries||0),overdue_queries:Number(q.overdue||0)};
 });
 return {study:st.code+' · '+st.title,target:Number(st.target||0),asOf:new Date().toISOString(),cohort:{enrolled:Number(study.stats?.enrolled||0)},siteRows:rows,trend:study.trend||[],platform:true};
}
// All demo values are synthetic and computed locally; this function has no network/storage side effects.
export function demoInsights(backlog=false):Insight{
 const siteRows=Array.from({length:4},(_,i)=>{const enrolled=[80,65,58,45][i],completed=enrolled*2,submitted=enrolled*5,site='DEMO-0'+(i+1),queries=backlog?[18,35,21,8][i]:[4,8,7,5][i];
 return {site,hospital:'Fictional research site '+(i+1),target:100,enrolled,screened:enrolled+8,saved:submitted+10,submitted,draft:10,incomplete:backlog?25:8,completed,sdv:Math.round(completed*(backlog ? .62 : .86)),pending_pi:backlog?18:5,overdue_visits:backlog?12:3,missed:i+1,queries,answered:2,reopened:1,overdue_queries:backlog?Math.floor(queries/2):2};});
 return {study:'DEMO — fictional study',target:400,asOf:new Date().toISOString(),cohort:{enrolled:248,age_n:248,age_mean:59.4,age_sd:11.2,age_median:60,age_min:29,age_max:82},trend:[22,34,40,45,51,56].map((enrolled,i)=>({month:['Jan','Feb','Mar','Apr','May','Jun'][i],enrolled})),siteRows,demographics:[{category:'Female',count:92},{category:'Male',count:156}],disposition:[{category:'Screened',count:32},{category:'Enrolled',count:248}],endpoints:{mace:9,poce:13,tlf:5},safety:{ae:22,sae:6,ae_subjects:19,sae_subjects:5,pending:3},queryStatus:[{category:'Open',count:sum(siteRows,'queries')-8},{category:'Answered',count:8}],demo:true};
}
