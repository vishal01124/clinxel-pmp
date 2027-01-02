import React, { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, Download } from 'lucide-react';
import { apiFetch, exportToCsv } from '../lib/api';
import { count } from '../lib/platformMetrics';
import {
  dashboardSeries,
  chartMaximum,
  subjectStatuses,
  queryStatuses,
  type DetailCounts,
  type SeriesRow,
} from '../lib/studyDashboard';
type Row = Record<string, any>;
const F = (v: number | null) => (v === null ? '—' : v.toLocaleString('en-IN'));
const colors = [
  '#1458d5',
  '#59b5df',
  '#d97706',
  '#6872c5',
  '#16826d',
  '#a04f74',
];
function Graph({
  title,
  note,
  rows,
  legend,
  open,
}: {
  title: string;
  note: string;
  rows: SeriesRow[] | null;
  legend: string[];
  open?: () => void;
}) {
  const max = chartMaximum(rows || []);
  const donut =
    title === 'Participant disposition' &&
    rows?.length &&
    rows.every((r) => r.values[0] !== null);
  const total = donut ? rows!.reduce((n, r) => n + (r.values[0] ?? 0), 0) : 0;
  let start = 0;
  const segments = total
    ? rows!.map((r, i) => {
        const a = start;
        start += ((r.values[0] ?? 0) / total) * 100;
        return colors[i % colors.length] + ' ' + a + '% ' + start + '%';
      })
    : [];
  const vertical = title === 'Recruitment trend';
  const stacked = title === 'Visit completion';

  return (
    <section className="bg-white border rounded-2xl p-4 space-y-3 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-lg">{title}</h3>
        {open && (
          <button
            className="vz-toggle"
            onClick={open}
            aria-label={'Open ' + title}
          >
            <ArrowRight size={16} />
          </button>
        )}
      </div>
      <p className="text-xs text-slate-500">{note}</p>
      <div className="flex gap-3 flex-wrap text-xs">
        {legend.map((l, i) => (
          <span key={l} className="flex gap-1 items-center">
            <span
              className="rounded-sm inline-block w-3 h-3"
              style={{ background: colors[i % colors.length] }}
            />
            {l}
          </span>
        ))}
      </div>
      {donut && total > 0 ? (
        <div className="flex gap-5 items-center min-h-40">
          <div
            className="w-32 h-32 rounded-full shrink-0 flex items-center justify-center"
            style={{ background: 'conic-gradient(' + segments.join(',') + ')' }}
          >
            <div className="w-24 h-24 bg-white rounded-full flex flex-col justify-center items-center">
              <strong className="text-2xl">{F(total)}</strong>
              <span className="text-xs">Subjects</span>
            </div>
          </div>
          <div className="space-y-2 flex-1">
            {rows!.map((r, i) => (
              <div key={r.label} className="flex gap-2 text-xs items-center">
                <span
                  className="w-3 h-3 rounded-sm"
                  style={{ background: colors[i % colors.length] }}
                />
                <span className="flex-1">{r.label}</span>
                <b>{F(r.values[0])}</b>
              </div>
            ))}
          </div>
        </div>
      ) : vertical && rows?.length ? (
        <div className="flex gap-2 overflow-auto h-44 items-stretch">
          {rows.map((r, i) => (
            <div
              key={i}
              className="min-w-12 flex-1 flex flex-col items-center justify-end"
            >
              <b className="text-xs">{F(r.values[0])}</b>
              <div
                style={{
                  height: (100 * (r.values[0] ?? 0)) / max + 'px',
                  background: colors[0],
                }}
                className="w-full max-w-10 rounded-t"
              />
              <span className="text-xs mt-2 whitespace-nowrap">{r.label}</span>
            </div>
          ))}
        </div>
      ) : stacked && rows?.length ? (
        <div className="space-y-4 max-h-64 overflow-auto">
          {rows.map((r) => {
            const sum = r.values.reduce<number>((n, v) => n + (v ?? 0), 0);
            return (
              <div key={r.label}>
                <div className="flex justify-between text-sm">
                  <b>{r.label}</b>
                  <span>{sum} tasks / visits</span>
                </div>
                <div className="h-3 rounded-full overflow-hidden flex bg-slate-100 mt-2">
                  {r.values.map((v, i) => (
                    <div
                      key={i}
                      title={legend[i] + ': ' + F(v)}
                      style={{
                        background: colors[i % colors.length],
                        width: (sum ? (100 * (v ?? 0)) / sum : 0) + '%',
                      }}
                    />
                  ))}
                </div>
                <div className="flex gap-3 text-xs mt-1">
                  {r.values.map((v, i) => (
                    <span key={i}>
                      {legend[i]} {F(v)}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : rows?.length ? (
        <div className="space-y-3 max-h-64 overflow-auto">
          {rows.map((r, i) => (
            <div key={i}>
              <div className="text-sm font-medium mb-1">{r.label}</div>
              {r.values.map((v, j) => (
                <div className="flex gap-2 items-center" key={j}>
                  <div className="flex-1 rounded bg-slate-100 h-2 overflow-hidden">
                    <div
                      style={{
                        height: '100%',
                        width: (100 * (v ?? 0)) / max + '%',
                        background: colors[j % colors.length],
                      }}
                    />
                  </div>
                  <span
                    className="w-12 text-right text-xs tabular-nums"
                    aria-label={legend[j] + ': ' + F(v)}
                  >
                    {F(v)}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-slate-500 py-5">
          {rows === null
            ? 'Data unavailable or loading.'
            : 'No matching records.'}
        </p>
      )}
    </section>
  );
}
export default function StudyDashboardCharts({
  data,
  tasks,
  today,
  go,
  demoDetails,
  demoVisits,
  synthetic = false,
}: {
  data: Row;
  tasks: Row[] | null;
  today: string;
  go: (tab: string) => void;
  demoDetails?: DetailCounts;
  demoVisits?: SeriesRow[];
  synthetic?: boolean;
}) {
  const clinical =
    !data.sponsor &&
    data.grants?.some((g: Row) =>
      ['CRC', 'PI', 'CRA', 'DM', 'QA', 'Medical Monitor'].includes(g.role),
    );
  const [result, setResult] = useState<{
      source: Row;
      counts: DetailCounts;
    } | null>(null),
    [failed, fail] = useState(false);
  useEffect(() => {
    if (synthetic || !clinical) return;
    let active = true;
    fail(false);
    const tally = async (kind: string, status: string) => {
      const r = await apiFetch<Row>(
        '/platform/studies/' +
          encodeURIComponent(data.study.id) +
          '/' +
          kind +
          '?limit=1&status=' +
          encodeURIComponent(status),
      );
      const n = count(r.total);
      if (n === null) throw Error('Unavailable');
      return { label: status, values: [n] };
    };
    Promise.all([
      Promise.all(subjectStatuses.map((s) => tally('subjects', s))),
      Promise.all(queryStatuses.map((s) => tally('queries', s))),
    ])
      .then(([disposition, queries]) => {
        if (active)
          setResult({ source: data, counts: { disposition, queries } });
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [data, clinical, synthetic]);
  const details = synthetic
    ? (demoDetails ?? null)
    : result?.source === data
      ? result.counts
      : null;
  const series = dashboardSeries(data, tasks, details, today);
  const f: Row[] = Array.isArray(data.finance) ? data.finance : [],
    finance = Boolean(
      data.sponsor ||
      data.grants?.some((g: Row) => ['Finance', 'PM'].includes(g.role)),
    );
  const panels: {
    title: string;
    note: string;
    rows: SeriesRow[] | null;
    legend: string[];
    tab: string;
  }[] = [
    {
      title: 'Site-wise recruitment vs target',
      note: 'Authorized site totals and planned targets',
      rows: series.site,
      legend: ['Enrolled', 'Target'],
      tab: 'Sites & access',
    },
    {
      title: 'Visit completion',
      note: synthetic
        ? 'Fictional protocol visits · completed, scheduled, overdue'
        : 'Follow-up tasks by site · Approved = task completed; not confirmed clinical visit completion',
      rows: synthetic ? (demoVisits ?? null) : series.visits,
      legend: ['Completed', 'Scheduled', 'Overdue'],
      tab: 'CTMS',
    },
    {
      title: 'Participant disposition',
      note: details
        ? 'Recorded subject statuses'
        : 'Aggregate screening and enrolled counts · detailed disposition unavailable for this view',
      rows: series.disposition,
      legend: ['Participants'],
      tab: clinical ? 'EDC' : 'Sites & access',
    },
    {
      title: 'Query lifecycle',
      note: details
        ? 'Recorded open, answered and closed totals'
        : 'Unresolved query totals and overdue subset',
      rows: series.queries,
      legend: ['Queries'],
      tab: clinical ? 'Queries' : 'Monitoring',
    },
    {
      title: 'Recruitment trend',
      note: 'Recorded enrollments by month',
      rows: series.trend,
      legend: ['Enrolled'],
      tab: 'Sites & access',
    },
    {
      title: 'SDV & form readiness',
      note: 'Form-based denominator · submitted and source verified',
      rows: [{ label: 'Forms', values: [series.sdv, series.submitted] }],
      legend: ['SDV', 'Submitted'],
      tab: clinical ? 'Monitoring' : 'Sites & access',
    },
  ];
  const exports = panels.flatMap((p) =>
    (p.rows || []).flatMap((r) =>
      r.values.map((v, i) => ({
        Study: synthetic ? 'SYNTHETIC' : data.study.code,
        Chart: p.title,
        Group: r.label,
        Series: p.legend[i],
        Count: v,
        Definition: p.note,
      })),
    ),
  );
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2 items-center">
          <BarChart3 size={22} />
          <h2 className="text-xl font-bold">Study performance & analytics</h2>
        </div>
        <button
          className="vz-toggle"
          disabled={!exports.length}
          onClick={() =>
            exportToCsv(
              (synthetic ? 'SYNTHETIC-' : '') +
                data.study.code +
                '-dashboard.csv',
              exports,
            )
          }
        >
          <Download size={16} /> Export dashboard
        </button>
      </div>
      {failed && clinical && !synthetic && (
        <p role="status" className="text-sm text-amber-700">
          Detailed counts unavailable. Aggregate totals shown where available.
        </p>
      )}
      <div className="grid xl:grid-cols-2 gap-4">
        {panels.map((p) => (
          <Graph
            key={p.title}
            {...p}
            open={
              p.tab === 'Monitoring' && !clinical ? undefined : () => go(p.tab)
            }
          />
        ))}
      </div>
      {series.work.length > 0 && (
        <Graph
          title="Operational review status"
          note="Authorized safety, deviations, training, milestones and document records by status"
          rows={series.work}
          legend={['Records']}
          open={() => go('CTMS')}
        />
      )}
      {finance && (
        <section className="bg-white border rounded-2xl p-4">
          <div className="flex justify-between">
            <h3 className="font-bold">Finance overview</h3>
            <button className="vz-toggle" onClick={() => go('Finance')}>
              Open Finance →
            </button>
          </div>
          {f.length ? (
            Object.entries(
              f.reduce((acc: Record<string, number[]>, r: Row) => {
                const a = (acc[r.currency || 'Unspecified'] ??= [0, 0, 0]);
                a[0] += Number(r.budget) || 0;
                a[1] += Number(r.invoiced) || 0;
                a[2] += Number(r.paid) || 0;
                return acc;
              }, {}),
            ).map(([currency, values]) => (
              <div key={currency} className="mt-4 border-t pt-3">
                <b>{currency}</b>
                <div className="grid grid-cols-4 gap-2 mt-2">
                  {['Budget', 'Invoiced', 'Paid', 'Outstanding'].map(
                    (label, i) => (
                      <div key={label}>
                        <span className="text-xs">{label}</span>
                        <div className="font-bold">
                          {(i === 3
                            ? values[1] - values[2]
                            : values[i]
                          ).toLocaleString('en-IN')}
                        </div>
                      </div>
                    ),
                  )}
                </div>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-500 mt-3">
              No authorized financial records.
            </p>
          )}
        </section>
      )}
    </section>
  );
}
