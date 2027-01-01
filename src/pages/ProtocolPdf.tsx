import React,{useEffect,useRef,useState} from 'react';
import {suggest} from '../lib/drafting';
import type {SuggestedField} from '../lib/advancedStudy';
type Scan={text:string;preview:string;confidence:number};
export default function ProtocolPdf({apply}:{apply:(fields:SuggestedField[],page:number)=>void}){
 const [pages,set]=useState<string[]>([]),[n,select]=useState(1),[text,edit]=useState(''),[busy,lock]=useState(false),[msg,status]=useState('');
 const [file,setFile]=useState<File|null>(null),[scans,setScans]=useState<Record<number,Scan>>({}),[checked,check]=useState(false);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>active.current?.abort(),[]);
 const scan=scans[n],source=scan?.text??pages[n-1]??'';
 async function load(file:File){
  set([]);setFile(null);setScans({});check(false);edit('');lock(true);status('Reading PDF locally…');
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
    set(rows);setFile(file);select(1);edit(rows[0]);status(rows[0]?'':'Scanned page detected. Select Read page with OCR.')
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
 async function run(){
  if(busy||!text.trim()||(scan&&!checked))return;
  lock(true);
  try{const fields=await suggest(text,n,status);apply(fields,n);status(fields.length+' source-matched suggestions. Review for omissions and verify each type.')}
  catch(e){status((e as Error).message)}finally{lock(false)}
 }
 return <section className="rounded-xl border bg-slate-50 p-4 space-y-3 text-sm"><h3 className="font-bold">Protocol PDF · OCR and on-device AI</h3>
 <p>Upload a protocol PDF without patient information. English OCR runs locally, including on devices without Gemini Nano. AI field generation still requires a supported browser.</p>
 <fieldset disabled={busy} className="space-y-3">
 <input aria-label="Protocol PDF" className="max-w-full" type="file" accept="application/pdf" onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value=''}}/>
 {pages.length>0&&<><label className="block">Page <select className="border p-2 rounded-lg" value={n} onChange={e=>{const next=Number(e.target.value);select(next);edit(scans[next]?.text??pages[next-1]);check(false);status('')}}>{pages.map((p,i)=><option key={i} value={i+1}>{i+1} / {pages.length} · {scans[i+1]?'OCR ready':p.slice(0,55)||'Scanned / no text'}</option>)}</select></label>
 <button type="button" className="border border-teal-600 rounded-lg px-4 py-2 font-semibold text-teal-800" onClick={read}>{scan?'Read page again with OCR':'Read page with OCR'}</button>
 {scan&&<><details open><summary className="font-semibold">Source page image · OCR confidence {scan.confidence}% (estimate)</summary><img className="w-full max-h-[520px] object-contain bg-white mt-2" src={scan.preview} alt={'Scanned protocol page '+n}/></details><label className="flex gap-2 text-amber-900"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/> I compared the OCR text with the source page and checked relevant fields, numbers and units.</label></>}
 {source?<><textarea aria-label="PDF text" className="border w-full rounded-lg p-2" rows={8} readOnly value={source} onSelect={e=>{const t=e.currentTarget;edit(t.value.slice(t.selectionStart,t.selectionEnd).trim()||t.value)}}/>
 <div className="flex flex-wrap gap-2"><button type="button" className="border rounded-lg px-4 py-2" disabled={!!scan&&!checked} onClick={async()=>{try{await navigator.clipboard.writeText(source);status('Text copied. Paste relevant verified field specifications into the manual editor below.')}catch{status('Unable to copy automatically. Select and copy the text manually.')}}}>Copy text</button>
 <button type="button" disabled={!!scan&&!checked} className="bg-teal-700 text-white disabled:opacity-40 px-4 py-2 rounded-lg" onClick={run}>Generate AI fields · {text.length} characters</button></div></>:<p>Scanned page detected. Read with OCR to extract text.</p>}</>}
 </fieldset>
 {busy&&active.current&&<button type="button" className="border rounded-lg px-4 py-2" onClick={()=>active.current?.abort()}>Cancel OCR</button>}
 <p role="status">{msg}</p></section>
}
