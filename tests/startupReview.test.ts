import test from 'node:test';
import assert from 'node:assert/strict';
import { startupRows, filterDocuments } from '../src/lib/startupReview';
const today = '2027-01-02';
const row = {
  kind: 'training',
  site_id: 'A',
  status: 'Submitted',
  due_date: '2027-01-01',
};
const data = [
  row,
  { ...row, status: 'Approved' },
  { ...row, site_id: null },
  { ...row, site_id: 'B' },
  { ...row, due_date: today },
];
test('Site totals exclude study-wide records, and approvals and today are not overdue', () => {
  const rows = startupRows(data, { training: true, etmf: true }, 'A', today);
  assert.deepEqual(
    rows.map((r) => [r.rows.length, r.approved.length, r.late.length]),
    [
      [3, 1, 1],
      [0, 0, 0],
    ],
  );
  assert.equal(rows[0].next, today);
  assert.equal(
    startupRows(data, { training: true }, 'study', today)[0].rows.length,
    1,
  );
  assert.deepEqual(startupRows(data, {}, 'all', today), []);
});
test('Document filters combine terms, scope, status and missing versions', () => {
  const doc = {
    title: 'Consent',
    scope: 'Site',
    category: 'Ethics',
    verification_status: 'Pending',
  };
  const docs = [
    doc,
    { ...doc, version: 0 },
    { ...doc, scope: 'Study' },
    { ...doc, verification_status: 'Verified' },
  ];
  assert.deepEqual(
    filterDocuments(docs, 'ETHICS consent', 'Site', 'Pending', true),
    [doc],
  );
  assert.equal(filterDocuments(docs, '', '', '', false).length, 4);
});
