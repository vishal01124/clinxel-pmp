import React,{useEffect,useMemo,useRef,useState} from 'react';
import {suggest} from '../lib/drafting';
import {protocolAnalysis,type ProtocolAnalysis} from '../lib/crfSuper';
import {planProtocol,type ProtocolCandidate} from '../lib/protocolPlanner';
import type {SuggestedField} from '../lib/advancedStudy';
type Scan={text:string;preview:string;confidence:number};
export default function ProtocolPdf({apply,generateLibrary,onAnalysis}:{apply:(fields:SuggestedField[],page:number,candidate?:ProtocolCandidate,filename?:string)=>void;generateLibrary?:(forms:ProtocolCandidate[],filename:string)=>void;onAnalysis?:(analysis:ProtocolAnalysis|null)=>void}){
 const [pages,set]=useState<string[]>([]),[n,select]=useState(1),[text,edit]=useState(''),[busy,lock]=useState(false),[msg,status]=useState('');
 const [file,setFile]=useState<File|null>(null),[scans,setScans]=useState<Record<number,Scan>>({}),[checked,check]=useState(false);
 const [batch,setBatch]=useState<Record<number,string>>({});
 const plan=useMemo(()=>planProtocol(pages.map((p,i)=>scans[i+1]?.text??batch[i+1]??p),new Set([...Object.keys(batch),...Object.keys(scans)].map(Number))),[pages,scans,batch]);
 const analysis=useMemo(()=>file?protocolAnalysis(pages.map((p,i)=>scans[i+1]?.text??batch[i+1]??p),file.name,new Set([...Object.keys(batch),...Object.keys(scans)].map(Number))):null,[file,pages,scans,batch]);
 useEffect(()=>{onAnalysis?.(analysis)},[analysis,onAnalysis]);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>active.current?.abort(),[]);
 const scan=scans[n],source=scan?.text??batch[n]??pages[n-1]??'';
 async function load(file:File){
  set([]);setFile(null);setScans({});setBatch({});check(false);edit('');lock(true);status('Reading PDF locally…');
  try{
   if(file.size>20000000)throw Error('Choose a PDF under 20 MB.');
   const pdf=await import('pdfjs-dist');
   pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
   const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false});
   try{
    const doc=await task.promise,rows:string[]=[];
    if(doc.numPages>300)throw Error('Split this document into sections of up to 300 pages.');
    for(let i=1;i<=doc.numPages;i++){
     const page=await doc.getPage(i),content=await page.getTextContent();
     rows.push(content.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('').trim());page.cleanup()
    }
    set(rows);setFile(file);select(1);edit(rows[0]);generateLibrary?.(planProtocol(rows).forms,file.name);status('PDF read. Suggested CRFs are ready below. Read any scanned pages with OCR for additional coverage.')
   }finally{await task.destroy()}
  }catch(e){status((e as Error).message)}finally{lock(false)}
 }
 async function read(){
  if(!file||busy)return;
  const controller=new AbortController();active.current=controller;lock(true);check(false);status('Preparing OCR…');
  try{
   const {readScannedPage}=await import('../lib/protocolOcr');
   const result=await readScannedPage(file,n,status,controller.signal);
   setScans(old=>({...old,[n]:result}));edit(result.text);status('OCR complete. Compare recognized text with the page image before using it.');
  }catch(e){status(controller.signal.aborted?'OCR cancelled.':(e as Error).message)}finally{active.current=null;lock(false)}
 }
 async function readAll(){
  if(!file||busy||!plan.unreadable.length)return;
  const controller=new AbortController();active.current=controller;lock(true);
  let failed=0,done=0;
  const recognized:Record<number,string>={...batch};
  try{
   const {readScannedPage}=await import('../lib/protocolOcr');
   for(const page of plan.unreadable){
    controller.signal.throwIfAborted();
    try{
     const result=await readScannedPage(file,page,m=>status('OCR page '+page+' / '+pages.length+' · '+m),controller.signal);
     recognized[page]=result.text;setBatch(old=>({...old,[page]:result.text}));done++;
    }catch(e){if(controller.signal.aborted)throw e;failed++;}
   }
   if(done)generateLibrary?.(planProtocol(pages.map((p,i)=>scans[i+1]?.text??recognized[i+1]??p),new Set([...Object.keys(scans),...Object.keys(recognized)].map(Number))).forms,file.name);
   status('OCR finished: '+done+' page(s) read, '+failed+' unreadable. Verify OCR evidence against the original PDF.');
  }catch(e){status(controller.signal.aborted?'OCR cancelled. Completed pages are retained.':(e as Error).message)}
  finally{active.current=null;lock(false)}
 }
 async function run(){
  if(busy||!text.trim()||((scan||batch[n])&&!checked))return;
  lock(true);
  try{const fields=await suggest(text,n,status);apply(fields,n,undefined,file?.name);status(fields.length+' source-matched suggestions. Review for omissions and verify each type.')}
  catch(e){status((e as Error).message)}finally{lock(false)}
 }
 return <section className="rounded-xl border bg-slate-50 p-4 space-y-3 text-sm"><h3 className="font-bold">Upload protocol PDF</h3>
 <p>Choose your protocol PDF (no patient information). Suggested forms are created automatically and appear in Your CRFs below.</p>
 <fieldset disabled={busy} className="space-y-3">
 <label className="flex flex-wrap items-center gap-3 rounded-xl bg-white border-2 border-dashed border-teal-300 p-4 cursor-pointer">
 <span className="inline-flex items-center rounded-lg bg-teal-700 px-4 py-2.5 text-white font-semibold">{file?'Replace protocol PDF':'Upload protocol PDF'}</span>
 <span className="text-slate-600 min-w-0 break-all">{file?file.name:'PDF up to 20 MB · suggestions generated after upload'}</span>
 <input aria-label="Upload protocol PDF" className="sr-only" type="file" accept="application/pdf,.pdf" onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value=''}}/></label>
 {pages.length>0&&<>
 <div className="bg-white rounded-xl border p-4 space-y-3">
 <div className="flex flex-wrap justify-between gap-2"><h4 className="font-bold text-teal-900">Protocol analysis</h4><span>{plan.readable}/{pages.length} pages read · {plan.forms.length} candidate forms</span></div>
 <p className="text-slate-600">Check the generated forms below. Open Visit schedule and Protocol coverage to review extracted visit phrases, objectives, eligibility and endpoints. A text match is not approval.</p>
 {plan.unreadable.length>0&&<div className="bg-amber-50 border border-amber-200 p-3 rounded-lg space-y-2"><p>{plan.unreadable.length} page(s) have no readable text. English OCR can read these locally; this may take time.</p><button type="button" className="bg-teal-700 text-white rounded-lg px-3 py-2" onClick={readAll}>Read all scanned pages &amp; update suggestions</button></div>}
 {Object.keys(batch).length>0&&<p className="text-amber-800">OCR matches are unverified. Open the original PDF or use page OCR below to check source images.</p>}
 {!plan.forms.length&&<p>No supported field phrases found yet. Try OCR, optional AI or manual specifications.</p>}
 {generateLibrary&&plan.forms.length>0&&<button type="button" className="border border-teal-600 text-teal-800 font-semibold rounded-lg px-3 py-2" onClick={()=>generateLibrary(plan.forms,file?.name||'Protocol PDF')}>Add all suggested CRFs to draft library</button>}
 <details><summary className="cursor-pointer font-semibold text-teal-800">Show source evidence and individual suggestions</summary><div className="grid lg:grid-cols-2 gap-3 mt-3">{plan.forms.map(form=><article key={form.code} className="border rounded-xl p-3 space-y-2">
 <div className="flex justify-between items-start gap-2"><h5 className="font-semibold">{form.title}</h5><span className="text-xs whitespace-nowrap">{form.fields.length} fields</span></div>
 <p className="text-xs text-slate-500">Evidence pages: {form.pages.join(', ')} · Visit assignment required</p>
 <details><summary className="cursor-pointer text-teal-800">Review matched fields and sources</summary><ul className="space-y-2 mt-2">{form.fields.map(f=><li key={f.key}><strong>{f.label}</strong><p className="text-xs text-slate-600">{f.source}</p></li>)}</ul></details>
 <button type="button" className="bg-teal-700 text-white rounded-lg px-3 py-2" onClick={()=>apply(form.fields,form.pages[0],form,file?.name)}>Generate / edit CRF draft</button>
 </article>)}</div></details></div>
 <details><summary className="cursor-pointer font-semibold">Optional: inspect a PDF page, OCR or use on-device AI</summary><div className="space-y-3 pt-3"><label className="block">Page <select className="border p-2 rounded-lg" value={n} onChange={e=>{const next=Number(e.target.value);select(next);edit(scans[next]?.text??batch[next]??pages[next-1]);check(false);status('')}}>{pages.map((p,i)=><option key={i} value={i+1}>{i+1} / {pages.length} · {(scans[i+1]||batch[i+1])?'OCR ready':p.slice(0,55)||'Scanned / no text'}</option>)}</select></label>
 <button type="button" className="border border-teal-600 rounded-lg px-4 py-2 font-semibold text-teal-800" onClick={read}>{scan?'Read page again with OCR':'Read page with OCR'}</button>
 {batch[n]&&!scan&&<p className="text-amber-800">Read this page with OCR again to view and verify its source image before copying or using page AI.</p>}
 {scan&&<><details open><summary className="font-semibold">Source page image · OCR confidence {scan.confidence}% (estimate)</summary><img className="w-full max-h-[520px] object-contain bg-white mt-2" src={scan.preview} alt={'Scanned protocol page '+n}/></details><label className="flex gap-2 text-amber-900"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/> I compared the OCR text with the source page and checked relevant fields, numbers and units.</label></>}
 {source?<><textarea aria-label="PDF text" className="border w-full rounded-lg p-2" rows={8} readOnly value={source} onSelect={e=>{const t=e.currentTarget;edit(t.value.slice(t.selectionStart,t.selectionEnd).trim()||t.value)}}/>
 <div className="flex flex-wrap gap-2"><button type="button" className="border rounded-lg px-4 py-2" disabled={!!(scan||batch[n])&&!checked} onClick={async()=>{try{await navigator.clipboard.writeText(source);status('Text copied. Paste relevant verified field specifications into the manual editor below.')}catch{status('Unable to copy automatically. Select and copy the text manually.')}}}>Copy text</button>
 <button type="button" disabled={!!(scan||batch[n])&&!checked} className="bg-teal-700 text-white disabled:opacity-40 px-4 py-2 rounded-lg" onClick={run}>Generate AI fields · {text.length} characters</button></div></>:<p>Scanned page detected. Read with OCR to extract text.</p>}</div></details></>}
 </fieldset>
 {busy&&active.current&&<button type="button" className="border rounded-lg px-4 py-2" onClick={()=>active.current?.abort()}>Cancel OCR</button>}
 <p role="status">{msg}</p></section>
}
