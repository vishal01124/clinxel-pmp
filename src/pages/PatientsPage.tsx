import React, { useEffect, useState } from 'react';
import { UserPlus, Search, ArrowLeft, AlertTriangle, CheckCircle2, FileText, Lock, Pencil } from 'lucide-react';
import { apiFetch, isHostedStaging } from '../lib/api';
import { NavFilter } from '../types';
import { ScreeningWorkflowPanel } from './ScreeningWorkflowPanel';
import { EdcModal } from './EdcModal';
import {LegacyJourney} from './PatientJourney';

const PROFILE_TABS = [
  'Overview', 'Journey Timeline', 'Screening', 'Consent', 'Baseline EDC', 'Medical History', 'Cardiac History',
  'PCI Procedure', 'Lesions', 'Implanted Devices', 'Medications', 'Follow-ups', 'Clinical Events',
  'AE / SAE', 'Incident Reports', 'Queries', 'Documents', 'Protocol Deviations', 'SDV',
  'PI Signatures', 'Audit Trail', 'Study Exit',
] as const;

function PatientDetailsEditor({profile,onSaved,onCancel,onConsent}:{profile:Record<string,any>;onSaved:(review:boolean)=>void;onCancel:()=>void;onConsent:()=>void}){
 const p=profile.participant,pii=profile.pii||{},clinical=!p.participant_id&&['Screened','Eligible'].includes(p.status)&&!profile.visits?.length;
 const [values,setValues]=useState({full_name:String(pii.full_name||''),initials:String(p.initials||''),hospital_id:String(p.hospital_id||''),primary_phone:String(pii.primary_phone||''),preferred_language:String(p.preferred_language||''),age:String(p.age??''),gender:String(p.gender||''),screening_date:String(p.screening_date||'').slice(0,10),implantation_date:String(p.implantation_date||'').slice(0,10),is_provisional:Number(p.is_provisional)===1});
 const [reason,setReason]=useState(''),[duplicate,setDuplicate]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const input='w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 disabled:bg-slate-100';
 async function save(e:React.FormEvent){e.preventDefault();setSaving(true);setError('');try{
   const {age,gender,screening_date,implantation_date,is_provisional,...identity}=values;
   const result=await apiFetch<{reviewRequired?:boolean}>('/api/participants/'+p.id+'/details',{method:'POST',body:JSON.stringify({...identity,...(clinical?{age,gender,screening_date,implantation_date,is_provisional}:{}),reason,expectedUpdatedAt:p.updated_at,confirm_not_duplicate:duplicate})});
   onSaved(!!result.reviewRequired);
 }catch(e){setError((e as Error).message)}finally{setSaving(false)}}
 return <form onSubmit={save} className="bg-white border border-teal-200 rounded-xl shadow-sm p-5 space-y-4 text-sm">
  <div className="flex items-center justify-between"><h3 className="font-bold text-navy-900 text-lg">Edit patient details</h3><button type="button" className="text-sm text-slate-600" onClick={onCancel} disabled={saving}>Cancel</button></div>
  <p className="text-xs text-slate-600">{clinical?'Corrections to identity, clinical information or study dates return prior eligibility and submitted consent for review.':'Clinical eligibility fields and schedule anchor are protected after enrollment/final screen failure. Identity and contact details can be corrected with a reason.'}</p>
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
    {([['full_name','Full name',200],['initials','Initials',30],['hospital_id','Hospital ID',100],['primary_phone','Phone',50],['preferred_language','Preferred language',60]] as const).map(([key,label,max])=><label key={key} className="font-medium">{label}<input className={input} required={key!=='hospital_id'} maxLength={max} value={values[key]} onChange={e=>setValues({...values,[key]:e.target.value})}/></label>)}
    <label className="font-medium">Age<input type="number" min={0} max={130} required={clinical} disabled={!clinical} className={input} value={values.age} onChange={e=>setValues({...values,age:e.target.value})}/></label>
    <label className="font-medium">Sex<select disabled={!clinical} className={input} required={clinical} value={values.gender} onChange={e=>setValues({...values,gender:e.target.value})}><option value="">Select</option><option>Male</option><option>Female</option></select></label>
    {([['screening_date','Screening date'],['implantation_date','Index implantation date']] as const).map(([key,label])=><label key={key} className="font-medium">{label}<input type="date" disabled={!clinical} required={clinical} className={input} value={values[key]} onChange={e=>setValues({...values,[key]:e.target.value})}/></label>)}
    <label className="font-medium">Consent date <input type="date" disabled className={input} value={String(p.consent_date||'').slice(0,10)}/>{clinical&&<button type="button" onClick={onConsent} className="text-xs text-teal-700 underline mt-1">Correct consent evidence</button>}</label>
    <label className="flex gap-2 items-center"><input type="checkbox" disabled={!clinical} checked={values.is_provisional} onChange={e=>setValues({...values,is_provisional:e.target.checked})}/> Provisional pathway</label>
  </div>
  <label className="block font-medium">Correction reason<textarea rows={2} required maxLength={500} className={input} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Describe the verified correction without entering patient identifiers"/></label>
  {error.includes('Potential duplicate')&&<label className="flex gap-2 items-center text-xs"><input type="checkbox" checked={duplicate} onChange={e=>setDuplicate(e.target.checked)}/> I checked the source records and confirmed this is a different participant.</label>}
  {error&&<p role="alert" className="bg-rose-50 rounded-lg p-3 text-rose-800">{error}</p>}
  <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={onCancel} className="border rounded-lg px-4 py-2">Cancel</button><button type="submit" disabled={saving} className="bg-teal-600 text-white font-semibold rounded-lg px-4 py-2 disabled:opacity-50">{saving?'Saving…':'Save patient details'}</button></div>
 </form>;
}

