import React, { lazy,Suspense,useEffect,useRef,useState } from 'react';
import { apiFetch, setApiUserId, isHostedStaging } from './lib/api';
import { NavFilter, NavSection, UserAccount } from './types';
import { ROLE_NAV } from './lib/workspace';
import { Layout } from './components/Layout';
import { WorkspaceDashboard } from './pages/WorkspaceDashboard';
const Epro36=lazy(()=>import('./pages/Epro36'));
const V35Workspace=lazy(()=>import('./pages/V35Workspace'));
const ProtocolDraft=lazy(()=>import('./pages/ProtocolDraft'));
const ManagementPage=lazy(()=>import('./pages/ManagementPage').then(m=>({default:m.ManagementPage})));
const SponsorCroDirectory=lazy(()=>import('./pages/SponsorCroDirectory'));
const AccessDirectoryPage=lazy(()=>import('./pages/AccessDirectoryPage').then(m=>({default:m.AccessDirectoryPage})));
const DashboardPage=lazy(()=>import('./pages/DashboardPage').then(m=>({default:m.DashboardPage})));
const SitesPage=lazy(()=>import('./pages/SitesPage').then(m=>({default:m.SitesPage})));
const PatientsPage=lazy(()=>import('./pages/PatientsPage').then(m=>({default:m.PatientsPage})));
const FollowupsPage=lazy(()=>import('./pages/FollowupsPage').then(m=>({default:m.FollowupsPage})));
const QueriesPage=lazy(()=>import('./pages/QueriesPage').then(m=>({default:m.QueriesPage})));
const SafetyPage=lazy(()=>import('./pages/SafetyPage').then(m=>({default:m.SafetyPage})));
const DevicesPage=lazy(()=>import('./pages/OperationsPages').then(m=>({default:m.DevicesPage})));
const MonitoringPage=lazy(()=>import('./pages/OperationsPages').then(m=>({default:m.MonitoringPage})));
const DeviationsPage=lazy(()=>import('./pages/OperationsPages').then(m=>({default:m.DeviationsPage})));
const DocumentsPage=lazy(()=>import('./pages/OperationsPages').then(m=>({default:m.DocumentsPage})));
const LocksPage=lazy(()=>import('./pages/OperationsPages').then(m=>({default:m.LocksPage})));
const SponsorInsights=lazy(()=>import('./pages/SponsorInsights'));
const ReportsPage=lazy(()=>import('./pages/OperationsPages').then(m=>({default:m.ReportsPage})));
const AuditTrailPage=lazy(()=>import('./pages/OperationsPages').then(m=>({default:m.AuditTrailPage})));
const Phase0Page=lazy(()=>import('./pages/OperationsPages').then(m=>({default:m.Phase0Page})));

