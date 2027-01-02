import { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import {changeManagedCredentials,CredentialError,lockIdentity} from '../services/credentialAdmin.js';
import { sponsorInsights } from '../services/sponsorInsights.js';
import { readBundle } from '../db/readBundle.js';
import { getDb, logAudit, CLINXEL_PROJECT_REF } from '../db/connection.js';
import { route } from '../middleware/route.js';
import { attachAuthUser, requirePermission, AUTH_UUID } from '../middleware/auth.js';
import { managementRouter,dynamicDefinitions } from './management.js';
import { normalizeProtocolForm, REPEAT_GROUPS, flattenSavedFields, preserveFollowupSafetyHistory } from '../services/protocolForms.js';
import { screeningRouter, returnProspectiveReview } from './screening.js';
import { FORM_FIELDS, normalizeStagingForm, requiredForms } from '../services/edcWorkflow.js';
import { ELIGIBILITY_CRITERIA, eligibilityMode, allowedSite, validDate, currentDate } from '../services/screeningWorkflow.js';
import { generateVisitSchedule } from '../services/visitScheduler.js';
import { validateParticipantEditChecks, validateEcrfForm, resolvedAutomaticVitalQuery } from '../services/validationEngine.js';

import { SITE_ROLES, SINGLE_SITE_ROLES, CRO_ROLES, ROLE_PERMISSIONS, workspaceRole, isCurrentDateRange } from '../middleware/workspace.js';

export const apiRouter = Router();
apiRouter.use((req, res, next) => { void attachAuthUser(req, res, next).catch(next); });
apiRouter.use(screeningRouter);
apiRouter.use(managementRouter);

function isSiteScopedRole(role: string): boolean {
  return ['Principal Investigator', 'Sub-Investigator', 'Clinical Research Coordinator'].includes(role);
}

// ==========================================
// AUTH & USERS
// ==========================================
apiRouter.get('/users', route(async (req: Request, res: Response) => {
  const db = getDb();
  const hosted = process.env.PMP_MODE === 'edge-staging';
  const rows = hosted ? [req.authUser!] : await db.prepare('SELECT id, username, full_name, email, role, organization, status, can_access_pii, permissions_json, delegation_valid_from, delegation_valid_to FROM users ORDER BY id').all();
  const assignedSiteDetails = hosted && (SITE_ROLES.includes(req.authUser!.role)||CRO_ROLES.includes(req.authUser!.role)) ? await db.prepare('SELECT id, site_code, hospital_name, pi_name, status FROM sites ORDER BY site_code').all() : [];
  res.json({ users: rows, currentUser: {...req.authUser, assignedSiteDetails,...(hosted&&CRO_ROLES.includes(req.authUser!.role)?{assignedSites:assignedSiteDetails.map(x=>x.id)}:{})} });
}));

// Real hosted user accounts: each Auth UUID has a single private, dated workspace delegation.
apiRouter.get('/access/users', requirePermission('manage_access'), route(async (_req, res) => {
  const db = getDb();
  const users = (await db.prepare('SELECT id, full_name, email, role, organization, status, delegation_valid_to,cro_id FROM users ORDER BY full_name').all()).filter(u=>AUTH_UUID.test(String(u.id)));
  const assignments = await db.prepare('SELECT user_id, site_id, valid_from, valid_to FROM user_site_assignments').all();
  res.json(users.map(u=>({...u,siteIds:assignments.filter(a=>a.user_id===u.id&&isCurrentDateRange(a.valid_from,a.valid_to)).map(a=>a.site_id)})));
}));
apiRouter.post('/access/users', requirePermission('manage_access'), route(async (req,res)=>{
  if (process.env.PMP_MODE !== 'edge-staging') return res.status(403).json({error:'Hosted test accounts only.'});
  const db=getDb(), b=req.body;
  const role=b.role, email=String(b.email||'').trim().toLowerCase(), name=String(b.full_name||'').trim(), organizationInput=String(b.organization||'').trim();
  const croId=String(b.cro_id||'').trim();
  const cro=croId?await db.prepare('SELECT id,name,site_ids_json FROM cro_organizations WHERE id=?').get(croId):null;
  if((CRO_ROLES.includes(role)&&!cro)||(croId&&!CRO_ROLES.includes(role)))return res.status(400).json({error:'Select a valid CRO for a CRO role.'});
  const organization=cro?String(cro.name):organizationInput;
  const expiration=String(b.valid_to||''), today=new Date().toISOString().slice(0,10);
  const siteIds: string[]=Array.isArray(b.siteIds)?[...new Set<string>(b.siteIds.map(String))]:[];
  if (!workspaceRole(role)||role==='System Administrator'||!/^\S+@\S+\.\S+$/.test(email)||email.length>254||!name||name.length>120||!organization||organization.length>160||!/^\d{4}-\d{2}-\d{2}$/.test(expiration)||!Number.isFinite(Date.parse(expiration))||expiration<today)
    return res.status(400).json({error:'Provide a valid name, email, organization, role and expiry date.'});
  if ((SINGLE_SITE_ROLES.includes(role)&&siteIds.length!==1)||(SITE_ROLES.includes(role)&&!siteIds.length)||(!SITE_ROLES.includes(role)&&siteIds.length)||siteIds.length>100)
    return res.status(400).json({error:'Assign exactly one site for CRC/PI, or one or more for CRA/Medical Monitor. Central CRO roles inherit the assigned organization sites.'});
  if(cro&&siteIds.some(site=>!(cro.site_ids_json as string[]).includes(site)))return res.status(400).json({error:'Member sites must be assigned to the selected CRO.'});
  for (const site of siteIds) if (!await db.prepare('SELECT id FROM sites WHERE id=?').get(site)) return res.status(400).json({error:'Assigned site not found.'});
  if (await db.prepare('SELECT id FROM users WHERE lower(email)=?').get(email)) return res.status(409).json({error:'Email already has a CLINXEL account.'});
  const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return res.status(503).json({error:'Server-side Auth administration unavailable.'});
  const headers={apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'};
  const authUrl='https://evtbgljzklntydjgwqtc.supabase.co/auth/v1/admin/users';
  let response: globalThis.Response;
  const uid=String(b.auth_uid||'').trim();
  if(uid) {
    if(!AUTH_UUID.test(uid)) return res.status(400).json({error:'Invalid existing Auth UID.'});
    await lockIdentity(uid);
    response=await fetch(authUrl+'/'+uid,{headers,signal:AbortSignal.timeout(15000),redirect:'error'});
  } else {
    const password=String(b.password||'');
    if(password.length<12||password.length>128) return res.status(400).json({error:'Use a unique test password of 12–128 characters.'});
    response=await fetch(authUrl,{method:'POST',headers,body:JSON.stringify({email,password,email_confirm:true,app_metadata:{clinxel_password_change_required:true,clinxel_credential_epoch:crypto.randomUUID()}}),signal:AbortSignal.timeout(15000),redirect:'error'});
  }
  if(!response.ok) return res.status(409).json({error:'Auth account could not be created or linked. If it already exists, use its confirmed Auth UID.'});
  const auth=await response.json();
  if(!AUTH_UUID.test(String(auth.id))||String(auth.email).toLowerCase()!==email||!auth.email_confirmed_at) return res.status(409).json({error:'Confirmed Auth identity does not match this email.'});
  const id=String(auth.id);if(!uid)await lockIdentity(id);
  if(await db.prepare('SELECT id FROM users WHERE id=?').get(id)) return res.status(409).json({error:'Auth identity already has a workspace.'});
  const now=new Date().toISOString();
  await db.prepare("INSERT INTO users (id,username,full_name,email,role,organization,mfa_enabled,status,delegation_valid_from,delegation_valid_to,can_access_pii,permissions_json,created_at,cro_id) VALUES (?,?,?,?,?,?,0,'Active',?,?,?,?,?,?)").run(id,'workspace-'+id,name,email,role,organization,today,expiration,SINGLE_SITE_ROLES.includes(role)?1:0,JSON.stringify(ROLE_PERMISSIONS[role]),now,croId||null);
  for(const site of siteIds) await db.prepare('INSERT INTO user_site_assignments (id,user_id,site_id,role_at_site,valid_from,valid_to) VALUES (?,?,?,?,?,?)').run(crypto.randomUUID(),id,site,role,today,expiration);
  await logAudit({userId:req.authUser!.id,userName:req.authUser!.full_name,userRole:req.authUser!.role,action:'PROVISION_WORKSPACE',entityType:'user',entityId:id,newValue:role});
  res.status(201).json({id});
}));
apiRouter.get('/access/cros',requirePermission('manage_cro'),route(async(_req,res)=>{
 const rows=await getDb().prepare('SELECT id,code,name,created_at,site_ids_json AS "siteIds" FROM cro_organizations ORDER BY name').all();
 res.json(rows);
}));
apiRouter.post('/access/cros',requirePermission('manage_cro'),route(async(req,res)=>{
 const db=getDb(),code=String(req.body.code||'').trim().toUpperCase(),name=String(req.body.name||'').trim();
 if(!/^[A-Z0-9_-]{2,30}$/.test(code)||!name||name.length>160)return res.status(400).json({error:'Enter a unique CRO code and organization name.'});
 if(await db.prepare('SELECT id FROM cro_organizations WHERE code=? OR lower(name)=lower(?)').get(code,name))return res.status(409).json({error:'CRO already exists.'});
 const id=crypto.randomUUID(),a=req.authUser!;
 await db.prepare('INSERT INTO cro_organizations(id,code,name,created_at,created_by) VALUES (?,?,?,?,?)').run(id,code,name,new Date().toISOString(),a.id);
 await logAudit({userId:a.id,userName:a.full_name,userRole:a.role,action:'CREATE_CRO',entityType:'cro',entityId:id,newValue:JSON.stringify({code,name})});
 res.status(201).json({id});
}));
apiRouter.post('/access/cros/:id/sites',requirePermission('manage_access'),route(async(req,res)=>{
 const db=getDb(),a=req.authUser!,id=String(req.params.id),b=req.body||{},reason=String(b.reason||'').trim();
 const cro=await db.prepare('SELECT id,site_ids_json FROM cro_organizations WHERE id=? FOR UPDATE').get(id);
 if(!cro)return res.status(404).json({error:'CRO not found.'});
 if(!Array.isArray(b.siteIds)||b.siteIds.length>100||b.siteIds.some((x:unknown)=>typeof x!=='string')||!reason||reason.length>500)return res.status(400).json({error:'Select authorized sites and give a reason.'});
 const siteIds=[...new Set<string>(b.siteIds)];
 for(const site of siteIds)if(!await db.prepare('SELECT id FROM sites WHERE id=?').get(site))return res.status(400).json({error:'Unknown site.'});
 await db.prepare('UPDATE cro_organizations SET site_ids_json=?::jsonb WHERE id=?').run(JSON.stringify(siteIds),id);
 await logAudit({userId:a.id,userName:a.full_name,userRole:a.role,action:'UPDATE_CRO_SITE_SCOPE',entityType:'cro',entityId:id,previousValue:JSON.stringify(cro.site_ids_json),newValue:JSON.stringify(siteIds),reason});
 res.json({ok:true});
}));
apiRouter.post('/access/users/:id/assignment',requirePermission('manage_access'),route(async(req,res)=>{
 // Workspace delegation uses the same UTC calendar day as auth and database RLS.
 // Clinical visit/EC dates continue using the existing India-local date convention.
 const now=new Date();
 const db=getDb(),a=req.authUser!,id=String(req.params.id),b=req.body||{},today=now.toISOString().slice(0,10),yesterday=new Date(now.getTime()-86400000).toISOString().slice(0,10);
 const row=await db.prepare('SELECT * FROM users WHERE id=? FOR UPDATE').get(id);
 if(!row||!AUTH_UUID.test(id)||row.role==='System Administrator'||row.role==='Sponsor')return res.status(404).json({error:'Managed site/CRO member not found.'});
 const role=String(row.role),croId=String(b.cro_id||'').trim(),reason=String(b.reason||'').trim(),expiry=String(b.valid_to||'');
 const siteIds:string[]=Array.isArray(b.siteIds)?[...new Set<string>(b.siteIds.map(String))]:[];
 if(!reason||reason.length>500||!validDate(expiry)||expiry<today||siteIds.length>100||(SINGLE_SITE_ROLES.includes(role)&&siteIds.length!==1)||(SITE_ROLES.includes(role)&&!siteIds.length)||(!SITE_ROLES.includes(role)&&siteIds.length))return res.status(400).json({error:'Select valid site delegation, expiry and reason.'});
 const cro=croId?await db.prepare('SELECT id,name,site_ids_json FROM cro_organizations WHERE id=?').get(croId):null;
 if((CRO_ROLES.includes(role)&&!cro)||(croId&&!CRO_ROLES.includes(role)))return res.status(400).json({error:'Invalid CRO assignment.'});
 if(cro&&siteIds.some(site=>!(cro.site_ids_json as string[]).includes(site)))return res.status(400).json({error:'Member sites must be assigned to the selected CRO.'});
 for(const site of siteIds)if(!await db.prepare('SELECT id FROM sites WHERE id=?').get(site))return res.status(404).json({error:'Site not found.'});
 const previous=await db.prepare('SELECT site_id,valid_from,valid_to FROM user_site_assignments WHERE user_id=?').all(id);
 const active=previous.filter(x=>isCurrentDateRange(x.valid_from,x.valid_to));
 let organization=cro?String(cro.name):String(row.organization);
 if(SINGLE_SITE_ROLES.includes(role))organization=String((await db.prepare('SELECT hospital_name FROM sites WHERE id=?').get(siteIds[0]))?.hospital_name||organization);
 await db.prepare('UPDATE users SET cro_id=?,organization=?,delegation_valid_to=? WHERE id=?').run(croId||null,organization,expiry,id);
 await db.prepare('UPDATE user_site_assignments SET valid_to=? WHERE user_id=? AND (valid_to IS NULL OR valid_to>=?)').run(yesterday,id,today);
 for(const site of siteIds)await db.prepare('INSERT INTO user_site_assignments(id,user_id,site_id,role_at_site,valid_from,valid_to) VALUES (?,?,?,?,?,?)').run(crypto.randomUUID(),id,site,role,today,expiry);
 await logAudit({userId:a.id,userName:a.full_name,userRole:a.role,action:'UPDATE_WORKSPACE_DELEGATION',entityType:'user',entityId:id,previousValue:JSON.stringify({cro_id:row.cro_id,siteIds:active.map(x=>x.site_id),expiry:row.delegation_valid_to}),newValue:JSON.stringify({cro_id:croId||null,siteIds,expiry}),reason});
 res.json({ok:true});
}));
apiRouter.post('/access/users/:id/status',requirePermission('manage_access'),route(async(req,res)=>{
  const db=getDb(),id=String(req.params.id),status=req.body.status;
  if(!AUTH_UUID.test(id)||!['Active','Suspended'].includes(status)) return res.status(400).json({error:'Invalid account status.'});
  const row=await db.prepare('SELECT id,role,status FROM users WHERE id=?').get(id);
  if(!row||row.role==='System Administrator') return res.status(404).json({error:'Managed account not found.'});
  await db.prepare('UPDATE users SET status=? WHERE id=?').run(status,id);
  await logAudit({userId:req.authUser!.id,userName:req.authUser!.full_name,userRole:req.authUser!.role,action:'WORKSPACE_STATUS',entityType:'user',entityId:id,newValue:status});
  res.json({ok:true});
}));

// Passwords are sent only to the project Auth API; never written to CLINXEL tables or audit values.
const validNewPassword=(v:unknown):v is string=>typeof v==='string'&&v.length>=12&&v.length<=128&&v.trim()===v;
async function setClinxelPassword(id:string,password:string,temporary:boolean){
  const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!secret)return false;
  const response=await fetch('https://'+CLINXEL_PROJECT_REF+'.supabase.co/auth/v1/admin/users/'+id,{
    method:'PUT',headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(15000),
    body:JSON.stringify({password,app_metadata:{clinxel_password_change_required:temporary,clinxel_credential_epoch:crypto.randomUUID()}}),
  });
  return response.ok;
}
apiRouter.post('/auth/password',route(async(req,res)=>{
  if(process.env.PMP_MODE!=='edge-staging')return res.status(403).json({error:'Hosted workspace only.'});
  const a=req.authUser!,b=req.body||{},old=b.currentPassword,password=b.newPassword;
  if(typeof old!=='string'||!old||old.length>512||!validNewPassword(password)||password===old)return res.status(400).json({error:'Enter your current password and a different new password of 12–128 characters.'});
  const key=process.env.SUPABASE_ANON_KEY||process.env.CLINXEL_PUBLISHABLE_KEY;
  if(!key)return res.status(503).json({error:'Auth unavailable.'});
  const verified=await fetch('https://'+CLINXEL_PROJECT_REF+'.supabase.co/auth/v1/token?grant_type=password',{
    method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email:a.email,password:old}),signal:AbortSignal.timeout(15000),redirect:'error',
  });
  const proof=await verified.json().catch(()=>({}));
  if(!verified.ok||proof.user?.id!==a.id)return res.status(403).json({error:'Current password verification failed.'});
  await logAudit({userId:a.id,userName:a.full_name,userRole:a.role,siteId:a.assignedSites[0]||null,action:'SELF_PASSWORD_CHANGED',entityType:'user',entityId:a.id,newValue:'Password rotated'});
  if(!await setClinxelPassword(a.id,password,false))return res.status(409).json({error:'Password change was not confirmed by Auth.'});
  res.json({ok:true,signInAgain:true});
}));
apiRouter.post('/access/users/:id/password',requirePermission('manage_access'),route(async(req,res)=>{
  const actor=req.authUser!,id=String(req.params.id),b=req.body||{},reason=typeof b.reason==='string'?b.reason.trim():'';
  if(process.env.PMP_MODE!=='edge-staging'||actor.id!==process.env.CLINXEL_STAGING_OPERATOR_ID||actor.role!=='System Administrator')return res.status(403).json({error:'Sponsor administrator required.'});
  if(!AUTH_UUID.test(id)||id===actor.id||!validNewPassword(b.newPassword)||!reason||reason.length>500||b.confirm!==true)return res.status(400).json({error:'Enter a new temporary password (12–128 characters), reset reason and confirmation.'});
  const target=await getDb().prepare('SELECT id,role FROM users WHERE id=?').get(id);
  if(!target||target.role==='System Administrator')return res.status(404).json({error:'Managed CLINXEL account not found.'});
  await lockIdentity(id);
  if(!(await getDb().prepare('SELECT clinxel_platform.credential_scope(?,?) AS ok').get(null,id))?.ok)return res.status(403).json({error:'Shared or protected account requires platform support.'});
  await logAudit({userId:actor.id,userName:actor.full_name,userRole:actor.role,action:'ADMIN_PASSWORD_RESET',entityType:'user',entityId:id,newValue:'Temporary password issued',reason});
  if(!await setClinxelPassword(id,b.newPassword,true))return res.status(409).json({error:'Auth did not confirm the reset. Check the account before retrying.'});
  res.json({ok:true,temporary:true});
}));

