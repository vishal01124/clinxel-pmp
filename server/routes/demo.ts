import {Router,type Request,type Response} from 'express';
import crypto from 'node:crypto';
import {Buffer} from 'node:buffer';
import {getDb,withActor,withTransaction} from '../db/connection.js';
import {resolveEdgeIdentity,AUTH_UUID} from '../middleware/auth.js';
import {parseSmartFields,cleanSmartData,type SmartField} from '../services/smartCrf.js';
export const demoOwnerRouter=Router(),demoPublicRouter=Router();
const S='clinxel_demo.',db=()=>getDb(),uid=()=>crypto.randomUUID(),token=()=>crypto.randomBytes(32).toString('hex'),hash=(s:string)=>crypto.createHash('sha256').update(s).digest('hex');
const validToken=(t:unknown):t is string=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
class Problem extends Error{constructor(public status:number,message:string){super(message)}}
function need(v:unknown,message:string,status=400):asserts v{if(!v)throw new Problem(status,message)}
const short=(v:unknown,n:number)=>typeof v==='string'&&v.trim().length<=n?v.trim():'';
const pwHash=(p:string,s:string)=>crypto.pbkdf2Sync(p,s,120000,32,'sha256').toString('hex');
const lock=async(id:string)=>db().prepare('SELECT pg_advisory_xact_lock(hashtextextended(?,19))').get(id);
const rows=(sql:string,...a:unknown[])=>db().prepare(sql).all(...a);
const one=(sql:string,...a:unknown[])=>db().prepare(sql).get(...a);
const run=(sql:string,...a:unknown[])=>db().prepare(sql).run(...a);
const fail=(e:unknown,res:Response)=>e instanceof Problem?res.status(e.status).json({error:e.message}):res.status(500).json({error:'Demo operation failed. No change confirmed.'});
const noLink='Demo link is unavailable, expired or revoked.';
type Form={code:string;title:string;visit_code:string;fields:SmartField[]};
function forms(raw:unknown):Form[]{
 need(Array.isArray(raw)&&raw.length>=1&&raw.length<=30,'Select 1–30 forms.');
 const used=new Set<string>();
 return raw.map(f=>{const code=short(f?.code,50).toUpperCase(),title=short(f?.title,120),visit_code=short(f?.visit_code,50)||'Unscheduled';need(/^[A-Z0-9_-]+$/.test(code)&&title&&!used.has(code),'Each form requires a unique valid code and title.');used.add(code);
 let fields:SmartField[];try{fields=parseSmartFields(f.fields)}catch(e){throw new Problem(400,title+': '+(e as Error).message)}
 // Source excerpts may include confidential protocol material. Do not publish them.
 const strip=(field:SmartField):SmartField=>{const {source,formula_ref,...rest}=field;return {...rest,...(formula_ref?{formula_ref:"Configured calculation"}:{}),...(rest.columns?{columns:rest.columns.map(strip)}:{})}};
 return {code,title,visit_code,fields:fields.map(strip)};
 });
}
function snapshot(p:any):Form[]{return typeof p.snapshot==='string'?JSON.parse(p.snapshot):p.snapshot}
function summary(p:any){return {id:p.id,title:p.title,active:p.active,expires_at:p.expires_at,created_at:p.created_at,passwordProtected:!!p.password_hash,forms:snapshot(p)}}
function owner(handler:(a:string,req:Request)=>Promise<any>){return async(req:Request,res:Response)=>{try{
 need(process.env.PMP_MODE==='edge-staging','Hosted staging only.',403);const identity=await resolveEdgeIdentity(req.headers.authorization);need(identity,'Authorized sign in required.',401);need(!identity.passwordChangeRequired,'Change temporary password first.',403);
 const result=await withActor(identity.id,()=>withTransaction(async()=>{
 const legacy=(await one('SELECT clinxel_pmp.clinxel_actor_role() AS role'))?.role;
 const admin=await one("SELECT 1 AS ok FROM clinxel_platform.company_users WHERE user_id=? AND active AND role='Sponsor Admin' LIMIT 1",identity.id);
 need(legacy==='Sponsor'||(legacy==='System Administrator'&&identity.id===process.env.CLINXEL_STAGING_OPERATOR_ID)||admin,'Sponsor administrator access required.',403);
 return handler(identity.id,req);
 }));res.json(result);
 }catch(e){fail(e,res)}}}
