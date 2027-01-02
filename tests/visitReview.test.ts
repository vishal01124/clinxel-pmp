import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewVisits, previewRule, percent } from '../src/lib/visitReview';
const visit = {
  id: '1',
  visit_number: 'V1',
  visit_status: 'Scheduled',
  window_close_date: '2027-01-02',
};
const today = '2027-01-02';
test('Window closes after its final day and cancelled visits are excluded', () => {
  assert.deepEqual(reviewVisits([visit], today)[0].flags, []);
  assert.deepEqual(reviewVisits([visit], '2027-01-03')[0].flags, [
    'Visit window closed',
  ]);
  assert.equal(
    reviewVisits([{ ...visit, visit_status: 'Cancelled' }], today).length,
    0,
  );
});
test('Invalid dates, reversed windows and targets outside the window are flagged', () => {
  for (const patch of [
    { target_date: '2027-02-29' },
    { window_open_date: '2027-01-04' },
    { target_date: '2027-01-03' },
  ])
    assert.equal(
      reviewVisits([{ ...visit, ...patch }], today)[0].flags.length,
      1,
    );
});
test('EDC checks separate missing, zero, complete and invalid values', () => {
  const rows = reviewVisits(
    [null, 0, '100', 105].map((edc_completion_pct, i) => ({
      ...visit,
      id: String(i),
      visit_status: 'Completed',
      edc_completion_pct,
    })),
    today,
  );
  assert.deepEqual(
    rows.map((r) => r.flags.length),
    [1, 1, 0, 1],
  );
  assert.equal(
    previewRule(rows, 'completed', 'below', '100')?.[0].visit.id,
    '1',
  );
  assert.equal(previewRule(rows, 'completed', 'missing', '')?.length, 1);
  assert.equal(previewRule(rows, 'completed', 'equals', '100')?.length, 1);
  assert.equal(previewRule(rows, 'active', 'above', '0')?.length, 0);
  for (const x of ['', '-1', '101', 'NaN']) assert.equal(percent(x), null);
  assert.equal(previewRule(rows, 'all', 'below', ''), null);
});
