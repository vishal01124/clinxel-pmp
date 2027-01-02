import React,{useEffect,useState} from 'react';
import {ArrowRight,Building2,ShieldCheck,Users,CalendarClock,MessageSquareWarning,Activity,ClipboardCheck,BriefcaseBusiness,RefreshCw,ChevronRight,BarChart3,FileSpreadsheet} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {ROLE_LABEL,ROLE_NAV,portalForRole} from '../lib/workspace';
import type {LucideIcon} from 'lucide-react';
import {DashboardDrilldown,type DashboardMetric} from './DashboardDrilldown';
import type {NavSection,NavFilter,UserAccount} from '../types';
const cards:Record<string,[string,NavSection][]> = {
 'System Administrator':[['Manage site & CRO teams','access'],['Site master & EC approvals','sites'],['Study oversight & approvals','management'],['CRF Studio','crfStudio'],['Biostatistics & reports','reports'],['Statistical Analysis Engine','analysis'],['Data Quality Center','quality'],['Demo Mode','demo']],
 'Clinical Research Coordinator':[['Patient registration & EDC','patients'],['Baseline EDC (V0)','baseline'],['Scheduled follow-ups','followups'],['Respond to queries','queries'],['Safety case entry','safety']],
 'Clinical Research Associate':[['Assigned site monitoring / SDV','monitoring'],['Review participant eCRFs','patients'],['Baseline EDC (V0)','baseline'],['Raise and close queries','queries']],
 'Sponsor':[['Register CRO organizations','access'],['Study oversight & approvals','management'],['CRF Studio','crfStudio'],['Study-level aggregate reports','reports'],['Statistical Analysis Engine','analysis'],['Data Quality Center','quality'],['Demo Mode','demo']],
 'Principal Investigator':[['Patient registration & EDC','patients'],['Baseline EDC (V0)','baseline'],['Scheduled follow-ups','followups'],['Respond to queries','queries'],['Safety case entry','safety']],
};
const icons:Partial<Record<NavSection,LucideIcon>>={crfStudio:FileSpreadsheet,access:Users,sites:Building2,management:FileSpreadsheet,reports:BarChart3,patients:Users,baseline:ClipboardCheck,followups:CalendarClock,queries:MessageSquareWarning,safety:Activity,monitoring:ClipboardCheck};
const metrics:{label:string;key:DashboardMetric;Icon:LucideIcon;color:string}[]=[{label:'Active sites',key:'activeSites',Icon:Building2,color:'text-teal-700 bg-teal-50'},{label:'Open queries',key:'openQueries',Icon:MessageSquareWarning,color:'text-amber-700 bg-amber-50'},{label:'Overdue queries',key:'overdueQueries',Icon:CalendarClock,color:'text-indigo-700 bg-indigo-50'},{label:'Upcoming follow-ups',key:'upcomingFollowups',Icon:CalendarClock,color:'text-blue-700 bg-blue-50'}];
const format=(v:unknown)=>Number.isFinite(Number(v))&&v!==null&&v!==undefined?Number(v).toLocaleString('en-IN'):'—';
export function WorkspaceDashboard({user,onNavigate}:{user:UserAccount;onNavigate:(s:NavSection,filter?:NavFilter)=>void}){
 const [detail,setDetail]=useState<DashboardMetric|null>(null);

 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[loading,setLoading]=useState(true),[updated,setUpdated]=useState('');
 useEffect(()=>{if(user.role==='Finance Officer'){setLoading(false);return;}let active=true;setLoading(true);setError('');apiFetch('/api/dashboard').then(d=>{if(active){setData(d);setUpdated(new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}));}}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false);});return()=>{active=false}},[user.id,user.role,refresh]);
 const worklist:any[]=data?.worklist||[],siteStaff=['Clinical Research Coordinator','Principal Investigator'].includes(user.role),sponsor=['Sponsor','System Administrator'].includes(user.role),finance=user.role==='Finance Officer';
 const actions=cards[user.role]|| (ROLE_NAV[user.role]||[]).filter(s=>s!=='dashboard').map(s=>[s.charAt(0).toUpperCase()+s.slice(1),s] as [string,NavSection]);
 const recruitment:any[]=data?.charts?.siteRecruitment||[];
 const target=siteStaff||user.assignedSiteDetails?.length?recruitment.reduce((sum,r)=>sum+Number(r.enrolment_target||0),0):Number(data?.kpis?.enrolmentTarget||0);
 const enrolled=Number(data?.kpis?.totalEnrolled||0),pct=target>0?Math.min(100,Math.round(enrolled/target*100)):0;
 const portal=portalForRole(user.role);
 const trend:any[]=data?.charts?.recruitmentTrend||[],maxTrend=Math.max(1,...trend.map(t=>Number(t.enrolled)||0)),verified=Number(data?.kpis?.verifiedVisits||0),completed=Number(data?.kpis?.completedVisits||0);
 const sdv=completed?Math.round(verified/completed*100):0;
 return <div className="vz-overview space-y-4">
  <div className="flex flex-wrap items-center gap-3">
   <div className="mr-auto">
    <h2 className="text-3xl tracking-tight font-bold">{portal==='site'?'Site':portal==='sponsor'?'Sponsor':'CRO'} overview</h2>
    <p className="text-sm text-slate-500 mt-1">{user.full_name} · {ROLE_LABEL[user.role]||user.role} · {user.organization}</p>
   </div>
   {!finance&&<button disabled={loading} onClick={()=>setRefresh(x=>x+1)} className="vz-toggle">
    <RefreshCw size={15}/>{loading?'Refreshing…':'Refresh'} {updated}
   </button>}
   {siteStaff&&<button className="vz-registry" onClick={()=>onNavigate('patients')}><Users size={17}/>Patient registry<ArrowRight size={15}/></button>}
  </div>
 {portal==='cro'&&!finance&&data?.kpis?.totalSites===0&&<div role="status" className="rounded-xl bg-amber-50 text-amber-900 border border-amber-200 p-4 text-sm">No sites currently authorized. Ask Sponsor Super Admin to assign the CRO and its permitted sites.</div>}
 {error&&<div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800 text-sm">{error} <button className="underline" onClick={()=>setRefresh(v=>v+1)}>Retry</button></div>}
  {!finance&&<>
   <div className="vz-strip">
    {metrics.map(({label,key,Icon,color})=><button type="button" aria-label={label+' — view details'} disabled={!data} key={key} onClick={()=>setDetail(key)}>
     <span className={'rounded-full p-2 '+color}><Icon size={20}/></span>
     <span>{label}<strong>{format(data?.kpis?.[key])}</strong></span>
    </button>)}
   </div>
   <div className="vz-panels">
    <button disabled={!data} className="vz-recruit" aria-label="Enrolled subjects — view details" onClick={()=>setDetail('totalEnrolled')}>
     <span className="vz-people" aria-hidden="true"/>
     <span className="vz-count">
      <b>{siteStaff?'Site recruitment':'Recruitment progress'}</b>
      <span><strong>{data?format(enrolled):'—'}</strong> / {data&&target>0?format(target):'—'}</span>
      <span className="vz-track"><span style={{width:pct+'%'}}/></span>
      <span>{data&&target>0?pct+'% of target':'Enrollment target'}</span>
     </span>
    </button>
    <section className="vz-ready">
     <h3>Site readiness</h3>
     <div>
      <button disabled={!data} onClick={()=>setDetail('sdvCompletion')}>
       <span className="vz-ring" style={{background:'conic-gradient(var(--accent) '+sdv+'%,var(--track) 0)'}}><b>{completed?sdv+'%':'—'}</b></span>
       <span><b>SDV completion</b>{data?verified+' of '+completed+' completed visits verified':'—'}</span>
      </button>
      <button disabled={!data} onClick={()=>setDetail('siteActivation')}><b>Site activation</b>
       <strong>{format(data?.kpis?.activeSites)} / {format(data?.kpis?.totalSites)}</strong>
       {format(data?.kpis?.pendingSiteApprovals)} pending approval
      </button>
     </div>
     <button disabled={!data} onClick={()=>setDetail('upcomingFollowups')} className="vz-due"><CalendarClock size={16}/>{format(data?.kpis?.overdueFollowups)} overdue visits <ChevronRight size={16}/></button>
    </section>
   </div>
  </>}
 {siteStaff&&<section className="bg-white border border-slate-200 rounded-xl overflow-hidden"><div className="p-5 flex items-center justify-between gap-3"><div><h3 className="font-bold text-navy-900">Screening & enrollment worklist</h3><p className="text-xs text-slate-500 mt-1">Review subjects awaiting consent or eligibility.</p></div><span className="bg-teal-50 text-teal-700 rounded-full px-3 py-1 text-sm font-semibold">{data?worklist.length:'—'}</span></div>{worklist.length?worklist.map(p=><button key={p.id} onClick={()=>onNavigate('patients',{participantId:p.id,tab:'Screening'})} className="w-full flex justify-between items-center border-t px-5 py-4 text-left text-sm hover:bg-slate-50"><div><div className="font-semibold">{p.screening_id}</div><div className="text-xs text-slate-500">{p.site_code} · {p.status==='Eligible'?'PI approved — enrollment pending':'Screening / consent / eligibility review'}</div></div><ChevronRight size={17} className="text-teal-700"/></button>):<p className="text-sm text-slate-500 px-5 pb-5">{data?'No subjects awaiting screening or enrollment.':loading?'Loading screening worklist…':'Worklist unavailable.'}</p>}</section>}
 <section className="bg-white border border-slate-200 rounded-xl p-5"><h3 className="font-bold text-navy-900 mb-4">Quick access</h3><div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">{actions.map(([label,s])=>{const Icon=icons[s]||BriefcaseBusiness;return <button key={s} onClick={()=>onNavigate(s)} className="group flex items-center justify-between text-left gap-3 rounded-xl border border-slate-200 px-4 py-4 hover:border-teal-500 hover:bg-teal-50/40 transition-colors"><span className="flex gap-3 items-center"><span className="bg-teal-50 text-teal-700 p-2 rounded-lg"><Icon size={19}/></span><span className="text-sm font-semibold text-navy-900">{label}</span></span><ArrowRight size={17} className="text-teal-700 shrink-0"/></button>})}</div></section>
 {!finance&&data&&<section className="rounded-xl bg-white border p-5"><div className="flex justify-between"><h3 className="font-bold">Recruitment trend</h3><span className="text-xs text-slate-500">Enrolled by recorded enrollment month</span></div>{trend.length?<div className="flex gap-2 mt-5 overflow-x-auto">{trend.slice(-12).map(t=><div key={t.month} className="min-w-[48px] flex-1 flex flex-col text-center"><div className="h-32 flex flex-col justify-end items-center"><span className="text-xs font-semibold mb-1">{format(t.enrolled)}</span><div title={t.month+': '+t.enrolled} className="bg-teal-600 rounded-t w-4/5 max-w-12" style={{height:(Number(t.enrolled)/maxTrend*100)+'px'}}/></div><span className="mt-2 text-[10px] text-slate-500 whitespace-nowrap">{t.month}</span></div>)}</div>:<p className="text-sm text-slate-500 mt-4">No enrollment dates recorded yet.</p>}</section>}
 {sponsor&&data&&<div className="grid xl:grid-cols-5 gap-4"><section className="xl:col-span-3 bg-white border rounded-xl p-5"><div className="flex items-center justify-between mb-4"><h3 className="font-bold">Site recruitment</h3><span className="text-xs text-slate-500">{recruitment.length} sites</span></div><div className="space-y-4 max-h-[340px] overflow-y-auto pr-1">{recruitment.map(s=>{const t=Number(s.enrolment_target)||0,n=Number(s.enrolled)||0;return <div key={s.site_code}><div className="flex justify-between gap-2 text-sm mb-2"><span className="font-medium">{s.site_code} · {s.hospital_name}</span><span className="tabular-nums text-slate-600 whitespace-nowrap">{format(n)} / {format(t)}</span></div><div className="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div style={{width:(t>0?Math.min(100,100*n/t):0)+'%'}} className="h-full rounded-full bg-teal-600"/></div></div>})}{!recruitment.length&&<p className="text-sm text-slate-500">No registered sites.</p>}</div></section>
 <section className="xl:col-span-2 bg-white border rounded-xl p-5"><h3 className="font-bold mb-4">Study oversight</h3><div className="grid grid-cols-2 gap-2">{[['Safety events','totalAe'],['Serious events','totalSae'],['Overdue visits','overdueFollowups'],['Pending PI signatures','pendingPiSignatures'],['Pending safety review','pendingSafetyReports'],['Open deviations','protocolDeviations'],['Pending SDV','pendingSdv'],['Missed visits','missedVisits']].map(([label,key])=><div key={key} className="p-3 bg-slate-50 border border-slate-100 rounded-lg"><p className="text-xs text-slate-500">{label}</p><strong className="text-xl tabular-nums text-navy-900 mt-1 block">{format(data.kpis[key])}</strong></div>)}</div></section></div>}
 {!finance&&data?.charts?.visitCompletion?.length>0&&<section className="bg-white rounded-xl border p-5"><div className="flex flex-wrap items-center justify-between gap-2 mb-4"><h3 className="font-bold">Visit completion</h3><p className="text-xs text-slate-500">Completed · Pending · Missed</p></div><div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">{data.charts.visitCompletion.map((v:any)=>{const c=Number(v.completed)||0,p=Number(v.pending)||0,m=Number(v.missed)||0,total=c+p+m;return <div key={v.visit_number} className="rounded-lg bg-slate-50 p-3"><div className="flex justify-between text-sm font-semibold"><span>{v.visit_number}</span><span className="text-teal-700">{total?Math.round(c/total*100):0}%</span></div><div className="h-2 flex rounded-full overflow-hidden bg-slate-200 mt-3">{[[c,'bg-teal-600'],[p,'bg-blue-300'],[m,'bg-amber-500']].map(([n,col],i)=><div key={i} className={String(col)} style={{width:(total?Number(n)/total*100:0)+'%'}}/>)}</div><p className="mt-2 text-xs text-slate-500">{c} complete / {total}</p></div>})}</div></section>}
 {finance&&<p className="bg-white border p-4 rounded-xl text-sm">Open Study Operations for budgets, invoices and approvals. Clinical data is not accessible.</p>}
 {detail&&<DashboardDrilldown metric={detail} role={user.role} data={data} onClose={()=>setDetail(null)} onNavigate={onNavigate}/>}
 <p className="text-xs flex gap-1 items-center text-slate-500"><ShieldCheck size={15}/> Access is determined by verified account and site delegation. Staging data only.</p></div>
}

