import { count, summarize } from './platformMetrics';
type Row = Record<string, any>;
export type SeriesRow = { label: string; values: (number | null)[] };
export type DetailCounts = { disposition: SeriesRow[]; queries: SeriesRow[] };
export const subjectStatuses = [
  'Screened',
  'Enrolled',
  'Screen Failure',
  'Withdrawn',
  'Completed',
];
export const queryStatuses = ['Open', 'Answered', 'Closed'];
export function dashboardSeries(
  data: Row,
  tasks: Row[] | null,
  details: DetailCounts | null,
  today: string,
) {
  const m = summarize(data),
    a = data.stats || {};
  const site = m.sites.map((s) => {
    const row = m.siteStats.find((x) => x.site_id === s.id);
    return {
      label: String(s.code),
      values: [
        row ? count(row.enrolled) : Array.isArray(data.siteStats) ? 0 : null,
        count(s.target),
      ],
    };
  });
  const screened = count(a.screened),
    extra =
      screened !== null && m.enrolled !== null && screened >= m.enrolled
        ? screened - m.enrolled
        : null;
  const disposition = details?.disposition ?? [
    { label: 'Enrolled / completed / withdrawn', values: [m.enrolled] },
    { label: 'Other screening records', values: [extra] },
  ];
  const queries = details?.queries ?? [
    { label: 'Unresolved overdue', values: [m.late] },
    {
      label: 'Other unresolved',
      values: [
        m.queries !== null && m.late !== null && m.queries >= m.late
          ? m.queries - m.late
          : null,
      ],
    },
  ];
  const visitRows =
    tasks === null
      ? null
      : tasks.filter(
          (t) => t.kind === 'task' && /^FOLLOWUP:/i.test(t.reference || ''),
        );
  const visits =
    visitRows === null
      ? null
      : [
          ...m.sites,
          ...(visitRows.some((t) => !t.site_id)
            ? [{ id: null, code: 'Study-wide' }]
            : []),
        ].map((s) => {
          const rs = visitRows.filter((t) =>
            s.id === null ? !t.site_id : t.site_id === s.id,
          );
          return {
            label: String(s.code),
            values: [
              rs.filter((t) => t.status === 'Approved').length,
              rs.filter(
                (t) =>
                  t.status !== 'Approved' &&
                  (!t.due_date || String(t.due_date).slice(0, 10) >= today),
              ).length,
              rs.filter(
                (t) =>
                  t.status !== 'Approved' &&
                  t.due_date &&
                  String(t.due_date).slice(0, 10) < today,
              ).length,
            ],
          };
        });
  const siteTotals = [
    { label: 'Active', values: [m.active] },
    {
      label: 'Pending',
      values: [Array.isArray(data.sites) ? m.pending : null],
    },
  ];
  const trend: SeriesRow[] = (data.trend || [])
    .slice(-12)
    .map((r: Row) => ({ label: String(r.month), values: [count(r.enrolled)] }));
  const work: SeriesRow[] = (data.breakdown || [])
    .filter((x: Row) => !['budget', 'invoice'].includes(x.kind))
    .map((x: Row) => ({
      label: String(x.kind) + ' · ' + String(x.status),
      values: [count(x.count)],
    }));
  return {
    site,
    disposition,
    queries,
    visits,
    siteTotals,
    trend,
    work,
    submitted: m.submitted,
    sdv: m.sdv,
  };
}
export function chartMaximum(rows: SeriesRow[]) {
  return Math.max(1, ...rows.flatMap((r) => r.values.map((v) => v ?? 0)));
}
