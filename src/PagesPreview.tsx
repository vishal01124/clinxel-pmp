import { useState } from 'react';
import { Database, ShieldAlert, Server, Lock, CheckCircle2 } from 'lucide-react';
import { Layout } from './components/Layout';
import type { NavSection } from './types';

const modules: Record<NavSection, { title: string; description: string }> = {
  management:{title:'Study operations',description:'Hosted study oversight and approvals'},
  access: { title: 'Team & Access', description: 'Account management is available only after authenticated backend login.' },
  dashboard: { title: 'Clinical Operations Dashboard', description: 'Study recruitment, disposition, follow-up completion, data quality and safety metrics.' },
  sites: { title: 'Site Master & EC', description: 'Study sites, approvals and enrolment targets.' },
  patients: { title: 'Patients & Profile', description: 'Participant records, eligibility, eCRFs and study disposition.' },
  baseline: {title:'Baseline EDC (V0)',description:'Protocol-based baseline eCRF for enrolled participants.'},
  followups: { title: 'Auto Follow-ups', description: 'Scheduled visits, follow-up windows, visit eCRFs and call tracking.' },
  queries: { title: 'Query Management', description: 'Data queries, responses, review and closure.' },
  devices: { title: 'Devices & IFU', description: 'Device information and implantation records.' },
  safety: { title: 'AE/SAE & Incident', description: 'Adverse events, safety reporting and incident tracking.' },
  monitoring: { title: 'CRA Monitoring & SDV', description: 'Visit monitoring, source data verification and signatures.' },
  deviations: { title: 'Deviations & CAPA', description: 'Protocol deviations and corrective/preventive action.' },
  documents: { title: 'eTMF & Documents', description: 'Study document records and tracking.' },
  locks: { title: 'Freeze & DB Lock', description: 'Controlled record freeze and lock workflows.' },
  crfStudio: {title:'CRF Studio',description:'Available to authorized sponsor and study design accounts after sign-in.'},
  epro36: {title:'Patient portal · ePRO',description:'Synthetic questionnaire simulation for sponsor and administrator review.'},
  intelligent: {title:'AI & OCR',description:'Sponsor-only browser-local staging workbench.'},
  analysis: {title:'Statistical Analysis Engine',description:'Authenticated aggregate descriptive analysis.'},
  quality: {title:'Data Quality Center',description:'Authenticated site-level quality oversight.'},
  demo: {title:'Demo Mode',description:'Isolated synthetic sponsor scenarios.'},
  reports: { title: 'Biostats & Export', description: 'Study reports and controlled data export.' },
  audit: { title: 'Audit Trail', description: 'Recorded study actions and changes.' },
  phase0: { title: 'Phase 0 RTM & Gaps', description: 'Requirements traceability and discrepancy review.' },
};

// GitHub Pages is a public static host. Do not request the clinical API,
// accept patient information or emulate authenticated clinical operations here.
export default function PagesPreview() {
  const [section, setSection] = useState<NavSection>('dashboard');
  const module = modules[section];
  return (
    <Layout activeSection={section} onNavigate={setSection} users={[]} currentUser={null} onSwitchUser={() => {}} preview>
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900" role="status">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-sm">Public preview only — not a clinical data entry system</p>
            <p className="text-xs mt-1">The database setup was verified. A secure application server and authenticated access are still required. No patient data is loaded or accepted on this page.</p>
          </div>
        </div>
        <h2 className="text-2xl font-bold text-navy-900">{module.title}</h2>
        <p className="text-sm text-slate-600">{module.description}</p>
        {section === 'dashboard' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {[
              {icon: CheckCircle2, title: 'Frontend', detail: 'Public preview deployed', tone: 'text-teal-700'},
              {icon: Database, title: 'Database setup', detail: 'Verified in GitHub Actions', tone: 'text-teal-700'},
              {icon: Server, title: 'Application server', detail: 'Deployment pending', tone: 'text-amber-700'},
            ].map(({icon: Icon, title, detail, tone}) => (
              <div key={title} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <Icon className={'w-6 h-6 ' + tone} />
                <h3 className="text-sm font-semibold text-slate-800 mt-3">{title}</h3>
                <p className={'text-xs mt-1 ' + tone}>{detail}</p>
              </div>
            ))}
          </div>
        )}
        <div className="bg-white rounded-xl border border-slate-200 p-8 shadow-sm flex flex-col items-center text-center gap-3">
          <Lock className="w-8 h-8 text-slate-400" />
          <h3 className="font-semibold text-slate-800">Clinical workspace unavailable</h3>
          <p className="text-sm text-slate-500 max-w-md">This module requires the secured backend and authorized study access. Live records, forms, metrics and submissions are intentionally disabled in this public preview.</p>
        </div>
      </div>
    </Layout>
  );
}