apiRouter.post('/access/users/:id/credentials',requirePermission('manage_access'),route(async(req,res)=>{
 const a=req.authUser!,uid=String(req.params.id);
 if(process.env.PMP_MODE!=='edge-staging'||a.id!==process.env.CLINXEL_STAGING_OPERATOR_ID||a.role!=='System Administrator')return res.status(403).json({error:'Sponsor administrator required.'});
 try{const result=await changeManagedCredentials(null,uid,req.body||{});await logAudit({userId:a.id,userName:a.full_name,userRole:a.role,action:'ADMIN_CREDENTIAL_CHANGE',entityType:'user',entityId:uid,newValue:result.emailChanged?'Email changed': 'Temporary password issued',reason:String(req.body.reason).trim()});return res.json(result)}
 catch(e){if(e instanceof CredentialError)return res.status(e.status).json({error:e.message});throw e}
}));
apiRouter.post('/auth/switch', route(async (req: Request, res: Response) => {
  if (process.env.PMP_MODE === 'edge-staging') return res.status(403).json({ error: 'Role switching is disabled in hosted staging.' });
  const db = getDb();
  const { userId } = req.body;
  const user = (await db.prepare('SELECT * FROM users WHERE id = ?').get(userId)) as Record<string, unknown> | undefined;
  if (!user) return res.status(404).json({ error: 'User not found' });
  (await logAudit({
    userId: String(user.id),
    userName: String(user.full_name),
    userRole: String(user.role),
    action: 'USER_SESSION_AUTHENTICATED',
    entityType: 'session',
    entityId: String(user.id),
    newValue: `Demo role switched to ${user.role}`,
  }));
  res.json({ ok: true, user });
}));

// ==========================================
// STUDY CONFIG & PHASE 0 RTM / DISCREPANCIES
// ==========================================
apiRouter.get('/study-config', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const configs = (await db.prepare('SELECT * FROM study_config ORDER BY created_at DESC').all());
  res.json(configs);
}));

apiRouter.get('/phase0/rtm', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const rtm = (await db.prepare('SELECT * FROM rtm_items ORDER BY id').all());
  const discrepancies = (await db.prepare('SELECT * FROM protocol_discrepancies ORDER BY id').all());
  res.json({ rtm, discrepancies });
}));

apiRouter.post('/phase0/discrepancies/:id/approve', requirePermission('review'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const id = String(req.params.id);
  (await db.prepare(`UPDATE protocol_discrepancies SET approval_status = 'Approved by Study Team', approved_by = ? WHERE id = ?`)
    .run(req.authUser!.full_name, id));
  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    action: 'APPROVE_PROTOCOL_DISCREPANCY_RULE',
    entityType: 'protocol_discrepancy',
    entityId: id,
    newValue: 'Approved by Study Team',
  }));
  res.json({ ok: true });
}));

// ==========================================
// LIVE DASHBOARD (100% DB-DERIVED)
// ==========================================
apiRouter.get('/dashboard', route(async (req: Request, res: Response) => {
  const db = getDb();
  const today = new Date().toISOString().split('T')[0];
  const in7Days = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
  const in30Days = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

  const kpis= (await db.prepare(`
    WITH sites_kpi AS (SELECT
      COUNT(*) AS "totalSites",
      COUNT(*) FILTER (WHERE status = 'Active') AS "activeSites",
      COUNT(*) FILTER (WHERE status = 'Pending Approval') AS "pendingSiteApprovals",
      COALESCE(SUM(enrolment_target),0) AS "enrolmentTarget"
      FROM sites),
    participants_kpi AS (SELECT
      COUNT(*) AS "totalScreened",
      COUNT(*) FILTER (WHERE status IN ('Eligible','Provisionally Enrolled','Enrolled','Active','Study Completed')) AS "eligiblePatients",
      COUNT(*) FILTER (WHERE status = 'Screen Failure') AS "screenFailures",
      COUNT(*) FILTER (WHERE is_provisional = 1 AND participant_id IS NOT NULL AND status != 'Screen Failure') AS "provisionallyEnrolled",
      COUNT(*) FILTER (WHERE participant_id IS NOT NULL AND status != 'Screen Failure') AS "totalEnrolled",
      COUNT(*) FILTER (WHERE status = 'Active') AS "activeParticipants",
      COUNT(*) FILTER (WHERE status IN ('Consent Withdrawn','Investigator-Directed Exit')) AS "withdrawnPatients",
      COUNT(*) FILTER (WHERE status = 'Lost to Follow-up') AS "lostToFollowUp",
      COUNT(*) FILTER (WHERE status = 'Deceased') AS "deaths",
      COUNT(*) FILTER (WHERE status = 'Study Completed') AS "studyCompletions"
      FROM participants),
    visits_kpi AS (SELECT
      COUNT(*) FILTER (WHERE target_date = ? AND visit_status NOT IN ('Completed','Missed')) AS "todaysFollowups",
      COUNT(*) FILTER (WHERE target_date > ? AND target_date <= ? AND visit_status NOT IN ('Completed','Missed')) AS "upcomingFollowups",
      COUNT(*) FILTER (WHERE ? BETWEEN window_open_date AND window_close_date AND visit_status NOT IN ('Completed','Missed')) AS "withinVisitWindow",
      COUNT(*) FILTER (WHERE window_close_date < ? AND visit_status NOT IN ('Completed','Missed')) AS "overdueFollowups",
      COUNT(*) FILTER (WHERE visit_status = 'Missed') AS "missedVisits",
      COUNT(*) FILTER (WHERE next_callback_date IS NOT NULL AND visit_status NOT IN ('Completed','Missed')) AS "pendingCallbacks",
      COUNT(*) FILTER (WHERE visit_status = 'Completed' AND pi_signature_status = 'Pending') AS "pendingPiSignatures",
      COUNT(*) FILTER (WHERE visit_status = 'Completed' AND sdv_status <> 'Verified') AS "pendingSdv",
      COUNT(*) FILTER (WHERE visit_status = 'Completed' AND sdv_status = 'Verified') AS "verifiedVisits",
      COUNT(*) FILTER (WHERE visit_status = 'Completed') AS "completedVisits",
      COUNT(*) FILTER (WHERE lock_status = 'Locked') AS "lockedRecords",
      COUNT(*) FILTER (WHERE target_date BETWEEN ? AND ? AND visit_status NOT IN ('Completed','Missed')) AS "upcoming7Days"
      FROM visits),
    ecrf_forms_kpi AS (SELECT
      COUNT(*) FILTER (WHERE status = 'Draft') AS "incompleteEcrfs",
      COUNT(*) FILTER (WHERE status IN ('Submitted','Signed')) AS "submittedEcrfs"
      FROM ecrf_forms),
    queries_kpi AS (SELECT
      COUNT(*) FILTER (WHERE status IN ('Open','Assigned','Pending Site Response','Reopened')) AS "openQueries",
      COUNT(*) FILTER (WHERE status = 'Answered') AS "answeredQueries",
      COUNT(*) FILTER (WHERE due_date < ? AND status NOT IN ('Closed','Cancelled')) AS "overdueQueries",
      COUNT(*) FILTER (WHERE status = 'Reopened') AS "reopenedQueries"
      FROM queries),
    adverse_events_kpi AS (SELECT
      COUNT(*) AS "totalAe",
      COUNT(*) FILTER (WHERE is_serious = 1) AS "totalSae",
      COUNT(*) FILTER (WHERE device_relatedness IN ('Possible','Definite')) AS "deviceRelatedEvents",
      COUNT(*) FILTER (WHERE safety_review_status LIKE 'Pending%') AS "pendingSafetyReports"
      FROM adverse_events),
    clinical_endpoints_kpi AS (SELECT
      COUNT(*) FILTER (WHERE endpoint_category LIKE '%MACE%') AS "maceEvents",
      COUNT(*) FILTER (WHERE endpoint_category LIKE '%PoCE%') AS "poceEvents"
      FROM clinical_endpoints),
    protocol_deviations_kpi AS (SELECT
      COUNT(*) FILTER (WHERE status = 'Open') AS "protocolDeviations"
      FROM protocol_deviations)
    SELECT * FROM sites_kpi CROSS JOIN participants_kpi CROSS JOIN visits_kpi CROSS JOIN ecrf_forms_kpi CROSS JOIN queries_kpi CROSS JOIN adverse_events_kpi CROSS JOIN clinical_endpoints_kpi CROSS JOIN protocol_deviations_kpi
  `).get(today, today, in30Days, today, today, today, in7Days, today)) as Record<string,unknown>;
  if(process.env.PMP_MODE!=='edge-staging'||['System Administrator','Sponsor'].includes(req.authUser!.role))kpis.enrolmentTarget=1500;

  const {siteRecruitment,disposition,visitCompletion,queryByStatus,worklist,recruitmentTrend,siteKpis}=await readBundle({
    ...(process.env.PMP_MODE==="edge-staging"&&SINGLE_SITE_ROLES.includes(req.authUser!.role)?{worklist:{sql:"SELECT p.id,p.screening_id,p.status,s.site_code FROM participants p JOIN sites s ON s.id=p.site_id WHERE p.status IN ('Screened','Eligible') ORDER BY p.created_at DESC"}}:{}),
    siteRecruitment:{sql:`
    SELECT s.site_code, s.hospital_name, s.city, s.enrolment_target,
      COUNT(CASE WHEN p.participant_id IS NOT NULL AND p.status != 'Screen Failure' THEN 1 END) as enrolled
    FROM sites s
    LEFT JOIN participants p ON p.site_id = s.id
    GROUP BY s.id
    ORDER BY s.site_code
  `},
    // Site-level summaries only; normal database actor policies continue to scope every table.
    siteKpis:{sql:`
      SELECT s.site_code,s.hospital_name,s.status,s.enrolment_target,
        COALESCE(p.enrolled,0) AS "totalEnrolled",
        COALESCE(q.open_queries,0) AS "openQueries",
        COALESCE(q.overdue_queries,0) AS "overdueQueries",
        COALESCE(v.completed,0) AS "completedVisits",
        COALESCE(v.verified,0) AS "verifiedVisits",
        COALESCE(v.upcoming,0) AS "upcomingFollowups",
        COALESCE(v.overdue,0) AS "overdueFollowups"
      FROM sites s
      LEFT JOIN (SELECT site_id,COUNT(*) FILTER(WHERE participant_id IS NOT NULL AND status != 'Screen Failure') AS enrolled
        FROM participants GROUP BY site_id) p ON p.site_id=s.id
      LEFT JOIN (SELECT site_id,
        COUNT(*) FILTER(WHERE status IN ('Open','Assigned','Pending Site Response','Reopened')) AS open_queries,
        COUNT(*) FILTER(WHERE due_date < ? AND status NOT IN ('Closed','Cancelled')) AS overdue_queries
        FROM queries GROUP BY site_id) q ON q.site_id=s.id
      LEFT JOIN (SELECT p.site_id,
        COUNT(*) FILTER(WHERE v.visit_status='Completed') AS completed,
        COUNT(*) FILTER(WHERE v.visit_status='Completed' AND v.sdv_status='Verified') AS verified,
        COUNT(*) FILTER(WHERE v.target_date > ? AND v.target_date <= ? AND v.visit_status NOT IN ('Completed','Missed')) AS upcoming,
        COUNT(*) FILTER(WHERE v.window_close_date < ? AND v.visit_status NOT IN ('Completed','Missed')) AS overdue
        FROM visits v JOIN participants p ON p.id=v.participant_record_id GROUP BY p.site_id) v ON v.site_id=s.id
      ORDER BY s.site_code
    `,params:[today,today,in30Days,today]},
    recruitmentTrend:{sql:"SELECT substr(enrolment_date,1,7) AS month, count(*) AS enrolled FROM participants WHERE participant_id IS NOT NULL AND enrolment_date IS NOT NULL AND status<>'Screen Failure' GROUP BY substr(enrolment_date,1,7) ORDER BY month"},
    disposition:{sql:`
    SELECT status, COUNT(*) as count FROM participants GROUP BY status
  `},
    visitCompletion:{sql:`
    SELECT visit_number,
      SUM(CASE WHEN visit_status = 'Completed' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN visit_status IN ('Scheduled','In Progress') THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN visit_status = 'Missed' THEN 1 ELSE 0 END) as missed
    FROM visits
    GROUP BY visit_number
    ORDER BY visit_number
  `},
    queryByStatus:{sql:`
    SELECT status, COUNT(*) as count FROM queries GROUP BY status
  `}
  });

  res.json({ kpis, charts: { siteRecruitment, disposition, visitCompletion, queryByStatus,recruitmentTrend,siteKpis },worklist:worklist||[] });
}));

