import React,{useState} from 'react';
import {crfChecks,compareCrfs} from '../lib/enterpriseTools';
import {readDraftLibrary,type PortableCrfDraft} from '../lib/crfEditor';
import {exportToCsv} from '../lib/api';
export default function CrfQualityTools({forms}:{forms:PortableCrfDraft[]}){
 const [previous,setPrevious]=useState<PortableCrfDraft[]>([]),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
 const tests=crfChecks(forms),changes=loaded?compareCrfs(previous,forms):[];
 return <div className="space-y-4 border rounded-xl p-4 bg-white"><h3 className="font-bold text-lg">CRF quality & amendment checks</h3><p className="text-sm text-slate-600">Generate traceable test cases from your actual draft fields. Import an earlier VILOKZENT library to compare changes. No form is published or modified here.</p>
 <div className="flex flex-wrap gap-3 items-center"><button className="rounded-lg bg-teal-700 text-white px-4 py-2 text-sm disabled:opacity-50" disabled={!tests.length} onClick={()=>exportToCsv('CRF-draft-UAT.csv',tests)}>Export {tests.length} draft test cases</button><label className="text-sm">Previous CRF library JSON <input type="file" accept=".json,application/json" className="block" onChange={async e=>{setLoaded(false);setError('');try{const f=e.target.files?.[0];if(!f)return;if(f.size>500000)throw Error('Library maximum 500 KB.');setPrevious(readDraftLibrary(await f.text()));setLoaded(true)}catch(e){setError((e as Error).message)}}}/></label></div>
 {error&&<p role="alert" className="text-red-700">{error}</p>}
 {loaded&&<><div className="flex justify-between items-center"><b>{changes.length} field changes</b><button disabled={!changes.length} className="border rounded px-3 py-2 text-sm" onClick={()=>exportToCsv('CRF-amendment-diff.csv',changes)}>Export difference</button></div><div className="max-h-72 overflow-auto">{changes.slice(0,100).map(r=><div key={r.Variable} className="border-b py-2 text-sm"><b>{r.Change}</b> · {r.Variable}</div>)}</div></>}
 <div className="max-h-72 overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{['Form','Variable','Check','Expected'].map(c=><th key={c} className="p-2 bg-slate-50">{c}</th>)}</tr></thead><tbody>{tests.slice(0,100).map((r,i)=><tr key={i} className="border-t">{['Form','Variable','Check','Expected'].map(c=><td key={c} className="p-2">{r[c]}</td>)}</tr>)}</tbody></table></div><p className="text-xs text-slate-500">Preview limited to 100 rows; downloads include all. Test execution and investigator/QA approval remain independent.</p></div>
}
