type Row = Record<string, any>;
export const count = (n: unknown) =>
  n !== null &&
  n !== undefined &&
  n !== '' &&
  Number.isSafeInteger(Number(n)) &&
  Number(n) >= 0
    ? Number(n)
    : null;
export function summarize(data: Row) {
  const sites: Row[] = data.sites || [],
    stats = data.stats || {},
    siteStats: Row[] = data.siteStats || [];
  const restricted =
    !data.sponsor && !data.isAdmin && data.grants?.some((g: Row) => g.site_id);
  const targets = sites.map((s) => count(s.target));
  const target = restricted
    ? targets.length && targets.every((n) => n !== null)
      ? targets.reduce<number>((a, n) => a + (n ?? 0), 0)
      : null
    : count(data.study?.target);
  const enrolled = count(stats.enrolled),
    submitted = count(stats.submitted),
    sdv = count(stats.sdv);
  const ratio = (n: number | null, d: number | null) =>
    n !== null && d ? Math.round((n / d) * 1000) / 10 : null;
  const overdue: Row[] | null = Array.isArray(data.overdue)
    ? data.overdue
    : null;
  return {
    sites,
    siteStats,
    restricted,
    target,
    enrolled,
    submitted,
    sdv,
    progress: ratio(enrolled, target),
    verification: ratio(sdv, submitted),
    active: Array.isArray(data.sites)
      ? sites.filter((s) => s.status === 'Active').length
      : null,
    pending: sites.filter((s) => s.status === 'Pending').length,
    queries: count(stats.queries),
    late:
      overdue && overdue.every((r) => count(r.overdue) !== null)
        ? overdue.reduce((n, r) => n + Number(r.overdue), 0)
        : null,
  };
}
export function followups(tasks: Row[], today: string) {
  return tasks
    .filter(
      (r) =>
        r.kind === 'task' &&
        r.status !== 'Approved' &&
        /^FOLLOWUP:/i.test(r.reference || '') &&
        r.due_date,
    )
    .map((r) => ({
      id: r.id,
      site: r.site_id,
      date: String(r.due_date).slice(0, 10),
      title: r.title,
      late: String(r.due_date).slice(0, 10) < today,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
export function projectVisits(forms: Row[], entries: Row[], anchor: string) {
  const grouped = new Map<string, Row[]>();
  for (const f of forms)
    if (f.status === 'Published') {
      const list = grouped.get(f.visit_code) || [];
      list.push(f);
      grouped.set(f.visit_code, list);
    }
  return [...grouped.entries()]
    .map(([visit, group]) => {
      const days = [...new Set(group.map((f) => f.visit_day))];
      const day =
        days.length === 1 && Number.isInteger(days[0]) ? days[0] : null;
      const date = new Date(anchor + 'T00:00:00Z');
      if (day !== null) date.setUTCDate(date.getUTCDate() + day);
      const target =
        day !== null && Number.isFinite(date.valueOf())
          ? date.toISOString().slice(0, 10)
          : '';
      const pending = group.filter(
        (f) =>
          !entries.some(
            (e) =>
              e.form_id === f.id &&
              ['Submitted', 'Attested'].includes(e.status),
          ),
      );
      return {
        visit,
        day,
        target,
        missing: pending.length,
        total: group.length,
        form: (pending[0] || group[0]).id,
        conflict: days.length > 1,
      };
    })
    .sort((a, b) => (a.day ?? Infinity) - (b.day ?? Infinity));
}