// ==========================================
// SITES MASTER
// ==========================================
apiRouter.get('/sites', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const sites = (await db.prepare(`
    SELECT s.*,
      (SELECT COUNT(*) FROM participants p WHERE p.site_id = s.id AND p.participant_id IS NOT NULL) as enrolled_count
    FROM sites s ORDER BY s.site_code
  `).all());
  res.json(sites);
}));

apiRouter.post('/sites', requirePermission('create'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const b = req.body;
  if(process.env.PMP_MODE==='edge-staging'){
    if(!['site_code','hospital_name','city','state','pi_name'].every(k=>typeof b[k]==='string'&&b[k].trim()&&b[k].length<=180)||!['Pending Approval','Active','Suspended'].includes(b.status||'Pending Approval')||!Number.isInteger(Number(b.enrolment_target||50))||Number(b.enrolment_target||50)<1||Number(b.enrolment_target||50)>100000)return res.status(400).json({error:'Enter complete site details and a valid enrollment target.'});
    if(b.status==='Active'&&!String(b.ec_approval_number||'').trim())return res.status(400).json({error:'Active sites require an EC approval reference.'});
    if(await db.prepare('SELECT id FROM sites WHERE site_code=?').get(b.site_code))return res.status(409).json({error:'Site code already exists.'});
  }
  const id = 'SITE-'+crypto.randomUUID();
  const now = new Date().toISOString();
  (await db.prepare(`
    INSERT INTO sites (
      id, site_code, hospital_name, address, city, state, pi_name, coordinators,
      contact_email, contact_phone, assigned_monitor, enrolment_target,
      ec_name, ec_approval_number, ec_approval_date, approved_protocol_version,
      approved_consent_versions, approved_languages, training_completed, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, b.site_code, b.hospital_name, b.address || '', b.city, b.state, b.pi_name,
    b.coordinators || '', b.contact_email || '', b.contact_phone || '', b.assigned_monitor || '',
    Number(b.enrolment_target || 50), b.ec_name || '', b.ec_approval_number || '',
    b.ec_approval_date || null, '2.0', 'ICF v2.0', b.approved_languages || 'English, Hindi',
    b.training_completed ? 1 : 0, b.status || 'Pending Approval', now
  ));
  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    siteId: id,
    action: 'CREATE_SITE',
    entityType: 'site',
    entityId: id,
    newValue: b.hospital_name,
  }));
  res.status(201).json({ id });
}));

// ==========================================
// PARTICIPANTS (WITH PII ISOLATION & SITE SCOPE)
// ==========================================
apiRouter.get('/participants', route(async (req: Request, res: Response) => {
  const db = getDb();
  const user = req.authUser!;
  const canPii = user.can_access_pii === 1;
  const siteFilter = isSiteScopedRole(user.role) && user.assignedSites.length > 0;

  let sql = `
    SELECT p.*, s.site_code, s.hospital_name,
      ${canPii ? 'pii.full_name, pii.primary_phone, pii.email, pii.address,' : "'[RESTRICTED]' as full_name, '[RESTRICTED]' as primary_phone,"}
      (SELECT COUNT(*) FROM queries q WHERE q.participant_record_id = p.id AND q.status IN ('Open','Assigned','Pending Site Response','Reopened')) as open_queries,
      (SELECT COUNT(*) FROM adverse_events ae WHERE ae.participant_record_id = p.id) as ae_count
    FROM participants p
    JOIN sites s ON s.id = p.site_id
    LEFT JOIN participant_pii pii ON pii.participant_record_id = p.id
  `;

  if (siteFilter) {
    const placeholders = user.assignedSites.map(() => '?').join(',');
    sql += ` WHERE p.site_id IN (${placeholders})`;
    const rows = (await db.prepare(sql + ' ORDER BY p.created_at DESC').all(...user.assignedSites));
    return res.json(canPii ? rows : rows.map(r=>({...r,initials:'[RESTRICTED]',hospital_id:null})));
  }

  const rows = (await db.prepare(sql + ' ORDER BY p.created_at DESC').all());
  res.json(canPii ? rows : rows.map(r=>({...r,initials:'[RESTRICTED]',hospital_id:null})));
}));

apiRouter.post('/participants', requirePermission('create'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const b = req.body;
  const hosted = process.env.PMP_MODE==='edge-staging';
  if(hosted && (!String(b.full_name||'').trim()||!String(b.initials||'').trim()||!String(b.primary_phone||'').trim()||!Number.isInteger(Number(b.age))||Number(b.age)<0||Number(b.age)>130||!validDate(b.screening_date)||b.screening_date>currentDate()||!validDate(b.implantation_date)||b.implantation_date>b.screening_date)) return res.status(400).json({error:'Record valid screening and implantation dates, age and restricted test identity fields.'});
  if (hosted && !req.authUser!.assignedSites.includes(String(b.site_id))) return res.status(404).json({error:'Assigned site not found.'});

  // Prevent enrolment at sites without EC approval / Active status
  const site = (await db.prepare('SELECT * FROM sites WHERE id = ?'+(hosted?' FOR UPDATE':'')).get(b.site_id)) as Record<string, unknown> | undefined;
  if (!site) return res.status(404).json({ error: 'Site not found' });
  if (hosted && !allowedSite(site)) return res.status(400).json({error:'Site requires a recorded EC approval reference.'});
  if (site.status !== 'Active' && (b.status === 'Enrolled' || process.env.PMP_MODE==='edge-staging')) {
    return res.status(400).json({ error: `Cannot enrol at site ${site.site_code}: site status is ${site.status}.` });
  }

  // Edit checks
  const findings = validateParticipantEditChecks({
    age: hosted?undefined:Number(b.age),
    consentDate: hosted?null:b.consent_date,
    enrolmentDate: b.enrolment_date,
    admissionDate: b.admission_date,
    dischargeDate: b.discharge_date,
    implantationDate: b.implantation_date,
    status: hosted?'Screened':b.status || 'Screened',
  });
  const blocking = findings.filter((f) => f.severity === 'error');
  if (blocking.length > 0) {
    return res.status(400).json({ error: blocking[0].message, findings });
  }

  // Duplicate detection check (same site + initials + age or phone)
  const dup = (await db.prepare(`
    SELECT p.id, p.screening_id, p.participant_id FROM participants p
    JOIN participant_pii pii ON pii.participant_record_id = p.id
    WHERE p.site_id = ? AND (pii.primary_phone = ? OR (p.initials = ? AND p.age = ?))
  `).get(b.site_id, b.primary_phone, b.initials, Number(b.age))) as Record<string, unknown> | undefined;

  if (dup && b.confirm_not_duplicate !== true) {
    return res.status(409).json({
      error: 'Potential duplicate participant detected. Manual review required before proceeding.',
      duplicateCandidate: dup,
    });
  }

  const now = new Date().toISOString();
  const id = 'PAT-'+crypto.randomUUID();
  const seqNum = ((await db.prepare('SELECT COUNT(*) as cnt FROM participants WHERE site_id = ?').get(b.site_id)) as { cnt: number }).cnt + 1;
  const seqStr = String(seqNum).padStart(4, '0');
  const screeningId = `SCR-${site.site_code}-${seqStr}`;
  const participantId = !hosted && b.consent_date ? `PMP-${site.site_code}-${seqStr}` : null;
  const status = !hosted && b.consent_date ? (b.is_provisional ? 'Provisionally Enrolled' : 'Active') : 'Screened';

  (await db.prepare(`
    INSERT INTO participants (
      id, study_id, site_id, screening_id, participant_id, hospital_id, initials,
      age, gender, preferred_language, assigned_pi, assigned_crc, assigned_followup_exec,
      screening_date, consent_date, index_pci_date, implantation_date, admission_date,
      discharge_date, enrolment_date, is_provisional, status, last_actual_contact_date,
      created_at, updated_at
    ) VALUES (?, 'Clinexel-PMP-001', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, b.site_id, screeningId, participantId, b.hospital_id || null, b.initials,
    Number(b.age), b.gender, b.preferred_language || 'English',
    String(site.pi_name), hosted&&req.authUser!.role==='Principal Investigator'?(site.coordinators||null):req.authUser!.full_name, req.authUser!.full_name,
    b.screening_date || now.split('T')[0], hosted?null:b.consent_date || null,
    b.implantation_date || null, b.implantation_date || null,
    b.admission_date || null, b.discharge_date || null,
    !hosted && b.consent_date ? now.split('T')[0] : null, b.is_provisional ? 1 : 0, status,
    now.split('T')[0], now, now
  ));

  (await db.prepare(`
    INSERT INTO participant_pii (participant_record_id, full_name, primary_phone, email, address, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, b.full_name, b.primary_phone, b.email || null, b.address || null, now));

  if (!hosted && b.consent_date) {
    (await db.prepare(`
      INSERT INTO consent_records (
        id, participant_record_id, pis_version, icf_version, ec_reference,
        consent_language, consent_datetime, person_obtaining_consent, patient_signed,
        consent_type, verification_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'Paper', 'Verified', ?)
    `).run(
      `CON-${id}`, id, 'PIS v2.0', 'ICF v2.0', String(site.ec_approval_number || 'EC-REF'),
      b.preferred_language || 'English', `${b.consent_date}T10:00:00Z`, req.authUser!.full_name, now
    ));
  }

  // Generate automatic V0-V7 schedule if implantation_date is provided
  if (!hosted && b.implantation_date) {
    (await generateVisitSchedule(id, b.implantation_date, req.authUser!.full_name, {
      userId: req.authUser!.id,
      userName: req.authUser!.full_name,
      userRole: req.authUser!.role,
      siteId: b.site_id,
    }));
  }

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    siteId: b.site_id,
    action: 'REGISTER_PARTICIPANT',
    entityType: 'participant',
    entityId: id,
    participantId: id,
    newValue: `${screeningId} (${status})`,
    reason: dup ? 'Potential duplicate reviewed and confirmed as a different participant.' : undefined,
  }));

  res.status(201).json({ id, screeningId, participantId, status });
}));

// Patient corrections use a field allowlist, current revision and the assigned site's RLS.
apiRouter.post('/participants/:id/details', requirePermission('edit'), route(async (req,res)=>{
  const actor=req.authUser!,db=getDb(),id=String(req.params.id),b=req.body||{};
  if(process.env.PMP_MODE!=='edge-staging'||!SINGLE_SITE_ROLES.includes(actor.role)||actor.can_access_pii!==1)return res.status(403).json({error:'Assigned PI/CRC with restricted identity access required.'});
  const p=await db.prepare('SELECT * FROM participants WHERE id=? FOR UPDATE').get(id);
  if(!p||!actor.assignedSites.includes(String(p.site_id)))return res.status(404).json({error:'Participant not found.'});
  const pii=await db.prepare('SELECT * FROM participant_pii WHERE participant_record_id=? FOR UPDATE').get(id);
  if(!pii)return res.status(409).json({error:'Restricted identity record missing. Contact data management.'});
  if(String(b.expectedUpdatedAt)!==String(p.updated_at))return res.status(409).json({error:'Patient record changed. Refresh the profile before editing.'});
  const reason=typeof b.reason==='string'?b.reason.trim():'';
  if(!reason||reason.length>500)return res.status(400).json({error:'A correction reason (max 500 characters) is required.'});
  const fields=['full_name','initials','primary_phone','hospital_id','preferred_language','age','gender','screening_date','implantation_date','is_provisional'] as const;
  const clinical=['age','gender','screening_date','implantation_date','is_provisional'];
  const preEnrollment=!p.participant_id&&['Screened','Eligible'].includes(String(p.status))&&!await db.prepare('SELECT id FROM visits WHERE participant_record_id=? LIMIT 1').get(id);
  const old:Record<string,any>={...p,...pii},values:Record<string,any>={};
  for(const k of fields){
    if(!Object.hasOwn(b,k))continue;
    if(k==='age'){if((typeof b[k]!=='number'&&typeof b[k]!=='string')||String(b[k]).trim()===''||!Number.isInteger(Number(b[k]))||Number(b[k])<0||Number(b[k])>130)return res.status(400).json({error:'Enter a valid age (0–130).'});values[k]=Number(b[k]);}
    else if(k==='is_provisional'){if(typeof b[k]!=='boolean')return res.status(400).json({error:'Invalid provisional status.'});values[k]=b[k]?1:0;}
    else {if(typeof b[k]!=='string')return res.status(400).json({error:'Invalid value for '+k});const v=b[k].trim(),limit=k==='full_name'?200:k==='initials'?30:k==='hospital_id'?100:k==='primary_phone'?50:60;if(v.length>limit||(!v&&k!=='hospital_id'))return res.status(400).json({error:'Complete valid '+k.replaceAll('_',' ')+'.'});values[k]=k==='hospital_id'?(v||null):v;}
  }
  const changes=Object.keys(values).filter(k=>String(values[k]??'')!==String(old[k]??''));
  if(!changes.length)return res.json({status:'Unchanged'});
  if(!preEnrollment&&changes.some(k=>clinical.includes(k)))return res.status(409).json({error:'Age, sex, screening and implantation dates and provisional status are locked after enrollment or final screen failure. Use the controlled clinical correction process.'});
  const next={...old,...values};
  if(changes.includes('gender')&&!['Male','Female'].includes(String(next.gender)))return res.status(400).json({error:'Select a valid recorded sex.'});
  if(preEnrollment&&changes.some(k=>['screening_date','implantation_date'].includes(k))&&(!validDate(next.screening_date)||!validDate(next.implantation_date)||next.screening_date>currentDate()||next.implantation_date>next.screening_date))return res.status(400).json({error:'Implantation must be on or before screening, and screening cannot be in the future.'});
  if(changes.some(k=>['initials','primary_phone','age'].includes(k))){
    const dup=await db.prepare('SELECT p.id FROM participants p JOIN participant_pii pii ON pii.participant_record_id=p.id WHERE p.site_id=? AND p.id<>? AND (pii.primary_phone=? OR (p.initials=? AND p.age=?)) LIMIT 1').get(p.site_id,id,next.primary_phone,next.initials,Number(next.age));
    if(dup&&b.confirm_not_duplicate!==true)return res.status(409).json({error:'Potential duplicate in this site. Review the records and confirm that this is a different participant before saving.'});
  }
  const material=preEnrollment&&changes.some(k=>k!=='primary_phone');
  if(material)await returnProspectiveReview(req,p,reason,true);
  const now=new Date().toISOString(),master=changes.filter(k=>!['full_name','primary_phone'].includes(k)),identity=changes.filter(k=>['full_name','primary_phone'].includes(k));
  // The SQL column names come exclusively from the server allowlist above.
  const assignments=master.map(k=>k+'=?'),args=master.map(k=>values[k]);
  if(changes.includes('implantation_date')){assignments.push('index_pci_date=?');args.push(values.implantation_date);}
  await db.prepare('UPDATE participants SET '+[...assignments,'updated_at=?'].join(',')+' WHERE id=?').run(...args,now,id);
  if(identity.length)await db.prepare('UPDATE participant_pii SET '+identity.map(k=>k+'=?').join(',')+',updated_at=? WHERE participant_record_id=?').run(...identity.map(k=>values[k]),now,id);
  const restricted=['full_name','initials','primary_phone','hospital_id'];
  for(const k of changes)await logAudit({userId:actor.id,userName:actor.full_name,userRole:actor.role,siteId:String(p.site_id),participantId:id,action:'CORRECT_PATIENT_DETAILS',entityType:'participant',entityId:id,fieldName:k,previousValue:restricted.includes(k)?'[Restricted identity value]':String(old[k]??''),newValue:restricted.includes(k)?'[Restricted identity value changed]':String(values[k]??''),reason});
  res.json({status:'Saved',reviewRequired:material});
}));

apiRouter.get('/participants/:id/profile', route(async (req: Request, res: Response) => {
  const db = getDb();
  const id = String(req.params.id);
  const canPii = req.authUser!.can_access_pii === 1;

  const participant = (await db.prepare(`
    SELECT p.*, s.site_code, s.hospital_name, s.city, s.state, s.pi_name
    FROM participants p JOIN sites s ON s.id = p.site_id WHERE p.id = ?
  `).get(id));
  if (!participant) return res.status(404).json({ error: 'Participant not found' });

  const bundle=await readBundle({
    ...(canPii?{pii:{sql:'SELECT * FROM participant_pii WHERE participant_record_id = ?',params:[id],one:true}}:{}),
    consents:{sql:'SELECT * FROM consent_records WHERE participant_record_id = ? ORDER BY created_at DESC',params:[id]},
    eligibility:{sql:'SELECT * FROM eligibility_assessments WHERE participant_record_id = ? ORDER BY updated_at DESC LIMIT 1',params:[id],one:true},
    siteApproval:{sql:'SELECT approved_consent_versions, approved_languages, ec_approval_number, ec_approval_validity FROM sites WHERE id=?',params:[participant.site_id],one:true},
    visits:{sql:'SELECT * FROM visits WHERE participant_record_id = ? ORDER BY target_date',params:[id]},
    ecrfForms:{sql:'SELECT * FROM ecrf_forms WHERE participant_record_id = ? ORDER BY updated_at DESC',params:[id]},
    lesions:{sql:'SELECT * FROM lesions WHERE participant_record_id = ?',params:[id]},
    devices:{sql:'SELECT * FROM implanted_devices WHERE participant_record_id = ?',params:[id]},
    medications:{sql:'SELECT * FROM medications WHERE participant_record_id = ? ORDER BY start_date DESC',params:[id]},
    calls:{sql:'SELECT * FROM followup_calls WHERE participant_record_id = ? ORDER BY created_at DESC',params:[id]},
    queries:{sql:'SELECT * FROM queries WHERE participant_record_id = ? ORDER BY raised_at DESC',params:[id]},
    adverseEvents:{sql:'SELECT * FROM adverse_events WHERE participant_record_id = ? ORDER BY onset_datetime DESC',params:[id]},
    endpoints:{sql:'SELECT * FROM clinical_endpoints WHERE participant_record_id = ? ORDER BY event_date DESC',params:[id]},
    incidentReports:{sql:'SELECT * FROM incident_reports WHERE participant_record_id = ? ORDER BY created_at DESC',params:[id]},
    deviations:{sql:'SELECT * FROM protocol_deviations WHERE participant_record_id = ? ORDER BY detection_date DESC',params:[id]},
    signatures:{sql:'SELECT * FROM electronic_signatures WHERE participant_record_id = ? ORDER BY signed_at DESC',params:[id]},
    documents:{sql:'SELECT * FROM documents WHERE participant_record_id = ? ORDER BY uploaded_at DESC',params:[id]},
    auditTrail:{sql:'SELECT * FROM audit_trail WHERE participant_id = ? OR entity_id = ? ORDER BY timestamp DESC LIMIT 100',params:[id, id]} 
  });
  const {consents,eligibility,siteApproval,visits,ecrfForms,lesions,devices,medications,calls,queries,adverseEvents,endpoints,incidentReports,deviations,signatures,documents,auditTrail}=bundle;
  const pii=canPii?bundle.pii:{full_name:'[RESTRICTED - PII]',primary_phone:'[RESTRICTED]',email:'[RESTRICTED]',address:'[RESTRICTED]'};

  res.json({
    participant: canPii ? participant : {...participant,initials:'[RESTRICTED]',hospital_id:null},
    pii,
    consents:canPii?consents:consents.map(c=>({...c,lar_name:null,lar_relationship:null,impartial_witness_name:null,signed_document_ref:null})),
    eligibility,
    eligibilityCriteria: ELIGIBILITY_CRITERIA,
    eligibilityMode: eligibilityMode(participant,eligibility),
    siteApproval,
    visits,
    ecrfForms,
    lesions,
    devices,
    medications,
    calls,
    queries,
    adverseEvents,
    endpoints,
    incidentReports,
    deviations,
    signatures,
    documents,
    auditTrail,
  });
}));

// Study Exit
apiRouter.post('/participants/:id/exit', requirePermission('edit'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const id = String(req.params.id);
  const { exit_status, exit_date, exit_reason, last_actual_contact_date } = req.body;
  const p = (await db.prepare('SELECT * FROM participants WHERE id = ?').get(id)) as Record<string, unknown> | undefined;
  if (!p) return res.status(404).json({ error: 'Participant not found' });
  if(process.env.PMP_MODE==='edge-staging'&&!p.participant_id)return res.status(409).json({error:'Only enrolled subjects can exit the study; use PI screening review for screen failures.'});

  const now = new Date().toISOString();
  (await db.prepare(`
    UPDATE participants SET status = ?, exit_date = ?, exit_reason = ?,
    last_actual_contact_date = COALESCE(?, last_actual_contact_date),
    contact_permission = 0, updated_at = ? WHERE id = ?
  `).run(exit_status, exit_date, exit_reason, last_actual_contact_date || null, now, id));

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    siteId: String(p.site_id),
    action: 'STUDY_EXIT_RECORDED',
    entityType: 'participant',
    entityId: id,
    participantId: id,
    previousValue: String(p.status),
    newValue: exit_status,
    reason: exit_reason,
  }));
  res.json({ ok: true });
}));

// ==========================================
// AUTOMATIC FOLLOW-UPS & CALL LOGGING
// ==========================================
apiRouter.get('/followups', route(async (req: Request, res: Response) => {
  const db = getDb();
  const canPii = req.authUser!.can_access_pii === 1;
  const rows = (await db.prepare(`
    SELECT v.*, p.participant_id, p.screening_id, p.initials, p.site_id, p.implantation_date, p.status as participant_status,
      p.site_id, s.site_code, s.hospital_name,
      ${canPii ? 'pii.full_name, pii.primary_phone,' : "'[RESTRICTED]' as full_name, '[RESTRICTED]' as primary_phone,"}
      (SELECT COUNT(*) FROM queries q WHERE q.visit_id = v.id AND q.status NOT IN ('Closed','Cancelled')) as open_queries,
      (SELECT COUNT(*) FROM followup_calls fc WHERE fc.visit_id = v.id) as call_attempts
    FROM visits v
    JOIN participants p ON p.id = v.participant_record_id
    JOIN sites s ON s.id = p.site_id
    LEFT JOIN participant_pii pii ON pii.participant_record_id = p.id
    WHERE p.status NOT IN ('Screen Failure')
    ${req.query.visitGroup==='baseline'?"AND v.visit_number='V0'":req.query.visitGroup==='followup'?"AND v.visit_number<>'V0'":""}
    ORDER BY v.target_date ASC
  `).all());
  res.json(canPii ? rows : rows.map(r=>({...r,initials:'[RESTRICTED]'})));
}));

apiRouter.post('/followups/:visitId/calls', requirePermission('create'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const visitId = String(req.params.visitId);
  const b = req.body;
  const visit = (await db.prepare('SELECT * FROM visits WHERE id = ?').get(visitId)) as Record<string, unknown> | undefined;
  if (!visit) return res.status(404).json({ error: 'Visit not found' });

  const attemptNum = ((await db.prepare('SELECT COUNT(*) as cnt FROM followup_calls WHERE visit_id = ?').get(visitId)) as { cnt: number }).cnt + 1;
  const id = `CALL-${Date.now().toString().slice(-6)}`;
  const now = new Date().toISOString();

  (await db.prepare(`
    INSERT INTO followup_calls (
      id, participant_record_id, visit_id, attempt_number, caller_name,
      call_date, call_time, contact_method, contacted_person, outcome,
      notes, followup_required, next_callback_datetime, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, String(visit.participant_record_id), visitId, attemptNum, req.authUser!.full_name,
    b.call_date || now.split('T')[0], b.call_time || now.slice(11, 16),
    b.contact_method || 'Telephone', b.contacted_person || 'Patient',
    b.outcome, b.notes || '', b.followup_required ? 1 : 0, b.next_callback_datetime || null, now
  ));

  (await db.prepare(`
    UPDATE visits SET last_contact_date = ?, next_callback_date = ?, contact_status = ?, updated_at = ?
    WHERE id = ?
  `).run(b.call_date || now.split('T')[0], b.next_callback_datetime || null, b.outcome, now, visitId));

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    action: 'LOG_FOLLOWUP_CALL',
    entityType: 'followup_call',
    entityId: id,
    participantId: String(visit.participant_record_id),
    visitId,
    newValue: `Attempt #${attemptNum}: ${b.outcome}`,
  }));

  res.status(201).json({ id, attemptNumber: attemptNum });
}));

