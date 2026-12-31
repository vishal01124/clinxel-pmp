import React,{useState} from 'react';
import {KeyRound,ShieldCheck} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {offerBrowserPasswordSave} from '../lib/rememberLogin';
const field='mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/30';
export function PasswordForm({temporary=false,endpoint='/api/auth/password',rememberEmail,onSaved,onCancel}:{temporary?:boolean;endpoint?:string;rememberEmail?:string;onSaved:()=>void;onCancel:()=>void}){
 const [current,setCurrent]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(e:React.FormEvent){e.preventDefault();setError('');if(password!==confirm){setError('New passwords do not match.');return;}setBusy(true);try{await apiFetch(endpoint,{method:'POST',body:JSON.stringify({currentPassword:current,newPassword:password})});if(rememberEmail)void offerBrowserPasswordSave(rememberEmail,password);onSaved();}catch(e){setError((e as Error).message);}finally{setBusy(false);setCurrent('');setPassword('');setConfirm('');}}
 return <section className="w-full max-w-md bg-white border border-slate-200 shadow-xl rounded-2xl p-6 sm:p-8 space-y-5">
 <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center"><KeyRound size={24}/></div>
 <div><h2 className="text-xl font-bold text-slate-900">{temporary?'Set your personal password':'Change password'}</h2><p className="text-sm text-slate-500 mt-1">{temporary?'Your sponsor issued a temporary password. Set a private password before accessing the study.':'Verify your current password, then choose a new one.'}</p></div>
 <form onSubmit={save} className="space-y-4 text-sm">
 <label className="block font-medium">{temporary?'Temporary password':'Current password'}<input required type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)} className={field}/></label>
 <label className="block font-medium">New password<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} className={field}/><span className="block text-xs font-normal text-slate-500 mt-1">At least 12 characters. Use a unique password.</span></label>
 <label className="block font-medium">Confirm new password<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} className={field}/></label>
 {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-800">{error}</p>}
 <button disabled={busy} className="w-full rounded-xl bg-teal-700 py-3 text-white font-semibold disabled:opacity-50">{busy?'Changing password…':'Save password & sign in again'}</button>
 <button type="button" disabled={busy} onClick={onCancel} className="w-full py-2 text-slate-600 hover:text-slate-900">{temporary?'Back to sign in':'Cancel'}</button>
 </form><p className="flex items-center gap-2 text-xs text-slate-500"><ShieldCheck size={15}/> Only you should know your personal password.</p>
 </section>
}