async function owned(a:string,id:unknown){need(typeof id==='string'&&AUTH_UUID.test(id),'Demo project not found.',404);await lock(id);const p=await one('SELECT * FROM '+S+'projects WHERE id=? AND owner_id=?',id,a);need(p,'Demo project not found.',404);return p}
function shareSettings(b:any){const days=Number(b.days),password=b.password??'';need(Number.isInteger(days)&&days>=1&&days<=30,'Choose 1–30 days.');need(typeof password==='string'&&(password===''||password.length>=12&&password.length<=128),'Optional password must be 12–128 characters.');const salt=password?token():null;return {expires:new Date(Date.now()+days*86400000).toISOString(),salt,digest:salt?pwHash(password,salt):null};}
demoOwnerRouter.get('/',owner(async(a)=>({projects:(await rows('SELECT * FROM '+S+'projects WHERE owner_id=? ORDER BY created_at DESC',a)).map(summary)})));
demoOwnerRouter.post('/',owner(async(a,req)=>{const b=req.body||{},title=short(b.title,120);need(title&&b.syntheticOnly===true,'Title and synthetic-only confirmation required.');
 const fs=forms(b.forms);need(JSON.stringify(fs).length<=180000,'Form snapshot is too large.');const settings=shareSettings(b);await lock(a);need(Number((await one('SELECT count(*)::int AS n FROM '+S+'projects WHERE owner_id=?',a))?.n)<10,'Maximum 10 demo projects.',409);
 const id=uid(),secret=token();await run('INSERT INTO '+S+'projects(id,owner_id,title,snapshot,token_hash,password_salt,password_hash,expires_at) VALUES (?,?,?,?::jsonb,?,?,?,?::timestamptz)',id,a,title,JSON.stringify(fs),hash(secret),settings.salt,settings.digest,settings.expires);return {id,token:secret};
}));
demoOwnerRouter.get('/:id',owner(async(a,req)=>{const p=await owned(a,req.params.id);return {project:summary(p),subjects:await rows('SELECT id,code,created_at FROM '+S+'subjects WHERE project_id=? ORDER BY created_at',p.id),entries:await rows('SELECT subject_id,form_code,data,updated_at FROM '+S+'entries WHERE project_id=? ORDER BY subject_id,form_code',p.id),feedback:await rows('SELECT id,subject_id,form_code,field_key,message,created_at FROM '+S+'feedback WHERE project_id=? ORDER BY created_at DESC',p.id)};}));
demoOwnerRouter.post('/:id/rotate',owner(async(a,req)=>{const p=await owned(a,req.params.id),s=shareSettings(req.body||{}),secret=token();await run('UPDATE '+S+'projects SET token_hash=?,password_salt=?,password_hash=?,expires_at=?::timestamptz,active=true WHERE id=?',hash(secret),s.salt,s.digest,s.expires,p.id);await run('UPDATE '+S+'attempts SET failures=0,blocked_until=NULL WHERE project_id=?',p.id);return {token:secret};}));
demoOwnerRouter.post('/:id/revoke',owner(async(a,req)=>{const p=await owned(a,req.params.id);await run('UPDATE '+S+'projects SET active=false WHERE id=?',p.id);return {ok:true};}));
demoOwnerRouter.post('/:id/reset',owner(async(a,req)=>{const p=await owned(a,req.params.id);need(req.body?.confirm==='RESET','Reset confirmation required.');await run('DELETE FROM '+S+'subjects WHERE project_id=?',p.id);await run('UPDATE '+S+'attempts SET subjects_created=0 WHERE project_id=?',p.id);return {ok:true};}));
demoOwnerRouter.post('/:id/delete',owner(async(a,req)=>{const p=await owned(a,req.params.id);need(req.body?.confirm==='DELETE','Delete confirmation required.');await run('DELETE FROM '+S+'projects WHERE id=?',p.id);return {ok:true};}));
function publicEndpoint(handler:(p:any,b:any)=>Promise<any>){return async(req:Request,res:Response)=>{try{
 need(process.env.PMP_MODE==='edge-staging','Hosted staging only.',403);const b=req.body||{};need(validToken(b.token),noLink,404);
 const digest=hash(b.token);
 const result=await withActor('demo:'+digest,()=>withTransaction(async()=>{
  let p=await one('SELECT * FROM '+S+'projects WHERE token_hash=? AND active AND expires_at>now()',digest);need(p,noLink,404);await lock(String(p.id));
  p=await one('SELECT * FROM '+S+'projects WHERE token_hash=? AND active AND expires_at>now()',digest);need(p,noLink,404);
  if(p.password_hash){
   const attempt=await one('SELECT failures,blocked_until FROM '+S+'attempts WHERE project_id=?',p.id);
   if(attempt?.blocked_until&&new Date(String(attempt.blocked_until)).getTime()>Date.now())return {denied:429,error:'Too many attempts. Try again in one minute.'};
   if(typeof b.password!=='string'||b.password.length===0||b.password.length>128)return {denied:401,error:'Demo password required.'};
   const correct=crypto.timingSafeEqual(Buffer.from(pwHash(b.password,String(p.password_salt)),'hex'),Buffer.from(String(p.password_hash),'hex'));
   if(!correct){const failures=attempt?.blocked_until?1:Number(attempt?.failures||0)+1;await run('INSERT INTO '+S+'attempts(project_id,failures,blocked_until) VALUES (?,?,?::timestamptz) ON CONFLICT(project_id) DO UPDATE SET failures=EXCLUDED.failures,blocked_until=EXCLUDED.blocked_until',p.id,failures,failures>=8?new Date(Date.now()+60000).toISOString():null);return {denied:401,error:'Incorrect demo password.'};}
   if(attempt)await run('UPDATE '+S+'attempts SET failures=0,blocked_until=NULL WHERE project_id=?',p.id);
  }
  await one("SELECT set_config('clinxel.demo_subject',?,true)",validToken(b.subjectToken)?hash(b.subjectToken):'');
  return handler(p,b);
 }));
 if(result.denied)res.status(result.denied).json({error:result.error});else res.json(result);
 }catch(e){fail(e,res)}}}