apiRouter.post('/followups/:visitId/miss', requirePermission('edit'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const visitId = String(req.params.visitId);
  const { missed_reason } = req.body;
  const visit = (await db.prepare('SELECT * FROM visits WHERE id = ?').get(visitId)) as Record<string, unknown> | undefined;
  if (!visit) return res.status(404).json({ error: 'Visit not found' });
  if(process.env.PMP_MODE==='edge-staging'&&(visit.pi_signature_status==='Signed'||visit.freeze_status==='Frozen'||visit.lock_status==='Locked'))return res.status(423).json({error:'Signed, frozen or locked visit cannot be marked missed.'});

  const now = new Date().toISOString();
  (await db.prepare(`
    UPDATE visits SET visit_status = 'Missed', missed_reason = ?, retrospective_outcome_pending = 1, updated_at = ?
    WHERE id = ?
  `).run(missed_reason || 'Unable to contact after protocol attempts', now, visitId));

  // Auto-flag protocol deviation
  const devId = `DEV-${Date.now().toString().slice(-6)}`;
  const part = (await db.prepare('SELECT site_id FROM participants WHERE id = ?').get(String(visit.participant_record_id))) as { site_id: string };
  (await db.prepare(`
    INSERT INTO protocol_deviations (
      id, site_id, participant_record_id, visit_id, detection_date, occurrence_date,
      protocol_section, category, description, impact, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'Section 6.5 / Table III', 'Missed visit', ?, 'Minor - Compliance', 'Open', ?)
  `).run(devId, part.site_id, String(visit.participant_record_id), visitId, now.split('T')[0], String(visit.target_date), `Missed ${visit.visit_number}: ${missed_reason}`, now));

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    action: 'MARK_VISIT_MISSED',
    entityType: 'visit',
    entityId: visitId,
    participantId: String(visit.participant_record_id),
    visitId,
    newValue: 'Missed',
    reason: missed_reason,
  }));

  res.json({ ok: true, deviationId: devId });
}));

