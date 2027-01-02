import {parseSmartFields,type SmartField} from '../../server/services/smartCrf';
import type {SuggestedField} from './advancedStudy';
export function appendFields(current:SuggestedField[],incoming:SuggestedField[]){
 if(current.length+incoming.length>50)throw Error('A CRF can contain up to 50 fields. Remove fields or create another form.');
 const used=new Set(current.map(f=>f.key)),renamed=new Map<string,string>();
 const next=incoming.map(f=>{
  const base=f.key.slice(0,35)||'field';let key=f.key||base,n=2;
  while(used.has(key))key=base+'_'+n++;
  used.add(key);renamed.set(f.key,key);return {...f,key};
 });
 const relink=(k:string)=>renamed.get(k)||k;
 return current.concat(next.map(f=>({...f,...(f.visible_when?{visible_when:{...f.visible_when,field:relink(f.visible_when.field)}}:{}),...(f.compare?{compare:{...f.compare,field:relink(f.compare.field)}}:{}),...(f.height_key?{height_key:relink(f.height_key)}:{}),...(f.weight_key?{weight_key:relink(f.weight_key)}:{}),...(f.score_keys?{score_keys:f.score_keys.map(relink)}:{})})));
}
export function fieldProblem(fields:SuggestedField[]){
 try{parseSmartFields(fields);return ''}catch(e){return (e as Error).message}
}

export function easyKey(label:string,fields:readonly {key:string}[],current?:string){
 const base=label.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^[^a-z]+|_+$/g,'').slice(0,34)||'question';
 const used=new Set(fields.filter(f=>f.key!==current).map(f=>f.key));
 let key=base,n=2;while(used.has(key)||['constructor','prototype'].includes(key))key=base+'_'+n++;
 return key;
}

export function crfDraftAccess(studyStatus:string, sponsor:boolean, admin:boolean, roles:string[]){
 const designer=admin||roles.some(r=>r==='DM'||r==='PM');
 return {visible:sponsor||designer,canSave:designer&&studyStatus==='Draft'};
}

export type PortableCrfDraft={
 format:'vilokzent-crf-draft-v1';
 code:string;visit_code:string;visit_day:string;title:string;source_ref:string;
 fields:SuggestedField[];
 previous_code?:string;
};

// Accept only the local draft schema. Imported definitions still require human review.
export function readPortableCrfDraft(raw:string):PortableCrfDraft{
 if(raw.length>500000)throw Error('Choose a CRF draft JSON under 500 KB.');
 const d=JSON.parse(raw);
 if(d?.format!=='vilokzent-crf-draft-v1'||!Array.isArray(d.fields)||d.fields.length<1||d.fields.length>50)throw Error('Choose a VILOKZENT CRF draft JSON with 1–50 fields.');
 function readText(v:unknown,max:number){
  if(typeof v!=='string'||v.length>max)throw Error('Invalid draft text or field length.');
  return v;
 }
 if(d.fields.some((f:any)=>!f||typeof f.required!=='boolean'||typeof f.source!=='string'))throw Error('Invalid CRF field definition.');
 const fields:SuggestedField[]=parseSmartFields(d.fields).map(f=>({...f,source:f.source||''}));
 const issue=fieldProblem(fields);
 if(issue)throw Error(issue);
 return {format:'vilokzent-crf-draft-v1',code:readText(d.code,50),visit_code:readText(d.visit_code,50),visit_day:readText(d.visit_day,20),title:readText(d.title,120),source_ref:readText(d.source_ref,200),fields,...(d.previous_code?{previous_code:readText(d.previous_code,50)}:{})};
}

// Candidate forms are drafts, never approved protocol requirements or visit assignments.
export function candidateDraft(candidate:import('./protocolPlanner').ProtocolCandidate,filename:string):PortableCrfDraft {
 const pages=' · PDF page(s) '+candidate.pages.join(', ');
 return {format:'vilokzent-crf-draft-v1',code:candidate.code,visit_code:'',visit_day:'',title:candidate.title,source_ref:filename.slice(0,Math.max(0,200-pages.length))+pages,fields:candidate.fields.map(f=>({...f,required:false}))};
}
export function draftLibrary(drafts:PortableCrfDraft[]){
 if(!drafts.length||drafts.length>50)throw Error('A draft library can contain 1–50 forms.');
 return {format:'vilokzent-crf-library-v1',forms:drafts.map(d=>readPortableCrfDraft(JSON.stringify(d)))};
}
export function readDraftLibrary(raw:string):PortableCrfDraft[]{
 if(raw.length>2000000)throw Error('Choose a CRF library JSON under 2 MB.');
 const d=JSON.parse(raw);
 if(d?.format==='vilokzent-crf-draft-v1')return [readPortableCrfDraft(raw)];
 if(d?.format!=='vilokzent-crf-library-v1'||!Array.isArray(d.forms)||d.forms.length<1||d.forms.length>50)throw Error('Choose a VILOKZENT CRF draft or draft library JSON.');
 return d.forms.map((f:unknown)=>readPortableCrfDraft(JSON.stringify(f)));
}

// A readable, statistical-analysis-friendly data dictionary for the selected draft library.
export function crfDictionaryRows(drafts:PortableCrfDraft[]){
 const rows:Record<string,unknown>[]=[];
 for(const d of drafts){
  const visit=(fields:SmartField[],prefix='')=>{
   for(const f of fields){
    const path=prefix+f.key;
    rows.push({'Form code':d.code,'Form title':d.title,'Visit':d.visit_code,'Section':f.section||'','Field label':f.label,'Hindi label':f.labels?.hi||'','Gujarati label':f.labels?.gu||'','Variable':path,'Input type':f.display||f.type,'Response options':f.options?.join(' | ')||'','Unit':f.unit||'','Required':f.required?'Yes':'No','Validation':[f.min!==undefined?'Min '+f.min:'',f.max!==undefined?'Max '+f.max:'',f.integer?'Whole number':'',f.compare?f.compare.operator+' '+f.compare.field:''].filter(Boolean).join('; '),'Show when':f.visible_when?prefix+f.visible_when.field+' = '+f.visible_when.equals:'Always','Calculation':f.type==='bmi'?'BMI = '+f.weight_key+' / ('+f.height_key+' / 100)^2':f.type==='bsa'?'sqrt('+f.height_key+' × '+f.weight_key+' / 3600)':f.type==='score'?(f.score_keys||[]).join(' + '):'','Formula reference':f.formula_ref||'','Help':f.help||'','Protocol reference':f.source||d.source_ref});
    if(f.columns)visit(f.columns,path+'[].');
   }
  };
  visit(d.fields);
 }
 return rows;
}
