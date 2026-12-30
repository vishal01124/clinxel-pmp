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
 ].map(([k,l])=>flag(k,l)),field('surgical_history','Medical and surgical history / source summary'),field('other_illness','History of any other illness / none documented'),field('cag','Coronary angiography (CAG) report or source reference'),field('diseased_vessels','Number of diseased coronary arteries','number')]},
 PMP_LESION_PCI_V2:{title:'Lesion, angiography & device detail',visits:base,source:'Table V, index procedure',fields:[
 field('lesion_reference','Lesion / device record reference'),field('artery','Coronary artery'),field('stenosis_type','Stenosis type'),field('lesion_class','Lesion class','select',['A','B1','B2','C','Unknown']),field('angulation','Angulation / source category'),field('length','Lesion length','number',undefined,'mm'),field('diameter','Reference diameter','number',undefined,'mm'),field('stenosis','Diameter stenosis','number',undefined,'%'),field('calcification','Calcification','select',['None','Mild','Moderate','Severe','Unknown']),field('tortuosity','Proximal tortuosity'),field('timi_pre','Pre-PCI TIMI flow','select',['0','1','2','3','Unknown']),field('timi_post','Post-PCI TIMI flow','select',['0','1','2','3','Unknown']),flag('predilation','Pre-dilation performed'),field('prepressure','Pre-dilation pressure / N/A'),field('pretreatment','Lesion preparation (or none)'),flag('postdilation','Post-dilation performed'),field('postpressure','Post-dilation pressure / N/A'),field('device','Stent product / unique source reference'),field('injury','Procedural complication / none documented')]},
 PMP_DISCHARGE_V2:{title:'Index discharge & source records',visits:base,source:'Table III/V, post-procedure',fields:[field('discharge','Discharge date','date'),field('exam','Discharge physical examination / source result'),field('lab','Pre-/index laboratory results with units or source reference'),field('ecg','12-lead ECG source result'),field('medications','Prior/current/OTC and antiplatelet medication details'),field('outcomes','Post-procedure outcomes / reference')]},
 PMP_SAFETY_REVIEW_V2:{title:'Safety & endpoint screening',visits:all,source:'Table III, §6.7.1, Table V',fields:[
 ...[['ae','New adverse event'],['sae','Serious adverse event'],['device_related','Suspected device-related event'],['cardiac_death','Cardiac death'],['death','All-cause death'],['mi','Myocardial infarction'],['non_target_mi','Non-target vessel MI'],['tlr','Target lesion revascularization'],['tvr','Target vessel revascularization'],['stroke','Stroke'],['thrombosis','Stent thrombosis'],['restenosis','Stent restenosis'],['non_tlr','Non-target lesion revascularization'],['non_tvr','Non-target vessel revascularization'],['tlf','Target lesion failure']].map(([k,l])=>flag(k,l)),field('event_refs','Safety record references / none documented')]},
 PMP_MEDICATION_DETAIL_V2:{title:'Medication reconciliation',visits:all,source:'Table III/V, §6.6',fields:[field('med_status','Medication review','select',['Reviewed','Unavailable','Not prescribed']),field('antiplatelets','Antiplatelet agents / documented status'),field('other_meds','Other prescribed or OTC medications / none documented'),field('changes','Changes, dates, reasons / none documented')]},
};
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
