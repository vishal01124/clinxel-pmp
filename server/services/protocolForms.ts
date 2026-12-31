// Original coded staging CRF definitions, derived from protocol v2.0 Table III/V and §6.7.
// Additional structured forms are available without rewriting legacy records.
export type Field = {key:string;label:string;type:'text'|'number'|'date'|'select';options?:string[];unit?:string;required?:boolean};
export type Definition={title:string;fields:Field[];visits:string[];source:string};
const yn=['Yes','No','Unknown','Not assessed'];
const field=(key:string,label:string,type:Field['type']='text',options?:string[],unit?:string):Field=>({key,label,type,options,unit,required:true});
const flag=(key:string,label:string)=>field(key,label,'select',yn);
const base=['V0'], all=['V0','V1','V2','V3','V4','V5','V6','V7'];
export const PROTOCOL_FORMS:Record<string,Definition>={
 PMP_RISK_HISTORY_V2:{title:'Medical & cardiac history',visits:base,source:'Clinexel-PMP-001 v2.0 Table V, pp. 36–37',fields:[
 field('race','Race / recorded category'),flag('diabetes','Diabetes mellitus'),field('diabetes_therapy','Diabetes treatment (oral hypoglycaemics / insulin)','select',['Oral','Insulin','Both','None','Unknown','Not applicable']),...[
 ['hypertension','Hypertension'],['multivessel','Multivessel disease'],['renal','Renal insufficiency'],['lipids','Dyslipidaemia'],['family_cad','Family history of CAD'],['prior_mi','Previous myocardial infarction (MI)'],['prior_cabg','Previous CABG'],['prior_pci','Previous PCI'],['prior_stroke','Previous stroke'],['shock','Cardiogenic shock history'],['angina','Previous angina'],['acute_mi','Acute myocardial infarction (AMI)'],['prior_stent','Previous stenting history']
 ].map(([k,l])=>flag(k,l)),{...field('surgical_history','Medical and surgical history (additional details)'),required:false},{...field('other_illness','Other previous illness (if any)'),required:false},{...field('cag','Coronary angiography (CAG) findings'),required:false},field('diseased_vessels','Number of diseased coronary arteries','number')]},
 PMP_LESION_PCI_V2:{title:'Lesion, angiography & device detail',visits:base,source:'Table V, index procedure',fields:[
 field('lesion_reference','Lesion / device record reference'),field('artery','Coronary artery'),field('stenosis_type','Stenosis type'),field('lesion_class','Lesion class','select',['A','B1','B2','C','Unknown']),field('angulation','Angulation / source category'),field('length','Lesion length','number',undefined,'mm'),field('diameter','Reference diameter','number',undefined,'mm'),field('stenosis','Diameter stenosis','number',undefined,'%'),field('calcification','Calcification','select',['None','Mild','Moderate','Severe','Unknown']),field('tortuosity','Proximal tortuosity'),field('timi_pre','Pre-PCI TIMI flow','select',['0','1','2','3','Unknown']),field('timi_post','Post-PCI TIMI flow','select',['0','1','2','3','Unknown']),flag('predilation','Pre-dilation performed'),field('prepressure','Pre-dilation pressure / N/A'),field('pretreatment','Lesion preparation (or none)'),flag('postdilation','Post-dilation performed'),field('postpressure','Post-dilation pressure / N/A'),field('device','Stent product / unique source reference'),field('injury','Procedural complication / none documented')]},
 PMP_DISCHARGE_V2:{title:'Index discharge & source records',visits:base,source:'Table III/V, post-procedure',fields:[field('discharge','Discharge date','date'),field('exam','Discharge physical examination / source result'),field('lab','Pre-/index laboratory results with units or source reference'),field('ecg','12-lead ECG source result'),field('medications','Prior/current/OTC and antiplatelet medication details'),field('outcomes','Post-procedure outcomes / reference')]},
 PMP_SAFETY_REVIEW_V2:{title:'Safety & endpoint screening',visits:all,source:'Table III, §6.7.1, Table V',fields:[
 ...[['ae','New adverse event'],['sae','Serious adverse event'],['device_related','Suspected device-related event'],['cardiac_death','Cardiac death'],['death','All-cause death'],['mi','Myocardial infarction'],['non_target_mi','Non-target vessel MI'],['tlr','Target lesion revascularization'],['tvr','Target vessel revascularization'],['stroke','Stroke'],['thrombosis','Stent thrombosis'],['restenosis','Stent restenosis'],['non_tlr','Non-target lesion revascularization'],['non_tvr','Non-target vessel revascularization'],['tlf','Target lesion failure']].map(([k,l])=>flag(k,l)),field('event_refs','Safety record references / none documented')]},
 PMP_MEDICATION_DETAIL_V2:{title:'Medication reconciliation',visits:all,source:'Table III/V, §6.6',fields:[field('med_status','Medication review','select',['Reviewed','Unavailable','Not prescribed']),field('antiplatelets','Antiplatelet agents / documented status'),field('other_meds','Other prescribed or OTC medications / none documented'),field('changes','Changes, dates, reasons / none documented')]},
};
// Short follow-up screening (V1–V7). Same stored form code so previously
// submitted forms, queries, signatures and historical endpoint values remain linked.
export const FOLLOWUP_SAFETY_FIELDS=['ae','sae','device_related','cardiac_death','death','mi'] as const;
export const FOLLOWUP_SAFETY_DEFINITION:Definition={
 ...PROTOCOL_FORMS.PMP_SAFETY_REVIEW_V2,
 visits:all.filter(v=>v!=='V0'),
 fields:PROTOCOL_FORMS.PMP_SAFETY_REVIEW_V2.fields.filter(f=>(FOLLOWUP_SAFETY_FIELDS as readonly string[]).includes(f.key)),
};
export function protocolFormsForVisit(visitNo:string):Record<string,Definition>{
 return {...PROTOCOL_FORMS,...(visitNo!=='V0'?{PMP_SAFETY_REVIEW_V2:FOLLOWUP_SAFETY_DEFINITION}:{})};
}
// Preserve historical fields on corrections; reject stale clients trying to write
// hidden fields. Never silently turn an old positive endpoint into an absent/No value.
export function preserveFollowupSafetyHistory(raw:Record<string,unknown>,normalized:Record<string,unknown>,previous:Record<string,unknown>){
 const historical=PROTOCOL_FORMS.PMP_SAFETY_REVIEW_V2.fields.filter(f=>!(FOLLOWUP_SAFETY_FIELDS as readonly string[]).includes(f.key));
 const changed:string[]=[];
 for(const f of historical){
  if(Object.hasOwn(raw,f.key)&&raw[f.key]!==previous[f.key]&&raw[f.key]!==undefined)changed.push(f.key);
  if(Object.hasOwn(previous,f.key))normalized[f.key]=previous[f.key];
 }
 return changed;
}
export function safeDefinition(raw:any):Definition|null{
 if(!raw||typeof raw.title!=='string'||!raw.title.trim()||raw.title.length>100||typeof raw.source!=='string'||!raw.source.trim()||raw.source.length>200||!Array.isArray(raw.visits)||!raw.visits.length||raw.visits.some((x:any)=>!all.includes(x))||!Array.isArray(raw.fields)||!raw.fields.length||raw.fields.length>40)return null;
 const seen=new Set<string>(),fields:Field[]=[];
 for(const f of raw.fields){
  if(!f||typeof f.key!=='string'||!/^[a-z][a-z0-9_]{0,39}$/.test(f.key)||['constructor','prototype'].includes(f.key)||seen.has(f.key)||typeof f.label!=='string'||!f.label.trim()||f.label.length>100||!['text','number','date','select'].includes(f.type))return null;
  if(f.type==='select'&&(!Array.isArray(f.options)||f.options.length<2||f.options.length>15||f.options.some((x:any)=>typeof x!=='string'||!x.trim()||x.length>80||x==='Unanswered')))return null;
  seen.add(f.key);fields.push({key:f.key,label:f.label,type:f.type,required:f.required!==false,...(f.type==='select'?{options:[...new Set<string>(f.options)]}:{}),...(typeof f.unit==='string'?{unit:f.unit.slice(0,25)}:{})});
 }
 return {title:raw.title.trim(),source:raw.source.trim(),visits:[...new Set<string>(raw.visits)],fields};
}
export function normalizeDefinition(def:Definition,raw:Record<string,unknown>){
 const data:Record<string,unknown>={},missing:string[]=[],invalid:string[]=[];
 for(const f of def.fields){
  const v=raw[f.key];if(v===undefined||v===null||v===''||v==='Unanswered'){if(f.required!==false)missing.push(f.key);continue;}
  const str=String(v);if(!['number','string'].includes(typeof v)||str.length>1500||(f.type==='number'&&(!Number.isFinite(Number(v))||Number(v)<0))||(f.type==='select'&&!f.options?.includes(str))||(f.type==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(str)||!Number.isFinite(Date.parse(str))||new Date(str).toISOString().slice(0,10)!==str))){invalid.push(f.key);continue;}
  data[f.key]=f.type==='number'?Number(v):str;
 }
 const total=def.fields.filter(f=>f.required!==false).length;return {data,missing,invalid,completion:total?Math.round(100*(total-missing.length)/total):100};
}

