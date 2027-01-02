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
