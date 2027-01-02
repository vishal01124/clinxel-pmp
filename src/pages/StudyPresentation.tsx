import React, { useState, useMemo } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import StudyDashboardCharts from '../components/StudyDashboardCharts';
import { exportToCsv } from '../lib/api';
import {
  applyDemo,
  seedStudy,
  summarizeDemo,
  demoRoles,
  demoModules,
  type DemoState,
  type DemoModule,
  type DemoRole,
} from '../lib/studyPresentation';
import Trial38 from './Trial38';
const DemoEpro = React.lazy(() => import('./Epro36'));
const DemoStats = React.lazy(() => import('./Research37'));
const DemoIntelligence = React.lazy(() => import('./V35Workspace'));
type Row = Record<string, any>;
const btn =
  'inline-flex items-center gap-2 px-3 py-2 border rounded-lg font-semibold text-sm bg-white hover:bg-blue-50';
const primary =
  'inline-flex items-center gap-2 px-3 py-2 rounded-lg font-semibold text-sm bg-blue-700 text-white';
const today = () => new Date().toISOString().slice(0, 10);
function storageKey(studyId: string) {
  return 'vz:study-presentation:v1:' + studyId;
}
function read(id: string) {
  try {
    const raw = localStorage.getItem(storageKey(id));
    const s = raw ? JSON.parse(raw) : null;
    if (
      s?.version === 1 &&
      ['subjects', 'visits', 'queries', 'records', 'invoices', 'events'].every(
        (k) => Array.isArray(s[k]),
      )
    )
      return s as DemoState;
  } catch {}
  return seedStudy(id, today());
}
function Table({
  headers,
  rows,
}: {
  headers: string[];
  rows: React.ReactNode[][];
}) {
  return (
    <div className="overflow-auto border rounded-xl bg-white">
      <table className="w-full text-sm text-left">
        <thead className="bg-slate-100">
          <tr>
            {headers.map((h) => (
              <th className="p-3 whitespace-nowrap" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr className="border-t" key={i}>
              {r.map((x, j) => (
                <td className="p-3" key={j}>
                  {x}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <p className="p-4 text-slate-500">No matching sample records.</p>
      )}
    </div>
  );
}
const roleHome: Partial<Record<DemoRole, DemoModule>> = {
  CRC: 'Patients & EDC',
  PI: 'Patients & EDC',
  CRA: 'Monitoring & SDV',
  DM: 'Queries',
  PM: 'Milestones & tasks',
  QA: 'Deviations & CAPA',
  'Medical Monitor': 'Safety',
  Finance: 'Finance',
  Sponsor: 'Finance',
  Auditor: 'Audit',
  'Platform Owner': 'Milestones & tasks',
};
export default function StudyPresentation({
  study,
  roleLabel,
  close,
}: {
  study: Row;
  roleLabel: string;
  close: () => void;
}) {
  const id = String(study.study.id),
    [s, setState] = useState<DemoState>(() => read(id)),
    [role, select] = useState<DemoRole>(() =>
      roleLabel.includes('Sponsor')
        ? 'Sponsor'
        : demoRoles.find((r) => roleLabel.split(' · ').includes(r)) || 'CRC',
    ),
    [tab, show] = useState<DemoModule>('Overview'),
    [tour, setTour] = useState<number|null>(null),
    [filter, search] = useState(''),
    [lab, setLab] = useState<'epro' | 'stats' | 'ocr' | ''>(''),
    [site, setSite] = useState('All'),
    [notice, msg] = useState(''),
    [storageError, failStorage] = useState(false);
  const t = today(),
    scope =
      site === 'All'
        ? s
        : {
            ...s,
            subjects: s.subjects.filter((r) => r.site === site),
            visits: s.visits.filter((r) => r.site === site),
            queries: s.queries.filter((r) => r.site === site),
            records: s.records.filter((r) => r.site === site),
            invoices: s.invoices.filter((r) => r.site === site),
          };
  const demo = useMemo(() => summarizeDemo(s, t), [s, t]);
  function save(next: DemoState) {
    setState(next);
    try {
      localStorage.setItem(storageKey(id), JSON.stringify(next));
      failStorage(false);
    } catch {
      failStorage(true);
    }
  }
  function go(module: DemoModule) {
    show(module);
    setLab('');
    search('');
    msg('');
  }
  const tourRoles:Partial<Record<DemoModule,DemoRole>>={'Overview':'Sponsor','Patients & EDC':'CRC','Follow-ups':'CRC','Queries':'DM','Monitoring & SDV':'CRA','Safety':'Medical Monitor','Deviations & CAPA':'QA','Regulatory & EC':'PM','Training':'QA','Milestones & tasks':'PM','eTMF & devices':'QA','CRF & validation':'DM','Finance':'Finance','Analysis & ePRO':'Sponsor','Randomization & supply':'PI','Audit':'Auditor'};
  function tourStep(n:number){if(n<0||n>=demoModules.length){setTour(null);return}const module=demoModules[n];setTour(n);select(tourRoles[module]||'CRC');setSite('All');go(module)}
  function step(id: string, label: string) {
    return (
      <button
        className={primary}
        onClick={() => {
          try {
            save(
              applyDemo(
                s,
                role,
                { id, action: label },
                new Date().toISOString(),
              ),
            );
            msg('Saved synthetic action · ' + label);
          } catch (e) {
            msg((e as Error).message);
          }
        }}
      >
        {label}
      </button>
    );
  }
  const match = (r: Record<string, any>) =>
    Object.values(r)
      .map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x)))
      .join(' ')
      .toLowerCase()
      .includes(filter.toLowerCase());
  const fmt = (n: number) => n.toLocaleString('en-IN');
  function jump(name: string) {
    go(
      (
        {
          EDC: 'Patients & EDC',
          Queries: 'Queries',
          CTMS: 'Follow-ups',
          'Sites & access': 'Patients & EDC',
          Monitoring: 'Monitoring & SDV',
          Finance: 'Finance',
        } as Record<string, DemoModule>
      )[name] || 'Overview',
    );
  }
  const currentRows = scope.records.filter((r) => r.module === tab && match(r));
  return (
    <div className="space-y-4">
      <section className="bg-white border rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <div>
            <div className="text-xs font-bold text-blue-700">
              PRESENTATION DATA · SYNTHETIC WORKSPACE
            </div>
            <h2 className="text-2xl font-bold">
              {study.study.code} · Demo study
            </h2>
            <p className="text-sm text-slate-500">
              Separate fictional records for this study. Role switches do not
              change your actual permissions.
            </p>
          </div>
          <button className={btn} onClick={close}>
            Back to live dashboard
          </button>
        </div>
        <p className="bg-amber-50 text-amber-900 border border-amber-200 rounded-lg p-3 text-sm">
          Synthetic test data only. Examples use fictional sites and protocol
          visits. Changes stay in this browser and are not sent to the clinical
          database. All roles share this study's local demo state; other
          browsers start from the same seed.
        </p>
        {storageError && (
          <p role="alert">
            Local storage unavailable. Changes will be lost on leaving.
          </p>
        )}
        <div className="flex flex-wrap gap-3 items-center">
          <label className="text-sm font-semibold">
            CRO / presentation role{' '}
            <select
              className={btn}
              value={role}
              onChange={(e) => {
                const r = e.target.value as DemoRole;
                setTour(null);
                select(r);
                go(roleHome[r] || 'Overview');
              }}
            >
              {demoRoles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <button
            className={btn}
            onClick={() => go(roleHome[role] || 'Overview')}
          >
            My role workspace →
          </button>
          {role !== 'Auditor' && (
            <button
              className={btn}
              onClick={() => {
                if (
                  window.confirm(
                    'Reset only the fictional records for this study?',
                  )
                ) {
                  save(seedStudy(id, t));
                  go('Overview');
                }
              }}
            >
              <RefreshCw size={15} /> Reset this demo
            </button>
          )}
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 flex flex-wrap items-center justify-between gap-3">
          {tour===null?<><div><strong>Guided product tour</strong><p className="text-xs text-slate-600">Step through each synthetic module with its presentation role. No automatic writes.</p></div><button className={primary} onClick={()=>tourStep(0)}>Start tour</button></>:<><div><p className="text-xs text-slate-600">Step {tour+1} of {demoModules.length} · illustrative role {role}</p><strong>{demoModules[tour]}</strong></div><div className="flex gap-2"><button className={btn} disabled={tour===0} onClick={()=>tourStep(tour-1)}>Previous</button><button className={primary} onClick={()=>tourStep(tour+1)}>{tour===demoModules.length-1?'Finish':'Next module'}</button><button className={btn} onClick={()=>setTour(null)}>Exit</button></div></>}
        </div>
        <nav aria-label="Presentation modules" className="flex flex-wrap gap-2">
          {demoModules.map((m) => (
            <button
              key={m}
              aria-current={tab === m ? 'page' : undefined}
              className={tab === m ? primary : btn}
              onClick={() => {setTour(null);go(m)}}
            >
              {m}
            </button>
          ))}
        </nav>
      </section>
      {notice && (
        <p role="status" className="bg-blue-50 rounded-lg p-3 text-blue-900">
          {notice}
        </p>
      )}
      {tab === 'Overview' ? (
        <>
          <div className="grid grid-cols-4 gap-3">
            {[
              ['Enrolled', demo.data.stats.enrolled],
              ['Submitted forms', demo.data.stats.submitted],
              ['Open queries', demo.data.stats.queries],
              [
                'Overdue visits',
                s.visits.filter((v) => v.status === 'Overdue').length,
              ],
            ].map(([label, value]) => (
              <div key={label} className="bg-white rounded-xl p-4 border">
                <div className="text-sm text-slate-500">{label}</div>
                <strong className="text-2xl">{value}</strong>
              </div>
            ))}
          </div>
          <div className="vz-panels">
            <button className="vz-recruit" onClick={() => go('Patients & EDC')}>
              <span className="vz-people" aria-hidden="true" />
              <span className="vz-count">
                <b>Sample recruitment</b>
                <span>
                  <strong>{demo.data.stats.enrolled}</strong> / 50
                </span>
                <span className="vz-track">
                  <span
                    style={{
                      width: (demo.data.stats.enrolled / 50) * 100 + '%',
                    }}
                  />
                </span>
                <span>
                  {Math.round((demo.data.stats.enrolled / 50) * 100)}% of
                  fictional target
                </span>
              </span>
            </button>
            <section className="vz-ready p-5">
              <h3>Site readiness</h3>
              <p>
                <strong>
                  {demo.data.stats.sdv} / {demo.data.stats.submitted}
                </strong>{' '}
                submitted forms source verified
              </p>
              <p>1 / 2 fictional sites active</p>
              <button className={btn} onClick={() => go('Monitoring & SDV')}>
                Review monitoring →
              </button>
            </section>
          </div>
          <StudyDashboardCharts
            data={demo.data}
            tasks={null}
            today={t}
            go={jump}
            synthetic
            demoDetails={demo.details}
            demoVisits={demo.visits}
          />
        </>
      ) : tab === 'Randomization & supply' ? (
        <>
          <p className="text-sm text-slate-500">
            Separate V3.8 eight-subject supply simulation. Its sample kit
            records are independent of the study example above.
          </p>
          <Trial38 />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-3 items-center">
            <h3 className="font-bold text-xl mr-auto">{tab}</h3>
            <label>
              Filter{' '}
              <input
                className={btn}
                value={filter}
                onChange={(e) => search(e.target.value)}
                placeholder="Search demo records"
              />
            </label>
            {tab !== 'Audit' && (
              <label>
                Site{' '}
                <select
                  className={btn}
                  value={site}
                  onChange={(e) => setSite(e.target.value)}
                >
                  {['All', 'SIM-A', 'SIM-B'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {tab === 'Patients & EDC' && (
            <>
              {role === 'CRC' &&
                step(
                  site === 'SIM-B' ? 'SIM-B' : 'SIM-A',
                  'Screen fictional subject',
                )}
              <Table
                headers={['Subject', 'Site', 'Status', 'Sample action']}
                rows={scope.subjects
                  .filter(match)
                  .map((r) => [
                    r.id,
                    r.site,
                    r.status,
                    role === 'PI' && r.status === 'Screened'
                      ? step(r.id, 'Enroll example')
                      : '—',
                  ])}
              />
              <h3 className="font-bold">Electronic case report forms</h3>
              <Table
                headers={['Subject', 'Visit', 'Site', 'CRF status', 'Action']}
                rows={scope.visits
                  .filter(match)
                  .map((r) => [
                    r.subject,
                    r.visit,
                    r.site,
                    r.form,
                    role === 'CRC' &&
                    r.status === 'Completed' &&
                    r.form === 'Draft'
                      ? step(r.id, 'Submit sample CRF')
                      : role === 'PI' && r.form === 'Submitted'
                        ? step(r.id, 'Review sample CRF')
                        : '—',
                  ])}
              />
            </>
          )}
          {tab === 'Follow-ups' && (
            <Table
              headers={['Subject', 'Visit', 'Site', 'Due', 'Status', 'Action']}
              rows={scope.visits
                .filter(match)
                .map((r) => [
                  r.subject,
                  r.visit,
                  r.site,
                  r.due,
                  r.status,
                  role === 'CRC' && r.status !== 'Completed'
                    ? step(r.id, 'Complete sample visit')
                    : '—',
                ])}
            />
          )}
          {tab === 'Queries' && (
            <Table
              headers={[
                'Query',
                'Subject',
                'Site',
                'Description',
                'Due',
                'Status',
                'Action',
              ]}
              rows={scope.queries
                .filter(match)
                .map((r) => [
                  r.id,
                  r.subject,
                  r.site,
                  r.description,
                  r.due,
                  r.status,
                  role === 'CRC' && r.status === 'Open'
                    ? step(r.id, 'Answer sample query')
                    : ['CRA', 'DM'].includes(role) && r.status === 'Answered'
                      ? step(r.id, 'Close sample query')
                      : '—',
                ])}
            />
          )}
          {tab === 'Monitoring & SDV' && (
            <Table
              headers={[
                'Subject',
                'Visit',
                'Site',
                'CRF',
                'Source verification',
                'Action',
              ]}
              rows={scope.visits.filter(match).map((r) => [
                r.subject,
                r.visit,
                r.site,
                r.form,
                r.sdv ? 'Verified' : 'Pending',
                <div className="flex gap-2 flex-wrap">
                  {role === 'CRA' &&
                    r.form !== 'Draft' &&
                    !r.sdv &&
                    step(r.id, 'Verify source')}
                  {['CRA', 'DM'].includes(role) &&
                    r.form !== 'Draft' &&
                    !s.queries.some(
                      (q) =>
                        q.subject === r.subject &&
                        q.description ===
                          'Review source confirmation for ' + r.visit &&
                        q.status !== 'Closed',
                    ) &&
                    step(r.id, 'Raise sample query')}
                </div>,
              ])}
            />
          )}
          {tab === 'Finance' && (
            <>
              <div className="grid grid-cols-3 gap-3">
                {[
                  [
                    'Simulated budget',
                    site === 'All' ? 50000 : site === 'SIM-A' ? 30000 : 20000,
                  ],
                  [
                    'Matched receipts',
                    scope.invoices.reduce((a, r) => a + r.paid, 0),
                  ],
                  [
                    'Outstanding incl. pending',
                    scope.invoices.reduce((a, r) => a + r.amount - r.paid, 0),
                  ],
                ].map(([k, v]) => (
                  <div key={k} className="p-4 bg-white rounded-xl border">
                    <div>{k}</div>
                    <strong className="text-2xl">₹{fmt(Number(v))}</strong>
                  </div>
                ))}
              </div>
              <Table
                headers={[
                  'Invoice',
                  'Site',
                  'Amount INR',
                  'Matched INR',
                  'Balance INR',
                  'Due',
                  'Status',
                  'Action',
                ]}
                rows={scope.invoices
                  .filter(match)
                  .map((r) => [
                    r.id,
                    r.site,
                    fmt(r.amount),
                    fmt(r.paid),
                    fmt(r.amount - r.paid),
                    r.due,
                    r.status +
                      (r.due < t && r.paid < r.amount ? ' · Overdue' : ''),
                    role === 'Finance' && r.status === 'Submitted'
                      ? step(r.id, 'Check invoice')
                      : role === 'Sponsor' && r.status === 'Checked'
                        ? step(r.id, 'Approve sample invoice')
                        : role === 'Finance' &&
                            r.status === 'Approved' &&
                            r.paid < r.amount
                          ? step(r.id, 'Match sample receipt')
                          : '—',
                  ])}
              />
            </>
          )}
          {tab === 'Audit' && (
            <>
              <button
                className={btn}
                onClick={() =>
                  exportToCsv('SYNTHETIC-audit.csv', s.events.filter(match))
                }
              >
                <Download size={16} /> Export filtered demo audit
              </button>
              <Table
                headers={['Time UTC', 'Role', 'Reference', 'Action', 'Details']}
                rows={s.events
                  .filter(match)
                  .map((r) => [r.at, r.role, r.id, r.action, r.detail])}
              />
            </>
          )}
          {tab === 'Analysis & ePRO' && (
            <section className="bg-white rounded-xl border p-4 space-y-3">
              <h3 className="font-bold">Additional synthetic labs</h3>
              <p className="text-sm">
                Independent sample datasets for the existing V3.5–V3.7
                demonstrations. These do not modify the study walkthrough data.
              </p>
              <div className="flex gap-2 flex-wrap">
                <button className={btn} onClick={() => setLab('epro')}>
                  Open ePRO demo
                </button>
                <button className={btn} onClick={() => setLab('stats')}>
                  Open statistics lab
                </button>
                <button className={btn} onClick={() => setLab('ocr')}>
                  Open AI & OCR workbench
                </button>
                {lab && (
                  <button className={btn} onClick={() => setLab('')}>
                    Close lab
                  </button>
                )}
              </div>
              <React.Suspense fallback={<p>Loading synthetic lab…</p>}>
                {lab === 'epro' && <DemoEpro />}
                {lab === 'stats' && <DemoStats />}
                {lab === 'ocr' && (
                  <DemoIntelligence openCrf={() => go('CRF & validation')} />
                )}
              </React.Suspense>
            </section>
          )}
          {currentRows.length > 0 && (
            <Table
              headers={[
                'Reference',
                'Site',
                'Work item',
                'Sample evidence',
                'Status',
                'Assigned reviewer',
                'Action',
              ]}
              rows={currentRows.map((r) => [
                r.id,
                r.site,
                r.title,
                r.detail,
                r.status,
                r.next?.role || 'Complete',
                r.next?.role === role
                  ? step(r.id, r.next.label)
                  : r.next?.label || '—',
              ])}
            />
          )}
          {![
            'Patients & EDC',
            'Follow-ups',
            'Queries',
            'Monitoring & SDV',
            'Finance',
            'Audit',
          ].includes(tab) &&
            !currentRows.length && (
              <p className="p-4 bg-white rounded-xl border">
                No matching sample records.
              </p>
            )}
        </>
      )}
    </div>
  );
}
