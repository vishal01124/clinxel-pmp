import React, { useEffect, useState, useRef } from 'react';
import { X, Save, AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { apiFetch,ApiError,isHostedStaging } from '../lib/api';

interface EdcModalProps {
  visitId: string;
  readOnly?: boolean;
  initialForm?:string;
  onClose: () => void;
  onSaved: () => void;
}

const FORM_DEFS: Record<string, { title: string; fields: Array<{ key: string; label: string; type: string; options?: string[]; unit?: string; required?:boolean }> }> = {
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
    {key:'history_reviewed',label:'History review status',type:'select',options:['Unanswered','Yes','Unavailable'],required:false},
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
  const [previousForms,setPreviousForms]=useState<any[]>([]),[repeatGroups,setRepeatGroups]=useState<Record<string,typeof FORM_DEFS>>({}),[canVerify,setCanVerify]=useState(false),[canQuery,setCanQuery]=useState(false);
  const [pendingData,setPendingData]=useState<Record<string,Record<string,any>>>({}),[reopenReason,setReopenReason]=useState(''),[review,setReview]=useState<{field:string;action:'Verified'|'Discrepancy'|'Query'}|null>(null),[reviewReason,setReviewReason]=useState('');
  const [requiredCodes,setRequiredCodes]=useState<string[]>([]);
  const [canSign,setCanSign]=useState(false),[canRespond,setCanRespond]=useState(false),[confirmSignature,setConfirmSignature]=useState(false);
  const passwordInput=useRef<HTMLInputElement>(null),saveGuard=useRef(false);
  const [attestFeedback,setAttestFeedback]=useState(''),[queryReply,setQueryReply]=useState<{id:string;text:string}|null>(null);
  const allDefs={...FORM_DEFS,...definitions};
  const [loading, setLoading] = useState(true);
  const [visit, setVisit] = useState<Record<string, unknown> | null>(null);
  const [forms, setForms] = useState<Array<Record<string, unknown>>>([]);
  const [queries, setQueries] = useState<Array<Record<string, unknown>>>([]);
  const [activeForm, setActiveForm] = useState<string>('FOLLOWUP_CLINICAL');
  const [visitMode, setVisitMode] = useState('Telephone');
  const [actualDate, setActualDate] = useState('');
  const [saving,setSaving]=useState(false),[conflict,setConflict]=useState<any>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const savedDate=String(visit?.actual_visit_date||'').slice(0,10);
  const savedMode=visit?.visit_number==='V0'?'In-clinic':String(visit?.visit_mode||'Telephone');
  const metadataDirty=Boolean(visit)&&(actualDate!==savedDate||visitMode!==savedMode);
  const editedCodes=Object.keys(pendingData),dirty=metadataDirty||editedCodes.length>0;
  const existingFor=(code:string)=>forms.find(f=>f.form_code===code);
  const savedDataFor=(code:string)=>{const f=existingFor(code);return f?JSON.parse(String(f.data_json)):{};};
  const formData=pendingData[activeForm]??savedDataFor(activeForm);
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  const dateOutsideWindow=Boolean(actualDate&&visit)&&(actualDate<String(visit?.window_open_date||'').slice(0,10)||actualDate>String(visit?.window_close_date||'').slice(0,10));
  const currentRequired=visit?.visit_number==='V0'?requiredCodes:['FOLLOWUP_CLINICAL',...(visitMode==='In-clinic'?['VITALS']:[]),'PMP_MEDICATION_DETAIL_V2','PMP_SAFETY_REVIEW_V2'];
  const needsReason=editedCodes.some(code=>existingFor(code)?.status==='Submitted')||metadataDirty&&forms.some(f=>f.status==='Submitted');


  const loadData = async (preferred?:string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        visit: Record<string, unknown>;
        forms: Array<Record<string, unknown>>;
        queries: Array<Record<string, unknown>>; definitions?:typeof FORM_DEFS;canSign?:boolean;baselineHistory?:any;requiredForms?:string[];previousForms?:any[];repeatGroups?:Record<string,typeof FORM_DEFS>;canVerify?:boolean;canQuery?:boolean;canRespond?:boolean;
      }>(`/api/visits/${visitId}/ecrf`);
      setVisit(res.visit);setPreviousForms(res.previousForms||[]);setRepeatGroups(res.repeatGroups||{});setCanVerify(!!res.canVerify);setCanQuery(!!res.canQuery);setCanRespond(!!res.canRespond);setPendingData({});setDefinitions(res.definitions||{});setCanSign(!!res.canSign);setBaselineHistory(res.baselineHistory||null);setRequiredCodes(res.requiredForms||[]);
      setForms(res.forms);
      setQueries(res.queries);
      setVisitMode(res.visit.visit_number==='V0'?'In-clinic':String(res.visit.visit_mode||'Telephone'));
      setActualDate(String(res.visit.actual_visit_date || (isHostedStaging?'':new Date().toISOString().split('T')[0])).slice(0,10));

      const requested=preferred||initialForm; const defaultForm = requested&&(Object.hasOwn(FORM_DEFS,requested)||Object.hasOwn(res.definitions||{},requested))?requested:(res.visit.visit_number === 'V0' ? 'DEMOGRAPHICS' : 'FOLLOWUP_CLINICAL');
      setActiveForm(defaultForm);return true;
    } catch (e: unknown) {
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to load eCRF' });return false;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [visitId]);

  const switchFormTab=(code:string)=>{
    setReview(null);setActiveForm(code);setFeedback(null);
  };

  const handleSave=async(submitStatus:'Draft'|'Submitted')=>{
    if(readOnly||saveGuard.current||saving||loading||!visit||conflict||visit.pi_signature_status==='Signed'||visit.freeze_status==='Frozen'||visit.lock_status==='Locked')return;
    if(isHostedStaging&&(!actualDate||actualDate>today)){setFeedback({type:'err',msg:!actualDate?'Select the actual visit/contact date.':'Actual visit date cannot be in the future.'});return;}
    let codes=[...editedCodes];
    // An existing saved draft may be submitted without retyping it. Unedited
    // incomplete drafts in other tabs are not silently submitted.
    if(submitStatus==='Submitted'){
      for(const f of forms)if(f.status==='Draft'&&Number(f.completion_pct)===100&&!codes.includes(String(f.form_code)))codes.push(String(f.form_code));
      if(!codes.length&&!metadataDirty&&existingFor(activeForm)?.status==='Draft')codes.push(activeForm);
    }
    if(!isHostedStaging)codes=[activeForm];
    if(!codes.length&&!metadataDirty){setFeedback({type:'ok',msg:'No unsaved entries.'});return;}
    if(isHostedStaging&&submitStatus==='Draft'&&codes.some(code=>existingFor(code)?.status==='Submitted')){
      setFeedback({type:'err',msg:'Submitted form corrections must be submitted with a reason. Use Submit & Sync.'});return;
    }
    if(isHostedStaging&&needsReason&&!correctionReason.trim()){setFeedback({type:'err',msg:'Enter a correction reason for changes to submitted data or visit date.'});return;}
    saveGuard.current=true;setSaving(true);setFeedback(null);setAttestFeedback('');
    try{
      const entries=codes.map(code=>({formCode:code,formName:allDefs[code]?.title||code,data:pendingData[code]??savedDataFor(code),status:submitStatus,expectedVersion:Number(existingFor(code)?.version||0)}));
      const metadata={visitMode,actualVisitDate:actualDate,correctionReason:correctionReason.trim()||undefined,expectedVisitVersion:Number(visit.version)};
      const res=await apiFetch<{ok:boolean;formsSaved?:number;completionPct:number;visitCompletion?:number;clearedQueries?:number;findings:Array<{severity:string;message:string;field?:string}>}>(
        '/api/visits/'+visitId+'/ecrf/'+(isHostedStaging?'batch':activeForm),
        {method:'POST',body:JSON.stringify(isHostedStaging?{...metadata,forms:entries}:{...metadata,...entries[0]})});
      const warns=res.findings.filter(f=>f.severity!=='error');
      const dateWarning=warns.some(f=>f.field==='actual_visit_date');
      setPendingData({});setCorrectionReason('');const refreshed=await loadData(activeForm);onSaved();
      if(!refreshed){setConflict({});setFeedback({type:'ok',msg:'Changes saved. Reload the visit to see the latest saved version before editing again.'});return;}
      setFeedback({type:'ok',msg:(res.formsSaved===0?'Visit date/details saved.':(submitStatus==='Submitted'?'Data entry submitted successfully.':'Draft saved successfully.')+' '+(res.formsSaved??1)+' form(s) saved.')+(res.clearedQueries?' '+res.clearedQueries+' automatic vital range query(s) cleared.':'')+(dateWarning?' Actual visit date saved outside the window; CRA review flagged.':warns.length?' '+warns.length+' edit-check warning(s)/query(s).':'')});
    }catch(e:unknown){
      if(e instanceof ApiError&&e.details?.formCode)setActiveForm(String(e.details.formCode));
      if(e instanceof ApiError&&e.status===409&&'visitVersion' in e.details)setConflict(e.details);
      setFeedback({type:'err',msg:(e instanceof ApiError&&e.details?.formCode?(allDefs[String(e.details.formCode)]?.title||String(e.details.formCode))+': ':'')+(e instanceof Error?e.message:'Validation failed')+(e instanceof ApiError&&[400,403,404,409,423].includes(e.status)?' No entries in this submission were saved.':' Check the saved visit before retrying.')});
    }finally{saveGuard.current=false;setSaving(false);}
  };

  const def = allDefs[activeForm]||FORM_DEFS.DEMOGRAPHICS;
  const existingForm = forms.find((f) => f.form_code === activeForm);
  const locked=readOnly||visit?.pi_signature_status==="Signed"||visit?.freeze_status==="Frozen"||visit?.lock_status==="Locked";
  const displayedFields=def.fields.filter(f=>!isHostedStaging||activeForm!=='FOLLOWUP_CLINICAL'|| (f.key!=='abnormal_details'||formData.assessment_result==='Abnormal')&&(f.key!=='hospitalization_event_notes'||formData.hospitalization_since_last==='Yes')&&(f.key!=='safety_event_notes'||formData.new_ae_or_mace==='Yes - Requires Safety Entry')&&(!['physical_exam_performed','ecg_performed'].includes(f.key)||visitMode==='In-clinic'));
  const savedFieldChecks=JSON.parse(String(existingForm?.field_sdv_json||'{}'));
  const previous=previousForms.find(x=>x.form_code===activeForm);
  const previousData=previous?JSON.parse(String(previous.data_json)):{};
  const amend=(key:string,value:any)=>setPendingData(previous=>({...previous,[activeForm]:{...(previous[activeForm]??savedDataFor(activeForm)),[key]:value}}));
  const closeSafe=()=>{if(saving)return;if(!dirty||window.confirm('Unsaved changes in all tabs will be discarded. Close this visit?'))onClose();};
  useEffect(()=>{if(!dirty&&!saving)return;const guard=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard)},[dirty,saving]);
  const reviewField=async()=>{if(!review||!reviewReason.trim()||!visit||!existingForm)return;setSaving(true);setFeedback(null);try{
   if(review.action==='Query')await apiFetch('/api/queries',{method:'POST',body:JSON.stringify({site_id:visit.site_id,participant_record_id:visit.participant_record_id,visit_id:visitId,form_code:activeForm,field_name:review.field,description:reviewReason})});
   else await apiFetch('/api/sdv/'+visitId+'/field',{method:'POST',body:JSON.stringify({formCode:activeForm,field:review.field,status:review.action,expectedVersion:existingForm.version,reason:reviewReason})});
   setReview(null);setReviewReason('');await loadData(activeForm);onSaved();setFeedback({type:'ok',msg:'Field review recorded.'});
  }catch(e:any){setFeedback({type:'err',msg:e.message});}finally{setSaving(false)}};
  const reviewButtons=(key:string)=> !dirty&&existingForm&&<div className="flex flex-wrap gap-2 mt-2 text-[11px] items-center">{savedFieldChecks[key]&&<span className={savedFieldChecks[key].status==='Verified'?'text-emerald-700':'text-rose-700'}>{savedFieldChecks[key].status}</span>}{canVerify&&['Submitted','Signed'].includes(String(existingForm.status))&&['Verified','Discrepancy'].map(action=><button key={action} disabled={saving} className="border rounded px-2 py-1 text-teal-800" onClick={()=>{setReview({field:key,action:action as any});setReviewReason('')}}>{action==='Verified'?'Verify field':'Discrepancy'}</button>)}{canQuery&&<button disabled={saving} className="border rounded px-2 py-1 text-amber-800" onClick={()=>{setReview({field:key,action:'Query'});setReviewReason('')}}>Raise query</button>}</div>;
  const openQueries=queries.filter(q=>!['Closed','Cancelled'].includes(String(q.status)));
  const incompleteCodes=[...new Set([...currentRequired.filter(code=>!forms.some(f=>f.form_code===code&&['Submitted','Signed'].includes(String(f.status))&&Number(f.completion_pct)===100)),...forms.filter(f=>!['Submitted','Signed'].includes(String(f.status))||Number(f.completion_pct)!==100).map(f=>String(f.form_code))])];
  const attestBlockers=[
    ...(dirty?['Save or submit unsaved entries first.']:[]),
    ...(incompleteCodes.length?['Submit '+incompleteCodes.length+' incomplete form(s).']:[]),
    ...(openQueries.length?['Resolve '+openQueries.length+' outstanding query(s): recheck corrected automatic checks; CRA/Data Manager closes other answered queries.']:[]),
    ...(!incompleteCodes.length&&visit?.visit_status!=='Completed'?['The visit must be completed.']:[]),
    ...(locked?['Visit is locked, frozen or read only.']:[]),
    ...(conflict?['Reload the latest revision.']:[]),
  ];
  const attest=async()=>{
    if(saving||!visit||saveGuard.current)return;
    setAttestFeedback('');
    const proof=passwordInput.current?.value||'';
    if(attestBlockers.length){setAttestFeedback(attestBlockers.join(' '));return;}
    if(!confirmSignature||!proof){setAttestFeedback('Tick the review confirmation and enter your own password.');return;}
    saveGuard.current=true;setSaving(true);
    try{await apiFetch('/api/pi-sign/'+visitId,{method:'POST',body:JSON.stringify({password:proof,confirm:true,expectedVersion:visit.version})});setConfirmSignature(false);await loadData(activeForm);onSaved();setFeedback({type:'ok',msg:'Test attestation recorded.'});}
    catch(e:any){setAttestFeedback(e.message);}finally{if(passwordInput.current)passwordInput.current.value='';saveGuard.current=false;setSaving(false);}
  };
  const reopen=async()=>{
    const proof=passwordInput.current?.value||'';
    if(!visit||saving||saveGuard.current||!proof||!reopenReason.trim()){setAttestFeedback('Enter a correction reason and your own password.');return;}
    if(!window.confirm('Withdraw this test attestation? Re-review and SDV will be required.'))return;
    saveGuard.current=true;setSaving(true);setAttestFeedback('');
    try{await apiFetch('/api/pi-reopen/'+visitId,{method:'POST',body:JSON.stringify({password:proof,reason:reopenReason,confirm:true,expectedVersion:visit.version})});setReopenReason('');await loadData(activeForm);onSaved();setFeedback({type:'ok',msg:'Attestation withdrawn. Correct and resubmit the forms for re-review.'});}catch(e:any){setAttestFeedback(e.message);}finally{if(passwordInput.current)passwordInput.current.value='';saveGuard.current=false;setSaving(false);}
  };
  const savedVitals=existingFor('VITALS');
  const canRecheckSystem=canRespond&&!locked&&!dirty&&!conflict&&!saving&&openQueries.some(q=>q.raised_by==='System Edit Check'&&['Open','Answered'].includes(String(q.status))&&!q.reopen_reason&&((q.form_code==='VITALS'&&q.category==='Out-of-range value'&&savedVitals?.status==='Submitted'&&Number(savedVitals.completion_pct)===100)||q.field_name==='actual_visit_date'));
  const recheckSystem=async()=>{
    if(!canRecheckSystem||saveGuard.current||!visit)return;
    saveGuard.current=true;setSaving(true);setFeedback(null);setAttestFeedback('');
    try{
      const result=await apiFetch<{clearedQueries:number;remainingQueries:number}>('/api/visits/'+visitId+'/ecrf/recheck-system-queries',{method:'POST',body:JSON.stringify({expectedVisitVersion:Number(visit.version),expectedVitalVersion:Number(savedVitals?.version||0)})});
      const loaded=await loadData(activeForm);onSaved();
      if(loaded)setFeedback({type:result.remainingQueries?'err':'ok',msg:result.clearedQueries+' corrected automatic query(s) closed. '+(result.remainingQueries?result.remainingQueries+' query(s) still need correction or CRA/Data Manager review.':'No outstanding visit queries. Continue PI review and password confirmation.')});
    }
    catch(e:any){setFeedback({type:'err',msg:e.message});}finally{saveGuard.current=false;setSaving(false);}
  };
  const respondToQuery=async()=>{
    if(!queryReply||!queryReply.text.trim()||dirty||saving||saveGuard.current)return;
    saveGuard.current=true;setSaving(true);setFeedback(null);
    try{await apiFetch('/api/queries/'+queryReply.id+'/respond',{method:'POST',body:JSON.stringify({message:queryReply.text.trim()})});setQueryReply(null);await loadData(activeForm);onSaved();setFeedback({type:'ok',msg:'Response recorded. CRA/Data Manager review and closure pending.'});}
    catch(e:any){setFeedback({type:'err',msg:e.message});}finally{saveGuard.current=false;setSaving(false);}
  };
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
          <button onClick={closeSafe} disabled={saving} className="p-1.5 rounded-lg hover:bg-navy-800 text-slate-300">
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
                <input disabled={locked||saving}
                  type="date"
                  value={actualDate}
                  max={today}
                  onChange={(e) => setActualDate(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
                {dateOutsideWindow&&<p className="text-[11px] text-amber-800 mt-1">Outside the scheduled window. You can still save the actual date; CRA review will be flagged.</p>}
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Visit Mode (Table III)</label>
                <select disabled={locked||saving||visit?.visit_number==="V0"}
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
                <input disabled={locked||saving}
                  type="text" maxLength={500}
                  placeholder={needsReason?"Required for this correction":"Only for submitted record corrections"}
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
              </div>
            </div>

            {isHostedStaging&&currentRequired.length>0&&<div className="flex flex-wrap items-center justify-between gap-2 text-xs rounded-lg bg-slate-50 p-3"><strong>Required visit forms: {currentRequired.filter(code=>forms.some(f=>f.form_code===code&&['Submitted','Signed'].includes(String(f.status))&&Number(f.completion_pct)===100)).length}/{currentRequired.length} submitted</strong><span className="text-slate-500">Enter data across tabs, then submit once. No automatic server saves.</span></div>}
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
                  {f.title} · {Object.hasOwn(pendingData,code)?'Unsaved':String(forms.find(x=>x.form_code===code)?.completion_pct||0)+'%'} {forms.find(x=>x.form_code===code)?.sdv_status==='Verified'?' · SDV ✓':forms.find(x=>x.form_code===code)?.status==='Submitted'?' ✓':''}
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
            {openQueries.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                  <ShieldAlert className="w-4 h-4" />
                  Outstanding visit queries ({openQueries.length})
                </div>
                {openQueries.map((q) => (
                    <div key={String(q.id)} className="text-xs text-amber-900">
                      <div><span className="font-semibold">{String(q.field_name || 'Visit')}</span> · {q.status==='Answered'?'Answered — closure pending':String(q.status)} · {String(q.description)}</div>
                      <div className="text-[10px] text-amber-700">Query {String(q.id)}{q.current_value!=null?' · Saved value: '+String(q.current_value):''}</div>
                      {canRespond&&!locked&&['Open','Assigned','Pending Site Response','Reopened'].includes(String(q.status))&&<button type="button" disabled={dirty||saving} className="text-teal-800 underline font-semibold mt-1 disabled:opacity-50" onClick={()=>setQueryReply({id:String(q.id),text:''})}>Respond to query</button>}
                      {queryReply?.id===String(q.id)&&<div className="mt-2 space-y-2"><textarea aria-label="Query response" value={queryReply.text} onChange={e=>setQueryReply({id:String(q.id),text:e.target.value})} className="w-full border rounded p-2 bg-white" placeholder="Document the source review or correction"/><div className="flex gap-2"><button type="button" disabled={dirty||saving||!queryReply.text.trim()} className="rounded bg-teal-700 text-white px-3 py-1 disabled:opacity-50" onClick={respondToQuery}>Send response</button><button type="button" onClick={()=>setQueryReply(null)}>Cancel</button></div></div>}
                    </div>
                  ))}
                {canRecheckSystem&&<div className="mt-2 space-y-1"><button type="button" className="px-3 py-2 border border-teal-600 rounded bg-white text-teal-800 text-xs font-semibold" onClick={recheckSystem}>Recheck corrected system queries</button><p className="text-xs text-amber-800">Checks saved vital signs and visit date. Manual queries and source verification still require CRA/Data Manager review.</p></div>}
                {dirty&&<p className="text-xs text-amber-800">Submit or save your edits before responding to queries.</p>}
              </div>
            )}

            {conflict&&<div className="bg-amber-50 border border-amber-300 p-3 rounded-lg text-xs space-y-2"><strong>Revision conflict — your changes were not saved</strong><div className="grid grid-cols-2 gap-3"><div>Your entry<pre className="whitespace-pre-wrap break-words">{JSON.stringify(pendingData,null,2)}</pre></div><div>Latest server version<pre className="whitespace-pre-wrap break-words">{JSON.stringify(conflict.latest?.data||{},null,2)}</pre></div></div><button className="bg-navy-900 text-white rounded px-3 py-2" onClick={()=>{if(!window.confirm('Discard all unsaved entries and reload the latest saved visit?'))return;setConflict(null);setFeedback(null);void loadData(activeForm);}}>Reload latest version</button></div>}
            {activeForm==='DEMOGRAPHICS'&&<div className="p-3 rounded-lg bg-teal-50 font-semibold text-teal-800">Calculated BMI: {bmi} {bmi!=='—'?'kg/m²':''}{reviewButtons('bmi')}</div>}
            {canSign&&<section className="border border-teal-200 bg-teal-50 rounded-xl p-4 space-y-3">
              <h3 className="font-bold text-sm text-teal-900">PI visit attestation · TEST ONLY</h3>
              {visit?.pi_signature_status==='Signed'?<div className="space-y-2"><p className="text-sm font-semibold text-emerald-700">Visit signed; clinical data read only.</p><details><summary className="text-xs font-semibold cursor-pointer">Withdraw attestation for documented correction</summary><textarea className="w-full border rounded p-2 text-sm mt-2" placeholder="Reason for reopening" value={reopenReason} onChange={e=>setReopenReason(e.target.value)}/><div className="flex gap-2"><input ref={passwordInput} type="password" autoComplete="current-password" className="border rounded p-2 flex-1 text-sm" placeholder="Confirm PI password"/><button type="button" disabled={saving||readOnly||visit.freeze_status==='Frozen'||visit.lock_status==='Locked'} className="bg-amber-700 text-white rounded px-3 text-xs disabled:opacity-50" onClick={reopen}>Reopen visit</button></div></details></div>:<>
                <p className="text-xs text-teal-800">Review the submitted visit data and resolve the listed checks. This is not a validated clinical electronic signature.</p>
                {attestBlockers.length?<div className="bg-white rounded-lg border border-amber-200 p-3 text-xs space-y-2"><strong className="text-amber-900">Before attestation</strong><ul className="list-disc pl-4 text-amber-900 space-y-1">{attestBlockers.map(reason=><li key={reason}>{reason}</li>)}</ul>{incompleteCodes.length>0&&<div className="flex flex-wrap gap-1">{incompleteCodes.map(code=><button type="button" disabled={saving||Boolean(conflict)} key={code} className="rounded border px-2 py-1 text-teal-800" onClick={()=>switchFormTab(code)}>{allDefs[code]?.title||code}</button>)}</div>}</div>:<p className="text-xs font-semibold text-emerald-800">Ready for PI review and password confirmation.</p>}
                <label className="text-xs flex gap-2"><input type="checkbox" checked={confirmSignature} onChange={e=>setConfirmSignature(e.target.checked)}/> I have reviewed all submitted visit data and confirm the test attestation.</label>
                <div className="flex gap-2"><input ref={passwordInput} type="password" autoComplete="current-password" className="border rounded-lg px-3 py-2 text-sm flex-1" placeholder="Confirm your account password"/><button type="button" disabled={saving||locked} className="bg-teal-700 text-white px-3 rounded-lg text-xs disabled:opacity-50" onClick={attest}>Attest visit</button></div>
              </>}
              {attestFeedback&&<p role="alert" className="bg-amber-100 text-amber-900 p-2 rounded text-xs">{attestFeedback}</p>}
            </section>}
            {baselineHistory&&visit?.visit_number!=='V0'&&<details className="border border-teal-200 rounded-xl p-3"><summary className="font-semibold cursor-pointer text-teal-800">Baseline medical history (read-only source reference)</summary><div className="grid sm:grid-cols-2 gap-2 mt-3 text-xs">{Object.entries(JSON.parse(baselineHistory.data_json||'{}')).map(([key,value])=><div key={key} className="p-2 bg-slate-50 rounded"><span className="text-slate-500">{key.replaceAll('_',' ')}: </span><strong>{String(value)}</strong></div>)}</div></details>}
            {activeForm==='PMP_RISK_HISTORY_V2'&&<div className="bg-teal-50 border border-teal-200 rounded-lg p-3 text-xs text-teal-900">Select the documented status for each condition. No separate source reference is required for these history selections. Unknown/not assessed are distinct from No.</div>}
            {activeForm==='PMP_SAFETY_REVIEW_V2'&&visit?.visit_number!=='V0'&&<div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900">Record the six follow-up screening answers. If an event is reported, including other protocol-defined endpoints, document and report it separately in Safety (AE/SAE). Screening is not a complete safety case or endpoint adjudication.</div>}
            {activeForm==='PMP_SAFETY_REVIEW_V2'&&visit?.visit_number!=='V0'&&existingForm&&Object.keys(savedDataFor(activeForm)).some(key=>!def.fields.some(f=>f.key===key))&&<details className="rounded-lg border border-slate-200 p-3 text-xs"><summary className="cursor-pointer font-semibold text-slate-600">Previously recorded endpoint details (read only)</summary><div className="grid sm:grid-cols-2 gap-2 mt-3">{Object.entries(savedDataFor(activeForm)).filter(([key])=>!def.fields.some(f=>f.key===key)).map(([key,value])=><div key={key} className="bg-slate-50 rounded p-2"><span className="text-slate-600">{key.replaceAll('_',' ')}: </span><strong>{String(value)}</strong>{reviewButtons(key)}</div>)}</div></details>}
            {/* Dynamic Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {displayedFields.map((field) => {
                const fieldQuery = openQueries.find((q) => q.form_code===activeForm&&q.field_name === field.key);
                return (
                  <div key={field.key} className={'bg-white border rounded-xl p-3 '+(!locked&&(!formData[field.key]||formData[field.key]==='Unanswered')&&field.required!==false?'border-amber-300':'border-slate-200')}>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700">
                        {field.label}{field.required===false?' (optional)':''} {field.unit && <span className="text-slate-400">({field.unit})</span>}
                      </label>
                      {fieldQuery && (
                        <span title={String(fieldQuery.description)} className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                          {fieldQuery.status==='Answered'?'Awaiting CRA review':'Query pending'} 
                        </span>
                      )}
                    </div>
                    {field.type === 'select' ? (
                      activeForm==='PMP_RISK_HISTORY_V2'&&field.options?.includes('Yes')&&field.options?.includes('No')?<div className="flex flex-wrap gap-1" role="group" aria-label={field.label}>{field.options.map(opt=><button type="button" key={opt} disabled={locked||saving} aria-pressed={formData[field.key]===opt} onClick={()=>amend(field.key,opt)} className={'px-2.5 py-1.5 border rounded-lg text-xs '+(formData[field.key]===opt?'bg-teal-700 text-white border-teal-700':'bg-white text-slate-700 border-slate-300')}>{opt}</button>)}</div>:
                      <select disabled={locked||saving}
                        value={formData[field.key] ?? 'Unanswered'}
                        onChange={(e) => amend(field.key,e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-teal-500"
                      >
                        {!field.options?.includes("Unanswered")&&<option value="Unanswered">Select / unanswered</option>}{field.options?.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input disabled={locked||saving}
                        type={field.type} step={field.type==='number'?'any':undefined}
                        value={formData[field.key] ?? ''}
                        onChange={(e) => amend(field.key,e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-teal-500"
                      />
                    )}
                    {fieldQuery&&<p className="text-[11px] text-amber-800 mt-1">{String(fieldQuery.description)}{dirty?' · Save corrected entry to recheck.':''}</p>}
                    {previous&&Object.hasOwn(previousData,field.key)&&<p className="text-[11px] text-slate-500 mt-1">Previous {previous.visit_number}: {String(previousData[field.key])}</p>}
                    {reviewButtons(field.key)}
                  </div>
                );
              })}
            </div>
            {Object.entries(repeatGroups[activeForm]||{}).map(([group,definition])=>{const rows:any[]=Array.isArray(formData[group])?formData[group]:[];const persisted:any[]=existingForm?JSON.parse(String(existingForm.data_json))[group]||[]:[];return <section key={group} className="border rounded-xl p-4 space-y-3"><div className="flex justify-between items-center"><h3 className="font-bold text-sm">{definition.title} · {rows.length}</h3>{!locked&&<button disabled={saving||rows.length>=25} className="text-teal-700 font-semibold text-xs" onClick={()=>amend(group,[...rows,{}])}>+ Add record</button>}</div>{rows.map((row,i)=><div key={i} className="border rounded-lg p-3"><div className="flex justify-between mb-3 text-xs font-semibold"><span>Record {i+1}</span>{!locked&&i>=persisted.length&&<button disabled={saving} className="text-rose-700" onClick={()=>amend(group,rows.filter((_,j)=>j!==i))}>Remove unsaved row</button>}</div><div className="grid sm:grid-cols-2 gap-3">{definition.fields.map(f=>{const update=(value:string)=>amend(group,rows.map((r,j)=>j===i?{...r,[f.key]:value}:r));return <div key={f.key}><label className="block text-xs font-medium mb-1">{f.label} {f.unit||''}</label>{f.type==='select'?<select disabled={saving||locked} value={row[f.key]??''} onChange={e=>update(e.target.value)} className="w-full border rounded p-2 text-xs"><option value="">Select</option>{f.options?.map(o=><option key={o}>{o}</option>)}</select>:<input type={f.type} step={f.type==='number'?'any':undefined} disabled={saving||locked} value={row[f.key]??''} onChange={e=>update(e.target.value)} className="w-full border rounded p-2 text-xs"/>}{reviewButtons(group+'.'+i+'.'+f.key)}</div>})}</div></div>)}</section>})}
            {review&&<section className="sticky bottom-0 bg-white border border-teal-300 shadow rounded-xl p-4 space-y-2"><h3 className="font-bold text-sm">{review.action} · {review.field}</h3><textarea className="w-full border rounded p-2 text-sm" placeholder="Document source reference or discrepancy" value={reviewReason} onChange={e=>setReviewReason(e.target.value)}/><div className="flex gap-2"><button className="text-sm px-3 py-2 border rounded" onClick={()=>setReview(null)}>Cancel</button><button className="bg-teal-700 text-white rounded px-3 py-2 text-sm disabled:opacity-50" disabled={saving||!reviewReason.trim()} onClick={reviewField}>Confirm review</button></div></section>}
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <div className="text-[11px] text-slate-500">
            {isHostedStaging&&<div className={dirty?'text-amber-700':'text-teal-700'}>{saving?'Saving…':dirty?('Unsaved: '+editedCodes.length+' edited form(s)'+(metadataDirty?' + visit details':'')+' · local only, submit when ready'):'No unsaved changes'}</div>}Form Status: <span className="font-semibold text-slate-700">{String(existingForm?.status || 'New')}</span> • SDV: <span className="font-semibold">{String(existingForm?.sdv_status || 'Not reviewed')}</span>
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
              {saving?'Saving…':'Submit & Sync all entries'}
            </button>
          </div>}
        </div>
      </div>
    </div>
  );
};
