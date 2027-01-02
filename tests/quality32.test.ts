import test from 'node:test';
import assert from 'node:assert/strict';
import { visitSummary, readinessReview } from '../src/lib/quality32';
test('Monitoring summaries separate sites and do not treat missing EDC as zero', () => {
  const row = { site_code: 'A', visit_status: 'Completed' };
  const visits = [
    row,
    { ...row, site_code: 'B' },
    { ...row, edc_completion_pct: 0, sdv_status: 'Verified' },
    { ...row, visit_status: 'Scheduled' },
  ];
  assert.deepEqual(
    visitSummary(visits, 'A').map(([, n]) => n),
    [3, 2, 1, 1, 1, 0],
  );
});
test('Empty and invalid counts are distinct from zero', () => {
  assert.equal(readinessReview({}).empty, true);
  assert.deepEqual(
    readinessReview({ open: 1, missing: null, verified: 0, invalid: -1 }),
    { blockers: ['open'], unknown: ['missing', 'invalid'], empty: false },
  );
});
