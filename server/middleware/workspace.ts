// CLINXEL PMP blueprint: permissions are defined by the server, never by browser role fields.
export const ROLES = [
  'System Administrator', 'Sponsor', 'CRO Project Manager', 'Clinical Research Associate',
  'Principal Investigator', 'Clinical Research Coordinator', 'Data Manager', 'QA Officer',
  'Medical Monitor', 'Finance Officer',
] as const;
export type WorkspaceRole = typeof ROLES[number];
export const SITE_ROLES = ['Clinical Research Coordinator','Principal Investigator','Clinical Research Associate','Medical Monitor'];
export const CRO_ROLES=['CRO Project Manager','Clinical Research Associate','Data Manager','QA Officer','Medical Monitor','Finance Officer'];
export const SINGLE_SITE_ROLES = ['Clinical Research Coordinator','Principal Investigator'];
export const ROLE_PERMISSIONS: Record<WorkspaceRole,string[]> = {
  'System Administrator': ['manage_access','manage_cro','manage_sites','create'],
  'Sponsor': ['manage_cro'],
  'CRO Project Manager': [],
  'Clinical Research Associate': ['raise_query','close_query','verify_sdv'],
  'Principal Investigator': ['create','review','record_eligibility','edit','respond_query'],
  'Clinical Research Coordinator': ['create','edit','respond_query','record_eligibility'],
  'Data Manager': ['raise_query','close_query','review'],
  'QA Officer': [],
  'Medical Monitor': ['review'],
  'Finance Officer': [],
};
export function workspaceRole(value: unknown): value is WorkspaceRole {
  return typeof value === 'string' && ROLES.includes(value as WorkspaceRole);
}
const common = ['/users','/study-config'];
const clinicalReads = ['/dashboard','/sites','/participants','/participants/[^/]+/profile','/followups','/visits/[^/]+/ecrf','/queries','/queries/[^/]+/messages','/safety','/devices/ifu','/deviations','/documents'];
const reads: Record<WorkspaceRole,string[]> = {
  'System Administrator': ['/dashboard','/sites','/access/users','/access/cros','/phase0/rtm','/reports/summary','/reports/sponsor-insights'],
  'Sponsor': ['/dashboard','/reports/summary','/reports/sponsor-insights','/access/cros'],
  'CRO Project Manager': ['/dashboard','/sites','/monitoring','/deviations','/reports/summary','/phase0/rtm'],
  'Clinical Research Associate': [...clinicalReads,'/monitoring'],
  'Principal Investigator': [...clinicalReads],
  'Clinical Research Coordinator': [...clinicalReads],
  'Data Manager': ['/dashboard','/sites','/participants','/participants/[^/]+/profile','/followups','/visits/[^/]+/ecrf','/queries','/queries/[^/]+/messages','/monitoring','/locks','/reports/summary','/phase0/rtm'],
  'QA Officer': ['/dashboard','/sites','/monitoring','/deviations','/audit-trail','/phase0/rtm'],
  'Medical Monitor': ['/dashboard','/sites','/safety','/participants','/participants/[^/]+/profile'],
  'Finance Officer': [],
};
const writes: Record<WorkspaceRole,string[]> = {
  'System Administrator': ['/sites','/access/users','/access/users/[^/]+/status','/access/users/[^/]+/password','/access/users/[^/]+/credentials','/access/users/[^/]+/assignment','/access/cros','/access/cros/[^/]+/sites'],
  'Sponsor': ['/access/cros'],
  'CRO Project Manager': [],
  'Clinical Research Associate': ['/queries','/queries/[^/]+/close','/queries/[^/]+/reopen','/sdv/[^/]+','/sdv/[^/]+/field'],
  'Principal Investigator': ['/participants','/participants/[^/]+/details','/participants/[^/]+/consent','/participants/[^/]+/consent/return','/participants/[^/]+/eligibility','/participants/[^/]+/eligibility/supplement','/participants/[^/]+/eligibility/review','/participants/[^/]+/enroll','/participants/[^/]+/exit','/followups/[^/]+/calls','/followups/[^/]+/miss','/visits/[^/]+/ecrf/[^/]+','/queries/[^/]+/respond','/safety/ae'],
  'Clinical Research Coordinator': ['/participants','/participants/[^/]+/details','/participants/[^/]+/consent','/participants/[^/]+/consent/return','/participants/[^/]+/eligibility','/participants/[^/]+/eligibility/supplement','/participants/[^/]+/enroll','/participants/[^/]+/exit','/followups/[^/]+/calls','/followups/[^/]+/miss','/visits/[^/]+/ecrf/[^/]+','/queries/[^/]+/respond','/safety/ae'],
  'Data Manager': ['/queries','/queries/[^/]+/close','/queries/[^/]+/reopen'],
  'QA Officer': [],
  'Medical Monitor': [],
  'Finance Officer': [],
};
export function canUseRoute(role: WorkspaceRole, method: string, path: string): boolean {
  if(method==='POST' && /^\/auth\/password\/?$/.test(path))return true;
  if(method==='GET' && /^\/management(?:\/records\/[^/]+\/file)?$/.test(path))return true;
  if(method==='POST' && /^\/management(?:\/[^/]+\/transition)?$/.test(path))return true;
  if(method==='POST' && /^\/pi-reopen\/[^/]+$/.test(path))return role==='Principal Investigator';
  if(method==='POST' && /^\/pi-sign\/[^/]+$/.test(path))return role==='Principal Investigator';
  const routes = method === 'GET' ? [...common,...reads[role]] : method === 'POST' ? writes[role] : [];
  return routes.some(pattern => new RegExp('^'+pattern+'/?$').test(path));
}
export function isCurrentDateRange(from: unknown, to: unknown, day = new Date().toISOString().slice(0,10)) {
  return (!from || String(from).slice(0,10) <= day) && (!to || String(to).slice(0,10) >= day);
}
