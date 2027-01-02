import React, { useState } from 'react';
import {
  reviewVisits,
  previewRule,
  type ReviewVisit,
} from '../lib/visitReview';
import { ArrowUpRight, SlidersHorizontal } from 'lucide-react';

export function Patient360({
  visits,
  openVisit,
  go,
}: {
  visits: ReviewVisit[];
  openVisit: (id: string) => void;
  go: (tab: string) => void;
}) {
  const [scope, setScope] = useState('completed'),
    [op, setOp] = useState('below'),
    [threshold, setThreshold] = useState('100');
  const today = new Date().toISOString().slice(0, 10);
  const rows = reviewVisits(visits, today);
  const next = rows
    .filter((r) => r.active && r.target && r.target >= today)
    .sort((a, b) => a.target!.localeCompare(b.target!))[0];
  const completed = rows.filter((r) => r.visit.visit_status === 'Completed');
  const flags = rows.filter((r) => r.flags.length);
  const matches = previewRule(rows, scope, op, threshold);
  const control =
    'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
  return (
    <section aria-label="Patient 360" className="space-y-4">
      <div className="flex items-center gap-3">
        <h3 className="text-lg font-bold text-navy-900">Patient 360°</h3>
        <span className="text-slate-500">
          V3.1 preview · {today} UTC · Cancelled visits excluded
        </span>
        <button
          className="ml-auto font-semibold text-teal-700"
          onClick={() => go('Journey Timeline')}
        >
          View journey →
        </button>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <button
          className="p-4 text-left rounded-xl bg-slate-50"
          disabled={!next}
          onClick={() => next && openVisit(next.visit.id)}
        >
          Next target
          <strong className="block mt-1 text-base">
            {next
              ? next.visit.visit_number + ' · ' + next.target
              : 'No upcoming target'}
          </strong>
        </button>
        <div className="p-4 rounded-xl bg-slate-50">
          Completed visits at 100% EDC
          <strong className="block mt-1 text-base">
            {completed.length
              ? completed.filter((r) => r.completion === 100).length +
                ' / ' +
                completed.length
              : 'No completed visits'}
          </strong>
        </div>
        <button
          className="p-4 text-left rounded-xl bg-slate-50"
          onClick={() => go('Queries')}
        >
          Visit checks
          <strong className="block mt-1 text-base">
            {flags.length} flagged · View queries →
          </strong>
        </button>
      </div>
      {rows.length > 0 ? (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {rows.map(({ visit: v, completion: p, flags: f }) => (
            <button
              className="min-w-[115px] flex-1 p-3 rounded-xl text-left border border-slate-200"
              key={v.id}
              onClick={() => openVisit(v.id)}
            >
              <strong className="flex justify-between">
                {v.visit_number}
                <ArrowUpRight size={15} />
              </strong>
              <div className="my-1">{v.visit_status || 'Unknown status'}</div>
              <div className="rounded bg-slate-200 h-1.5 mb-2">
                <div
                  className="rounded bg-teal-600 h-full"
                  style={{ width: (p ?? 0) + '%' }}
                />
              </div>
              EDC {p === null ? '—' : p + '%'}
              {f.length > 0 && (
                <span className="block font-semibold text-amber-700">
                  Review
                </span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <p>No visits available for review.</p>
      )}
      {flags.map(({ visit, flags }) => (
        <button
          key={visit.id}
          onClick={() => openVisit(visit.id)}
          className="block text-left w-full bg-amber-50 text-amber-800 p-3 rounded-lg"
        >
          <strong>{visit.visit_number}</strong> · {flags.join(' · ')} →
        </button>
      ))}
      <details className="rounded-xl border border-slate-200 p-4">
        <summary className="cursor-pointer text-sm font-semibold">
          <SlidersHorizontal className="inline mr-2" size={16} />
          Edit-check builder · Preview
        </summary>
        <p className="my-3">
          Test a rule on this profile. Checks do not save rules, change records
          or create queries.
        </p>
        <div className="flex gap-2 items-center flex-wrap">
          <select
            aria-label="Visit scope"
            className={control}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="completed">Completed visits</option>
            <option value="active">Active visits</option>
            <option value="all">All included visits</option>
          </select>
          <strong>EDC completion</strong>
          <select
            aria-label="Condition"
            className={control}
            value={op}
            onChange={(e) => setOp(e.target.value)}
          >
            <option value="below">below</option>
            <option value="above">above</option>
            <option value="equals">equal to</option>
            <option value="missing">is missing</option>
          </select>
          {op !== 'missing' && (
            <>
              <input
                aria-label="Percentage"
                className={control + ' w-24'}
                type="number"
                min="0"
                max="100"
                step="any"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
              %
            </>
          )}
        </div>
        <div className="mt-3 flex items-center gap-2 flex-wrap" role="status">
          {matches === null
            ? 'Enter a percentage from 0 to 100.'
            : matches.length + ' matching visits'}
          {matches?.map((r) => (
            <button
              className="text-teal-700 underline"
              key={r.visit.id}
              onClick={() => openVisit(r.visit.id)}
            >
              {r.visit.visit_number} ↗
            </button>
          ))}
        </div>
      </details>
    </section>
  );
}
