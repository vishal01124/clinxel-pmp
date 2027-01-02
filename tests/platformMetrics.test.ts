import test from 'node:test';
import assert from 'node:assert/strict';
import {
  summarize,
  followups,
  projectVisits,
} from '../src/lib/platformMetrics';
test('Scoped enrollment and SDV denominators', () => {
  const data = {
    study: { target: 1500 },
    grants: [{ site_id: 'a' }],
    sites: [{ id: 'a', status: 'Active', target: 100 }],
    stats: { enrolled: 2, submitted: 2, sdv: 2 },
    overdue: [{ overdue: 2 }],
  };
  const result = summarize(data);
  assert.equal(result.progress, 2);
  assert.equal(result.verification, 100);
  assert.equal(result.late, 2);
  assert.equal(summarize({ ...data, sponsor: true }).target, 1500);
  assert.equal(
    summarize({ ...data, stats: { submitted: 0, sdv: 0 } }).verification,
    null,
  );
  assert.equal(summarize({}).active, null);
});
test('Only explicitly scheduled, outstanding CTMS follow-up tasks count', () => {
  const task = {
    id: 1,
    kind: 'task',
    reference: 'FOLLOWUP:VISIT',
    due_date: '2027-01-02',
    status: 'Submitted',
  };
  const rows = followups(
    [
      task,
      { ...task, due_date: '2027-01-01' },
      { ...task, kind: 'safety' },
      { ...task, status: 'Approved' },
      { ...task, reference: 'other' },
    ],
    '2027-01-02',
  );
  assert.deepEqual(
    rows.map((r) => r.late),
    [true, false],
  );
});
test('Visit plans respect dates, submissions and conflicting offsets', () => {
  const f = { id: 1, visit_code: 'V1', visit_day: 2, status: 'Published' };
  const rows = projectVisits(
    [f, { ...f, id: 2 }, { ...f, status: 'Draft', visit_code: 'X' }],
    [{ form_id: 1, status: 'Attested' }],
    '2028-02-27',
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].target, '2028-02-29');
  assert.equal(rows[0].form, 2);
  assert.equal(rows[0].missing, 1);
  assert.equal(
    projectVisits([f, { ...f, visit_day: 5 }], [], '2027-01-01')[0].target,
    '',
  );
});