// ==========================================
// LIVE-CONNECTED EDC FORMS (SHARED WITH FOLLOW-UP)
// ==========================================
apiRouter.get('/visits/:visitId/ecrf', route(async (req: Request, res: Response) => {
  const db = getDb();
  const visitId = String(req.params.visitId);
  const visit = (await db.prepare(`
    SELECT v.*, p.participant_id, p.screening_id, p.initials, p.site_id, p.implantation_date, p.status as participant_status, s.site_code, s.hospital_name
    FROM visits v JOIN participants p ON p.id = v.participant_record_id JOIN sites s ON s.id = p.site_id
    WHERE v.id = ?
  `).get(visitId));
  if (!visit) return res.status(404).json({ error: 'Visit not found' });

  const allForms = await db.prepare("SELECT * FROM ecrf_forms WHERE visit_id=? OR (participant_record_id=? AND form_code='PMP_RISK_HISTORY_V2' AND visit_id IN (SELECT id FROM visits WHERE participant_record_id=? AND visit_number='V0'))").all(visitId,visit.participant_record_id,visit.participant_record_id);
  const forms=allForms.filter(f=>f.visit_id===visitId);
  const baselineHistory=visit.visit_number==='V0'?null:allForms.find(f=>f.form_code==='PMP_RISK_HISTORY_V2'&&f.visit_id!==visitId)||null;
  const queries = (await db.prepare('SELECT * FROM queries WHERE visit_id = ? ORDER BY raised_at DESC').all(visitId));
  const previousForms=process.env.PMP_MODE==='edge-staging'?await db.prepare("SELECT DISTINCT ON (f.form_code) f.form_code,f.data_json,v.visit_number FROM ecrf_forms f JOIN visits v ON v.id=f.visit_id WHERE f.participant_record_id=? AND v.visit_number<? ORDER BY f.form_code,v.visit_number DESC").all(visit.participant_record_id,visit.visit_number):[];
  res.json({ previousForms, repeatGroups:REPEAT_GROUPS, visit: req.authUser!.can_access_pii ? visit : {...visit,initials:'[RESTRICTED]'}, forms, queries, baselineHistory, requiredForms:requiredForms(String(visit.visit_number),String(visit.visit_mode||'In-clinic')), definitions: process.env.PMP_MODE==='edge-staging'?await dynamicDefinitions(String(visit.visit_number)):{}, canRespond:process.env.PMP_MODE==='edge-staging'&&req.authUser!.permissions.includes('respond_query'), canSign:process.env.PMP_MODE==='edge-staging'&&req.authUser!.role==='Principal Investigator',canVerify:process.env.PMP_MODE==='edge-staging'&&req.authUser!.role==='Clinical Research Associate',canQuery:process.env.PMP_MODE==='edge-staging'&&req.authUser!.permissions.includes('raise_query') });
}));

