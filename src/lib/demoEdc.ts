import type {SmartField} from '../../server/services/smartCrf';
import type {ChartSheet} from './operationalReport';
export type DemoForm={code:string;title:string;visit_code:string;fields:SmartField[]};
export type DemoProject={id:string;title:string;active:boolean;expires_at:string;created_at:string;passwordProtected:boolean;forms:DemoForm[]};
export type DemoSubject={id:string;code:string;created_at?:string};
export type DemoEntry={subject_id:string;form_code:string;data:Record<string,any>;updated_at:string};
export type DemoFeedback={id:string;subject_id:string;form_code:string;field_key:string;message:string;created_at:string};
export type DemoDetail={project:DemoProject;subjects:DemoSubject[];entries:DemoEntry[];feedback:DemoFeedback[]};
const value=(v:unknown)=>typeof v==='object'&&v!==null?JSON.stringify(v):v;
export function demoWorkbookSheets(d:DemoDetail):ChartSheet[]{
 const code=(id:string)=>d.subjects.find(s=>s.id===id)?.code||'';
 const sheets:ChartSheet[]=[{name:'Overview',columns:['Form','Visit','Submitted','Not submitted'],rows:d.project.forms.map(f=>{const submitted=d.entries.filter(e=>e.form_code===f.code).length;return {Form:f.title,Visit:f.visit_code,Submitted:submitted,'Not submitted':d.subjects.length-submitted}}),chart:{title:'Synthetic form completion',category:'Form',series:['Submitted','Not submitted']}},{name:'Subjects',columns:['Subject','Created','Forms submitted'],rows:d.subjects.map(s=>({Subject:s.code,Created:s.created_at,'Forms submitted':d.entries.filter(e=>e.subject_id===s.id).length}))},{name:'Peer review',columns:['Subject','Form','Field','Feedback','Created'],rows:d.feedback.map(f=>({Subject:code(f.subject_id),Form:f.form_code,Field:f.field_key,Feedback:f.message,Created:f.created_at}))}];
 const dict:Record<string,unknown>[]=[];
 d.project.forms.forEach((f,i)=>{
  const name=(prefix:string,label:string)=>prefix+' '+label.replace(/[:\\/?*\[\]]/g,'_').slice(0,31-prefix.length-1);
  const entries=d.entries.filter(e=>e.form_code===f.code);
  sheets.push({name:name('F'+(i+1),f.code),columns:['Subject','Updated',...f.fields.map(x=>x.key)],rows:entries.map(e=>({Subject:code(e.subject_id),Updated:e.updated_at,...Object.fromEntries(f.fields.map(x=>[x.key,value(e.data[x.key])]))}))});
  const describe=(x:SmartField,key:string)=>dict.push({Form:f.code,Visit:f.visit_code,Key:key,Label:x.label,Type:x.type,Unit:x.unit||'',Required:x.required?'Yes':'No',Options:x.options?.join(' | ')||'',Condition:x.visible_when?JSON.stringify(x.visible_when):''});
  f.fields.forEach((x,j)=>{describe(x,x.key);if(x.type==='repeat'&&x.columns){x.columns.forEach(c=>describe(c,x.key+'.'+c.key));sheets.push({name:name('R'+(i+1)+'-'+(j+1),x.key),columns:['Subject','Row',...x.columns.map(c=>c.key)],rows:entries.flatMap(e=>(Array.isArray(e.data[x.key])?e.data[x.key]:[]).map((r:any,k:number)=>({Subject:code(e.subject_id),Row:k+1,...Object.fromEntries(x.columns!.map(c=>[c.key,value(r[c.key])]))})))});}});
 });
 sheets.push({name:'Data dictionary',columns:['Form','Visit','Key','Label','Type','Unit','Required','Options','Condition'],rows:dict});
 return sheets;
}
