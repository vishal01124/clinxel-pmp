import test from 'node:test';
import assert from 'node:assert/strict';
import { rehearsal, transition, usable, lead } from '../src/lib/trial38';
const at = '2027-01-02T12:00:00Z';
test('V3.8 holds unconsented subjects and protects the role handoff', () => {
  const s = rehearsal(at);
  assert.throws(() => transition(s, 'CRC', 'Confirm screening', 'SIM-008', at));
  assert.throws(() => transition(s, 'CRC', 'Assign demo arm', 'SIM-005', at));
  for (const a of Object.keys(lead) as (keyof typeof lead)[])
    assert.throws(() => transition(s, 'Auditor', a, 'SIM-002', at));
  const reviewed = transition(s, 'PI', 'Review eligibility', 'SIM-005', at);
  const next = transition(reviewed, 'CRC', 'Assign demo arm', 'SIM-005', at);
  assert.throws(() =>
    transition(next, 'CRC', 'Assign demo arm', 'SIM-005', at),
  );
  assert.equal(s.subjects[4].arm, '');
  for (const site of ['North', 'South'])
    assert.deepEqual(
      [
        ...next.subjects
          .filter((p) => p.site === site && p.arm)
          .map((p) => p.arm),
        ...next.sequence[site],
      ].sort(),
      ['A', 'A', 'B', 'B'],
    );
});
test('V3.8 rejects expired, quarantined, wrong-site and already issued kits', () => {
  let s = rehearsal(at);
  assert.equal(s.stock.filter((k) => usable(k, s.day)).length, 8);
  s = transition(s, 'CRC', 'Assign demo arm', 'SIM-002', at);
  const blocked = structuredClone(s);
  blocked.stock
    .filter((k) => k.site === 'North' && usable(k, s.day))
    .forEach((k) => (k.status = 'Quarantine'));
  assert.throws(() =>
    transition(blocked, 'CRC', 'Dispense kit', 'SIM-002', at),
  );
  s = transition(s, 'CRC', 'Dispense kit', 'SIM-002', at);
  const p = s.subjects[1],
    kit = s.stock.find((k) => k.id === p.kit)!;
  assert.equal(kit.site, p.site);
  assert.equal(kit.arm, p.arm);
  assert.throws(() => transition(s, 'CRC', 'Dispense kit', p.id, at));
  assert.throws(() => transition(s, 'CRA', 'Reconcile return', p.id, at));
  s = transition(s, 'CRC', 'Return kit', p.id, at);
  s = transition(s, 'CRA', 'Reconcile return', p.id, at);
  assert.equal(s.stock.find((k) => k.id === kit.id)?.status, 'Reconciled');
});
test('V3.8 requires invoice review before matching and prevents double settlement', () => {
  let s = rehearsal(at);
  assert.throws(() => transition(s, 'Finance', 'Match receipt', 'INV-02', at));
  s = transition(s, 'Finance', 'Check invoice', 'INV-02', at);
  s = transition(s, 'Sponsor', 'Approve invoice', 'INV-02', at);
  for (const id of ['INV-01', 'INV-02']) {
    s = transition(s, 'Finance', 'Match receipt', id, at);
    assert.throws(() => transition(s, 'Finance', 'Match receipt', id, at));
  }
  assert.equal(
    s.invoices.reduce((n, i) => n + i.paid, 0),
    38000,
  );
  assert.equal(s.events.length, 8);
});
