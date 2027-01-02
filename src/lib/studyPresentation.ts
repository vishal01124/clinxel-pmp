import { subjectStatuses, queryStatuses } from './studyDashboard';
export const demoRoles = [
  'CRC',
  'PI',
  'CRA',
  'DM',
  'PM',
  'QA',
  'Medical Monitor',
  'Finance',
  'Sponsor',
  'Auditor',
  'Platform Owner',
] as const;
export type DemoRole = (typeof demoRoles)[number];
export const demoModules = [
  'Overview',
  'Patients & EDC',
  'Follow-ups',
  'Queries',
  'Monitoring & SDV',
  'Safety',
  'Deviations & CAPA',
  'Regulatory & EC',
  'Training',
  'Milestones & tasks',
  'eTMF & devices',
  'CRF & validation',
  'Finance',
  'Analysis & ePRO',
  'Randomization & supply',
  'Audit',
] as const;
export type DemoModule = (typeof demoModules)[number];
export type RecordRow = {
  id: string;
  site: string;
  module: DemoModule;
  title: string;
  detail: string;
  status: string;
  next?: {
    role: DemoRole;
    label: string;
    status: string;
    then?: { role: DemoRole; label: string; status: string };
  };
};
type Subject = { id: string; site: string; status: string; month: string };
type Visit = {
  id: string;
  subject: string;
  site: string;
  visit: string;
  status: string;
  due: string;
  form: string;
  sdv: boolean;
};
type Query = {
  id: string;
  subject: string;
  site: string;
  status: string;
  due: string;
  description: string;
};
type Invoice = {
  id: string;
  site: string;
  amount: number;
  paid: number;
  status: string;
  due: string;
};
type Event = {
  at: string;
  role: string;
  action: string;
  id: string;
  detail: string;
};
export type DemoState = {
  version: 1;
  subjects: Subject[];
  visits: Visit[];
  queries: Query[];
  invoices: Invoice[];
  records: RecordRow[];
  events: Event[];
};
export function seedStudy(key: string, today: string): DemoState {
  const n = [...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 0) % 4;
  const date = (days: number) => {
    const d = new Date(today + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const sites = ['SIM-A', 'SIM-B'];
  const subjects = Array.from({ length: 16 + n }, (_, i) => ({
    id: 'SIM-P' + String(i + 1).padStart(3, '0'),
    site: sites[i % 2],
    status:
      i < 10 + n
        ? 'Enrolled'
        : i < 12 + n
          ? 'Screened'
          : i < 14 + n
            ? 'Screen Failure'
            : i === 14 + n
              ? 'Completed'
              : 'Withdrawn',
    month: date(-30 * (i % 3)).slice(0, 7),
  }));
  const visits = subjects
    .filter((p) => ['Enrolled', 'Completed', 'Withdrawn'].includes(p.status))
    .flatMap((p, i) =>
      ['Baseline', 'Month 1', 'Month 3'].map((visit, j) => {
        const status =
          j === 0 || i % 4 === 0
            ? 'Completed'
            : (i + j) % 3 === 0
              ? 'Overdue'
              : 'Scheduled';
        return {
          id: p.id + '-V' + j,
          subject: p.id,
          site: p.site,
          visit,
          status,
          due: date(status === 'Scheduled' ? i + 3 : -i - 1),
          form:
            status === 'Completed'
              ? (i + j) % 4 === 0
                ? 'Attested'
                : 'Submitted'
              : 'Draft',
          sdv: status === 'Completed' && (i + j) % 3 === 0,
        };
      }),
    );
  const queries = subjects.slice(0, 7).map((p, i) => ({
    id: 'SIM-Q' + (i + 1),
    subject: p.id,
    site: p.site,
    status: i < 3 ? 'Open' : i < 5 ? 'Answered' : 'Closed',
    due: date(i < 2 ? -4 : 5),
    description: [
      'Confirm visit date',
      'Review missing source reference',
      'Resolve visit window discrepancy',
    ][i % 3],
  }));
  const invoices = [
    {
      id: 'SIM-INV01',
      site: sites[0],
      amount: 24000,
      paid: 10000,
      status: 'Approved',
      due: date(-7),
    },
    {
      id: 'SIM-INV02',
      site: sites[1],
      amount: 8000,
      paid: 0,
      status: 'Submitted',
      due: date(7),
    },
    {
      id: 'SIM-INV03',
      site: sites[1],
      amount: 6000,
      paid: 6000,
      status: 'Paid',
      due: date(-14),
    },
  ];
  const sample: Array<
    [DemoModule, string, string, DemoRole, string, DemoRole?, string?]
  > = [
    [
      'Safety',
      'Synthetic adverse event',
      'Open follow-up · non-serious sample',
      'Medical Monitor',
      'Review safety report',
      'PI',
      'Confirm follow-up',
    ],
    [
      'Safety',
      'Synthetic incident narrative',
      'Draft report awaiting investigator review',
      'PI',
      'Review narrative',
      'Medical Monitor',
      'Review safety report',
    ],
    [
      'Deviations & CAPA',
      'Visit outside window',
      'Root cause and corrective action awaiting review',
      'CRA',
      'Submit monitoring evidence',
      'QA',
      'Accept CAPA evidence',
    ],
    [
      'Deviations & CAPA',
      'Training gap',
      'Preventive action assigned',
      'QA',
      'Review corrective action',
    ],
    [
      'Regulatory & EC',
      'EC approval tracker',
      'SIM-EC-001 · evidence checklist',
      'PM',
      'Submit evidence',
      'QA',
      'Review evidence',
    ],
    [
      'Regulatory & EC',
      'Protocol amendment',
      'SIM-AM-02 · draft review',
      'QA',
      'Review amendment',
      'Sponsor',
      'Approve example amendment',
    ],
    [
      'Training',
      'Protocol training',
      'Site staff training checklist',
      'CRC',
      'Acknowledge training',
      'QA',
      'Review training record',
    ],
    [
      'Training',
      'Monitoring training',
      'Synthetic onboarding checklist',
      'CRA',
      'Confirm training',
    ],
    [
      'Milestones & tasks',
      'Site activation',
      'Site B readiness action',
      'PM',
      'Review milestone',
      'Sponsor',
      'Acknowledge milestone',
    ],
    [
      'Milestones & tasks',
      'Data cleaning milestone',
      'Open review items assigned',
      'DM',
      'Confirm cleaning progress',
      'PM',
      'Review milestone',
    ],
    [
      'Milestones & tasks',
      'Portfolio readiness',
      'Study setup review',
      'Platform Owner',
      'Review portfolio',
    ],
    [
      'eTMF & devices',
      'Investigator delegation log',
      'SIM-TMF-001 · version 1',
      'QA',
      'Review document',
    ],
    [
      'eTMF & devices',
      'Device IFU',
      'SIM-IFU-02 · version 2',
      'CRC',
      'Confirm receipt',
      'QA',
      'Review document',
    ],
    [
      'CRF & validation',
      'Baseline form definition',
      'SIM-CRF-01 · draft',
      'DM',
      'Submit definition',
      'QA',
      'Review validation evidence',
    ],
    [
      'CRF & validation',
      'Database lock readiness',
      'Review unresolved queries and SDV',
      'DM',
      'Review lock checklist',
      'QA',
      'Review readiness',
    ],
    [
      'Analysis & ePRO',
      'Patient reported outcome',
      'Fictional questionnaire · completion 3/5',
      'CRC',
      'Review response completeness',
    ],
    [
      'Analysis & ePRO',
      'Statistical analysis mapping',
      'Mock outcome summary · 12 records',
      'DM',
      'Review mapping',
      'Sponsor',
      'Acknowledge analysis',
    ],
    [
      'Analysis & ePRO',
      'Source evidence / OCR',
      'Sample evidence text awaiting review',
      'DM',
      'Review evidence',
      'QA',
      'Confirm review',
    ],
  ];
  const records = sample.map(
    ([module, title, detail, role, label, role2, label2], i): RecordRow => ({
      id: 'SIM-R' + String(i + 1).padStart(2, '0'),
      site: sites[i % 2],
      module,
      title,
      detail,
      status: 'Pending',
      next: {
        role,
        label,
        status: role2 ? 'Under review' : 'Reviewed',
        ...(role2 && label2
          ? { then: { role: role2, label: label2, status: 'Reviewed' } }
          : {}),
      },
    }),
  );
  return {
    version: 1,
    subjects,
    visits,
    queries,
    invoices,
    records,
    events: [
      {
        at: today + 'T09:00:00Z',
        role: 'CRA',
        action: 'Verify source',
        id: visits.find((v) => v.sdv)?.id || 'SIM',
        detail: 'Seeded synthetic history',
      },
      {
        at: today + 'T08:50:00Z',
        role: 'Finance',
        action: 'Match partial sample receipt',
        id: 'SIM-INV01',
        detail: 'INR 10000 matched in fictional ledger',
      },
      {
        at: today + 'T08:30:00Z',
        role: 'CRC',
        action: 'Submit synthetic CRF',
        id: visits[0].id,
        detail: 'Seeded synthetic history',
      },
      {
        at: today + 'T08:00:00Z',
        role: 'Fixture',
        action: 'Create fictional study data',
        id: 'SIM',
        detail: 'Two demonstration sites',
      },
    ],
  };
}
export function summarizeDemo(s: DemoState, today: string) {
  const sites = ['SIM-A', 'SIM-B'].map((id, i) => ({
    id,
    code: id,
    hospital: 'Fictional site ' + (i + 1),
    status: i ? 'Pending' : 'Active',
    target: 25,
  }));
  const enrolled = (p: Subject) =>
    ['Enrolled', 'Completed', 'Withdrawn'].includes(p.status);
  const siteStats = sites.map((x) => ({
    site_id: x.id,
    screened: s.subjects.filter((p) => p.site === x.id).length,
    enrolled: s.subjects.filter((p) => p.site === x.id && enrolled(p)).length,
    submitted: s.visits.filter((v) => v.site === x.id && v.form !== 'Draft')
      .length,
    verified: s.visits.filter(
      (v) => v.site === x.id && v.form === 'Attested' && v.sdv,
    ).length,
    sdv: s.visits.filter((v) => v.site === x.id && v.sdv && v.form !== 'Draft')
      .length,
    queries: s.queries.filter((q) => q.site === x.id && q.status !== 'Closed')
      .length,
  }));
  const stats = Object.fromEntries(
    ['screened', 'enrolled', 'submitted', 'verified', 'sdv', 'queries'].map(
      (k) => [
        k,
        siteStats.reduce((a, r) => a + (r[k as keyof typeof r] as number), 0),
      ],
    ),
  );
  const overdue = sites.map((x) => ({
    site_id: x.id,
    overdue: s.queries.filter(
      (q) => q.site === x.id && q.status !== 'Closed' && q.due < today,
    ).length,
  }));
  const months = [
      ...new Set(s.subjects.filter(enrolled).map((p) => p.month)),
    ].sort(),
    trend = months.map((month) => ({
      month,
      enrolled: s.subjects.filter((p) => enrolled(p) && p.month === month)
        .length,
    }));
  const finance = sites.map((x, i) => ({
    site_id: x.id,
    currency: 'INR',
    budget: i === 0 ? 30000 : 20000,
    invoiced: s.invoices
      .filter(
        (r) =>
          r.site === x.id && r.status !== 'Submitted' && r.status !== 'Checked',
      )
      .reduce((a, r) => a + r.amount, 0),
    paid: s.invoices
      .filter((r) => r.site === x.id)
      .reduce((a, r) => a + r.paid, 0),
  }));
  const data = {
    study: { id: 'SIM', code: 'SIM', target: 50 },
    sponsor: true,
    sites,
    stats,
    siteStats,
    overdue,
    trend,
    finance,
  };
  const details = {
    disposition: subjectStatuses.map((label) => ({
      label,
      values: [s.subjects.filter((p) => p.status === label).length],
    })),
    queries: queryStatuses.map((label) => ({
      label,
      values: [s.queries.filter((q) => q.status === label).length],
    })),
  };
  const visits = ['Baseline', 'Month 1', 'Month 3'].map((label) => ({
    label,
    values: ['Completed', 'Scheduled', 'Overdue'].map(
      (st) =>
        s.visits.filter((v) => v.visit === label && v.status === st).length,
    ),
  }));
  return { data, details, visits };
}
export type DemoAction = { id: string; action: string };
export function applyDemo(
  old: DemoState,
  role: DemoRole,
  { id, action }: DemoAction,
  at: string,
): DemoState {
  const s = structuredClone(old),
    p = s.subjects.find((r) => r.id === id),
    v = s.visits.find((r) => r.id === id),
    q = s.queries.find((r) => r.id === id),
    i = s.invoices.find((r) => r.id === id),
    r = s.records.find((r) => r.id === id);
  let ok = false;
  if (
    role === 'CRC' &&
    action === 'Screen fictional subject' &&
    ['SIM-A', 'SIM-B'].includes(id)
  ) {
    const code = 'SIM-P' + String(s.subjects.length + 1).padStart(3, '0');
    s.subjects.push({
      id: code,
      site: id,
      status: 'Screened',
      month: at.slice(0, 7),
    });
    ok = true;
    id = code;
  } else if (
    p &&
    role === 'PI' &&
    p.status === 'Screened' &&
    action === 'Enroll example'
  ) {
    p.status = 'Enrolled';
    p.month = at.slice(0, 7);
    const day = new Date(at);
    for (const [j, visit] of ['Baseline', 'Month 1', 'Month 3'].entries()) {
      const due = new Date(day);
      due.setUTCDate(due.getUTCDate() + [0, 30, 90][j]);
      s.visits.push({
        id: p.id + '-V' + j,
        subject: p.id,
        site: p.site,
        visit,
        status: 'Scheduled',
        due: due.toISOString().slice(0, 10),
        form: 'Draft',
        sdv: false,
      });
    }
    ok = true;
  } else if (v) {
    if (
      role === 'CRC' &&
      v.status !== 'Completed' &&
      action === 'Complete sample visit'
    ) {
      v.status = 'Completed';
      ok = true;
    }
    if (
      role === 'CRC' &&
      v.status === 'Completed' &&
      v.form === 'Draft' &&
      action === 'Submit sample CRF'
    ) {
      v.form = 'Submitted';
      ok = true;
    }
    if (
      role === 'PI' &&
      v.form === 'Submitted' &&
      action === 'Review sample CRF'
    ) {
      v.form = 'Attested';
      v.sdv = false;
      ok = true;
    }
    if (
      role === 'CRA' &&
      v.form !== 'Draft' &&
      !v.sdv &&
      action === 'Verify source'
    ) {
      v.sdv = true;
      ok = true;
    }
    if (
      ['CRA', 'DM'].includes(role) &&
      v.form !== 'Draft' &&
      action === 'Raise sample query' &&
      !s.queries.some(
        (q) =>
          q.subject === v.subject &&
          q.description === 'Review source confirmation for ' + v.visit &&
          q.status !== 'Closed',
      )
    ) {
      const due = new Date(at);
      due.setUTCDate(due.getUTCDate() + 7);
      s.queries.push({
        id: 'SIM-Q' + (s.queries.length + 1),
        subject: v.subject,
        site: v.site,
        status: 'Open',
        due: due.toISOString().slice(0, 10),
        description: 'Review source confirmation for ' + v.visit,
      });
      ok = true;
    }
  } else if (q) {
    if (
      role === 'CRC' &&
      q.status === 'Open' &&
      action === 'Answer sample query'
    ) {
      q.status = 'Answered';
      ok = true;
    }
    if (
      ['CRA', 'DM'].includes(role) &&
      q.status === 'Answered' &&
      action === 'Close sample query'
    ) {
      q.status = 'Closed';
      ok = true;
    }
  } else if (i) {
    if (
      role === 'Finance' &&
      i.status === 'Submitted' &&
      action === 'Check invoice'
    ) {
      i.status = 'Checked';
      ok = true;
    }
    if (
      role === 'Sponsor' &&
      i.status === 'Checked' &&
      action === 'Approve sample invoice'
    ) {
      i.status = 'Approved';
      ok = true;
    }
    if (
      role === 'Finance' &&
      i.status === 'Approved' &&
      i.paid < i.amount &&
      action === 'Match sample receipt'
    ) {
      i.paid = i.amount;
      i.status = 'Paid';
      ok = true;
    }
  } else if (r && r.next?.role === role && r.next.label === action) {
    r.status = r.next.status;
    r.next = r.next.then;
    ok = true;
  }
  if (!ok)
    throw Error(
      'This action is not available for the selected demo role or record state.',
    );
  s.events.unshift({ at, role, action, id, detail: 'Synthetic action only' });
  return s;
}
