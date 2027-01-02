import {ocrScale} from './protocolOcr';
export async function inspectPdf(file:File,signal:AbortSignal){
 if(file.size>20000000)throw Error('Choose a PDF under 20 MB.');
 const pdf=await import('pdfjs-dist');
 pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
 signal.throwIfAborted();
 const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false});
 const cancel=()=>{void task.destroy().catch(()=>{})};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  const doc=await task.promise;
  if(doc.numPages>300)throw Error('Split the PDF into documents of at most 300 pages.');
  const pages:string[]=[];let total=0;
  for(let i=1;i<=doc.numPages;i++){
   signal.throwIfAborted();const p=await doc.getPage(i);const t=await p.getTextContent();
   const value=t.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('').trim();
   total+=value.length;if(total>2000000)throw Error('Document text too large. Split into smaller PDFs.');
   pages.push(value);p.cleanup();
  }
  return pages;
 }finally{signal.removeEventListener('abort',cancel);await task.destroy().catch(()=>{})}
}
export async function readImage(file:File,progress:(s:string)=>void,signal:AbortSignal){
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10000000)throw Error('Choose a PNG, JPEG or WebP image under 10 MB.');
 const bitmap=await createImageBitmap(file);
 let worker:Awaited<ReturnType<typeof import('tesseract.js').createWorker>>|undefined;
 const canvas=document.createElement('canvas');
 const cancel=()=>{if(worker)void worker.terminate().catch(()=>{})};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  signal.throwIfAborted();
  const scale=Math.min(1,ocrScale(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.floor(bitmap.width*scale));canvas.height=Math.max(1,Math.floor(bitmap.height*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const {createWorker}=await import('tesseract.js');
  const base=new URL(import.meta.env.BASE_URL+'ocr/',window.location.origin).href;
  progress('Loading English OCR model…');
  worker=await createWorker('eng',1,{workerPath:base+'worker.min.js',corePath:base,langPath:base,workerBlobURL:false,cacheMethod:'none',logger:m=>{if(!signal.aborted)progress(m.status+' · '+Math.round(m.progress*100)+'%')}});
  signal.throwIfAborted();
  let abort=()=>{};
  const cancelled=new Promise<never>((_,reject)=>{abort=()=>reject(new DOMException('Cancelled','AbortError'));signal.addEventListener('abort',abort,{once:true})});
  const result=await Promise.race([worker.recognize(canvas),cancelled]).finally(()=>signal.removeEventListener('abort',abort));
  signal.throwIfAborted();
  const text=result.data.text.trim();if(!text)throw Error('No text recognized. Try a clearer image.');
  return {text,preview:canvas.toDataURL('image/jpeg',.8),confidence:Math.round(result.data.confidence)};
 }finally{signal.removeEventListener('abort',cancel);await worker?.terminate().catch(()=>{});bitmap.close();canvas.width=0;canvas.height=0}
}
