// Shared contract for draft design, preview and authorized platform EDC.
// Declarative rules only: no arbitrary code/formula evaluation or invented clinical reference ranges.
export type SmartFieldType='text'|'number'|'date'|'select'|'multiselect'|'repeat'|'bmi'|'bsa'|'score';
export type SmartField={key:string;label:string;type:SmartFieldType;required:boolean;options?:string[];columns?:SmartField[];height_key?:string;weight_key?:string;unit?:string;help?:string;source?:string;display?:'radio'|'dropdown';min?:number;max?:number;integer?:boolean;visible_when?:{field:string;equals:string};section?:string;width?:'half'|'full';labels?:{hi?:string;gu?:string};compare?:{field:string;operator:'gte'|'lte'|'eq'};score_keys?:string[];formula_ref?:string};
const keyOk=(s:string)=>/^[a-z][a-z0-9_]{0,39}$/.test(s)&&!['constructor','prototype','__proto__'].includes(s);
const types=['text','number','date','select','multiselect','repeat','bmi','bsa','score'];
const assert=(ok:unknown,msg:string)=>{if(!ok)throw Error(msg)};
const text=(v:unknown,n:number,name:string)=>{assert(typeof v==='string'&&v.trim().length<=n,'Invalid '+name);return (v as string).trim()};
const optional=(v:unknown,n:number,name:string)=>v===undefined?undefined:text(v,n,name);
const number=(v:unknown,name:string)=>{assert(typeof v==='number'&&Number.isFinite(v),'Invalid '+name);return v as number};
export function parseSmartFields(raw:unknown,nested=false):SmartField[]{
 assert(Array.isArray(raw)&&raw.length>0&&raw.length<=(nested?12:50),'Define 1–'+(nested?12:50)+' fields.');
 const result:SmartField[]=[],keys=new Set<string>();
 for(const value of raw as any[]){
  assert(value&&typeof value==='object'&&!Array.isArray(value),'Invalid field definition.');
  const key=text(value.key,40,'variable name'),label=text(value.label,120,'field label'),type=value.type as SmartFieldType;
  assert(keyOk(key)&&!keys.has(key)&&label&&(nested?types.slice(0,5):types).includes(type),'Invalid or duplicate field: '+(label||key));
  keys.add(key);const f:SmartField={key,label,type,required:value.required!==false};
  for(const [prop,n] of [['unit',40],['help',300],['source',4000]] as const){const s=optional(value[prop],n,prop);if(s!==undefined)f[prop]=s;}
  if(type==='select'||type==='multiselect'){
   assert(Array.isArray(value.options)&&value.options.length>=2&&value.options.length<=30,'Provide 2–30 response options: '+label);
   f.options=value.options.map((x:unknown)=>text(x,100,'response option'));
   assert(f.options!.every(Boolean)&&new Set(f.options).size===f.options!.length,'Response options must be distinct and non-empty: '+label);
   if(type==='select'&&value.display!==undefined){assert(['radio','dropdown'].includes(value.display),'Invalid choice display: '+label);f.display=value.display;}
  }
  if(type==='number'){
   if(value.min!==undefined)f.min=number(value.min,'minimum for '+label);
   if(value.max!==undefined)f.max=number(value.max,'maximum for '+label);
   assert(f.min===undefined||f.max===undefined||f.min<=f.max,'Minimum exceeds maximum: '+label);
   if(value.integer!==undefined){assert(typeof value.integer==='boolean','Invalid whole-number rule: '+label);f.integer=value.integer;}
  }
  if(value.section!==undefined)f.section=text(value.section,80,'section');
  if(value.width!==undefined){assert(['half','full'].includes(value.width),'Invalid layout width.');f.width=value.width;}
  if(value.labels!==undefined){assert(value.labels&&typeof value.labels==='object'&&!Array.isArray(value.labels),'Invalid translations.');f.labels={};for(const lang of ['hi','gu'] as const)if(value.labels[lang]!==undefined)f.labels[lang]=text(value.labels[lang],120,'translated label');}
  if(value.compare!==undefined){
   const field=text(value.compare?.field,40,'comparison field'),operator=value.compare?.operator;
   const prior=result.find(p=>p.key===field);
   assert((type==='number'||type==='date')&&prior?.type===type&&!prior.visible_when&&['gte','lte','eq'].includes(operator),'Compare with an earlier unconditional question of the same numeric or date type: '+label);
   f.compare={field,operator};
  }
  if(type==='repeat')f.columns=parseSmartFields(value.columns,true);
  if(type==='bmi'||type==='bsa'){f.height_key=text(value.height_key,40,'height field');f.weight_key=text(value.weight_key,40,'weight field');}
  if(type==='bsa'||type==='score'){f.formula_ref=text(value.formula_ref,500,'calculation source');assert(f.formula_ref,'Confirm the protocol-approved calculation reference: '+label);}
  if(type==='score'){
   assert(Array.isArray(value.score_keys)&&value.score_keys.length>=2&&value.score_keys.length<=20,'Select 2–20 distinct numeric components: '+label);
   f.score_keys=value.score_keys.map((x:unknown)=>text(x,40,'score question'));
   assert(new Set(f.score_keys).size===f.score_keys!.length,'Select distinct score components.');
  }
  if(value.visible_when!==undefined){
   const field=text(value.visible_when?.field,40,'conditional question'),equals=text(value.visible_when?.equals,100,'conditional response'),controller=result.find(x=>x.key===field);
   // Only earlier unconditional single-choice fields may control visibility.
   assert(controller?.type==='select'&&!controller.visible_when&&controller.options?.includes(equals),'Choose an earlier unconditional single-choice question and one of its answers: '+label);
   f.visible_when={field,equals};
  }
  result.push(f);
 }
 for(const f of result.filter(f=>f.type==='bmi'||f.type==='bsa')){
  const h=result.find(x=>x.key===f.height_key),w=result.find(x=>x.key===f.weight_key);
  assert(h&&w&&h!==w&&h.type==='number'&&w.type==='number'&&!h.visible_when&&!w.visible_when&&(!h.unit||h.unit==='cm')&&(!w.unit||w.unit==='kg'),'Height/weight calculation requires two distinct unconditional numeric fields in cm and kg: '+f.label);
  if(f.type==='bsa')assert(h?.unit==='cm'&&w?.unit==='kg'&&f.unit==='m²','BSA requires explicit cm, kg and m² units.');
 }
 for(const f of result.filter(f=>f.type==='score'))assert(f.score_keys!.every(k=>result.some(x=>x.key===k&&x.type==='number'&&!x.visible_when)),'Score requires unconditional numeric component fields: '+f.label);
 return result;
}
// Old stored CRFs have none of these properties. Preserve their existing behavior.
export function isSmartDefinition(fields:unknown):boolean{
 return Array.isArray(fields)&&fields.some(f=>f&&typeof f==='object'&&(['multiselect','bsa','score'].includes(f.type)||['section','width','labels','compare','source','unit','help','display','min','max','integer','visible_when'].some(k=>Object.hasOwn(f,k))||isSmartDefinition(f.columns)));
}
export const visibleField=(f:SmartField,data:Record<string,any>)=>!f.visible_when||data[f.visible_when.field]===f.visible_when.equals;
export function bmiValue(f:SmartField,data:Record<string,any>){const h=Number(data[f.height_key!]),w=Number(data[f.weight_key!]),b=w/(h/100)**2;return h>0&&w>0&&Number.isFinite(b)?Math.round(b*10)/10:'';}
export const calculated=(f:SmartField)=>['bmi','bsa','score'].includes(f.type);
export function calculatedValue(f:SmartField,data:Record<string,any>):number|''{
 if(f.type==='bmi')return bmiValue(f,data);
 if(f.type==='bsa'){const h=Number(data[f.height_key!]),w=Number(data[f.weight_key!]),v=Math.sqrt(h*w/3600);return h>0&&w>0&&Number.isFinite(v)?Math.round(v*100)/100:'';}
 if(f.type==='score'&&f.score_keys?.length){const values=f.score_keys.map(k=>data[k]);if(values.some(v=>v===null||v===undefined||v===''||typeof v==='string'&&!v.trim()||!['string','number'].includes(typeof v)||!Number.isFinite(Number(v))))return '';const sum=values.reduce((n,v)=>n+Number(v),0);return Number.isFinite(sum)?Math.round(sum*1000000)/1000000:'';}
 return '';
}
export const calculationLabel=(f:SmartField)=>f.type==='bmi'?'BMI (kg/m²)':f.type==='bsa'?'BSA (m²) · Mosteller':'Protocol-defined component sum';
export function comparisonProblem(f:SmartField,data:Record<string,any>){
 if(!f.compare||missing(data[f.key])||missing(data[f.compare.field]))return '';
 const a=f.type==='number'?Number(data[f.key]):data[f.key],b=f.type==='number'?Number(data[f.compare.field]):data[f.compare.field];
 const op=f.compare.operator,ok=op==='gte'?a>=b:op==='lte'?a<=b:a===b;
 return ok?'':'Must be '+(op==='gte'?'at least':op==='lte'?'at most':'equal to')+' '+f.compare.field+'.';
}
const missing=(v:unknown)=>v===undefined||v===null||v===''||(typeof v==='string'&&!v.trim());
const validDate=(x:unknown)=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const exclusive=(s:string)=>/^(unknown|not applicable|not assessed|none|not reported)$/i.test(s.trim());
export function valueProblem(f:SmartField,v:unknown):string{
 if(missing(v))return '';
 if(f.type==='number'){
  if(!['number','string'].includes(typeof v)||!Number.isFinite(Number(v)))return 'Enter a valid number.';
  const n=Number(v);if(f.integer&&!Number.isInteger(n))return 'Enter a whole number.';
  if(f.min!==undefined&&n<f.min)return 'Below the configured minimum ('+f.min+').';
  if(f.max!==undefined&&n>f.max)return 'Above the configured maximum ('+f.max+').';
 }else if(f.type==='date'){if(!validDate(v))return 'Enter a valid date.';}
 else if(f.type==='select'){if(typeof v!=='string'||!f.options?.includes(v))return 'Choose a listed response.';}
 else if(f.type==='multiselect'){if(!Array.isArray(v)||v.length>30||v.some(x=>typeof x!=='string'||!f.options?.includes(x))||new Set(v).size!==v.length||v.length>1&&v.some(exclusive))return 'Choose distinct listed responses; Unknown / Not Applicable / Not Assessed / None cannot be combined.';}
 else if(f.type==='text'){if(typeof v!=='string'||v.length>1000)return 'Enter text up to 1,000 characters.';}
 else if(f.type==='repeat'&&(!Array.isArray(v)||v.length>50))return 'Maximum 50 rows.';
 return '';
}
export function fieldComplete(f:SmartField,data:Record<string,any>):boolean{
 if(!visibleField(f,data))return true;
 const v=calculated(f)?calculatedValue(f,data):data[f.key];
 if(missing(v)||valueProblem(f,v)||comparisonProblem(f,data))return false;
 if(f.type==='multiselect')return Array.isArray(v)&&v.length>0;
 if(f.type==='repeat')return Array.isArray(v)&&v.length>0&&v.every(r=>r&&typeof r==='object'&&Object.keys(r).length>0&&f.columns!.filter(c=>c.required).every(c=>fieldComplete(c,r))&&f.columns!.filter(c=>visibleField(c,r)).every(c=>!valueProblem(c,r[c.key])&&!comparisonProblem(c,r)));
 return true;
}
export function cleanSmartData(fields:SmartField[],raw:any,submit:boolean):Record<string,unknown>{
 assert(raw&&typeof raw==='object'&&!Array.isArray(raw),'Invalid CRF data.');
 const data:Record<string,any>={};
 for(const f of fields){
  if(!visibleField(f,data)||calculated(f))continue;
  const v=raw[f.key];
  if(missing(v)){assert(!submit||!f.required,'Complete required field: '+f.label);continue;}
  const issue=valueProblem(f,v);assert(!issue,f.label+': '+issue);
  if(f.type==='repeat'){assert(!submit||!f.required||v.length>0,'Add required rows: '+f.label);data[f.key]=v.map((row:any)=>{const cleaned=cleanSmartData(f.columns!,row,submit);assert(!submit||Object.keys(cleaned).length>0,'Remove empty row: '+f.label);return cleaned;});}
  else if(f.type==='multiselect'){assert(!submit||!f.required||v.length>0,'Select at least one answer: '+f.label);data[f.key]=v;}
  else data[f.key]=f.type==='number'?Number(v):v;
 }
 for(const f of fields.filter(f=>visibleField(f,data))){const issue=comparisonProblem(f,data);assert(!issue,f.label+': '+issue);if(calculated(f)){const v=calculatedValue(f,data);assert(!submit||!f.required||v!=='','Complete valid calculation components for '+f.label);if(v!=='')data[f.key]=v;}}
 return data;
}
// Remove only answers hidden by a newly selected condition, not incomplete drafts.
export function pruneHidden(fields:SmartField[],raw:Record<string,any>):Record<string,any>{
 const data={...raw};
 for(const f of fields){if(!visibleField(f,data))delete data[f.key];else if(f.type==='repeat'&&Array.isArray(data[f.key]))data[f.key]=data[f.key].map((row:any)=>pruneHidden(f.columns!,row));}
 return data;
}
export function smartFieldPaths(data:Record<string,any>){const paths:string[]=[];for(const [key,value] of Object.entries(data)){if(Array.isArray(value)&&value.length&&value.every(row=>row&&typeof row==='object'&&!Array.isArray(row)))value.forEach((row,i)=>Object.keys(row).forEach(col=>paths.push(key+'.'+i+'.'+col)));else paths.push(key);}return paths;}