export const PatientsPage: React.FC<{ initialFilter?: NavFilter; canEdit?: boolean;canEnterEdc?:boolean;canReview?:boolean }> = ({ initialFilter,canEdit=true,canEnterEdc=canEdit,canReview=false }) => {
  const [patients, setPatients] = useState<Array<Record<string, unknown>>>([]);
  const [sites, setSites] = useState<Array<Record<string, unknown>>>([]);
  const [sitesLoading, setSitesLoading] = useState(true);
  const [sitesError, setSitesError] = useState('');
  const [search, setSearch] = useState(initialFilter?.search || '');
  const [statusFilter, setStatusFilter] = useState(initialFilter?.status || 'All');
  const [selectedId, setSelectedId] = useState<string | null>(initialFilter?.participantId || null);
  const [profile, setProfile] = useState<Record<string, any> | null>(null);
  const [activeTab, setActiveTab] = useState<string>(initialFilter?.tab||'Overview');
  const [showRegister, setShowRegister] = useState(false);
  const [editingId,setEditingId]=useState<string|null>(null),[editMessage,setEditMessage]=useState('');
  const [openVisitId, setOpenVisitId] = useState<string | null>(null);
  const [openForm,setOpenForm]=useState<string|undefined>();
  const [regForm, setRegForm] = useState({
    site_id: '',
    full_name: '',
    initials: '',
    age: isHostedStaging?'':'55',
    gender: 'Male',
    primary_phone: '',
    preferred_language: 'English',
    hospital_id: '',
    consent_date: isHostedStaging?'':new Date().toISOString().split('T')[0],
    screening_date: '',
    implantation_date: isHostedStaging?'':new Date().toISOString().split('T')[0],
    is_provisional: false,
    confirm_not_duplicate: false,
  });
  const [exitForm, setExitForm] = useState({
    exit_status: 'Consent Withdrawn',
    exit_date: new Date().toISOString().split('T')[0],
    exit_reason: '',
  });
  const [err, setErr] = useState('');

  // The master contains generated IDs, which are distinct from display site codes.
  const eligibleSites = (rows: Array<Record<string, unknown>>) =>
    rows.filter(s => s.status === 'Active' && String(s.ec_approval_number || '').trim());
  const selectableSites = eligibleSites(sites);
  const selectedSite = selectableSites.find(s => String(s.id) === regForm.site_id);

  const loadSites = async () => {
    setSitesLoading(true);
    setSitesError('');
    try {
      const rows = await apiFetch<Array<Record<string, unknown>>>('/api/sites');
      const eligible = eligibleSites(rows);
      setSites(rows);
      setRegForm(previous => ({
        ...previous,
        site_id: eligible.some(s => String(s.id) === previous.site_id)
          ? previous.site_id
          : eligible.length === 1 ? String(eligible[0].id) : '',
      }));
    } catch (e: unknown) {
      setSites([]);
      setRegForm(previous => ({ ...previous, site_id: '' }));
      setSitesError(e instanceof Error ? e.message : 'Failed to load study sites');
    } finally {
      setSitesLoading(false);
    }
  };
  const loadList = () => {
    void loadSites();
    void apiFetch<Array<Record<string, unknown>>>('/api/participants')
      .then(setPatients).catch((e) => setErr(e.message));
  };

  const loadProfile = (id: string) => {
    apiFetch<Record<string, any>>(`/api/participants/${id}/profile`)
      .then(setProfile)
      .catch((e) => setErr(e.message));
  };

  useEffect(loadList, []);
  useEffect(() => {
    if (selectedId) loadProfile(selectedId);
  }, [selectedId]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (sitesLoading || !selectedSite) {
      setErr('Select an active study site with EC approval before registration.');
      return;
    }
    try {
      const res = await apiFetch<{ id: string }>('/api/participants', {
        method: 'POST',
        body: JSON.stringify({ ...regForm, site_id: String(selectedSite.id), status: isHostedStaging?'Screened':regForm.consent_date ? 'Enrolled' : 'Screened' }),
      });
      setShowRegister(false);
      loadList();
      setSelectedId(res.id);
      if(isHostedStaging)setActiveTab('Screening');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Registration failed');
    }
  };

  const handleExit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await apiFetch(`/api/participants/${selectedId}/exit`, {
        method: 'POST',
        body: JSON.stringify(exitForm),
      });
      loadProfile(selectedId);
      loadList();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Exit failed');
    }
  };

  const filtered = patients.filter((p) => {
    const matchStatus = statusFilter === 'All' || p.status === statusFilter;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      String(p.participant_id || '').toLowerCase().includes(q) ||
      String(p.screening_id || '').toLowerCase().includes(q) ||
      String(p.initials || '').toLowerCase().includes(q) ||
      String(p.full_name || '').toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  if (selectedId && profile && profile.participant.id===selectedId) {
    const p = profile.participant;
    const baseline=profile.visits.find((v:any)=>v.visit_number==="V0");
    const history=profile.ecrfForms.find((f:any)=>f.form_code==="PMP_RISK_HISTORY_V2"&&f.visit_id===baseline?.id);
    const openFormFor=(code:string)=>{if(baseline){setOpenForm(code);setOpenVisitId(baseline.id);}};
    const pii = profile.pii || {};
    return (
      <div className="space-y-4">
        <button
          onClick={() => {
            setSelectedId(null);
            setProfile(null);setEditingId(null);setEditMessage('');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Participant Registry
        </button>

        {/* Participant Header */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-md bg-navy-900 text-white font-mono text-xs font-bold">
                {p.participant_id || p.screening_id}
              </span>
              <h2 className="text-lg font-bold text-navy-900">
                {pii.full_name} ({p.initials})
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                {p.status}
              </span>
              {p.is_provisional === 1 && (
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                  Provisional (Sec 6.5.1.1)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Site: {p.site_code} — {p.hospital_name} • Age/Sex: {p.age}y / {p.gender} • Implant Date: {p.implantation_date || 'Pending'} • Phone: {pii.primary_phone}
            </p>
          </div>
          <div className="text-xs text-right text-slate-500">
            <div>PI: <span className="font-semibold text-slate-800">{p.assigned_pi}</span></div>
            <div>CRC: <span className="font-semibold text-slate-800">{p.assigned_crc}</span></div>
            {isHostedStaging&&canEdit&&pii.full_name&&pii.full_name!=='[RESTRICTED - PII]'&&<button type="button" onClick={()=>{setEditingId(p.id);setEditMessage('');}} className="inline-flex gap-1 items-center border border-teal-300 rounded-lg px-3 py-2 text-teal-800 font-semibold mt-2"><Pencil className="w-4 h-4"/> Edit Patient Details</button>}
          </div>
        </div>
        {editMessage&&<div role="status" className="bg-emerald-50 rounded-lg p-3 text-sm text-emerald-800">{editMessage}</div>}
        {editingId===p.id&&<PatientDetailsEditor key={p.id} profile={profile} onCancel={()=>setEditingId(null)} onConsent={()=>{setEditingId(null);setActiveTab('Consent')}} onSaved={review=>{setEditingId(null);setEditMessage(review?'Patient details saved. Review consent and resubmit the eligibility checklist before enrollment.':'Patient details saved.');if(review)setActiveTab('Screening');loadProfile(p.id);loadList();}}/>}

        {/* 22-Tab Navigation */}
        <div className="bg-white rounded-xl border border-slate-200 p-2 shadow-sm flex gap-1 overflow-x-auto">
          {PROFILE_TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                activeTab === tab ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm text-xs space-y-4">
          {activeTab === 'Overview' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-bold text-navy-900">Identifiers & Dates</div>
                <div>Screening ID: <span className="font-mono">{p.screening_id}</span></div>
                <div>Participant ID: <span className="font-mono">{p.participant_id || '—'}</span></div>
                <div>Hospital ID: <span className="font-mono">{p.hospital_id || '—'}</span></div>
                <div>Consent Date: {p.consent_date || '—'}</div>
                <div>Implantation Date: {p.implantation_date || '—'}</div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-bold text-navy-900">Implanted Study Devices ({profile.devices.length})</div>
                {profile.devices.map((d: any) => (
                  <div key={d.id} className="p-2 bg-white rounded border border-slate-200">
                    <div className="font-semibold text-teal-700">{d.brand_name} ({d.stent_diameter_mm} × {d.stent_length_mm} mm)</div>
                    <div className="text-[11px] text-slate-500">Lot: {d.batch_lot_number} • SN: {d.serial_number}</div>
                  </div>
                ))}
                {profile.devices.length === 0 && <div className="text-slate-400">No implanted devices recorded.</div>}
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-bold text-navy-900">Live Summary</div>
                <div>Scheduled Visits: {profile.visits.length}</div>
                <div>eCRF Forms Saved: {profile.ecrfForms.length}</div>
                <div>Open Queries: {profile.queries.filter((q: any) => q.status !== 'Closed').length}</div>
                <div>AE / SAE Count: {profile.adverseEvents.length}</div>
                <div>Endpoints (MACE/PoCE): {profile.endpoints.length}</div>
              </div>
            </div>
          )}

          {isHostedStaging && (activeTab==='Screening'||activeTab==='Consent') && <ScreeningWorkflowPanel key={p.id+':'+p.status+':'+String(profile.eligibility?.updated_at)+':'+String(profile.consents?.[0]?.id)+':'+String(profile.consents?.[0]?.verification_status)} profile={profile} canEdit={canEdit} canReview={canReview} onSaved={()=>{loadProfile(p.id);loadList();}}/>}
          {!isHostedStaging && activeTab === 'Screening' && (
            <div className="space-y-3">
              <div className="font-bold text-sm text-navy-900">Protocol Eligibility Assessment</div>
              {profile.eligibility ? (
                <div className="space-y-2">
                  <div className="flex gap-3">
                    <span className="px-2.5 py-1 rounded bg-slate-100 font-semibold">Preliminary: {profile.eligibility.preliminary_status}</span>
                    <span className="px-2.5 py-1 rounded bg-teal-50 text-teal-700 font-semibold">Final: {profile.eligibility.final_status}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                    {Object.entries(JSON.parse(profile.eligibility.criteria_json)).map(([k, v]) => (
                      <div key={k} className="flex justify-between p-2 rounded border border-slate-200 bg-slate-50">
                        <span className="font-mono text-[11px]">{k}</span>
                        <span className="font-bold">{String(v)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-slate-400">No eligibility checklist recorded.</div>
              )}
            </div>
          )}

          {!isHostedStaging && activeTab === 'Consent' && (
            <div className="space-y-2">
              <div className="font-bold text-sm text-navy-900">Informed Consent History</div>
              {profile.consents.map((c: any) => (
                <div key={c.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex justify-between">
                  <div>
                    <div className="font-semibold">{c.icf_version} / {c.pis_version} ({c.consent_language})</div>
                    <div className="text-slate-500">Obtained by {c.person_obtaining_consent} on {c.consent_datetime} • Type: {c.consent_type}</div>
                    {c.withdrawal_date && <div className="text-rose-600 font-semibold mt-1">Withdrawn on {c.withdrawal_date}: {c.withdrawal_reason}</div>}
                  </div>
                  <span className="px-2 py-0.5 h-fit rounded bg-emerald-50 text-emerald-700 font-semibold">{c.verification_status}</span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'Journey Timeline' && <LegacyJourney profile={profile}/>}
          {(activeTab === 'Follow-ups' || activeTab === 'Baseline EDC') && (
            <div className="space-y-3">
              <div className="font-bold text-sm text-navy-900">{activeTab==='Baseline EDC'?'Baseline V0 — Protocol eCRF':'Follow-up visits V1–V7'}</div>
              {!baseline&&<div className="p-4 rounded-lg bg-amber-50 text-amber-800">V0 is created after PI verifies consent and eligibility and confirms enrollment. <button className="underline font-semibold" onClick={()=>setActiveTab('Screening')}>Open screening workflow</button></div>}
              {activeTab==='Baseline EDC'&&baseline&&<div className="flex flex-wrap gap-2">{[['DEMOGRAPHICS','Demographics'],['PMP_RISK_HISTORY_V2','Medical & cardiac history'],['PMP_LESION_PCI_V2','PCI & lesions'],['VITALS','Physical exam, vitals & ECG'],['PMP_DISCHARGE_V2','Discharge & lab records'],['PMP_MEDICATION_DETAIL_V2','Medication reconciliation'],['PMP_SAFETY_REVIEW_V2','Safety & endpoints']].map(([code,label])=><button key={code} onClick={()=>openFormFor(code)} className="border border-teal-200 rounded-lg px-3 py-2 text-teal-800 font-semibold hover:bg-teal-50">{label}</button>)}</div>}
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b">
                  <tr>
                    <th className="p-2">Visit</th>
                    <th className="p-2">Target Date</th>
                    <th className="p-2">Window</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">EDC %</th>
                    <th className="p-2">SDV / PI Sign</th>
                    <th className="p-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {profile.visits.filter((v:any)=>activeTab==="Baseline EDC"?v.visit_number==="V0":v.visit_number!=="V0").map((v: any) => (
                    <tr key={v.id}>
                      <td className="p-2 font-semibold">{v.visit_number} — {v.visit_name}</td>
                      <td className="p-2 font-mono">{v.target_date}</td>
                      <td className="p-2 font-mono text-slate-500">{v.window_open_date} → {v.window_close_date}</td>
                      <td className="p-2">{v.visit_status}</td>
                      <td className="p-2">{v.edc_completion_pct}%</td>
                      <td className="p-2">{v.sdv_status} / {v.pi_signature_status}</td>
                      <td className="p-2">
                        <button
                          onClick={() => {setOpenForm(undefined);setOpenVisitId(v.id);}}
                          className="px-2.5 py-1 rounded bg-teal-600 text-white font-semibold hover:bg-teal-700"
                        >
                          Open Live eCRF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {['Medical History','Cardiac History','PCI Procedure'].includes(activeTab)&&<div className="space-y-3">
            <h3 className="font-bold text-sm">{activeTab} — protocol Table V</h3>
            {baseline?<><button onClick={()=>openFormFor(activeTab==='PCI Procedure'?'PMP_LESION_PCI_V2':'PMP_RISK_HISTORY_V2')} className="bg-teal-600 px-4 py-2 text-white rounded-lg font-semibold">{canEnterEdc?'Open data entry':'Review saved data'}</button>{history&&activeTab!=='PCI Procedure'&&<p className="text-slate-600">Saved structured history: {history.status} · {history.completion_pct}% complete · SDV: {history.sdv_status}</p>}</>:<p className="text-amber-700">Finish approved enrollment to open the V0 eCRF.</p>}
          </div>}
          {activeTab === 'Medications' && (
            <div className="space-y-2">
              <div className="font-bold text-sm text-navy-900">Longitudinal Medications & DAPT Tracking</div>{baseline&&<button className="text-teal-700 font-semibold underline" onClick={()=>openFormFor("PMP_MEDICATION_DETAIL_V2")}>Open baseline medication eCRF</button>}
              {profile.medications.map((m: any) => (
                <div key={m.id} className="p-3 rounded-lg border border-slate-200 flex justify-between">
                  <div>
                    <div className="font-semibold">{m.medication_name} ({m.generic_name}) — {m.dose} {m.unit} {m.route} {m.frequency}</div>
                    <div className="text-slate-500">Start: {m.start_date} • Indication: {m.indication} • DAPT: {m.dapt_status || 'N/A'}</div>
                  </div>
                  <span className="px-2 py-0.5 h-fit rounded bg-teal-50 text-teal-700 font-semibold">{m.ongoing ? 'Ongoing' : 'Stopped'}</span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'Lesions' && (
            <div className="space-y-2">
              <div className="font-bold text-sm text-navy-900">Lesion & Angiographic Characteristics</div>{baseline&&<button className="text-teal-700 font-semibold underline" onClick={()=>openFormFor("PMP_LESION_PCI_V2")}>Open lesion eCRF</button>}
              {profile.lesions.map((l: any) => (
                <div key={l.id} className="p-3 rounded-lg border border-slate-200">
                  <div className="font-semibold">{l.lesion_code}: {l.target_vessel} ({l.stenosis_type}, ACC/AHA {l.acc_aha_class})</div>
                  <div className="text-slate-500">Length: {l.lesion_length_mm}mm • Ref Diam: {l.reference_diameter_mm}mm • Stenosis: {l.diameter_stenosis_pct}% • TIMI: {l.pre_timi_flow} → {l.post_timi_flow}</div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'Implanted Devices' && (
            <div className="space-y-2">
              <div className="font-bold text-sm text-navy-900">Implanted Stent Accountability</div>
              {profile.devices.map((d: any) => (
                <div key={d.id} className="p-3 rounded-lg border border-slate-200">
                  <div className="font-semibold">{d.brand_name} — {d.stent_diameter_mm}mm × {d.stent_length_mm}mm</div>
                  <div className="text-slate-500">Model: {d.model_number} • Lot: {d.batch_lot_number} • SN: {d.serial_number} • Implanted: {d.implantation_date}</div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'Audit Trail' && (
            <div className="space-y-2">
              <div className="font-bold text-sm text-navy-900">Participant Append-Only Audit Trail</div>
              {profile.auditTrail.map((a: any) => (
                <div key={a.id} className="p-2 rounded border border-slate-200 bg-slate-50 flex justify-between">
                  <div>
                    <span className="font-mono font-bold text-navy-900">{a.action}</span> — {a.user_name} ({a.user_role})
                    {a.new_value && <div className="text-slate-600">New: {a.new_value}</div>}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">{a.timestamp}</span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'Study Exit' && canEdit && (!isHostedStaging||p.participant_id) && (
            <form onSubmit={handleExit} className="max-w-lg space-y-3">
              <div className="font-bold text-sm text-navy-900">Study Exit & Disposition</div>
              <p className="text-slate-500">Confirmed exit stops routine follow-up reminders while preserving all historical EDC and audit records.</p>
              <select value={exitForm.exit_status} onChange={(e) => setExitForm({ ...exitForm, exit_status: e.target.value })} className="w-full border rounded-lg p-2">
                <option value="Consent Withdrawn">Consent Withdrawn</option>
                <option value="Investigator-Directed Exit">Investigator-Directed Exit</option>
                <option value="Lost to Follow-up">Lost to Follow-up</option>
                <option value="Deceased">Deceased</option>
                <option value="Study Completed">Study Completed</option>
              </select>
              <input type="date" value={exitForm.exit_date} onChange={(e) => setExitForm({ ...exitForm, exit_date: e.target.value })} className="w-full border rounded-lg p-2" />
              <textarea required placeholder="Document exit reason & supporting medical record reference..." value={exitForm.exit_reason} onChange={(e) => setExitForm({ ...exitForm, exit_reason: e.target.value })} className="w-full border rounded-lg p-2" rows={3} />
              <button type="submit" className="px-4 py-2 bg-rose-600 text-white rounded-lg font-semibold">Confirm Study Exit</button>
            </form>
          )}

          {activeTab==='SDV'&&<div className="space-y-2"><h3 className="font-bold text-sm">Source data verification by visit</h3>{profile.visits.map((v:any)=><div key={v.id} className="flex items-center justify-between border rounded-lg p-3"><span>{v.visit_number} — {v.sdv_status}</span><button className="text-teal-700 font-semibold" onClick={()=>{setOpenForm(undefined);setOpenVisitId(v.id);}}>Review eCRF</button></div>)}{!profile.visits.length&&<p className="text-slate-500">No enrolled visits.</p>}</div>}
          {(['Clinical Events','AE / SAE','Incident Reports','Queries','Documents','Protocol Deviations','PI Signatures'] as string[]).includes(activeTab)&&(()=>{
            const sections:Record<string,{records:any[];title:(r:any)=>string;detail:(r:any)=>string}>={
              'Clinical Events':{records:profile.endpoints,title:r=>r.component_type,detail:r=>[r.event_date,r.endpoint_category,r.adjudication_status].filter(Boolean).join(' · ')},
              'AE / SAE':{records:profile.adverseEvents,title:r=>r.event_term,detail:r=>[r.onset_datetime,r.is_serious?'Serious':'Non-serious',r.safety_review_status].filter(Boolean).join(' · ')},
              'Incident Reports':{records:profile.incidentReports,title:r=>r.case_number,detail:r=>[r.report_type,r.report_date,r.status].filter(Boolean).join(' · ')},
              'Queries':{records:profile.queries,title:r=>r.description,detail:r=>[r.form_code,r.field_name,r.status].filter(Boolean).join(' · ')},
              'Documents':{records:profile.documents,title:r=>r.title,detail:r=>[r.category,r.version,r.verification_status].filter(Boolean).join(' · ')},
              'Protocol Deviations':{records:profile.deviations,title:r=>r.description,detail:r=>[r.category,r.protocol_section,r.status].filter(Boolean).join(' · ')},
              'PI Signatures':{records:profile.signatures,title:r=>r.signature_meaning,detail:r=>[r.signer_name,r.signed_at,r.is_valid?'Valid':'Invalidated'].filter(Boolean).join(' · ')},
            };const section=sections[activeTab];return <div className="space-y-2"><h3 className="font-bold text-sm">{activeTab}</h3>{section.records.map(r=><div key={r.id} className="border rounded-lg p-3"><p className="font-semibold">{section.title(r)}</p><p className="text-slate-500 mt-1">{section.detail(r)}</p>{activeTab==='Queries'&&r.visit_id&&<button className="text-teal-700 underline mt-2" onClick={()=>{setOpenForm(r.form_code||undefined);setOpenVisitId(r.visit_id);}}>Open linked eCRF</button>}</div>)}{!section.records.length&&<p className="text-slate-500">No saved {activeTab.toLowerCase()} records for this participant.</p>}</div>
          })()}
        </div>

        {openVisitId && (
          <EdcModal
            visitId={openVisitId} initialForm={openForm} readOnly={!canEnterEdc}
            onClose={() => setOpenVisitId(null)}
            onSaved={() => loadProfile(selectedId)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-navy-900">Patient Registration & Unified Profile</h2>
          <p className="text-xs text-slate-500">{isHostedStaging?'Screen → consent evidence → PI approval → enroll. Enrollment generates the 60-month V0–V7 schedule.':'Enrolment automatically generates the 60-month V0–V7 schedule anchored to implantation date.'}</p>
        </div>
        {canEdit&&<button
          onClick={() => setShowRegister(!showRegister)}
          className="px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 flex items-center gap-1.5"
        >
          <UserPlus className="w-4 h-4" /> Register / Screen Patient
        </button>}
      </div>

      {err && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {canEdit && showRegister && (
        <form onSubmit={handleRegister} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="register-study-site" className="text-[10px] text-slate-500">Study Site</label>
            <select id="register-study-site" required value={regForm.site_id} disabled={sitesLoading || selectableSites.length === 0}
              onChange={(e) => setRegForm(previous => ({ ...previous, site_id: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 disabled:bg-slate-100">
              <option value="">{sitesLoading ? 'Loading study sites…' : sitesError ? 'Unable to load study sites' : selectableSites.length === 0 ? 'No active site with EC approval' : 'Select study site'}</option>
              {selectableSites.map((s) => (
                <option key={String(s.id)} value={String(s.id)}>{String(s.site_code)} — {String(s.hospital_name)} ({String(s.status)})</option>
              ))}
            </select>
            {sitesError && <div className="text-rose-700">{sitesError} <button type="button" onClick={() => void loadSites()} className="underline font-semibold">Retry</button></div>}
            {selectedSite && <div className="text-slate-600"><span className="font-semibold">PI:</span> {String(selectedSite.pi_name || 'Not recorded')}</div>}
          </div>
          <input required placeholder="Full Name (Restricted PII)" value={regForm.full_name} onChange={(e) => setRegForm({ ...regForm, full_name: e.target.value })} className="border rounded-lg px-3 py-2" />
          <input required placeholder="Initials (e.g. R.S.K.)" value={regForm.initials} onChange={(e) => setRegForm({ ...regForm, initials: e.target.value })} className="border rounded-lg px-3 py-2" />
          <input required type="number" placeholder="Age (>=18)" value={regForm.age} onChange={(e) => setRegForm({ ...regForm, age: e.target.value })} className="border rounded-lg px-3 py-2" />
          <select value={regForm.gender} onChange={(e) => setRegForm({ ...regForm, gender: e.target.value })} className="border rounded-lg px-3 py-2">
            <option value="Male">Male</option>
            <option value="Female">Female</option>
          </select>
          <input required placeholder="Primary Phone" value={regForm.primary_phone} onChange={(e) => setRegForm({ ...regForm, primary_phone: e.target.value })} className="border rounded-lg px-3 py-2" />
          {isHostedStaging?<div><label className="text-[10px] text-slate-500">Screening date</label><input required type="date" value={regForm.screening_date} onChange={e=>setRegForm({...regForm,screening_date:e.target.value})} className="w-full border rounded-lg px-3 py-1.5"/></div>:<div>
            <label className="text-[10px] text-slate-500">Consent Date</label>
            <input type="date" value={regForm.consent_date} onChange={(e) => setRegForm({ ...regForm, consent_date: e.target.value })} className="w-full border rounded-lg px-3 py-1.5" />
          </div>}
          <div>
            <label className="text-[10px] text-slate-500">Index Implantation Date (Anchor)</label>
            <input required={isHostedStaging} type="date" value={regForm.implantation_date} onChange={(e) => setRegForm({ ...regForm, implantation_date: e.target.value })} className="w-full border rounded-lg px-3 py-1.5" />
          </div>
          <select value={regForm.preferred_language} onChange={(e) => setRegForm({ ...regForm, preferred_language: e.target.value })} className="border rounded-lg px-3 py-2">
            <option value="English">English</option>
            <option value="Hindi">Hindi</option>
            <option value="Marathi">Marathi</option>
          </select>
          <label className="flex items-center gap-2 sm:col-span-2">
            <input type="checkbox" checked={regForm.is_provisional} onChange={(e) => setRegForm({ ...regForm, is_provisional: e.target.checked })} />
            <span>Provisional Enrolment (PCI within 12 months before study initiation — Sec 6.5.1.1)</span>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowRegister(false)} className="px-3 py-1.5 border rounded-lg">Cancel</button>
            <button type="submit" disabled={sitesLoading || !selectedSite} className="px-4 py-1.5 bg-teal-600 text-white rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed">{isHostedStaging?"Create Screening Record":"Register & Generate Schedule"}</button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Participant ID, Screening ID, Initials..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="text-xs bg-white border border-slate-200 rounded-lg px-3 py-2">
          <option value="All">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Eligible">PI approved / Eligible</option>
          <option value="Screened">Screened / awaiting review</option>
          <option value="Provisionally Enrolled">Provisionally Enrolled</option>
          <option value="Screen Failure">Screen Failure</option>
          <option value="Consent Withdrawn">Consent Withdrawn</option>
          <option value="Deceased">Deceased</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Participant / Screening ID</th>
              <th className="px-4 py-3 font-semibold">Site</th>
              <th className="px-4 py-3 font-semibold">Patient (PII Guarded)</th>
              <th className="px-4 py-3 font-semibold">Implant Date</th>
              <th className="px-4 py-3 font-semibold">Queries / AEs</th>
              <th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 font-semibold">EDC</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((p) => (
              <tr
                key={String(p.id)}
                onClick={() => {setProfile(null);setSelectedId(String(p.id));setActiveTab(initialFilter?.tab||'Overview');}}
                className="hover:bg-teal-50/40 cursor-pointer transition-colors"
              >
                <td className="px-4 py-3">
                  <div className="font-mono font-bold text-navy-900">{String(p.participant_id || '—')}</div>
                  <div className="font-mono text-[11px] text-slate-400">{String(p.screening_id)}</div>
                </td>
                <td className="px-4 py-3 font-medium">{String(p.site_code)}</td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-800">{String(p.full_name)} ({String(p.initials)})</div>
                  <div className="text-[11px] text-slate-500">{String(p.age)}y / {String(p.gender)} • {String(p.primary_phone)}</div>
                </td>
                <td className="px-4 py-3 font-mono">{String(p.implantation_date || '—')}</td>
                <td className="px-4 py-3">
                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold mr-1">Q: {String(p.open_queries)}</span>
                  <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">AE: {String(p.ae_count)}</span>
                </td>
                <td className="px-4 py-3">
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    p.status === 'Active' ? 'bg-emerald-50 text-emerald-700' : p.status === 'Deceased' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-700'
                  }`}>
                    {p.status === 'Active' ? <CheckCircle2 className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                    {String(p.status)}
                  </span>
                </td><td className="px-4 py-3"><button className="text-teal-700 font-semibold underline whitespace-nowrap" onClick={e=>{e.stopPropagation();setProfile(null);setSelectedId(String(p.id));setActiveTab(p.participant_id?'Baseline EDC':'Screening');}}>{p.participant_id?'Open V0':'Screening'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
