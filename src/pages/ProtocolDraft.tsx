import CrfQualityTools from './CrfQualityTools';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {FileUp,Plus,ClipboardList,Copy,Trash2,Eye,Download,Wand2,CheckCircle2,ChevronRight,Undo2,Redo2,CalendarDays,Layers,History,FileCheck2} from 'lucide-react';
import GuidedCrfBuilder from '../components/GuidedCrfBuilder';
import {CrfQuestionEditor} from '../components/CrfQuestionEditor';
import {CrfPreview} from '../components/SmartCrfInput';
import {simpleQuestion} from '../lib/guidedCrf';
import type {SmartFieldType} from '../../server/services/smartCrf';
import {appendFields,candidateDraft,draftLibrary,crfDictionaryRows,fieldProblem,readDraftLibrary,readPortableCrfDraft,easyKey,type PortableCrfDraft} from '../lib/crfEditor';
import {FieldPalette,TemplatePanel,VisitPanel,CoveragePanel,VersionPanel,DraftAssistant,palette} from '../components/CrfStudioTools';
import {fromSavedForm,templateDraft,versionCopy,scheduleDrafts,nextFormCode,type ProtocolAnalysis,type VisitOption} from '../lib/crfSuper';
import {downloadWord,printBlank} from '../lib/crfExports';
import ProtocolPdf from './ProtocolPdf';
import {DemoBuilderPanel} from './DemoEdc';
import {moveField} from '../lib/phaseTwo';
import {draftFromExcerpt,type SuggestedField} from '../lib/advancedStudy';
import type {ProtocolCandidate} from '../lib/protocolPlanner';
import {apiFetch,exportToCsv} from '../lib/api';
const inp='w-full border rounded-lg p-2 text-sm bg-white';
const button='inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-40 disabled:cursor-not-allowed';
const accent=button+' !bg-teal-700 !text-white !border-teal-700';
type LocalDraft={id:number;draft:PortableCrfDraft;origin?:string;modified?:boolean};
const blankDraft=():PortableCrfDraft=>({format:'vilokzent-crf-draft-v1',code:'',visit_code:'',visit_day:'',title:'',source_ref:'',fields:[]});
const blankField=():SuggestedField=>({key:'field',label:'',type:'text',required:false,source:''});
function metadataProblem(d:PortableCrfDraft){
 if(!/^[A-Za-z0-9_-]{1,50}$/.test(d.code)||!/^[A-Za-z0-9_-]{1,50}$/.test(d.visit_code))return 'Enter a valid form code and visit code (letters, numbers, hyphens or underscores).';
 if(!d.title.trim()||!d.source_ref.trim()||d.source_ref.startsWith('Study outline (draft):'))return 'Enter the approved protocol reference before saving.';
 if(d.visit_day.trim()&&(!Number.isInteger(Number(d.visit_day))||Number(d.visit_day)<-3650||Number(d.visit_day)>36500))return 'Enter a valid protocol visit day or leave it blank.';
 return '';
}
export default function ProtocolDraft({sid,refresh,saveUnavailable,onDirtyChange,studyTitle,studyReference,savedForms=[]}:{sid?:string;refresh?:()=>Promise<void>;saveUnavailable?:string;onDirtyChange?:(dirty:boolean)=>void;studyTitle?:string;studyReference?:string;savedForms?:any[]}){
 const [mode,setMode]=useState<'manual'|'pdf'|'guided'|null>(null),[library,setLibraryState]=useState<LocalDraft[]>([]),[selected,setSelected]=useState<number|null>(null),[excerpt,setExcerpt]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[preview,setPreview]=useState(false),[merge,setMerge]=useState(false);
 const [expanded,setExpanded]=useState<number|null>(null),[question,setQuestion]=useState(''),[questionType,setQuestionType]=useState<SmartFieldType>('text'),[reviewRef,setReviewRef]=useState('');
 const [tool,setTool]=useState<'design'|'templates'|'schedule'|'coverage'|'versions'|'demo'|'quality'>('design'),[analysis,setAnalysis]=useState<ProtocolAnalysis|null>(null),[checkpoints,setCheckpoints]=useState<{id:number;name:string;date:string;draft:PortableCrfDraft}[]>([]),[annotated,setAnnotated]=useState(false),[copied,setCopied]=useState<SuggestedField|null>(null);
 const history=useRef<{past:LocalDraft[][];future:LocalDraft[][]}>({past:[],future:[]}),drag=useRef<number|null>(null);
 const live=useRef(library);live.current=library;
 const saved=useMemo(()=>savedForms.flatMap(f=>{try{return [fromSavedForm(f)]}catch{return []}}),[savedForms]);
 const codes=()=>[...live.current.map(r=>r.draft.code),...saved.map(f=>f.code)];
 function setLibrary(value:LocalDraft[]|((old:LocalDraft[])=>LocalDraft[])){
  const old=live.current,next=typeof value==='function'?value(old):value;
  if(JSON.stringify(next)===JSON.stringify(old))return;
  history.current={past:[...history.current.past.slice(-39),old],future:[]};live.current=next;setLibraryState(next);setConfirmed(false);
 }
 function historyMove(redo:boolean){
  const h=history.current,from=redo?h.future:h.past,to=redo?h.past:h.future;if(!from.length)return;
  const next=from.pop()!;to.push(live.current);live.current=next;setLibraryState(next);if(!next.some(x=>x.id===selected))select(next[0]?.id??null);else{setConfirmed(false);setPreview(false);setExpanded(null);}setMsg(redo?'Redid draft edit.':'Undid draft edit.');
 }

 const serial=useRef(0),current=library.find(x=>x.id===selected),draft=current?.draft,fields=draft?.fields||[],problem=fieldProblem(fields),meta=draft?metadataProblem(draft):'';
 const allowSave=Boolean(sid&&refresh&&!saveUnavailable);
 const hasUnsaved=library.length>0;
 useEffect(()=>{onDirtyChange?.(hasUnsaved);if(!hasUnsaved)return;const warning=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',warning);return()=>{window.removeEventListener('beforeunload',warning);onDirtyChange?.(false)}},[hasUnsaved,onDirtyChange]);
 const focusEditor=()=>requestAnimationFrame(()=>document.getElementById('protocol-draft-editor')?.scrollIntoView({block:'start'}));
 const select=(id:number|null,scroll=false)=>{setSelected(id);setConfirmed(false);setPreview(false);setExcerpt('');setMerge(false);setExpanded(null);setReviewRef('');setQuestion('');if(scroll)focusEditor()};
 const changeDraft=(patch:Partial<PortableCrfDraft>)=>{setLibrary(old=>old.map(x=>x.id===selected?{...x,modified:true,draft:{...x.draft,...patch}}:x));setConfirmed(false)};
 const update=(next:SuggestedField[])=>{changeDraft({fields:next});setPreview(false);setMsg('')};
 function newDraft(d=blankDraft(),origin?:string){
  if(library.length>=50){setMsg('Maximum 50 unsaved drafts. Save or remove a form first.');return}
  const id=++serial.current;if(d.code&&codes().some(c=>c.toUpperCase()===d.code.toUpperCase()))d={...d,code:nextFormCode(d.code,codes())};setLibrary(old=>[...old,{id,draft:d,origin}]);select(id,true);setTool('design');
 }
 function manual(){setMode('manual');newDraft({...blankDraft(),title:'New CRF',code:easyKey('new_crf',library.map(x=>({key:x.draft.code.toLowerCase()}))).toUpperCase(),source_ref:studyReference||''});setMsg('Name your form, choose when it is collected, and add your first question.');}
 function startGuided(drafts:PortableCrfDraft[]){
  if(live.current.length+drafts.length>50){setMsg('The draft library supports up to 50 forms. Save or remove existing drafts first.');return;}
  const used=codes().map(key=>({key:key.toLowerCase()}));
  const generated=drafts.map(d=>{const code=easyKey(d.code,used).toUpperCase();used.push({key:code.toLowerCase()});return {id:++serial.current,draft:{...d,code}}});
  setLibrary(old=>[...old,...generated]);select(generated[0].id,true);setTool('design');setMode('manual');setMsg(generated.length+' starter CRFs ready. Check each form, edit questions and confirm the protocol visit before saving.');
 }
 function addQuestion(){
  if(!draft||!question.trim()||fields.length>=50)return;
  const f=simpleQuestion(question.trim().slice(0,120),questionType,fields);
  add([f]);setExpanded(fields.length);setQuestion('');
 }
 function quickAdd(type:SmartFieldType,label:string){
  const item=simpleQuestion(label,type,fields);
  if(type==='bsa'){item.height_key='';item.weight_key='';item.unit='m²';item.formula_ref='';}
  if(type==='score'){item.score_keys=[];item.formula_ref='';}
  if(!draft){newDraft({...blankDraft(),code:nextFormCode('NEW_CRF',codes()),title:'New CRF',source_ref:studyReference||'',fields:[item]});setExpanded(0);return;}
  add([item]);setExpanded(fields.length);
 }
 function copyField(i:number){const f=fields[i];setCopied(JSON.parse(JSON.stringify(f)));setMsg('Question copied. Choose a form and click Paste question.');}
 function pasteField(){if(copied){add([copied]);setExpanded(fields.length);setMsg('Question pasted. Confirm its rules and dependencies in the destination form.');}}
 function checkpoint(){if(!draft||problem){setMsg(problem||'Create a valid draft first.');return;}setCheckpoints(old=>[...old.slice(-19),{id:++serial.current,name:draft.title+' · '+draft.code,date:new Date().toLocaleString(),draft:JSON.parse(JSON.stringify(draft))}]);setMsg('Session checkpoint created. Export JSON to keep it permanently.');}
 function revision(d:PortableCrfDraft){newDraft(versionCopy(d,codes()));setMsg('New version created as an unsaved copy. Enter amended protocol reference and obtain fresh review. Original unchanged.');}
 function applyVisits(mapping:Record<number,VisitOption[]>){
  const current=live.current,used=codes(),next:LocalDraft[]=[];
  for(const x of current){const selectedVisits=mapping[x.id];if(!selectedVisits){next.push(x);continue;}
   const forms=scheduleDrafts(x.draft,selectedVisits,used);
   for(let i=0;i<forms.length;i++){const d=forms[i];used.push(d.code);next.push(i===0?{...x,draft:d,modified:true}:{id:++serial.current,draft:d,modified:true});}
  }
  if(next.length>50){setMsg('Visit assignments would exceed 50 unsaved forms. Split into smaller libraries.');return;}
  if(!confirm('Apply these visit assignments to unsaved drafts only? Additional visit copies will be created.'))return;
  setLibrary(next);setTool('design');setMsg('Visit assignments applied. Check each form against the approved study schedule before saving.');
 }
 function exportOne(d:PortableCrfDraft){try{const value=readPortableCrfDraft(JSON.stringify(d));const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=d.code.replace(/[^A-Za-z0-9_-]/g,'_')+'-checkpoint.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){setMsg((e as Error).message)}}
 function exportBlank(word:boolean){try{const items=library.map(x=>readPortableCrfDraft(JSON.stringify(x.draft)));if(!items.length)throw Error('Create at least one valid draft.');word?downloadWord(items,annotated):printBlank(items,annotated);}catch(e){setMsg((e as Error).message)}}
 function add(next:SuggestedField[],scroll=false){try{update(appendFields(fields,next));if(scroll)focusEditor()}catch(e){setMsg((e as Error).message)}}
 function generateLibrary(forms:ProtocolCandidate[],filename:string){
  if(!forms.length){setMsg('No readable field suggestions found yet. Try OCR or design a form manually.');return}
  const latest=live.current,byOrigin=new Map(latest.map(x=>[x.origin,x])),created:LocalDraft[]=[],changed=new Map<number,PortableCrfDraft>();
  let retained=0;
  for(const c of forms){
   const origin=filename+'::'+c.code,existing=byOrigin.get(origin),base=candidateDraft(c,filename),proposed={...base,code:existing?.draft.code||nextFormCode(base.code,[...codes(),...created.map(x=>x.draft.code)])};
   if(existing){if(existing.modified){retained++;continue}if(JSON.stringify(existing.draft)!==JSON.stringify(proposed))changed.set(existing.id,proposed);continue}
   if(latest.length+created.length>=50)break;
   created.push({id:++serial.current,draft:proposed,origin});
  }
  if(!created.length&&!changed.size){setMsg('Matching forms are already in the draft library or the library is full. Edited forms are preserved; append individual suggestions if needed.');return}
  setLibrary(old=>[...old.map(x=>changed.has(x.id)&&!x.modified?{...x,draft:changed.get(x.id)!}:x),...created]);
  if(created.length){select(created[0].id,true);setTool('design');}else setConfirmed(false);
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
   const used=codes();const imported=items.map(d=>{const code=d.code&&used.every(c=>c.toUpperCase()!==d.code.toUpperCase())?d.code:nextFormCode(d.code||'IMPORTED_CRF',used);used.push(code);return {id:++serial.current,draft:{...d,code}}});setLibrary(old=>[...old,...imported]);select(imported[0].id,true);setMode('manual');setTool('design');setMsg(items.length+' CRF draft(s) imported. Review before saving.');
  }catch(e){setMsg((e as Error).message)}
 }
 const change=(i:number,k:string,v:unknown)=>update(fields.map((f,j)=>j===i?{...f,[k]:v}:f));
 async function save(e:React.FormEvent){
  e.preventDefault();if(!allowSave||!current||!draft||problem||meta||busy||!confirmed||!reviewRef.trim())return;
  setBusy(true);setMsg('');
  try{
   await apiFetch('/platform/studies/'+sid+'/forms',{method:'POST',body:JSON.stringify({code:draft.code,visit_code:draft.visit_code,visit_day:draft.visit_day,title:draft.title,source_ref:draft.source_ref,fields:draft.fields,smart_version:1,investigator_review_ref:reviewRef,...(draft.previous_code&&saved.some(f=>f.code.toUpperCase()===draft.previous_code!.toUpperCase())?{previous_code:draft.previous_code}:{})})});
   const remaining=library.filter(x=>x.id!==current.id);history.current={past:[],future:[]};live.current=remaining;setLibraryState(remaining);select(remaining[0]?.id??null);setMsg('CRF draft saved to study. Independent QA review and sponsor publication required.');
   try{await refresh?.()}catch{setMsg('CRF draft saved. Refresh the library to see it.')}
  }catch(e){setMsg((e as Error).message)}finally{setBusy(false)}
 }
 return <section className="rounded-2xl border bg-white p-4 sm:p-5 space-y-4">
  <div><h2 className="font-bold text-xl">CRF Studio</h2><p className="text-sm text-slate-600 mt-1">Build case report forms without writing code.</p></div>
  {!allowSave&&<details className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 p-3 text-sm"><summary className="cursor-pointer font-medium">Design &amp; download mode — select a Draft study to save</summary><p className="mt-2">{saveUnavailable||'Select a Draft study in the multi-study platform to save.'} Download the draft library and import it into that study. Existing forms are unaffected.</p></details>}
  <fieldset disabled={busy} className="space-y-4 min-w-0">
   <div className="flex flex-wrap items-center gap-2 border-b pb-3">{([{id:'design',label:'Designer',icon:ClipboardList},{id:'templates',label:'Clinical templates',icon:Layers},{id:'schedule',label:'Visit schedule',icon:CalendarDays},{id:'coverage',label:'Protocol coverage',icon:FileCheck2},{id:'versions',label:'Versions & reuse',icon:History},{id:'demo',label:'Demo EDC Builder',icon:Eye},{id:'quality',label:'Quality & amendment tests',icon:FileCheck2}] as const).map(t=><button type="button" key={t.id} onClick={()=>setTool(t.id)} className={tool===t.id?accent:button}><t.icon size={16}/>{t.label}</button>)}<div className="ml-auto flex gap-1"><button type="button" title="Undo draft edit" className={button} disabled={!history.current.past.length} onClick={()=>historyMove(false)}><Undo2 size={16}/> Undo</button><button type="button" title="Redo draft edit" className={button} disabled={!history.current.future.length} onClick={()=>historyMove(true)}><Redo2 size={16}/> Redo</button></div></div>
   {tool==='templates'&&<TemplatePanel hasForm={!!draft} append={f=>{add(f);setTool('design')}} create={t=>{newDraft(templateDraft(t,studyReference||'',codes()));setMode('manual')}}/>}
   {tool==='schedule'&&<VisitPanel rows={library} analysis={analysis} assign={applyVisits}/>}
   {tool==='coverage'&&<CoveragePanel analysis={analysis} drafts={[...saved,...library.map(x=>x.draft)]} addMissing={f=>{if(draft){add(f,true);setTool('design')}else{newDraft({...blankDraft(),code:nextFormCode('PROTOCOL_CRF',codes()),title:'Protocol field mapping',source_ref:studyReference||'',fields:f})}}}/>}
   {tool==='quality'&&<CrfQualityTools forms={[...new Map([...saved,...library.map(x=>x.draft)].map(d=>[d.code+" / "+d.visit_code,d])).values()]}/>}
   {tool==='demo'&&<DemoBuilderPanel forms={[...library.map(x=>x.draft),...saved]}/>}
   {tool==='versions'&&<VersionPanel draft={draft} saved={saved} history={checkpoints} create={revision} checkpoint={checkpoint} restore={d=>{newDraft({...d,code:nextFormCode(d.code+'_COPY',codes()),fields:JSON.parse(JSON.stringify(d.fields))});setMsg('Checkpoint copied into an editable draft.')}} download={exportOne}/>}
   <div hidden={tool!=='design'} className="space-y-4"><div className="grid md:grid-cols-3 gap-3">
    <button type="button" onClick={()=>setMode('guided')} className={'text-left flex gap-3 items-start rounded-xl border-2 p-4 hover:border-teal-500 '+(mode==='guided'?'border-teal-500 bg-teal-50':'border-teal-100 bg-white')}><span className="p-2 bg-teal-700 text-white rounded-lg"><Wand2 size={21}/></span><span><b className="block text-navy-900">Help me create a CRF</b><span className="block text-sm text-teal-700 mt-1 font-medium">Recommended for beginners</span><span className="block text-xs text-slate-600 mt-1">Enter study details and get editable CRF sections.</span></span></button>
    <button type="button" onClick={()=>setMode('pdf')} className={'text-left flex gap-3 items-start border rounded-xl p-4 hover:border-teal-500 '+(mode==='pdf'?'border-teal-500 bg-teal-50':'bg-white')}><span className="p-2 bg-teal-700 text-white rounded-lg"><FileUp size={21}/></span><span><b className="block text-navy-900">Generate from protocol PDF</b><span className="block text-xs text-slate-600 mt-1">Upload the approved protocol and review suggested questions.</span></span></button>
    <button type="button" onClick={manual} className="text-left flex gap-3 items-start border rounded-xl p-4 bg-white hover:border-teal-500"><span className="p-2 bg-slate-100 text-teal-700 rounded-lg"><Plus size={21}/></span><span><b className="block text-navy-900">Create manual CRF</b><span className="block text-xs text-slate-600 mt-1">Start blank and add questions, like a form builder.</span></span></button>
   </div>
   <div hidden={mode!=='guided'}>{mode!==null&&<GuidedCrfBuilder title={studyTitle} reference={studyReference} generate={startGuided}/>}</div>
   <div hidden={mode!=='pdf'}>{mode!==null&&<ProtocolPdf apply={applySuggestion} generateLibrary={generateLibrary} onAnalysis={setAnalysis}/>}</div>
   </div><div className="flex flex-wrap gap-2 items-center"><label className={button+' cursor-pointer'}>Import saved draft<input aria-label="Import CRF draft JSON" type="file" accept="application/json,.json" className="sr-only" onChange={e=>{const f=e.target.files?.[0];if(f)void importDraft(f);e.target.value=''}}/></label>{library.length>0&&<><button type="button" className={button} onClick={()=>download(true)}><Download size={16}/> Download all drafts</button><button type="button" className={button} disabled={!library.some(x=>x.draft.fields.length)} onClick={()=>exportToCsv('VILOKZENT-CRF-data-dictionary.csv',crfDictionaryRows(library.map(x=>x.draft)))}><Download size={16}/> Data dictionary (CSV)</button><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={annotated} onChange={e=>setAnnotated(e.target.checked)}/> Annotated CRF</label><button type="button" className={button} onClick={()=>exportBlank(true)}><Download size={15}/> Blank CRF (Word)</button><button type="button" className={button} onClick={()=>exportBlank(false)}><Download size={15}/> Print / PDF</button></>}</div>
   {msg&&<p role="status" className="bg-teal-50 border border-teal-100 rounded-lg p-3 text-sm text-teal-900">{msg}</p>}
   {tool==='design'&&library.length>0&&<div className="grid xl:grid-cols-[235px_minmax(0,1fr)] gap-4 scroll-mt-4" id="protocol-draft-editor">
    <aside className="border bg-slate-50 rounded-xl p-3 space-y-2 self-start"><h3 className="flex gap-2 items-center font-bold text-sm"><ClipboardList size={16}/> Your CRFs · {library.length}</h3><p className="text-xs text-slate-500">Select a form to review and customize.</p>
     {library.map((x,i)=><div key={x.id} className={'flex items-start rounded-lg border '+(x.id===selected?'bg-teal-50 border-teal-500':'bg-white')}><button type="button" aria-pressed={x.id===selected} className="flex-1 min-w-0 text-left p-3" onClick={()=>select(x.id)}><span className="block font-semibold text-sm break-words">{i+1}. {x.draft.title||'Untitled CRF'}</span><span className="text-xs text-slate-500">{x.draft.fields.length} questions · {x.draft.visit_code||'Choose visit'}</span></button><button type="button" title="Remove draft" aria-label={'Remove '+(x.draft.title||'untitled CRF')} className="p-2 text-rose-700" onClick={()=>remove(x.id)}><Trash2 size={15}/></button></div>)}
     <button type="button" className={button+' w-full'} onClick={manual}><Plus size={15}/> New blank form</button>
    </aside>
    {draft&&<div className="min-w-0 space-y-4">
     <div className="flex flex-wrap justify-between items-center gap-2"><div><h3 className="font-bold text-lg">Review your form</h3><p className="text-xs text-slate-500">{fields.length} questions · {fields.filter(f=>f.required).length} required{draft.previous_code?' · Version copy of '+draft.previous_code:''}</p></div><div className="flex gap-2"><button type="button" className={button} onClick={()=>newDraft({...draft,code:easyKey(draft.code+'_copy',library.map(x=>({key:x.draft.code.toLowerCase()}))).toUpperCase(),visit_code:'',visit_day:'',title:(draft.title+' (copy)').slice(0,120)})}><Copy size={15}/> Duplicate</button><button type="button" disabled={!fields.length} className={preview?accent:button} onClick={()=>setPreview(!preview)}><Eye size={15}/>{preview?'Edit questions':'Preview form'}</button></div></div>
     <div className="grid sm:grid-cols-2 gap-3 bg-slate-50 border rounded-xl p-3"><label className="text-sm font-medium">Form name<input aria-label="Form name" className={inp+' mt-1'} value={draft.title} maxLength={120} onChange={e=>changeDraft({title:e.target.value})} placeholder="e.g. Medical history"/></label><label className="text-sm font-medium">When is this form collected?<input aria-label="Visit code" list="crf-visit-options" className={inp+' mt-1'} value={draft.visit_code} maxLength={50} onChange={e=>changeDraft({visit_code:e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,'_')})} placeholder="Select or enter visit"/><datalist id="crf-visit-options">{['SCREENING','BASELINE','TREATMENT','FOLLOW_UP','COMPLETION','V0','V1','V2','V3'].map(v=><option key={v} value={v}/>)}</datalist></label>
     {draft.visit_code&&library.some(x=>!x.draft.visit_code)&&<button type="button" className="sm:col-span-2 text-xs text-left text-teal-800 underline" onClick={()=>{if(confirm('Assign '+draft.visit_code+' to all forms that have no visit? Verify each protocol visit before saving.'))setLibrary(old=>old.map(x=>x.draft.visit_code?x:{...x,modified:true,draft:{...x.draft,visit_code:draft.visit_code}}))}}>Use this visit for unassigned forms</button>}
     <details className="sm:col-span-2"><summary className="text-sm cursor-pointer text-slate-600">Form settings &amp; protocol source</summary><div className="grid sm:grid-cols-2 gap-2 mt-2"><label className="text-xs">Form code (automatic)<input className={inp} maxLength={50} value={draft.code} onChange={e=>changeDraft({code:e.target.value})}/></label><label className="text-xs">Protocol visit day (optional)<input className={inp} type="number" step="1" value={draft.visit_day} onChange={e=>changeDraft({visit_day:e.target.value})}/></label><label className="text-xs sm:col-span-2">Approved protocol version, section or page<input className={inp} maxLength={200} value={draft.source_ref} onChange={e=>changeDraft({source_ref:e.target.value})}/></label></div></details></div>
     {preview?<section className="rounded-xl border bg-slate-50 p-4 space-y-3"><h4 className="font-bold">{draft.title||'Untitled CRF'} · {draft.visit_code||'Visit pending'}</h4><CrfPreview key={current!.id} fields={fields}/></section>
      :<><FieldPalette add={quickAdd}/>{copied&&<button type="button" className={button} onClick={pasteField}><Copy size={15}/> Paste question</button>}<div className="space-y-2 min-h-[48px] rounded-xl" onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-vilokzent-field'))e.preventDefault()}} onDrop={e=>{const kind=e.dataTransfer.getData('application/x-vilokzent-field') as SmartFieldType;const p=palette.find(x=>x.type===kind);if(p){e.preventDefault();drag.current=null;quickAdd(p.type,p.label)}}}>{fields.map((f,i)=><CrfQuestionEditor key={current!.id+':'+i} fields={fields} index={i} open={expanded===i} onToggle={()=>setExpanded(expanded===i?null:i)} onChange={update} onDrag={()=>{drag.current=i}} onDrop={()=>{if(drag.current!==null){const from=drag.current;drag.current=null;update(moveField(fields,from,i));setExpanded(i)}}} onCopy={()=>copyField(i)} onMove={offset=>{update(moveField(fields,i,i+offset));setExpanded(i+offset)}} onRemove={()=>{if(!f.label||confirm('Remove this question from the draft?')){update(fields.filter((_,j)=>j!==i));setExpanded(null)}}}/>)}</div>
     <DraftAssistant key={current!.id} fields={fields} apply={update}/>
     <div className="rounded-xl border-2 border-dashed border-teal-200 bg-teal-50/40 p-3 space-y-2"><h4 className="font-semibold text-sm">Add a question</h4><div className="grid sm:grid-cols-[minmax(0,1fr)_180px_auto] gap-2"><input aria-label="New question" className={inp} placeholder="Type your question, e.g. Weight" maxLength={120} value={question} onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addQuestion()}}}/><select aria-label="New question answer type" className={inp} value={questionType} onChange={e=>setQuestionType(e.target.value as SmartFieldType)}>{([['text','Text / notes'],['number','Number'],['date','Date'],['select','Yes / No or choices'],['multiselect','Checkboxes'],['repeat','Repeating table'],['bmi','Calculated BMI'],['bsa','Calculated BSA'],['score','Component score sum']] as const).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select><button type="button" disabled={!question.trim()||fields.length>=50} className={accent} onClick={addQuestion}><Plus size={16}/> Add</button></div><p className="text-xs text-slate-500">Variable names are created automatically. Edit any question for answer options, rules and units.</p></div>
     <details className="border rounded-lg p-3"><summary className="cursor-pointer text-sm font-semibold">Add multiple questions from text</summary><textarea className={inp+' mt-2'} rows={4} value={excerpt} onChange={e=>setExcerpt(e.target.value)} placeholder={'Systolic BP | number\nVisit date | date\nEvent status | select | Yes; No'}/><button type="button" className={button} onClick={()=>{const proposed=draftFromExcerpt(excerpt);if(proposed.length){add(proposed);setExcerpt('');}else setMsg('No supported field specifications found.')}}>Add questions</button>{mode==='pdf'&&<label className="flex gap-2 text-sm mt-2"><input type="checkbox" checked={merge} onChange={e=>setMerge(e.target.checked)}/> Append individual PDF suggestions to this form</label>}</details></>}
     <div className="rounded-xl border border-slate-200 p-4 space-y-3"><div className="flex items-center gap-2 font-semibold"><CheckCircle2 size={18} className="text-teal-700"/> Finish &amp; review</div>
     {problem?<p className="text-sm text-amber-800">{problem}</p>:<p className="text-sm text-teal-800">Question definitions pass structural checks.</p>}
     {allowSave&&<><p className="text-xs text-slate-500">Verify all fields, conditional rules, required answers and visit assignments against the approved protocol with the investigator. No clinical thresholds or eligibility decisions are assumed.</p>{meta&&<p className="text-sm text-amber-800">{meta}</p>}<label className="block text-sm">Approved protocol reference<input className={inp+' mt-1'} value={draft.source_ref} maxLength={200} onChange={e=>changeDraft({source_ref:e.target.value})} placeholder="Protocol ID / version / section"/></label><label className="block text-sm">Investigator review record reference<input className={inp+' mt-1'} value={reviewRef} maxLength={200} onChange={e=>{setReviewRef(e.target.value);setConfirmed(false)}} placeholder="e.g. reviewed CRF sign-off record or meeting reference"/></label><label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I verified the form with the investigator against the approved protocol. Independent QA review and sponsor publication still required.</label></>}
     <div className="flex flex-wrap gap-2">{allowSave&&<button type="button" disabled={!!problem||!!meta||!confirmed||!reviewRef.trim()||busy} onClick={save} className={accent}>{busy?'Saving…':'Save draft & next form'}</button>}<button type="button" disabled={!!problem||busy} className={button} onClick={()=>download()}><Download size={15}/> Download this CRF</button>{library.findIndex(x=>x.id===selected)<library.length-1&&<button type="button" className={button} onClick={()=>select(library[library.findIndex(x=>x.id===selected)+1].id)}>Next form <ChevronRight size={16}/></button>}</div></div>
    </div>}
   </div>}
  </fieldset>
 </section>
}
