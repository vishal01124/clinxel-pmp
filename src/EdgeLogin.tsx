import {WorkspaceTheme} from './components/WorkspaceTheme';
import './crystal-login.css';
import { useEffect, useState, useRef, lazy, Suspense } from 'react';
import { ShieldCheck, LockKeyhole, ArrowLeft, ArrowRight, Hospital, BriefcaseBusiness, Building2, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import type {UserAccount} from './types';
import {portalForRole, type Portal} from './lib/workspace';
import {PasswordForm} from './components/PasswordForm';
import {rememberedEmail,setRememberedEmail,offerBrowserPasswordSave,readBrowserPassword} from './lib/rememberLogin';
import { CLINXEL_PROJECT_URL, setAccessToken, edgeUrl } from './lib/api';
const Trial38=lazy(()=>import('./pages/Trial38'));
const App=lazy(()=>import('./App'));
const Platform=lazy(()=>import('./pages/PlatformWorkspace'));
type PublicConfig = { projectUrl: string; publishableKey: string; operatorConfigured: boolean };
type Session={users:UserAccount[];currentUser:UserAccount;portals?:string[];operator?:boolean;memberships?:any[];grants?:any[]};
const portals=[{id:'site' as const,name:'Site',roles:'PI · CRC',desc:'Patient screening, EDC, follow-ups and site-level clinical review.',icon:Hospital},
 {id:'cro' as const,name:'CRO',roles:'CRA · Project team',desc:'Monitoring, data management, quality, safety and study operations.',icon:BriefcaseBusiness},
 {id:'sponsor' as const,name:'Sponsor',roles:'Sponsor · Super Admin',desc:'Study oversight, site and team management, approvals and reports.',icon:Building2},
 {id:'owner' as const,name:'Platform Owner',roles:'Master Admin',desc:'Sponsor companies, manual subscriptions, branding and technical support.',icon:ShieldCheck}];
export default function EdgeLogin() {
 const [demo38,setDemo38]=useState(false);
 const [mode,setMode]=useState<'pmp'|'platform'>(()=>new URLSearchParams(window.location.search).get('workspace')==='platform'?'platform':'pmp');
 const [attempt,retry]=useState(0);
 const [config,setConfig]=useState<PublicConfig|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [portal,setPortal]=useState<Portal|null>(null),[email,setEmail]=useState(''),[remember,setRemember]=useState(false),[show,setShow]=useState(false);
 const usernameInput=useRef<HTMLInputElement>(null),passwordInput=useRef<HTMLInputElement>(null);
 const savedPasswordRequest=useRef(0),filledAccount=useRef('');
 const invalidateSavedPassword=()=>{savedPasswordRequest.current++;};
 const pendingRemember=useRef<{mode:'pmp'|'platform';portal:Portal;email:string;password:string}|null>(null);
 const clearPassword=()=>{filledAccount.current='';if(passwordInput.current)passwordInput.current.value='';};
 const openPortal=(next:Portal)=>{invalidateSavedPassword();const saved=rememberedEmail(mode,next);setPortal(next);setEmail(saved);setRemember(Boolean(saved));clearPassword();setShow(false);if(config)setError('');setNotice('');};
 const returnToPortals=()=>{invalidateSavedPassword();pendingRemember.current=null;clearPassword();setShow(false);setPortal(null);setEmail('');setRemember(false);setError('');setNotice('');};
 const [session,setSession]=useState<Session|null>(null),[busy,setBusy]=useState(false),[change,setChange]=useState(false);
 const currentToken=useRef('');
 const signOut=(keepPortal=false)=>{invalidateSavedPassword();const token=currentToken.current;currentToken.current='';pendingRemember.current=null;if(token&&config)void fetch(CLINXEL_PROJECT_URL+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(5000)}).catch(()=>{});setAccessToken('');setSession(null);clearPassword();setShow(false);setChange(false);if(!keepPortal){setPortal(null);setEmail('');setRemember(false);}};
 useEffect(()=>{
  let disposed=false;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),30000);
  const readConfig=async(regional:boolean)=>fetch(edgeUrl('/config',regional),{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(14000)])});
  (async()=>{
   try{const r=await readConfig(true);if(r.status<500)return r}catch{if(controller.signal.aborted)throw Error()}
   return readConfig(false)
  })().then(async res=>{
   if(!res.ok)throw new Error();const data=await res.json() as PublicConfig;
   if(data.projectUrl!==CLINXEL_PROJECT_URL||!data.publishableKey||data.publishableKey.startsWith('sb_secret_'))throw new Error();
   if(!data.operatorConfigured){setError('Study administrator is not configured.');return;}
   setConfig(data);
  }).catch(()=>{if(!disposed)setError('Secure backend unavailable. Refresh to retry.');}).finally(()=>clearTimeout(timer));
  return()=>{disposed=true;controller.abort();clearTimeout(timer);};
 },[attempt]);
 useEffect(()=>{const expire=()=>{signOut(true);setError('Your session ended. Sign in again.');};window.addEventListener('clinxel-session-expired',expire);return()=>window.removeEventListener('clinxel-session-expired',expire);},[config]);
 useEffect(()=>{
   if(!session)return;
   let last=Date.now();
   const activity=()=>{last=Date.now()};
   const watch=()=>{if(Date.now()-last>=15*60000){signOut(true);setError('Signed out after 15 minutes of inactivity. Sign in again.')}};
   const events=['pointerdown','keydown','touchstart','scroll'];
   events.forEach(e=>window.addEventListener(e,activity,{passive:true}));
   document.addEventListener('visibilitychange',watch);
   const interval=setInterval(watch,1000);
   return()=>{clearInterval(interval);events.forEach(e=>window.removeEventListener(e,activity));document.removeEventListener('visibilitychange',watch);};
 },[session,config]);
 // Browser-managed credentials may arrive after the form is mounted. Never
 // overwrite user input, a different account, or a form that has been left.
 const fillSavedPassword=async(mediation:'silent'|'required')=>{
  const username=usernameInput.current,password=passwordInput.current;
  if(!username||!password||busy)return;
  const expected=username.value.trim();
  if(!expected){
   if(mediation==='required'){username.focus();setNotice('Enter your account email or select a saved login from your browser first.');}
   return;
  }
  if(password.value){if(mediation==='required')setNotice('Password is already filled.');return;}
  const request=++savedPasswordRequest.current;
  const saved=await readBrowserPassword(expected,mediation);
  if(request!==savedPasswordRequest.current||usernameInput.current!==username||passwordInput.current!==password||username.value.trim().toLowerCase()!==expected.toLowerCase()||password.value)return;
  if(saved){password.value=saved;filledAccount.current=expected.toLowerCase();if(mediation==='required')setNotice('Saved password filled. Select Sign in to continue.');}
  else if(mediation==='required'){password.focus();setNotice('Select your saved login from the browser password field, or enter your password and allow the browser to save it after sign-in.');}
 };
 useEffect(()=>{
  if(!portal||!rememberedEmail(mode,portal))return;
  void fillSavedPassword('silent');
  return invalidateSavedPassword;
 },[mode,portal]);
 const readProfile=async(token:string)=>{
   const readSession=(regional:boolean)=>fetch(edgeUrl(mode==='platform'?'/platform/session?portal='+portal:'/api/users',regional),{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(20000)});
   let verified:Response;try{verified=await readSession(true);}catch{verified=await readSession(false);}
   if([502,503,504].includes(verified.status))verified=await readSession(false);
   if(!verified.ok){
    if(verified.status===401||verified.status===403)throw new Error(portal==='sponsor'?'Password accepted. Sponsor access could not be verified for this workspace. Check the workspace above or ask the platform owner to verify your assignment.':'Password accepted. Check your portal and assigned workspace.');
    throw new Error('Workspace verification failed (HTTP '+verified.status+'). Retry shortly.');
   }const profile=await verified.json() as Session;
   if(!profile?.currentUser?.id)throw new Error('Invalid workspace.');
   if(mode==='platform'?!profile.portals?.includes(portal||''):portalForRole(profile.currentUser.role)!==portal)throw new Error('This account belongs to a different portal. Select its assigned workspace.');
   return profile;
 };
 const completeLogin=async(token:string)=>{const profile=await readProfile(token);const saved=pendingRemember.current;pendingRemember.current=null;if(saved){setRememberedEmail(saved.mode,saved.portal,saved.email);if(!profile.currentUser.passwordChangeRequired)void offerBrowserPasswordSave(saved.email,saved.password);}currentToken.current=token;setAccessToken(token);setSession(profile);setChange(Boolean(profile.currentUser.passwordChangeRequired));};
 const signIn=async(e:React.FormEvent)=>{
  e.preventDefault();if(!config||busy||!portal)return;invalidateSavedPassword();
  // Read the actual form values: password managers may autofill without React change events.
  const fields=new FormData(e.currentTarget as HTMLFormElement);
  const submittedEmail=String(fields.get('username')??'').trim(),submittedPassword=String(fields.get('password')??'');
  if(!submittedEmail||!submittedPassword)return;
  setEmail(submittedEmail);pendingRemember.current=remember?{mode,portal,email:submittedEmail,password:submittedPassword}:null;
  setBusy(true);setError('');setNotice('');
  void (mode==='platform'?import('./pages/PlatformWorkspace'):import('./App')).catch(()=>{});
  try{
    const response=await fetch(CLINXEL_PROJECT_URL+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:config.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({email:submittedEmail,password:submittedPassword}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000)});
    if(response.status===429)throw Error('Too many attempts. Wait before trying again.');
    if(response.status>=500)throw Error('Sign-in service unavailable. Please retry shortly.');
    const data=await response.json();if(data.code==='email_not_confirmed'||data.error_code==='email_not_confirmed')throw Error('Confirm your email before signing in.');if(!response.ok||typeof data.access_token!=='string')throw new Error('Sign-in unsuccessful. Check your credentials.');
    const token=data.access_token;currentToken.current=token;
    await completeLogin(token);
  }catch(e:any){signOut(true);setError(e.name==='TimeoutError'||e.name==='TypeError'?'Could not connect to the sign-in service. Check your connection and retry.':e.message||'Sign-in unsuccessful. Check your credentials and assigned access.');}finally{setBusy(false);}
 };
 const passwordSaved=()=>{signOut(true);setError('');setNotice('Password changed. Sign in using your new password.');};
 if(session){
  if(session.currentUser.passwordChangeRequired)return <WorkspaceTheme><main className="min-h-screen bg-slate-100 flex items-center justify-center p-5"><PasswordForm endpoint={mode==='platform'?'/platform/password':undefined} temporary rememberEmail={remember?session.currentUser.email:undefined} onSaved={passwordSaved} onCancel={()=>signOut(true)}/></main></WorkspaceTheme>;
  return <WorkspaceTheme><Suspense fallback={<main className="p-8 text-slate-600" role="status">Opening authorized workspace…</main>}>{mode==='platform'?<Platform session={session} onSignOut={()=>signOut()} onChangePassword={()=>setChange(true)}/>:<App initialSession={session} onSignOut={()=>signOut()} onChangePassword={()=>setChange(true)}/>}</Suspense>
  {change&&<div role="dialog" aria-modal="true" aria-label="Change password" className="fixed inset-0 z-[100] bg-slate-950/50 p-4 flex items-center justify-center overflow-auto"><PasswordForm endpoint={mode==='platform'?'/platform/password':undefined} rememberEmail={remember?session.currentUser.email:undefined} onSaved={passwordSaved} onCancel={()=>setChange(false)}/></div>}</WorkspaceTheme>;
 }
 const selected=portals.find(x=>x.id===portal);
 if(demo38)return <Suspense fallback={<p>Loading demo…</p>}><Trial38 close={()=>setDemo38(false)}/></Suspense>;
 return <main className="vz-login">
  <header className="vz-brand">
   <div className="vz-mark">
    <h1><span className="vz-wordmark"><span className="sr-only">VILOKZENT</span></span></h1>Clinical research management
   </div>
   <div className="vz-art" aria-hidden="true">
    <svg viewBox="0 0 1254 1254" fill="none">
     <path id="vz-trace" d="M390 648H450Q461 648 472 635Q489 615 505 635Q516 648 528 648H585L599 666L612 648H650L666 677L698 517L724 729L746 648H770Q784 648 797 629Q817 602 838 630Q850 648 863 648H879" pathLength="100"/>
     <use href="#vz-trace" />
    </svg>
   </div>
  </header>
  <div className="vz-panel">
   {!selected ? <section key="portals">
    <p className="vz-products">CTMS　/　EDC　/　eTMF</p>
    <h2>Clinical study workspace</h2>
    <p className="vz-lead">Choose your portal to sign in.</p>
    <div className="vz-switch" role="group" aria-label="Workspace mode">
     {([['pmp','PMP-001 study'],['platform','Multi-study platform']] as const).map(([key,label])=>
      <button key={key} aria-pressed={mode===key} onClick={()=>{setMode(key);if(config)setError('');}}>{label}</button>)}
    </div>
    <div className="vz-list">
     {portals.filter(p=>p.id!=='owner'||mode==='platform').map(p=>
      <button key={p.id} title={p.desc} onClick={()=>openPortal(p.id)}>
       <p.icon aria-hidden="true"/>
       <span><strong>{p.name}</strong>{p.roles}</span>
       <ArrowRight aria-hidden="true"/>
      </button>)}
    </div>
    {error&&<p role="alert" className="text-rose-700 text-sm mt-3">{error}</p>}
   </section> : <section key={selected.id}>
    <button disabled={busy} onClick={returnToPortals} className="flex gap-2 items-center text-blue-700 text-sm hover:underline"><ArrowLeft size={16}/> All portals</button>
    <h2 className="mt-4">{selected.name} portal</h2>
    <p className="text-sm text-slate-600 mt-2">{selected.roles} · {selected.desc}</p>
    <p className="text-sm text-slate-600 mt-2">Sign in with the credentials provided by your sponsor administrator.</p>
  {portal==='sponsor'&&<label className="block text-sm font-medium mt-4">Sponsor workspace
   <select className="block w-full border rounded-xl p-3 mt-1" disabled={busy} value={mode} onChange={e=>{
    const next=e.target.value as 'platform'|'pmp';
    invalidateSavedPassword();clearPassword();setMode(next);setShow(false);setNotice('');if(config)setError('');
    const saved=rememberedEmail(next,'sponsor');setEmail(saved);setRemember(!!saved);
   }}><option value="platform">Multi-study platform · CRF Studio</option><option value="pmp">Existing PMP-001 study</option></select></label>}
  {!config&&error&&<button className="text-blue-800 underline mt-3" onClick={()=>{setError('');retry(x=>x+1)}}>Retry connection</button>}
  <form key={mode} id="clinxel-sign-in" onSubmit={signIn} autoComplete="on" className="space-y-4 mt-5">
   <label className="block text-sm font-medium">Email<input ref={usernameInput} id="clinxel-username" name="username" type="email" autoComplete="username" readOnly={busy} required defaultValue={email} onChange={e=>{invalidateSavedPassword();if(filledAccount.current&&filledAccount.current!==e.target.value.trim().toLowerCase())clearPassword();setEmail(e.target.value);}} className="mt-2 block w-full rounded-xl border border-slate-300 p-3 text-sm focus:ring-2 focus:ring-blue-600/30 focus:outline-none"/></label>
   <label className="block text-sm font-medium">Password<div className="relative mt-2"><input ref={passwordInput} id="clinxel-current-password" name="password" type={show?'text':'password'} autoComplete="current-password" readOnly={busy} required onInput={()=>{invalidateSavedPassword();filledAccount.current='';}} className="block w-full rounded-xl border border-slate-300 p-3 pr-11 text-sm focus:ring-2 focus:ring-blue-600/30 focus:outline-none"/><button type="button" disabled={busy} aria-label={show?'Hide password':'Show password'} className="absolute right-3 top-3 text-slate-500" onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
   <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
    <label className="flex items-center gap-2 text-sm font-medium text-slate-800"><input type="checkbox" disabled={busy} checked={remember} onChange={e=>{invalidateSavedPassword();setRemember(e.target.checked);if(!e.target.checked&&portal)setRememberedEmail(mode,portal,null);}} className="h-4 w-4 accent-blue-700"/> Save email &amp; password on this device</label>
    <p className="ml-6 mt-1 text-xs text-slate-500">Only on a private device. Choose Save in your browser's password manager when prompted. Sign in using your assigned credentials. To remove a saved password, use your browser settings.</p>
    <button type="button" disabled={busy} onClick={()=>void fillSavedPassword('required')} className="ml-6 mt-2 text-xs font-semibold text-blue-700 hover:underline disabled:opacity-50">Use saved password</button>
   </div>
   {!config&&!error&&<p role="status" className="text-xs text-slate-500">Connecting to secure backend…</p>}
   {error&&<p role="alert" className="text-sm text-rose-700 rounded-lg bg-rose-50 p-3">{error}</p>}{notice&&<p role="status" className="text-sm text-blue-800 bg-blue-50 rounded-lg p-3">{notice}</p>}
   <button type="submit" disabled={!config||busy} className="flex gap-2 justify-center items-center w-full p-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold disabled:opacity-50"><LockKeyhole size={17}/>{busy?'Signing in…':'Sign in'}</button>
  </form><p className="text-xs text-slate-500 mt-6">Forgot your password? Contact your sponsor administrator for a secure reset.</p>
   </section>}
   <button type="button" disabled={busy} style={{marginTop:14,color:"#134dbd",fontWeight:700}} onClick={()=>setDemo38(true)}>Presentation demo · V3.8 →</button>
   <footer><AlertTriangle size={16}/> Staging preview — synthetic test data only. Not approved for clinical use.</footer>
  </div>
 </main>
}
