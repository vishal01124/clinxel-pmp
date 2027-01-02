import React, { useState } from 'react';
import {
  lead,
  personas,
  rehearsal,
  transition,
  usable,
  type Persona,
} from '../lib/trial38';
const now = () => new Date().toISOString();
const tabs = ['Participants', 'Supply', 'Review queue', 'Finance', 'Audit'];
const button =
  'rounded-lg border border-slate-300 bg-white text-blue-800 font-semibold px-3 py-2 text-sm';
const primary =
  'rounded-lg bg-blue-700 text-white font-semibold px-3 py-2 text-sm';
function Table({
  headers,
  rows,
}: {
  headers: string[];
  rows: React.ReactNode[][];
}) {
  return (
    <div className="overflow-auto rounded-xl border bg-white">
      <table className="w-full text-left text-sm whitespace-nowrap">
        <thead className="bg-slate-100 text-slate-600">
          <tr>
            {headers.map((h) => (
              <th className="p-3" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t">
              {r.map((v, j) => (
                <td key={j} className="p-3">
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="p-4">No matching events.</p>}
    </div>
  );
}
export default function Trial38({ close }: { close?: () => void }) {
  const [s, save] = useState(() => rehearsal(now())),
    [role, asRole] = useState<Persona>('CRC'),
    [tab, show] = useState(tabs[0]),
    [msg, say] = useState(''),
    [filter, search] = useState('');
  function change(r: Persona) {
    asRole(r);
    say('');
    search('');
    show(
      r === 'Auditor'
        ? 'Audit'
        : ['Finance', 'Sponsor'].includes(r)
          ? 'Finance'
          : ['CRC', 'PI', 'CRA'].includes(r)
            ? 'Participants'
            : 'Review queue',
    );
  }
  function step(a: keyof typeof lead, id: string) {
    if (role !== lead[a])
      return (
        <span className="text-slate-500">
          {lead[a]} · {a}
        </span>
      );
    return (
      <button
        className={primary}
        onClick={() => {
          try {
            save(transition(s, role, a, id, now()));
            say(id + ' · ' + a + ' completed');
          } catch (e) {
            say((e as Error).message);
          }
        }}
      >
        {a}
      </button>
    );
  }
  const available = s.stock.filter((k) => usable(k, s.day)),
    due = s.invoices.reduce((n, i) => n + i.amount - i.paid, 0);
  const events = s.events.filter((e) =>
    Object.values(e).join(' ').toLowerCase().includes(filter.toLowerCase()),
  );
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ simulation: true, events }, null, 2)], {
        type: 'application/json',
      }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SIM-38-events.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="min-h-screen bg-slate-50 p-6 text-slate-900">
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <div>
            <p className="font-semibold text-blue-700 text-sm">
              VILOKZENT　 /　 PRESENTATION　 /　 V3.8
            </p>
            <h1 className="text-3xl font-bold mt-2">
              Randomization &amp; supply
            </h1>
          </div>
          <label>
            Demo role　
            <select
              className={button}
              value={role}
              onChange={(e) => change(e.target.value as Persona)}
            >
              {personas.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          {role !== 'Auditor' && (
            <button
              className={button}
              onClick={() => {
                if (
                  window.confirm(
                    'Reset this fictional scenario and its history?',
                  )
                ) {
                  save(rehearsal(now()));
                  change('CRC');
                }
              }}
            >
              Reset demo
            </button>
          )}
          {close && (
            <button className={button} onClick={close}>
              Exit demo
            </button>
          )}
        </div>
        <p className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 p-3 text-sm">
          Synthetic only · Open-label rehearsal dated 2 Jan 2027 · No clinical
          use or real payments. Roles simulate handoffs. Leaving clears changes.
        </p>
        <div className="grid grid-cols-4 gap-3">
          {[
            ['Assigned', s.subjects.filter((p) => p.arm).length + ' / 8'],
            ['Usable kits', available.length],
            ['Open reviews', s.tasks.filter((t) => t.next).length],
            ['Unpaid incl. pending', '₹' + due.toLocaleString('en-IN')],
          ].map(([label, value]) => (
            <div key={label} className="bg-white p-4 rounded-xl border">
              <div className="text-sm text-slate-600">{label}</div>
              <strong className="text-2xl">{value}</strong>
            </div>
          ))}
        </div>
        <div className="flex gap-2 flex-wrap">
          {tabs.map((t) => (
            <button
              key={t}
              className={t === tab ? primary : button}
              onClick={() => {
                show(t);
                say('');
              }}
            >
              {t}
            </button>
          ))}
        </div>
        {msg && (
          <p role="status" className="text-blue-800">
            {msg}
          </p>
        )}
        {tab === 'Participants' && (
          <>
            <p>
              Start with SIM-002. Each site has one shuffled block of four with
              two slots per arm. Switch demo roles to complete each handoff.
            </p>
            <Table
              headers={[
                'Subject',
                'Site',
                'Consent',
                'Arm',
                'Kit',
                'Next step',
                'Visit review',
              ]}
              rows={s.subjects.map((p) => {
                const k = s.stock.find((x) => x.id === p.kit);
                return [
                  p.id,
                  p.site,
                  p.consent ? 'Yes' : 'Missing',
                  p.arm || '—',
                  p.kit || '—',
                  !p.consent
                    ? 'Blocked'
                    : !p.screened
                      ? step('Confirm screening', p.id)
                      : !p.eligible
                        ? step('Review eligibility', p.id)
                        : !p.arm
                          ? step('Assign demo arm', p.id)
                          : !k
                            ? step('Dispense kit', p.id)
                            : k.status === 'Issued'
                              ? step('Return kit', p.id)
                              : k.status === 'Returned'
                                ? step('Reconcile return', p.id)
                                : k.status,
                  p.verified
                    ? 'Verified'
                    : k
                      ? step('Verify visit', p.id)
                      : 'Awaiting issue',
                ];
              })}
            />
          </>
        )}
        {tab === 'Supply' && (
          <>
            <p>
              Earliest usable expiry first · Issue and return from Participants
              · Review stock at one kit or less.
            </p>
            <div className="flex gap-4">
              {['North', 'South'].flatMap((site) =>
                ['A', 'B'].map((a) => {
                  const n = available.filter(
                    (k) => k.site === site && k.arm === a,
                  ).length;
                  return (
                    <strong
                      key={site + a}
                      className={n <= 1 ? 'text-amber-700' : ''}
                    >
                      {site} / {a} · {n} {n <= 1 ? 'Low stock' : ''}
                    </strong>
                  );
                }),
              )}
            </div>
            <Table
              headers={['Kit', 'Site', 'Arm', 'Expiry', 'Status', 'Subject']}
              rows={s.stock.map((k) => [
                k.id,
                k.site,
                k.arm,
                k.expires,
                k.expires <= s.day
                  ? 'Expired'
                  : usable(k, s.day) && k.expires <= '2027-02-01'
                    ? 'Expires within 30 days'
                    : k.status,
                s.subjects.find((p) => p.kit === k.id)?.id || '—',
              ])}
            />
          </>
        )}
        {tab === 'Review queue' && (
          <Table
            headers={['Work item', 'Next step']}
            rows={s.tasks.map((t) => [
              t.id,
              t.next ? step(t.next, t.id) : 'Reviewed',
            ])}
          />
        )}
        {tab === 'Finance' && (
          <>
            <p>
              Budget ₹50,000 · Invoiced ₹38,000 · Matched ₹
              {(38000 - due).toLocaleString('en-IN')} · Unbilled ₹12,000.
              Matching applies the full simulated balance.
            </p>
            <Table
              headers={[
                'Invoice',
                'Site',
                'Due',
                'INR',
                'Matched',
                'Balance',
                'Status',
                'Next step',
              ]}
              rows={s.invoices.map((i) => [
                i.id,
                i.site,
                i.due,
                i.amount,
                i.paid,
                i.amount - i.paid,
                i.status +
                  (i.due < s.day && i.paid < i.amount ? ' · Overdue' : ''),
                i.status === 'Paid'
                  ? 'Settled'
                  : step(
                      i.status === 'Pending'
                        ? 'Check invoice'
                        : i.status === 'Checked'
                          ? 'Approve invoice'
                          : 'Match receipt',
                      i.id,
                    ),
              ])}
            />
          </>
        )}
        {tab === 'Audit' && (
          <>
            <div className="flex gap-4 items-center">
              <input
                aria-label="Filter events"
                placeholder="Role, ID or action"
                className="p-2 rounded-lg border"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
              <button className={button} onClick={download}>
                Export filtered JSON
              </button>
              Session history only · {events.length} events
            </div>
            <Table
              headers={['Session time (UTC)', 'Role', 'Action', 'Record']}
              rows={events.map((e) => [e.at, e.actor, e.action, e.target])}
            />
          </>
        )}
      </div>
    </div>
  );
}
