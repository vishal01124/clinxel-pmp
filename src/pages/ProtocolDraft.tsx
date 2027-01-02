import {appendFields,fieldProblem,readPortableCrfDraft,type PortableCrfDraft} from '../lib/crfEditor';
import ProtocolPdf from './ProtocolPdf';
import {moveField} from '../lib/phaseTwo';
import React,{useState} from 'react';
import {draftFromExcerpt,type SuggestedField} from '../lib/advancedStudy';
import {apiFetch} from '../lib/api';
const inp='w-full border rounded-lg p-2 text-sm';
export default function ProtocolDraft({sid,refresh,saveUnavailable}:{sid?:string;refresh?:()=>Promise<void>;saveUnavailable?:string}){
 const [source,setSource]=useState(''),[excerpt,setExcerpt]=useState(''),[fields,setFields]=useState<SuggestedField[]>([]),[code,setCode]=useState(''),[visit,setVisit]=useState(''),[day,setDay]=useState(''),[title,setTitle]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 const [preview,showPreview]=useState(false),[merge,setMerge]=useState(false);
 const focusEditor=()=>requestAnimationFrame(()=>document.getElementById('protocol-draft-editor')?.scrollIntoView({block:'start'}));
 const update=(next:SuggestedField[])=>{setFields(next);setConfirmed(false);showPreview(false);setMsg('')};
 function add(next:SuggestedField[],scroll=false){
  try{update(appendFields(fields,next));if(scroll)focusEditor()}
  catch(e){setMsg((e as Error).message);focusEditor()}
 }
 const blank=()=>add([{key:'field',label:'',type:'text',required:false,source:''}],true);
 const problem=fieldProblem(fields);
 const allowSave=Boolean(sid&&refresh&&!saveUnavailable);
 const draft=():PortableCrfDraft=>({format:'vilokzent-crf-draft-v1',code,visit_code:visit,visit_day:day,title,source_ref:source,fields});
 function download(){
  if(problem)return;
  try{
   const checked=readPortableCrfDraft(JSON.stringify(draft()));
   const url=URL.createObjectURL(new Blob([JSON.stringify(checked,null,2)],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download=(code.replace(/[^A-Za-z0-9_-]/g,'_')||'CRF')+'-draft.json';a.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
   setMsg('Draft JSON downloaded. Import it in a Draft study to review and save.');
  }catch(e){setMsg((e as Error).message)}
 }
 async function importDraft(file:File){
  try{
   if(file.size>500000)throw Error('Choose a CRF draft JSON under 500 KB.');
   const d=readPortableCrfDraft(await file.text());
   if(fields.length&&!confirm('Replace the current unsaved CRF?'))return;
   update(d.fields);setSource(d.source_ref);setCode(d.code);setVisit(d.visit_code);setDay(d.visit_day);setTitle(d.title);setExcerpt('');setMerge(false);
   setMsg('Draft imported. Review the protocol fields and visit details before saving.');focusEditor();
  }catch(e){setMsg((e as Error).message)}
 }

 const change=(i:number,k:string,v:any)=>{setFields(prev=>prev.map((f,j)=>j===i?{...f,[k]:v}:f));setConfirmed(false)};
 async function save(e:React.FormEvent){e.preventDefault();if(!allowSave||problem||busy||!confirmed||!source.trim())return;setBusy(true);setMsg('');try{await apiFetch('/platform/studies/'+sid+'/forms',{method:'POST',body:JSON.stringify({code,visit_code:visit,visit_day:day,title,source_ref:source,fields:fields.map(({source,...f})=>f)})});setMsg('Draft created. Independent QA review and sponsor publication required.');setFields([]);setConfirmed(false);showPreview(false);setMerge(false);setTitle('');setVisit('');setDay('');setSource('');setCode('');setExcerpt('');await refresh?.()}catch(e){setMsg((e as Error).message)}finally{setBusy(false)}}
 return <section className="rounded-2xl border bg-white p-5 space-y-4"><h2 className="font-bold text-xl">Protocol PDF to CRF Generator</h2><p className="text-sm text-slate-600">Upload a protocol, generate suggested forms, then customize the fields and visit assignment.</p>
 {!allowSave&&<div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 p-3 text-sm">{saveUnavailable||'Standalone draft mode. Select a Draft study in the multi-study platform to save and review a CRF.'} You can download a draft JSON and import it into a permitted Draft study. Published forms are unaffected.</div>}
 <fieldset disabled={busy} className="space-y-4 min-w-0">
 <ProtocolPdf apply={(next,n,candidate)=>{if(fields.length&&merge){add(next,true);return}if(fields.length&&!confirm('Replace fields and form details?'))return;update(next);setTitle('');setCode('');setVisit('');setDay('');setSource('');setConfirmed(false);if(candidate){setTitle(candidate.title);setCode(candidate.code);setVisit('');setDay('');setExcerpt('')}setMsg('Review protocol version, section and PDF page(s) '+(candidate?candidate.pages.join(', '):n)+'. Confirm visit assignment and all field definitions before publication.');focusEditor()}}/>
 <div className="flex flex-wrap items-center gap-4">
 <button type="button" className="bg-teal-700 px-4 py-2 rounded-lg text-white" onClick={blank}>{fields.length?'+ Add field':'+ Create blank CRF'}</button>
 {fields.length>0&&<label className="text-sm"><input type="checkbox" checked={merge} onChange={e=>setMerge(e.target.checked)}/> Append suggestions to this CRF</label>}</div>
 <label className="inline-flex items-center border rounded-lg px-3 py-2 text-sm font-semibold text-teal-800 cursor-pointer">Import CRF draft JSON<input aria-label="Import CRF draft JSON" type="file" accept="application/json,.json" className="sr-only" onChange={e=>{const f=e.target.files?.[0];if(f)void importDraft(f);e.target.value=''}}/></label>
 <details><summary className="cursor-pointer font-semibold">Add several fields from text</summary><p className="text-xs my-2">One field per line. Check imported fields for skipped lines and duplicates.</p><textarea className={inp} rows={5} value={excerpt} onChange={e=>{setExcerpt(e.target.value)}} placeholder={'Systolic BP | number\nVisit date | date\nEvent status | select | Yes; No'}/><button className="border rounded-lg px-4 py-2 text-teal-800 font-semibold text-sm" onClick={()=>{const proposed=draftFromExcerpt(excerpt);if(proposed.length){add(proposed,true);return}const count=excerpt.split(/\r?\n/).filter(x=>x.trim()).length;setMsg(!proposed.length?'No fields generated. Enter field specifications.':count!==proposed.length?'Only '+proposed.length+' of '+count+' lines imported. Check skipped or overlong lines before approval.':'')}}>Append fields from text</button>
</details>
 <div id="protocol-draft-editor" className="scroll-mt-4 space-y-3">
 <div className="flex justify-between items-center"><h3 className="font-semibold">CRF editor · {fields.length}/50 fields</h3>
 <button type="button" disabled={!fields.length} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40" onClick={()=>showPreview(!preview)}>{preview?'Back to editing':'Preview CRF'}</button></div>
 {preview&&<section className="rounded-xl border bg-slate-50 p-4 space-y-3"><h4 className="font-bold">{title||'Untitled CRF'} · {visit||'Visit pending'}</h4><p className="text-xs">Preview only · Responses are not saved.</p>{fields.map((f,i)=><label className="block text-sm" key={i}>{f.label||'Untitled field'}{f.required?' *':''}{f.type==='select'?<select className={inp}><option value="">Select an answer</option>{f.options?.map((opt,j)=><option key={j}>{opt}</option>)}</select>:<input type={f.type} step={f.type==='number'?'any':undefined} className={inp}/>}</label>)}</section>}
 <div hidden={preview}>
 <label className="block text-sm">Protocol version, section and page<input className={inp} value={source} onChange={e=>{setSource(e.target.value);setConfirmed(false)}} maxLength={200}/></label>
 <form onSubmit={save} className="space-y-3"><div className="grid sm:grid-cols-2 gap-2">{[['Form code',code,setCode],['Visit code',visit,setVisit],['Form title',title,setTitle],['Protocol day (optional)',day,setDay]].map(([label,value,set]:any)=><label key={label} className="text-sm">{label}<input className={inp} value={value} maxLength={label==='Form title'?120:label.includes('optional')?20:50} onChange={e=>{set(e.target.value);setConfirmed(false)}} required={allowSave&&!label.includes('optional')}/></label>)}</div>{fields.map((f,i)=><div key={i} className="border rounded-lg p-3 space-y-2"><label className="block text-xs text-slate-600">Source evidence<input className={inp} value={f.source} onChange={e=>change(i,'source',e.target.value)} maxLength={4000} placeholder="Protocol page and supporting text"/></label><div className="flex gap-3 text-xs text-teal-800"><button type="button" disabled={!i} onClick={()=>{setFields(moveField(fields,i,i-1));setConfirmed(false)}}>↑ Move up</button><button type="button" disabled={i===fields.length-1} onClick={()=>{setFields(moveField(fields,i,i+1));setConfirmed(false)}}>↓ Move down</button></div><div className="grid md:grid-cols-3 gap-2"><label>Field label<input aria-label="Field label" className={inp} maxLength={120} required value={f.label} onChange={e=>change(i,'label',e.target.value)}/></label><label>Field key<input aria-label="Field key" className={inp} maxLength={40} required value={f.key} onChange={e=>change(i,'key',e.target.value)}/></label><label>Field type<select aria-label="Field type" className={inp} value={f.type} onChange={e=>change(i,'type',e.target.value)}>{['text','number','date','select'].map(t=><option key={t}>{t}</option>)}</select></label></div>{f.type==='select'&&<input className={inp} placeholder="Choices separated by semicolons" aria-label="Options separated by semicolons" value={(f.options||[]).join(';')} onChange={e=>change(i,'options',e.target.value.split(';'))}/>}<label className="text-xs"><input type="checkbox" checked={f.required} onChange={e=>change(i,'required',e.target.checked)}/> Required by reviewed protocol</label><button type="button" className="text-rose-700 text-xs ml-4" onClick={()=>{if(!f.label||confirm('Delete this field from the unsaved draft?'))update(fields.filter((_,j)=>j!==i))}}>Delete field</button></div>)}<button type="button" disabled={fields.length>=50} className="border rounded-lg px-3 py-2 text-teal-800 disabled:opacity-40" onClick={()=>add([{key:'field',label:'',type:'text',required:false,source:''}])}>+ Add field</button>
 {problem&&<p className="text-sm text-amber-800">{problem}</p>}{allowSave&&<><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I verified fields, visit schedule and required criteria against the approved protocol.</label><button disabled={!!problem||!confirmed||busy||!source.trim()} className="bg-teal-700 text-white rounded-lg px-4 py-2 disabled:opacity-40">Save CRF draft</button></>}<button type="button" disabled={!!problem||busy} onClick={download} className="border border-teal-600 text-teal-800 rounded-lg px-4 py-2 ml-2 disabled:opacity-40">Download CRF draft</button></form></div></div></fieldset>
 {msg&&<p role="status" className="bg-slate-50 p-3 text-sm">{msg}</p>}</section>
}