export function App({onSignOut,onChangePassword,initialSession}: {onSignOut?: () => void;onChangePassword?:()=>void;initialSession?:{users:UserAccount[];currentUser:UserAccount}} = {}) {
  const crfUnsaved=useRef(false);
  const [section, setSection] = useState<NavSection>('dashboard');
  const [filter, setFilter] = useState<NavFilter | undefined>(undefined);
  const [users, setUsers] = useState<UserAccount[]>(initialSession?.users||[]);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(initialSession?.currentUser||null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error,setError]=useState('');

  const loadUsers = () => {
    apiFetch<{ users: UserAccount[]; currentUser: UserAccount }>('/api/users')
      .then((res) => {
        setUsers(res.users);
        setCurrentUser(res.currentUser);
      })
      .catch(e => setError(e.message));
  };

  useEffect(()=>{if(!initialSession)loadUsers();}, []);

  const handleSwitchUser = async (userId: string) => {
    if (isHostedStaging) return;
    setApiUserId(userId);
    await apiFetch('/api/auth/switch', { method: 'POST', body: JSON.stringify({ userId }) }).catch(() => {});
    loadUsers();
    setRefreshKey((k) => k + 1);
  };

  const handleNavigate = (next: NavSection, nextFilter?: NavFilter) => {
    if(isHostedStaging&&!(ROLE_NAV[currentUser?.role||'']||[]).includes(next)) return;
    if(section==='crfStudio'&&next!==section&&crfUnsaved.current&&!window.confirm('Unsaved CRF drafts may be lost. Download the draft library first. Leave this page?'))return;
    setSection(next);
    setFilter(nextFilter);
  };

  if(isHostedStaging&&!currentUser) return <main className="p-8"><p>{error||'Loading authorized workspace…'}</p>{error&&<button onClick={onSignOut} className="mt-3 text-teal-700 underline">Sign out</button>}</main>;
  const role=currentUser?.role||'', canEdit=!isHostedStaging||['Clinical Research Coordinator','Principal Investigator'].includes(role), canEnterEdc=canEdit||role==='Principal Investigator', canManage=!isHostedStaging||['System Administrator','CRO Project Manager'].includes(role), canQuery=!isHostedStaging||['Clinical Research Associate','Data Manager'].includes(role);
  return (
    <Layout
      activeSection={section}
      onNavigate={handleNavigate}
      users={users}
      currentUser={currentUser}
      onSwitchUser={handleSwitchUser}
      hostedStaging={isHostedStaging}
      onSignOut={()=>{if(!crfUnsaved.current||window.confirm('Unsaved CRF drafts may be lost. Sign out?'))onSignOut?.()}}
      onChangePassword={onChangePassword}
    >
      <Suspense fallback={<div className="p-6 bg-white rounded-xl border text-sm text-slate-500" role="status">Opening module…</div>}><div key={refreshKey}>
        {section === 'dashboard' && (isHostedStaging&&currentUser?<WorkspaceDashboard user={currentUser} onNavigate={handleNavigate}/>:<DashboardPage onNavigate={handleNavigate} />)}
        {section==='management'&&isHostedStaging&&<ManagementPage role={role}/>}
        {section==='access'&&isHostedStaging&&role==='System Administrator'&&<AccessDirectoryPage/>}
        {section==='access'&&isHostedStaging&&role==='Sponsor'&&<SponsorCroDirectory/>}
        {section === 'sites' && <SitesPage initialFilter={filter} canManage={canManage} />}
        {section === 'patients' && <PatientsPage key={filter?.participantId||filter?.tab||"registry"} initialFilter={filter} canEdit={canEdit} canEnterEdc={canEnterEdc} canReview={isHostedStaging&&role==='Principal Investigator'} />}
        {section === 'baseline' && <FollowupsPage key='baseline' baselineOnly canEdit={canEnterEdc} canContact={false}/>}{section === 'followups' && <FollowupsPage key={filter?.visitId||filter?.tab||'followups'} initialFilter={filter} canEdit={canEnterEdc} canContact={canEdit} />}
        {section === 'queries' && <QueriesPage key={filter?.search||filter?.status||"queries"} initialFilter={filter} canRespond={canEnterEdc} canManage={canQuery} />}
        {section === 'safety' && <SafetyPage initialFilter={filter} canEdit={canEdit} />}
        {section === 'devices' && <DevicesPage />}
        {section === 'monitoring' && <MonitoringPage initialStatus={filter?.status} canVerify={!isHostedStaging||role==='Clinical Research Associate'} canSign={!isHostedStaging} />}
        {section === 'deviations' && <DeviationsPage />}
        {section === 'documents' && <DocumentsPage />}
        {section === 'locks' && <LocksPage />}
        {['Sponsor','System Administrator'].includes(role)&&section==='crfStudio'&&<div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4"><div><h2 className="font-bold text-lg">CRF Studio</h2><p className="text-sm text-slate-600">Create a protocol-based CRF draft for a new study.</p></div><a className="rounded-lg border px-4 py-2 text-sm font-semibold text-teal-800" href="?workspace=platform" target="_blank" rel="noopener noreferrer">Open multi-study platform</a></div><ProtocolDraft onDirtyChange={v=>{crfUnsaved.current=v}} saveUnavailable="The existing PMP-001 study uses its approved fixed CRFs. Draft design and export are available here."/></div>}
        {['Sponsor','System Administrator'].includes(role)&&section==='epro36'&&<Epro36 key={currentUser?.id}/>}
        {['Sponsor','System Administrator'].includes(role)&&section==='intelligent'&&<V35Workspace key={currentUser?.id} openCrf={()=>handleNavigate('crfStudio')}/>}
        {['Sponsor','System Administrator'].includes(role)&&section==='analysis'&&<SponsorInsights mode='analysis'/>}
        {['Sponsor','System Administrator'].includes(role)&&section==='quality'&&<SponsorInsights mode='quality'/>}
        {['Sponsor','System Administrator'].includes(role)&&section==='demo'&&<SponsorInsights mode='demo'/>}
        {section === 'reports' && <ReportsPage canExport={!isHostedStaging||role==='Data Manager'} canChartExport={['Sponsor','System Administrator'].includes(role)} />}
        {section === 'audit' && <AuditTrailPage />}
        {section === 'phase0' && <Phase0Page />}
      </div></Suspense>
    </Layout>
  );
}

export default App;
