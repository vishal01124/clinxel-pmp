import React, { useState } from 'react';
import { visitSummary, readinessReview } from '../lib/quality32';
const card =
  'bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-sm';
const field = 'border rounded-lg p-2 w-full text-sm';
type Row = Record<string, any>;
function Draft({
  heading,
  context,
  labels,
  cache,
}: {
  heading: string;
  context: string;
  labels: string[];
  cache?: Map<string, Record<string, string>>;
}) {
  const [values, set] = useState<Record<string, string>>(
    () => cache?.get(heading) || {},
  );
  const text = [
    'VILOKZENT · V3.2 · STAGING DRAFT',
    heading,
    context,
    ...labels.map(
      (label) => label + ' — ' + (values[label]?.trim() || 'Pending review'),
    ),
  ].join('\n\n');
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([text], { type: 'text/plain;charset=utf-8' }),
    );
    link.download = 'VILOKZENT-review-draft.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        Synthetic data only. Do not enter identifiers. Download before leaving
        this page. Drafts cannot update records or approve closure.
      </p>
      <div className="grid grid-cols-2 gap-3">
        {labels.map((label) => (
          <label className="text-xs font-semibold" key={label}>
            {label}
            <input
              className={field}
              maxLength={500}
              type={label === 'Due date' ? 'date' : 'text'}
              value={values[label] || ''}
              onChange={(e) => {
                const next = { ...values, [label]: e.target.value };
                cache?.set(heading, next);
                set(next);
              }}
            />
          </label>
        ))}
      </div>
      <details>
        <summary className="cursor-pointer">Preview draft</summary>
        <pre className="whitespace-pre-wrap break-words text-xs p-3">
          {text}
        </pre>
      </details>
      <button
        type="button"
        className="bg-teal-600 text-white px-4 py-2 rounded-lg"
        onClick={download}
      >
        Download draft (.txt)
      </button>
    </div>
  );
}
const actions = [
  'Responsible role',
  'Due date',
  'Corrective action',
  'Follow-up plan',
];
export function MonitoringDraft({ visits }: { visits: Row[] }) {
  const sites = [
    ...new Set(visits.map((v) => v.site_code).filter(Boolean)),
  ].sort();
  const [site, choose] = useState(''),
    [kind, change] = useState('IMV');
  const cache = React.useRef(new Map<string, Record<string, string>>()).current;
  const heading = kind + ' · Site ' + site;
  const stats = visitSummary(visits, site);
  return (
    <details className={card}>
      <summary className="font-semibold cursor-pointer">
        V3.2 · Monitoring visit report
      </summary>
      <div className="flex gap-3">
        <select
          className={field}
          aria-label="Monitoring site"
          value={site}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Select a site from the queue</option>
          {sites.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          className={field}
          aria-label="Report type"
          value={kind}
          onChange={(e) => change(e.target.value)}
        >
          {['SIV', 'IMV', 'Close-out'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {sites.includes(site) && (
        <>
          <p>
            Current queue snapshot · EDC, SDV and PI counts cover completed
            visits only.
          </p>
          <div className="grid grid-cols-3 gap-2 my-3">
            {stats.map(([k, v]) => (
              <div className="rounded-lg bg-slate-50 p-3 text-xs" key={k}>
                {k}
                <strong className="block text-xl">{v}</strong>
              </div>
            ))}
          </div>
          <Draft
            key={heading}
            cache={cache}
            heading={heading}
            context={
              'Current monitoring queue · completed visits for EDC, SDV and PI\n' +
              stats.map(([label, n]) => label + ' — ' + n).join('\n')
            }
            labels={['Findings', 'Deviations', ...actions, 'Follow-up letter']}
          />
        </>
      )}
    </details>
  );
}
export function RiskDraft({
  rows,
}: {
  rows: { site: string; level: string; reasons: string[] }[];
}) {
  return (
    <details className={card}>
      <summary className="font-semibold cursor-pointer">
        V3.2 · Site risk action plans
      </summary>
      {rows.map((r) => (
        <details key={r.site}>
          <summary className="cursor-pointer">
            {r.site} · {r.level} ·{' '}
            {r.reasons.join(', ') || 'No drivers reported'}
          </summary>
          <Draft
            heading={'Site risk review · ' + r.site}
            context={
              r.level + ' · ' + (r.reasons.join(', ') || 'No drivers reported')
            }
            labels={actions}
          />
        </details>
      ))}
    </details>
  );
}
export function CapaDraft({ row }: { row: Row }) {
  return (
    <details className="mt-2">
      <summary className="font-semibold cursor-pointer">
        V3.2 · CAPA worksheet
      </summary>
      <Draft
        heading={'Deviation ' + row.id + ' · Site ' + row.site_code}
        context={'Status · ' + row.status}
        labels={[
          'Risk assessment',
          ...Array.from({ length: 5 }, (_, i) => 'Why ' + (i + 1)),
          'Root cause',
          ...actions,
          'Preventive action',
          'Evidence reference',
          'Effectiveness check',
          'QA review notes',
        ]}
      />
    </details>
  );
}
export function LockReview({ counts }: { counts: Record<string, number> }) {
  const { blockers, unknown, empty } = readinessReview(counts);
  return (
    <section className={card}>
      <h3 className="font-semibold">V3.2 · Lock review</h3>
      <p>
        {empty
          ? 'Readiness counts unavailable.'
          : blockers.length
            ? 'Nonzero categories · ' + blockers.join(', ')
            : 'No positive counts reported.'}
      </p>
      {!!unknown.length && <p>Unverified counts · {unknown.join(', ')}</p>}
      <p className="text-xs">
        Manual cross-check only. Selections reset on leaving this page and do
        not authorize a lock.
      </p>
      <div className="grid grid-cols-3 gap-2">
        {[
          'CRF completion',
          'Query resolution',
          'SDV',
          'PI review',
          'Safety reconciliation',
          'Required documents',
        ].map((k) => (
          <label key={k}>
            <input type="checkbox" /> {k}
          </label>
        ))}
      </div>
    </section>
  );
}