async function subject(p:any,b:any){need(validToken(b.subjectToken),'Create a synthetic subject first.',400);const s=await one('SELECT id,code FROM '+S+'subjects WHERE project_id=? AND cap_hash=?',p.id,hash(b.subjectToken));need(s,'Synthetic subject unavailable. Create a new subject.',404);return s}
function form(p:any,b:any){const f=snapshot(p).find(f=>f.code===b.form_code);need(f,'Form not found.',404);return f}
demoPublicRouter.post('/open',publicEndpoint(async(p,b)=>{let own=null,entries:any[]=[];if(validToken(b.subjectToken)){own=await one('SELECT id,code FROM '+S+'subjects WHERE project_id=? AND cap_hash=?',p.id,hash(b.subjectToken))||null;if(own)entries=await rows('SELECT form_code,data,updated_at FROM '+S+'entries WHERE project_id=? AND subject_id=?',p.id,own.id);}return {title:p.title,expires_at:p.expires_at,forms:snapshot(p),subject:own,entries};}));
demoPublicRouter.post('/subject',publicEndpoint(async(p,b)=>{need(b.syntheticOnly===true,'Confirm synthetic-only use.');const quota=await one('SELECT subjects_created FROM '+S+'attempts WHERE project_id=?',p.id);need(Number(quota?.subjects_created||0)<50,'Demo subject limit reached. Contact the owner.',429);await run('INSERT INTO '+S+'attempts(project_id,subjects_created) VALUES (?,1) ON CONFLICT(project_id) DO UPDATE SET subjects_created=clinxel_demo.attempts.subjects_created+1',p.id);const secret=token(),id=uid(),code='DEMO-'+crypto.randomBytes(8).toString('hex').toUpperCase();await one("SELECT set_config('clinxel.demo_subject',?,true)",hash(secret));await run('INSERT INTO '+S+'subjects(id,project_id,code,cap_hash) VALUES (?,?,?,?)',id,p.id,code,hash(secret));return {subject:{id,code},subjectToken:secret};}));
demoPublicRouter.post('/submit',publicEndpoint(async(p,b)=>{need(b.syntheticOnly===true,'Confirm synthetic-only use.');const s=await subject(p,b),f=form(p,b);let data;try{data=cleanSmartData(f.fields,b.data,true)}catch(e){throw new Problem(400,(e as Error).message)}need(JSON.stringify(data).length<=12000,'Form response is too large.');await run('INSERT INTO '+S+'entries(project_id,subject_id,form_code,data) VALUES (?,?,?,?::jsonb) ON CONFLICT(project_id,subject_id,form_code) DO UPDATE SET data=EXCLUDED.data,updated_at=now()',p.id,s.id,f.code,JSON.stringify(data));return {ok:true,data};}));
demoPublicRouter.post('/feedback',publicEndpoint(async(p,b)=>{need(b.syntheticOnly===true,'Confirm synthetic-only use.');const s=await subject(p,b),f=form(p,b),key=short(b.field_key,85),message=short(b.message,1000);need(message&&(key==='FORM'||f.fields.some(x=>x.key===key||x.columns?.some(c=>x.key+'.'+c.key===key))),'Select a valid question or form and enter feedback.');need(Number((await one('SELECT count(*)::int AS n FROM '+S+'feedback WHERE project_id=? AND subject_id=?',p.id,s.id))?.n)<50,'Feedback limit reached.',429);await run('INSERT INTO '+S+'feedback(id,project_id,subject_id,form_code,field_key,message) VALUES (?,?,?,?,?,?)',uid(),p.id,s.id,f.code,key,message);return {ok:true};}));
