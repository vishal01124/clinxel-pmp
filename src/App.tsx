import React, { useEffect, useState } from 'react';
import { apiFetch, setApiUserId, isHostedStaging } from './lib/api';
import { NavFilter, NavSection, UserAccount } from './types';
import { ROLE_NAV } from './lib/workspace';
import { ManagementPage } from './pages/ManagementPage';
import { AccessDirectoryPage } from './pages/AccessDirectoryPage';
import { WorkspaceDashboard } from './pages/WorkspaceDashboard';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { SitesPage } from './pages/SitesPage';
import { PatientsPage } from './pages/PatientsPage';
import { FollowupsPage } from './pages/FollowupsPage';
import { QueriesPage } from './pages/QueriesPage';
import { SafetyPage } from './pages/SafetyPage';
import {
  DevicesPage,
  MonitoringPage,
  DeviationsPage,
  DocumentsPage,
  LocksPage,
  ReportsPage,
  AuditTrailPage,
  Phase0Page,
} from './pages/OperationsPages';

export function App({onSignOut}: {onSignOut?: () => void} = {}) {
  const [section, setSection] = useState<NavSection>('dashboard');
  const [filter, setFilter] = useState<NavFilter | undefined>(undefined);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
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

  useEffect(loadUsers, []);

  const handleSwitchUser = async (userId: string) => {
    if (isHostedStaging) return;
    setApiUserId(userId);
    await apiFetch('/api/auth/switch', { method: 'POST', body: JSON.stringify({ userId }) }).catch(() => {});
    loadUsers();
    setRefreshKey((k) => k + 1);
  };

  const handleNavigate = (next: NavSection, nextFilter?: NavFilter) => {
    if(isHostedStaging&&!(ROLE_NAV[currentUser?.role||'']||[]).includes(next)) return;
    setSection(next);
    setFilter(nextFilter);
  };

  if(isHostedStaging&&!currentUser) return <main className="p-8"><p>{error||'Loading authorized workspace…'}</p>{error&&<button onClick={onSignOut} className="mt-3 text-teal-700 underline">Sign out</button>}</main>;
  const role=currentUser?.role||'', canEdit=!isHostedStaging||role==='Clinical Research Coordinator', canManage=!isHostedStaging||['System Administrator','CRO Project Manager'].includes(role), canQuery=!isHostedStaging||['Clinical Research Associate','Data Manager'].includes(role);
  return (
    <Layout
      activeSection={section}
      onNavigate={(s) => handleNavigate(s)}
      users={users}
      currentUser={currentUser}
      onSwitchUser={handleSwitchUser}
      hostedStaging={isHostedStaging}
      onSignOut={onSignOut}
    >
      <div key={refreshKey}>
        {section === 'dashboard' && (isHostedStaging&&currentUser?<WorkspaceDashboard user={currentUser} onNavigate={handleNavigate}/>:<DashboardPage onNavigate={handleNavigate} />)}
        {section==='management'&&isHostedStaging&&<ManagementPage role={role}/>}
        {section==='access'&&isHostedStaging&&role==='System Administrator'&&<AccessDirectoryPage/>}
        {section === 'sites' && <SitesPage canManage={canManage} />}
        {section === 'patients' && <PatientsPage initialFilter={filter} canEdit={canEdit} canReview={isHostedStaging&&role==='Principal Investigator'} />}
        {section === 'followups' && <FollowupsPage initialFilter={filter} canEdit={canEdit} />}
        {section === 'queries' && <QueriesPage initialFilter={filter} canRespond={canEdit} canManage={canQuery} />}
        {section === 'safety' && <SafetyPage initialFilter={filter} canEdit={canEdit} />}
        {section === 'devices' && <DevicesPage />}
        {section === 'monitoring' && <MonitoringPage canVerify={!isHostedStaging||role==='Clinical Research Associate'} canSign={!isHostedStaging} />}
        {section === 'deviations' && <DeviationsPage />}
        {section === 'documents' && <DocumentsPage />}
        {section === 'locks' && <LocksPage />}
        {section === 'reports' && <ReportsPage canExport={!isHostedStaging||role==='Data Manager'} />}
        {section === 'audit' && <AuditTrailPage />}
        {section === 'phase0' && <Phase0Page />}
      </div>
    </Layout>
  );
}

export default App;
