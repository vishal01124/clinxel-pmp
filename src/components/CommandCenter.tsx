import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  Bell,
  CalendarDays,
  SlidersHorizontal,
  Plus,
  ChevronLeft,
  ChevronRight,
  X,
  CheckSquare,
  ClipboardList,
  MessagesSquare,
  AlertTriangle,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  Trash2,
  CalendarClock,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { ROLE_NAV, ROLE_LABEL } from '../lib/workspace';
import type { NavSection, NavFilter } from '../types';
import './command.css';

type Row = Record<string, any>;
type Task = { id: string; title: string; date: string; done: boolean };
type Entry = { id: string; title: string; date?: string; open: () => void; tag?: string };
type Props = {
  scope: string;
  role: string;
  home: boolean;
  revision: unknown;
  modules: Entry[];
  navigate?: (section: NavSection, filter?: NavFilter) => void;
  study?: Row | null;
  portfolio?: Row;
  studyId?: string;
  operator?: boolean;
  openStudy?: (id: string) => void;
};
const day = (d = new Date()) => d.toISOString().slice(0, 10);
function shift(date: string, n: number) {
  const d = new Date(date + 'T00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return day(d);
}
const pretty = (s: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  new Date(s + 'T00:00Z').toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
function load<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
const widgets = ['My tasks', 'Calendar', 'Priorities'];
type Prefs = { order: string[]; hidden: string[]; wide: string[] };
const defaults: Prefs = { order: ['Priorities', 'My tasks', 'Calendar'], hidden: [], wide: ['Priorities'] };
const toggle = (list: string[], item: string) =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
const code = (r: Row) => r.participant_id || r.screening_id || r.subject_code || r.site_code || '';
const dateOf = (value: unknown) => {
  const d = String(value || '').slice(0, 10);
  return /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) ? d : '';
};

export function CommandCenter({
  scope,
  role,
  home,
  revision,
  modules,
  navigate,
  study,
  portfolio,
  studyId,
  operator,
  openStudy,
}: Props) {
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null),
    [side, setSide] = useState<HTMLElement | null>(null);
  const [panel, setPanel] = useState(''),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState('All');
  const [today, setToday] = useState(day()),
    [selected, select] = useState(today),
    [month, setMonth] = useState(false);
  const [refresh, reload] = useState(0),
    [records, setRecords] = useState<Row>({}),
    [fail, setFail] = useState<string[]>([]),
    [busy, setBusy] = useState(true);
  const prefix = 'vz3:' + scope + ':';
  const [tasks, setTasks] = useState<Task[]>(() => load(prefix + 'tasks', []));
  const [prefs, setPrefs] = useState<Prefs>(() => load(prefix + 'layout', defaults));
  const [seen, setSeen] = useState<string[]>([]),
    [warning, warn] = useState('');
  const [title, setTitle] = useState(''),
    [due, setDue] = useState(today),
    [priority, setPriority] = useState(''),
    [result, setResult] = useState<Entry[]>([]);
  const dialog = useRef<HTMLDialogElement>(null),
    drag = useRef('');
  function save(key: string, value: unknown) {
    try {
      localStorage.setItem(prefix + key, JSON.stringify(value));
      warn('');
    } catch {
      warn('Browser storage unavailable. Changes are temporary.');
    }
  }
  function update(list: Task[]) {
    setTasks(list);
    save('tasks', list);
  }
  function configure(p: Prefs) {
    setPrefs(p);
    save('layout', p);
  }
  function show(name: string) {
    setSearch('');
    setPanel(name);
  }
  function list(name: string, entries: Entry[]) {
    setPriority(name);
    setResult(entries);
    show('Details');
  }
  const allowed = (s: NavSection) => !!navigate && (ROLE_NAV[role] || []).includes(s);
  const go = (s: NavSection, f?: NavFilter) => () => navigate?.(s, f);
  useEffect(() => {
    setToolbar(document.getElementById('vz-tools'));
    setSide(document.getElementById('vz-shortcuts'));
    function key(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open],[aria-modal=true]')
      ) {
        e.preventDefault();
        show('Search');
      }
    }
    document.addEventListener('keydown', key);
    const timer = setInterval(() => setToday(day()), 30000);
    return () => {
      clearInterval(timer);
      document.removeEventListener('keydown', key);
    };
  }, []);
  useEffect(() => {
    if (panel) {
      if (!dialog.current?.open) dialog.current?.showModal();
      dialog.current?.querySelector('input')?.focus();
    } else dialog.current?.close();
  }, [panel]);
  useEffect(() => {
    let alive = true;
    setBusy(true);
    setFail([]);
    setRecords({});
    const sources: Record<string, string> = {};
    if (allowed('followups')) sources.visits = '/api/followups?visitGroup=all';
    if (allowed('queries')) sources.queries = '/api/queries';
    if (allowed('management')) sources.operations = '/api/management';
    if (allowed('monitoring')) sources.monitoring = '/api/monitoring';
    if (allowed('patients')) sources.patients = '/api/participants';
    if (studyId && study && modules.some((m) => m.title === 'EDC')) {
      sources.subjects = '/platform/studies/' + studyId + '/subjects';
      sources.issues = '/platform/studies/' + studyId + '/queries';
    }
    Promise.all(
      Object.entries(sources).map(async ([name, path]) => {
        try {
          let data:any;
          if(name==='subjects'||name==='issues'){
            const rows:Row[]=[];
            for(let page=1;alive&&page<=50;page++){
              const part=await apiFetch<any>(path+'?page='+page+'&limit=100');
              if(!Array.isArray(part.rows)||!Number.isSafeInteger(part.total)||part.total<0)throw Error();
              rows.push(...part.rows);
              if(rows.length===part.total&&new Set(rows.map(r=>r.id)).size===rows.length){data={rows};break}
              if(!part.rows.length||rows.length>=part.total)throw Error();
            }
            if(!alive)return;
            if(!data)throw Error('Search scope exceeds the loaded-record limit.');
          }else data=await apiFetch<any>(path);
          if (name === 'operations') data = data.records;
          if (name === 'monitoring') data = data.pendingSdv;
          if (name === 'subjects' || name === 'issues') data = data.rows;
          if (!Array.isArray(data)) throw Error();
          const rows = data.map((r: Row) => ({
            id: r.id,
            code: code(r) || r.code || r.subject_code,
            screen: r.screening_id,
            site: r.site_code,
            visit: r.visit_number,
            status: r.visit_status || r.status,
            date: dateOf(r.target_date || r.due_date),
            end: dateOf(r.window_close_date),
            completion: r.edc_completion_pct,
            sdv: r.sdv_status,
            title: r.title,
            assigned: r.canReview || r.canSubmit || (r.payload?.assigneeRole === role && r.status !== 'Approved'),
          }));
          if (alive) setRecords((prev) => ({ ...prev, [name]: rows }));
        } catch {
          if (alive) setFail((x) => [...x, name]);
        }
      }),
    ).finally(() => {
      if (alive) setBusy(false);
    });
    return () => {
      alive = false;
    };
  }, [role, revision, refresh, home, studyId, today]);
  const source = (k: string): Row[] => records[k] || [];
  const visit = (v: Row): Entry => ({
    id: 'v' + v.id,
    title: [v.code, v.visit].filter(Boolean).join(' · '),
    date: v.date,
    tag: 'Visit',
    open: go('followups', { visitId: v.id, allVisits: true }),
  });
  const visits = source('visits').filter((r) => !['Completed', 'Missed', 'Cancelled'].includes(r.status));
  const appointments = visits.map(visit);
  const crfs = visits
    .filter(
      (r) =>
        r.completion != null &&
        Number(r.completion) < 100 &&
        (r.status === 'In Progress' || Number(r.completion) > 0 || (r.date && r.date <= today)),
    )
    .map((v) => ({ ...visit(v), date: v.end, title: 'Complete EDC · ' + visit(v).title }));
  const query = (r: Row): Entry => ({
    id: 'q' + r.id,
    title: 'Query ' + r.id + ' · ' + r.code,
    date: r.date,
    open: go('queries', { search: String(r.id) }),
    tag: r.status,
  });
  const queries = source('queries').filter((r) => !['Closed', 'Cancelled'].includes(r.status));
  const openQueries = queries
    .filter((r) => ['Open', 'Assigned', 'Pending Site Response', 'Reopened'].includes(r.status))
    .map(query);
  const review = queries
    .filter((r) => r.status === 'Answered' && ['Data Manager', 'Clinical Research Associate'].includes(role))
    .map(query);
  const ops = source('operations')
    .filter((r) => r.assigned)
    .map((r) => ({
      id: 'op' + r.id,
      title: r.title || 'Study operation',
      date: r.date,
      open: go('management'),
      tag: 'Operations',
    }));
  const sdv = source('monitoring')
    .filter((r) => r.sdv !== 'Verified')
    .map((r) => ({
      id: 'sdv' + r.id,
      title: 'Verify · ' + r.code + ' · ' + r.visit,
      open: go('monitoring', { status: 'SDV pending' }),
    }));
  const screening = source('patients')
    .filter(
      (r) =>
        ['Screened', 'Eligible'].includes(r.status) &&
        r.screen &&
        r.code === r.screen &&
        ['Clinical Research Coordinator', 'Principal Investigator'].includes(role),
    )
    .map((r) => ({
      id: 's' + r.id,
      title: 'Review screening · ' + r.screen,
      open: go('patients', { participantId: r.id, tab: 'Screening' }),
    }));
  const patients = source('patients').map((r) => ({
    id: 'p' + r.id,
    title: 'Patient · ' + [...new Set([r.code, r.screen, r.site])].filter(Boolean).join(' · '),
    open: go('patients', { participantId: r.id }),
  }));
  const own = tasks
    .filter((t) => !t.done)
    .map((t) => ({
      ...t,
      open: () => {
        setFilter('All');
        show('My tasks');
      },
      tag: 'Personal',
    }));
  const multi: Entry[] = (portfolio?.studies || []).map((s: Row) => ({
    id: 'study' + s.id,
    title: s.code + ' · ' + s.title,
    tag: s.status,
    open: () => openStudy?.(s.id),
  }));
  const edc = modules.find((m) => m.title === 'EDC');
  const issues = source('issues')
    .filter((r) => r.status !== 'Closed')
    .map((r) => ({
      id: 'issue' + r.id,
      title: 'Query · ' + r.code + ' · ' + r.id,
      date: r.date,
      open: () => edc?.open(),
    }));
  const summary: Entry[] = [];
  if (study?.subscription?.effective_state && study.subscription.effective_state !== 'Active')
    summary.push({
      id: 'subscription',
      title: 'Subscription · ' + study.subscription.effective_state,
      open: () => modules.find((m) => m.title === 'Overview')?.open(),
    });
  if (study?.stats?.queries > 0 && !edc)
    summary.push({
      id: 'backlog',
      title: study?.stats.queries + ' pending queries',
      open: () => modules.find((m) => m.title === 'Overview')?.open(),
    });
  const missed = visits
    .filter((v) => v.end && v.end < today)
    .map((v) => ({ ...visit(v), date: v.end, title: 'Visit window closed · ' + visit(v).title }));
  const missedIds = new Set(missed.map((m) => m.id));
  const work: Entry[] = [
    ...ops,
    ...screening,
    ...review,
    ...openQueries,
    ...sdv,
    ...issues,
    ...summary,
    ...crfs.filter((c) => !missedIds.has(c.id)),
    ...missed,
  ];
  const agenda = [...appointments, ...own, ...ops, ...openQueries, ...issues].filter((e) => e.date);
  const byDate = (a: Entry, b: Entry) => (a.date || '9999').localeCompare(b.date || '9999');
  const pending = [...work, ...own].sort(byDate);
  const late = pending.filter((x) => x.date && x.date < today);
  const workIds = new Set(work.map((m) => m.id));
  const alerts = [...pending, ...appointments.filter((x) => x.date === today && !workIds.has(x.id))].sort(byDate);
  const unread = alerts.filter((x) => !seen.includes(x.id));
  const lookup: Entry[] = [
    ...modules,
    ...patients,
    ...source('visits').map(visit),
    ...source('queries').map(query),
    ...ops,
    ...own,
    ...(studyId ? [] : multi),
    ...issues,
    ...source('subjects').map((s) => ({
      id: 'sub' + s.id,
      title: 'Subject · ' + s.code,
      open: () => edc?.open(),
    })),
  ];
  const matches = lookup.filter((x) =>
    (x.title + ' ' + x.id + ' ' + (x.date || '')).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const dayVisits = appointments.filter((x) => x.date === today);
  const stats: [string, Entry[], typeof CalendarDays, boolean][] = [];
  if (allowed('followups'))
    stats.push(
      ['Visits today', dayVisits, CalendarDays, !records.visits],
      ['Pending CRFs', crfs, ClipboardList, !records.visits],
    );
  else if (!navigate && !studyId) stats.push(['Studies', multi, ClipboardList, !portfolio]);
  else if (navigate) stats.push(['My operations', ops, ClipboardList, !!navigate && !records.operations]);
  if (allowed('queries')) stats.push(['Open queries', openQueries, MessagesSquare, !records.queries]);
  if (allowed('monitoring')) stats.splice(1, 0, ['Pending SDV', sdv, CheckSquare, !records.monitoring]);
  if (studyId && edc) stats.push(['Query preview', issues, MessagesSquare, !records.issues]);
  if (!navigate || !allowed('queries')) stats.push(['Personal tasks', own, CheckSquare, false]);
  stats.push(['Overdue', late, AlertTriangle, busy || !!fail.length]);
  function open(x: Entry) {
    setPanel('');
    x.open();
  }
  function rows(items: Entry[], limit = items.length) {
    return items.length ? (
      items.slice(0, limit).map((x) => {
        const personal = tasks.find((t) => t.id === x.id);
        return (
          <div key={x.id} className="cc-row">
            {personal && (
              <input
                aria-label={'Complete ' + x.title}
                type="checkbox"
                checked={personal.done}
                onChange={() => update(tasks.map((t) => (t.id === x.id ? { ...t, done: !t.done } : t)))}
              />
            )}
            <button
              onClick={() => {
                setSeen((s) => [...s, x.id]);
                open(x);
              }}
              disabled={!!personal && panel === 'My tasks'}
            >
              <span>
                {panel === 'Notifications' && !seen.includes(x.id) && <strong>Unread · </strong>}
                {x.title}
              </span>
              {x.date ? (
                <small
                  className={personal?.done ? '' : x.date < today ? 'cc-red' : x.date === today ? 'cc-blue' : ''}
                >
                  {personal?.done
                    ? 'Done'
                    : x.date < today
                      ? 'Overdue · ' + pretty(x.date)
                      : x.date === today
                        ? 'Today'
                        : pretty(x.date)}
                </small>
              ) : (
                <small>{x.tag || 'Open'}</small>
              )}
              <ChevronRight size={15} />
            </button>
            {personal && panel === 'My tasks' && (
              <button
                aria-label={'Delete ' + x.title}
                onClick={() => {
                  if (confirm('Delete this personal task?')) update(tasks.filter((t) => t.id !== x.id));
                }}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        );
      })
    ) : (
      <p className="cc-empty">
        {busy ? 'Loading…' : fail.length ? 'No items from available sources.' : 'No items to show.'}
      </p>
    );
  }
  const taskList =
    filter === 'Done'
      ? tasks.filter((t) => t.done).map((t) => ({ ...t, open: () => {} }))
      : filter === 'Today'
        ? pending.filter((x) => x.date === today)
        : filter === 'Overdue'
          ? late
          : pending;
  function tasksView(full = false) {
    return (
      <>
        <div className="cc-line">
          <h3>My tasks</h3>
          {full ? (
            <button onClick={() => show('New task')}>+ New task</button>
          ) : (
            <button onClick={() => show('My tasks')}>View all →</button>
          )}
        </div>
        <div className="cc-tabs">
          {['All', 'Overdue', 'Today', 'Done'].map((k) => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {k}
            </button>
          ))}
        </div>
        {rows(taskList, full ? taskList.length : 4)}
      </>
    );
  }
  const first = month ? selected.slice(0, 7) + '-01' : selected;
  const start = shift(first, -new Date(first).getUTCDay());
  function step(n: number) {
    if (!month) select(shift(selected, n * 7));
    else {
      const d = new Date(first);
      d.setUTCMonth(d.getUTCMonth() + n);
      select(day(d));
    }
  }
  function calendar(full = false) {
    const events = agenda.filter((x) => x.date === selected);
    return (
      <>
        <div className="cc-line">
          <h3>{allowed('followups') ? 'Visit calendar' : 'Calendar'}</h3>
          <button onClick={() => select(today)}>Today</button>
          <button onClick={() => setMonth(!month)}>{month ? 'Week' : 'Month'}</button>
        </div>
        <div className="cc-line">
          <button aria-label="Previous" onClick={() => step(-1)}>
            <ChevronLeft size={17} />
          </button>
          <b>{pretty(selected, { day: 'numeric', month: 'long', year: 'numeric' })} · UTC</b>
          <button aria-label="Next" onClick={() => step(1)}>
            <ChevronRight size={17} />
          </button>
        </div>
        <div className="cc-days">
          {Array.from({ length: month ? 42 : 7 }, (_, i) => {
            const d = shift(start, i);
            return (
              <button
                key={d}
                aria-label={d}
                aria-pressed={d === selected}
                className={agenda.some((x) => x.date === d) ? 'cc-event' : ''}
                onClick={() => select(d)}
              >
                {i < 7 && <small>{'SMTWTFS'[i]}</small>}
                {Number(d.slice(-2))}
              </button>
            );
          })}
        </div>
        {rows(events, full ? events.length : 3)}
        {!full && events.length > 3 && (
          <button onClick={() => show('Calendar')}>All {events.length} items →</button>
        )}
      </>
    );
  }
  function move(item: string, to: number) {
    if (to < 0 || to >= widgets.length) return;
    const order = prefs.order.filter((w) => w !== item);
    order.splice(to, 0, item);
    configure({ ...prefs, order });
  }
  const tools = (
    <div className="cc-tools">
      <button onClick={() => show('Search')}>
        <Search size={17} /> Search <kbd>Ctrl K</kbd>
      </button>
      <button aria-label="Notifications" onClick={() => show('Notifications')}>
        <Bell size={18} />
        {unread.length > 0 && <b>{unread.length}</b>}
      </button>
    </div>
  );
  const shortcuts = (
    <>
      <button onClick={() => show('My tasks')}>
        <CheckSquare size={16} /> My tasks
      </button>
      <button onClick={() => show('Calendar')}>
        <CalendarDays size={16} /> Calendar
      </button>
    </>
  );
  return (
    <div className="cc-root">
      {toolbar ? createPortal(tools, toolbar) : tools}
      {side && createPortal(shortcuts, side)}
      {home && (
        <>
          <div className="cc-title">
            <h2>
              Command Center <small>V3.0</small>
            </h2>
            <span>{operator ? 'Platform Owner' : ROLE_LABEL[role] || role}</span>
            <button aria-label="Refresh command center" disabled={busy} onClick={() => reload((x) => x + 1)}>
              <RefreshCw size={16} />
            </button>
            <button onClick={() => show('Customize')}>
              <SlidersHorizontal size={16} /> Customize
            </button>
            <button className="cc-primary" onClick={() => show('New task')}>
              <Plus size={16} /> New task
            </button>
          </div>
          {fail.length > 0 && (
            <p role="alert">
              Partial results · Unavailable: {fail.join(', ')}.{' '}
              <button onClick={() => reload((x) => x + 1)}>Retry</button>
            </p>
          )}
          {warning && <p role="alert">{warning}</p>}
          <div className="cc-grid">
            {prefs.order
              .filter((w) => !prefs.hidden.includes(w))
              .map((w) => (
                <section className={prefs.wide.includes(w) ? 'cc-wide' : ''} key={w}>
                  {w === 'My tasks' ? (
                    tasksView()
                  ) : w === 'Calendar' ? (
                    calendar()
                  ) : (
                    <div className="cc-stats">
                      {stats.map(([name, items, Icon, missing]) => (
                        <button key={name} disabled={missing} onClick={() => list(name, items)}>
                          <Icon />
                          <span>
                            {name}
                            <strong>{missing ? '—' : items.length}</strong>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              ))}
          </div>
        </>
      )}
      <dialog
        ref={dialog}
        className="cc-dialog"
        aria-label={panel}
        onCancel={() => setPanel('')}
        onClick={(e) => {
          if (e.target === dialog.current) setPanel('');
        }}
      >
        <div className="cc-content">
          <div className="cc-line">
            <h2>{panel === 'Details' ? priority : panel}</h2>
            <button aria-label="Close" onClick={() => setPanel('')}>
              <X />
            </button>
          </div>
          {panel === 'Search' && (
            <>
              <input
                type="search"
                placeholder="Search authorized records and modules"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <p>{matches.length} results · first 50 shown</p>
              {rows(matches, 50)}
            </>
          )}
          {panel === 'Notifications' && (
            <>
              <button onClick={() => setSeen(alerts.map((a) => a.id))}>Mark all read</button>
              <p>
                {unread.length} unread · {alerts.length} total
              </p>
              {rows([...unread, ...alerts.filter((x) => seen.includes(x.id))])}
            </>
          )}
          {panel === 'Details' && (
            <>
              {priority === 'Pending CRFs' && (
                <p>
                  Visits with incomplete EDC that have started or reached their target date. One item per visit.
                </p>
              )}
              {rows(result)}
            </>
          )}
          {panel === 'Calendar' && calendar(true)}
          {panel === 'My tasks' && tasksView(true)}
          {panel === 'New task' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!title.trim()) return;
                update([...tasks, { title: title.trim(), id: crypto.randomUUID(), date: due, done: false }]);
                setTitle('');
                setDue(today);
                setFilter('All');
                show('My tasks');
              }}
            >
              <p>Personal reminder on this browser only. Do not enter patient or confidential information.</p>
              <label>
                Task
                <input required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label>
                Due date (UTC)
                <input type="date" required value={due} onChange={(e) => setDue(e.target.value)} />
              </label>
              <button className="cc-primary">Save task</button>
            </form>
          )}
          {panel === 'Customize' && (
            <>
              <p>Drag to reorder or use the arrows. Saved on this browser.</p>
              {prefs.order.map((w, i) => (
                <div
                  className="cc-line"
                  key={w}
                  draggable
                  onDragStart={() => (drag.current = w)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (drag.current) move(drag.current, i);
                  }}
                  onDragEnd={() => (drag.current = '')}
                >
                  <label>
                    <input
                      type="checkbox"
                      checked={!prefs.hidden.includes(w)}
                      onChange={() => configure({ ...prefs, hidden: toggle(prefs.hidden, w) })}
                    />{' '}
                    {w}
                  </label>
                  <button onClick={() => configure({ ...prefs, wide: toggle(prefs.wide, w) })}>
                    {prefs.wide.includes(w) ? 'Half width' : 'Full width'}
                  </button>
                  <button aria-label={'Move ' + w + ' up'} disabled={!i} onClick={() => move(w, i - 1)}>
                    <ArrowUp size={16} />
                  </button>
                  <button aria-label={'Move ' + w + ' down'} disabled={i === 2} onClick={() => move(w, i + 1)}>
                    <ArrowDown size={16} />
                  </button>
                </div>
              ))}
              <button onClick={() => configure(defaults)}>Reset layout</button>
            </>
          )}
          {studyId && edc && (
            <p>Study preview includes the first 25 subjects and queries. Open EDC for the full lists.</p>
          )}
          {fail.length > 0 && <p>Unavailable: {fail.join(', ')}</p>}
        </div>
      </dialog>
    </div>
  );
}
