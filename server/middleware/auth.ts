import { Request, Response, NextFunction } from 'express';
import { Buffer } from 'node:buffer';
import { getDb, CLINXEL_PROJECT_REF } from '../db/connection.js';
import { canUseRoute, isCurrentDateRange, ROLE_PERMISSIONS, SINGLE_SITE_ROLES, SITE_ROLES, workspaceRole } from './workspace.js';

export interface AuthUser {
  id: string;
  username: string;
  full_name: string;
  email: string;
  role: string;
  organization: string;
  can_access_pii: number;
  permissions: string[];
  assignedSites: string[];
  status?: string;
  cro_id?: string|null;
  passwordChangeRequired?: boolean;
}

declare global { namespace Express { interface Request { authUser?: AuthUser } } }

export const AUTH_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The Auth server verifies identity only. Role/site delegation comes exclusively from the private DB.
export async function resolveEdgeIdentity(authorization: string | undefined, request: typeof fetch = fetch): Promise<{id:string;passwordChangeRequired:boolean}|null> {
  const token = authorization?.match(/^Bearer ([A-Za-z0-9._-]+)$/i)?.[1];
  const key = process.env.SUPABASE_ANON_KEY || process.env.CLINXEL_PUBLISHABLE_KEY;
  if (!token || token.length > 8192 || !key) return null;
  try {
    const response = await request('https://' + CLINXEL_PROJECT_REF + '.supabase.co/auth/v1/user', {
      headers: { apikey: key, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(10000), redirect: 'error',
    });
    if (!response.ok) return null;
    const user = await response.json() as { id?: string; is_anonymous?: boolean; email_confirmed_at?: string; banned_until?: string; app_metadata?: Record<string,unknown>; factors?:Array<{status?:string}> };
    if (!user.id || !AUTH_UUID.test(user.id) || user.is_anonymous || !user.email_confirmed_at ||
        (user.banned_until && Date.parse(user.banned_until) > Date.now())) return null;
    // Credential epoch comes from server-controlled Auth metadata, not user metadata.
    // The Auth server has already verified the token; reject tokens issued before
    // a CLINXEL password reset, without adding another database call.
    if(user.factors?.some(f=>f.status==='verified')){
      const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
      // Hosted staging uses password-only sign-in, including accounts with
      // previously enrolled factors. Do not remove those factors or relax
      // the assurance requirement outside staging.
      if(claims.sub!==user.id||(claims.aal!=='aal2'&&!(process.env.PMP_MODE==='edge-staging'&&claims.aal==='aal1')))return null;
    }
    const epoch=user.app_metadata?.clinxel_credential_epoch;
    if(epoch){
      const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
      if(claims.sub!==user.id||claims.app_metadata?.clinxel_credential_epoch!==epoch)return null;
    }
    return {id:user.id,passwordChangeRequired:user.app_metadata?.clinxel_password_change_required===true};
  } catch { return null; }
}
export async function resolveEdgeUser(authorization: string | undefined, request: typeof fetch = fetch): Promise<string | null> {
  return (await resolveEdgeIdentity(authorization,request))?.id||null;
}
export async function attachAuthUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  const isEdge = process.env.PMP_MODE === 'edge-staging';
  const identity=isEdge?await resolveEdgeIdentity(req.headers.authorization):null;
  const userId = isEdge ? identity?.id : (req.headers['x-user-id'] as string) || 'USR-01';
  if (!userId) { res.status(401).json({ error: 'Authorized CLINXEL staging login required.' }); return; }
  const db = getDb();
  let userRow:Record<string,unknown>|undefined, siteRows:Record<string,unknown>[];
  if(isEdge){
    // Authorization is checked on every request; combine the three DB reads, not the checks.
    const rows=await db.prepare(`SELECT v.version,u.*,a.site_id AS assignment_site_id,a.role_at_site AS assignment_role,
      a.valid_from AS assignment_from,a.valid_to AS assignment_to
      FROM (SELECT clinxel_pmp.clinxel_workspace_version() AS version) v
      LEFT JOIN users u ON u.id=? AND u.status='Active'
      LEFT JOIN user_site_assignments a ON a.user_id=u.id`).all(userId);
    if(rows[0]?.version!==1){res.status(503).json({error:'Workspace access migration required.'});return;}
    userRow=rows[0]?.id?rows[0]:undefined;
    siteRows=rows.filter(r=>r.assignment_site_id!==null&&r.assignment_site_id!==undefined).map(r=>({site_id:r.assignment_site_id,role_at_site:r.assignment_role,valid_from:r.assignment_from,valid_to:r.assignment_to}));
  }else{
    userRow=await db.prepare('SELECT * FROM users WHERE id = ? AND status = ?').get(userId,'Active');
    siteRows=await db.prepare('SELECT site_id, role_at_site, valid_from, valid_to FROM user_site_assignments WHERE user_id = ?').all(userId);
  }
  if (!userRow) { res.status(401).json({ error: 'Account is not provisioned or is suspended.' }); return; }
  const role = String(userRow.role);
  if (isEdge && (!workspaceRole(role) || !isCurrentDateRange(userRow.delegation_valid_from,userRow.delegation_valid_to) ||
      (role === 'System Administrator' && userId !== process.env.CLINXEL_STAGING_OPERATOR_ID))) {
    res.status(403).json({ error: 'Workspace access is not authorized.' }); return;
  }
  // Existing demo user IDs are not Auth UUIDs and cannot enter hosted staging.
  const assignedSites = [...new Set(siteRows.filter(s => !isEdge || (s.role_at_site === role && isCurrentDateRange(s.valid_from,s.valid_to))).map(s=>String(s.site_id)))];
  if (isEdge && SITE_ROLES.includes(role) && (!assignedSites.length || (SINGLE_SITE_ROLES.includes(role) && assignedSites.length !== 1))) {
    res.status(403).json({ error: 'No valid site delegation. Contact the administrator.' }); return;
  }
  const permissions = isEdge && workspaceRole(role) ? ROLE_PERMISSIONS[role] : JSON.parse(String(userRow.permissions_json || '[]'));
  req.authUser = {
    id:userId, username:String(userRow.username),full_name:String(userRow.full_name),email:String(userRow.email),
    role,organization:String(userRow.organization),status:'Active',cro_id:userRow.cro_id?String(userRow.cro_id):null,
    can_access_pii: isEdge ? (SINGLE_SITE_ROLES.includes(role) && Number(userRow.can_access_pii) === 1 ? 1 : 0) : Number(userRow.can_access_pii),
    permissions,assignedSites,passwordChangeRequired:identity?.passwordChangeRequired||false,
  };
  if(isEdge&&identity?.passwordChangeRequired&& !((req.method==='GET'&&/^\/users\/?$/.test(req.path))||(req.method==='POST'&&/^\/auth\/password\/?$/.test(req.path)))){
    res.status(403).json({error:'Change your temporary password before accessing study data.'});return;
  }
  if (isEdge && workspaceRole(role) && !canUseRoute(role,req.method,req.path)) {
    res.status(403).json({error:'This action is not permitted for your assigned workspace.'}); return;
  }
  next();
}
export function requirePermission(perm: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) { res.status(401).json({ error: 'Authentication required' }); return; }
    if (!req.authUser.permissions.includes(perm)) { res.status(403).json({ error: 'Permission denied for this workspace.' }); return; }
    next();
  };
}
