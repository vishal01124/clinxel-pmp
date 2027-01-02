import {CommandCenter} from './CommandCenter';
import {ThemeSwitch} from './WorkspaceTheme';
import React from 'react';
import {
  LayoutDashboard,
  Building2,
  Users,
  CalendarClock,
  MessageSquareWarning,
  ShieldAlert,
  Cpu,
  ClipboardCheck,
  AlertTriangle,
  FolderLock,
  Lock,
  BarChart3,
  FlaskConical,
  History,
  FileSpreadsheet,
  ShieldCheck,
  ChevronRight,
  Menu,
  X,
} from 'lucide-react';
import { ROLE_NAV, ROLE_LABEL } from '../lib/workspace';
import { NavSection, NavFilter, UserAccount } from '../types';

interface LayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection,filter?:NavFilter) => void;
  users: UserAccount[];
  currentUser: UserAccount | null;
  onSwitchUser: (userId: string) => void;
  children: React.ReactNode;
  preview?: boolean;
  hostedStaging?: boolean;
  onSignOut?: () => void;
  onChangePassword?:()=>void;
}

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ id: NavSection; title: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    label: 'Command Center',
    items: [
      { id: 'dashboard', title: 'Command Center', icon: LayoutDashboard },
      { id: 'management', title: 'Study Operations', icon: FileSpreadsheet },
      { id: 'access', title: 'Team & Access', icon: ShieldCheck },
      { id: 'crfStudio', title: 'CRF Studio', icon: FileSpreadsheet },
      { id: 'epro36', title: 'Patient portal · ePRO', icon: ClipboardCheck },
      { id: 'intelligent', title: 'AI & OCR', icon: FileSpreadsheet },
      { id: 'sites', title: 'Site Master & EC', icon: Building2 },
    ],
  },
  {
    label: 'EDC & Follow-up',
    items: [
      { id: 'patients', title: 'Patients & Profile', icon: Users },
      { id: 'baseline', title: 'Baseline EDC (V0)', icon: ClipboardCheck },
      { id: 'followups', title: 'Auto Follow-ups', icon: CalendarClock },
      { id: 'queries', title: 'Query Management', icon: MessageSquareWarning },
      { id: 'devices', title: 'Devices & IFU (8)', icon: Cpu },
    ],
  },
  {
    label: 'Safety & Quality',
    items: [
      { id: 'safety', title: 'AE/SAE & Incident', icon: ShieldAlert },
      { id: 'monitoring', title: 'CRA Monitoring & SDV', icon: ClipboardCheck },
      { id: 'deviations', title: 'Deviations & CAPA', icon: AlertTriangle },
      { id: 'documents', title: 'eTMF & Documents', icon: FolderLock },
    ],
  },
  {
    label: 'Governance & Stats',
    items: [
      { id: 'locks', title: 'Freeze & DB Lock', icon: Lock },
      { id: 'reports', title: 'Biostats & Export', icon: BarChart3 },
      { id: 'analysis', title: 'Statistical Analysis', icon: BarChart3 },
      { id: 'quality', title: 'Data Quality Center', icon: ClipboardCheck },
      { id: 'demo', title: 'Demo Mode', icon: FlaskConical },
      { id: 'audit', title: 'Audit Trail', icon: History },
      { id: 'phase0', title: 'Phase 0 RTM & Gaps', icon: FileSpreadsheet },
    ],
  },
];

