import crypto from 'node:crypto';
import {getDb,CLINXEL_PROJECT_REF} from '../db/connection.js';
import {AUTH_UUID} from '../middleware/auth.js';
export class CredentialError extends Error{constructor(public status:number,message:string){super(message)}}
const fail=(status:number,message:string):never=>{throw new CredentialError(status,message)};
export async function lockIdentity(uid:string){await getDb().prepare("SELECT pg_advisory_xact_lock(hashtextextended('lotus-identity:'||?,0))").get(uid)}
export async function changeManagedCredentials(company:string|null,uid:string,body:any){
 const reason=typeof body.reason==='string'?body.reason.trim():'',email=typeof body.newEmail==='string'?body.newEmail.trim().toLowerCase():'',password=body.newPassword??'';
 if(!AUTH_UUID.test(uid)||!reason||reason.length>500||body.confirm!==true||(!email&&!password)||typeof password!=='string'||(password&&(password.length<12||password.length>128||password.trim()!==password||password!==body.confirmPassword))||(email&&(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email!==String(body.confirmEmail||'').trim().toLowerCase())))fail(400,'Enter matching new email and/or temporary password (12–128 characters), reason and confirmation.');
 await lockIdentity(uid);
 const db=getDb();if(!(await db.prepare('SELECT clinxel_platform.credential_scope(?,?) AS ok').get(company,uid))?.ok)fail(403,'Account is not exclusively managed by this sponsor. Shared or protected identities require platform support.');
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!key)fail(503,'Auth administration unavailable.');
 const url='https://'+CLINXEL_PROJECT_REF+'.supabase.co/auth/v1/admin/users/'+uid,headers={apikey:key!,Authorization:'Bearer '+key,'Content-Type':'application/json'};
 const old=await fetch(url,{method:'GET',headers,signal:AbortSignal.timeout(15000),redirect:'error'});if(!old.ok)fail(409,'Auth account could not be verified.');
 const current=await old.json();if(current.id!==uid||typeof current.email!=='string')fail(409,'Auth identity mismatch.');
 const next=email&&email!==String(current.email).toLowerCase()?email:null;
 if(!next&&!password)fail(400,'New email must differ from existing email.');
 // Local metadata and audit are staged in the same DB transaction; Auth rejection rolls them back.
 const updated=await db.prepare('SELECT clinxel_platform.credential_record(?,?,?,?,?,?,?) AS ok').get(company,uid,next,current.email,Boolean(password),reason,crypto.randomUUID());
 if(!updated?.ok)fail(403,'Credential update was not authorized.');
 let res:Response;try{res=await fetch(url,{method:'PUT',headers,body:JSON.stringify({...(next?{email:next,email_confirm:true}:{}),...(password?{password}:{}),app_metadata:{clinxel_password_change_required:password?true:current.app_metadata?.clinxel_password_change_required===true,clinxel_credential_epoch:crypto.randomUUID()}}),signal:AbortSignal.timeout(15000),redirect:'error'})}catch{fail(502,'Auth response interrupted. Contact platform support to verify the account before retrying.')}
 if(!res!.ok)fail(409,'Auth rejected the change (email may be in use). No directory change saved.');
 if(next){const user=await res!.json().catch(()=>null);if(user?.id!==uid||String(user?.email||'').toLowerCase()!==next)fail(502,'Auth email change could not be verified. Contact platform support before retrying.');}
 return {ok:true,emailChanged:Boolean(next),temporary:Boolean(password)};
}