// Repeat groups retain the original protocol form fields and do not replace old records.
// Additional device and medicine details are source-record transcription, not prescribing recommendations.
export const REPEAT_GROUPS:Record<string,Record<string,Definition>>={
 PMP_LESION_PCI_V2:{
  additional_lesions:{...PROTOCOL_FORMS.PMP_LESION_PCI_V2,title:'Additional lesions'},
  stents:{title:'Implanted stents',visits:base,source:'Table V / device source records',fields:[field('lesion_reference','Linked lesion reference'),field('device','Device / product name'),field('lot','Batch / lot'),field('diameter','Stent diameter','number',undefined,'mm'),field('length','Stent length','number',undefined,'mm'),{...field('udi','UDI / serial as documented'),required:false}]}
 },
 PMP_MEDICATION_DETAIL_V2:{
  medication_rows:{title:'Concomitant medication records',visits:all,source:'Table III/V: medication source review',fields:[field('name','Medication as documented'),field('dose','Dose with units'),field('route','Route'),field('frequency','Frequency'),{...field('start','Start date','date'),required:false},{...field('stop','Stop date','date'),required:false},{...field('reason','Indication / change reason'),required:false}]}
 }
};
export function normalizeProtocolForm(code:string,def:Definition,raw:Record<string,unknown>){
 const result=normalizeDefinition(def,raw);
 const groups=REPEAT_GROUPS[code]||{};
 let total=def.fields.filter(f=>f.required!==false).length;
 for(const [group,g] of Object.entries(groups)){
  if(raw[group]===undefined)continue;
  if(!Array.isArray(raw[group])||(raw[group] as unknown[]).length>25){result.invalid.push(group);continue;}
  result.data[group]=(raw[group] as any[]).map((row,i)=>{
   if(!row||typeof row!=='object'||Array.isArray(row)){result.invalid.push(group+'.'+i);return {};}
   const n=normalizeDefinition(g,row);total+=g.fields.filter(f=>f.required!==false).length;
   result.missing.push(...n.missing.map(k=>group+'.'+i+'.'+k));result.invalid.push(...n.invalid.map(k=>group+'.'+i+'.'+k));
   return n.data;
  });
 }
 result.completion=total?Math.round(100*(total-result.missing.length)/total):100;
 return result;
}
export function flattenSavedFields(raw:Record<string,unknown>):Record<string,unknown>{
 const out:Record<string,unknown>={};
 for(const [key,val] of Object.entries(raw)){
  if(Array.isArray(val))val.forEach((row,i)=>{if(row&&typeof row==='object'&&!Array.isArray(row))for(const [k,v] of Object.entries(row))out[key+'.'+i+'.'+k]=v;});
  else if(val===null||typeof val!=='object')out[key]=val;
 }
 return out;
}
