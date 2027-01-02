import { expiryReview } from '../lib/documentExpiry';
import {DocumentBrowser} from '../components/StartupReview';
import {MonitoringDraft,CapaDraft,LockReview} from '../components/Quality32';
import {downloadChartWorkbook,pmpReportSheets} from '../lib/operationalReport';
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Lock, Download, ShieldCheck, AlertTriangle, FileSignature } from 'lucide-react';
import {EdcModal} from './EdcModal';
import { apiFetch, exportToCsv } from '../lib/api';

function useReviewData<T>(path:string, save:React.Dispatch<React.SetStateAction<T>>) {
  const [status, setStatus] = useState<'loading'|'failed'|'ready'>('loading');
  const [version, retry] = React.useReducer((n:number)=>n+1,0);
  function reload(){setStatus('loading');retry()}
  useEffect(()=>{
    let active=true;
    apiFetch<T>(path).then(result=>{
      if(active){save(result);setStatus('ready')}
    }).catch(()=>{if(active)setStatus('failed')});
    return ()=>{active=false};
  },[version,path,save]);
  const notice=status==='loading'?<p role="status">Loading records…</p>:status==='failed'?
    <div role="alert" className="p-4 bg-rose-50 text-rose-900">Records unavailable. Check access or connection. <button className="underline" onClick={reload}>Retry</button></div>:null;
  return {notice,reload};
}