export const Layout: React.FC<LayoutProps> = ({
  activeSection,
  onNavigate,
  users,
  currentUser,
  onSwitchUser,
  children,
  preview = false,
  hostedStaging = false,
  onSignOut,
  onChangePassword,
}) => {
  const currentItem = NAV_GROUPS.flatMap(group=>group.items).find(item=>item.id===activeSection);
  const [mobileNav,setMobileNav]=React.useState(false);
  return (
    <div className={hostedStaging?'vz-shell min-h-screen flex':'min-h-screen flex bg-slate-50 text-slate-900'}>
      {/* Sidebar */}
      {mobileNav&&<button type="button" aria-label="Close menu" className="md:hidden fixed inset-0 bg-slate-950/40 z-30" onClick={()=>setMobileNav(false)}/>}
      <aside className={`no-print w-64 bg-navy-900 text-slate-100 flex-col shrink-0 border-r border-navy-800 shadow-lg ${mobileNav?'fixed inset-y-0 left-0 z-40 flex':'hidden md:flex'}`}>
        <div className="px-5 py-4 border-b border-navy-800">
          <button type="button" aria-label="Close navigation" className="md:hidden float-right text-slate-300" onClick={()=>setMobileNav(false)}><X size={20}/></button>
          <h1 className={hostedStaging?'':'vz-static-brand'}><span className="vz-wordmark"><span className="sr-only">VILOKZENT</span></span></h1>
          <p className="mt-2 text-[11px] text-teal-300 font-medium">Clinexel-PMP-001 v2.0</p>
          <div className="mt-3 text-[11px] text-slate-400 bg-navy-800/80 rounded-md px-2.5 py-1.5 border border-slate-700/60">
            <div className="flex justify-between">
              <span>CTRI:</span>
              <span className="text-slate-200 font-mono">2024/09/073861</span>
            </div>
            <div className="flex justify-between mt-0.5">
              <span>Sponsor:</span>
              <span className="text-slate-200 truncate max-w-[130px]" title="Purple MicroPort Cardiovascular Pvt. Ltd.">
                Purple MicroPort
              </span>
            </div>
          </div>
        </div>

        {hostedStaging&&currentUser&&<div className="px-5 py-3 border-b border-navy-800 text-xs"><div className="font-bold text-white">{ROLE_LABEL[currentUser.role]||currentUser.role}</div><div className="text-slate-300 mt-1">{currentUser.full_name}</div>{currentUser.assignedSiteDetails?.map(s=><div key={s.id} className="text-teal-300 mt-2">{s.site_code} · {s.hospital_name}<br/>PI: {s.pi_name}</div>)}</div>}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {hostedStaging&&<div id="vz-shortcuts"/>}
          {NAV_GROUPS.map(group=>({...group,items:group.items.filter(i=>hostedStaging?(ROLE_NAV[currentUser?.role||'']||[]).includes(i.id):!['access','management'].includes(i.id))})).filter(group=>group.items.length).map((group) => (
            <div key={group.label}>
              <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id} aria-current={active?'page':undefined}
                      onClick={() => {onNavigate(item.id);setMobileNav(false);}}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-all ${
                        active
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'text-slate-300 hover:bg-navy-800 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className={`w-4 h-4 ${active ? 'text-white' : 'text-slate-400'}`} />
                        {item.title}
                      </span>
                      {active && <ChevronRight className="w-3.5 h-3.5 opacity-80" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-navy-800 bg-navy-900/90 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Audit trail (validation pending)</span>
          </div>
          <p className="mt-1 text-[10px] text-slate-500">
            CRO: Clinexel Life Sciences Pvt. Ltd.
          </p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="no-print h-14 bg-white border-b border-slate-200 px-3 md:px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-2 min-w-0">
            <button type="button" aria-label="Open navigation" className="md:hidden p-2 rounded-lg hover:bg-slate-100" onClick={()=>setMobileNav(true)}><Menu size={20}/></button>
            {hostedStaging&&<div id="vz-tools"/>}{!hostedStaging && currentItem && <span className="vz-module"><currentItem.icon className="w-5 h-5"/>{currentItem.title}</span>}
            {!hostedStaging&&<span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-teal-50 text-teal-700 border border-teal-200">
              PMCF / PASS Registry · TEST ONLY
            </span>}
            <p className="text-xs text-slate-500 truncate hidden md:block" title="Biodegradable Polymer Sirolimus Eluting Coronary Stent System • 60-Month Follow-up • Target: 1,500">
              Biodegradable Polymer Sirolimus Eluting Coronary Stent System • 60-Month Follow-up • Target: 1,500
            </p>
          </div>

          <div className="flex items-center gap-3">
            {hostedStaging&&<ThemeSwitch/>}
            {currentUser && (
              <div className="hidden sm:flex items-center gap-2 text-xs">
                <span
                  className={`px-2 py-0.5 rounded-full font-medium border ${
                    currentUser.can_access_pii
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {currentUser.can_access_pii ? 'PII Authorized' : 'PII Masked'}
                </span>
              </div>
            )}
            {preview ? <span className="text-xs font-semibold text-amber-700">Public preview</span> : hostedStaging ? <div className="flex items-center gap-2"><span className="hidden sm:inline text-xs font-semibold text-amber-700">Staging only</span><button className="text-xs px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-50" onClick={onChangePassword}>Change password</button><button className="text-xs px-3 py-1.5 border border-slate-300 rounded-lg" onClick={onSignOut}>Sign out</button></div> : <div className="flex items-center gap-2">
              <label className="text-[11px] font-medium text-slate-500 hidden lg:inline">Active Role:</label>
              <select
                value={currentUser?.id || 'USR-01'}
                onChange={(e) => onSwitchUser(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.role} — {u.full_name}
                  </option>
                ))}
              </select>
            </div>}
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 overflow-y-auto">{hostedStaging && <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 font-semibold">TEST DATA ONLY — no real patient information or clinical electronic signatures.</div>}
        {hostedStaging&&currentUser&&<CommandCenter key={currentUser.id+currentUser.role} scope={'pmp:'+currentUser.id+':'+currentUser.role} role={currentUser.role} home={activeSection==='dashboard'} revision={activeSection==='dashboard'} navigate={onNavigate}
          modules={NAV_GROUPS.flatMap(g=>g.items).filter(m=>ROLE_NAV[currentUser.role]?.includes(m.id)).map(m=>({id:m.id,title:m.title,open:()=>onNavigate(m.id)}))}/>}
        {children}</main>
      </div>
    </div>
  );
};
