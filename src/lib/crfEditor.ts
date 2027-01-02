import type {SuggestedField} from './advancedStudy';
export function appendFields(current:SuggestedField[],incoming:SuggestedField[]){
 if(current.length+incoming.length>50)throw Error('A CRF can contain up to 50 fields. Remove fields or create another form.');
 const used=new Set(current.map(f=>f.key));
 return current.concat(incoming.map(f=>{
  const base=f.key.slice(0,35)||'field';
  let key=f.key||base,n=2;
  while(used.has(key))key=base+'_'+n++;
  used.add(key);
  return {...f,key};
 }));
}
export function fieldProblem(fields:SuggestedField[]){
 const keys=new Set<string>();
 for(const [i,f] of fields.entries()){
  const where='Field '+(i+1)+' — ';
  if(!f.label.trim()||f.label.length>120)return where+'enter a label of up to 120 characters.';
  if(!/^[a-z][a-z0-9_]{0,39}$/.test(f.key)||['constructor','prototype'].includes(f.key)||keys.has(f.key))return where+'use a unique key starting with a lowercase letter, up to 40 lowercase letters, numbers or underscores.';
  keys.add(f.key);
  if(f.type==='select'){
   const opts=(f.options||[]).map(o=>o.trim());
   if(opts.length<2||opts.length>30||new Set(opts).size!==opts.length||opts.some(o=>!o||o.length>100))return where+'enter 2–30 distinct choices separated by semicolons, up to 100 characters each.';
  }
 }
 return fields.length?'':'Add a field to start.';
}

export function crfDraftAccess(studyStatus:string, sponsor:boolean, admin:boolean, roles:string[]){
 const designer=admin||roles.some(r=>r==='DM'||r==='PM');
 return {visible:sponsor||designer,canSave:designer&&studyStatus==='Draft'};
}

export type PortableCrfDraft={
 format:'vilokzent-crf-draft-v1';
 code:string;visit_code:string;visit_day:string;title:string;source_ref:string;
 fields:SuggestedField[];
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
 const fields:SuggestedField[]=d.fields.map((f:any)=>{
  if(!f||!['text','number','date','select'].includes(f.type)||typeof f.required!=='boolean')throw Error('Invalid CRF field definition.');
  return {key:readText(f.key,40),label:readText(f.label,120),type:f.type,required:f.required,source:readText(f.source,4000),...(f.type==='select'?{options:Array.isArray(f.options)?f.options.map((o:unknown)=>readText(o,100)):[]}: {})};
 });
 const issue=fieldProblem(fields);
 if(issue)throw Error(issue);
 return {format:'vilokzent-crf-draft-v1',code:readText(d.code,50),visit_code:readText(d.visit_code,50),visit_day:readText(d.visit_day,20),title:readText(d.title,120),source_ref:readText(d.source_ref,200),fields};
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