type EdcEntry={formCode:string;formName?:string;data:Record<string,unknown>;status:string;expectedVersion:number};
type EdcReply={status:number;body:any};
const edcResult=(status:number,body:any):EdcReply=>({status,body});
// Site corrections can mechanically clear exact automatic checks only. Monitor
// query threads, reopened queries, genuine deviations and source review stay separate.
async function eligibleSystemThread(q:Record<string,unknown>,allowAnswered:boolean){
 if(q.raised_by!=='System Edit Check'||q.reopen_reason||q.closed_at||q.closed_by)return false;
 const messages=await getDb().prepare('SELECT sender_role FROM query_messages WHERE query_id=?').all(q.id);
 if(q.status==='Open')return messages.length===0;
 return allowAnswered&&q.status==='Answered'&&messages.length>0&&messages.every(m=>['Principal Investigator','Clinical Research Coordinator','Sub-Investigator'].includes(String(m.sender_role)));
}
async function closeRecheckedSystemQuery(req:Request,visitId:string,participant:Record<string,unknown>,q:Record<string,unknown>,value:string,kind:'VITAL'|'WINDOW'){
 const db=getDb(),now=new Date().toISOString(),actor=req.authUser!;
 const message=kind==='VITAL'?'Automatic numeric edit check passed on the explicitly submitted saved value. Source verification remains required.':'Automatic visit-window edit check passed on the recorded actual visit date and scheduled window. Source verification remains required.';
 await db.prepare("UPDATE queries SET status='Closed',current_value=?,closed_by='System Edit Check',closed_at=? WHERE id=?").run(value,now,q.id);
 await db.prepare("INSERT INTO query_messages (id,query_id,sender_name,sender_role,message,created_at) VALUES (?,?,?,?,?,?)").run('QM-'+crypto.randomUUID(),q.id,'System Edit Check','System',message,now);
 await logAudit({userId:actor.id,userName:actor.full_name,userRole:actor.role,siteId:String(participant.site_id),participantId:String(participant.id),visitId,action:'SYSTEM_'+kind+'_QUERY_RECHECK',entityType:'query',entityId:String(q.id),previousValue:JSON.stringify({status:q.status,currentValue:q.current_value}),newValue:JSON.stringify({status:'Closed',currentValue:value}),reason:message});
}
async function recheckVitalQueries(req:Request,visitId:string,participant:Record<string,unknown>,data:Record<string,unknown>,allowAnswered=false){
 const db=getDb();
 const candidates=await db.prepare("SELECT q.* FROM queries q WHERE q.visit_id=? AND q.form_code='VITALS' AND q.raised_by='System Edit Check' AND q.status IN ('Open','Answered') FOR UPDATE").all(visitId);
 let cleared=0;
 for(const q of candidates){
  if(!resolvedAutomaticVitalQuery(q,data,allowAnswered)||!await eligibleSystemThread(q,allowAnswered))continue;
  await closeRecheckedSystemQuery(req,visitId,participant,q,String(data[String(q.field_name)]),'VITAL');
  cleared++;
 }
 return cleared;
}
async function recheckWindowQueries(req:Request,visit:Record<string,unknown>,participant:Record<string,unknown>){
 const date=visit.actual_visit_date,open=visit.window_open_date,close=visit.window_close_date;
 if(!validDate(date)||!validDate(open)||!validDate(close)||date<open||date>close||date>currentDate())return 0;
 const visitId=String(visit.id),db=getDb();
 const candidates=await db.prepare("SELECT * FROM queries WHERE visit_id=? AND field_name='actual_visit_date' AND raised_by='System Edit Check' AND status IN ('Open','Answered') FOR UPDATE").all(visitId);
 let cleared=0;
 for(const q of candidates){
  // Accept the exact legacy rule text too: early deployments attached this
  // visit-level rule to a form and used a different category label.
  const matches=q.description==='Actual visit date is outside the scheduled visit window. Review the reason.'||q.category==='Visit window review'&&q.description==='Actual visit date is outside the scheduled visit window. Date saved; CRA review required.';
  if(!matches||!await eligibleSystemThread(q,true))continue;
  await closeRecheckedSystemQuery(req,visitId,participant,q,date,'WINDOW');
  cleared++;
 }
 return cleared;
}
async function writeEdcForm(req:Request,visitId:string,entry:EdcEntry,visit:Record<string,unknown>,participant:Record<string,unknown>,visitMode:string,correctionReason:string|undefined,definitions:Awaited<ReturnType<typeof dynamicDefinitions>>,hosted:boolean):Promise<EdcReply>{
  const db=getDb(),formCode=entry.formCode,{formName,status,expectedVersion}=entry;
  let data=entry.data;
  if(!data||typeof data!=='object'||Array.isArray(data))return edcResult(400,{error:'Invalid form data.'});

  const existing = await db.prepare('SELECT * FROM ecrf_forms WHERE visit_id = ? AND form_code = ?').get(visitId, formCode);
  let calculatedCompletion:number|undefined;
  if(hosted){
    if(!['Draft','Submitted'].includes(status))return edcResult(400,{error:'Invalid form save status.'});
    const definition=Object.hasOwn(definitions,formCode)?definitions[formCode]:undefined;
    if(!definition&&(!Object.hasOwn(FORM_FIELDS,formCode)||(!existing&&!requiredForms(String(visit.visit_number),visitMode).includes(formCode))))return edcResult(400,{error:'Form is not applicable to this visit. Open the protocol form for this visit.'});
    if(status==='Submitted'&&visitMode==='In-clinic'&&formCode==='VITALS'&&data.ecg_result==='Not Performed')return edcResult(400,{error:'In-clinic ECG is required by Table III. If missing, record a draft and investigate the missing source.'});
    if(!Number.isInteger(expectedVersion)||expectedVersion!==Number(existing?.version||0))
      return edcResult(409,{error:'Newer form or visit revision exists. Compare your entry to the latest saved version before retrying.',latest:existing?{version:existing.version,data:JSON.parse(String(existing.data_json))}:null,visitVersion:visit.version});
    if(existing?.status==='Signed'||existing?.freeze_status==='Frozen')return edcResult(423,{error:'Signed or frozen form is read only.'});
    const custom=definition?normalizeProtocolForm(formCode,definition,data):null;
    if(custom?.invalid.length)return edcResult(400,{error:'Invalid fields: '+custom.invalid.join(', ')});
    const normalized=custom?{...custom,badNumber:undefined}:normalizeStagingForm(formCode,data,visitMode);
    if(formCode==='PMP_SAFETY_REVIEW_V2'&&visit.visit_number!=='V0'){
      const historicalChanges=preserveFollowupSafetyHistory(data,normalized.data,existing?JSON.parse(String(existing.data_json)):{});
      if(historicalChanges.length)return edcResult(409,{error:'Follow-up screening now has six fields. Reload the latest form; historical endpoint entries are preserved.'});
    }
    data=normalized.data;calculatedCompletion=normalized.completion;
    if(existing){
      const prior=JSON.parse(String(existing.data_json));
      for(const group of Object.keys(REPEAT_GROUPS[formCode]||{})){
        if(Array.isArray(prior[group])&&(!Array.isArray(data[group])||data[group].length<prior[group].length))return edcResult(409,{error:'Saved repeat rows cannot be deleted. Correct the source record with a documented reason.'});
      }
    }
    if(normalized.badNumber)return edcResult(400,{error:'Invalid numeric field: '+normalized.badNumber});
    if(status==='Submitted'&&formCode==='PMP_SAFETY_REVIEW_V2'&&data.device_related==='Yes'&&visitMode!=='In-clinic')return edcResult(400,{error:'Protocol Table III: device-related adverse events require an in-clinic assessment. Record the actual in-clinic visit, not a telephone substitute.'});
    if(status==='Submitted'&&normalized.missing.length)return edcResult(400,{error:'Required fields missing: '+normalized.missing.join(', ')});
    if(existing?.status==='Submitted'&&status==='Draft')return edcResult(409,{error:'Submitted form corrections must be submitted explicitly with a reason.'});
    if(existing?.status==='Submitted'&&JSON.stringify(JSON.parse(String(existing.data_json)))!==JSON.stringify(data)&&!String(correctionReason||'').trim())return edcResult(400,{error:'Correction reason required when changing submitted data.'});
  }
  const findings = validateEcrfForm(formCode, data, {
    visitMode: visitMode || String(visit.visit_mode || 'Telephone'),
    participantStatus: String(participant.status),
    implantationDate: participant.implantation_date ? String(participant.implantation_date) : null,
  });

  const blocking = findings.filter((f) => f.severity === 'error');
  if (blocking.length > 0) {
    return edcResult(400,{ error: blocking[0].message, findings });
  }

  const keys = Object.keys(data);
  const answered = keys.filter((k) => data[k] !== '' && data[k] !== null && data[k] !== undefined && data[k] !== 'Unanswered').length;
  const completionPct = calculatedCompletion ?? (keys.length > 0 ? Math.round((answered / keys.length) * 100) : 0);

  const now = new Date().toISOString();


  if (existing) {
    if (existing.status === 'Signed' && !correctionReason) {
      return edcResult(400,{ error: 'Correction reason is required when modifying a PI-signed eCRF.' });
    }
    const newVersion = Number(existing.version) + 1;
    (await db.prepare(`
      UPDATE ecrf_forms SET data_json = ?, completion_pct = ?, status = ?,
      sdv_status = CASE WHEN sdv_status = 'Verified' THEN 'Re-verification required' ELSE sdv_status END,
      ${hosted?"field_sdv_json='{}',":""}
      version = ?, updated_by = ?, updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(data), completionPct, status || 'Submitted', newVersion, req.authUser!.full_name, now, String(existing.id)));

    if (existing.status === 'Signed') {
      (await db.prepare(`UPDATE electronic_signatures SET is_valid = 0, invalidated_reason = ? WHERE visit_id = ? AND form_code = ?`)
        .run(correctionReason || 'Post-signature data edit', visitId, formCode));
    }

    (await logAudit({
      userId: req.authUser!.id,
      userName: req.authUser!.full_name,
      userRole: req.authUser!.role,
      siteId: String(participant.site_id),
      action: 'UPDATE_ECRF_FORM',
      entityType: 'ecrf_form',
      entityId: String(existing.id),
      participantId: String(participant.id),
      visitId,
      formName: formCode,
      previousValue: String(existing.data_json),
      newValue: JSON.stringify(data),
      reason: correctionReason || 'Data entry / update',
      recordVersion: newVersion,
    }));
  } else {
    const crfId = `CRF-${visitId}-${formCode}`;
    (await db.prepare(`
      INSERT INTO ecrf_forms (
        id, participant_record_id, visit_id, form_code, form_name, data_json,
        completion_pct, status, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(crfId, String(participant.id), visitId, formCode, (hosted?definitions[formCode]?.title:undefined)||formName||formCode, JSON.stringify(data), completionPct, status || 'Submitted', req.authUser!.full_name, now));

    (await logAudit({
      userId: req.authUser!.id,
      userName: req.authUser!.full_name,
      userRole: req.authUser!.role,
      siteId: String(participant.site_id),
      action: 'CREATE_ECRF_FORM',
      entityType: 'ecrf_form',
      entityId: crfId,
      participantId: String(participant.id),
      visitId,
      formName: formCode,
      newValue: JSON.stringify(data),
    }));
  }

  // Auto-generate queries for query-severity findings (avoiding duplicates)
  for (const f of findings.filter((x) => x.severity === 'query'&&(!hosted||status==='Submitted'))) {
    const dupQ = (await db.prepare(`SELECT id FROM queries WHERE visit_id = ? AND form_code = ? AND field_name = ? AND status NOT IN ('Closed','Cancelled')`).get(visitId, formCode, f.field));
    if (!dupQ) {
      const qId='QRY-'+crypto.randomUUID();
      (await db.prepare(`
        INSERT INTO queries (
          id, site_id, participant_record_id, visit_id, form_code, field_name,
          original_value, current_value, description, category, priority, status, raised_by, raised_at, assigned_to
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Medium', 'Open', 'System Edit Check', ?, 'Site CRC')
      `).run(qId, String(participant.site_id), String(participant.id), visitId, formCode, f.field, data[f.field]==null?null:String(data[f.field]),data[f.field]==null?null:String(data[f.field]),f.message, f.category, now));
    }
  }

  let clearedQueries=0;
  if(hosted){
    const flatData=flattenSavedFields(data);
    const open=await db.prepare("SELECT id,field_name FROM queries WHERE visit_id=? AND form_code=? AND status NOT IN ('Closed','Cancelled')").all(visitId,formCode);
    for(const q of open)if(Object.hasOwn(flatData,String(q.field_name)))await db.prepare('UPDATE queries SET current_value=? WHERE id=?').run(String(flatData[String(q.field_name)]),q.id);
    if(formCode==='VITALS'&&status==='Submitted')clearedQueries=await recheckVitalQueries(req,visitId,participant,data);
  }
  return edcResult(200,{ok:true,formCode,completionPct,findings,clearedQueries});
}

// One request and one transaction for all entered tabs; any validation failure rolls
// back all forms and metadata. The original per-form endpoint uses the same workflow.
async function saveVisitEdc(req:Request,res:Response,entries:EdcEntry[],batch:boolean){
  const db=getDb(),visitId=String(req.params.visitId),hosted=process.env.PMP_MODE==='edge-staging';
  if(batch&&!hosted)return res.status(403).json({error:'Batch entry is available in hosted staging.'});
  if(!Array.isArray(entries)||entries.length>40||entries.some(e=>!e||typeof e.formCode!=='string'||!e.formCode.trim()||e.formCode.length>100)||new Set(entries.map(e=>e.formCode)).size!==entries.length)return res.status(400).json({error:'Invalid or duplicate form selection.'});
  const {visitMode,actualVisitDate,correctionReason,expectedVisitVersion}=req.body;
  const visit=await db.prepare('SELECT * FROM visits WHERE id=?'+(hosted?' FOR UPDATE':'')).get(visitId);
  if(!visit)return res.status(404).json({error:'Visit not found'});
  if(visit.lock_status==='Locked'||visit.freeze_status==='Frozen'||hosted&&visit.pi_signature_status==='Signed')return res.status(423).json({error:'Signed, locked or frozen visit is read only.'});
  const participant=await db.prepare('SELECT * FROM participants WHERE id=?').get(String(visit.participant_record_id));
  if(!participant)return res.status(404).json({error:'Participant not found.'});
  const mode=visitMode||String(visit.visit_mode||'Telephone'),date=actualVisitDate||(hosted?'':new Date().toISOString().slice(0,10));
  const reason=typeof correctionReason==='string'?correctionReason.trim():'';
  const dateChanged=String(visit.actual_visit_date||'')!==date,modeChanged=Boolean(visit.visit_mode)&&String(visit.visit_mode)!==mode;
  if(hosted){
    if(!participant.participant_id)return res.status(409).json({error:'Enrollment is required before EDC entry.'});
    if(!validDate(date))return res.status(400).json({error:'Enter the actual visit date using the date picker.'});
    if(date>currentDate())return res.status(400).json({error:'Actual visit date cannot be in the future.'});
    if(!['In-clinic','Telephone','Remote'].includes(mode))return res.status(400).json({error:'Select a valid visit mode.'});
    if(visit.visit_number==='V0'&&mode!=='In-clinic')return res.status(400).json({error:'Protocol Table III: baseline V0 must be in-clinic.'});
    if(expectedVisitVersion!==Number(visit.version))return res.status(409).json({error:'Newer visit revision exists. Reload the visit before retrying.',visitVersion:visit.version});
    if(reason.length>500)return res.status(400).json({error:'Correction reason must be at most 500 characters.'});
    if((dateChanged||modeChanged)&&await db.prepare("SELECT id FROM ecrf_forms WHERE visit_id=? AND status IN ('Submitted','Signed') LIMIT 1").get(visitId)&&!reason)
      return res.status(400).json({error:'Correction reason is required to change visit date or mode after a form was submitted.'});
    if(modeChanged&&await db.prepare("SELECT id FROM ecrf_forms WHERE visit_id=? AND form_code='FOLLOWUP_CLINICAL' AND status='Submitted'").get(visitId)&&!entries.some(e=>e.formCode==='FOLLOWUP_CLINICAL'&&e.status==='Submitted'))
      return res.status(400).json({error:'Changing visit mode requires resubmitting the follow-up clinical form.'});
    if(!entries.length&&!dateChanged&&!modeChanged)return res.json({ok:true,formsSaved:0,visitCompletion:Number(visit.edc_completion_pct),findings:[]});
  }
  const definitions=hosted?await dynamicDefinitions(String(visit.visit_number)):{};
  const results:any[]=[];
  for(const entry of entries){
    const r=await writeEdcForm(req,visitId,entry,visit,participant,mode,reason||undefined,definitions,hosted);
    if(r.status>=400)return res.status(r.status).json({...r.body,formCode:entry.formCode});
    results.push(r.body);
  }
  if(hosted&&mode!=='In-clinic'&&modeChanged){
    const safety=await db.prepare("SELECT data_json FROM ecrf_forms WHERE visit_id=? AND form_code='PMP_SAFETY_REVIEW_V2' AND status='Submitted'").get(visitId);
    if(safety&&JSON.parse(String(safety.data_json)).device_related==='Yes')return res.status(400).json({error:'A saved device-related adverse event requires in-clinic assessment.'});
  }
  const findings=results.flatMap(r=>r.findings),now=new Date().toISOString();
  let visitCompletion=results.at(-1)?.completionPct??Number(visit.edc_completion_pct);
  let nextVisitStatus=entries.at(-1)?.status==='Submitted'&&visitCompletion===100?'Completed':'In Progress';
  if(hosted){
    const required=requiredForms(String(visit.visit_number),mode),saved=await db.prepare('SELECT form_code,status,completion_pct FROM ecrf_forms WHERE visit_id=?').all(visitId);
    visitCompletion=Math.round(required.reduce((acc,code)=>acc+Number(saved.find(f=>f.form_code===code)?.completion_pct||0),0)/required.length);
    nextVisitStatus=required.every(code=>saved.some(f=>f.form_code===code&&['Submitted','Signed'].includes(String(f.status))&&Number(f.completion_pct)===100))?'Completed':'In Progress';
  }
  await db.prepare("UPDATE visits SET visit_status=?,actual_visit_date=?,visit_mode=?,edc_completion_pct=?,sdv_status=CASE WHEN sdv_status='Verified' THEN 'Re-verification required' ELSE sdv_status END,version=version+1,updated_at=? WHERE id=?").run(nextVisitStatus,date,mode,visitCompletion,now,visitId);
  if(hosted&&(dateChanged||modeChanged)){
    const actor=req.authUser!;
    await logAudit({userId:actor.id,userName:actor.full_name,userRole:actor.role,siteId:String(participant.site_id),participantId:String(participant.id),visitId,entityType:'visit',entityId:visitId,action:'RECORD_VISIT_METADATA',previousValue:JSON.stringify({actualVisitDate:visit.actual_visit_date,visitMode:visit.visit_mode}),newValue:JSON.stringify({actualVisitDate:date,visitMode:mode}),reason:reason||'Initial visit data entry',recordVersion:Number(visit.version)+1});
    // Date belongs to the visit, not to each individual form. A real out-of-window
    // date is recorded (never rewritten), and flagged once for CRA review.
    await db.prepare("UPDATE queries SET current_value=? WHERE visit_id=? AND field_name='actual_visit_date' AND category='Visit window review' AND status NOT IN ('Closed','Cancelled')").run(date,visitId);
  }
  if(hosted&&(date<String(visit.window_open_date).slice(0,10)||date>String(visit.window_close_date).slice(0,10))){
    const finding={code:'EC-WINDOW-001',severity:'query',field:'actual_visit_date',message:'Actual visit date is outside the scheduled visit window. Date saved; CRA review required.',category:'Visit window review'};
    findings.push(finding);
    const existing=await db.prepare("SELECT id FROM queries WHERE visit_id=? AND field_name='actual_visit_date' AND category='Visit window review' AND status NOT IN ('Closed','Cancelled') LIMIT 1").get(visitId);
    if(!existing)await db.prepare("INSERT INTO queries (id,site_id,participant_record_id,visit_id,form_code,field_name,original_value,current_value,description,category,priority,status,raised_by,raised_at,assigned_to) VALUES (?,?,?,?,NULL,'actual_visit_date',?,?,?,?,'Medium','Open','System Edit Check',?,'Site CRC')").run('QRY-'+crypto.randomUUID(),participant.site_id,participant.id,visitId,date,date,finding.message,finding.category,now);
  }
  res.json({ok:true,formsSaved:results.length,completionPct:results.at(-1)?.completionPct??visitCompletion,visitCompletion,findings,clearedQueries:results.reduce((n,r)=>n+Number(r.clearedQueries||0),0),forms:results});
}
apiRouter.post('/visits/:visitId/ecrf/batch', requirePermission('edit'), route(async(req,res)=>saveVisitEdc(req,res,req.body?.forms,true)));
apiRouter.post('/visits/:visitId/ecrf/recheck-vitals', requirePermission('edit'), route(async(req,res)=>{
 if(process.env.PMP_MODE!=='edge-staging')return res.status(403).json({error:'Hosted staging only.'});
 const db=getDb(),visitId=String(req.params.visitId),visit=await db.prepare('SELECT * FROM visits WHERE id=? FOR UPDATE').get(visitId);
 if(!visit)return res.status(404).json({error:'Visit not found.'});
 if(visit.pi_signature_status==='Signed'||visit.freeze_status==='Frozen'||visit.lock_status==='Locked')return res.status(423).json({error:'Signed, frozen or locked visit is read only.'});
 if(Number(visit.version)!==req.body?.expectedVisitVersion)return res.status(409).json({error:'Visit revision changed. Reload before rechecking.'});
 const participant=await db.prepare('SELECT id,site_id FROM participants WHERE id=?').get(visit.participant_record_id);
 const f=await db.prepare("SELECT * FROM ecrf_forms WHERE visit_id=? AND form_code='VITALS'").get(visitId);
 if(!participant||!f||f.status!=='Submitted'||Number(f.completion_pct)!==100||Number(f.version)!==req.body?.expectedVersion)return res.status(409).json({error:'Submit complete saved vital signs first, then recheck.'});
 const clearedQueries=await recheckVitalQueries(req,visitId,participant,JSON.parse(String(f.data_json)));
 res.json({ok:true,clearedQueries});
}));
apiRouter.post('/visits/:visitId/ecrf/recheck-system-queries',requirePermission('edit'),route(async(req,res)=>{
 if(process.env.PMP_MODE!=='edge-staging'||!['Principal Investigator','Clinical Research Coordinator','Sub-Investigator'].includes(req.authUser!.role))return res.status(403).json({error:'Assigned site data-entry staff required.'});
 const db=getDb(),visitId=String(req.params.visitId),visit=await db.prepare('SELECT * FROM visits WHERE id=? FOR UPDATE').get(visitId);
 if(!visit)return res.status(404).json({error:'Visit not found.'});
 if(visit.pi_signature_status==='Signed'||visit.freeze_status==='Frozen'||visit.lock_status==='Locked')return res.status(423).json({error:'Signed, frozen or locked visit is read only.'});
 if(Number(visit.version)!==req.body?.expectedVisitVersion)return res.status(409).json({error:'Visit revision changed. Reload before rechecking.'});
 const participant=await db.prepare('SELECT id,site_id FROM participants WHERE id=?').get(visit.participant_record_id);
 if(!participant)return res.status(404).json({error:'Participant not found.'});
 const f=await db.prepare("SELECT * FROM ecrf_forms WHERE visit_id=? AND form_code='VITALS'").get(visitId);
 if(Number(f?.version||0)!==req.body?.expectedVitalVersion)return res.status(409).json({error:'Vital-sign revision changed. Reload before rechecking.'});
 const vitalsCleared=f&&f.status==='Submitted'&&f.freeze_status!=='Frozen'&&Number(f.completion_pct)===100?await recheckVitalQueries(req,visitId,participant,JSON.parse(String(f.data_json)),true):0;
 const windowCleared=await recheckWindowQueries(req,visit,participant);
 const outstanding=await db.prepare("SELECT id FROM queries WHERE visit_id=? AND status NOT IN ('Closed','Cancelled')").all(visitId);
 res.json({ok:true,clearedQueries:vitalsCleared+windowCleared,remainingQueries:outstanding.length});
}));
apiRouter.post('/visits/:visitId/ecrf/:formCode', requirePermission('edit'), route(async(req,res)=>saveVisitEdc(req,res,[{...req.body,formCode:String(req.params.formCode)}],false)));

// ==========================================
// QUERY MANAGEMENT
// ==========================================
apiRouter.get('/queries', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = (await db.prepare(`
    SELECT q.*, p.participant_id, p.screening_id, s.site_code, v.visit_number,
      CAST(julianday('now') - julianday(q.raised_at) AS INTEGER) as ageing_days
    FROM queries q
    JOIN participants p ON p.id = q.participant_record_id
    JOIN sites s ON s.id = q.site_id
    LEFT JOIN visits v ON v.id = q.visit_id
    ORDER BY q.raised_at DESC
  `).all());
  res.json(rows);
}));

