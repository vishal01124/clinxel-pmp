export interface UserAccount {
  id: string;
  passwordChangeRequired?: boolean;
  assignedSites?: string[];
  assignedSiteDetails?: {id:string;site_code:string;hospital_name:string;pi_name:string;status:string}[];
  username: string;
  full_name: string;
  email: string;
  role: string;
  organization: string;
  status: string;
  can_access_pii: number;
  permissions_json: string;
  delegation_valid_from: string;
  delegation_valid_to: string;
}

export type NavSection =
  | 'dashboard'
  | 'management'
  | 'access'
  | 'sites'
  | 'patients'
  | 'baseline'
  | 'followups'
  | 'queries'
  | 'safety'
  | 'devices'
  | 'monitoring'
  | 'deviations'
  | 'documents'
  | 'locks'
  | 'crfStudio'
  | 'epro36'
  | 'intelligent'
  | 'analysis'
  | 'quality'
  | 'demo'
  | 'reports'
  | 'audit'
  | 'phase0';

export interface NavFilter {
  tab?: string;
  status?: string;
  search?: string;
  participantId?: string;
  visitId?: string;
  allVisits?: boolean;
}
