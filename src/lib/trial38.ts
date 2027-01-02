// Open-label rehearsal. No identifiers, real inventory or assignments are accepted.
export const personas = [
  'CRC',
  'PI',
  'CRA',
  'DM',
  'Medical Monitor',
  'QA',
  'Finance',
  'PM',
  'Sponsor',
  'Platform Owner',
  'System Administrator',
  'Auditor',
] as const;
export type Persona = (typeof personas)[number];
export const lead = {
  'Confirm screening': 'CRC',
  'Review eligibility': 'PI',
  'Assign demo arm': 'CRC',
  'Dispense kit': 'CRC',
  'Return kit': 'CRC',
  'Reconcile return': 'CRA',
  'Verify visit': 'CRA',
  'Answer query': 'CRC',
  'Close query': 'DM',
  'Review incident': 'Medical Monitor',
  'Review document': 'QA',
  'Check invoice': 'Finance',
  'Approve invoice': 'Sponsor',
  'Match receipt': 'Finance',
  'Review milestone': 'PM',
  'Review portfolio': 'Platform Owner',
  'Check delegation': 'System Administrator',
} as const;
type Action = keyof typeof lead;
function block(first: string) {
  const a = ['A', 'A', 'B', 'B'];
  a.splice(a.indexOf(first), 1);
  for (let i = 2; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function rehearsal(now: string) {
  const subjects = [
    'North',
    'North',
    'South',
    'South',
    'North',
    'South',
    'South',
    'North',
  ].map((site, i) => ({
    id: 'SIM-00' + (i + 1),
    site,
    consent: i !== 7,
    screened: i < 5,
    eligible: i < 4,
    arm: i === 0 ? 'A' : i === 2 ? 'B' : '',
    kit: i === 0 ? 'N01' : i === 2 ? 'S02' : '',
    verified: i === 2,
  }));
  const stock = ['North', 'South'].flatMap((site) =>
    Array.from({ length: 7 }, (_, i) => {
      const id = site[0] + '0' + (i + 1);
      return {
        site,
        id,
        arm: i % 2 ? 'B' : 'A',
        expires: i === 4 ? '2026-11-01' : i === 3 ? '2027-01-15' : '2028-06-01',
        status: ['N01', 'S02'].includes(id)
          ? 'Issued'
          : i === 5
            ? 'Quarantine'
            : 'Available',
      };
    }),
  );
  return {
    subjects,
    stock,
    day: '2027-01-02',
    sequence: { North: block('A'), South: block('B') } as Record<
      string,
      string[]
    >,
    invoices: [
      {
        id: 'INV-01',
        site: 'North',
        due: '2026-12-20',
        amount: 24000,
        paid: 10000,
        status: 'Approved',
      },
      {
        id: 'INV-02',
        site: 'South',
        due: '2027-01-20',
        amount: 8000,
        paid: 0,
        status: 'Pending',
      },
      {
        id: 'INV-03',
        site: 'South',
        due: '2026-12-15',
        amount: 6000,
        paid: 6000,
        status: 'Paid',
      },
    ],
    tasks: [
      { id: 'Q-01 · SIM-001 visit date', next: 'Answer query' },
      { id: 'AE-01 · SIM-003 incident', next: 'Review incident' },
      { id: 'TMF-02 · North training log', next: 'Review document' },
      { id: 'M-01 · South activation', next: 'Review milestone' },
      { id: 'SIM · Two-site portfolio', next: 'Review portfolio' },
      { id: 'ACCESS-01 · North CRC', next: 'Check delegation' },
    ] as { id: string; next: Action | '' }[],
    events: [
      'North · N01 issued to SIM-001',
      'South · S02 issued to SIM-003',
      'INV-01 · INR 10,000 matched',
      'INV-03 · INR 6,000 matched',
    ].map((target) => ({
      at: now,
      actor: 'Fixture',
      action: 'Load scenario',
      target,
    })),
  };
}
export type Scenario = ReturnType<typeof rehearsal>;
export function usable(k: Scenario['stock'][number], day: string) {
  return k.status === 'Available' && k.expires > day;
}
export function transition(
  state: Scenario,
  role: Persona,
  action: Action,
  id: string,
  at: string,
) {
  if (lead[action] !== role) throw Error('Switch to the assigned demo role.');
  const s = structuredClone(state);
  let target = id;
  const p = s.subjects.find((x) => x.id === id),
    inv = s.invoices.find((x) => x.id === id),
    task = s.tasks.find((x) => x.id === id);
  if (p) {
    const k = s.stock.find(
      (x) => x.id === p.kit && x.site === p.site && x.arm === p.arm,
    );
    if (action === 'Confirm screening' && p.consent && !p.screened)
      p.screened = true;
    else if (
      action === 'Review eligibility' &&
      p.consent &&
      p.screened &&
      !p.eligible
    )
      p.eligible = true;
    else if (
      action === 'Assign demo arm' &&
      p.consent &&
      p.eligible &&
      p.screened &&
      !p.arm
    ) {
      const a = s.sequence[p.site].shift();
      if (!a) throw Error('Block exhausted.');
      p.arm = a;
      target += ' · ' + a;
    } else if (action === 'Dispense kit' && p.arm && !p.kit) {
      const match = s.stock
        .filter((x) => x.site === p.site && x.arm === p.arm && usable(x, s.day))
        .sort((a, b) => a.expires.localeCompare(b.expires))[0];
      if (!match) throw Error('No matching usable kit. Review stock.');
      match.status = 'Issued';
      p.kit = match.id;
    } else if (action === 'Return kit' && k?.status === 'Issued')
      k.status = 'Returned';
    else if (action === 'Reconcile return' && k?.status === 'Returned')
      k.status = 'Reconciled';
    else if (action === 'Verify visit' && k && !p.verified) p.verified = true;
    else throw Error('Check consent, review and kit status.');
    if (p.kit) target += ' · ' + p.kit;
  } else if (inv) {
    if (action === 'Check invoice' && inv.status === 'Pending')
      inv.status = 'Checked';
    else if (action === 'Approve invoice' && inv.status === 'Checked')
      inv.status = 'Approved';
    else if (
      action === 'Match receipt' &&
      inv.status === 'Approved' &&
      inv.paid < inv.amount
    ) {
      target += ' · INR ' + (inv.amount - inv.paid);
      inv.status = 'Paid';
      inv.paid = inv.amount;
    } else throw Error('Invalid invoice stage.');
  } else if (task && task.next === action)
    task.next = action === 'Answer query' ? 'Close query' : '';
  else throw Error('Invalid step.');
  s.events.unshift({ at, actor: role, action, target });
  return s;
}
