import {parseSmartFields,cleanSmartData,smartFieldPaths,isSmartDefinition,type SmartField as Field} from '../services/smartCrf.js';
import {Router,Request,Response} from 'express';
import crypto from 'node:crypto';
import {Buffer} from 'node:buffer';
import {getDb,withActor,withTransaction,CLINXEL_PROJECT_REF} from '../db/connection.js';
import {changeManagedCredentials,CredentialError,lockIdentity} from '../services/credentialAdmin.js';
import {resolveEdgeIdentity,AUTH_UUID} from '../middleware/auth.js';

export const platformRouter=Router();
const S='clinxel_platform.',db=()=>getDb(),id=()=>crypto.randomUUID();
type Actor={id:string;passwordChangeRequired:boolean};
const roles=['CRC','PI','CRA','PM','DM','QA','Medical Monitor','Finance'];
const editors=['CRC','PI'],monitors=['CRA','DM'],clinical=[...editors,...monitors,'QA','Medical Monitor'];
const txt=(x:unknown,n=200)=>typeof x==='string'&&x.trim().length<=n?x.trim():'';
const code=(x:unknown)=>{const v=txt(x,50).toUpperCase();return /^[A-Z0-9_-]{1,50}$/.test(v)?v:''};
const day=()=>new Date().toISOString().slice(0,10);
const date=(x:unknown)=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const whole=(x:unknown)=>Number.isInteger(Number(x))&&Number(x)>0&&Number(x)<=100000;
class Problem extends Error{constructor(public status:number,message:string){super(message)}}
function need(v:unknown,msg='Not authorized.',status=403):asserts v{if(!v)throw new Problem(status,msg)}
const one=(table:string,where:string,...args:unknown[])=>db().prepare('SELECT * FROM '+S+table+' WHERE '+where).get(...args);
const all=(table:string,where:string,args:unknown[]=[],order='')=>db().prepare('SELECT * FROM '+S+table+' WHERE '+where+(order?' ORDER BY '+order:'')+' LIMIT 500').all(...args);
const op=(a:Actor)=>a.id===process.env.CLINXEL_STAGING_OPERATOR_ID;
const can=async(fn:string,...args:unknown[])=>Boolean((await db().prepare('SELECT '+S+fn+'('+args.map(()=>'?').join(',')+') AS ok').get(...args))?.ok);
const admin=async(study:string)=>can('study_admin',study);
async function study(studyId:string,lock=false){if(lock)await db().prepare('SELECT pg_advisory_xact_lock(hashtextextended(?,0))').get(studyId);const x=await one('studies','id=?',studyId);need(x,'Study not found.',404);return x}
async function active(studyId:string){const st=await study(studyId,true);need(st.status==='Active','Study must be active and unlocked.',423);return st}
async function design(studyId:string){const st=await study(studyId,true);need(st.status==='Draft','Only draft study configuration is editable.',423);return st}
async function siteRole(a:Actor,studyId:string,siteId:string|null,permitted:string[]){return (await all('study_users','study_id=? AND user_id=? AND active AND valid_to>=CURRENT_DATE'+(siteId?' AND site_id=?':''),siteId?[studyId,a.id,siteId]:[studyId,a.id])).some(x=>permitted.includes(String(x.role)))}
async function log(a:Actor,studyId:string,siteId:string|null,action:string,entity:string,reason=''){await db().prepare('INSERT INTO '+S+'audit(id,study_id,site_id,actor_id,action,entity_id,reason) VALUES (?,?,?,?,?,?,?)').run(id(),studyId,siteId,a.id,action,entity,reason)}
function endpoint(handler:(a:Actor,req:Request)=>Promise<any>,allowTemporary=false){return async(req:Request,res:Response)=>{
 try{
  if(process.env.PMP_MODE!=='edge-staging')throw new Problem(403,'Hosted staging only.');
  const a=await resolveEdgeIdentity(req.headers.authorization);need(a,'Authorized sign in required.',401);
  if(a.passwordChangeRequired&&!allowTemporary)throw new Problem(403,'Change temporary password first.');
  const result=await withActor(a.id,()=>withTransaction(async()=>{if(op(a))need(await can('operator'),'Platform operator account suspended.',403);return handler(a,req)}));
  res.json(result);
 }catch(e){if(e instanceof Problem||e instanceof CredentialError)res.status(e.status).json({error:e.message});else res.status(500).json({error:'Platform operation failed. No change confirmed.'});}
}}
async function profile(a:Actor){
 const companies=await all('company_users','user_id=? AND active',[a.id]);
 const grants=await all('study_users','user_id=? AND active AND valid_to>=CURRENT_DATE',[a.id]);
 need(op(a)||companies.length||grants.length,'No platform delegation. Ask your sponsor administrator.',403);
 const first=companies[0]||grants[0];
 const portals=[...new Set([...(op(a)?['owner']:[]),...(op(a)||companies.length?['sponsor']:[]),...grants.map(x=>editors.includes(String(x.role))?'site':'cro')])];
 return {currentUser:{id:a.id,full_name:first?.full_name||'Platform administrator',email:first?.email||'',role:op(a)?'System Administrator':companies.length?'Sponsor':editors.includes(String(first?.role))?'Clinical Research Coordinator':'Clinical Research Associate',organization:'VILOKZENT',passwordChangeRequired:a.passwordChangeRequired},users:[],portals,operator:op(a),memberships:companies,grants};
}
platformRouter.get('/session',endpoint(async(a,req)=>{const p=await profile(a);if(req.query.portal)need(p.portals.includes(String(req.query.portal)),'This account belongs to a different portal.');return p},true));
const authBase='https://'+CLINXEL_PROJECT_REF+'.supabase.co/auth/v1';
const secretHeaders=()=>{const key=process.env.SUPABASE_SERVICE_ROLE_KEY;need(key,'Auth administration unavailable.',503);return {apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'}};
async function authAccount(b:any){
 const email=txt(b.email,254).toLowerCase(),name=txt(b.full_name,120),uid=txt(b.auth_uid,36),password=txt(b.password,128);
 need(/^\S+@\S+\.\S+$/.test(email)&&name,'Valid name and email required.',400);
 need(uid?AUTH_UUID.test(uid):password.length>=12,'Confirmed existing Auth UID or temporary password of 12+ characters required.',400);
 if(uid)await lockIdentity(uid);
 const response=await fetch(authBase+'/admin/users'+(uid?'/'+uid:''),{method:uid?'GET':'POST',headers:secretHeaders(),...(uid?{}:{body:JSON.stringify({email,password,email_confirm:true,app_metadata:{clinxel_password_change_required:true,clinxel_credential_epoch:id()}})}),signal:AbortSignal.timeout(15000),redirect:'error'});
 need(response.ok,'Account already exists or could not be provisioned. Link its confirmed Auth UID.',409);
 const user=await response.json();need(AUTH_UUID.test(String(user.id))&&String(user.email).toLowerCase()===email&&user.email_confirmed_at,'Confirmed Auth identity mismatch.',409);
 if(!uid)await lockIdentity(String(user.id));return {uid:String(user.id),email,name};
}
async function passwordProof(a:Actor,email:string,password:unknown){
 need(typeof password==='string'&&password.length>0&&password.length<=512&&email,'Password confirmation required.',400);
 const key=process.env.SUPABASE_ANON_KEY||process.env.CLINXEL_PUBLISHABLE_KEY;need(key,'Authentication unavailable.',503);
 const res=await fetch(authBase+'/token?grant_type=password',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email,password}),signal:AbortSignal.timeout(15000),redirect:'error'});
 need(res.ok&&(await res.json()).user?.id===a.id,'Password confirmation failed.',403);
}
platformRouter.post('/password',endpoint(async(a,req)=>{
 const p=await profile(a);let email=String(p.currentUser.email||'');
 if(op(a)&&!email)email=String((await db().prepare('SELECT email FROM clinxel_pmp.users WHERE id=?').get(a.id))?.email||'');
 const b=req.body||{},password=txt(b.newPassword,128);need(password.length>=12&&password!==b.currentPassword,'Enter a different password, at least 12 characters.',400);await passwordProof(a,email,b.currentPassword);
 const response=await fetch(authBase+'/admin/users/'+a.id,{method:'PUT',headers:secretHeaders(),body:JSON.stringify({password,app_metadata:{clinxel_password_change_required:false,clinxel_credential_epoch:id()}}),signal:AbortSignal.timeout(15000),redirect:'error'});
 need(response.ok,'Password change not confirmed.',409);return {ok:true};
},true));
// Commercial controls are deliberately separate from treatment, audit and existing clinical record access.
const defaultCommercial={plan:'Standard',state:'Active',expires_on:null,finance_enabled:true,etmf_enabled:true,analysis_enabled:true,revision:0};
const defaultBranding={display_name:'',accent:'#0F766E',logo:null,revision:0};
async function commercialLock(cid:string){await db().prepare("SELECT pg_advisory_xact_lock(hashtextextended(?,1))").get(cid)}
async function settings(cid:string){
 const row=await db().prepare('SELECT company_id,plan,state,expires_on::text AS expires_on,finance_enabled,etmf_enabled,analysis_enabled,revision FROM '+S+'commercial_settings WHERE company_id=?').get(cid);
 const config={...defaultCommercial,...row};
 return {...config,effective_state:config.state==='Suspended'?'Suspended':config.expires_on&&String(config.expires_on)<day()?'Expired':'Active'};
}
async function branding(cid:string){return {...defaultBranding,...await db().prepare('SELECT display_name,accent,logo,revision FROM '+S+'company_branding WHERE company_id=?').get(cid)}}
async function commercialEvent(a:Actor,cid:string,action:string,entity:string,reason:string,changes:Record<string,unknown>={}){
 await db().prepare('INSERT INTO '+S+'commercial_events(id,company_id,actor_id,action,entity_id,reason,changes) VALUES (?,?,?,?,?,?,?::jsonb)').run(id(),cid,a.id,action,entity,reason,JSON.stringify(changes));
}
async function sponsorCompany(cid:string){need(await one('companies',"id=? AND kind='Sponsor'",cid),'Sponsor not found.',404)}
async function commercialGate(cid:string,flag?:'finance_enabled'|'etmf_enabled'|'analysis_enabled'){
 await commercialLock(cid);const c=await settings(cid);
 need(c.effective_state==='Active','Subscription is '+c.effective_state.toLowerCase()+'. Contact the platform owner for new-study or optional-module access.',423);
 if(flag)need(c[flag],'This optional module is disabled for new records. Existing records remain accessible.',423);
}
platformRouter.get('/commercial',endpoint(async(a)=>{
 const own=op(a);const p=await profile(a);const allowed=p.memberships.filter(x=>x.role==='Sponsor Admin').map(x=>x.company_id);
 need(own||allowed.length>0);
 const companies=(await all('companies',"kind='Sponsor'",[],'name')).filter(c=>own||allowed.includes(c.id));
 const rows=await Promise.all(companies.map(async c=>{
  const cid=String(c.id);
  const usage=await db().prepare(`SELECT
   (SELECT count(*)::int FROM ${S}studies WHERE sponsor_id=?) AS studies,
   (SELECT count(*)::int FROM ${S}studies WHERE sponsor_id=? AND status='Active') AS active_studies,
   (SELECT count(*)::int FROM ${S}companies WHERE owner_sponsor_id=? AND kind='CRO') AS cros,
   (SELECT count(*)::int FROM (SELECT user_id FROM ${S}company_users WHERE company_id=? AND active UNION SELECT user_id FROM ${S}study_users WHERE sponsor_id=? AND active AND valid_to>=CURRENT_DATE) AS members) AS delegated_users`).get(cid,cid,cid,cid,cid);
  return {id:cid,name:c.name,code:c.code,subscription:await settings(cid),branding:await branding(cid),usage};
 }));
 const tickets=(await all('support_tickets','true',[],'updated_at DESC')).filter(t=>own||allowed.includes(t.company_id));
 const events=(await all('commercial_events','true',[],'created_at DESC')).filter(t=>own||allowed.includes(t.company_id)).slice(0,100);
 return {owner:own,companies:rows,tickets,events,checkedAt:new Date().toISOString()};
}));
platformRouter.post('/commercial/:id/subscription',endpoint(async(a,req)=>{
 need(op(a),'Platform owner required.');const cid=String(req.params.id),b=req.body||{};await sponsorCompany(cid);await commercialLock(cid);
 const prev=await settings(cid),plan=b.plan,state=b.state,expiry=b.expires_on||null,reason=txt(b.reason,500);
 need(['Trial','Standard','Enterprise'].includes(plan)&&['Active','Suspended'].includes(state)&&(!expiry||date(expiry))&&reason&&['finance_enabled','etmf_enabled','analysis_enabled'].every(k=>typeof b[k]==='boolean'),'Plan, state, valid expiry, module flags and reason required.',400);
 need(b.expectedRevision===prev.revision,'Subscription changed. Refresh and try again.',409);
 const args=[plan,state,expiry,b.finance_enabled,b.etmf_enabled,b.analysis_enabled,a.id];
 if(prev.revision===0)await db().prepare('INSERT INTO '+S+'commercial_settings(company_id,plan,state,expires_on,finance_enabled,etmf_enabled,analysis_enabled,updated_by) VALUES (?,?,?,?,?,?,?,?)').run(cid,...args);
 else await db().prepare('UPDATE '+S+'commercial_settings SET plan=?,state=?,expires_on=?,finance_enabled=?,etmf_enabled=?,analysis_enabled=?,updated_by=?,revision=revision+1,updated_at=now() WHERE company_id=?').run(...args,cid);
 const next=await settings(cid);await commercialEvent(a,cid,'SUBSCRIPTION_UPDATED',cid,reason,{previous:prev,next});return next;
}));
platformRouter.post('/commercial/:id/branding',endpoint(async(a,req)=>{
 const cid=String(req.params.id),b=req.body||{};need(op(a)||await can('company_admin',cid));await sponsorCompany(cid);await commercialLock(cid);
 const prev=await branding(cid),name=txt(b.display_name,120),accent=txt(b.accent,7),reason=txt(b.reason,500);
 need(name&&/^#[0-9A-Fa-f]{6}$/.test(accent)&&reason,'Display name, hex brand color and reason required.',400);need(b.expectedRevision===prev.revision,'Brand changed. Refresh and try again.',409);
 let logo=prev.logo;
 if(b.removeLogo===true)logo=null;
 else if(b.logo!==undefined){
  need(typeof b.logo==='string'&&b.logo.length<=140000&&/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(b.logo),'PNG/JPEG logo only, max 100 KB.',400);
  const [kind,encoded]=b.logo.split(','),bytes=Buffer.from(encoded,'base64');
  need(bytes.length<=100000&&bytes.length>=12&&(kind.includes('png')?bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a':bytes.subarray(0,3).toString('hex')==='ffd8ff'),'Invalid logo image.',400);
  logo=b.logo;
 }
 if(prev.revision===0)await db().prepare('INSERT INTO '+S+'company_branding(company_id,display_name,accent,logo,updated_by) VALUES (?,?,?,?,?)').run(cid,name,accent,logo,a.id);
 else await db().prepare('UPDATE '+S+'company_branding SET display_name=?,accent=?,logo=?,updated_by=?,revision=revision+1,updated_at=now() WHERE company_id=?').run(name,accent,logo,a.id,cid);
 await commercialEvent(a,cid,'BRANDING_UPDATED',cid,reason,{previous:{display_name:prev.display_name,accent:prev.accent,has_logo:!!prev.logo},next:{display_name:name,accent,has_logo:!!logo}});
 return branding(cid);
}));
platformRouter.post('/commercial/:id/support',endpoint(async(a,req)=>{
 const cid=String(req.params.id),b=req.body||{};need(await can('company_admin',cid));await sponsorCompany(cid);
 const subject=txt(b.subject,120),details=txt(b.details,1500),priority=b.priority;need(subject&&details&&['Normal','High','Urgent'].includes(priority)&&b.confirmNoPatientData===true,'Subject, details, priority and no-patient-data confirmation required.',400);
 const ticket=id();await db().prepare('INSERT INTO '+S+'support_tickets(id,company_id,subject,details,priority,created_by) VALUES (?,?,?,?,?,?)').run(ticket,cid,subject,details,priority,a.id);
 await commercialEvent(a,cid,'SUPPORT_CREATED',ticket,'Support ticket created',{priority});return {id:ticket};
}));
platformRouter.post('/commercial/:id/support/:ticket',endpoint(async(a,req)=>{
 need(op(a),'Platform owner required.');const cid=String(req.params.id),ticket=String(req.params.ticket),b=req.body||{};await sponsorCompany(cid);
 const previous=await one('support_tickets','company_id=? AND id=? FOR UPDATE',cid,ticket);need(previous,'Ticket not found.',404);
 const status=b.status,resolution=txt(b.resolution,1500);need(['Open','In progress','Resolved'].includes(status)&&resolution,'Status and support response required.',400);
 need(b.expectedRevision===previous.revision,'Ticket changed. Refresh and try again.',409);
 await db().prepare('UPDATE '+S+'support_tickets SET status=?,resolution=?,revision=revision+1,updated_at=now() WHERE id=? AND company_id=?').run(status,resolution,ticket,cid);
 await commercialEvent(a,cid,'SUPPORT_UPDATED',ticket,'Support status updated',{previous:previous.status,next:status});return {ok:true};
}));
platformRouter.get('/portfolio',endpoint(async(a)=>{const p=await profile(a);return {profile:p,companies:await all('companies','true',[],'name'),studies:await all('studies','true',[],'created_at DESC'),companyUsers:await db().prepare('SELECT * FROM '+S+'managed_company_users() ORDER BY full_name LIMIT 500').all(),credentialEvents:await db().prepare('SELECT * FROM '+S+'managed_credential_events()').all()}}));
platformRouter.post('/companies',endpoint(async(a,req)=>{
 const b=req.body||{},kind=b.kind,companyCode=code(b.code),name=txt(b.name,160),owner=txt(b.owner_sponsor_id,36)||null;
 need(['Sponsor','CRO'].includes(kind)&&companyCode&&name,'Organization type, code and name required.',400);
 need(kind==='Sponsor'?op(a)&&!owner:owner&&(op(a)||await can('company_admin',owner)),'Only platform admin creates sponsors; a Sponsor Admin creates its CRO.');
 if(owner)need((await one('companies','id=? AND kind=?',owner,'Sponsor')),'Sponsor not found.',404);
 need(!await one('companies',kind==='Sponsor'?"kind='Sponsor' AND code=?":"kind='CRO' AND owner_sponsor_id=? AND code=?",...(kind==='Sponsor'?[companyCode]:[owner,companyCode])),'Company code already exists for this organization.',409);
 const cid=id();await db().prepare('INSERT INTO '+S+'companies(id,code,name,kind,owner_sponsor_id,created_by) VALUES (?,?,?,?,?,?)').run(cid,companyCode,name,kind,owner,a.id);if(kind==='Sponsor'){await db().prepare("INSERT INTO "+S+"commercial_settings(company_id,plan,state,updated_by) VALUES (?,'Trial','Suspended',?)").run(cid,a.id);await commercialEvent(a,cid,'SPONSOR_REGISTERED',cid,'New sponsor pending manual activation');}return {id:cid};
}));
platformRouter.post('/companies/:id/members',endpoint(async(a,req)=>{
 const cid=String(req.params.id),b=req.body||{},role=b.role;need(op(a)||await can('company_admin',cid));
 need((await one('companies','id=? AND kind=?',cid,'Sponsor'))&&['Sponsor Admin','Sponsor Reviewer'].includes(role),'Select a sponsor company and role.',400);
 const user=await authAccount(b);need(!await one('company_users','company_id=? AND user_id=?',cid,user.uid),'Member already assigned.',409);
 await db().prepare('INSERT INTO '+S+'company_users(company_id,user_id,full_name,email,role,created_by) VALUES (?,?,?,?,?,?)').run(cid,user.uid,user.name,user.email,role,a.id);return {id:user.uid};
}));
platformRouter.post('/companies/:id/members/:user/credentials',endpoint(async(a,req)=>{
 const cid=String(req.params.id),uid=String(req.params.user);need(op(a)||await can('company_admin',cid));
 return changeManagedCredentials(cid,uid,req.body||{});
}));
platformRouter.post('/companies/:id/members/:user/status',endpoint(async(a,req)=>{
 const cid=String(req.params.id),uid=String(req.params.user);need(op(a)||await can('company_admin',cid));need(uid!==a.id&&typeof req.body?.active==='boolean','Cannot change own access.',400);
 need(await one('company_users','company_id=? AND user_id=?',cid,uid),'Member not found.',404);await db().prepare('UPDATE '+S+'company_users SET active=? WHERE company_id=? AND user_id=?').run(req.body.active,cid,uid);return {ok:true};
}));
platformRouter.post('/studies',endpoint(async(a,req)=>{
 const b=req.body||{},company=txt(b.sponsor_id,36),c=code(b.code),title=txt(b.title,160),version=txt(b.protocol_version,40),ref=txt(b.protocol_reference,200);
 need(await can('company_admin',company),'Sponsor Admin required.');need(c&&title&&version&&ref&&whole(b.target),'Complete study code, title, approved protocol reference/version and target.',400);
 await commercialGate(company);need(!await one('studies','sponsor_id=? AND code=?',company,c),'Study code already exists for this company.',409);
 const studyId=id();await db().prepare('INSERT INTO '+S+'studies(id,sponsor_id,code,title,protocol_version,protocol_reference,target,created_by) VALUES (?,?,?,?,?,?,?,?)').run(studyId,company,c,title,version,ref,Number(b.target),a.id);
 await log(a,studyId,null,'CREATE_STUDY',studyId,ref);return {id:studyId};
}));
platformRouter.post('/studies/:id/title',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{},st=await study(sid,true);need(await admin(sid));need(['Draft','Active'].includes(String(st.status)),'Study locked.',423);
 const title=txt(b.title,160),reason=txt(b.reason,500);need(title&&reason,'Study title and reason required.',400);need(st.title===b.expectedTitle,'Study name changed. Reload before editing.',409);
 if(title!==st.title){await db().prepare('UPDATE '+S+'studies SET title=? WHERE id=?').run(title,sid);await log(a,sid,null,'STUDY_TITLE_UPDATED',sid,JSON.stringify({previous:st.title,next:title,reason}));}return {ok:true};
}));
async function attachStudyCro(a:Actor,sid:string,sponsorId:string,croId:string){
 need(await one('companies','id=? AND kind=? AND owner_sponsor_id=?',croId,'CRO',sponsorId),'CRO not authorized for this sponsor.',400);
 if(!await one('study_cros','study_id=? AND cro_id=?',sid,croId)){
  await db().prepare('INSERT INTO '+S+'study_cros(study_id,cro_id,created_by) VALUES (?,?,?)').run(sid,croId,a.id);
  await log(a,sid,null,'ATTACH_STUDY_CRO',croId);
 }
}
platformRouter.post('/studies/:id/cros',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{},st=await study(sid,true);need(await admin(sid));need(['Draft','Active'].includes(String(st.status)),'Study locked.',423);
 let croId=txt(b.cro_id,36);
 if(!croId){const c=code(b.code),name=txt(b.name,160);need(c&&name,'Select existing CRO or enter a unique CRO code and name.',400);need(!await one('companies',"kind='CRO' AND owner_sponsor_id=? AND code=?",st.sponsor_id,c),'CRO code already exists for this sponsor. Assign the existing CRO instead.',409);croId=id();await db().prepare("INSERT INTO "+S+"companies(id,code,name,kind,owner_sponsor_id,created_by) VALUES (?,?,?,'CRO',?,?)").run(croId,c,name,st.sponsor_id,a.id);}
 await attachStudyCro(a,sid,String(st.sponsor_id),croId);return {id:croId};
}));
// Study-scoped analysis mappings are append-only definitions. Approval records external SAP evidence;
 // it is not a validated electronic signature or an automated determination of SAP compliance.
 platformRouter.get('/studies/:id/analysis-mappings',endpoint(async(_a,req)=>{
 const sid=String(req.params.id);await study(sid);need(await can('sponsor_view',sid));
 return all('analysis_mappings','study_id=?',[sid],'created_at DESC');
 }));
 platformRouter.post('/studies/:id/analysis-mappings',endpoint(async(a,req)=>{
 const sid=String(req.params.id),st=await study(sid,true),b=req.body||{};need(await admin(sid));
 need(['Draft','Active'].includes(String(st.status)),'Study locked.',423);
 await commercialGate(String(st.sponsor_id),'analysis_enabled');
 const fid=txt(b.form_id,36),key=txt(b.field_key,40),sap=txt(b.sap_ref,200),label=txt(b.label,120);
 const f=await one('forms',"study_id=? AND id=? AND status='Published'",sid,fid);
 const field=Array.isArray(f?.definition)?f.definition.find((x:any)=>x.key===key):null;
 need(field&&['number','bmi','select'].includes(field.type)&&sap&&label,'Select a published numeric or categorical CRF field and enter the SAP reference and analysis name.',400);
 const method=b.method||'descriptive',comparison=txt(b.comparison_key,40)||null,event=txt(b.event_value,100)||null;
 need(['descriptive','regression','welch','survival'].includes(method),'Unsupported method.',400);
 const other=Array.isArray(f?.definition)?f.definition.find((x:any)=>x.key===comparison):null;
 if(method!=='descriptive'){
  need(['number','bmi'].includes(field.type)&&other&&comparison!==key,'Select distinct numeric outcome and comparison fields.',400);
  need(method==='regression'?['number','bmi'].includes(other.type):other.type==='select'&&other.options?.length===2,'Choose numeric predictor or exactly two predefined categories.',400);
  if(method==='survival')need(field.type==='number'&&other.options.includes(event)&&b.duration_days_confirmed===true,'Confirm numeric time-to-event/censoring in days and explicit event category.',400);
 }else need(!comparison&&!event,'Descriptive mapping must use one field.',400);
 need(!await one('analysis_mappings',"study_id=? AND form_id=? AND field_key=? AND method=? AND COALESCE(comparison_key,'')=COALESCE(?, '') AND status<>'Retired'",sid,fid,key,method,comparison),'Retire the existing mapping before adding another version.',409);
 const mappingId=id();await db().prepare('INSERT INTO '+S+'analysis_mappings(id,study_id,form_id,field_key,label,sap_ref,created_by,method,comparison_key,event_value) VALUES (?,?,?,?,?,?,?,?,?,?)').run(mappingId,sid,fid,key,label,sap,a.id,method,comparison,event);
 await log(a,sid,null,'ANALYSIS_MAPPING_CREATED',mappingId,sap);return {id:mappingId};
 }));
 platformRouter.post('/studies/:id/analysis-mappings/:mapping/review',endpoint(async(a,req)=>{
 const sid=String(req.params.id),st=await study(sid,true),b=req.body||{};need(await admin(sid));
 need(['Draft','Active'].includes(String(st.status)),'Study locked.',423);
 const mid=String(req.params.mapping),m=await one('analysis_mappings','study_id=? AND id=? FOR UPDATE',sid,mid);need(m,'Mapping not found.',404);
 const ref=txt(b.reference,200);need(ref,'Documented approval reference or retirement reason required.',400);
 if(b.action==='Approve'&&m.status==='Draft'){
  need(b.confirm===true,'Confirm externally approved SAP mapping.',400);
  await db().prepare("UPDATE "+S+"analysis_mappings SET status='Approved',approval_ref=?,approved_by=?,approved_at=now() WHERE study_id=? AND id=?").run(ref,a.id,sid,mid);
 }else if(b.action==='Retire'&&['Draft','Approved'].includes(String(m.status))){
  await db().prepare("UPDATE "+S+"analysis_mappings SET status='Retired' WHERE study_id=? AND id=?").run(sid,mid);
 }else throw new Problem(409,'Invalid analysis mapping transition.');
 await log(a,sid,null,'ANALYSIS_MAPPING_'+(b.action==='Approve'?'APPROVED':'RETIRED'),mid,ref);return {ok:true};
 }));
 platformRouter.get('/studies/:id/analysis-mappings/:mapping/result',endpoint(async(_a,req)=>{
 const sid=String(req.params.id);await study(sid);need(await can('sponsor_view',sid));
 const mid=String(req.params.mapping),row=await db().prepare('SELECT '+S+'analysis_result(?,?) AS result').get(sid,mid);
 need(row?.result,'Approved analysis mapping not found.',404);
 return {asOf:new Date().toISOString(),...row.result as Record<string,unknown>};
 }));
