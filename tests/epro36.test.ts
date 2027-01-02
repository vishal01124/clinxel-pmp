import test from 'node:test';
import assert from 'node:assert/strict';
import { complete, submit, schedule } from '../src/lib/epro36';
import { ROLE_NAV } from '../src/lib/workspace';
const now = new Date('2027-12-31T23:00Z');
test('Schedule rolls over into January in UTC', () =>
  assert.deepEqual(
    schedule(now).map((d) => d.date),
    ['2027-12-31', '2028-01-07', '2028-01-14'],
  ));
test('Reject partial, invalid, future and repeated submissions', () => {
  for (const values of [
    [0, -1, 0],
    [1, 2],
    [0, 5, 4],
    [1.5, 2, 3],
  ])
    assert.equal(complete(values), false);
  const draft = { answers: [0, 2, 4] };
  assert.equal(submit(draft, '2028-01-07', now), draft);
  const done = submit(draft, '2027-12-31', now);
  assert.equal(done.submitted, now.toISOString());
  assert.equal(submit(done, '2027-12-31', now), done);
});
test('PMP simulation roles', () =>
  assert.deepEqual(
    Object.keys(ROLE_NAV)
      .filter((r) => ROLE_NAV[r].includes('epro36'))
      .sort(),
    ['Sponsor', 'System Administrator'],
  ));
