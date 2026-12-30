import { useEffect, useState } from 'react';
import { ShieldCheck, LockKeyhole, AlertTriangle } from 'lucide-react';
import { lazy,Suspense } from 'react';
import type {UserAccount} from './types';
const App=lazy(()=>import('./App'));
import { CLINXEL_EDGE_URL, CLINXEL_PROJECT_URL, setAccessToken, edgeUrl } from './lib/api';
type PublicConfig = { projectUrl: string; publishableKey: string; operatorConfigured: boolean };

export default function EdgeLogin() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState('');
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [session,setSession]=useState<{users:UserAccount[];currentUser:UserAccount}|null>(null);
  const [busy,setBusy] = useState(false);
  const signOut = () => {setAccessToken(''); setSession(null); setPassword('');};
  useEffect(() => {
    const expire = () => {signOut(); setError('Your session ended. Sign in again.');};
    window.addEventListener('clinxel-session-expired', expire);
    fetch(CLINXEL_EDGE_URL+'/config', {cache:'no-store',signal:AbortSignal.timeout(20000)}).then(async res => {
      if (!res.ok) throw new Error();
      const data = await res.json() as PublicConfig;
      if (data.projectUrl !== CLINXEL_PROJECT_URL || !data.publishableKey || data.publishableKey.startsWith('sb_secret_')) throw new Error();
      if (!data.operatorConfigured) {setError('Staging operator is not configured yet.'); return;}
      setConfig(data);
    }).catch(()=>setError('Secure backend unavailable. Please contact the study system administrator.'));
    return () => window.removeEventListener('clinxel-session-expired',expire);
  },[]);
  const signIn = async (e: React.FormEvent) => {
    e.preventDefault(); if (!config || busy) return;
    setBusy(true); setError('');
    void import('./App').catch(()=>{});
    try {
      const response = await fetch(CLINXEL_PROJECT_URL+'/auth/v1/token?grant_type=password',{
        method:'POST',headers:{apikey:config.publishableKey,'Content-Type':'application/json'},
        body:JSON.stringify({email,password}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),
      });
      setPassword('');
      const data=await response.json();
      if (!response.ok || typeof data.access_token !== 'string') throw new Error();
      // Verify permission on the backend before entering the clinical UI.
      const readSession=(regional:boolean)=>fetch(edgeUrl('/api/users',regional),{headers:{Authorization:'Bearer '+data.access_token},cache:'no-store',signal:AbortSignal.timeout(20000)});
      let verified:Response;
      try{verified=await readSession(true);}catch{verified=await readSession(false);}
      if([502,503,504].includes(verified.status))verified=await readSession(false);
      if(!verified.ok)throw new Error();
      const profile=await verified.json();
      if(!profile?.currentUser?.id)throw new Error();
      setAccessToken(data.access_token);setSession(profile);
    } catch {setAccessToken(''); setError('Sign-in unsuccessful. Check your credentials and staging access.');}
    finally {setBusy(false);}
  };
  if(session)return <Suspense fallback={<main className="p-8 text-slate-600" role="status">Opening authorized workspace…</main>}><App initialSession={session} onSignOut={signOut}/></Suspense>;
  return <main className="min-h-screen bg-slate-100 flex items-center justify-center p-5">
    <section className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200 p-7 space-y-5">
      <div className="flex items-center gap-3"><span className="p-3 rounded-xl bg-teal-50 text-teal-700"><ShieldCheck className="w-7 h-7"/></span><div><h1 className="font-bold text-xl text-navy-900">CLINXEL PMP – CRMS</h1><p className="text-xs text-slate-500">Authorized staging workspace</p></div></div>
      <div className="flex gap-2 rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900"><AlertTriangle className="w-4 h-4 shrink-0"/>Synthetic test data only. This system is not approved for clinical use.</div>
      <form onSubmit={signIn} className="space-y-4">
        <label className="block text-sm font-medium">Email<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-3 text-sm"/></label>
        <label className="block text-sm font-medium">Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-3 text-sm"/></label>
        {!config&&!error&&<p role="status" className="text-sm text-slate-500">Connecting to secure backend…</p>}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <button type="submit" disabled={!config||busy} className="flex gap-2 justify-center items-center w-full p-3 rounded-lg bg-teal-700 text-white font-semibold disabled:opacity-50"><LockKeyhole className="w-4 h-4"/>{busy?'Signing in…':'Sign in'}</button>
      </form>
      <p className="text-xs text-slate-500">Accounts are provisioned by the authorized administrator; public registration is not available here.</p>
    </section>
  </main>;
}
