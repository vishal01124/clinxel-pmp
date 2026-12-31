// Staging form requirements; study-team CRF sign-off and e-signature validation pending.
export const FORM_FIELDS:Record<string,string[]>={
 DEMOGRAPHICS:['height_cm','weight_kg','smoking_status','alcohol','physical_activity'],
 VITALS:['systolic_bp','diastolic_bp','pulse_rate','temp_c','resp_rate','ecg_result','physical_exam_result'],
 MEDICAL_HISTORY:['history_reviewed','cardiac_history','comorbidity_notes'],
 PCI_PROCEDURE:['procedure_date','target_vessel','device_reference','procedure_notes'],
 MEDICATION_REVIEW:['medications_reviewed','antiplatelet_status','medication_notes'],
 LAB_RESULTS:['source_reviewed','laboratory_notes'],
 FOLLOWUP_CLINICAL:['patient_alive','general_wellbeing','assessment_result','abnormal_details','hospitalization_since_last','hospitalization_event_notes','medication_changes','physical_exam_performed','ecg_performed','new_ae_or_mace','safety_event_notes','investigator_remarks'],
};
const optional=new Set(['history_reviewed','comorbidity_notes','procedure_notes','medication_notes','investigator_remarks']);
const known=(v:unknown)=>v!==undefined&&v!==null&&String(v).trim()!==''&&v!=='Unanswered';
export function requiredForms(visit:string,mode:string){
 return visit==='V0'?['DEMOGRAPHICS','VITALS','PMP_RISK_HISTORY_V2','PMP_LESION_PCI_V2','PMP_DISCHARGE_V2','PMP_MEDICATION_DETAIL_V2','PMP_SAFETY_REVIEW_V2']:mode==='In-clinic'?['FOLLOWUP_CLINICAL','VITALS','PMP_MEDICATION_DETAIL_V2','PMP_SAFETY_REVIEW_V2']:['FOLLOWUP_CLINICAL','PMP_MEDICATION_DETAIL_V2','PMP_SAFETY_REVIEW_V2'];
}
export function normalizeStagingForm(code:string,raw:Record<string,unknown>,mode:string){
 const fields=FORM_FIELDS[code];
 if(!fields)throw Error('Unknown staging form.');
 const data:Record<string,unknown>={};
 for(const k of fields)if(Object.hasOwn(raw,k))data[k]=raw[k];
 const required=fields.filter(k=>!optional.has(k));
 if(code==='DEMOGRAPHICS'){
  const h=Number(data.height_cm),w=Number(data.weight_kg);
  if(known(data.height_cm)&&known(data.weight_kg)&&h>0&&w>0)data.bmi=Number((w/(h/100)**2).toFixed(1));
 }
 if(code==='FOLLOWUP_CLINICAL'){
   for(const [control,expected,detail] of [['assessment_result','Abnormal','abnormal_details'],['hospitalization_since_last','Yes','hospitalization_event_notes'],['new_ae_or_mace','Yes - Requires Safety Entry','safety_event_notes']]){
     if(data[control]!==expected){delete data[detail];required.splice(required.indexOf(detail),1);}
   }
   if(mode!=='In-clinic'){
     delete data.physical_exam_performed;delete data.ecg_performed;
     required.splice(required.indexOf('physical_exam_performed'),1);required.splice(required.indexOf('ecg_performed'),1);
   }
 }
 const missing=required.filter(k=>!known(data[k]));
 const completion=Math.round(100*(required.length-missing.length)/required.length);
 const badNumber=['height_cm','weight_kg','systolic_bp','diastolic_bp','pulse_rate','temp_c','resp_rate'].find(k=>known(data[k])&&(!Number.isFinite(Number(data[k]))||Number(data[k])<=0));
 return {data,missing,completion,badNumber};
}
