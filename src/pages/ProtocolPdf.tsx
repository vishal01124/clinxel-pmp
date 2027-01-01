import React,{useState} from 'react';
import {suggest} from '../lib/drafting';
import type {SuggestedField} from '../lib/advancedStudy';
export default function ProtocolPdf({apply}:{apply:(fields:SuggestedField[],page:number)=>void}){
 const [pages,set]=useState<string[]>([]),[n,select]=useState(1),[text,edit]=useState(''),[busy,lock]=useState(false),[msg,status]=useState('');
 async function load(file:File){
  set([]);edit('');lock(true);status('Reading PDF locally…');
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
    set(rows);select(1);edit(rows[0]);status('')
   }finally{await task.destroy()}
  }catch(e){status((e as Error).message)}finally{lock(false)}
 }
 async function run(){
  lock(true);
  try{const fields=await suggest(text,n,status);apply(fields,n);status(fields.length+' source-matched suggestions. Review for omissions and verify each type.')}
  catch(e){status((e as Error).message)}finally{lock(false)}
 }
 return <fieldset disabled={busy} className="rounded-xl border bg-slate-50 p-4 space-y-3 text-sm"><legend className="font-bold">Protocol PDF · on-device AI</legend>
 <p>Use a text PDF without patient information. Review one page or select an exact excerpt. On supported browsers the local model may need a download.</p>
 <input aria-label="Protocol PDF" className="max-w-full" type="file" accept="application/pdf" onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value=''}}/>
 {pages.length>0&&<><label className="block">Page <select className="border p-2 rounded-lg" value={n} onChange={e=>{const next=Number(e.target.value);select(next);edit(pages[next-1]);status('')}}>{pages.map((p,i)=><option key={i} value={i+1}>{i+1} / {pages.length} · {p.slice(0,55)||'No text'}</option>)}</select></label>
 {pages[n-1]?<><textarea aria-label="PDF text" className="border w-full rounded-lg p-2" rows={6} readOnly value={pages[n-1]} onSelect={e=>{const t=e.currentTarget;edit(t.value.slice(t.selectionStart,t.selectionEnd).trim()||t.value)}}/>
 <button type="button" className="bg-teal-700 text-white px-4 py-2 rounded-lg" onClick={run}>Generate AI fields · {text.length} characters</button></>:<p>No extractable text. OCR is required for scans.</p>}</>}
 <p role="status">{msg}</p></fieldset>
}
