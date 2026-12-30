import { Request, Response, NextFunction } from 'express';
import { getDb, CLINXEL_PROJECT_REF } from '../db/connection.js';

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
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

// For public edge staging, verify the user with the exact project's Auth server
// and require the explicitly provisioned immutable UUID. Neither browser headers,
// email nor user-editable metadata may select roles.
export async function resolveEdgeUser(authorization: string | undefined, request: typeof fetch = fetch): Promise<string | null> {
  const allowed = process.env.CLINXEL_STAGING_OPERATOR_ID;
  const token = authorization?.match(/^Bearer ([A-Za-z0-9._-]+)$/i)?.[1];
  const key = process.env.SUPABASE_ANON_KEY || process.env.CLINXEL_PUBLISHABLE_KEY;
  if (!allowed || !/^[a-f0-9-]{36}$/i.test(allowed) || !token || token.length > 8192 || !key) return null;
  try {
    const response = await request('https://' + CLINXEL_PROJECT_REF + '.supabase.co/auth/v1/user', {
      headers: { apikey: key, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(10000), redirect: 'error',
    });
    if (!response.ok) return null;
    const user = await response.json() as { id?: string; is_anonymous?: boolean; email_confirmed_at?: string; banned_until?: string };
    if (user.id !== allowed || user.is_anonymous || !user.email_confirmed_at ||
        (user.banned_until && Date.parse(user.banned_until) > Date.now())) return null;
    return user.id;
  } catch { return null; }
}
export async function attachAuthUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  const isEdge = process.env.PMP_MODE === 'edge-staging';
  const userId = isEdge ? await resolveEdgeUser(req.headers.authorization)
    : (req.headers['x-user-id'] as string) || 'USR-01';
  if (!userId) { res.status(401).json({ error: 'Authorized CLINXEL staging login required.' }); return; }
  const db = getDb();
  const userRow = (await db.prepare('SELECT * FROM users WHERE id = ? AND status = ?').get(userId, 'Active')) as Record<string, unknown> | undefined;

  if (!userRow || (isEdge && userRow.role !== 'System Administrator')) {
    res.status(401).json({ error: 'Invalid or suspended user session' });
    return;
  }

  const siteRows = (await db
    .prepare('SELECT site_id FROM user_site_assignments WHERE user_id = ?')
    .all(userId)) as Array<{ site_id: string }>;

  req.authUser = {
    id: String(userRow.id),
    username: String(userRow.username),
    full_name: String(userRow.full_name),
    email: String(userRow.email),
    role: String(userRow.role),
    organization: String(userRow.organization),
    can_access_pii: Number(userRow.can_access_pii),
    permissions: JSON.parse(String(userRow.permissions_json || '[]')),
    assignedSites: siteRows.map((s) => s.site_id),
  };

  next();
}

export function requirePermission(perm: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!user.permissions.includes(perm)) {
      res.status(403).json({
        error: `Permission denied: role '${user.role}' lacks '${perm}' privilege.`,
      });
      return;
    }
    next();
  };
}
