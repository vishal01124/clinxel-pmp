/** Explicit one-time VILOKZENT synthetic cohort provisioning. Not a public endpoint. */
import pg from 'pg';
import {readFileSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomBytes,publicEncrypt,constants,createHash} from 'node:crypto';
import {actor,definitions,demoAccounts,sponsorId,stable,seedSql} from './demo-fixtures.js';
const project='evtbgljzklntydjgwqtc';
let db:pg.Client|undefined,step='configuration';
async function main(){
 const uri=new URL(process.env.CLINXEL_DATABASE_URL||'');
 if(!['postgresql:','postgres:'].includes(uri.protocol)||uri.username!=='postgres.'+project||uri.hostname!=='aws-1-eu-west-2.pooler.supabase.com'||uri.port!=='5432'||uri.pathname!=='/postgres'||!uri.password)throw Error();
 uri.search='';db=new pg.Client({connectionString:uri.toString(),ssl:{ca:readFileSync(process.env.PMP_DB_CA_FILE!,'utf8'),rejectUnauthorized:true},connectionTimeoutMillis:15000});await db.connect();
 step='seed synthetic cohort';
 await db.query('BEGIN');await db.query(seedSql());const counts=(await db.query('SELECT count(*)::int AS studies,(SELECT count(*)::int FROM clinxel_platform.subjects p JOIN clinxel_platform.studies s ON s.id=p.study_id WHERE s.sponsor_id=$1 AND s.code=ANY($2)) AS subjects FROM clinxel_platform.studies WHERE sponsor_id=$1 AND code=ANY($2)',[sponsorId,definitions.map(d=>d.code)])).rows[0];
 if(counts.studies!==5||counts.subjects!==250)throw Error();
 await db.query('COMMIT');
 console.log('Synthetic cohort verified: 5 studies, 250 subjects.');
 step='one-time auth provisioning';
 const current=(await db.query('SELECT count(*)::int AS n FROM clinxel_platform.company_users WHERE company_id=$1',[sponsorId])).rows[0];
 if(current.n>0){console.log('Demo sponsor is already assigned. Existing credentials were not reset.');return;}
 // Create the reserved synthetic users only through a short-lived Edge Function.
 // No service-role key is returned to the runner or stored in the repository.
 if(!process.env.SUPABASE_ACCESS_TOKEN)throw Error();
 const credential='VzDemo!'+randomBytes(16).toString('base64url');
 const encrypted=publicEncrypt({key:readFileSync('scripts/demo-cohort-public.pem'),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(credential)).toString('base64');
 console.log('DEMO_CREDENTIAL_ENCRYPTED='+encrypted);
 const auth='https://'+project+'.supabase.co/auth/v1';
 const anon='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV2dGJnbGp6a2xudHlkamd3cXRjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1MzM3NjcsImV4cCI6MjExNDEwOTc2N30.jjtn-kTbfIBcBsC3VowUX2zO9knfyVLHRysozSWR08M'; // This is the public client key, never a privileged key.
 const attached:{userId:string;account:typeof demoAccounts[number]}[]=[];
 const existing=await db.query('SELECT count(*)::int AS n FROM auth.users WHERE lower(email)=ANY($1)',[demoAccounts.map(a=>a.email)]);
 if(existing.rows[0].n!==0)throw Error();
 const nonce=randomBytes(32).toString('hex'),hash=createHash('sha256').update(nonce).digest('hex');
 const name='vz-demo-bootstrap-'+randomBytes(6).toString('hex'),directory='supabase/functions/'+name,expires=Date.now()+10*60*1000;
 const code=`const expected=${JSON.stringify(hash)}, expires=${expires}, emails=${JSON.stringify(demoAccounts.map(a=>a.email))};
 Deno.serve(async(req)=>{
  const response=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
  if(req.method!=='POST'||Date.now()>expires)return response(404,{error:'Unavailable'});
  const token=req.headers.get('x-vz-bootstrap')||'';
  if(!/^[a-f0-9]{64}$/.test(token))return response(404,{error:'Unavailable'});
  const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(x=>x.toString(16).padStart(2,'0')).join('');
  let diff=0;for(let i=0;i<64;i++)diff|=digest.charCodeAt(i)^expected.charCodeAt(i);
  if(diff!==0)return response(404,{error:'Unavailable'});
  const body=await req.json().catch(()=>null);
  if(!body||typeof body.password!=='string'||!/^VzDemo![A-Za-z0-9_-]{20,40}$/.test(body.password))return response(400,{error:'Invalid synthetic credential'});
  const base=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(base!=='https://${project}.supabase.co'||!key)return response(503,{error:'Wrong project'});
  const users=[];
  for(const email of emails){
   const result=await fetch(base+'/auth/v1/admin/users',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({email,password:body.password,email_confirm:true,app_metadata:{vilokzent_demo_2027:true,clinxel_password_change_required:false}}),signal:AbortSignal.timeout(10000),redirect:'error'});
   if(!result.ok)return response(409,{error:'Reserved demo user creation failed',created:users.length});
   const user=await result.json();if(user.email!==email||!user.id||!user.email_confirmed_at)return response(409,{error:'Identity mismatch',created:users.length});
   users.push({id:user.id,email});
  }
  return response(200,{count:users.length});
 });`;
 mkdirSync(directory,{recursive:true});writeFileSync(directory+'/index.ts',code,{mode:0o600});
 let deployed=false;
 try{
  step='deploy time-limited isolated auth bootstrap';
  const deploy=spawnSync('supabase',['functions','deploy',name,'--project-ref',project,'--no-verify-jwt','--use-api'],{encoding:'utf8',timeout:120000});
  if(deploy.status!==0)throw Error();deployed=true;
  step='invoke bounded auth bootstrap';
  const endpoint='https://'+project+'.supabase.co/functions/v1/'+name;
  const res=await fetch(endpoint,{method:'POST',headers:{'x-vz-bootstrap':nonce,'Content-Type':'application/json'},body:JSON.stringify({password:credential}),redirect:'error',signal:AbortSignal.timeout(120000)});
  if(!res.ok){console.error('Isolated bootstrap HTTP '+res.status);throw Error();}
  const result=await res.json() as any;if(result.count!==demoAccounts.length)throw Error();
 }finally{
  if(deployed){const cleanup=spawnSync('supabase',['functions','delete',name,'--project-ref',project,'--yes'],{encoding:'utf8',timeout:120000});if(cleanup.status!==0)console.error('Temporary helper cleanup was not confirmed; hard expiry prevents subsequent requests.');else console.log('Time-limited synthetic identity bootstrap removed.');}
  rmSync(directory,{recursive:true,force:true});
 }
 step='verify reserved synthetic identities';
 const created=await db.query("SELECT id::text,email FROM auth.users WHERE lower(email)=ANY($1) AND raw_app_meta_data->>'vilokzent_demo_2027'='true' AND email_confirmed_at IS NOT NULL",[demoAccounts.map(a=>a.email)]);
 if(created.rows.length!==demoAccounts.length)throw Error();
 for(const account of demoAccounts){const user=created.rows.find(u=>u.email===account.email);if(!user)throw Error();attached.push({userId:user.id,account});}
 step='assign study-scoped demo roles';
 await db.query('BEGIN');
 for(const {userId,account} of attached){
  if(account.role==='Sponsor Admin'){await db.query('INSERT INTO clinxel_platform.company_users(company_id,user_id,full_name,email,role,created_by) VALUES ($1,$2,$3,$4,$5,$6)',[sponsorId,userId,account.name,account.email,account.role,actor]);continue;}
  for(const st of definitions)for(const letter of account.site===1?['A']:account.site===2?['B']:['A','B']){
   const sid=stable(st.code),site=stable(st.code+':'+letter);
   await db.query('INSERT INTO clinxel_platform.study_users(id,study_id,sponsor_id,site_id,user_id,full_name,email,role,valid_to,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,current_date+365,$9)',[stable(st.code+':'+letter+':'+account.email),sid,sponsorId,site,userId,account.name,account.email,account.role,actor]);
  }
 }
 await db.query('COMMIT');
 step='live Auth and scoped API access';
 for(const {userId,account} of attached){
  const r=await fetch(auth+'/token?grant_type=password',{method:'POST',headers:{apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({email:account.email,password:credential}),signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error();const session=await r.json() as any;if(session.user?.id!==userId||!session.access_token)throw Error();
  const portal=account.role==='Sponsor Admin'?'sponsor':['PI','CRC'].includes(account.role)?'site':'cro';const base='https://'+project+'.supabase.co/functions/v1/clinxel-api/platform';const h={Authorization:'Bearer '+session.access_token};
  const sessionResponse=await fetch(base+'/session?portal='+portal,{headers:h,signal:AbortSignal.timeout(30000)});if(!sessionResponse.ok)throw Error();
  const p=await sessionResponse.json() as any;if(p.currentUser?.id!==userId)throw Error();
 }
 console.log('All ten demo accounts verified with Supabase Auth and platform portal.');

}
try{await main()}catch{if(db)await db.query('ROLLBACK').catch(()=>{});console.error('Demo provisioning incomplete at '+step+'. No credentials or patient values printed.');process.exitCode=1;}finally{if(db)await db.end().catch(()=>{});}
