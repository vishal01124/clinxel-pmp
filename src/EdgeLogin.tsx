import { useEffect, useState, useRef, lazy, Suspense } from 'react';
import { ShieldCheck, LockKeyhole, ArrowLeft, ArrowRight, Hospital, BriefcaseBusiness, Building2, Eye, EyeOff, Activity, AlertTriangle } from 'lucide-react';
import type {UserAccount} from './types';
import {portalForRole, type Portal} from './lib/workspace';
import {PasswordForm} from './components/PasswordForm';
import {rememberedEmail,setRememberedEmail,offerBrowserPasswordSave,readBrowserPassword} from './lib/rememberLogin';
import { CLINXEL_PROJECT_URL, setAccessToken, edgeUrl } from './lib/api';
const App=lazy(()=>import('./App'));
const Platform=lazy(()=>import('./pages/PlatformWorkspace'));
type PublicConfig = { projectUrl: string; publishableKey: string; operatorConfigured: boolean };
type Session={users:UserAccount[];currentUser:UserAccount;portals?:string[];operator?:boolean;memberships?:any[];grants?:any[]};
const portals=[{id:'site' as const,name:'Site',roles:'PI · CRC',desc:'Patient screening, EDC, follow-ups and site-level clinical review.',icon:Hospital,style:'bg-teal-50 text-teal-700'},
 {id:'cro' as const,name:'CRO',roles:'CRA · Project team',desc:'Monitoring, data management, quality, safety and study operations.',icon:BriefcaseBusiness,style:'bg-sky-50 text-sky-700'},
 {id:'sponsor' as const,name:'Sponsor',roles:'Sponsor · Super Admin',desc:'Study oversight, site and team management, approvals and reports.',icon:Building2,style:'bg-indigo-50 text-indigo-700'}];