apiRouter.get('/queries/:id/messages', route(async (req: Request, res: Response) => {
  const db = getDb();
  if (!await db.prepare('SELECT id FROM queries WHERE id=?').get(String(req.params.id))) return res.status(404).json({error:'Query not found.'});
  const msgs = (await db.prepare('SELECT * FROM query_messages WHERE query_id = ? ORDER BY created_at ASC').all(String(req.params.id)));
  res.json(msgs);
}));

apiRouter.post('/queries', requirePermission('raise_query'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const b = req.body;
  const participant=await db.prepare('SELECT id,site_id FROM participants WHERE id=?').get(b.participant_record_id);
  if(!participant||String(participant.site_id)!==String(b.site_id)) return res.status(404).json({error:'Participant not found at selected site.'});
  const linkedVisit=b.visit_id?await db.prepare('SELECT id,visit_number FROM visits WHERE id=? AND participant_record_id=?').get(b.visit_id,b.participant_record_id):null;
  if(b.visit_id&&!linkedVisit) return res.status(404).json({error:'Visit not found for participant.'});
  if(!String(b.description||'').trim()) return res.status(400).json({error:'Query description required.'});
  let sourceValue=b.original_value||null;
  if(process.env.PMP_MODE==='edge-staging'&&b.field_name){
    if(!linkedVisit||!b.form_code)return res.status(400).json({error:'Select a supported form field from this visit.'});
    const f=await db.prepare('SELECT data_json FROM ecrf_forms WHERE visit_id=? AND form_code=?').get(b.visit_id,b.form_code);
    const fields=FORM_FIELDS[String(b.form_code)]||(await dynamicDefinitions(String(linkedVisit.visit_number)))[String(b.form_code)]?.fields.map(x=>x.key);
    const snapshot=f?flattenSavedFields(JSON.parse(String(f.data_json))):{};
    if(!f||(!fields?.includes(String(b.field_name))&&!Object.hasOwn(snapshot,String(b.field_name))))return res.status(400).json({error:'Select a saved form and supported field from this visit.'});
    sourceValue=Object.hasOwn(snapshot,String(b.field_name))?String(snapshot[String(b.field_name)]):null;
  }
  const id = 'QRY-'+crypto.randomUUID();
  const now = new Date().toISOString();
  (await db.prepare(`
    INSERT INTO queries (
      id, site_id, participant_record_id, visit_id, form_code, field_name,
      original_value, current_value, description, category, priority, status,
      raised_by, raised_at, assigned_to, due_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?, ?)
  `).run(
    id, b.site_id, b.participant_record_id, b.visit_id || null, b.form_code || null, b.field_name || null,
    sourceValue, process.env.PMP_MODE==='edge-staging'?sourceValue:b.current_value || null, b.description, b.category || 'Other',
    b.priority || 'Medium', req.authUser!.full_name, now, b.assigned_to || 'Site CRC', b.due_date || null
  ));
  (await db.prepare(`INSERT INTO query_messages (id, query_id, sender_name, sender_role, message, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(`QM-${Date.now()}`, id, req.authUser!.full_name, req.authUser!.role, b.description, now));

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    siteId: b.site_id,
    action: 'RAISE_QUERY',
    entityType: 'query',
    entityId: id,
    participantId: b.participant_record_id,
    visitId: b.visit_id,
    newValue: b.description,
  }));
  res.status(201).json({ id });
}));

apiRouter.post('/queries/:id/respond', requirePermission('respond_query'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const { message, correction_reason } = req.body;
  const q=await db.prepare('SELECT * FROM queries WHERE id=?'+(process.env.PMP_MODE==='edge-staging'?' FOR UPDATE':'')).get(String(req.params.id));
  if(!q) return res.status(404).json({error:'Query not found.'});
  if(!['Open','Assigned','Pending Site Response','Reopened'].includes(String(q.status))||!String(message||'').trim()) return res.status(409).json({error:'Only open queries can be answered; response required.'});
  const now = new Date().toISOString();
  (await db.prepare(`INSERT INTO query_messages (id, query_id, sender_name, sender_role, message, correction_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(`QM-${Date.now()}`, String(req.params.id), req.authUser!.full_name, req.authUser!.role, message, correction_reason || null, now));
  (await db.prepare(`UPDATE queries SET status = 'Answered' WHERE id = ?`).run(String(req.params.id)));

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    siteId:String(q.site_id),participantId:String(q.participant_record_id),
    action: 'RESPOND_QUERY',
    entityType: 'query',
    entityId: String(req.params.id),
    newValue: message,
  }));
  res.json({ ok: true });
}));

apiRouter.post('/queries/:id/close', requirePermission('close_query'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const q=await db.prepare('SELECT * FROM queries WHERE id=?'+(process.env.PMP_MODE==='edge-staging'?' FOR UPDATE':'')).get(String(req.params.id));
  if(!q) return res.status(404).json({error:'Query not found.'});
  if(q.status!=='Answered') return res.status(409).json({error:'An answered query is required before closure.'});
  const now = new Date().toISOString();
  (await db.prepare(`UPDATE queries SET status = 'Closed', closed_by = ?, closed_at = ? WHERE id = ?`)
    .run(req.authUser!.full_name, now, String(req.params.id)));
  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    siteId:String(q.site_id),participantId:String(q.participant_record_id),
    action: 'CLOSE_QUERY',
    entityType: 'query',
    entityId: String(req.params.id),
    newValue: 'Closed',
  }));
  res.json({ ok: true });
}));

apiRouter.post('/queries/:id/reopen',requirePermission('close_query'),route(async(req,res)=>{
  const db=getDb(),id=String(req.params.id),reason=String(req.body?.reason||'').trim();
  const q=await db.prepare('SELECT * FROM queries WHERE id=?'+(process.env.PMP_MODE==='edge-staging'?' FOR UPDATE':'')).get(id);
  if(!q)return res.status(404).json({error:'Query not found.'});
  if(!['Answered','Closed'].includes(String(q.status))||!reason||reason.length>2000)return res.status(409).json({error:'An answered or closed query and reopen reason are required.'});
  const now=new Date().toISOString(),u=req.authUser!;
  await db.prepare("UPDATE queries SET status='Reopened',reopen_reason=?,closed_by=NULL,closed_at=NULL WHERE id=?").run(reason,id);
  await db.prepare('INSERT INTO query_messages (id,query_id,sender_name,sender_role,message,created_at) VALUES (?,?,?,?,?,?)').run('QM-'+crypto.randomUUID(),id,u.full_name,u.role,'Reopened: '+reason,now);
  await logAudit({userId:u.id,userName:u.full_name,userRole:u.role,siteId:String(q.site_id),participantId:String(q.participant_record_id),action:'REOPEN_QUERY',entityType:'query',entityId:id,newValue:'Reopened',previousValue:String(q.status),reason});
  res.json({ok:true});
}));

// ==========================================
// SAFETY (AE / SAE / ENDPOINTS / APPENDIX 1)
// ==========================================
apiRouter.get('/safety', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const events = (await db.prepare(`
    SELECT ae.*, p.participant_id, p.initials, s.site_code
    FROM adverse_events ae
    JOIN participants p ON p.id = ae.participant_record_id
    JOIN sites s ON s.id = p.site_id
    ORDER BY ae.site_awareness_datetime DESC
  `).all());
  const endpoints = (await db.prepare(`
    SELECT ep.*, p.participant_id, p.initials, s.site_code
    FROM clinical_endpoints ep
    JOIN participants p ON p.id = ep.participant_record_id
    JOIN sites s ON s.id = p.site_id
    ORDER BY ep.event_date DESC
  `).all());
  const incidents = (await db.prepare(`
    SELECT ir.*, p.participant_id, p.initials
    FROM incident_reports ir
    JOIN participants p ON p.id = ir.participant_record_id
    ORDER BY ir.created_at DESC
  `).all());
  res.json({ events, endpoints, incidents });
}));

