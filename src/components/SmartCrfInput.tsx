import React,{useId,useState} from 'react';
import {bmiValue,fieldComplete,pruneHidden,valueProblem,visibleField,type SmartField} from '../../server/services/smartCrf';
const base='w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/40';
const exceptional=(s:string)=>/^(unknown|not applicable|not assessed|none|not reported)$/i.test(s.trim());
export function SmartCrfInput({field,value,disabled,change,missing=false}:{field:SmartField;value:any;disabled?:boolean;change:(v:any)=>void;missing?:boolean}){
 const uid=useId(),cl=base+(missing?' border-amber-500 bg-amber-50':''),issue=valueProblem(field,value),list=Array.isArray(value)?value:[];
 return <div className="space-y-1 mt-1">
 {field.help&&<p className="text-xs text-slate-500">{field.help}</p>}
 {field.type==='select'&&field.display==='radio'?<div className="flex flex-wrap gap-2">{field.options?.map(x=><label key={x} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm bg-white"><input type="radio" name={uid} checked={value===x} disabled={disabled} onChange={()=>change(x)}/>{x}</label>)}{!disabled&&value&&<button type="button" className="text-xs underline text-slate-500" onClick={()=>change('')}>Clear</button>}</div>
 :field.type==='select'?<select aria-label={field.label} className={cl} value={value??''} disabled={disabled} onChange={e=>change(e.target.value)}><option value="">Select…</option>{field.options?.map(x=><option key={x}>{x}</option>)}</select>
 :field.type==='multiselect'?<div className="flex flex-wrap gap-2">{field.options?.map(x=><label key={x} className="flex gap-2 items-center border rounded-lg px-3 py-2 text-sm bg-white"><input type="checkbox" checked={list.includes(x)} disabled={disabled} onChange={e=>change(e.target.checked?(exceptional(x)?[x]:[...list.filter(y=>!exceptional(y)),x]):list.filter(y=>y!==x))}/>{x}</label>)}</div>
 :<input aria-label={field.label} type={field.type==='number'?'number':field.type==='date'?'date':'text'} step={field.type==='number'?(field.integer?'1':'any'):undefined} className={cl} value={value??''} disabled={disabled} onChange={e=>change(e.target.value)} />}
 {field.unit&&<p className="text-xs text-slate-500">Unit: {field.unit}</p>}{issue&&<p role="alert" className="text-xs text-rose-700">{issue}</p>}
 </div>;
}
export function CrfPreview({fields}:{fields:SmartField[]}){
 const [data,setData]=useState<Record<string,any>>({}),[checked,setChecked]=useState(false);
 function update(key:string,v:any){setData(old=>pruneHidden(fields,{...old,[key]:v}));}
 const active=fields.filter(f=>visibleField(f,data)),required=active.filter(f=>f.required),complete=required.filter(f=>fieldComplete(f,data)).length;
 const invalid=active.filter(f=>valueProblem(f,data[f.key])||f.type==='repeat'&&Array.isArray(data[f.key])&&data[f.key].some((r:any)=>f.columns?.some(c=>visibleField(c,r)&&valueProblem(c,r[c.key]))));
 return <div className="space-y-4">
 <div className="flex flex-wrap items-center justify-between text-sm"><span>{complete}/{required.length} required questions complete</span><button type="button" className="underline text-teal-800" onClick={()=>{setData({});setChecked(false)}}>Reset preview</button></div>
 {active.map(f=><div key={f.key} className={'border rounded-lg p-3 bg-white '+(checked&&f.required&&!fieldComplete(f,data)?'border-amber-400':'') }><h5 className="text-sm font-semibold">{f.label}{f.required&&' *'}</h5>
 {f.type==='bmi'?<p className="mt-1 rounded-lg bg-teal-50 p-2 text-teal-800">{bmiValue(f,data)||'—'} kg/m² · calculated from height and weight</p>:f.type==='repeat'?<div className="space-y-2">{(Array.isArray(data[f.key])?data[f.key]:[]).map((row:any,i:number,rows:any[])=><div key={i} className="border p-2 rounded-lg"><div className="flex justify-between text-xs">Row {i+1}<button type="button" className="text-rose-700" onClick={()=>update(f.key,rows.filter((_,j)=>i!==j))}>Remove</button></div><div className="grid sm:grid-cols-2 gap-2">{f.columns?.filter(c=>visibleField(c,row)).map(c=><div key={c.key}><span className="text-sm">{c.label}{c.required&&' *'}</span><SmartCrfInput field={c} value={row[c.key]} change={v=>update(f.key,rows.map((r,j)=>j===i?{...r,[c.key]:v}:r))}/></div>)}</div></div>)}<button type="button" className="border rounded-lg px-3 py-2 text-sm text-teal-800" disabled={(data[f.key]?.length||0)>=50} onClick={()=>update(f.key,[...(data[f.key]||[]),{}])}>+ Add row</button></div>:<SmartCrfInput field={f} value={data[f.key]} missing={checked&&f.required&&!fieldComplete(f,data)} change={v=>update(f.key,v)}/>}
 </div>)}
 <button type="button" className="rounded-lg bg-teal-700 text-white px-4 py-2 text-sm" onClick={()=>setChecked(true)}>Check sample responses</button>
 {checked&&<p role="status" className="text-sm">{invalid.length||complete<required.length?'Review missing or invalid responses.':'Sample responses satisfy configured field checks.'} Preview only — nothing is saved.</p>}
 </div>
}
