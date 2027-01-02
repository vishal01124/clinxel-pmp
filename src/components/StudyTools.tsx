import React, { useState } from 'react';
import { projectVisits } from '../lib/platformMetrics';
import { CapaDraft, LockReview } from './Quality32';
import { downloadWorkbook } from '../lib/operationalReport';
type Row = Record<string, any>;
const btn =
  'bg-white border rounded-lg text-sm font-semibold px-3 py-2 hover:bg-slate-50';
export function VisitPlanner({
  subject,
  forms,
  entries,
  open,
  schedule,
}: {
  subject: Row;
  forms: Row[];
  entries: Row[];
  open: (id: string) => void;
  schedule?: (title: string, day: string) => void;
}) {
  const [anchor, change] = useState('');
  const visits = projectVisits(forms, entries, anchor);
  return (
    <section className="space-y-3 mt-4 p-4 rounded-xl border">
      <h3 className="font-bold">Patient 360° · Baseline & auto follow-ups</h3>
      <p className="text-sm">
        Choose the protocol anchor date to preview target dates (UTC). Dates use
        published form day offsets. Confirm each visit before scheduling a site
        task. Use synthetic data only.
      </p>
      <label className="text-sm">
        Protocol day 0{' '}
        <input
          type="date"
          className={btn}
          value={anchor}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {visits.map((v) => (
        <div
          key={v.visit}
          className="flex items-center flex-wrap gap-3 text-sm border-t pt-2"
        >
          <b>{v.visit}</b>
          <span>
            {v.conflict
              ? 'Check inconsistent protocol days'
              : v.day === null
                ? 'Day not configured'
                : 'Day ' + v.day}
          </span>
          <span>{v.target}</span>
          <span className="mr-auto">
            {v.total - v.missing}/{v.total} submitted
          </span>
          <button className={btn} onClick={() => open(v.form)}>
            Open form
          </button>
          {schedule &&
            subject.status === 'Enrolled' &&
            v.target &&
            v.day > 0 &&
            v.missing > 0 && (
              <button
                className={btn}
                onClick={() => schedule('Follow-up ' + v.visit, v.target)}
              >
                Schedule site task
              </button>
            )}
        </div>
      ))}
      {!visits.length && <p>No published visit forms.</p>}
    </section>
  );
}
export function StudyTools({
  study,
  clinical,
  go,
  category,
  schedule,
}: {
  study: Row;
  clinical: boolean;
  go: (name: string) => void;
  category: (kind: string) => void;
  schedule?: () => void;
}) {
  const sites: Row[] = study.sites || [],
    stats = study.stats || {};
  const [lock, setLock] = useState(false);
  const trace = (study.forms || []).map((r: Row) => ({
    Visit: r.visit_code,
    Form: r.code,
    Title: r.title,
    Version: r.version,
    Status: r.status,
    Source: r.source_ref || 'No visible reference',
    Day: r.visit_day ?? '—',
    Review:
      [
        !r.source_ref && 'Source',
        r.visit_day == null && 'Day offset',
        r.status !== 'Published' && 'Publication',
        !r.definition?.length && 'Fields',
      ]
        .filter(Boolean)
        .join(', ') || '—',
  }));
  function report() {
    downloadWorkbook(
      'Study-overview.xlsx',
      sites.map((s) => {
        const row = study.siteStats?.find((r: Row) => r.site_id === s.id);
        return {
          Study: study.study.code,
          Site: s.code,
          Status: s.status,
          Target: s.target,
          Enrolled: row?.enrolled ?? 0,
          Submitted: row?.submitted ?? 0,
          SDV: row?.sdv ?? 0,
          Queries: row?.queries ?? 0,
          Overdue:
            study.overdue?.find((r: Row) => r.site_id === s.id)?.overdue ?? 0,
        };
      }),
    );
  }
  return (
    <section className="rounded-xl bg-white p-4 border space-y-3">
      <h3 className="font-bold">Study operations</h3>
      <div className="flex flex-wrap gap-2">
        {clinical && (
          <>
            <button className={btn} onClick={() => go('EDC')}>
              Patients & baseline EDC
            </button>
            <button className={btn} onClick={() => go('Queries')}>
              Query management
            </button>
            <button className={btn} onClick={() => go('Monitoring')}>
              Monitoring & SDV
            </button>
          </>
        )}
        {schedule && (
          <button className={btn} onClick={schedule}>
            Schedule follow-up
          </button>
        )}
        <button className={btn} onClick={() => go('Sites & access')}>
          Site master & EC
        </button>
        {Object.entries({
          safety: 'Safety & incidents',
          deviation: 'Deviations & CAPA',
          regulatory: 'Regulatory approvals',
          training: 'Staff training',
          task: 'Tasks',
          milestone: 'Milestones',
          validation: 'Validation records',
          amendment: 'Amendments',
        }).map(([k, v]) => (
          <button className={btn} key={k} onClick={() => category(k)}>
            {v}
          </button>
        ))}
        <button className={btn} onClick={() => go('eTMF')}>
          eTMF & IFU documents
        </button>
        <button className={btn} onClick={() => go('Audit')}>
          Audit trail
        </button>
        <button
          className={btn}
          onClick={() => setLock(!lock)}
          aria-expanded={lock}
        >
          Lock readiness
        </button>
        <button className={btn} disabled={!sites.length} onClick={report}>
          Site report · Excel
        </button>
      </div>
      <details>
        <summary className="font-semibold text-sm cursor-pointer">
          Phase 0 · Protocol traceability & gaps
        </summary>
        <p className="text-xs my-3">
          Visible CRF definitions and review prompts. Missing day offsets may be
          intentional. Confirm against the protocol.
        </p>
        {trace.length ? (
          <>
            <div className="overflow-auto max-h-64">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr>
                    {Object.keys(trace[0]).map((k) => (
                      <th key={k} className="p-2">
                        {k}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {trace.map((row: Row, i: number) => (
                    <tr key={i} className="border-t">
                      {Object.entries(row).map(([k, v]) => (
                        <td className="p-2" key={k}>
                          {String(v ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className={btn}
              onClick={() => downloadWorkbook('Study-traceability.xlsx', trace)}
            >
              Export matrix
            </button>
          </>
        ) : (
          <p className="text-sm">No visible forms.</p>
        )}
      </details>
      {lock && (
        <LockReview
          counts={{
            openQueries: stats.queries,
            pendingSDV:
              stats.submitted != null && stats.sdv != null
                ? stats.submitted - stats.sdv
                : NaN,
            pendingPI:
              stats.submitted != null && stats.verified != null
                ? stats.submitted - stats.verified
                : NaN,
          }}
        />
      )}
    </section>
  );
}
export function Worksheets({ rows, sites }: { rows: Row[]; sites: Row[] }) {
  return (
    <>
      {rows
        .filter((r) => r.kind === 'deviation')
        .map((r) => (
          <div key={r.id} className="p-3 border rounded-lg mt-2">
            <strong>{r.title}</strong>
            <CapaDraft
              row={{
                ...r,
                site_code:
                  sites.find((s) => s.id === r.site_id)?.code || 'Study-wide',
              }}
            />
          </div>
        ))}
    </>
  );
}
