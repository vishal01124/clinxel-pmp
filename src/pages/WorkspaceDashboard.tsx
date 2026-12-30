import React,{useEffect,useState} from 'react';
import {ArrowRight,Building2,ShieldCheck} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {ROLE_LABEL,ROLE_NAV} from '../lib/workspace';
import type {NavSection,NavFilter,UserAccount} from '../types';
const cards:Record<string,[string,NavSection][]> = {
 'System Administrator':[['Manage team accounts','access'],['Configure sites','sites']],
 'Clinical Research Coordinator':[['Patient registration & EDC','patients'],['Scheduled follow-ups','followups'],['Respond to queries','queries'],['Safety case entry','safety']],
 'Clinical Research Associate':[['Assigned site monitoring / SDV','monitoring'],['Review participant eCRFs','patients'],['Raise and close queries','queries']],
 'Sponsor':[['Study oversight & approvals','management'],['Study-level aggregate reports','reports']],
 'Principal Investigator':[['Review site participants and EDC','patients'],['Review follow-ups','followups'],['Review safety','safety']],
};
export function WorkspaceDashboard({user,onNavigate}:{user:UserAccount;onNavigate:(s:NavSection,filter?:NavFilter)=>void}){
 const [data,setData]=useState<any>(null),[error,setError]=useState('');
 useEffect(()=>{if(user.role!=='Finance Officer')apiFetch('/api/dashboard').then(setData).catch(e=>setError(e.message))},[user.id,user.role]);
 const worklist:any[]=data?.worklist||[];
 const isSiteStaff=['Clinical Research Coordinator','Principal Investigator'].includes(user.role);

 const actions=cards[user.role]|| (ROLE_NAV[user.role]||[]).filter(s=>s!=='dashboard').map(s=>[s.charAt(0).toUpperCase()+s.slice(1),s] as [string,NavSection]);
 return <div className="space-y-5"><div className="rounded-xl bg-navy-900 text-white p-6"><div className="text-teal-300 text-xs font-semibold uppercase tracking-wide">{ROLE_LABEL[user.role]||user.role} workspace</div><h2 className="text-2xl font-bold mt-2">Welcome, {user.full_name}</h2><p className="text-slate-300 text-sm mt-1">{user.organization} · {user.email}</p>{user.assignedSiteDetails?.map(s=><div key={s.id} className="mt-3 flex gap-2 items-center text-sm"><Building2 className="w-4 h-4 text-teal-300"/>{s.site_code} — {s.hospital_name} | PI: {s.pi_name}</div>)}{!user.assignedSiteDetails?.length&&<p className="mt-3 text-sm text-teal-200">Study-wide role-limited access</p>}</div>
 {error&&<p className="text-rose-700 text-sm">{error}</p>}
 {!data&&!error&&user.role!=='Finance Officer'&&<div role="status" className="rounded-xl border bg-white p-4 text-sm text-slate-500">Loading current study metrics…</div>}
 {data&&<div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">{([['Active sites','activeSites'],['Enrolled subjects','totalEnrolled'],['Open queries','openQueries'],['Pending follow-ups','upcomingFollowups']] as const).map(([label,key])=><div key={key} className="p-4 bg-white rounded-xl border"><div className="text-sm text-slate-500">{label}</div><div className="text-3xl font-bold text-navy-900 mt-2">{data.kpis[key]}</div></div>)}</div>}
 <div className="grid md:grid-cols-2 gap-3">{actions.map(([label,s])=><button key={s} onClick={()=>onNavigate(s)} className="bg-white border rounded-xl p-5 flex items-center justify-between hover:border-teal-500 text-left font-semibold text-navy-900">{label}<ArrowRight className="w-4 h-4 text-teal-700"/></button>)}</div>
 {isSiteStaff&&<div className="bg-white border rounded-xl p-5"><h3 className="font-bold text-navy-900">Screening & enrollment worklist</h3>{worklist.length?worklist.map(p=><button key={p.id} onClick={()=>onNavigate('patients',{participantId:p.id,tab:'Screening'})} className="w-full flex justify-between items-center border-t py-3 text-left text-sm"><div><div className="font-semibold">{p.screening_id}</div><div className="text-xs text-slate-500">{p.site_code} · {p.status==='Eligible'?'PI approved — enrollment pending':'Screening / consent / eligibility review'}</div></div><ArrowRight className="w-4 h-4 text-teal-700"/></button>):<p className="text-sm text-slate-500 mt-2">{data?'No subjects awaiting screening or enrollment.':'Loading screening worklist…'}</p>}</div>}
 {user.role==='Finance Officer'&&<p className="bg-white border p-4 rounded-xl">Open Study Operations for budgets, invoices and approvals. Clinical data is not accessible.</p>}
 {user.role==='Sponsor'&&data&&<div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">{[['Safety events','totalAe'],['Serious events','totalSae'],['Overdue visits','overdueFollowups'],['Pending PI signatures','pendingPiSignatures'],['Pending safety review','pendingSafetyReports'],['Open deviations','protocolDeviations'],['Pending SDV','pendingSdv'],['Missed visits','missedVisits']].map(([label,key])=><div key={key} className="p-4 bg-white rounded-xl border"><div className="text-sm text-slate-500">{label}</div><div className="text-2xl font-bold text-navy-900 mt-2">{data.kpis[key]}</div></div>)}</div>}
 {user.role==='Sponsor'&&data&&<div className="bg-white border rounded-xl p-5"><h3 className="font-semibold mb-3">Recruitment by site</h3>{data.charts.siteRecruitment.map((s:any)=><div key={s.site_code} className="py-2 border-t text-sm flex justify-between"><span>{s.site_code} — {s.hospital_name}</span><span>{s.enrolled} / {s.enrolment_target}</span></div>)}</div>}
 <p className="text-xs flex gap-1 items-center text-slate-500"><ShieldCheck className="w-4 h-4"/>Access is determined by the server-side account and delegation, not a role switch.</p></div>
}
