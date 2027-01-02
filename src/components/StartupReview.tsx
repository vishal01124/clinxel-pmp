import React, { useEffect, useState } from 'react';
import { countExpiry, expiryStates, filterExpiry, type ExpiryState } from '../lib/documentExpiry';
import {
  startupRows,
  filterDocuments,
  type DocumentRow,
} from '../lib/startupReview';
type Entry = {
  id: string;
  title: string;
  site_id: string | null;
  status: string;
  kind: string;
  due_date: string | null;
};
type Site = { id: string; site_code: string; hospital_name: string };
const input = 'rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white';
export function StartupReview<T extends Entry>({
  records,
  rules,
  sites,
  open,
}: {
  records: T[];
  rules: Record<string, unknown>;
  sites: Site[];
  open: (r: T) => void;
}) {
  const [scope, select] = useState('all'),
    [selected, choose] = useState(''),
    [lateOnly, toggle] = useState(false);
  const rows = startupRows(
    records,
    rules,
    scope,
    new Date().toISOString().slice(0, 10),
  );
  if (!rows.length) return null;
  const active = rows.find((r) => r.kind === selected) ?? rows[0];
  const visible = lateOnly ? active.late : active.rows;
  return (
    <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
      <div className="flex justify-between items-center gap-3">
        <h2 className="font-bold text-lg">Study startup · V3.3</h2>
        <select
          className={input}
          aria-label="Startup scope"
          value={scope}
          onChange={(e) => {
            select(e.target.value);
            toggle(false);
          }}
        >
          <option value="all">All visible records</option>
          <option value="study">Study-wide only</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.site_code} · {s.hospital_name}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-slate-500">
        Includes all visible records in each category. Site filters exclude
        study-wide records. Counts do not confirm site activation.
      </p>
      <div className="grid grid-cols-4 gap-3">
        {rows.map((r) => (
          <button
            key={r.kind}
            aria-pressed={r === active}
            className={
              'rounded-xl p-3 border text-left text-xs ' +
              (r === active
                ? 'bg-teal-50 border-teal-600'
                : 'bg-slate-50 border-slate-200')
            }
            onClick={() => {
              choose(r.kind);
              toggle(false);
            }}
          >
            <strong>{r.label}</strong>
            <span className="block my-2 text-sm">
              {r.rows.length
                ? r.approved.length + ' / ' + r.rows.length + ' approved'
                : 'No visible record'}
            </span>
            {r.late.length > 0 && (
              <span className="text-amber-700">{r.late.length} overdue · </span>
            )}
            {r.next ? 'Next due ' + r.next : ''}
          </button>
        ))}
      </div>
      <details key={scope + active.kind}>
        <summary className="cursor-pointer text-sm font-semibold">
          Review {active.label.toLowerCase()} ({active.rows.length})
        </summary>
        <label className="block text-xs py-3">
          <input
            type="checkbox"
            checked={lateOnly}
            onChange={(e) => toggle(e.target.checked)}
          />{' '}
          Overdue only · UTC
        </label>
        <div className="max-h-64 overflow-auto divide-y">
          {!visible.length && <p className="text-sm">No matching records.</p>}
          {visible.map((r) => (
            <button
              className="w-full text-left flex gap-3 justify-between py-3 text-sm"
              key={r.id}
              onClick={() => open(r)}
            >
              <span>
                {r.title} ·{' '}
                {r.site_id
                  ? sites.find((s) => s.id === r.site_id)?.site_code || 'Site'
                  : 'Study-wide'}
              </span>
              <span>
                {r.status} · {r.due_date?.slice(0, 10) || 'No due date'} →
              </span>
            </button>
          ))}
        </div>
      </details>
    </section>
  );
}
export function DocumentBrowser<T extends DocumentRow>({
  docs,
  children,
}: {
  docs: T[];
  children: (rows: T[], review: {today: string; horizon: number}) => React.ReactNode;
}) {
  const [q, search] = useState(''),
    [scope, setScope] = useState(''),
    [status, setStatus] = useState(''),
    [missing, setMissing] = useState(false),
    [site, setSite] = useState(''),
    [expiry,setExpiry] = useState<ExpiryState | ''>(''),
    [horizon,setHorizon] = useState(30),
    [today,setToday] = useState(() => new Date().toISOString().slice(0,10));
  useEffect(() => {const timer = window.setInterval(() => setToday(new Date().toISOString().slice(0,10)),60_000);return () => window.clearInterval(timer)},[]);
  const values = (k: 'scope' | 'verification_status') =>
    Array.from(new Set(docs.map((d) => d[k]).filter((v): v is string => !!v)))
      .sort()
      .map((v) => <option key={v}>{v}</option>);
  const siteValues = Array.from(new Set(docs.map(d=>d.site_id).filter((v):v is string=>!!v))).sort();
  const baseRows = filterDocuments(docs, q, scope, status, missing).filter(d=>!site || (site==='study-wide'?!d.site_id:d.site_id===site));
  const counts = countExpiry(baseRows,today,horizon);
  const rows = filterExpiry(baseRows,expiry,today,horizon);
  return (
    <>
      <section className="rounded-xl p-4 border bg-white space-y-3">
        <div className="flex gap-3 flex-wrap">
          <input
            type="search"
            aria-label="Find documents"
            className={input + ' flex-1'}
            placeholder="Title, category, file name or version"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="Document scope"
            className={input}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="">All scopes</option>
            {values('scope')}
          </select>
          <select
            aria-label="Verification status"
            className={input}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            {values('verification_status')}
          </select>
          <select aria-label="Document site" className={input} value={site} onChange={e=>setSite(e.target.value)}>
            <option value="">All visible sites</option>
            {docs.some(d=>!d.site_id)&&<option value="study-wide">No site reference</option>}
            {siteValues.map(v=><option key={v} value={v}>{v}</option>)}
          </select>
          <button
            className={input}
            onClick={() => {
              search('');
              setScope('');
              setStatus('');
              setMissing(false);
              setSite('');
              setExpiry('');
              setHorizon(30);
            }}
          >
            Clear filters
          </button>
        </div>
        <div className="border-t pt-3 space-y-3">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <div><h3 className="font-bold text-sm">Document expiry review</h3><p className="text-xs text-slate-500">Calendar date: {today} (UTC) · visible matching records only</p></div>
            <label className="text-sm">Warning window <select aria-label="Expiry warning window" className={input} value={horizon} onChange={e=>setHorizon(Number(e.target.value))}>{[7,30,60,90].map(n=><option key={n} value={n}>{n} days</option>)}</select></label>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2">
            {expiryStates.map(state=><button type="button" key={state} aria-pressed={expiry===state} onClick={()=>setExpiry(v=>v===state?'':state)} className={'rounded-lg border p-3 text-left '+(expiry===state?'ring-2 ring-teal-500 border-teal-500':'border-slate-200')+' '+(state==='Expired'?'text-rose-700':state==='Due today'||state==='Expiring soon'?'text-amber-700':'text-slate-600')}><span className="block text-xs">{state}</span><span className="block text-xl font-bold">{counts[state]}</span></button>)}
          </div>
          <label className="text-sm">Expiry status <select aria-label="Expiry status" className={input} value={expiry} onChange={e=>setExpiry(e.target.value as ExpiryState|'')}><option value="">All expiry statuses</option>{expiryStates.map(s=><option key={s}>{s}</option>)}</select></label>
          <p className="text-xs text-slate-500">Not recorded is not expired. This is an on-screen review alert, not a scheduled notification or authorization to activate a site.</p>
        </div>
        <div className="flex justify-between text-sm">
          <label>
            <input
              type="checkbox"
              checked={missing}
              onChange={(e) => setMissing(e.target.checked)}
            />{' '}
            Missing version only
          </label>
          <span role="status">
            {rows.length} of {docs.length} visible documents
          </span>
        </div>
      </section>
      {rows.length ? (
        children(rows,{today,horizon})
      ) : (
        <p className="text-sm">
          {docs.length
            ? 'No documents match these filters.'
            : 'No visible documents.'}
        </p>
      )}
    </>
  );
}
