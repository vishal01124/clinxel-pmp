/** Explicit one-time VILOKZENT synthetic cohort provisioning. Not a public endpoint. */
import pg from 'pg';
import {readFileSync} from 'node:fs';
import {randomBytes,publicEncrypt,constants} from 'node:crypto';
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
 const access=process.env.SUPABASE_ACCESS_TOKEN;if(!access)throw Error();
 const keysResponse=await fetch('https://api.supabase.com/v1/projects/'+project+'/api-keys?reveal=true',{headers:{Authorization:'Bearer '+access},redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!keysResponse.ok){console.error('Auth key access unavailable (HTTP '+keysResponse.status+'); synthetic cohort remains saved.');throw Error();}
 const keys=await keysResponse.json() as any[];
 const service=keys.find(k=>k.name==='service_role'&&!k.disabled)?.api_key;
 const anon=keys.find(k=>k.name==='anon'&&!k.disabled)?.api_key;
 if(typeof service!=='string'||typeof anon!=='string')throw Error();
 const credential='VzDemo!'+randomBytes(16).toString('base64url');
 // Ciphertext only in CI. The ephemeral key is kept outside the repository.
 const encrypted=publicEncrypt({key:readFileSync('scripts/demo-cohort-public.pem'),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(credential)).toString('base64');
 console.log('DEMO_CREDENTIAL_ENCRYPTED='+encrypted);
 const auth='https://'+project+'.supabase.co/auth/v1';
 const headers={apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'};
 const attached:{userId:string;account:typeof demoAccounts[number]}[]=[];
 // Verify no unrelated identity is present before creating any. Never reset an existing identity.
 const existing=await db.query('SELECT count(*)::int AS n FROM auth.users WHERE lower(email)=ANY($1)',[demoAccounts.map(a=>a.email)]);
 if(existing.rows[0].n!==0)throw Error();
 for(const account of demoAccounts){
  step='create isolated account '+account.role;
  const r=await fetch(auth+'/admin/users',{method:'POST',headers,body:JSON.stringify({email:account.email,password:credential,email_confirm:true,app_metadata:{vilokzent_demo_2027:true,clinxel_password_change_required:false}}),redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error();const u=await r.json() as any;if(!u.id||u.email!==account.email||!u.email_confirmed_at)throw Error();
  attached.push({userId:u.id,account});
 }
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