// This endpoint exists ONLY for the original synthetic fixture cohort.
platformRouter.post('/studies/:id/demo-snapshot',endpoint(async(a,req)=>{
 const sid=String(req.params.id);await study(sid);need(await admin(sid)&&await can('sponsor_view',sid));
 need(req.body?.confirm===true,'Confirm synthetic-only snapshot.',400);
 const row=await db().prepare('SELECT '+S+'demo_snapshot(?) AS result').get(sid);
 need(row?.result,'Synthetic fixture export is unavailable for this study.',404);
 await log(a,sid,null,'DEMO_SNAPSHOT_EXPORTED',sid,'Immutable synthetic fixture revision 1; typed CRF values only');
 return row.result;
}));
platformRouter.get('/studies/:id',endpoint(async(a,req)=>{
 const sid=String(req.params.id),st=await study(sid);
 const brand=await branding(String(st.sponsor_id)),subscription=await settings(String(st.sponsor_id));
 const isAdmin=await admin(sid),sponsor=await can('sponsor_view',sid),grants=await all('study_users','study_id=? AND user_id=? AND active AND valid_to>=CURRENT_DATE',[sid,a.id]);
 const sites=await all('sites','study_id=?',[sid],'code'),forms=await all('forms','study_id=?',[sid],'code,version DESC');
 const stats=await db().prepare('SELECT count(*)::int AS screened,count(*) FILTER(WHERE status IN (\'Enrolled\',\'Completed\',\'Withdrawn\'))::int AS enrolled,COALESCE(sum(submitted_count),0)::int AS submitted,COALESCE(sum(verified_count),0)::int AS verified,COALESCE(sum(sdv_count),0)::int AS sdv,COALESCE(sum(open_queries),0)::int AS queries FROM '+S+'subjects WHERE study_id=?').get(sid);
 const siteStats=await db().prepare(`SELECT site_id,count(*)::int AS screened,count(*) FILTER(WHERE status IN ('Enrolled','Completed','Withdrawn'))::int AS enrolled,COALESCE(sum(submitted_count),0)::int AS submitted,COALESCE(sum(verified_count),0)::int AS verified,COALESCE(sum(sdv_count),0)::int AS sdv,COALESCE(sum(open_queries),0)::int AS queries FROM ${S}subjects WHERE study_id=? GROUP BY site_id`).all(sid);
 const queryAgeing=(await db().prepare('SELECT '+S+'query_ageing(?) AS result').get(sid))?.result??null;
 const operationsStats=await db().prepare(`SELECT count(*) FILTER(WHERE status<>'Approved' AND due_date<CURRENT_DATE)::int AS overdue,count(*) FILTER(WHERE status='Submitted')::int AS awaiting_review,count(*) FILTER(WHERE kind='etmf' AND status='Approved')::int AS documents FROM ${S}operations WHERE study_id=?`).get(sid);
 const overdue=await db().prepare(`SELECT site_id,count(*) FILTER(WHERE status<>'Closed' AND due_date<CURRENT_DATE)::int AS overdue,count(*) FILTER(WHERE status<>'Closed')::int AS scheduled FROM ${S}query_deadlines WHERE study_id=? GROUP BY site_id`).all(sid);
 const trend=await db().prepare(`SELECT to_char(date_trunc('month',enrolled_at AT TIME ZONE 'UTC'),'YYYY-MM') AS month,count(*)::int AS enrolled FROM ${S}subjects WHERE study_id=? AND enrolled_at IS NOT NULL AND status IN ('Enrolled','Completed','Withdrawn') GROUP BY 1 ORDER BY 1`).all(sid);
 const breakdown=await db().prepare(`SELECT kind,status,count(*)::int AS count FROM ${S}operations WHERE study_id=? GROUP BY kind,status ORDER BY kind,status`).all(sid);
 const finance=await db().prepare(`SELECT site_id,currency,COALESCE(sum(amount) FILTER(WHERE kind='budget' AND status='Approved'),0)::float8 AS budget,COALESCE(sum(amount) FILTER(WHERE kind='invoice' AND status='Approved'),0)::float8 AS invoiced,COALESCE(sum(paid_amount) FILTER(WHERE kind='invoice' AND status='Approved'),0)::float8 AS paid,
  count(*) FILTER(WHERE kind='budget' AND status='Approved')::int AS budget_count,
  count(*) FILTER(WHERE kind='invoice' AND status='Submitted')::int AS pending_count,
  COALESCE(sum(amount) FILTER(WHERE kind='invoice' AND status='Submitted'),0)::float8 AS pending_amount,
  count(*) FILTER(WHERE kind='budget' AND status='Submitted')::int AS pending_budget_count,
  count(*) FILTER(WHERE kind='invoice' AND status='Approved' AND paid_at IS NULL)::int AS unpaid_count,
  count(*) FILTER(WHERE kind='invoice' AND status='Approved' AND paid_at IS NULL AND due_date<(now() AT TIME ZONE 'UTC')::date)::int AS overdue_count,
  COALESCE(sum(amount-paid_amount) FILTER(WHERE kind='invoice' AND status='Approved' AND paid_at IS NULL AND due_date<(now() AT TIME ZONE 'UTC')::date),0)::float8 AS overdue_amount,
  count(*) FILTER(WHERE kind='invoice' AND status='Approved' AND paid_at IS NULL AND due_date IS NULL)::int AS undated_count FROM ${S}operations WHERE study_id=? AND kind IN ('budget','invoice') GROUP BY site_id,currency`).all(sid);
 const members=isAdmin?await all('study_users','study_id=?',[sid],'full_name'):grants;
 const availableCros=sponsor?await all('companies',"kind='CRO' AND owner_sponsor_id=?",[st.sponsor_id],'name'):[];
 const croLinks=sponsor?await all('study_cros','study_id=?',[sid]):[];
 const studyCros=availableCros.filter(c=>croLinks.some(link=>link.cro_id===c.id));
 if(req.query.view==='overview')return {study:st,branding:brand,subscription,isAdmin,sponsor,grants,sites,forms,members,availableCros,studyCros,stats,siteStats,operationsStats,overdue,trend,breakdown,finance,queryAgeing};
 const operations=await db().prepare('SELECT id,study_id,site_id,title,kind,reference,details,due_date,status,revision,amount,currency,paid_at,paid_amount,payment_reference,file_name,file_hash,created_by,updated_at FROM '+S+'operations WHERE study_id=? ORDER BY updated_at DESC LIMIT 500').all(sid);
 const subjects=sponsor?[]:await db().prepare('SELECT id,study_id,site_id,code,status,submitted_count,verified_count,open_queries,created_at FROM '+S+'subjects WHERE study_id=? ORDER BY created_at DESC LIMIT 500').all(sid);
 const entries=sponsor?[]:await db().prepare('SELECT id,study_id,site_id,subject_id,form_id,revision,status,verified,updated_at FROM '+S+'entries WHERE study_id=? ORDER BY updated_at DESC LIMIT 1000').all(sid);
 const queries=sponsor?[]:await all('queries','study_id=?',[sid],'updated_at DESC');
 return {study:st,branding:brand,subscription,isAdmin,sponsor,grants,sites,forms,subjects,entries,queries,operations,members,availableCros,studyCros,stats,siteStats,operationsStats,overdue,trend,breakdown,finance,queryAgeing,audit:await db().prepare('SELECT '+auditProjection(sponsor)+' FROM '+S+'audit WHERE study_id=? ORDER BY created_at DESC,id LIMIT 100').all(sid)};
}));

