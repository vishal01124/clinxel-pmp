import {useEffect,useRef} from 'react';
import {ArrowRight,X} from 'lucide-react';
import {ROLE_NAV} from '../lib/workspace';
import type {NavFilter,NavSection} from '../types';

export type DashboardMetric='activeSites'|'totalEnrolled'|'openQueries'|'overdueQueries'|'siteActivation'|'sdvCompletion'|'upcomingFollowups';
type SiteKpi={site_code:string;hospital_name:string;status:string;enrolment_target:number;totalEnrolled:number;openQueries:number;overdueQueries:number;completedVisits:number;verifiedVisits:number;upcomingFollowups:number;overdueFollowups:number};
type Action={label:string;section:NavSection;filter?:NavFilter};
const followups=(label:string,tab:string):Action=>({label,section:'followups',filter:{tab,allVisits:true}});
const config:Record<DashboardMetric,{title:string;description:string;columns:string[];match:(r:SiteKpi)=>boolean;values:(r:SiteKpi)=>string[];actions:Action[]}>={
 activeSites:{title:'Active sites',description:'Sites currently marked Active.',columns:['Status'],match:r=>r.status==='Active',values:r=>[r.status],actions:[{label:'Open active sites',section:'sites',filter:{status:'Active'}}]},
 totalEnrolled:{title:'Enrolled subjects',description:'Participants with an assigned enrollment ID, excluding screen failures.',columns:['Enrolled','Target'],match:r=>Number(r.totalEnrolled)>0,values:r=>[String(r.totalEnrolled),String(r.enrolment_target)],actions:[{label:'Open enrolled subjects',section:'patients',filter:{status:'All enrolled subjects'}}]},
 openQueries:{title:'Open queries',description:'Open, assigned, awaiting site response or reopened queries.',columns:['Open queries'],match:r=>Number(r.openQueries)>0,values:r=>[String(r.openQueries)],actions:[{label:'Open query list',section:'queries',filter:{status:'Open queries'}}]},
 overdueQueries:{title:'Overdue queries',description:'Queries past their due date that have not been closed or cancelled, including answered queries awaiting closure.',columns:['Overdue queries'],match:r=>Number(r.overdueQueries)>0,values:r=>[String(r.overdueQueries)],actions:[{label:'Open overdue queries',section:'queries',filter:{status:'Overdue queries'}}]},
 siteActivation:{title:'Site activation',description:'Activation status of each authorized site.',columns:['Status'],match:()=>true,values:r=>[r.status],actions:[{label:'Open site master',section:'sites'},{label:'Pending approvals',section:'sites',filter:{status:'Pending Approval'}}]},
 sdvCompletion:{title:'SDV completion',description:'Source data verification for completed visits, including V0 baseline.',columns:['Completed','Verified','Pending','SDV %'],match:r=>Number(r.completedVisits)>0,values:r=>[String(r.completedVisits),String(r.verifiedVisits),String(Number(r.completedVisits)-Number(r.verifiedVisits)),Math.round(Number(r.verifiedVisits)/Number(r.completedVisits)*100)+'%'],actions:[{label:'Open monitoring queue',section:'monitoring',filter:{status:'Completed'}},followups('Open completed visits','completed')]},
 upcomingFollowups:{title:'Upcoming and overdue visits',description:'Upcoming: scheduled within the next 30 days, excluding today. Overdue: visit window has closed. Both exclude completed and missed visits and include baseline.',columns:['Upcoming (30d)','Overdue'],match:r=>Number(r.upcomingFollowups)>0||Number(r.overdueFollowups)>0,values:r=>[String(r.upcomingFollowups),String(r.overdueFollowups)],actions:[followups('Upcoming 30 days','upcoming30'),followups('Overdue visits','overdue')]},
};
export function DashboardDrilldown({metric,role,data,onClose,onNavigate}:{metric:DashboardMetric;role:string;data:any;onClose:()=>void;onNavigate:(s:NavSection,f?:NavFilter)=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{ref.current?.showModal();return()=>{ref.current?.close()}},[]);
 const c=config[metric],all:SiteKpi[]|undefined=data?.charts?.siteKpis,rows=all?.filter(c.match);
 const actions=c.actions.filter(a=>(ROLE_NAV[role]||[]).includes(a.section));
 return <dialog ref={ref} onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget)onClose()}} aria-labelledby="dashboard-detail-title" className="rounded-2xl p-0 w-[min(96vw,840px)] max-h-[88vh] border border-slate-200 shadow-2xl backdrop:bg-slate-900/50">
  <div className="bg-white">
   <header className="flex justify-between items-start gap-3 border-b p-5"><div><h2 id="dashboard-detail-title" className="text-xl font-bold text-navy-900">{c.title}</h2><p className="mt-1 text-sm text-slate-600">{c.description}</p></div><button autoFocus type="button" aria-label="Close details" className="p-2 rounded-lg hover:bg-slate-100" onClick={onClose}><X size={20}/></button></header>
   <div className="p-5 space-y-4">
    <div className="text-sm font-semibold text-slate-600">Site-wise breakdown {rows&&<span className="font-normal">· {rows.length} matching sites</span>}</div>
    {!all?<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm">Site breakdown is not available yet. Refresh the dashboard after the backend update.</p>:!rows?.length?<p role="status" className="rounded-lg bg-slate-50 p-5 text-sm text-slate-600">No matching records in your authorized sites.</p>:<div className="overflow-x-auto border rounded-xl"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-3">Site / hospital</th>{c.columns.map(x=><th key={x} className="p-3 text-right whitespace-nowrap">{x}</th>)}</tr></thead><tbody className="divide-y">{rows.map(r=><tr key={r.site_code}><td className="p-3"><b>{r.site_code}</b><p className="text-xs text-slate-500">{r.hospital_name}</p></td>{c.values(r).map((v,i)=><td key={i} className="p-3 text-right tabular-nums whitespace-nowrap">{v}</td>)}</tr>)}</tbody></table></div>}
    {!actions.length&&<p className="text-xs text-slate-500">Your role can view these site-level summaries. Individual clinical records require delegated access.</p>}
   </div>
   <footer className="flex flex-wrap justify-end gap-2 border-t p-4"><button type="button" className="border rounded-lg px-4 py-2 text-sm" onClick={onClose}>Close</button>{actions.map(a=><button key={a.label} type="button" className="flex items-center gap-2 rounded-lg bg-teal-700 text-white font-semibold text-sm px-4 py-2 hover:bg-teal-800" onClick={()=>{onClose();onNavigate(a.section,a.filter)}}>{a.label}<ArrowRight size={16}/></button>)}</footer>
  </div>
 </dialog>
}