apiRouter.post('/safety/ae', requirePermission('create'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const b = req.body;
  if(!await db.prepare('SELECT id FROM participants WHERE id=?').get(b.participant_record_id)) return res.status(404).json({error:'Participant not found.'});
  if(b.visit_id&&!await db.prepare('SELECT id FROM visits WHERE id=? AND participant_record_id=?').get(b.visit_id,b.participant_record_id))return res.status(404).json({error:'Visit not found for participant.'});
  const id = 'AE-'+crypto.randomUUID();
  const now = new Date().toISOString();
  const awareMs = new Date(b.site_awareness_datetime || now).getTime();
  const deadline24h = new Date(awareMs + 24 * 3600 * 1000).toISOString();
  const deadline14d = new Date(awareMs + 14 * 24 * 3600 * 1000).toISOString();
  const isDeviceRel = b.device_relatedness === 'Possible' || b.device_relatedness === 'Definite';

  (await db.prepare(`
    INSERT INTO adverse_events (
      id, participant_record_id, visit_id, event_term, description, onset_datetime,
      site_awareness_datetime, is_serious, seriousness_criteria, severity,
      device_relatedness, procedure_relatedness, outcome,
      sae_24h_deadline, des_24h_deadline, device_sae_14d_deadline,
      in_clinic_required, safety_review_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, b.participant_record_id, b.visit_id || null, b.event_term, b.description || '',
    b.onset_datetime || now, b.site_awareness_datetime || now,
    b.is_serious ? 1 : 0, JSON.stringify(b.seriousness_criteria || []),
    b.severity || 'Moderate', b.device_relatedness || 'Not related',
    b.procedure_relatedness || 'Not related', b.outcome || 'Ongoing',
    b.is_serious ? deadline24h : null,
    isDeviceRel ? deadline24h : null,
    b.is_serious && isDeviceRel ? deadline14d : null,
    isDeviceRel ? 1 : 0,
    'Pending Safety Review', now
  ));

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    action: 'REPORT_ADVERSE_EVENT',
    entityType: 'adverse_event',
    entityId: id,
    participantId: b.participant_record_id,
    newValue: `${b.event_term} (Serious=${Boolean(b.is_serious)}, Device=${b.device_relatedness})`,
  }));

  res.status(201).json({ id });
}));

// ==========================================
// DEVICES & IFU REPOSITORY
// ==========================================
apiRouter.get('/devices/ifu', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const brands = (await db.prepare('SELECT * FROM device_brands_ifu ORDER BY id').all());
  const implanted = (await db.prepare(`
    SELECT d.*, p.participant_id, s.site_code
    FROM implanted_devices d
    JOIN participants p ON p.id = d.participant_record_id
    JOIN sites s ON s.id = p.site_id
    ORDER BY d.implantation_date DESC
  `).all());
  res.json({ brands, implanted });
}));

// ==========================================
// MONITORING, SDV, SIGNATURES, DEVIATIONS, LOCKS, DOCS, AUDIT
// ==========================================
apiRouter.get('/monitoring', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const visits = (await db.prepare(`
    SELECT mv.*, s.site_code, s.hospital_name
    FROM monitoring_visits mv JOIN sites s ON s.id = mv.site_id
    ORDER BY mv.visit_date DESC
  `).all());
  const pendingSdv = (await db.prepare(`
    SELECT v.id as visit_id, v.visit_number, v.visit_name, v.sdv_status, v.pi_signature_status,v.visit_status,v.edc_completion_pct,
      p.id as participant_record_id, p.participant_id, s.site_code
    FROM visits v
    JOIN participants p ON p.id = v.participant_record_id
    JOIN sites s ON s.id = p.site_id
    WHERE v.visit_status IN ('In Progress','Completed')
    ORDER BY v.target_date DESC
  `).all());
  res.json({ visits, pendingSdv });
}));

apiRouter.post('/sdv/:visitId', requirePermission('verify_sdv'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const { sdv_status } = req.body;
  const visitId = String(req.params.visitId);
  const visit=await db.prepare('SELECT * FROM visits WHERE id=?'+(process.env.PMP_MODE==='edge-staging'?' FOR UPDATE':'')).get(visitId);
  if(!visit) return res.status(404).json({error:'Visit not found.'});
  if(process.env.PMP_MODE==='edge-staging'&&(visit.lock_status==='Locked'||visit.freeze_status==='Frozen'))return res.status(423).json({error:'Visit locked or frozen.'});
  if(process.env.PMP_MODE==='edge-staging'&&sdv_status==='Verified'&&visit.visit_status!=='Completed')return res.status(409).json({error:'Complete and submit the visit before verification.'});
  if(!['Not reviewed','Verified','Discrepancy'].includes(sdv_status)) return res.status(400).json({error:'Invalid SDV status.'});
  (await db.prepare('UPDATE visits SET sdv_status = ?, updated_at = ? WHERE id = ?')
    .run(sdv_status, new Date().toISOString(), visitId));
  (await db.prepare(process.env.PMP_MODE==='edge-staging'?"UPDATE ecrf_forms SET sdv_status = ?,field_sdv_json='{}' WHERE visit_id = ?":'UPDATE ecrf_forms SET sdv_status = ? WHERE visit_id = ?')
    .run(sdv_status, visitId));
  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    action: 'UPDATE_SDV_STATUS',
    entityType: 'visit',
    entityId: visitId,
    visitId,
    newValue: sdv_status,
  }));
  res.json({ ok: true });
}));

apiRouter.post('/sdv/:visitId/field',requirePermission('verify_sdv'),route(async(req,res)=>{
 const db=getDb(),a=req.authUser!,b=req.body||{},id=String(req.params.visitId);
 const visit=await db.prepare('SELECT * FROM visits WHERE id=? FOR UPDATE').get(id);
 if(!visit)return res.status(404).json({error:'Visit not found.'});
 if(visit.lock_status==='Locked'||visit.freeze_status==='Frozen')return res.status(423).json({error:'Visit is locked or frozen.'});
 const f=await db.prepare('SELECT * FROM ecrf_forms WHERE visit_id=? AND form_code=?').get(id,b.formCode);
 const reason=String(b.reason||'').trim(),key=String(b.field||''),state=b.status;
 if(!f||!['Submitted','Signed'].includes(String(f.status))||f.version!==b.expectedVersion||!['Verified','Discrepancy'].includes(state)||!reason||reason.length>500)return res.status(409).json({error:'Review the current submitted form and enter source reference or discrepancy reason.'});
 const saved=flattenSavedFields(JSON.parse(String(f.data_json)));if(!Object.hasOwn(saved,key)||saved[key]===''||saved[key]===null||saved[key]==='Unanswered'||typeof saved[key]==='object')return res.status(400).json({error:'Select an answered field.'});
 const checks=JSON.parse(String(f.field_sdv_json||'{}')),now=new Date().toISOString();
 checks[key]={status:state,reviewedAt:now,reviewedBy:a.full_name,version:f.version,reason};
 const dataKeys=Object.keys(saved).filter(k=>saved[k]!==null&&saved[k]!==''&&saved[k]!=='Unanswered');
 const all=dataKeys.every(k=>checks[k]?.status==='Verified'&&checks[k]?.version===f.version);
 const status=Object.values(checks).some((c:any)=>c.status==='Discrepancy')?'Discrepancy':all?'Verified':'Not reviewed';
 await db.prepare('UPDATE ecrf_forms SET field_sdv_json=?,sdv_status=? WHERE id=?').run(JSON.stringify(checks),status,f.id);
 const forms=await db.prepare('SELECT sdv_status FROM ecrf_forms WHERE visit_id=?').all(id);
 const visitStatus=forms.every(x=>x.sdv_status==='Verified')&&visit.visit_status==='Completed'?'Verified':forms.some(x=>x.sdv_status==='Discrepancy')?'Discrepancy':'Not reviewed';
 await db.prepare('UPDATE visits SET sdv_status=?,updated_at=? WHERE id=?').run(visitStatus,now,id);
 await logAudit({userId:a.id,userName:a.full_name,userRole:a.role,action:'FIELD_SDV',entityType:'ecrf_form',entityId:String(f.id),participantId:String(visit.participant_record_id),visitId:id,formName:String(f.form_code),fieldName:key,newValue:state,reason,recordVersion:Number(f.version)});
 res.json({ok:true,status,visitStatus});
}));
apiRouter.post('/sign/:visitId', requirePermission('sign'), route(async (req: Request, res: Response) => {
  if (process.env.PMP_MODE === 'edge-staging') return res.status(403).json({ error: 'Clinical electronic signatures require validation and are disabled in hosted staging.' });
  const db = getDb();
  const visitId = String(req.params.visitId);
  const visit = (await db.prepare('SELECT * FROM visits WHERE id = ?').get(visitId)) as Record<string, unknown> | undefined;
  if (!visit) return res.status(404).json({ error: 'Visit not found' });

  const now = new Date().toISOString();
  const sigId = `SIG-${Date.now().toString().slice(-6)}`;
  const hash = crypto.createHash('sha256').update(`${visitId}|${req.authUser!.id}|${now}`).digest('hex');

  (await db.prepare(`
    INSERT INTO electronic_signatures (
      id, participant_record_id, visit_id, form_code, signer_id, signer_name,
      signer_role, signature_meaning, signed_at, record_version, snapshot_hash
    ) VALUES (?, ?, ?, 'ALL_VISIT_FORMS', ?, ?, ?, 'I attest that the clinical data in this visit eCRF is accurate and complete.', ?, ?, ?)
  `).run(sigId, String(visit.participant_record_id), visitId, req.authUser!.id, req.authUser!.full_name, req.authUser!.role, now, Number(visit.version), hash));

  (await db.prepare(`UPDATE visits SET pi_signature_status = 'Signed', updated_at = ? WHERE id = ?`).run(now, visitId));
  (await db.prepare(`UPDATE ecrf_forms SET status = 'Signed', pi_signed_by = ?, pi_signed_at = ? WHERE visit_id = ?`)
    .run(req.authUser!.full_name, now, visitId));

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    action: 'PI_ELECTRONIC_SIGNATURE',
    entityType: 'visit',
    entityId: visitId,
    participantId: String(visit.participant_record_id),
    visitId,
    newValue: `Signed (SHA256: ${hash.slice(0, 12)}...)`,
  }));

  res.json({ ok: true, sigId, hash });
}));

apiRouter.get('/deviations', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = (await db.prepare(`
    SELECT pd.*, s.site_code, p.participant_id
    FROM protocol_deviations pd
    JOIN sites s ON s.id = pd.site_id
    LEFT JOIN participants p ON p.id = pd.participant_record_id
    ORDER BY pd.detection_date DESC
  `).all());
  res.json(rows);
}));

apiRouter.get('/documents', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = (await db.prepare('SELECT * FROM documents ORDER BY uploaded_at DESC').all());
  res.json(rows);
}));

apiRouter.get('/locks', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const history = (await db.prepare('SELECT * FROM database_locks ORDER BY performed_at DESC').all());
  const readiness = {
    openQueries: ((await db.prepare("SELECT COUNT(*) as cnt FROM queries WHERE status NOT IN ('Closed','Cancelled')").get()) as { cnt: number }).cnt,
    pendingSdv: ((await db.prepare("SELECT COUNT(*) as cnt FROM visits WHERE visit_status = 'Completed' AND sdv_status != 'Verified'").get()) as { cnt: number }).cnt,
    pendingSignatures: ((await db.prepare("SELECT COUNT(*) as cnt FROM visits WHERE visit_status = 'Completed' AND pi_signature_status != 'Signed'").get()) as { cnt: number }).cnt,
    pendingSafety: ((await db.prepare("SELECT COUNT(*) as cnt FROM adverse_events WHERE safety_review_status LIKE 'Pending%'").get()) as { cnt: number }).cnt,
    openDeviations: ((await db.prepare("SELECT COUNT(*) as cnt FROM protocol_deviations WHERE status = 'Open'").get()) as { cnt: number }).cnt,
  };
  res.json({ history, readiness });
}));

apiRouter.post('/locks', requirePermission('freeze'), route(async (req: Request, res: Response) => {
  const db = getDb();
  const { lock_level, target_id, action, reason } = req.body;
  const id = `LCK-${Date.now().toString().slice(-6)}`;
  const now = new Date().toISOString();

  (await db.prepare(`
    INSERT INTO database_locks (id, lock_level, target_id, action, reason, performed_by, performed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, lock_level, target_id, action, reason, req.authUser!.full_name, now));

  if (lock_level === 'Visit') {
    if (action === 'Freeze') (await db.prepare("UPDATE visits SET freeze_status = 'Frozen' WHERE id = ?").run(target_id));
    if (action === 'Lock') (await db.prepare("UPDATE visits SET lock_status = 'Locked' WHERE id = ?").run(target_id));
    if (action === 'Unlock') (await db.prepare("UPDATE visits SET lock_status = 'Unlocked', freeze_status = 'Open' WHERE id = ?").run(target_id));
  }

  (await logAudit({
    userId: req.authUser!.id,
    userName: req.authUser!.full_name,
    userRole: req.authUser!.role,
    action: `DATABASE_${action.toUpperCase()}`,
    entityType: lock_level.toLowerCase(),
    entityId: target_id,
    newValue: action,
    reason,
  }));

  res.status(201).json({ id });
}));

apiRouter.get('/audit-trail', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = (await db.prepare('SELECT * FROM audit_trail ORDER BY timestamp DESC LIMIT 250').all());
  res.json(rows);
}));

apiRouter.get('/reports/summary', route(async (_req: Request, res: Response) => {
  const db = getDb();
  const counts=await db.prepare(`SELECT
    (SELECT COUNT(DISTINCT participant_record_id) FROM clinical_endpoints WHERE endpoint_category LIKE '%MACE%') as "maceCount",
    (SELECT COUNT(DISTINCT participant_record_id) FROM clinical_endpoints WHERE endpoint_category LIKE '%PoCE%') as "poceCount",
    (SELECT COUNT(*) FROM participants WHERE participant_id IS NOT NULL AND status != 'Screen Failure') as "enrolledCount"`).get() as {maceCount:number;poceCount:number;enrolledCount:number};
  const {maceCount,poceCount,enrolledCount}=counts;
  const {brandDist,vesselDist}=await readBundle({
    brandDist:{sql:'SELECT brand_name, COUNT(*) as count FROM implanted_devices GROUP BY brand_name'},
    vesselDist:{sql:'SELECT target_vessel, COUNT(*) as count FROM lesions GROUP BY target_vessel'}
  });
  res.json({
    enrolledCount,
    maceParticipantCount: maceCount,
    poceParticipantCount: poceCount,
    maceRatePct: enrolledCount > 0 ? Number(((maceCount / enrolledCount) * 100).toFixed(2)) : 0,
    brandDist,
    vesselDist,
  });
}));

apiRouter.get('/reports/sponsor-insights', route(async (req,res)=>{
 if(!['Sponsor','System Administrator'].includes(req.authUser?.role||''))return res.status(403).json({error:'Sponsor access required.'});
 res.json(await sponsorInsights());
}));