const subjectCols='id,study_id,site_id,code,status,submitted_count,verified_count,open_queries,created_at,enrolled_at';
const entryCols='id,study_id,site_id,subject_id,form_id,revision,status,verified,updated_at';
const opsCols='id,study_id,site_id,title,kind,reference,details,due_date,status,revision,amount,currency,paid_at,paid_amount,payment_reference,file_name,file_hash,created_by,updated_at';
function auditProjection(sponsor:boolean){
 const reason=sponsor?"CASE WHEN action IN ('SCREEN_SUBJECT','SAVE_DRAFT','SUBMIT_CRF','FIELD_SDV','RAISE_QUERY') OR action LIKE 'SUBJECT_%' OR action LIKE 'QUERY_%' OR action LIKE 'TEST_PI_%' THEN '[Clinical details restricted]' ELSE reason END AS reason":'reason';
 return 'id,study_id,site_id,actor_id,action,entity_id,'+reason+',created_at';
}
function pagination(req:Request){
 const page=Number(req.query.page||1),limit=Number(req.query.limit||25);
 need(Number.isSafeInteger(page)&&page>=1&&page<=100000&&Number.isInteger(limit)&&limit>=1&&limit<=100,'Invalid page or limit.',400);
 return {page,limit,offset:(page-1)*limit};
}
async function listing(req:Request,select:string,from:string,where:string,params:unknown[],order:string){
 const {page,limit,offset}=pagination(req);
 const count=await db().prepare('SELECT count(*)::int AS n FROM '+from+' WHERE '+where).get(...params);
 const rows=await db().prepare('SELECT '+select+' FROM '+from+' WHERE '+where+' ORDER BY '+order+' LIMIT ? OFFSET ?').all(...params,limit,offset);
 return {rows,page,limit,total:Number(count?.n||0)};
}
async function clinicalStudy(a:Actor,sid:string){await study(sid);need(!await can('sponsor_view',sid)&&await siteRole(a,sid,null,clinical),'Clinical workspace not authorized.',403);}
function siteFilter(req:Request,where:string[],args:unknown[],alias=''){
 const site=txt(req.query.site,36);if(req.query.site!==undefined&&req.query.site!==''){need(AUTH_UUID.test(site),'Invalid site identifier.',400);where.push(alias+'site_id=?');args.push(site)}
}
platformRouter.get('/studies/:id/subjects',endpoint(async(a,req)=>{
 const sid=String(req.params.id);await clinicalStudy(a,sid);
 const where=['study_id=?'],args:unknown[]=[sid];siteFilter(req,where,args);
 const search=txt(req.query.search,50).toUpperCase();if(search){where.push('strpos(upper(code),?)>0');args.push(search)}
 const status=txt(req.query.status,30);if(status){need(['Screened','Enrolled','Screen Failure','Withdrawn','Completed'].includes(status),'Invalid subject status.',400);where.push('status=?');args.push(status)}
 const priority=txt(req.query.priority,30);if(priority==='queries')where.push('open_queries>0');else if(priority==='sdv')where.push('submitted_count>verified_count');else need(!priority,'Invalid worklist filter.',400);
 return listing(req,subjectCols,S+'subjects',where.join(' AND '),args,'CASE WHEN open_queries>0 THEN 0 WHEN submitted_count>verified_count THEN 1 ELSE 2 END, created_at DESC,id');
}));
platformRouter.get('/studies/:id/subjects/:subject/workspace',endpoint(async(a,req)=>{
 const sid=String(req.params.id),subject=String(req.params.subject);await clinicalStudy(a,sid);
 const sub=await db().prepare('SELECT '+subjectCols+' FROM '+S+'subjects WHERE study_id=? AND id=?').get(sid,subject);need(sub,'Subject not found.',404);need(await siteRole(a,sid,String(sub.site_id),clinical),'Subject not found.',404);
 const entries=await db().prepare(`SELECT e.id,e.study_id,e.site_id,e.subject_id,e.form_id,e.revision,e.status,e.verified,e.updated_at,(SELECT count(*)::int FROM ${S}queries q WHERE q.entry_id=e.id AND q.status<>'Closed') AS open_queries FROM ${S}entries e WHERE e.study_id=? AND e.subject_id=? ORDER BY e.form_id`).all(sid,subject);
 return {subject:sub,entries};
}));
platformRouter.get('/studies/:id/subjects/:subject/compare',endpoint(async(a,req)=>{
 const sid=String(req.params.id),subject=String(req.params.subject);await clinicalStudy(a,sid);
 const sub=await one('subjects','study_id=? AND id=?',sid,subject);need(sub&&await siteRole(a,sid,String(sub.site_id),clinical),'Subject not found.',404);
 const form=await one('forms','study_id=? AND id=? AND status=?',sid,txt(req.query.form,36),'Published');need(form,'Form not found.',404);
 if(form.visit_day==null)return {};
 const rows=await db().prepare(`SELECT f.visit_code,f.title,f.visit_day,f.definition,e.data FROM ${S}entries e JOIN ${S}forms f ON f.study_id=e.study_id AND f.id=e.form_id WHERE e.study_id=? AND e.subject_id=? AND e.status IN ('Submitted','Attested') AND f.status='Published' AND f.visit_day<? ORDER BY f.visit_day DESC,f.code LIMIT 100`).all(sid,subject,form.visit_day);
 const found:Record<string,unknown>={};for(const item of rows)for(const field of (form.definition as Field[])){if(!Object.hasOwn(found,field.key)&&Object.hasOwn(item.data as object,field.key)&&(item.definition as Field[]).some(x=>x.key===field.key&&x.label===field.label&&x.type===field.type&&JSON.stringify(x.columns||[])===JSON.stringify(field.columns||[])))found[field.key]={visit:item.visit_code,title:item.title,value:(item.data as any)[field.key]}}
 return found;
}));
platformRouter.get('/studies/:id/queries',endpoint(async(a,req)=>{
 const sid=String(req.params.id);await clinicalStudy(a,sid);
 const where=['q.study_id=?'],args:unknown[]=[sid];siteFilter(req,where,args,'q.');
 const status=txt(req.query.status,30);if(status){need(['Open','Answered','Closed'].includes(status),'Invalid query status.',400);where.push('q.status=?');args.push(status)}
 const subject=txt(req.query.subject,36);if(subject){need(AUTH_UUID.test(subject),'Invalid subject identifier.',400);where.push('e.subject_id=?');args.push(subject)}
 return listing(req,'q.id,q.study_id,q.site_id,q.entry_id,q.field_key,q.entry_revision,q.description,q.response,q.status,q.updated_at,d.due_date,e.subject_id,e.form_id,s.code AS subject_code,f.title AS form_title',S+'queries q JOIN '+S+'entries e ON e.study_id=q.study_id AND e.site_id=q.site_id AND e.id=q.entry_id JOIN '+S+'subjects s ON s.study_id=e.study_id AND s.site_id=e.site_id AND s.id=e.subject_id JOIN '+S+'forms f ON f.study_id=e.study_id AND f.id=e.form_id LEFT JOIN '+S+'query_deadlines d ON d.query_id=q.id AND d.study_id=q.study_id AND d.site_id=q.site_id',where.join(' AND '),args,"CASE q.status WHEN 'Open' THEN 0 WHEN 'Answered' THEN 1 ELSE 2 END,q.updated_at DESC,q.id");
}));
platformRouter.get('/studies/:id/operations',endpoint(async(a,req)=>{
 const sid=String(req.params.id);await study(sid);
 const where=['study_id=?'],args:unknown[]=[sid];siteFilter(req,where,args);
 const kind=txt(req.query.kind,30);need(['ctms','etmf'].includes(kind),'Invalid operation category.',400);where.push(kind==='etmf'?"kind='etmf'":"kind<>'etmf'");
 const category=txt(req.query.category,30);if(category){need(kind==='ctms'&&['task','milestone','training','regulatory','budget','invoice','validation','amendment','deviation','safety'].includes(category),'Invalid CTMS record type.',400);where.push('kind=?');args.push(category)}
 const status=txt(req.query.status,30);if(status){need(['Draft','Submitted','Approved','Returned'].includes(status),'Invalid operation status.',400);where.push('status=?');args.push(status)}
 return listing(req,opsCols,S+'operations',where.join(' AND '),args,'updated_at DESC,id');
}));
platformRouter.get('/studies/:id/audit',endpoint(async(a,req)=>{
 const sid=String(req.params.id);await study(sid);return listing(req,auditProjection(await can('sponsor_view',sid)),S+'audit','study_id=?',[sid],'created_at DESC,id');
}));
platformRouter.post('/studies/:id/sites',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{},st=await study(sid,true);need(await admin(sid));need(['Draft','Active'].includes(String(st.status)),'Study locked.',423);
 const c=code(b.code),hospital=txt(b.hospital,160),pi=txt(b.pi_name,120),ec=txt(b.ec_reference,200),cro=txt(b.cro_id,36)||null,status=b.status==='Active'?'Active':'Pending';
 need(c&&hospital&&pi&&whole(b.target)&&(status!=='Active'||ec),'Complete site code, hospital, PI, target and approval reference for active site.',400);
 if(cro)await attachStudyCro(a,sid,String(st.sponsor_id),cro);
 need(!await one('sites','study_id=? AND code=?',sid,c),'Site code exists in this study.',409);
 const siteId=id();await db().prepare('INSERT INTO '+S+'sites(id,study_id,cro_id,code,hospital,pi_name,ec_reference,target,status) VALUES (?,?,?,?,?,?,?,?,?)').run(siteId,sid,cro,c,hospital,pi,ec,Number(b.target),status);
 await log(a,sid,siteId,'CREATE_SITE',siteId);return {id:siteId};
}));
platformRouter.post('/studies/:id/sites/:site/configuration',endpoint(async(a,req)=>{
 const sid=String(req.params.id),siteId=String(req.params.site),b=req.body||{},st=await study(sid,true);need(await admin(sid));need(['Draft','Active'].includes(String(st.status)),'Study locked.',423);
 const row=await one('sites','study_id=? AND id=?',sid,siteId);need(row,'Site not found.',404);
 const ec=txt(b.ec_reference,200),cro=txt(b.cro_id,36)||null,reason=txt(b.reason,500);
 need(reason&&(row.status!=='Active'||ec),'Reason and EC approval code for active site required.',400);
 need((row.cro_id||null)===(b.expectedCroId||null)&&String(row.ec_reference||'')===String(b.expectedEcReference||''),'Site details changed. Reload before editing.',409);
 if(cro!==row.cro_id){
  need(!await one('study_users',"study_id=? AND site_id=? AND role NOT IN ('PI','CRC')",sid,siteId),'CRO cannot be reassigned after CRO staff have been delegated; controlled access migration is required.',409);
  if(cro)await attachStudyCro(a,sid,String(st.sponsor_id),cro);
 }
 await db().prepare('UPDATE '+S+'sites SET cro_id=?,ec_reference=? WHERE study_id=? AND id=?').run(cro,ec,sid,siteId);
 await log(a,sid,siteId,'SITE_CONFIGURATION_UPDATED',siteId,JSON.stringify({previous:{cro:row.cro_id,ec:row.ec_reference},next:{cro,ec},reason}));return {ok:true};
}));
platformRouter.post('/studies/:id/sites/:site/status',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{},siteId=String(req.params.site);need(await admin(sid));const st=await study(sid,true);need(['Draft','Active'].includes(String(st.status)),'Study locked.',423);
 const row=await one('sites','study_id=? AND id=?',sid,siteId);need(row,'Site not found.',404);const ec=txt(b.ec_reference,200)||String(row.ec_reference||'');need(['Active','Pending','Suspended'].includes(b.status)&&(b.status!=='Active'||ec)&&txt(b.reason,500),'Status, reason and EC reference for active site required.',400);
 await db().prepare('UPDATE '+S+'sites SET status=?,ec_reference=? WHERE study_id=? AND id=?').run(b.status,ec,sid,siteId);await log(a,sid,siteId,'SITE_STATUS',siteId,b.reason);return {ok:true};
}));
platformRouter.post('/studies/:id/members',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{},siteId=txt(b.site_id,36),role=b.role;need(await admin(sid));const st=await study(sid,true);need(!['Locked','Closed'].includes(String(st.status)),'Study locked.',423);
 const site=await one('sites','study_id=? AND id=?',sid,siteId);need(site&&roles.includes(role)&&date(b.valid_to)&&b.valid_to>=day(),'Select site, role and valid expiry.',400);
 if(!editors.includes(role))need(site.cro_id,'Assign a CRO to the site before adding CRO staff.',400);
 const user=await authAccount(b);
 need(!await one('study_users','study_id=? AND site_id=? AND user_id=?',sid,siteId,user.uid),'Member already assigned at this site.',409);
 if(editors.includes(role))need(!await one('study_users','study_id=? AND user_id=?',sid,user.uid),'PI/CRC must have one site per study.',409);else need(!await one('study_users',"study_id=? AND user_id=? AND role IN ('PI','CRC')",sid,user.uid),'Site staff cannot hold CRO roles in the same study.',409);
 const gid=id();await db().prepare('INSERT INTO '+S+'study_users(id,study_id,sponsor_id,site_id,user_id,full_name,email,role,valid_to,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)').run(gid,sid,st.sponsor_id,siteId,user.uid,user.name,user.email,role,b.valid_to,a.id);
 await log(a,sid,siteId,'DELEGATE_MEMBER',gid,role);return {id:gid,user_id:user.uid};
}));
platformRouter.post('/studies/:id/members/:member/credentials',endpoint(async(a,req)=>{
 const sid=String(req.params.id);need(await admin(sid));const row=await one('study_users','study_id=? AND id=?',sid,String(req.params.member));need(row,'Member not found.',404);
 return changeManagedCredentials(String(row.sponsor_id),String(row.user_id),req.body||{});
}));
platformRouter.post('/studies/:id/members/:member/status',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};need(await admin(sid));const row=await one('study_users','study_id=? AND id=?',sid,String(req.params.member));need(row,'Member not found.',404);need(typeof b.active==='boolean'&&txt(b.reason,500),'Status and reason required.',400);
 await db().prepare('UPDATE '+S+'study_users SET active=? WHERE id=? AND study_id=?').run(b.active,row.id,sid);await log(a,sid,String(row.site_id),'MEMBER_STATUS',String(row.id),b.reason);return {ok:true};
}));
function legacyDefinition(raw:any,nested=false):Field[]{
 need(Array.isArray(raw)&&raw.length>0&&raw.length<=(nested?12:50),'Define CRF fields (max 50, 12 per repeat group).',400);const keys=new Set<string>();
 const result:Field[]=raw.map((f:any)=>{const key=txt(f.key,40),label=txt(f.label,120),type=String(f.type) as Field['type'];need(/^[a-z][a-z0-9_]{0,39}$/.test(key)&&!['constructor','prototype'].includes(key)&&!keys.has(key)&&label&&(nested?['text','number','date','select']:['text','number','date','select','repeat','bmi']).includes(type),'Invalid or duplicate field.',400);keys.add(key);
  let options:string[]|undefined;if(type==='select'){need(Array.isArray(f.options)&&f.options.length>=2&&f.options.length<=30&&f.options.every((x:unknown)=>txt(x,100)),'Provide 2–30 options.',400);options=[...new Set<string>(f.options.map((x:string)=>x.trim()))];need(options.length>=2,'Distinct options required.',400)}
  return {key,label,type,required:f.required!==false,...(options?{options}:{}),...(type==='repeat'?{columns:legacyDefinition(f.columns,true)}:{}),...(type==='bmi'?{height_key:txt(f.height_key,40),weight_key:txt(f.weight_key,40)}:{})};});
 for(const f of result.filter(f=>f.type==='bmi'))need(f.height_key!==f.weight_key&&result.some(x=>x.key===f.height_key&&x.type==='number')&&result.some(x=>x.key===f.weight_key&&x.type==='number'),'BMI requires distinct numeric height (cm) and weight (kg) fields.',400);
 return result;
}
function definition(raw:any):Field[]{try{return parseSmartFields(raw)}catch(e){throw new Problem(400,(e as Error).message)}}
platformRouter.post('/studies/:id/forms',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};await design(sid);need(await admin(sid)||await siteRole(a,sid,null,['DM','PM']));
 const c=code(b.code),visit=code(b.visit_code),title=txt(b.title,120),ref=txt(b.source_ref,200),smart=b.smart_version===1||isSmartDefinition(b.fields),fields=smart?definition(b.fields).map(f=>({...f,source:f.source||''})):legacyDefinition(b.fields);
 const reviewRef=txt(b.investigator_review_ref,200);if(smart)need(reviewRef,'Document investigator review before saving this CRF draft.',400);
 need(c&&visit&&title&&ref,'CRF code, visit, title and protocol reference required.',400);need(!await one('forms','study_id=? AND code=?',sid,c),'CRF code already used. New versions require protocol amendment review.',409);
 const predecessor=b.previous_code?code(b.previous_code):'';if(b.previous_code)need(predecessor&&predecessor!==c&&await one('forms','study_id=? AND code=?',sid,predecessor),'Previous CRF version must belong to this study.',400);
 const visitDay=b.visit_day===''||b.visit_day==null?null:Number(b.visit_day);need(visitDay===null||Number.isInteger(visitDay)&&visitDay>=-3650&&visitDay<=36500,'Invalid protocol visit day.',400);
 const fid=id();await db().prepare('INSERT INTO '+S+'forms(id,study_id,code,visit_code,title,definition,source_ref,created_by,visit_day) VALUES (?,?,?,?,?,?::jsonb,?,?,?)').run(fid,sid,c,visit,title,JSON.stringify(fields),ref,a.id,visitDay);
 await log(a,sid,null,'DRAFT_CRF',fid,ref+(reviewRef?' | Investigator review reference: '+reviewRef:'')+(predecessor?' | Version copy of '+predecessor:''));return {id:fid};
}));
platformRouter.post('/studies/:id/forms/:form/review',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};await design(sid);const f=await one('forms','study_id=? AND id=? FOR UPDATE',sid,String(req.params.form));need(f,'CRF not found.',404);
 const reason=txt(b.reason,500);need(reason&&f.created_by!==a.id,'Independent reviewer and reason required.',400);
 let next:string;
 if(f.status==='Draft'&&await siteRole(a,sid,null,['QA'])&&b.action==='Review')next='QA Reviewed';
 else if(f.status==='QA Reviewed'&&await admin(sid)&&f.reviewed_by!==a.id&&b.action==='Publish')next='Published';
 else throw new Problem(403,'Independent QA review followed by Sponsor publication required.');
 await db().prepare('UPDATE '+S+'forms SET status=?,reviewed_by=? WHERE study_id=? AND id=?').run(next,next==='QA Reviewed'?a.id:f.reviewed_by,sid,f.id);await log(a,sid,null,'CRF_'+next.toUpperCase().replace(' ','_'),String(f.id),reason);return {status:next};
}));
platformRouter.post('/studies/:id/control',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{},st=await study(sid,true);need(await admin(sid));need(txt(b.reason,500),'Reason required.',400);
 let next:string;
 if(b.action==='Activate'&&st.status==='Draft'){
  need(await one('forms','study_id=? AND status=?',sid,'Published'),'Publish at least one independently reviewed CRF before activation.',409);
  need(!await one('forms','study_id=? AND status<>?',sid,'Published'),'All CRF definitions must be published.',409);
  need(await one('sites','study_id=? AND status=?',sid,'Active'),'Activate a site first.',409);next='Active';
 }else if(b.action==='Lock'&&st.status==='Active'){
  const forms=(await db().prepare('SELECT count(*)::int n FROM '+S+'forms WHERE study_id=? AND status=\'Published\'').get(sid))?.n;
  const counts=await db().prepare('SELECT count(*)::int AS n,count(*) FILTER (WHERE open_queries<>0 OR status NOT IN (\'Screen Failure\',\'Withdrawn\',\'Completed\') OR (status=\'Completed\' AND (submitted_count<? OR verified_count<? OR open_queries<>0)))::int AS pending FROM '+S+'subjects WHERE study_id=?').get(forms,forms,sid);
  need(Number(counts?.n)>0&&Number(counts?.pending)===0&&await one('operations','study_id=? AND kind=? AND status=?',sid,'validation','Approved'),'Study readiness incomplete. Close subjects, verify all forms, resolve queries and obtain validation approval.',409);next='Locked';
 }else if(b.action==='Unlock'&&st.status==='Locked')next='Active';
 else if(b.action==='Close'&&st.status==='Locked')next='Closed';
 else throw new Problem(409,'Invalid study transition.');
 await db().prepare('UPDATE '+S+'studies SET status=? WHERE id=?').run(next,sid);await log(a,sid,null,'STUDY_'+next.toUpperCase(),sid,b.reason);return {status:next};
}));
platformRouter.post('/studies/:id/subjects',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{},siteId=txt(b.site_id,36);await active(sid);need(!await can('sponsor_view',sid),'Sponsor accounts cannot edit clinical data.');need(await siteRole(a,sid,siteId,editors));const site=await one('sites','study_id=? AND id=? AND status=?',sid,siteId,'Active');need(site,'Active assigned site required.',409);
 const c=code(b.code);need(c,'Use a coded synthetic subject ID, not a patient name.',400);need(!await one('subjects','study_id=? AND site_id=? AND code=?',sid,siteId,c),'Subject code exists.',409);
 const sub=id();await db().prepare('INSERT INTO '+S+'subjects(id,study_id,site_id,code,created_by) VALUES (?,?,?,?,?)').run(sub,sid,siteId,c,a.id);await log(a,sid,siteId,'SCREEN_SUBJECT',sub);return {id:sub};
}));
platformRouter.post('/studies/:id/subjects/:subject/status',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};await active(sid);need(!await can('sponsor_view',sid),'Sponsor accounts cannot edit clinical data.');const sub=await one('subjects','study_id=? AND id=? FOR UPDATE',sid,String(req.params.subject));need(sub,'Subject not found.',404);need(await siteRole(a,sid,String(sub.site_id),editors));const ref=txt(b.consent_ref,200);
 need((sub.status==='Screened'&&['Screen Failure','Enrolled'].includes(b.status))||(sub.status==='Enrolled'&&['Withdrawn','Completed'].includes(b.status)),'Invalid status transition.',409);
 need(await one('sites','study_id=? AND id=? AND status=?',sid,sub.site_id,'Active'),'Site suspended or pending.',423);
 if(b.status==='Enrolled')need(ref&&await siteRole(a,sid,String(sub.site_id),['PI']),'PI must confirm documented synthetic consent before enrollment.',403);
 if(b.status==='Completed'){
  const available=await db().prepare('SELECT count(*)::int n FROM '+S+'forms WHERE study_id=? AND status=\'Published\'').get(sid);
  need(Number(sub.submitted_count)>=Number(available?.n)&&Number(sub.verified_count)>=Number(available?.n)&&Number(sub.open_queries)===0,'Complete and verify all CRFs and close queries first.',409);
 }
 need(txt(b.reason,500),'Reason required.',400);await db().prepare('UPDATE '+S+'subjects SET status=?,consent_ref=?,enrolled_at=CASE WHEN ?=\'Enrolled\' THEN now() ELSE enrolled_at END WHERE study_id=? AND id=?').run(b.status,ref||sub.consent_ref,b.status,sid,sub.id);await log(a,sid,String(sub.site_id),'SUBJECT_'+String(b.status).toUpperCase(),String(sub.id),b.reason);return {ok:true};
}));
async function recalc(studyId:string,siteId:string,subject:string){
 const counts=await db().prepare(`SELECT count(*) FILTER(WHERE status IN ('Submitted','Attested'))::int AS submitted,count(*) FILTER(WHERE verified AND status='Attested')::int AS verified,count(*) FILTER(WHERE verified)::int AS sdv FROM ${S}entries WHERE study_id=? AND subject_id=?`).get(studyId,subject);
 const q=await db().prepare('SELECT count(*)::int n FROM '+S+'queries q JOIN '+S+'entries e ON e.id=q.entry_id WHERE q.study_id=? AND e.subject_id=? AND q.status<>\'Closed\'').get(studyId,subject);
 await db().prepare('UPDATE '+S+'subjects SET submitted_count=?,verified_count=?,open_queries=?,sdv_count=? WHERE study_id=? AND site_id=? AND id=?').run(counts?.submitted||0,counts?.verified||0,q?.n||0,counts?.sdv||0,studyId,siteId,subject);
}
function legacyCleanData(fields:Field[],raw:any,submit:boolean){need(raw&&typeof raw==='object'&&!Array.isArray(raw),'Invalid CRF data.',400);const data:Record<string,unknown>={};for(const f of fields){if(f.type==='bmi')continue;const v=raw[f.key];if(v===''||v===null||v===undefined){need(!submit||!f.required,'Complete required field: '+f.label,400);continue}
  if(f.type==='repeat'){need(Array.isArray(v)&&v.length<=50,'Maximum 50 rows: '+f.label,400);need(!submit||!f.required||v.length>0,'Add required rows: '+f.label,400);data[f.key]=v.map(row=>{const cleaned=legacyCleanData(f.columns!,row,submit);need(!submit||Object.keys(cleaned).length>0,'Remove empty row: '+f.label,400);return cleaned;});}
  else if(f.type==='number'){need((typeof v==='number'||typeof v==='string')&&String(v).trim()!==''&&Number.isFinite(Number(v)),'Invalid number: '+f.label,400);data[f.key]=Number(v)}
  else if(f.type==='date'){need(date(v),'Invalid date: '+f.label,400);data[f.key]=v}
  else{need(typeof v==='string'&&v.trim().length>0&&v.length<=1000&&(f.type!=='select'||f.options?.includes(v)),'Invalid value: '+f.label,400);data[f.key]=v}
 }
 for(const f of fields.filter(f=>f.type==='bmi')){const h=Number(data[f.height_key!]),w=Number(data[f.weight_key!]),bmi=w/(h/100)**2;need(!submit||!f.required||h>0&&w>0&&Number.isFinite(bmi),'Positive height and weight required for '+f.label,400);if(h>0&&w>0&&Number.isFinite(bmi))data[f.key]=Math.round(bmi*10)/10;}
 return data}
