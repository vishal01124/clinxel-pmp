// Limit render resolution to keep memory use bounded on ordinary laptops.
export function ocrScale(width:number,height:number){
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw Error('Invalid PDF page dimensions.');
 return Math.min(3,3600/Math.max(width,height),Math.sqrt(9000000/(width*height)));
}
export async function readScannedPage(file:File,pageNumber:number,progress:(text:string)=>void,signal:AbortSignal){
 const pdf=await import('pdfjs-dist');
 pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
 const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false});
 let canvas:HTMLCanvasElement|null=null;
 let worker:Awaited<ReturnType<typeof import('tesseract.js').createWorker>>|undefined;
 const stop=()=>{if(worker)void worker.terminate().catch(()=>{})};
 signal.addEventListener('abort',stop,{once:true});
 try{
  const doc=await task.promise;
  signal.throwIfAborted();
  const page=await doc.getPage(pageNumber);
  const original=page.getViewport({scale:1});
  const viewport=page.getViewport({scale:ocrScale(original.width,original.height)});
  canvas=document.createElement('canvas');
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  const context=canvas.getContext('2d');if(!context)throw Error('Canvas unavailable.');
  progress('Rendering scanned page…');
  await page.render({canvas,canvasContext:context,viewport}).promise;
  signal.throwIfAborted();
  const {createWorker}=await import('tesseract.js');
  const base=new URL(import.meta.env.BASE_URL+'ocr/',window.location.origin).href;
  progress('Loading English OCR model…');
  worker=await createWorker('eng',1,{workerPath:base+'worker.min.js',corePath:base,langPath:base,workerBlobURL:false,cacheMethod:'none',logger:m=>{if(!signal.aborted)progress(m.status+' · '+Math.round(m.progress*100)+'%')}});
  signal.throwIfAborted();
  let cancel:()=>void=()=>{};
  const cancelled=new Promise<never>((_,reject)=>{
   cancel=()=>reject(new DOMException('OCR cancelled','AbortError'));
   signal.addEventListener('abort',cancel,{once:true});
  });
  const result=await Promise.race([worker.recognize(canvas),cancelled]).finally(()=>signal.removeEventListener('abort',cancel));
  signal.throwIfAborted();
  const text=result.data.text.trim();
  if(!text)throw Error('No text recognized. Try a clearer scan.');
  const preview=canvas.toDataURL('image/jpeg',0.8);
  return {text,preview,confidence:Math.round(result.data.confidence)};
 }finally{
  signal.removeEventListener('abort',stop);await worker?.terminate().catch(()=>{});await task.destroy();
  if(canvas){canvas.width=0;canvas.height=0;}
 }
}
