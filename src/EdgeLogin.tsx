import { useEffect, useState, lazy, Suspense } from 'react';
import { ShieldCheck, LockKeyhole, ArrowLeft, ArrowRight, Hospital, BriefcaseBusiness, Building2, Eye, EyeOff, Activity, AlertTriangle } from 'lucide-react';
import type {UserAccount} from './types';
import {portalForRole, type Portal} from './lib/workspace';
import {PasswordForm} from './components/PasswordForm';
import { CLINXEL_PROJECT_URL, setAccessToken, edgeUrl } from './lib/api';
const App=lazy(()=>import('./App'));
type PublicConfig = { projectUrl: string; publishableKey: string; operatorConfigured: boolean };
type Session={users:UserAccount[];currentUser:UserAccount};
const portals=[{id:'site' as const,name:'Site',roles:'PI · CRC',desc:'Patient screening, EDC, follow-ups and site-level clinical review.',icon:Hospital,style:'bg-teal-50 text-teal-700'},
 {id:'cro' as const,name:'CRO',roles:'CRA · Project team',desc:'Monitoring, data management, quality, safety and study operations.',icon:BriefcaseBusiness,style:'bg-sky-50 text-sky-700'},
 {id:'sponsor' as const,name:'Sponsor',roles:'Sponsor · Super Admin',desc:'Study oversight, site and team management, approvals and reports.',icon:Building2,style:'bg-indigo-50 text-indigo-700'}];