function cleanData(fields:Field[],raw:any,submit:boolean){if(!isSmartDefinition(fields))return legacyCleanData(fields,raw,submit);try{return cleanSmartData(fields,raw,submit)}catch(e){throw new Problem(400,(e as Error).message)}}
const fieldPaths=smartFieldPaths;
async function snapshot(a:Actor,studyId:string,siteId:string,entryId:string,revision:number,status:string,data:unknown,reason:string){await db().prepare('INSERT INTO '+S+'entry_versions(id,study_id,site_id,entry_id,revision,status,data,reason,actor_id) VALUES (?,?,?,?,?,?,?::jsonb,?,?)').run(id(),studyId,siteId,entryId,revision,status,JSON.stringify(data),reason,a.id)}
platformRouter.get('/studies/:id/entries/:entry',endpoint(async(a,req)=>{const sid=String(req.params.id);await study(sid);need(!await can('sponsor_view',sid),'EDC entry not found.',404);const e=await one('entries','study_id=? AND id=?',sid,String(req.params.entry));need(e,'EDC entry not found.',404);return {...e,history:await all('entry_versions','entry_id=?',[e.id],'revision DESC')}}));
platformRouter.post('/studies/:id/entries',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};await active(sid);need(!await can('sponsor_view',sid),'Sponsor accounts cannot edit clinical data.');const sub=await one('subjects','study_id=? AND id=? FOR UPDATE',sid,txt(b.subject_id,36));need(sub,'Subject not found.',404);const siteId=String(sub.site_id);need(await siteRole(a,sid,siteId,editors));need(await one('sites','study_id=? AND id=? AND status=?',sid,siteId,'Active'),'Site suspended or pending.',423);need(['Screened','Enrolled'].includes(String(sub.status)),'Subject not editable.',423);
 const form=await one('forms','study_id=? AND id=? AND status=?',sid,txt(b.form_id,36),'Published');need(form,'Published CRF not found.',404);
 const old=await one('entries','subject_id=? AND form_id=? FOR UPDATE',sub.id,form.id);
 const submit=b.status==='Submitted';need(['Draft','Submitted'].includes(b.status),'Invalid save status.',400);
 need(Number(b.expectedRevision)===(old?Number(old.revision):0),'Form changed. Refresh before saving.',409);need(old?.status!=='Attested','Withdraw PI attestation before corrections.',423);need(!(old?.status==='Submitted'&&!submit),'Submitted forms cannot be downgraded to draft.',409);
 const data=cleanData(form.definition as Field[],b.data,submit),eid=old?String(old.id):id();
 if(old){need(txt(b.reason,500)||old.status==='Draft','Correction reason required for submitted data.',400);await db().prepare('UPDATE '+S+'entries SET data=?::jsonb,revision=revision+1,status=?,sdv=\'{}\',verified=false,updated_at=now() WHERE id=?').run(JSON.stringify(data),b.status,eid)}
 else await db().prepare('INSERT INTO '+S+'entries(id,study_id,site_id,subject_id,form_id,data,status,created_by) VALUES (?,?,?,?,?,?::jsonb,?,?)').run(eid,sid,siteId,sub.id,form.id,JSON.stringify(data),b.status,a.id);
 await snapshot(a,sid,siteId,eid,Number(old?.revision||0)+1,b.status,data,txt(b.reason,500));await recalc(sid,siteId,String(sub.id));await log(a,sid,siteId,submit?'SUBMIT_CRF':'SAVE_DRAFT',eid,txt(b.reason,500));return {id:eid,revision:Number(old?.revision||0)+1,status:b.status,data};
}));
platformRouter.post('/studies/:id/entries/:entry/sdv',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};await active(sid);need(!await can('sponsor_view',sid),'Sponsor accounts cannot edit clinical data.');const e=await one('entries','study_id=? AND id=? FOR UPDATE',sid,String(req.params.entry));need(e,'Form not found.',404);const site=String(e.site_id);need(await siteRole(a,sid,site,monitors));
 const f=await one('forms','study_id=? AND id=?',sid,e.form_id);const key=txt(b.field,150),reason=txt(b.reason,500);need(['Submitted','Attested'].includes(String(e.status))&&Number(b.expectedRevision)===Number(e.revision)&&f&&fieldPaths(e.data as Record<string,any>).includes(key)&&['Verified','Discrepancy'].includes(b.status)&&reason,'Review current submitted field and record source reason.',409);
 const sdv={...(e.sdv as Record<string,any>),[key]:{status:b.status,reason,actor:a.id,revision:e.revision}};const keys=fieldPaths(e.data as Record<string,any>);const verified=keys.length>0&&keys.every(k=>sdv[k]?.status==='Verified'&&sdv[k]?.revision===e.revision);
 await db().prepare('UPDATE '+S+'entries SET sdv=?::jsonb,verified=?,updated_at=now() WHERE id=?').run(JSON.stringify(sdv),verified,e.id);await recalc(sid,site,String(e.subject_id));await log(a,sid,site,'FIELD_SDV',String(e.id),key+': '+b.status+' - '+reason);return {verified};
}));
platformRouter.post('/studies/:id/entries/:entry/attest',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};await active(sid);need(!await can('sponsor_view',sid),'Sponsor accounts cannot edit clinical data.');const e=await one('entries','study_id=? AND id=? FOR UPDATE',sid,String(req.params.entry));need(e,'Form not found.',404);const site=String(e.site_id);need(await siteRole(a,sid,site,['PI']));need(await one('sites','study_id=? AND id=? AND status=?',sid,site,'Active'),'Site suspended or pending.',423);const p=await profile(a);
 need(Number(b.expectedRevision)===Number(e.revision)&&txt(b.reason,500)&&b.confirm===true,'Current version, reason and confirmation required.',409);await passwordProof(a,String(p.currentUser.email),b.password);
 let status:string;if(b.action==='Attest'&&e.status==='Submitted'){need(!await one('queries','entry_id=? AND status<>?',e.id,'Closed'),'Resolve open queries first.',409);status='Attested'}else if(b.action==='Withdraw'&&e.status==='Attested')status='Submitted';else throw new Problem(409,'Invalid attestation action.');
 await db().prepare('UPDATE '+S+'entries SET status=?,revision=revision+1,sdv=\'{}\',verified=false,updated_at=now() WHERE id=?').run(status,e.id);
 await snapshot(a,sid,site,String(e.id),Number(e.revision)+1,status,e.data,txt(b.reason,500));await recalc(sid,site,String(e.subject_id));await log(a,sid,site,'TEST_PI_'+b.action.toUpperCase(),String(e.id),txt(b.reason,500)+' | snapshot '+crypto.createHash('sha256').update(JSON.stringify(e.data)).digest('hex'));return {status};
}));
platformRouter.post('/studies/:id/queries',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};await active(sid);need(!await can('sponsor_view',sid),'Sponsor accounts cannot edit clinical data.');const e=await one('entries','study_id=? AND id=?',sid,txt(b.entry_id,36));need(e,'Form not found.',404);const site=String(e.site_id);need(await siteRole(a,sid,site,monitors));const key=txt(b.field_key,150),description=txt(b.description,1000);need(['Submitted','Attested'].includes(String(e.status))&&fieldPaths(e.data as Record<string,any>).includes(key)&&description,'Select submitted field and enter query.',400);need(b.expectedRevision===undefined||Number(b.expectedRevision)===Number(e.revision),'Form changed. Reopen the current revision.',409);
 need(!b.due_date||date(b.due_date),'Invalid query due date.',400);
 const qid=id();await db().prepare('INSERT INTO '+S+'queries(id,study_id,site_id,entry_id,field_key,description,created_by,entry_revision) VALUES (?,?,?,?,?,?,?,?)').run(qid,sid,site,e.id,key,description,a.id,e.revision);if(b.due_date)await db().prepare('INSERT INTO '+S+'query_deadlines(query_id,study_id,site_id,due_date,status) VALUES (?,?,?,?,?)').run(qid,sid,site,b.due_date,'Open');await recalc(sid,site,String(e.subject_id));await log(a,sid,site,'RAISE_QUERY',qid,key);return {id:qid};
}));
platformRouter.post('/studies/:id/queries/:query',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};await active(sid);need(!await can('sponsor_view',sid),'Sponsor accounts cannot edit clinical data.');const q=await one('queries','study_id=? AND id=? FOR UPDATE',sid,String(req.params.query));need(q,'Query not found.',404);const site=String(q.site_id),message=txt(b.message,1000);need(message,'Response/reason required.',400);let next:string;
 if(b.action==='Respond'&&q.status==='Open'&&await siteRole(a,sid,site,editors))next='Answered';else if(b.action==='Close'&&q.status==='Answered'&&await siteRole(a,sid,site,monitors))next='Closed';else throw new Problem(403,'Invalid query action.');
 await db().prepare('UPDATE '+S+'queries SET response=?,status=?,updated_at=now() WHERE id=?').run(next==='Answered'?message:q.response,next,q.id);await db().prepare('UPDATE '+S+'query_deadlines SET status=? WHERE query_id=? AND study_id=? AND site_id=?').run(next,q.id,sid,site);
 const e=await one('entries','id=?',q.entry_id);if(e)await recalc(sid,site,String(e.subject_id));await log(a,sid,site,'QUERY_'+next.toUpperCase(),String(q.id),message);return {status:next};
}));
platformRouter.post('/studies/:id/operations',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{},st=await study(sid,true),site=txt(b.site_id,36)||null;need(st.status!=='Closed','Study closed.',423);
 const kind=txt(b.kind,30),title=txt(b.title,150),reference=txt(b.reference,200),details=txt(b.details,1500);
 need(['task','milestone','training','regulatory','budget','invoice','etmf','validation','amendment','deviation','safety'].includes(kind)&&title&&reference&&details&&(!b.due_date||date(b.due_date)),'Enter title, type, evidence reference and details.',400);
 const isAdmin=await admin(sid);need(isAdmin||(site&&await siteRole(a,sid,site,['CRC','PI','CRA','PM','QA','DM','Finance','Medical Monitor'])));
 if(!isAdmin&&['budget','invoice'].includes(kind))need(await siteRole(a,sid,site,['Finance','PM']));
 if(['budget','invoice','etmf'].includes(kind))await commercialGate(String(st.sponsor_id),kind==='etmf'?'etmf_enabled':'finance_enabled');
 if(site)need(await one('sites','study_id=? AND id=?',sid,site),'Site not found.',404);
 const amount=['budget','invoice'].includes(kind)?Number(b.amount):null;need(amount===null||Number.isFinite(amount)&&amount>0&&amount<=1e10,'Valid amount required.',400);
 let fileName=null,hash=null,base64=null;if(b.file_base64){need(kind==='etmf'&&typeof b.file_base64==='string'&&b.file_base64.length<=270000&&/^[A-Za-z0-9+/]+={0,2}$/.test(b.file_base64),'Synthetic PDF only, max 200 KB.',400);const file=Buffer.from(b.file_base64,'base64');need(file.length<=200000&&file.subarray(0,5).toString()==='%PDF-','Invalid PDF.',400);fileName=txt(b.file_name,120).replace(/[^\w. -]/g,'_');need(fileName.toLowerCase().endsWith('.pdf'),'PDF filename required.',400);hash=crypto.createHash('sha256').update(file).digest('hex');base64=file.toString('base64')}
 const currency=txt(b.currency,3).toUpperCase()||null;need(amount===null?!b.currency:!!currency&&/^[A-Z]{3}$/.test(currency),'A three-letter currency is required for financial records only.',400);
 const rid=id();await db().prepare('INSERT INTO '+S+'operations(id,study_id,site_id,title,kind,reference,details,due_date,amount,file_name,file_hash,file_base64,created_by,currency) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(rid,sid,site,title,kind,reference,details,b.due_date||null,amount,fileName,hash,base64,a.id,currency);await log(a,sid,site,'CREATE_'+kind.toUpperCase(),rid);return {id:rid};
}));
platformRouter.post('/studies/:id/operations/:record',endpoint(async(a,req)=>{
 const sid=String(req.params.id),b=req.body||{};const st=await study(sid,true);need(st.status!=='Closed','Study closed.',423);const r=await one('operations','study_id=? AND id=? FOR UPDATE',sid,String(req.params.record));need(r,'Record not found.',404);need(Number(b.revision)===Number(r.revision)&&txt(b.reason,500),'Current revision and reason required.',409);if(b.action==='Record payment'){
  need(await admin(sid),'Sponsor Admin required.');await commercialGate(String(st.sponsor_id),'finance_enabled');const ref=txt(b.payment_reference,200);
  need(r.kind==='invoice'&&r.status==='Approved'&&r.currency&&r.paid_at==null&&ref,'Approved unpaid invoice with currency and payment reference required.',409);
  const remaining=Math.round((Number(r.amount)-Number(r.paid_amount||0))*100);
  const raw=b.payment_amount==null||b.payment_amount===''?String(remaining/100):String(b.payment_amount);
  need(/^\d{1,11}(?:\.\d{1,2})?$/.test(raw),'Payment must be a positive amount with at most two decimal places.',400);
  const cents=Math.round(Number(raw)*100);need(Number.isSafeInteger(cents)&&cents>0&&cents<=remaining,'Payment exceeds remaining invoice balance or is zero.',409);
  need(!await one('invoice_payments','study_id=? AND upper(reference)=upper(?)',sid,ref)&&!await one('operations','study_id=? AND upper(payment_reference)=upper(?)',sid,ref),'Payment reference already recorded.',409);
  const settled=cents===remaining;
  await db().prepare('INSERT INTO '+S+'invoice_payments(id,study_id,invoice_id,amount,currency,reference,created_by,reason) VALUES (?,?,?,?,?,?,?,?)').run(id(),sid,r.id,cents/100,r.currency,ref,a.id,b.reason);
  await db().prepare('UPDATE '+S+'operations SET paid_amount=paid_amount+?,paid_at=CASE WHEN ? THEN now() ELSE NULL END,payment_reference=?,revision=revision+1,updated_at=now() WHERE id=?').run(cents/100,settled,ref,r.id);
  await log(a,sid,r.site_id?String(r.site_id):null,'INVOICE_PAYMENT_RECORDED',String(r.id),b.reason+' | '+r.currency+' '+(cents/100).toFixed(2));return {status:'Approved',paid:settled,paid_amount:(Math.round(Number(r.paid_amount||0)*100)+cents)/100,outstanding:(remaining-cents)/100};
 }
 let next:string;
 if(b.action==='Submit'&&['Draft','Returned'].includes(String(r.status))&&r.created_by===a.id)next='Submitted';else if(['Approve','Return'].includes(b.action)&&r.status==='Submitted'&&r.created_by!==a.id&&(await admin(sid)||(!['budget','invoice','validation','amendment'].includes(String(r.kind))&&r.site_id&&await siteRole(a,sid,String(r.site_id),['QA','PM','PI']))))next=b.action==='Approve'?'Approved':'Returned';else throw new Problem(403,'Independent authorized review required.');
 await db().prepare('UPDATE '+S+'operations SET status=?,revision=revision+1,updated_at=now() WHERE id=?').run(next,r.id);await log(a,sid,r.site_id?String(r.site_id):null,'OPERATIONS_'+next.toUpperCase(),String(r.id),b.reason);return {status:next};
}));
platformRouter.get('/studies/:id/payments',endpoint(async(a,req)=>{
 const sid=String(req.params.id);await study(sid);need(await can('sponsor_view',sid)||await siteRole(a,sid,null,['Finance','PM']),'Finance access required.');
 const source=`(SELECT p.id,p.study_id,p.invoice_id,p.amount,p.currency,p.reference,p.paid_at,o.site_id FROM ${S}invoice_payments p JOIN ${S}operations o ON o.id=p.invoice_id AND o.study_id=p.study_id UNION ALL SELECT o.id,o.study_id,o.id,o.paid_amount,o.currency,o.payment_reference,o.paid_at,o.site_id FROM ${S}operations o WHERE o.kind='invoice' AND o.paid_at IS NOT NULL AND o.payment_reference IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ${S}invoice_payments p WHERE p.study_id=o.study_id AND p.invoice_id=o.id)) payments`;
 return listing(req,'id,invoice_id,amount,currency,reference,paid_at,site_id',source,'study_id=?',[sid],'paid_at DESC,id');
}));
platformRouter.get('/studies/:id/operations/:record/file',endpoint(async(a,req)=>{
 const sid=String(req.params.id),r=await one('operations','study_id=? AND id=? AND kind=?',sid,String(req.params.record),'etmf');need(r&&r.file_base64,'Document not found.',404);need(await admin(sid)||r.site_id&&await siteRole(a,sid,String(r.site_id),['PI','CRC','QA','CRA','PM']),'Document access denied.');
 return {filename:r.file_name,base64:r.file_base64,sha256:r.file_hash};
}));
