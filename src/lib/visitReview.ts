export interface ReviewVisit {
  id: string;
  visit_number: string;
  visit_status?: string;
  edc_completion_pct?: unknown;
  target_date?: string | null;
  window_open_date?: string | null;
  window_close_date?: string | null;
}
export function percent(value: unknown) {
  if (
    typeof value !== 'number' &&
    !(typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()))
  )
    return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}
function date(value?: string | null) {
  const day = value?.slice(0, 10);
  if (!day || !/^\d{4}-\d\d-\d\d$/.test(day)) return null;
  const parsed = new Date(day + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === day
    ? day
    : null;
}
export function reviewVisits(visits: ReviewVisit[], today: string) {
  return visits
    .filter((v) => v.visit_status !== 'Cancelled')
    .map((visit) => {
      const {
        target_date: t,
        window_open_date: o,
        window_close_date: c,
        visit_status: status,
        edc_completion_pct: raw,
      } = visit;
      const target = date(t),
        start = date(o),
        end = date(c),
        completion = percent(raw);
      const flags: string[] = [];
      const active = status !== 'Completed' && status !== 'Missed';
      if ((o && !start) || (c && !end) || (t && !target))
        flags.push('Invalid schedule date');
      if (start && end && start > end)
        flags.push('Window opens after it closes');
      else if (target && ((start && target < start) || (end && target > end)))
        flags.push('Target outside visit window');
      if (active && end && end < today) flags.push('Visit window closed');
      if (completion === null && raw != null && raw !== '')
        flags.push('Invalid EDC percentage');
      else if (status === 'Completed' && completion !== 100)
        flags.push(
          completion === null
            ? 'Completed visit without EDC percentage'
            : 'Completed visit with incomplete EDC',
        );
      return { visit, target, completion, flags, active };
    });
}
export function previewRule(
  rows: ReturnType<typeof reviewVisits>,
  scope: string,
  op: string,
  threshold: string,
) {
  const n = percent(threshold);
  if (op !== 'missing' && n === null) return null;
  return rows.filter(({ visit, active, completion: p }) => {
    if (
      (scope === 'active' && !active) ||
      (scope === 'completed' && visit.visit_status !== 'Completed')
    )
      return false;
    if (op === 'missing')
      return (
        visit.edc_completion_pct == null || visit.edc_completion_pct === ''
      );
    if (p === null || n === null) return false;
    return op === 'below'
      ? p < n
      : op === 'above'
        ? p > n
        : op === 'equals' && p === n;
  });
}
