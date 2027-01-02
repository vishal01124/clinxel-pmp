import { percent } from './visitReview';
type Visit = {
  site_code?: string;
  visit_status?: string;
  sdv_status?: string;
  edc_completion_pct?: unknown;
  pi_signature_status?: string;
};
export function visitSummary(visits: Visit[], site: string) {
  const scoped = visits.filter((v) => site && v.site_code === site);
  const completed = scoped.filter((v) => v.visit_status === 'Completed');
  const checked = completed.filter(
    (v) => percent(v.edc_completion_pct) !== null,
  );
  return [
    ['Queue rows', scoped.length],
    ['Completed visits', completed.length],
    [
      'EDC below 100%',
      checked.filter((v) => percent(v.edc_completion_pct)! < 100).length,
    ],
    ['EDC unknown or invalid', completed.length - checked.length],
    [
      'SDV verified',
      completed.filter((v) => v.sdv_status === 'Verified').length,
    ],
    [
      'PI signed',
      completed.filter((v) => v.pi_signature_status === 'Signed').length,
    ],
  ] as const;
}
export function readinessReview(counts: Record<string, unknown>) {
  const entries = Object.entries(counts);
  const blockers = entries
    .filter(
      ([, n]) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0,
    )
    .map(([k]) => k);
  const unknown = entries
    .filter(
      ([, n]) => typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0,
    )
    .map(([k]) => k);
  return { blockers, unknown, empty: !entries.length };
}
