import React,{useState} from 'react';
import {report} from '../lib/drafting';
export default function MedicalWriting({study}:{study:Record<string,any>}){
 const [draft,set]=useState(''),[safety,mode]=useState(false),[source,snapshot]=useState(''),[reviewed,review]=useState(false);
 function generate(kind:boolean){
  if(draft!==source&&!confirm('Replace your edited draft?'))return;
  const value=report(study,kind,new Date().toISOString());mode(kind);snapshot(value);set(value);review(false)
 }
 function download(){
  const url=URL.createObjectURL(new Blob(['STAGING DRAFT · NOT FOR SUBMISSION\n\n',draft,'\n\nOriginal aggregate snapshot\n',source],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=study.study.code+(safety?'-safety':'-progress')+'-draft.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section className="bg-white border p-5 rounded-xl space-y-4"><h2 className="font-bold text-xl">Medical Writing</h2>
 <p className="text-sm text-slate-600">Generate an editable section from the loaded study overview. Refresh the overview before generating. Drafts stay in this tab until downloaded. No patient details.</p>
 <div className="flex flex-wrap gap-2">{['CSR progress section','Safety operations summary'].map((label,i)=><button key={label} className="border rounded-lg text-sm font-semibold px-4 py-2 text-teal-800" onClick={()=>generate(!!i)}>{label}</button>)}</div>
 {draft!==''||source?<><p className="text-amber-800 text-sm">Template draft · verify against source reports. No automated clinical conclusions.</p><textarea aria-label="Report draft" className="w-full p-4 rounded-lg border text-sm" rows={17} value={draft} onChange={e=>{set(e.target.value);review(false)}}/>
 <details><summary>Compare original snapshot</summary><p className="whitespace-pre-wrap p-3 text-sm">{source}</p></details>
 <label className="flex gap-2 text-sm"><input type="checkbox" checked={reviewed} onChange={e=>review(e.target.checked)}/>I checked the draft against the aggregate snapshot.</label>
 <button disabled={!reviewed||!draft.trim()} className="bg-teal-700 disabled:opacity-40 rounded-lg text-white px-4 py-2" onClick={download}>Download draft and snapshot (.txt)</button></>:null}</section>
}
