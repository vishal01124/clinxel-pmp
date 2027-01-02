import React,{useEffect,useRef,useState} from 'react';
import {FileUp,Plus,ClipboardList,Copy,Trash2,Eye,ArrowDown,ArrowUp,Download} from 'lucide-react';
import {appendFields,candidateDraft,draftLibrary,fieldProblem,readDraftLibrary,readPortableCrfDraft,type PortableCrfDraft} from '../lib/crfEditor';
import ProtocolPdf from './ProtocolPdf';
import {moveField} from '../lib/phaseTwo';
import {draftFromExcerpt,type SuggestedField} from '../lib/advancedStudy';
import type {ProtocolCandidate} from '../lib/protocolPlanner';
import {apiFetch} from '../lib/api';
const inp='w-full border rounded-lg p-2 text-sm bg-white';
const button='inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-40 disabled:cursor-not-allowed';
const accent=button+' !bg-teal-700 !text-white !border-teal-700';
type LocalDraft={id:number;draft:PortableCrfDraft;origin?:string;modified?:boolean};
const blankDraft=():PortableCrfDraft=>({format:'vilokzent-crf-draft-v1',code:'',visit_code:'',visit_day:'',title:'',source_ref:'',fields:[]});
const blankField=():SuggestedField=>({key:'field',label:'',type:'text',required:false,source:''});
function metadataProblem(d:PortableCrfDraft){
 if(!/^[A-Za-z0-9_-]{1,50}$/.test(d.code)||!/^[A-Za-z0-9_-]{1,50}$/.test(d.visit_code))return 'Enter a valid form code and visit code (letters, numbers, hyphens or underscores).';
 if(!d.title.trim()||!d.source_ref.trim())return 'Enter the form title and approved protocol reference.';
 if(d.visit_day.trim()&&(!Number.isInteger(Number(d.visit_day))||Number(d.visit_day)<-3650||Number(d.visit_day)>36500))return 'Enter a valid protocol visit day or leave it blank.';
 return '';
}
export default function ProtocolDraft({sid,refresh,saveUnavailable,onDirtyChange}:{sid?:string;refresh?:()=>Promise<void>;saveUnavailable?:string;onDirtyChange?:(dirty:boolean)=>void}){
 const [mode,setMode]=useState<'manual'|'pdf'|null>(null),[library,setLibrary]=useState<LocalDraft[]>([]),[selected,setSelected]=useState<number|null>(null),[excerpt,setExcerpt]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[preview,setPreview]=useState(false),[merge,setMerge]=useState(false);
 const live=useRef(library);live.current=library;
 const serial=useRef(0),current=library.find(x=>x.id===selected),draft=current?.draft,fields=draft?.fields||[],problem=fieldProblem(fields),meta=draft?metadataProblem(draft):'';
 const allowSave=Boolean(sid&&refresh&&!saveUnavailable);
 const hasUnsaved=library.length>0;
 useEffect(()=>{onDirtyChange?.(hasUnsaved);if(!hasUnsaved)return;const warning=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',warning);return()=>{window.removeEventListener('beforeunload',warning);onDirtyChange?.(false)}},[hasUnsaved,onDirtyChange]);
 const focusEditor=()=>requestAnimationFrame(()=>document.getElementById('protocol-draft-editor')?.scrollIntoView({block:'start'}));
 const select=(id:number|null,scroll=false)=>{setSelected(id);setConfirmed(false);setPreview(false);setExcerpt('');setMerge(false);if(scroll)focusEditor()};
 const changeDraft=(patch:Partial<PortableCrfDraft>)=>{setLibrary(old=>old.map(x=>x.id===selected?{...x,modified:true,draft:{...x.draft,...patch}}:x));setConfirmed(false)};
 const update=(next:SuggestedField[])=>{changeDraft({fields:next});setPreview(false);setMsg('')};
 function newDraft(d=blankDraft(),origin?:string){
  if(library.length>=50){setMsg('Maximum 50 unsaved drafts. Save or remove a form first.');return}
  const id=++serial.current;setLibrary(old=>[...old,{id,draft:d,origin}]);select(id,true);
 }
 function manual(){setMode('manual');newDraft({...blankDraft(),fields:[blankField()]});setMsg('New blank CRF ready.');}
 function add(next:SuggestedField[],scroll=false){try{update(appendFields(fields,next));if(scroll)focusEditor()}catch(e){setMsg((e as Error).message)}}
 function generateLibrary(forms:ProtocolCandidate[],filename:string){
  if(!forms.length){setMsg('No readable field suggestions found yet. Try OCR or design a form manually.');return}
  const latest=live.current,byOrigin=new Map(latest.map(x=>[x.origin,x])),created:LocalDraft[]=[],changed=new Map<number,PortableCrfDraft>();
  let retained=0;
  for(const c of forms){
   const origin=filename+'::'+c.code,proposed=candidateDraft(c,filename),existing=byOrigin.get(origin);
   if(existing){if(existing.modified){retained++;continue}if(JSON.stringify(existing.draft)!==JSON.stringify(proposed))changed.set(existing.id,proposed);continue}
   if(latest.length+created.length>=50)break;
   created.push({id:++serial.current,draft:proposed,origin});
  }
  if(!created.length&&!changed.size){setMsg('Matching forms are already in the draft library or the library is full. Edited forms are preserved; append individual suggestions if needed.');return}
  setLibrary(old=>[...old.map(x=>changed.has(x.id)&&!x.modified?{...x,draft:changed.get(x.id)!}:x),...created]);
  if(created.length)select(created[0].id);else setConfirmed(false);
  setMsg(created.length+' new and '+changed.size+' updated editable CRF draft(s). '+(retained?retained+' edited form(s) preserved. ':'')+'Confirm visit assignment, field definitions and protocol source before saving.');
 }
 function applySuggestion(next:SuggestedField[],n:number,candidate?:ProtocolCandidate,filename='Protocol PDF'){
  if(!next.length){setMsg('No fields found. Add fields manually or try another page.');return}
  if(current&&merge){add(next,true);return}
  const d=candidate?candidateDraft(candidate,filename):{...blankDraft(),title:'Protocol page '+n,source_ref:(filename+' · PDF page '+n).slice(0,200),fields:next};
  // Open the matching generated form rather than replacing user edits.
  const existing=candidate&&library.find(x=>x.origin===filename+'::'+candidate.code);
  if(existing){select(existing.id,true);setMsg('Opened the generated draft. To add newly recognized fields, enable Append suggestions first.');return}
  newDraft(d,candidate?filename+'::'+candidate.code:undefined);setMsg('Draft created. Confirm protocol field definitions and visit assignment.');
 }
 function remove(id:number){
  const item=library.find(x=>x.id===id);if(!item||!confirm('Delete this unsaved CRF draft? Published and saved forms are not affected.'))return;
  const remaining=library.filter(x=>x.id!==id);setLibrary(remaining);if(selected===id)select(remaining[0]?.id??null);
 }
 function download(all=false){
  try{
   const value=all?draftLibrary(library.map(x=>x.draft)):readPortableCrfDraft(JSON.stringify(draft));
   const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');
   a.href=url;a.download=all?'VILOKZENT-CRF-library.json':((draft?.code||'CRF').replace(/[^A-Za-z0-9_-]/g,'_')+'-draft.json');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setMsg('Draft '+(all?'library':'form')+' downloaded. Import into a permitted Draft study to save and review.');
  }catch(e){setMsg((e as Error).message)}
 }
 async function importDraft(file:File){
  try{
   if(file.size>2000000)throw Error('Choose a draft or library JSON under 2 MB.');
   const items=readDraftLibrary(await file.text());if(live.current.length+items.length>50)throw Error('Maximum 50 unsaved drafts.');
   const imported=items.map(d=>({id:++serial.current,draft:d}));setLibrary(old=>[...old,...imported]);select(imported[0].id,true);setMode('manual');setMsg(items.length+' CRF draft(s) imported. Review before saving.');
  }catch(e){setMsg((e as Error).message)}
 }
 const change=(i:number,k:string,v:unknown)=>update(fields.map((f,j)=>j===i?{...f,[k]:v}:f));
 async function save(e:React.FormEvent){
  e.preventDefault();if(!allowSave||!current||!draft||problem||meta||busy||!confirmed)return;
  setBusy(true);setMsg('');
  try{
   await apiFetch('/platform/studies/'+sid+'/forms',{method:'POST',body:JSON.stringify({code:draft.code,visit_code:draft.visit_code,visit_day:draft.visit_day,title:draft.title,source_ref:draft.source_ref,fields:draft.fields.map(({source,...f})=>f)})});
   const remaining=library.filter(x=>x.id!==current.id);setLibrary(remaining);select(remaining[0]?.id??null);setMsg('CRF draft saved to study. Independent QA review and sponsor publication required.');
   try{await refresh?.()}catch{setMsg('CRF draft saved. Refresh the library to see it.')}
  }catch(e){setMsg((e as Error).message)}finally{setBusy(false)}
 }
 return <section className="rounded-2xl border bg-white p-5 space-y-5">
  <div><h2 className="font-bold text-xl">CRF Studio</h2><p className="text-sm text-slate-600 mt-1">Design study case report forms manually or generate an editable draft library from a protocol PDF.</p></div>
  {!allowSave&&<p className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 p-3 text-sm">{saveUnavailable||'Standalone draft mode. Select a Draft study in the multi-study platform to save.'} Download your draft library and import it into a permitted Draft study. Existing forms are unaffected.</p>}
  <fieldset disabled={busy} className="space-y-5 min-w-0">
   <div className="grid sm:grid-cols-2 gap-3">
    <button type="button" onClick={manual} className={'text-left flex items-start gap-3 border rounded-xl p-4 hover:border-teal-500 '+(mode==='manual'?'border-teal-500 bg-teal-50':'bg-white')}><span className="p-2 bg-teal-700 text-white rounded-lg"><Plus size={22}/></span><span><b className="block text-navy-900">Create manual CRF</b><span className="block text-sm mt-1 text-slate-600">Start from blank. Add, edit, reorder and delete fields.</span></span></button>
    <button type="button" onClick={()=>setMode('pdf')} className={'text-left flex items-start gap-3 border rounded-xl p-4 hover:border-teal-500 '+(mode==='pdf'?'border-teal-500 bg-teal-50':'bg-white')}><span className="p-2 bg-teal-700 text-white rounded-lg"><FileUp size={22}/></span><span><b className="block text-navy-900">Generate from protocol PDF</b><span className="block text-sm mt-1 text-slate-600">Upload once to generate all matched forms automatically. OCR available for scanned pages.</span></span></button>
   </div>
   <div className="flex flex-wrap gap-2"><label className={button+' cursor-pointer'}>Import CRF draft / library<input aria-label="Import CRF draft JSON" type="file" accept="application/json,.json" className="sr-only" onChange={e=>{const f=e.target.files?.[0];if(f)void importDraft(f);e.target.value=''}}/></label>{library.length>0&&<button type="button" className={button} onClick={()=>download(true)}><Download size={16}/> Download full draft library</button>}</div>
   {/* Keep PDF extraction state when switching between modes. */}
   <div hidden={mode!=='pdf'}>{mode!==null&&<ProtocolPdf apply={applySuggestion} generateLibrary={generateLibrary}/>}</div>
   {library.length>0&&<div className="grid xl:grid-cols-[245px_minmax(0,1fr)] gap-4" id="protocol-draft-editor">
    <aside className="border bg-slate-50 rounded-xl p-3 space-y-2 self-start"><h3 className="flex gap-2 items-center font-bold text-sm"><ClipboardList size={16}/> Draft library · {library.length}</h3><p className="text-xs text-slate-600">Select any form to customize. Unsaved drafts stay here while you work.</p>
     {library.map(x=><div key={x.id} className={'flex items-start rounded-lg border '+(x.id===selected?'bg-teal-50 border-teal-500':'bg-white')}><button type="button" aria-pressed={x.id===selected} className="flex-1 min-w-0 text-left px-3 py-2" onClick={()=>select(x.id)}><span className="block font-semibold text-sm break-words">{x.draft.title||'Untitled CRF'}</span><span className="text-xs text-slate-500">{x.draft.fields.length} fields · {x.draft.visit_code||'Visit not assigned'}</span></button><button type="button" title="Remove draft" aria-label={'Remove '+(x.draft.title||'untitled CRF')} className="p-2 text-rose-700" onClick={()=>remove(x.id)}><Trash2 size={15}/></button></div>)}
     <button type="button" className={button+' w-full'} onClick={manual}><Plus size={15}/> New blank form</button>
    </aside>
    {draft&&<div className="min-w-0 space-y-3">
     <div className="flex flex-wrap justify-between items-center gap-2"><h3 className="font-bold">{draft.title||'Untitled CRF'} · {fields.length}/50 fields</h3><div className="flex gap-2"><button type="button" className={button} onClick={()=>newDraft({...draft,code:'',visit_code:'',visit_day:'',title:draft.title+' (copy)'})}><Copy size={15}/> Duplicate</button><button type="button" disabled={!fields.length} className={button} onClick={()=>setPreview(!preview)}><Eye size={15}/>{preview?'Edit CRF':'Preview CRF'}</button></div></div>
     {preview?<section className="rounded-xl border bg-slate-50 p-4 space-y-3"><h4 className="font-bold">{draft.title||'Untitled CRF'} · {draft.visit_code||'Visit pending'}</h4><p className="text-xs">Preview only · Responses are not saved.</p>{fields.map((f,i)=><label className="block text-sm" key={i}>{f.label||'Untitled field'}{f.required?' *':''}{f.type==='select'?<select className={inp}><option value="">Select an answer</option>{f.options?.map((opt,j)=><option key={j}>{opt}</option>)}</select>:<input type={f.type} step={f.type==='number'?'any':undefined} className={inp}/>}</label>)}</section>:<form onSubmit={save} className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">{([['Form code','code',50],['Visit code','visit_code',50],['Form title','title',120],['Protocol day (optional)','visit_day',20]] as const).map(([label,key,max])=><label key={key} className="text-sm">{label}<input className={inp} value={draft[key]} maxLength={max} onChange={e=>changeDraft({[key]:e.target.value})} required={allowSave&&key!=='visit_day'} placeholder={key==='visit_code'?'e.g. V0, V1':undefined}/></label>)}</div>
      <label className="block text-sm">Protocol version / section / page<input className={inp} value={draft.source_ref} onChange={e=>changeDraft({source_ref:e.target.value})} maxLength={200} required={allowSave}/></label>
      {mode==='pdf'&&<label className="flex gap-2 text-sm"><input type="checkbox" checked={merge} onChange={e=>setMerge(e.target.checked)}/> Append individual PDF suggestions to this form instead of opening another draft</label>}
      <details><summary className="cursor-pointer text-sm font-semibold">Add several fields from text</summary><textarea className={inp+' mt-2'} rows={4} value={excerpt} onChange={e=>setExcerpt(e.target.value)} placeholder={'Systolic BP | number\nVisit date | date\nEvent status | select | Yes; No'}/><button type="button" className={button} onClick={()=>{const proposed=draftFromExcerpt(excerpt);if(proposed.length){add(proposed);setExcerpt('');if(proposed.length!==excerpt.split(/\r?\n/).filter(s=>s.trim()).length)setMsg('Some lines were not recognized. Review the imported fields.')}else setMsg('No supported field specifications found.')}}>Append fields from text</button></details>
      {fields.map((f,i)=><div key={i} className="border rounded-xl p-3 space-y-2"><div className="flex justify-between items-center"><b className="text-xs text-slate-600">Field {i+1}</b><div className="flex gap-2"><button type="button" title="Move field up" aria-label="Move field up" className="p-1 disabled:opacity-30" disabled={!i} onClick={()=>update(moveField(fields,i,i-1))}><ArrowUp size={16}/></button><button type="button" title="Move field down" aria-label="Move field down" className="p-1 disabled:opacity-30" disabled={i===fields.length-1} onClick={()=>update(moveField(fields,i,i+1))}><ArrowDown size={16}/></button><button type="button" title="Delete field" className="flex gap-1 items-center text-xs text-rose-700" onClick={()=>{if(!f.label||confirm('Delete this unsaved field?'))update(fields.filter((_,j)=>j!==i))}}><Trash2 size={15}/> Delete field</button></div></div><div className="grid md:grid-cols-3 gap-2"><label className="text-sm">Field label<input aria-label="Field label" className={inp} maxLength={120} required value={f.label} onChange={e=>change(i,'label',e.target.value)}/></label><label className="text-sm">Field key<input aria-label="Field key" className={inp} maxLength={40} required value={f.key} onChange={e=>change(i,'key',e.target.value)}/></label><label className="text-sm">Field type<select aria-label="Field type" className={inp} value={f.type} onChange={e=>change(i,'type',e.target.value)}>{['text','number','date','select'].map(t=><option key={t}>{t}</option>)}</select></label></div>{f.type==='select'&&<label className="block text-sm">Answer choices<input className={inp} placeholder="Yes; No; Unknown" value={(f.options||[]).join(';')} onChange={e=>change(i,'options',e.target.value.split(';'))}/></label>}<label className="block text-xs text-slate-600">Source evidence<input className={inp} value={f.source} onChange={e=>change(i,'source',e.target.value)} maxLength={4000} placeholder="Protocol page and supporting text"/></label><label className="text-xs flex items-center gap-2"><input type="checkbox" checked={f.required} onChange={e=>change(i,'required',e.target.checked)}/> Required by reviewed protocol</label></div>)}
      <button type="button" disabled={fields.length>=50} className={button} onClick={()=>add([blankField()])}><Plus size={16}/> Add field</button>
      {problem&&<p className="text-sm text-amber-800">{problem}</p>}{allowSave&&meta&&<p className="text-sm text-amber-800">{meta}</p>}
      {allowSave&&<label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I verified fields, visit schedule and required criteria against the approved protocol.</label>}
      <div className="flex flex-wrap gap-2">{allowSave&&<button type="submit" disabled={!!problem||!!meta||!confirmed||busy} className={accent}>{busy?'Saving…':'Save CRF draft to study'}</button>}<button type="button" disabled={!!problem||busy} onClick={()=>download()} className={button}><Download size={15}/> Download this CRF</button></div>
     </form>}
    </div>}
   </div>}
  </fieldset>
  {msg&&<p role="status" className="bg-slate-50 rounded-lg p-3 text-sm">{msg}</p>}
 </section>
}