export const DevicesPage: React.FC = () => {
  const [data, setData] = useState<{ brands: any[]; implanted: any[] }>({ brands: [], implanted: [] });
  const {notice} = useReviewData('/api/devices/ifu',setData);
  if(notice)return notice;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-navy-900">Medical Device Master & IFU Repository (Appendices 2–9)</h2>
        <p className="text-xs text-slate-500">All 8 study brands. Sizes: Diameters 2.00–4.50 mm; Lengths 8–48 mm. Unverified OCR IFUs are flagged.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {data.brands.map((b) => (
          <div key={b.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-navy-900">{b.brand_name}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${b.human_verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                {b.human_verified ? 'IFU Verified' : 'OCR Pending Visual Check'}
              </span>
            </div>
            <div className="text-[11px] text-slate-500">{b.ifu_appendix} ({b.ifu_version})</div>
            <div className="text-[11px] text-slate-600">{b.alloy_material} • {b.drug_coating}</div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <div className="px-4 py-3 border-b font-bold text-xs text-navy-900">Implanted Device Accountability Log</div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Participant</th>
              <th className="px-4 py-2.5">Brand</th>
              <th className="px-4 py-2.5">Size (D × L)</th>
              <th className="px-4 py-2.5">Batch / Lot</th>
              <th className="px-4 py-2.5">Serial No</th>
              <th className="px-4 py-2.5">Implant Date</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.implanted.map((d) => (
              <tr key={d.id}>
                <td className="px-4 py-2.5 font-mono font-bold">{d.participant_id} ({d.site_code})</td>
                <td className="px-4 py-2.5 font-semibold text-teal-700">{d.brand_name}</td>
                <td className="px-4 py-2.5 font-mono">{d.stent_diameter_mm} × {d.stent_length_mm} mm</td>
                <td className="px-4 py-2.5 font-mono">{d.batch_lot_number}</td>
                <td className="px-4 py-2.5 font-mono">{d.serial_number}</td>
                <td className="px-4 py-2.5 font-mono">{d.implantation_date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const MonitoringPage: React.FC<{canVerify?:boolean;canSign?:boolean;initialStatus?:string}> = ({canVerify=true,canSign=true,initialStatus}) => {
  const [data, setData] = useState<{ visits: any[]; pendingSdv: any[] }>({ visits: [], pendingSdv: [] });
  const [msg, setMsg] = useState('');
  const [reviewId,setReviewId]=useState(''),[filter,setFilter]=useState(''),[statusFilter,setStatusFilter]=useState(initialStatus||'All');
  const load = () => {
    apiFetch<{ visits: any[]; pendingSdv: any[] }>('/api/monitoring').then(setData).catch(e => setMsg(e.message));
  };
  useEffect(load, []);

  const updateSdv = async (visitId: string, sdv_status: string) => {
    setMsg('');
    if(!window.confirm('Confirm source review of every saved form for this visit?'))return;
    try {
      await apiFetch(`/api/sdv/${visitId}`, { method: 'POST', body: JSON.stringify({ sdv_status }) });
      setMsg(`SDV updated to ${sdv_status}`);
      load();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'SDV error');
    }
  };

  const signVisit = async (visitId: string) => {
    setMsg('');
    try {
      const res = await apiFetch<{ sigId: string }>(`/api/sign/${visitId}`, { method: 'POST' });
      setMsg(`PI Electronic Signature recorded (${res.sigId})`);
      load();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'Signature error');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-navy-900">CRA Monitoring, Source Data Verification (SDV) & PI Signatures</h2>
        <p className="text-xs text-slate-500">Completed visits require CRA SDV verification and Principal Investigator electronic signature.</p>
      </div>
      <MonitoringDraft visits={data.pendingSdv}/>
      {msg && <div className="p-3 bg-teal-50 border border-teal-200 text-teal-800 rounded-lg text-xs">{msg}</div>}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <div className="px-4 py-3 border-b font-bold text-xs text-navy-900">Visit monitoring — EDC, SDV & PI signature queue</div>
        <div className="p-3 flex gap-2 flex-wrap"><input className="border rounded px-3 py-2 text-sm" placeholder="Search site / participant" value={filter} onChange={e=>setFilter(e.target.value)}/><select className="border rounded px-3 py-2 text-sm" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option>All</option><option>In Progress</option><option>Completed</option><option>SDV pending</option><option>Verified</option></select></div><table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Participant</th>
              <th className="px-4 py-2.5">Visit</th>
              <th className="px-4 py-2.5">SDV Status</th>
              <th className="px-4 py-2.5">PI Signature</th>
              <th className="px-4 py-2.5">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.pendingSdv.filter(v=>[v.site_code,v.participant_id,v.visit_number].join(' ').toLowerCase().includes(filter.toLowerCase())&&(statusFilter==='All'||statusFilter===v.visit_status||statusFilter==='Verified'&&v.sdv_status==='Verified'||statusFilter==='SDV pending'&&v.sdv_status!=='Verified')).map((v) => (
              <tr key={v.visit_id}>
                <td className="px-4 py-2.5 font-mono font-bold">{v.participant_id} ({v.site_code})</td>
                <td className="px-4 py-2.5">{v.visit_number} — {v.visit_name}<div className="mt-1 text-slate-500">{v.visit_status} · {v.edc_completion_pct??0}%</div></td>
                <td className="px-4 py-2.5 font-semibold">{v.sdv_status}</td>
                <td className="px-4 py-2.5 font-semibold">{v.pi_signature_status}</td>
                <td className="px-4 py-2.5 flex gap-2">
                  <button onClick={()=>setReviewId(v.visit_id)} disabled={!canVerify} className="px-2.5 py-1 rounded border border-teal-600 text-teal-800 font-semibold">Open field review</button><button disabled={!canVerify||v.visit_status!=='Completed'} onClick={() => updateSdv(v.visit_id, 'Verified')} className="px-2.5 py-1 rounded bg-teal-600 text-white font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Verify SDV
                  </button>
                  <button disabled={!canSign} onClick={() => signVisit(v.visit_id)} className="px-2.5 py-1 rounded bg-navy-900 text-white font-semibold flex items-center gap-1">
                    <FileSignature className="w-3 h-3" /> PI e-Sign
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {reviewId&&<EdcModal visitId={reviewId} readOnly onClose={()=>setReviewId('')} onSaved={load}/>}
    </div>
  );
};

export const DeviationsPage: React.FC = () => {
  const [rows, setRows] = useState<any[]>([]);
  const {notice} = useReviewData('/api/deviations',setRows);
  if(notice)return notice;
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-navy-900">Protocol Deviation & CAPA Management</h2>
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b text-slate-600">
            <tr>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">Site / Participant</th>
              <th className="px-4 py-3">Section & Category</th>
              <th className="px-4 py-3">Description & CAPA</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-mono font-bold">{r.id}</td>
                <td className="px-4 py-3">{r.site_code} • {r.participant_id || 'Site-level'}</td>
                <td className="px-4 py-3"><div className="font-semibold">{r.category}</div><div className="text-slate-500">{r.protocol_section}</div></td>
                <td className="px-4 py-3"><div>{r.description}</div><div className="text-[11px] text-teal-700 mt-0.5">CAPA: {r.preventive_action || 'Pending'}</div><CapaDraft row={r}/></td>
                <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold">{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const DocumentsPage: React.FC = () => {
  const [docs, setDocs] = useState<any[]>([]);
  const [state,status]=useState('loading'),[attempt,retry]=useState(0);
  useEffect(() => {
    let active=true;
    status('loading');
    apiFetch<any[]>('/api/documents').then(rows=>{if(active){if(!Array.isArray(rows))throw Error();setDocs(rows);status('ready')}}).catch(()=>{if(active)status('failed')});
    return ()=>{active=false};
  }, [attempt]);
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-navy-900">Study, Site, Patient & Safety Document Repository (eTMF)</h2>
      <p className="text-xs text-slate-500">Recorded version labels are shown as filed; linked revision history is not yet available.</p>
      {state==='failed'?<p role="alert">Documents unavailable. <button className="underline" onClick={()=>retry(n=>n+1)}>Retry</button></p>:state==='loading'?<p role="status">Loading documents…</p>:<DocumentBrowser docs={docs}>{(rows,review)=>(
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b text-slate-600">
            <tr>
              <th className="px-4 py-3">Scope</th>
              <th className="px-4 py-3">Category & Title</th>
              <th className="px-4 py-3">File & Version</th>
              <th className="px-4 py-3">Expiry date / status</th>
              <th className="px-4 py-3">Verification</th>
              <th className="px-4 py-3">Uploaded By</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((d) => (
              <tr key={d.id}>
                <td className="px-4 py-3 font-semibold">{d.scope}<div className="text-slate-500 font-normal">{d.site_id||"No site reference"}</div></td>
                <td className="px-4 py-3"><div className="font-bold text-navy-900">{d.title}</div><div className="text-slate-500">{d.category}</div></td>
                <td className="px-4 py-3 font-mono">{d.file_name} {String(d.version??'').trim()?'(v'+d.version+')':'· Version unavailable'}</td>
                <td className="px-4 py-3">{(()=>{const e=expiryReview(d.expiry_date,review.today,review.horizon);return <><div>{e.state==='Invalid date'?'Invalid date':d.expiry_date?.trim()||'Not recorded'}</div><span className={'font-semibold '+(e.state==='Expired'?'text-rose-700':e.state==='Expiring soon'||e.state==='Due today'?'text-amber-700':'text-slate-600')}>{e.state}{e.days!==null&&e.days!==0?' · '+Math.abs(e.days)+'d '+(e.days<0?'overdue':'remaining'):''}</span></>})()}</td>
                <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">{d.verification_status}</span></td>
                <td className="px-4 py-3">{d.uploaded_by}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}</DocumentBrowser>}
    </div>
  );
};

export const LocksPage: React.FC = () => {
  const [data, setData] = useState<{ history: any[]; readiness: Record<string, number> }>({ history: [], readiness: {} });
  const [targetId, setTargetId] = useState('');
  const [saving,setSaving]=useState(false);
  const [action, setAction] = useState('Freeze');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');

  const {notice,reload:load} = useReviewData('/api/locks',setData);
  if(notice)return notice;

  const handleLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if(saving||!targetId.trim()||!reason.trim())return;
    setSaving(true);
    setMsg('');
    try {
      await apiFetch('/api/locks', { method: 'POST', body: JSON.stringify({ lock_level: 'Visit', target_id: targetId.trim(), action, reason: reason.trim() }) });
      setMsg(`${action} applied to ${targetId}`);
      setReason('');
      setTargetId('');
      load();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'Lock error');
    } finally {setSaving(false)}
  };

  return (
    <div className="space-y-5">
      <h2 className="text-lg font-bold text-navy-900">Database Freeze & Lock Readiness</h2>
      <LockReview key={JSON.stringify(data.readiness)} counts={data.readiness}/>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
        {Object.entries(data.readiness).map(([k, v]) => (
          <div key={k} className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
            <div className="text-slate-500 capitalize">{k.replace(/([A-Z])/g, ' $1')}</div>
            <div className={`text-xl font-bold mt-1 ${v === 0 ? 'text-emerald-600' : 'text-amber-600'}`}>{v}</div>
          </div>
        ))}
      </div>

      {msg && <div className="p-3 bg-teal-50 text-teal-800 rounded-lg text-xs">{msg}</div>}

      <form onSubmit={handleLock} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-wrap gap-3 items-end text-xs">
        <div>
          <label className="block text-[11px] font-semibold mb-1">Target Visit ID</label>
          <input required disabled={saving} placeholder="Enter visit ID" value={targetId} onChange={(e) => setTargetId(e.target.value)} className="border rounded-lg px-3 py-2 font-mono" />
        </div>
        <div>
          <label className="block text-[11px] font-semibold mb-1">Action</label>
          <select value={action} onChange={(e) => setAction(e.target.value)} className="border rounded-lg px-3 py-2">
            <option value="Freeze">Freeze</option>
            <option value="Lock">Lock</option>
            <option value="Unlock">Controlled Unlock</option>
          </select>
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="block text-[11px] font-semibold mb-1">Mandatory Authorization Reason</label>
          <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Document reason..." className="w-full border rounded-lg px-3 py-2" />
        </div>
        <button disabled={saving||!targetId.trim()||!reason.trim()} type="submit" className="disabled:opacity-50 px-4 py-2 bg-navy-900 text-white rounded-lg font-semibold flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5" /> Execute
        </button>
      </form>
    </div>
  );
};

export const ReportsPage: React.FC<{canExport?:boolean;canChartExport?:boolean}> = ({canExport=true,canChartExport=false}) => {
  const [summary, setSummary] = useState<any>(null);const [reportError,setReportError]=useState(''),[exporting,setExporting]=useState(false);
  const exportCharts=async()=>{setExporting(true);setReportError('');try{const [dash,fresh]=await Promise.all([apiFetch('/api/dashboard'),apiFetch('/api/reports/summary')]);downloadChartWorkbook('Lotus_PMP_Study_Report.xlsx',pmpReportSheets(dash,fresh));}catch(e){setReportError((e as Error).message)}finally{setExporting(false)}};
  useEffect(() => {
    apiFetch('/api/reports/summary').then(setSummary).catch(e=>setReportError(e.message));
  }, []);

  const aggregateRows=summary?[{study:'Clinexel-PMP-001',enrolled:summary.enrolledCount,mace_participants:summary.maceParticipantCount,mace_rate_percent:summary.maceRatePct,poce_participants:summary.poceParticipantCount}]:[];
  const downloadParticipants = async () => {
    const rows = await apiFetch<Record<string, unknown>[]>('/api/participants');
    exportToCsv('Clinexel-PMP-001_Participants.csv', rows);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-navy-900">Biostatistical Analysis & Regulatory Exports</h2>
          <p className="text-xs text-slate-500">Participant-level composite endpoint rates (preventing duplicate event counting).</p>
        </div>
        <div className="flex flex-wrap gap-2 no-print">{canChartExport&&<button disabled={exporting} onClick={()=>void exportCharts()} className="bg-teal-700 text-white rounded-lg px-3 py-2 text-xs font-semibold flex items-center gap-2"><Download className="w-4 h-4"/>{exporting?'Preparing Excel…':'Excel report with charts'}</button>}{summary&&<><button onClick={()=>exportToCsv('CLINXEL_Aggregate_Report.csv',aggregateRows)} className="border rounded px-3 py-2 text-xs font-semibold">Aggregate CSV</button><button onClick={()=>window.print()} className="border rounded px-3 py-2 text-xs font-semibold">Print / Save PDF</button></>}{canExport&&<button onClick={()=>void downloadParticipants().catch(e=>setReportError(e.message))} className="px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold flex items-center gap-1.5">
          <Download className="w-4 h-4" /> Export Registry CSV
        </button>}</div>
      </div>

      {reportError&&<p role="alert" className="text-rose-700 text-sm">{reportError}</p>}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
          <div className="bg-white rounded-xl border p-4 shadow-sm">
            <div className="text-slate-500">Enrolled Analysis Set</div>
            <div className="text-2xl font-bold text-navy-900 mt-1">{summary.enrolledCount}</div>
          </div>
          <div className="bg-white rounded-xl border p-4 shadow-sm">
            <div className="text-slate-500">MACE Participants</div>
            <div className="text-2xl font-bold text-rose-600 mt-1">{summary.maceParticipantCount} ({summary.maceRatePct}%)</div>
          </div>
          <div className="bg-white rounded-xl border p-4 shadow-sm">
            <div className="text-slate-500">PoCE Participants</div>
            <div className="text-2xl font-bold text-amber-600 mt-1">{summary.poceParticipantCount}</div>
          </div>
          <div className="bg-white rounded-xl border p-4 shadow-sm">
            <div className="text-slate-500">Brands Implanted</div>
            <div className="text-2xl font-bold text-teal-700 mt-1">{summary.brandDist?.length || 0}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AuditTrailPage: React.FC = () => {
  const [rows, setRows] = useState<any[]>([]);
  const [term,setTerm]=useState('');
  const {notice} = useReviewData('/api/audit-trail',setRows);
  const filtered=rows.filter(a=>[a.timestamp,a.user_name,a.user_role,a.action,a.entity_type,a.entity_id,a.reason].join(' ').toLowerCase().includes(term.trim().toLowerCase()));
  if(notice)return notice;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-navy-900">Audit trail · staging</h2>
          <p className="text-xs text-slate-500">Review events visible to your role. Retention and completeness require independent validation.</p>
        </div>
        <button disabled={!filtered.length} onClick={() => exportToCsv('PMP_Audit_Trail.csv', filtered)} className="px-3 py-1.5 rounded-lg border bg-white text-xs font-semibold flex items-center gap-1.5">
          <Download className="w-3.5 h-3.5" /> Export Audit CSV
        </button>
      </div>
      <label className="block text-sm">Filter loaded events
        <input type="search" className="border rounded-lg p-2 mx-3" placeholder="Role, ID, date, action or reason" value={term} onChange={e=>setTerm(e.target.value)}/>
        {filtered.length} of {rows.length} loaded · CSV includes matching events only
      </label>
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Timestamp (UTC)</th>
              <th className="px-4 py-2.5">User & Role</th>
              <th className="px-4 py-2.5">Action</th>
              <th className="px-4 py-2.5">Target</th>
              <th className="px-4 py-2.5">Details / Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filtered.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{a.timestamp}</td>
                <td className="px-4 py-2.5"><div className="font-semibold">{a.user_name}</div><div className="text-[11px] text-slate-500">{a.user_role}</div></td>
                <td className="px-4 py-2.5 font-mono font-bold text-navy-900">{a.action}</td>
                <td className="px-4 py-2.5 font-mono text-[11px]">{a.entity_type}: {a.entity_id}</td>
                <td className="px-4 py-2.5 text-[11px]">{a.new_value} {a.reason && <span className="text-slate-500">({a.reason})</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const Phase0Page: React.FC = () => {
  const [data, setData] = useState<{ rtm: any[]; discrepancies: any[] }>({ rtm: [], discrepancies: [] });
  const {notice,reload:load} = useReviewData('/api/phase0/rtm',setData);
  if(notice)return notice;

  const approveDisc = async (id: string) => {
    await apiFetch(`/api/phase0/discrepancies/${id}/approve`, { method: 'POST' });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-navy-900">Phase 0: Requirements Traceability Matrix & Protocol Discrepancy Register</h2>
        <p className="text-xs text-slate-500">Accounts for PDF Pages 1–73 of Clinexel-PMP-001 v2.0. Unresolved clinical rules & scanned IFU OCR items are explicitly flagged.</p>
      </div>

      {/* Discrepancy Register */}
      <div className="bg-white rounded-xl border border-amber-200 p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600" /> Protocol Discrepancy Register (Requires Study Team Sign-off)
        </div>
        <div className="space-y-2">
          {data.discrepancies.map((d) => (
            <div key={d.id} className="p-3 rounded-lg bg-amber-50/50 border border-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="font-bold text-navy-900">{d.id}: {d.section_a} vs {d.section_b}</div>
                <div className="text-slate-700">{d.description}</div>
                <div className="text-teal-800 font-medium">Operational Rule: {d.proposed_operational_rule}</div>
              </div>
              <div className="shrink-0">
                {d.approval_status === 'Approved by Study Team' ? (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-semibold flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Approved ({d.approved_by})
                  </span>
                ) : (
                  <button onClick={() => approveDisc(d.id)} className="px-3 py-1.5 rounded-lg bg-navy-900 text-white font-semibold">
                    Approve Rule
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* RTM Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b text-slate-600">
            <tr>
              <th className="px-3 py-2.5">Req ID / Pages</th>
              <th className="px-3 py-2.5">Protocol Section & Requirement</th>
              <th className="px-3 py-2.5">Module / DB Table</th>
              <th className="px-3 py-2.5">Validation & Logic</th>
              <th className="px-3 py-2.5">Clarification / Approval</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.rtm.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2.5 font-mono">
                  <div className="font-bold">{r.id}</div>
                  <div className="text-[11px] text-slate-500">{r.pdf_page_range}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-navy-900">{r.protocol_section}</div>
                  <div className="text-slate-600">{r.exact_requirement}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-semibold">{r.app_module}</div>
                  <div className="font-mono text-[11px] text-slate-500">{r.db_table}</div>
                </td>
                <td className="px-3 py-2.5 text-[11px] text-slate-600">{r.validation_rule}</td>
                <td className="px-3 py-2.5 text-[11px]">
                  <div className="text-amber-700 font-medium">{r.clarification_required}</div>
                  <div className="text-slate-500">{r.approval_status}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
