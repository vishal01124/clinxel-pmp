import Operational40 from './Operational40';
import React, { useEffect, useState } from 'react';
import StudyDashboardCharts from './StudyDashboardCharts';
import {
  Building2,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  MessageSquareWarning,
  RefreshCw,
  Users,
  ArrowRight,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { summarize, followups } from '../lib/platformMetrics';
type Row = Record<string, any>;
const format = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('en-US');
const bar = (p: number | null) => Math.min(100, p ?? 0) + '%';
type Props = {
  onSnapshot:(data:Row|null)=>void;
  selected:string; select:(id:string)=>void;
  portfolio: Row;
  study?: Row | null;
  refresh: () => void;
  busy: boolean;
  open: (id: string, tab: string) => void;
  create?: () => void;
};
export default function PlatformMetrics({
  portfolio,onSnapshot,selected,select,
  study,
  refresh,
  busy,
  open,
  create,
}: Props) {

  const list: Row[] = portfolio.studies || [];
  const id =
    study?.study.id ||
    (list.some((s) => s.id === selected) ? selected : list[0]?.id);
  const [snapshot, set] = useState<Row | null>(null),
    [failed, fail] = useState(false);
  useEffect(() => {
    if (study || !id) return;
    let alive = true;
    fail(false);
    set(null);
    apiFetch<Row>(
      '/platform/studies/' + encodeURIComponent(id) + '?view=overview',
    )
      .then((r) => {
        if (alive && r.study?.id === id) set(r);
        else if (alive) fail(true);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, [study, id, portfolio]);
  const data = study || (snapshot?.study?.id === id ? snapshot : null);
  useEffect(()=>{if(!study)onSnapshot(data)},[data,study,onSnapshot]);
  return (
    <div className="space-y-4">
      {!study && (
        <div className="flex items-center gap-3 text-sm">
          <label className="font-semibold">
            Study snapshot{' '}
            <select
              className="ml-2 border bg-white rounded-lg p-2 max-w-md"
              value={id || ''}
              disabled={!id}
              onChange={(e) => select(e.target.value)}
            >
              {!id && <option value="">No assigned studies</option>}
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.title}
                </option>
              ))}
            </select>
          </label>
          {id && (
            <button
              className="text-teal-700 font-semibold"
              onClick={() => open(id, 'Overview')}
            >
              Open study →
            </button>
          )}
          {id && <button className="vz-toggle" onClick={()=>open(id,'Presentation data')}>Presentation data →</button>}
        </div>
      )}
      {data ? (
        <Cards
          key={id}
          data={data}
          refresh={refresh}
          busy={busy}
          go={(tab) => open(id, tab)}
          create={create}
        />
      ) : id ? (
        <p role="status">
          {failed
            ? 'Overview unavailable. Use Refresh to retry.'
            : 'Loading study overview…'}
        </p>
      ) : (
        <p>No study data available for this account.</p>
      )}
    </div>
  );
}
function Cards({
  data,
  refresh,
  busy,
  go,
  create,
}: {
  data: Row;
  refresh: () => void;
  busy: boolean;
  go: (tab: string) => void;
  create?: () => void;
}) {
  const [detail, show] = useState(''),
    [tasks, save] = useState<Row[] | null>(null),
    [error, setError] = useState(false);
  const [today, date] = useState(() => new Date().toISOString().slice(0, 10));
  useEffect(() => {
    const timer = setInterval(
      () => date(new Date().toISOString().slice(0, 10)),
      60000,
    );
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let live = true;
    save(null);
    setError(false);
    async function fetchTasks() {
      const rows: Row[] = [];
      for (let page = 1; live; page++) {
        const r = await apiFetch<Row>(
          '/platform/studies/' +
            encodeURIComponent(data.study.id) +
            '/operations?kind=ctms&category=task&limit=100&page=' +
            page,
        );
        if (!live) return;
        if (!Array.isArray(r.rows) || !Number.isSafeInteger(r.total))
          throw Error();
        rows.push(...r.rows);
        if (
          rows.length === r.total &&
          new Set(rows.map((x) => x.id)).size === rows.length
        ) {
          save(rows);
          return;
        }
        if (!r.rows.length || rows.length >= r.total || page >= 50)
          throw Error();
      }
    }
    fetchTasks().catch(() => {
      if (live) setError(true);
    });
    return () => {
      live = false;
    };
  }, [data]);
  const {
    sites,
    siteStats,
    restricted,
    target,
    enrolled,
    submitted,
    sdv,
    progress,
    verification,
    active,
    pending,
    queries,
    late,
  } = summarize(data);
  const clinical =
    !data.sponsor &&
    data.grants?.some((g: Row) =>
      ['CRC', 'PI', 'CRA', 'DM', 'QA', 'Medical Monitor'].includes(g.role),
    );
  const visits = tasks ? followups(tasks, today) : null;
  const upcoming = visits?.filter((t) => !t.late),
    past = visits?.filter((t) => t.late);
  const items = [
    ['Active sites', active, Building2],
    ['Open queries', queries, MessageSquareWarning],
    ['Overdue queries', late, CalendarClock],
    ['Upcoming follow-ups', upcoming?.length, CalendarDays],
  ] as const;
  function toggle(name: string) {
    show(name === detail ? '' : name);
  }
  const schedule =
    detail === 'Upcoming follow-ups' || detail === 'Overdue visits';
  const dates = detail === 'Overdue visits' ? past : upcoming;
  return (
    <>
      <div className="vz-panels">
        <button className="vz-recruit" onClick={() => toggle('Recruitment')}>
          {enrolled!==null&&<span className="vz-people" aria-hidden="true" />}
          <span className="vz-count">
            <b>{restricted ? 'Site recruitment' : 'Recruitment progress'}</b>
            <span>
              <strong>{format(enrolled)}</strong> /{' '}
              {target ? format(target) : '—'}
            </span>
            <span className="vz-track">
              <span style={{ width: bar(progress) }} />
            </span>
            <span>
              {progress === null
                ? 'No target available'
                : progress + '% of ' + (restricted ? 'site ' : '') + 'target'}
            </span>
          </span>
        </button>
        <section className="vz-ready">
          <h3>Site readiness</h3>
          <div>
            <button onClick={() => toggle('SDV completion')}>
              <span
                className="vz-ring"
                style={{
                  background:
                    'conic-gradient(var(--accent) ' +
                    bar(verification) +
                    ',var(--track) 0)',
                }}
              >
                <b>{verification === null ? '—' : verification + '%'}</b>
              </span>
              <span>
                <b>SDV completion</b>
                {format(sdv)} of {format(submitted)} submitted forms verified
              </span>
            </button>
            <button onClick={() => toggle('Site activation')}>
              <b>Site activation</b>
              <strong>
                {format(active)} / {active === null ? '—' : sites.length}
              </strong>
              {active === null ? '—' : pending} pending approval
            </button>
          </div>
          <button className="vz-due" onClick={() => toggle('Overdue visits')}>
            <CalendarClock size={16} />
            {format(past?.length)} overdue visits · CTMS
            <ChevronRight size={16} />
          </button>
        </section>
      </div>
      <div className="flex items-center flex-wrap gap-3">
        <div className="mr-auto">
          <h2 className="text-2xl font-bold">Site overview</h2>
          <p className="text-sm text-slate-500">
            {data.study.code} · {restricted ? 'Assigned sites' : 'Study'} ·{' '}
            {data.study.title}
          </p>
        </div>
        <button className="vz-toggle" disabled={busy} onClick={refresh}>
          <RefreshCw size={15} />
          Refresh
        </button>
        <button className="vz-toggle" onClick={()=>go('Presentation data')}>Presentation data →</button>
        <button
          className="vz-registry"
          onClick={() => go(clinical ? 'EDC' : 'Sites & access')}
        >
          <Users size={16} />
          {clinical ? 'Patient registry' : 'Sites & access'}
          <ArrowRight size={16} />
        </button>
      </div>
      <div className="vz-strip">
        {items.map(([label, value, Icon]) => (
          <button
            key={label}
            onClick={() => toggle(label)}
            aria-expanded={detail === label}
          >
            <span className="rounded-full p-2 bg-blue-50 text-blue-700">
              <Icon size={20} />
            </span>
            <span>
              {label}
              <strong>{format(value)}</strong>
            </span>
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm">
          Follow-up counts unavailable. Refresh to retry.
        </p>
      )}
      <Operational40 key={data.study.id} study={data} go={go}/>
      {detail && (
        <section className="bg-white border rounded-xl p-4 space-y-3 text-sm">
          <div className="flex justify-between">
            <h3 className="font-bold">{detail}</h3>
            <button onClick={() => show('')}>Close</button>
          </div>
          {schedule ? (
            <>
              <p>
                Open CTMS tasks with a FOLLOWUP: reference and due date. Today
                and later are upcoming (UTC). Approving a task removes it from
                this list.
              </p>
              {dates?.length ? (
                dates.map((v) => (
                  <div key={v.id}>
                    {v.date} ·{' '}
                    {sites.find((s) => s.id === v.site)?.code || 'Study'} ·{' '}
                    {v.title}
                  </div>
                ))
              ) : (
                <p>{dates ? 'No matching tasks.' : 'Schedule unavailable.'}</p>
              )}
              {create && (
                <button className="vz-toggle" onClick={create}>
                  Schedule follow-up
                </button>
              )}
              <button className="vz-toggle" onClick={() => go('CTMS')}>
                Open CTMS →
              </button>
            </>
          ) : (
            <>
              <div className="overflow-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr>
                      {[
                        'Site',
                        'Status',
                        'Enrolled',
                        'Target',
                        'SDV / submitted',
                        'Queries',
                        'Overdue queries',
                      ].map((k) => (
                        <th className="p-2" key={k}>
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sites.map((s) => {
                      const r = siteStats.find((x) => x.site_id === s.id),
                        d = data.overdue?.find((x: Row) => x.site_id === s.id);
                      return (
                        <tr className="border-t" key={s.id}>
                          {[
                            s.code,
                            s.status,
                            r?.enrolled ?? 0,
                            s.target ?? '—',
                            (r?.sdv ?? 0) + ' / ' + (r?.submitted ?? 0),
                            r?.queries ?? 0,
                            d?.overdue ?? 0,
                          ].map((v, i) => (
                            <td key={i} className="p-2">
                              {v}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {clinical && (
                <button className="vz-toggle" onClick={() => go('Monitoring')}>
                  Open monitoring →
                </button>
              )}
            </>
          )}
        </section>
      )}
      <StudyDashboardCharts data={data} tasks={tasks} today={today} go={go}/>
    </>
  );
}
