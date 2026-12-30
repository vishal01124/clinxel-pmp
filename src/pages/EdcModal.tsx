import React, { useEffect, useState } from 'react';
import { X, Save, AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { apiFetch,ApiError,isHostedStaging } from '../lib/api';

interface EdcModalProps {
  visitId: string;
  readOnly?: boolean;
  initialForm?:string;
  onClose: () => void;
  onSaved: () => void;
}

const FORM_DEFS: Record<string, { title: string; fields: Array<{ key: string; label: string; type: string; options?: string[]; unit?: string }> }> = {
  FOLLOWUP_CLINICAL: {
    title: 'Follow-up Clinical Assessment',
    fields: [
      { key: 'patient_alive', label: 'Patient Alive Status', type: 'select', options: ['Unanswered', 'Yes', 'No - Deceased', 'Unknown'] },
      { key: 'general_wellbeing', label: 'General Well-being', type: 'select', options: ['Unanswered', 'Stable / Asymptomatic', 'Symptomatic Angina', 'Heart Failure Symptoms', 'Not Assessed'] },
      { key: 'assessment_result', label: 'Assessment result', type:'select',options:['Unanswered','Normal','Abnormal','Unable to assess'] },
      { key: 'abnormal_details', label: 'Abnormal assessment details (required if abnormal)',type:'text' },
      { key: 'hospitalization_since_last', label: 'Hospitalization Since Previous Contact', type: 'select', options: ['Unanswered', 'No', 'Yes', 'Unknown'] },
      { key: 'hospitalization_event_notes', label: 'Hospitalization Event / Record Notes', type: 'text' },
      { key: 'medication_changes', label: 'Medication / Antiplatelet Changes', type: 'select', options: ['Unanswered', 'Continued DAPT', 'Modified', 'Discontinued', 'Not Applicable'] },
      { key: 'physical_exam_performed', label: 'Physical Examination Performed', type: 'select', options: ['Unanswered', 'Yes', 'No', 'Not Performed (Telephone)'] },
      { key: 'ecg_performed', label: '12-Lead ECG Performed', type: 'select', options: ['Unanswered', 'Yes', 'No', 'Not Performed (Telephone)'] },
      { key: 'new_ae_or_mace', label: 'New AE / SAE / MACE / PoCE Observed', type: 'select', options: ['Unanswered', 'No', 'Yes - Requires Safety Entry'] },
      { key: 'safety_event_notes', label: 'New safety event details / reference',type:'text' },
      { key: 'investigator_remarks', label: 'Investigator Remarks', type: 'text' },
    ],
  },
  DEMOGRAPHICS: {
    title: 'Demographics & Lifestyle',
    fields: [
      { key: 'height_cm', label: 'Height', type: 'number', unit: 'cm' },
      { key: 'weight_kg', label: 'Weight', type: 'number', unit: 'kg' },
      { key: 'smoking_status', label: 'Smoking Status', type: 'select', options: ['Unanswered', 'Never', 'Former', 'Current', 'Unknown'] },
      { key: 'alcohol', label: 'Alcohol Consumption', type: 'select', options: ['Unanswered', 'No', 'Yes', 'Unknown'] },
      { key: 'physical_activity', label: 'Physical Activity Level', type: 'select', options: ['Unanswered', 'Sedentary', 'Moderate', 'Active', 'Unknown'] },
    ],
  },
  VITALS: {
    title: 'Physical Exam & Vital Signs',
    fields: [
      { key: 'systolic_bp', label: 'Systolic Blood Pressure', type: 'number', unit: 'mmHg' },
      { key: 'diastolic_bp', label: 'Diastolic Blood Pressure', type: 'number', unit: 'mmHg' },
      { key: 'pulse_rate', label: 'Pulse Rate', type: 'number', unit: 'bpm' },
      { key: 'temp_c', label: 'Body Temperature', type: 'number', unit: '°C' },
      { key: 'resp_rate', label: 'Respiratory Rate', type: 'number', unit: '/min' },
      {key:'physical_exam_result',label:'General physical examination — findings / documented source',type:'text'},
      { key: 'ecg_result', label: '12-Lead ECG Classification', type: 'select', options: ['Unanswered', 'Normal', 'Abnormal - Clinically Significant', 'Abnormal - Not Clinically Significant', 'Not Performed'] },
    ],
  },
  MEDICAL_HISTORY:{title:'Medical & Cardiac History',fields:[
    {key:'history_reviewed',label:'History source reviewed',type:'select',options:['Unanswered','Yes','Unavailable']},
    {key:'cardiac_history',label:'Cardiac history (coded clinical summary)',type:'text'},
    {key:'comorbidity_notes',label:'Comorbidities / prior disease history',type:'text'},
  ]},
  PCI_PROCEDURE:{title:'Index PCI / Procedure',fields:[
    {key:'procedure_date',label:'Procedure date',type:'date'},
    {key:'target_vessel',label:'Target vessel / lesion reference',type:'text'},
    {key:'device_reference',label:'Study device / source reference',type:'text'},
    {key:'procedure_notes',label:'Procedure notes',type:'text'},
  ]},
  MEDICATION_REVIEW:{title:'Medication Review',fields:[
    {key:'medications_reviewed',label:'Medication source reviewed',type:'select',options:['Unanswered','Yes','Unavailable']},
    {key:'antiplatelet_status',label:'Antiplatelet therapy status as documented',type:'text'},
    {key:'medication_notes',label:'Medication details / source reference',type:'text'},
  ]},
  LAB_RESULTS:{title:'Laboratory Review',fields:[
    {key:'source_reviewed',label:'Source laboratory report available',type:'select',options:['Unanswered','Yes','Not performed','Unavailable']},
    {key:'laboratory_notes',label:'Result details and units / source reference',type:'text'},
  ]},

};

export const EdcModal: React.FC<EdcModalProps> = ({ visitId, onClose, onSaved,readOnly=false,initialForm }) => {
  const [definitions,setDefinitions]=useState<typeof FORM_DEFS>({});
  const [baselineHistory,setBaselineHistory]=useState<any>(null);
  const [requiredCodes,setRequiredCodes]=useState<string[]>([]);
  const [canSign,setCanSign]=useState(false),[password,setPassword]=useState(''),[confirmSignature,setConfirmSignature]=useState(false);
  const allDefs={...FORM_DEFS,...definitions};
  const [loading, setLoading] = useState(true);
  const [visit, setVisit] = useState<Record<string, unknown> | null>(null);
  const [forms, setForms] = useState<Array<Record<string, unknown>>>([]);
  const [queries, setQueries] = useState<Array<Record<string, unknown>>>([]);
  const [activeForm, setActiveForm] = useState<string>('FOLLOWUP_CLINICAL');
  const [formData, setFormData] = useState<Record<string, string>>({});
  const [visitMode, setVisitMode] = useState('Telephone');
  const [actualDate, setActualDate] = useState('');
  const [saving,setSaving]=useState(false),[conflict,setConflict]=useState<any>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const loadData = async (preferred?:string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        visit: Record<string, unknown>;
        forms: Array<Record<string, unknown>>;
        queries: Array<Record<string, unknown>>; definitions?:typeof FORM_DEFS;canSign?:boolean;baselineHistory?:any;requiredForms?:string[];
      }>(`/api/visits/${visitId}/ecrf`);
      setVisit(res.visit);setDefinitions(res.definitions||{});setCanSign(!!res.canSign);setBaselineHistory(res.baselineHistory||null);setRequiredCodes(res.requiredForms||[]);
      setForms(res.forms);
      setQueries(res.queries);
      setVisitMode(res.visit.visit_number==='V0'?'In-clinic':String(res.visit.visit_mode||'Telephone'));
      setActualDate(String(res.visit.actual_visit_date || (isHostedStaging?'':new Date().toISOString().split('T')[0])));

      const requested=preferred||initialForm; const defaultForm = requested&&(Object.hasOwn(FORM_DEFS,requested)||Object.hasOwn(res.definitions||{},requested))?requested:(res.visit.visit_number === 'V0' ? 'DEMOGRAPHICS' : 'FOLLOWUP_CLINICAL');
      setActiveForm(defaultForm);
      const found = res.forms.find((f) => f.form_code === defaultForm);
      setFormData(found ? JSON.parse(String(found.data_json)) : {});
    } catch (e: unknown) {
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to load eCRF' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [visitId]);

  const switchFormTab = (code: string) => {
    setActiveForm(code);
    const found = forms.find((f) => f.form_code === code);
    setFormData(found ? JSON.parse(String(found.data_json)) : {});
    setFeedback(null);
    setConflict(null);
    setCorrectionReason('');
  };

  const handleSave = async (submitStatus: 'Draft' | 'Submitted') => {
    if(readOnly||saving||loading||!visit||conflict||visit.pi_signature_status==='Signed')return;
    setSaving(true);
    setFeedback(null);
    const payload = { ...formData };
    if (activeForm === 'DEMOGRAPHICS' && payload.height_cm && payload.weight_kg) {
      const hM = Number(payload.height_cm) / 100;
      if (hM > 0) payload.bmi = (Number(payload.weight_kg) / (hM * hM)).toFixed(1);
    }

    try {
      const res = await apiFetch<{ ok: boolean; completionPct: number; findings: Array<{ severity: string; message: string }> }>(
        `/api/visits/${visitId}/ecrf/${activeForm}`,
        {
          method: 'POST',
          body: JSON.stringify({
            formName: allDefs[activeForm]?.title || activeForm,
            data: payload,
            status: submitStatus,
            visitMode,
            actualVisitDate: actualDate,
            correctionReason: correctionReason || undefined,
            expectedVersion:Number(forms.find(f=>f.form_code===activeForm)?.version||0),
            expectedVisitVersion:Number(visit.version),
          }),
        }
      );
      const warnCount = res.findings.filter((f) => f.severity !== 'error').length;
      setFeedback({
        type: 'ok',
        msg: `Saved (${res.completionPct}% complete). ${warnCount > 0 ? `${warnCount} edit-check warning/query flagged.` : 'No edit-check issues.'}`,
      });
      onSaved();
      await loadData(activeForm);
      setCorrectionReason('');
    } catch (e: unknown) {
      if(e instanceof ApiError&&e.status===409&&'visitVersion' in e.details)setConflict(e.details);
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Validation failed' });
    } finally {setSaving(false);}
  };

  const def = allDefs[activeForm]||FORM_DEFS.DEMOGRAPHICS;
  const existingForm = forms.find((f) => f.form_code === activeForm);
  const locked=readOnly||visit?.pi_signature_status==="Signed"||visit?.freeze_status==="Frozen"||visit?.lock_status==="Locked";
  const displayedFields=def.fields.filter(f=>!isHostedStaging||activeForm!=='FOLLOWUP_CLINICAL'|| (f.key!=='abnormal_details'||formData.assessment_result==='Abnormal')&&(f.key!=='hospitalization_event_notes'||formData.hospitalization_since_last==='Yes')&&(f.key!=='safety_event_notes'||formData.new_ae_or_mace==='Yes - Requires Safety Entry')&&(!['physical_exam_performed','ecg_performed'].includes(f.key)||visitMode==='In-clinic'));
  const bmi=Number(formData.height_cm)>0&&Number(formData.weight_kg)>0?(Number(formData.weight_kg)/(Number(formData.height_cm)/100)**2).toFixed(1):'—';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 font-mono text-xs">
                {String(visit?.participant_id || visit?.screening_id || '')}
              </span>
              <h3 className="text-sm font-bold">
                Live Visit eCRF — {String(visit?.visit_number || '')}: {String(visit?.visit_name || '')}
              </h3>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Site: {String(visit?.site_code || '')} • Window: {String(visit?.window_open_date || '')} to {String(visit?.window_close_date || '')} • Status: {String(visit?.visit_status || '')}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-navy-800 text-slate-300">
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading authoritative visit record...</div>
        ) : !visit ? <div className="p-6 text-sm text-rose-700">{feedback?.msg||"Visit unavailable."}<button onClick={()=>void loadData()} className="ml-3 underline">Retry</button></div> : (
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {/* Visit Metadata Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Actual Visit / Contact Date</label>
                <input disabled={locked}
                  type="date"
                  value={actualDate}
                  onChange={(e) => setActualDate(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Visit Mode (Table III)</label>
                <select disabled={locked||visit?.visit_number==="V0"}
                  value={visitMode}
                  onChange={(e) => setVisitMode(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                >
                  <option value="In-clinic">In-clinic (Requires PE, Vitals, ECG)</option>
                  <option value="Telephone">Telephone</option>
                  <option value="Remote">Other Protocol-Permitted Remote</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Correction Reason (submitted data edits)</label>
                <input disabled={locked}
                  type="text"
                  placeholder="Required for submitted data changes"
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
              </div>
            </div>

            {isHostedStaging&&requiredCodes.length>0&&<div className="flex flex-wrap items-center justify-between gap-2 text-xs rounded-lg bg-slate-50 p-3"><strong>Required visit forms: {requiredCodes.filter(code=>forms.some(f=>f.form_code===code&&['Submitted','Signed'].includes(String(f.status))&&Number(f.completion_pct)===100)).length}/{requiredCodes.length} submitted</strong><span className="text-slate-500">Completion updates after each saved form.</span></div>}
            {/* Form Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
              {Object.entries(allDefs).filter(([code])=>!isHostedStaging||Object.hasOwn(definitions,code)||forms.some(f=>f.form_code===code)||(visit?.visit_number==='V0'?['DEMOGRAPHICS','VITALS'].includes(code):['FOLLOWUP_CLINICAL',...(visitMode==='In-clinic'?['VITALS']:[])].includes(code))).map(([code, f]) => (
                <button
                  key={code}
                  disabled={saving||Boolean(conflict)} onClick={() => switchFormTab(code)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeForm === code
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.title}{forms.find(x=>x.form_code===code)?.status==='Submitted'?' ✓':''}
                </button>
              ))}
            </div>

            {feedback && (
              <div
                className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                  feedback.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{feedback.msg}</span>
              </div>
            )}

            {/* Open Queries on this Visit */}
            {queries.filter((q) => q.status !== 'Closed').length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                  <ShieldAlert className="w-4 h-4" />
                  Open Queries Linked to This Visit ({queries.filter((q) => q.status !== 'Closed').length})
                </div>
                {queries
                  .filter((q) => q.status !== 'Closed')
                  .map((q) => (
                    <div key={String(q.id)} className="text-xs text-amber-900">
                      <span className="font-mono font-semibold">{String(q.id)}</span> [{String(q.field_name || 'Visit')}]: {String(q.description)}
                    </div>
                  ))}
              </div>
            )}

            {conflict&&<div className="bg-amber-50 border border-amber-300 p-3 rounded-lg text-xs space-y-2"><strong>Revision conflict — your changes were not saved</strong><div className="grid grid-cols-2 gap-3"><div>Your entry<pre className="whitespace-pre-wrap break-words">{JSON.stringify(formData,null,2)}</pre></div><div>Latest server version<pre className="whitespace-pre-wrap break-words">{JSON.stringify(conflict.latest?.data||{},null,2)}</pre></div></div><button className="bg-navy-900 text-white rounded px-3 py-2" onClick={()=>{setConflict(null);setFeedback(null);void loadData(activeForm);}}>Reload latest version</button></div>}
            {activeForm==='DEMOGRAPHICS'&&<div className="p-3 rounded-lg bg-teal-50 font-semibold text-teal-800">Calculated BMI: {bmi} {bmi!=='—'?'kg/m²':''}</div>}
            {canSign&&<div className="border border-teal-200 bg-teal-50 rounded-xl p-4 space-y-2"><h3 className="font-bold text-sm text-teal-900">PI visit attestation · TEST ONLY</h3><p className="text-xs text-teal-800">Review every saved form and close queries. Re-enter your own password to attest the latest complete visit. This is not a validated clinical electronic signature.</p>{visit?.pi_signature_status==='Signed'?<p className="text-sm font-semibold text-emerald-700">Visit signed; clinical data read only.</p>:<><label className="text-xs flex gap-2"><input type="checkbox" checked={confirmSignature} onChange={e=>setConfirmSignature(e.target.checked)}/> I have reviewed all submitted visit data and confirm the test attestation.</label><div className="flex gap-2"><input type="password" autoComplete="current-password" className="border rounded-lg px-3 py-2 text-sm flex-1" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Confirm your account password"/><button disabled={!confirmSignature||!password||saving||visit?.visit_status!=='Completed'} className="bg-teal-700 text-white px-3 rounded-lg text-xs disabled:opacity-50" onClick={async()=>{setSaving(true);try{await apiFetch('/api/pi-sign/'+visitId,{method:'POST',body:JSON.stringify({password,confirm:true,expectedVersion:visit?.version})});setFeedback({type:'ok',msg:'Test attestation recorded.'});setConfirmSignature(false);await loadData(activeForm);onSaved();}catch(e:any){setFeedback({type:'err',msg:e.message});}finally{setPassword('');setSaving(false);}}}>Attest visit</button></div></>}</div>}
            {baselineHistory&&visit?.visit_number!=='V0'&&<details className="border border-teal-200 rounded-xl p-3"><summary className="font-semibold cursor-pointer text-teal-800">Baseline medical history (read-only source reference)</summary><div className="grid sm:grid-cols-2 gap-2 mt-3 text-xs">{Object.entries(JSON.parse(baselineHistory.data_json||'{}')).map(([key,value])=><div key={key} className="p-2 bg-slate-50 rounded"><span className="text-slate-500">{key.replaceAll('_',' ')}: </span><strong>{String(value)}</strong></div>)}</div></details>}
            {activeForm==='PMP_RISK_HISTORY_V2'&&<div className="bg-teal-50 border border-teal-200 rounded-lg p-3 text-xs text-teal-900">Protocol v2.0 • Table V, pages 36–37. Select the documented status for each condition. Unknown/not assessed are distinct from No.</div>}
            {/* Dynamic Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {displayedFields.map((field) => {
                const fieldQuery = queries.find((q) => q.form_code===activeForm&&q.field_name === field.key && q.status !== 'Closed');
                return (
                  <div key={field.key} className="bg-white border border-slate-200 rounded-xl p-3">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700">
                        {field.label} {field.unit && <span className="text-slate-400">({field.unit})</span>}
                      </label>
                      {fieldQuery && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                          Query: {String(fieldQuery.id)}
                        </span>
                      )}
                    </div>
                    {field.type === 'select' ? (
                      <select disabled={locked}
                        value={formData[field.key] ?? 'Unanswered'}
                        onChange={(e) => setFormData({ ...formData, [field.key]: e.target.value })}
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-teal-500"
                      >
                        {!field.options?.includes("Unanswered")&&<option value="Unanswered">Select / unanswered</option>}{field.options?.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input disabled={locked}
                        type={field.type}
                        value={formData[field.key] ?? ''}
                        onChange={(e) => setFormData({ ...formData, [field.key]: e.target.value })}
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-teal-500"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <div className="text-[11px] text-slate-500">
            Form Status: <span className="font-semibold text-slate-700">{String(existingForm?.status || 'New')}</span> • SDV: <span className="font-semibold">{String(existingForm?.sdv_status || 'Not reviewed')}</span>
          </div>
          {locked?<span className="text-xs text-slate-600">Read-only review</span>:<div className="flex items-center gap-2">
            <button
              disabled={saving||loading||!visit||Boolean(conflict)||locked} onClick={() => handleSave('Draft')}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Save Draft
            </button>
            <button
              disabled={saving||loading||!visit||Boolean(conflict)||locked} onClick={() => handleSave('Submitted')}
              className="px-4 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 flex items-center gap-1.5 shadow-sm"
            >
              <Save className="w-3.5 h-3.5" />
              {saving?'Saving…':'Submit & Sync eCRF'}
            </button>
          </div>}
        </div>
      </div>
    </div>
  );
};
