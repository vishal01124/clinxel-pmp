import React,{useState} from 'react';
import {documentFamilies,versionState,type VersionRecord} from '../lib/documentVersions';
import {expiryReview,expiryStates,type ExpiryState} from '../lib/documentExpiry';
export function FilingAlerts<T extends VersionRecord>({records,open}:{records:T[];open:(r:T)=>void}){
 const [horizon,windowDays]=useState(30),[state,filter]=useState<ExpiryState|''>('');
 const today=new Date().toISOString().slice(0,10);
 const approved=documentFamilies(records).flatMap(f=>f.current?[f.current]:[]);
 const rows=approved.map(r=>({r,review:expiryReview(r.document_expiry,today,horizon)}));
 const openRows=rows.filter(x=>state?x.review.state===state:x.review.state!=='Current').sort((a,b)=>(a.review.days??Infinity)-(b.review.days??Infinity));
 return <section className="border rounded-xl bg-white p-4 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold">Current approved document alerts</h3><p className="text-xs text-slate-500">Visible linked families · UTC {today}. In-app review only; no automatic email or site activation.</p></div><label className="text-sm">Warning window <select className="border rounded-lg p-2" value={horizon} onChange={e=>windowDays(Number(e.target.value))}>{[7,30,60,90].map(n=><option key={n} value={n}>{n} days</option>)}</select></label></div>
  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">{expiryStates.map(s=><button key={s} type="button" aria-pressed={s===state} onClick={()=>filter(v=>v===s?'':s)} className={'border rounded-lg p-2 text-left '+(state===s?'ring-2 ring-teal-500':'')}><span className="block text-xs">{s}</span><b className="text-xl">{rows.filter(r=>r.review.state===s).length}</b></button>)}</div>
  <div className="max-h-56 overflow-y-auto divide-y">{openRows.map(({r,review})=><button type="button" key={r.id} className="w-full flex justify-between p-2 gap-2 text-sm text-left" onClick={()=>open(r)}><span>{r.title} · {r.site_id}</span><span>{review.state} · {r.document_expiry||'Not recorded'} →</span></button>)}{!openRows.length&&<p className="text-sm text-slate-500">No matching alerts. Unlinked legacy filings are excluded.</p>}</div>
 </section>
}
export function FilingHistory<T extends VersionRecord & {payload:any}>({row,records,open}:{row:T;records:T[];open:(r:T)=>void}){
 const family=documentFamilies(records).find(f=>f.latest.document_family_id===row.document_family_id);
 return <section className="border rounded-lg p-3 space-y-2"><h3 className="font-semibold">Document version history</h3>{!family?<p className="text-sm text-slate-500">Legacy record: no verified linked version history.</p>:<><p className="text-xs text-slate-500">A draft or returned replacement does not supersede the latest approved version.</p>{family.versions.map(r=><button type="button" key={r.id} onClick={()=>open(r)} className="w-full flex justify-between text-left text-sm p-2 border rounded-lg"><span>Sequence {r.document_sequence} · v{r.payload.version||'—'}{r.id===row.id?' (viewing)':''}</span><span>{versionState(r,records)} · {r.document_expiry||'Expiry unknown'}</span></button>)}</>}</section>
}