export default function EdgeLogin() {
 const [mode,setMode]=useState<'pmp'|'platform'>('pmp');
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
 const [setupMfa,setSetupMfa]=useState(false),[mfa,setMfa]=useState<{token:string;factor:string;secret?:string;challenge?:string;phone?:boolean}|null>(null),[otp,setOtp]=useState('');
 const currentToken=useRef('');
 const signOut=(keepPortal=false)=>{invalidateSavedPassword();const token=currentToken.current;currentToken.current='';pendingRemember.current=null;if(token&&config)void fetch(CLINXEL_PROJECT_URL+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(5000)}).catch(()=>{});setAccessToken('');setSession(null);setMfa(null);setOtp('');setSetupMfa(false);clearPassword();setShow(false);setChange(false);if(!keepPortal){setPortal(null);setEmail('');setRemember(false);}};
 useEffect(()=>{
  let disposed=false;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  fetch(edgeUrl('/config'),{cache:'no-store',signal:controller.signal}).then(async res=>{
   if(!res.ok)throw new Error();const data=await res.json() as PublicConfig;
   if(data.projectUrl!==CLINXEL_PROJECT_URL||!data.publishableKey||data.publishableKey.startsWith('sb_secret_'))throw new Error();
   if(!data.operatorConfigured){setError('Study administrator is not configured.');return;}
   setConfig(data);
  }).catch(()=>{if(!disposed)setError('Secure backend unavailable. Refresh to retry.');}).finally(()=>clearTimeout(timer));
  return()=>{disposed=true;controller.abort();clearTimeout(timer);};
 },[]);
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
 const authRequest=async(path:string,token:string,body?:Record<string,unknown>)=>{
   if(!config)throw new Error();const response=await fetch(CLINXEL_PROJECT_URL+'/auth/v1'+path,{method:body?'POST':'GET',headers:{apikey:config.publishableKey,Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
   const data=await response.json();if(!response.ok)throw new Error('Authentication step failed. Check the code or try signing in again.');return data;
 };
 const readProfile=async(token:string)=>{
   const readSession=(regional:boolean)=>fetch(edgeUrl(mode==='platform'?'/platform/session?portal='+portal:'/api/users',regional),{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(20000)});
   let verified:Response;try{verified=await readSession(true);}catch{verified=await readSession(false);}
   if([502,503,504].includes(verified.status))verified=await readSession(false);
   if(!verified.ok)throw new Error('Assigned access could not be verified.');const profile=await verified.json() as Session;
   if(!profile?.currentUser?.id)throw new Error('Invalid workspace.');
   if(mode==='platform'?!profile.portals?.includes(portal||''):portalForRole(profile.currentUser.role)!==portal)throw new Error('This account belongs to a different portal. Select its assigned workspace.');
   return profile;
 };
 const completeLogin=async(token:string)=>{const profile=await readProfile(token);const saved=pendingRemember.current;pendingRemember.current=null;if(saved){setRememberedEmail(saved.mode,saved.portal,saved.email);if(!profile.currentUser.passwordChangeRequired)void offerBrowserPasswordSave(saved.email,saved.password);}currentToken.current=token;setAccessToken(token);setSession(profile);setMfa(null);setOtp('');setSetupMfa(false);setChange(Boolean(profile.currentUser.passwordChangeRequired));};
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
    const data=await response.json();if(!response.ok||typeof data.access_token!=='string')throw new Error('Sign-in unsuccessful. Check your credentials.');
    const token=data.access_token;currentToken.current=token;
    const identity=await authRequest('/user',token);
    const verified=(identity.factors||[]).filter((f:any)=>f.status==='verified');
    const factor=verified.find((f:any)=>f.factor_type==='totp')||verified.find((f:any)=>f.factor_type==='phone');
    if(verified.length&&!factor)throw new Error('Your registered MFA factor is not supported in this portal. Contact your administrator.');
    if(factor){
     const phone=factor.factor_type==='phone';
     const challenge=phone?await authRequest('/factors/'+encodeURIComponent(factor.id)+'/challenge',token,{channel:'sms'}):null;
     setMfa({token,factor:factor.id,phone,challenge:challenge?.id});return;
    }
    if(setupMfa){
      await readProfile(token);
      const result=await authRequest('/factors',token,{factor_type:'totp',friendly_name:'Lotus Solution '+new Date().toISOString().slice(0,19),issuer:'Lotus Solution'});
      if(!result.id||!result.totp?.secret)throw new Error('Authenticator setup is unavailable.');
      setMfa({token,factor:result.id,secret:result.totp.secret});return;
    }
    await completeLogin(token);
  }catch(e:any){signOut(true);setError(e.message||'Sign-in unsuccessful. Check your credentials and assigned access.');}finally{setBusy(false);}
 };
 const verifyMfa=async(e:React.FormEvent)=>{
  e.preventDefault();if(!mfa||busy||!/^\d{6}$/.test(otp))return;setBusy(true);setError('');
  try{const base='/factors/'+encodeURIComponent(mfa.factor),challenge=mfa.challenge?{id:mfa.challenge}:await authRequest(base+'/challenge',mfa.token,{});const result=await authRequest(base+'/verify',mfa.token,{challenge_id:challenge.id,code:otp});if(typeof result.access_token!=='string')throw new Error('MFA verification failed.');await completeLogin(result.access_token);}
  catch(e:any){setError(e.message||'Invalid or expired verification code. Sign in again if needed.');setOtp('');}finally{setBusy(false)}
 };
 useEffect(()=>{if(!mfa)return;const timer=setTimeout(()=>{signOut(true);setError('Verification timed out. Sign in again.');},5*60000);return()=>clearTimeout(timer)},[mfa]);
 const passwordSaved=()=>{signOut(true);setError('');setNotice('Password changed. Sign in using your new password.');};
 if(session){
  if(session.currentUser.passwordChangeRequired)return <main className="min-h-screen bg-slate-100 flex items-center justify-center p-5"><PasswordForm endpoint={mode==='platform'?'/platform/password':undefined} temporary rememberEmail={remember?session.currentUser.email:undefined} onSaved={passwordSaved} onCancel={()=>signOut(true)}/></main>;
  return <><Suspense fallback={<main className="p-8 text-slate-600" role="status">Opening authorized workspace…</main>}>{mode==='platform'?<Platform session={session} onSignOut={()=>signOut()} onChangePassword={()=>setChange(true)}/>:<App initialSession={session} onSignOut={()=>signOut()} onChangePassword={()=>setChange(true)}/>}</Suspense>
  {change&&<div role="dialog" aria-modal="true" aria-label="Change password" className="fixed inset-0 z-[100] bg-slate-950/50 p-4 flex items-center justify-center overflow-auto"><PasswordForm endpoint={mode==='platform'?'/platform/password':undefined} rememberEmail={remember?session.currentUser.email:undefined} onSaved={passwordSaved} onCancel={()=>setChange(false)}/></div>}</>;
 }
 if(mfa)return <main className="min-h-screen bg-slate-100 flex items-center justify-center p-4"><form className="w-full max-w-md rounded-2xl border bg-white p-7 space-y-4" onSubmit={verifyMfa}><ShieldCheck className="text-teal-700" size={30}/><h2 className="text-xl font-bold">Two-factor authentication</h2>{mfa.secret?<><p className="text-sm">In your authenticator app, add a time-based account manually for Lotus Solution using this private setup key. Do not share or store it in study records.</p><div className="bg-slate-100 rounded p-3 font-mono text-sm break-all select-all">{mfa.secret}</div></>:<p className="text-sm">Enter the six-digit code {mfa.phone?'sent to your registered phone':'from your authenticator app'}.</p>}<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={e=>setOtp(e.target.value.replace(/[^0-9]/g,''))} className="w-full border rounded-xl px-4 py-3 text-xl tracking-widest" placeholder="000000"/>{error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}<button disabled={busy||otp.length!==6} className="w-full bg-teal-700 text-white rounded-xl py-3 font-semibold disabled:opacity-50">Verify and sign in</button><button type="button" disabled={busy} className="w-full border rounded-xl py-2 text-sm" onClick={()=>signOut(true)}>Cancel / sign in again</button></form></main>;
 const selected=portals.find(x=>x.id===portal);
 return <main className="min-h-screen bg-[#f3f7fa] text-slate-900 flex flex-col">
 <header className="max-w-7xl w-full mx-auto flex items-center justify-between px-5 sm:px-10 py-6">
  <div className="flex items-center gap-3"><div className="bg-navy-900 text-white p-2.5 rounded-xl"><Activity size={25}/></div><div><h1 className="text-xl font-bold tracking-tight text-navy-900">Lotus Solution</h1><p className="text-[11px] text-slate-500">Clinical research management</p></div></div>
  <span className="hidden sm:flex items-center gap-2 text-xs text-slate-600"><ShieldCheck size={17} className="text-teal-700"/>Secure study workspace</span>
 </header>
 {!selected?<div className="flex-1 flex items-center px-5 sm:px-10 py-10"><section className="w-full max-w-6xl mx-auto">
  <div className="rounded-3xl overflow-hidden bg-navy-900 px-7 py-10 md:px-12 md:py-14 relative text-white">
   <div className="absolute right-0 top-0 h-full w-1/2 opacity-30 bg-gradient-to-l from-teal-500/30 to-transparent pointer-events-none"/>
   <div className="relative max-w-2xl"><p className="text-sm font-medium text-teal-300">{mode==='platform'?'Integrated CTMS · EDC · eTMF':'CLINEXEL-PMP-001 · Version 2.0'}</p><h2 className="text-3xl sm:text-4xl font-bold mt-3 tracking-tight">Your clinical study workspace</h2><p className="text-slate-300 mt-3 text-base max-w-xl leading-relaxed">Select your organization to sign in using your assigned email and password.</p></div>
  </div>
  <div className="mt-6 flex flex-wrap gap-2" aria-label="Workspace mode">{([ ['pmp','Existing PMP-001 study'],['platform','Multi-study platform'] ] as const).map(([key,label])=><button key={key} onClick={()=>{setMode(key);setError('');}} className={'px-4 py-2.5 rounded-xl border text-sm font-semibold '+(mode===key?'bg-teal-700 border-teal-700 text-white':'bg-white text-slate-700')}>{label}</button>)}</div><div className="mt-5 grid md:grid-cols-3 gap-4 sm:gap-5">{portals.map(p=><button key={p.id} onClick={()=>openPortal(p.id)} className="group bg-white border border-slate-200 rounded-2xl p-6 text-left shadow-sm transition-colors hover:border-teal-500 focus-visible:ring-2 focus-visible:ring-teal-500"><div className={'w-12 h-12 rounded-xl flex items-center justify-center '+p.style}><p.icon size={25}/></div><h3 className="mt-5 text-2xl font-bold text-navy-900">{p.name}</h3><p className="text-xs font-semibold text-teal-700 mt-1">{p.roles}</p><p className="mt-3 text-sm leading-relaxed text-slate-600 min-h-[60px]">{p.desc}</p><div className="pt-5 mt-4 border-t flex items-center justify-between text-sm font-semibold text-teal-800">Open portal <ArrowRight size={18}/></div></button>)}</div>
  {error&&<p role="alert" className="text-rose-700 text-sm mt-3">{error}</p>}
 </section></div>:<div className="flex-1 px-5 sm:px-10 py-8 flex items-center justify-center"><section className="grid lg:grid-cols-[1fr_440px] max-w-5xl w-full bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden">
  <div className="bg-navy-900 text-white p-8 sm:p-10 flex flex-col justify-between gap-12"><div><button disabled={busy} onClick={returnToPortals} className="flex gap-2 items-center text-slate-300 text-sm hover:text-white"><ArrowLeft size={16}/> All portals</button><div className="mt-10 bg-white/10 rounded-xl p-3 w-fit"><selected.icon size={28}/></div><h2 className="text-3xl font-bold mt-5">{selected.name} portal</h2><p className="text-teal-300 mt-2 text-sm">{selected.roles}</p><p className="mt-5 text-slate-300 leading-relaxed text-sm">{selected.desc}</p></div><div className="border-t border-white/15 pt-5 flex gap-2 text-xs text-slate-300"><ShieldCheck size={17} className="text-teal-300 shrink-0"/> Access is based on the account's verified role and site delegation.</div></div>
  <div className="p-7 sm:p-10"><h2 className="text-2xl font-bold">Sign in</h2><p className="text-sm text-slate-500 mt-2">Use the credentials provided by your sponsor administrator.</p>
  <form id="clinxel-sign-in" onSubmit={signIn} autoComplete="on" className="space-y-4 mt-8">
   <label className="block text-sm font-medium">Email<input ref={usernameInput} id="clinxel-username" name="username" type="email" autoComplete="username" readOnly={busy} required defaultValue={email} onChange={e=>{invalidateSavedPassword();if(filledAccount.current&&filledAccount.current!==e.target.value.trim().toLowerCase())clearPassword();setEmail(e.target.value);}} className="mt-2 block w-full rounded-xl border border-slate-300 p-3 text-sm focus:ring-2 focus:ring-teal-600/30 focus:outline-none"/></label>
   <label className="block text-sm font-medium">Password<div className="relative mt-2"><input ref={passwordInput} id="clinxel-current-password" name="password" type={show?'text':'password'} autoComplete="current-password" readOnly={busy} required onInput={()=>{invalidateSavedPassword();filledAccount.current='';}} className="block w-full rounded-xl border border-slate-300 p-3 pr-11 text-sm focus:ring-2 focus:ring-teal-600/30 focus:outline-none"/><button type="button" disabled={busy} aria-label={show?'Hide password':'Show password'} className="absolute right-3 top-3 text-slate-500" onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
   <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
    <label className="flex items-center gap-2 text-sm font-medium text-slate-800"><input type="checkbox" disabled={busy} checked={remember} onChange={e=>{invalidateSavedPassword();setRemember(e.target.checked);if(!e.target.checked&&portal)setRememberedEmail(mode,portal,null);}} className="h-4 w-4 accent-teal-700"/> Save email &amp; password on this device</label>
    <p className="ml-6 mt-1 text-xs text-slate-500">Only on a private device. Choose Save in your browser's password manager when prompted. Sign-in and any required verification still apply. To remove a saved password, use your browser settings.</p>
    <button type="button" disabled={busy} onClick={()=>void fillSavedPassword('required')} className="ml-6 mt-2 text-xs font-semibold text-teal-700 hover:underline disabled:opacity-50">Use saved password</button>
   </div>
   <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" disabled={busy} checked={setupMfa} onChange={e=>setSetupMfa(e.target.checked)}/> Set up an authenticator app (recommended for test accounts)</label>
   {!config&&!error&&<p role="status" className="text-xs text-slate-500">Connecting to secure backend…</p>}
   {error&&<p role="alert" className="text-sm text-rose-700 rounded-lg bg-rose-50 p-3">{error}</p>}{notice&&<p role="status" className="text-sm text-teal-800 bg-teal-50 rounded-lg p-3">{notice}</p>}
   <button type="submit" disabled={!config||busy} className="flex gap-2 justify-center items-center w-full p-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold disabled:opacity-50"><LockKeyhole size={17}/>{busy?'Signing in…':'Sign in'}</button>
  </form><p className="text-xs text-slate-500 mt-6">Forgot your password? Contact your sponsor administrator for a secure reset.</p></div>
 </section></div>}
 <footer className="max-w-7xl w-full mx-auto px-5 sm:px-10 py-5 flex items-center gap-2 text-xs text-amber-800"><AlertTriangle size={15}/> Staging preview — synthetic test data only. Not approved for clinical use.</footer>
 </main>
}