export default function EdgeLogin() {
 const [config,setConfig]=useState<PublicConfig|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [portal,setPortal]=useState<Portal|null>(null),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[show,setShow]=useState(false);
 const [session,setSession]=useState<Session|null>(null),[busy,setBusy]=useState(false),[change,setChange]=useState(false);
 const signOut=(keepPortal=false)=>{setAccessToken('');setSession(null);setPassword('');setShow(false);setChange(false);if(!keepPortal){setPortal(null);setEmail('');}};
 useEffect(()=>{
  const expire=()=>{signOut(true);setError('Your session ended. Sign in again.');};
  window.addEventListener('clinxel-session-expired',expire);
  let disposed=false;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  fetch(edgeUrl('/config'),{cache:'no-store',signal:controller.signal}).then(async res=>{
   if(!res.ok)throw new Error();const data=await res.json() as PublicConfig;
   if(data.projectUrl!==CLINXEL_PROJECT_URL||!data.publishableKey||data.publishableKey.startsWith('sb_secret_'))throw new Error();
   if(!data.operatorConfigured){setError('Study administrator is not configured.');return;}
   setConfig(data);
  }).catch(()=>{if(!disposed)setError('Secure backend unavailable. Refresh to retry.');}).finally(()=>clearTimeout(timer));
  return()=>{disposed=true;controller.abort();clearTimeout(timer);window.removeEventListener('clinxel-session-expired',expire);};
 },[]);
 const signIn=async(e:React.FormEvent)=>{
  e.preventDefault();if(!config||busy||!portal)return;setBusy(true);setError('');setNotice('');
  void import('./App').catch(()=>{});
  try{
    const response=await fetch(CLINXEL_PROJECT_URL+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:config.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({email,password}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000)});
    setPassword('');const data=await response.json();if(!response.ok||typeof data.access_token!=='string')throw new Error();
    const readSession=(regional:boolean)=>fetch(edgeUrl('/api/users',regional),{headers:{Authorization:'Bearer '+data.access_token},cache:'no-store',signal:AbortSignal.timeout(20000)});
    let verified:Response;try{verified=await readSession(true);}catch{verified=await readSession(false);}
    if([502,503,504].includes(verified.status))verified=await readSession(false);
    if(!verified.ok)throw new Error();const profile=await verified.json() as Session;
    if(!profile?.currentUser?.id)throw new Error();
    if(portalForRole(profile.currentUser.role)!==portal){setError('This account belongs to a different portal. Go back and select its assigned workspace.');return;}
    setAccessToken(data.access_token);setSession(profile);setChange(Boolean(profile.currentUser.passwordChangeRequired));
  }catch{setAccessToken('');setError('Sign-in unsuccessful. Check your credentials and assigned access.');}finally{setBusy(false);}
 };
 const passwordSaved=()=>{signOut(true);setError('');setNotice('Password changed. Sign in using your new password.');};
 if(session){
  if(session.currentUser.passwordChangeRequired)return <main className="min-h-screen bg-slate-100 flex items-center justify-center p-5"><PasswordForm temporary onSaved={passwordSaved} onCancel={()=>signOut(true)}/></main>;
  return <><Suspense fallback={<main className="p-8 text-slate-600" role="status">Opening authorized workspace…</main>}><App initialSession={session} onSignOut={()=>signOut()} onChangePassword={()=>setChange(true)}/></Suspense>
  {change&&<div role="dialog" aria-modal="true" aria-label="Change password" className="fixed inset-0 z-[100] bg-slate-950/50 p-4 flex items-center justify-center overflow-auto"><PasswordForm onSaved={passwordSaved} onCancel={()=>setChange(false)}/></div>}</>;
 }
 const selected=portals.find(x=>x.id===portal);
 return <main className="min-h-screen bg-[#f3f7fa] text-slate-900 flex flex-col">
 <header className="max-w-7xl w-full mx-auto flex items-center justify-between px-5 sm:px-10 py-6">
  <div className="flex items-center gap-3"><div className="bg-navy-900 text-white p-2.5 rounded-xl"><Activity size={25}/></div><div><h1 className="text-xl font-bold tracking-tight text-navy-900">CLINXEL</h1><p className="text-[11px] text-slate-500">Clinical research management</p></div></div>
  <span className="hidden sm:flex items-center gap-2 text-xs text-slate-600"><ShieldCheck size={17} className="text-teal-700"/>Secure study workspace</span>
 </header>
 {!selected?<div className="flex-1 flex items-center px-5 sm:px-10 py-10"><section className="w-full max-w-6xl mx-auto">
  <div className="rounded-3xl overflow-hidden bg-navy-900 px-7 py-10 md:px-12 md:py-14 relative text-white">
   <div className="absolute right-0 top-0 h-full w-1/2 opacity-30 bg-gradient-to-l from-teal-500/30 to-transparent pointer-events-none"/>
   <div className="relative max-w-2xl"><p className="text-sm font-medium text-teal-300">CLINEXEL-PMP-001 · Version 2.0</p><h2 className="text-3xl sm:text-4xl font-bold mt-3 tracking-tight">Your clinical study workspace</h2><p className="text-slate-300 mt-3 text-base max-w-xl leading-relaxed">Select your organization to sign in using your assigned email and password.</p></div>
  </div>
  <div className="mt-7 grid md:grid-cols-3 gap-4 sm:gap-5">{portals.map(p=><button key={p.id} onClick={()=>{setPortal(p.id);if(config)setError('');setNotice('');}} className="group bg-white border border-slate-200 rounded-2xl p-6 text-left shadow-sm transition-colors hover:border-teal-500 focus-visible:ring-2 focus-visible:ring-teal-500"><div className={'w-12 h-12 rounded-xl flex items-center justify-center '+p.style}><p.icon size={25}/></div><h3 className="mt-5 text-2xl font-bold text-navy-900">{p.name}</h3><p className="text-xs font-semibold text-teal-700 mt-1">{p.roles}</p><p className="mt-3 text-sm leading-relaxed text-slate-600 min-h-[60px]">{p.desc}</p><div className="pt-5 mt-4 border-t flex items-center justify-between text-sm font-semibold text-teal-800">Open portal <ArrowRight size={18}/></div></button>)}</div>
  {error&&<p role="alert" className="text-rose-700 text-sm mt-3">{error}</p>}
 </section></div>:<div className="flex-1 px-5 sm:px-10 py-8 flex items-center justify-center"><section className="grid lg:grid-cols-[1fr_440px] max-w-5xl w-full bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden">
  <div className="bg-navy-900 text-white p-8 sm:p-10 flex flex-col justify-between gap-12"><div><button disabled={busy} onClick={()=>{setPortal(null);setEmail('');setPassword('');setError('');setNotice('');}} className="flex gap-2 items-center text-slate-300 text-sm hover:text-white"><ArrowLeft size={16}/> All portals</button><div className="mt-10 bg-white/10 rounded-xl p-3 w-fit"><selected.icon size={28}/></div><h2 className="text-3xl font-bold mt-5">{selected.name} portal</h2><p className="text-teal-300 mt-2 text-sm">{selected.roles}</p><p className="mt-5 text-slate-300 leading-relaxed text-sm">{selected.desc}</p></div><div className="border-t border-white/15 pt-5 flex gap-2 text-xs text-slate-300"><ShieldCheck size={17} className="text-teal-300 shrink-0"/> Access is based on the account's verified role and site delegation.</div></div>
  <div className="p-7 sm:p-10"><h2 className="text-2xl font-bold">Sign in</h2><p className="text-sm text-slate-500 mt-2">Use the credentials provided by your sponsor administrator.</p>
  <form onSubmit={signIn} className="space-y-4 mt-8">
   <label className="block text-sm font-medium">Email<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)} className="mt-2 block w-full rounded-xl border border-slate-300 p-3 text-sm focus:ring-2 focus:ring-teal-600/30 focus:outline-none"/></label>
   <label className="block text-sm font-medium">Password<div className="relative mt-2"><input type={show?'text':'password'} autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} className="block w-full rounded-xl border border-slate-300 p-3 pr-11 text-sm focus:ring-2 focus:ring-teal-600/30 focus:outline-none"/><button type="button" aria-label={show?'Hide password':'Show password'} className="absolute right-3 top-3 text-slate-500" onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
   {!config&&!error&&<p role="status" className="text-xs text-slate-500">Connecting to secure backend…</p>}
   {error&&<p role="alert" className="text-sm text-rose-700 rounded-lg bg-rose-50 p-3">{error}</p>}{notice&&<p role="status" className="text-sm text-teal-800 bg-teal-50 rounded-lg p-3">{notice}</p>}
   <button type="submit" disabled={!config||busy} className="flex gap-2 justify-center items-center w-full p-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold disabled:opacity-50"><LockKeyhole size={17}/>{busy?'Signing in…':'Sign in'}</button>
  </form><p className="text-xs text-slate-500 mt-6">Forgot your password? Contact your sponsor administrator for a secure reset.</p></div>
 </section></div>}
 <footer className="max-w-7xl w-full mx-auto px-5 sm:px-10 py-5 flex items-center gap-2 text-xs text-amber-800"><AlertTriangle size={15}/> Staging preview — synthetic test data only. Not approved for clinical use.</footer>
 </main>
}
