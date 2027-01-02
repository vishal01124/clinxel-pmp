import React, { useMemo, useRef, useState } from 'react';
import {
  analyze,
  arms,
  header,
  interval,
  mapping,
  parse,
  roc,
  sample,
  stats,
  survival,
  type Subject,
} from '../lib/research37';
import { proportionSampleSize } from '../lib/advancedStudy';
import { downloadChartWorkbook } from '../lib/operationalReport';
import { FlaskConical, Download } from 'lucide-react';

const btn = 'border rounded-lg px-3 py-2 text-sm font-semibold',
  primary = btn + ' bg-teal-700 text-white';
const box = 'rounded-xl border bg-white p-4 space-y-3';
const fmt = (v?: number) =>
  v != null && Number.isFinite(v) ? String(+v.toFixed(4)) : '—';
const pv = (v: number) => (v < 0.0001 ? '<0.0001' : fmt(v));
function save(name: string, content: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'DEMO-' + name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
type Row = Record<string, unknown>;
function Table({ data }: { data: Row[] }) {
  const keys = Object.keys(data[0] || {});
  return (
    <div className="overflow-auto max-h-72">
      <table className="text-left w-full text-sm">
        <thead className="bg-slate-50">
          <tr>
            {keys.map((k) => (
              <th key={k} className="p-2">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((r, i) => (
            <tr key={i} className="border-t">
              {keys.map((k) => (
                <td className="p-2" key={k}>
                  {String(r[k] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
type Point = { x: number; y: number };
function Chart({
  title,
  xlabel,
  lines,
  max = 1,
  forest,
}: {
  title: string;
  xlabel: string;
  lines: { label: string; points: Point[] }[];
  max?: number;
  forest?: { label: string; p: number; lo: number; hi: number }[];
}) {
  const ref = useRef<SVGSVGElement>(null);
  const width = 800,
    height = forest ? Math.max(220, forest.length * 32 + 115) : 390;
  const X = (x: number) => 145 + (610 * x) / (max || 1),
    Y = (y: number) => height - 55 - y * (height - 125);
  return (
    <div className={box}>
      <button
        className={btn}
        onClick={() =>
          save(
            title + '.svg',
            new XMLSerializer().serializeToString(ref.current!),
            'image/svg+xml',
          )
        }
      >
        Download SVG
      </button>
      <div className="max-h-96 overflow-auto">
        <svg
          ref={ref}
          role="img"
          aria-label={title}
          xmlns="http://www.w3.org/2000/svg"
          viewBox={'0 0 ' + width + ' ' + height}
          width={width}
          height={height}
          style={{ width: '100%', height: 'auto' }}
          fontFamily="Arial,sans-serif"
          fontSize="14"
          fill="#112848"
        >
          <rect width="100%" height="100%" fill="#fff" />
          <text x="14" y="25" fontSize="18" fontWeight="bold">
            {title} · Synthetic
          </text>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <path d={'M' + X(t) + ' 64 V' + Y(0)} stroke="#dce5ef" />
              <text x={X(t)} y={height - 31} textAnchor="middle">
                {fmt(t * max)}
              </text>
              {!forest && (
                <>
                  <path d={'M145 ' + Y(t) + ' H755'} stroke="#dce5ef" />
                  <text x="130" y={Y(t) + 4} textAnchor="end">
                    {t}
                  </text>
                </>
              )}
            </g>
          ))}
          <text x="450" y={height - 7} textAnchor="middle">
            {xlabel}
          </text>
          {forest
            ? forest.map((r, i) => (
                <g
                  key={r.label}
                  transform={'translate(0 ' + (75 + i * 32) + ')'}
                >
                  <text
                    x="8"
                    y="5"
                    fontSize={Math.min(13, 185 / r.label.length)}
                  >
                    {r.label}
                  </text>
                  <line
                    x1={X(r.lo)}
                    x2={X(r.hi)}
                    y1="0"
                    y2="0"
                    stroke="#0d9488"
                    strokeWidth="3"
                  />
                  <circle cx={X(r.p)} r="5" fill="#173aa2">
                    <title>
                      {r.label} · {fmt(r.p)} ({fmt(r.lo)}–{fmt(r.hi)})
                    </title>
                  </circle>
                </g>
              ))
            : lines.map(({ label, points }, i) => (
                <g key={label}>
                  <text
                    x={145 + i * 300}
                    y={49}
                    fill={i ? '#b45309' : '#0759bb'}
                  >
                    {label}
                  </text>
                  <polyline
                    fill="none"
                    stroke={i ? '#b45309' : '#0759bb'}
                    strokeWidth="3"
                    strokeDasharray={i ? '8 4' : undefined}
                    points={points.map((p) => X(p.x) + ',' + Y(p.y)).join(' ')}
                  />
                </g>
              ))}
        </svg>
      </div>
    </div>
  );
}
function Planning() {
  const [a, set] = useState(['25', '100', '30', '20', '10', '80']);
  const ci = a[0] && a[1] ? interval(+a[0], +a[1]) : null;
  const plan = a.slice(2).every(Boolean)
    ? proportionSampleSize(
        +a[2] / 100,
        +a[3] / 100,
        a[5] === '80' ? 80 : 90,
        +a[4] / 100,
      )
    : null;
  const factor =
    plan && +a[4] >= 0 && +a[4] < 80 && Number.isSafeInteger(plan.adjusted)
      ? plan
      : null;
  return (
    <div className={box}>
      <strong>95% Wilson interval · one proportion</strong>
      {[
        'Events',
        'Total',
        'Expected A (%)',
        'Expected B (%)',
        'Attrition (%)',
        'Power (%)',
      ].map((label, i) => (
        <React.Fragment key={label}>
          {i === 2 && (
            <>
              <p>
                {ci
                  ? fmt(ci.p) +
                    ' (95% CI ' +
                    fmt(ci.lo) +
                    '–' +
                    fmt(ci.hi) +
                    ')'
                  : 'Enter valid integer counts.'}
              </p>
              <h4 className="font-bold">
                Sample size · independent proportions, equal allocation,
                two-sided α = 0.05
              </h4>
            </>
          )}
          <label className="inline-block mr-3 text-xs">
            {label}
            {i === 5 ? (
              <select
                className={btn}
                value={a[i]}
                onChange={(e) =>
                  set(a.map((x, j) => (i === j ? e.target.value : x)))
                }
              >
                <option>80</option>
                <option>90</option>
              </select>
            ) : (
              <input
                className={btn + ' w-24'}
                type="number"
                value={a[i]}
                onChange={(e) =>
                  set(a.map((x, j) => (i === j ? e.target.value : x)))
                }
              />
            )}
          </label>
        </React.Fragment>
      ))}
      <p>
        {factor
          ? factor.perGroup +
            ' per arm before attrition · ' +
            factor.adjusted +
            ' adjusted per arm · ' +
            factor.adjusted * 2 +
            ' total'
          : 'Use distinct percentages between 0 and 100 and attrition below 80%.'}
      </p>
    </div>
  );
}
const tabs = [
  'Overview',
  'Tests',
  'ROC',
  'Survival',
  'Forest plot',
  'Quality',
  'CDISC',
  'Planning',
  'SAP & results',
];
const numeric = ['age', 'marker', 'score', 'time', 'event'] as const;
function Workbench() {
  const [data, load] = useState(() => parse(sample())),
    [input, edit] = useState(''),
    [error, warn] = useState(''),
    [tab, select] = useState(tabs[0]),
    [site, scope] = useState(''),
    [goal, choose] = useState(0);
  const sites = useMemo(
    () => Array.from(new Set(data.map((r) => r.site))).sort(),
    [data],
  );
  const result = useMemo(() => {
    const rows = site ? data.filter((r) => r.site === site) : data;
    const groups = arms.map((a) => rows.filter((r) => r.arm === a));
    const baseline = groups
      .filter((g) => g.length)
      .map((g) => {
        function cell(key: 'age' | 'score' | 'marker') {
          const s = stats(g.flatMap((r) => (r[key] === null ? [] : [r[key]!])));
          return s.n
            ? fmt(s.mean) + ' (' + fmt(Math.sqrt(s.variance)) + '), n=' + s.n
            : '—';
        }
        return {
          Arm: g[0].arm,
          N: g.length,
          'Age mean (SD)': cell('age'),
          'Marker mean (SD)': cell('marker'),
          'Score mean (SD)': cell('score'),
          'F / M / U': ['F', 'M', 'U']
            .map((x) => g.filter((r) => r.sex === x).length)
            .join(' / '),
        };
      });
    const outcome = groups
      .filter((g) => g.length)
      .map((g) => {
        const n = g.filter((r) => r.event !== null).length,
          e = g.filter((r) => r.event === 1).length,
          c = interval(e, n);
        return {
          Arm: g[0].arm,
          Events: e,
          Known: n,
          Missing: g.length - n,
          Proportion: fmt(c?.p),
          '95% Wilson CI': c ? fmt(c.lo) + '–' + fmt(c.hi) : '—',
        };
      });
    const quality = (site ? [site] : sites).map((s) => {
      const g = rows.filter((r) => r.site === s);
      return {
        Site: s,
        N: g.length,
        ...Object.fromEntries(
          numeric.map((k) => [k, g.filter((r) => r[k] === null).length]),
        ),
        Unpaired: g.filter((r) => (r.event === null) !== (r.time === null))
          .length,
      };
    });
    const forest = (site ? [site] : sites).flatMap((s) =>
      arms.flatMap((a) => {
        const g = rows.filter(
          (r) => r.site === s && r.arm === a && r.event !== null,
        );
        const c = interval(g.filter((r) => r.event).length, g.length);
        return c ? [{ label: s + ' / ' + a, ...c }] : [];
      }),
    );
    const { test: t, anova: f, regression: r, chi: c } = analyze(rows),
      curve = roc(rows),
      km = survival(rows),
      h = km.cox;
    const scoreN = rows.filter((r) => r.score !== null).length;
    const pairN = rows.filter(
      (r) => r.score !== null && r.marker !== null,
    ).length;
    const counts = [
      scoreN,
      rows.filter((r) => r.event !== null).length,
      scoreN,
      pairN,
      pairN,
      rows.filter((r) => r.marker !== null && r.event !== null).length,
      km.curves.reduce((n, c) => n + c.n, 0),
    ];
    const tests = [
      [
        'Welch t · score A − B',
        t
          ? 'Difference ' +
            fmt(t.difference) +
            ', t ' +
            fmt(t.t) +
            ', df ' +
            fmt(t.df)
          : 'Need ≥5 scores per arm and variation',
        t?.p,
      ],
      [
        'Pearson χ² · arm × event',
        c
          ? 'χ² ' +
            fmt(c.value) +
            ', n ' +
            c.n +
            (c.sparse ? ' · sparse cells, p withheld' : '')
          : 'Need both arms and outcomes',
        c && !c.sparse ? c.p : undefined,
      ],
      [
        'One-way ANOVA · score by site',
        f
          ? 'F(' + f.df1 + ', ' + f.df2 + ') ' + fmt(f.F)
          : 'Need multiple sites and within-site variation',
        f?.p,
      ],
      [
        'Pearson r · marker vs score',
        r ? 'r ' + fmt(r.r) + ', n ' + r.n : 'Need ≥3 varied pairs',
        r?.p,
      ],
      [
        'Linear regression · score on marker',
        r
          ? 'Intercept ' + fmt(r.intercept) + ', slope ' + fmt(r.slope)
          : 'Not estimable',
        r?.p,
      ],
      [
        'ROC · marker vs event',
        curve
          ? 'AUC ' + fmt(curve.auc) + ', n ' + (curve.pos + curve.neg)
          : 'Need cases and controls',
        undefined,
      ],
      [
        'Cox · B vs A',
        h
          ? 'HR ' + fmt(h.hr) + ' (95% CI ' + fmt(h.lo) + '–' + fmt(h.hi) + ')'
          : 'Insufficient events or unstable fit',
        h?.p,
      ],
    ].map(([Method, Result, p], i) => ({
      Included: counts[i],
      Excluded: rows.length - counts[i],
      Method,
      Result,
      p: typeof p === 'number' ? pv(p) : '—',
    }));
    return {
      rows,
      baseline,
      outcome,
      quality,
      forest,
      tests,
      curve,
      km,
      maps: mapping(rows),
    };
  }, [data, site, sites]);
  const { rows, baseline, outcome, quality, forest, tests, curve, km, maps } =
    result;
  const methods = [
    'Compare mean scores between arms',
    'Compare event proportions',
    'Compare mean scores across sites',
    'Measure linear association',
    'Model score from marker',
    'Assess marker discrimination',
    'Compare time to event',
  ];
  const summary =
    'Exploratory synthetic cohort · ' +
    (site || 'All sites') +
    ' · N=' +
    rows.length +
    '. Complete cases per method. No multiplicity adjustment.\n' +
    tests
      .map(
        (r) =>
          r.Method +
          ' (n=' +
          r.Included +
          '): ' +
          r.Result +
          (r.p === '—' ? '' : ', p ' + r.p),
      )
      .join('\n');
  const sap =
    'SAP DRAFT · Synthetic demonstration only\nObjective: ' +
    methods[goal] +
    '\nCandidate method: ' +
    tests[goal].Method +
    '\nPopulation: ' +
    (site || 'All sites') +
    ' · one row per subject. Arm A reference for Cox. Event 1 = observed, 0 = censored for survival.\nExclude missing inputs per method. Report excluded counts. Two-sided alpha 0.05 where applicable. Exploratory comparisons only. Review independence, distribution assumptions, censoring, proportional hazards, multiplicity, estimand and sensitivity analyses before approval.';
  function xlsx() {
    const sheets: [string, Row[]][] = [
      ['Baseline', baseline],
      ['Outcome', outcome],
      ['Tests', tests],
      ['Quality', quality],
      ['DM', maps.dm],
      ['ADSL', maps.adsl],
      ['ADTTE', maps.adtte],
    ];
    downloadChartWorkbook(
      'DEMO-analysis.xlsx',
      sheets
        .filter(([, r]) => r.length)
        .map(([name, r]) => ({ name, rows: r, columns: Object.keys(r[0]) })),
    );
  }
  return (
    <div className="space-y-4 mt-4 text-sm">
      <p className="rounded-lg bg-amber-50 text-amber-800 p-3">
        Synthetic training data only · No study records loaded. Changes stay in
        memory until you leave. Never paste identifiers or clinical records.
      </p>
      <div className="flex gap-2 flex-wrap items-center">
        <select
          aria-label="Analysis site"
          className={btn}
          value={site}
          onChange={(e) => scope(e.target.value)}
        >
          <option value="">All sites</option>
          {sites.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <strong className="mr-auto">{rows.length} subjects</strong>
        <button
          className={btn}
          onClick={() =>
            save(
              'cohort.csv',
              [
                header,
                ...rows.map((r) =>
                  header
                    .split(',')
                    .map((k) => r[k as keyof Subject] ?? '')
                    .join(','),
                ),
              ].join('\n'),
              'text/csv',
            )
          }
        >
          Cohort CSV
        </button>
        <button className={primary} onClick={xlsx}>
          <Download size={15} className="inline" /> Analysis Excel
        </button>
      </div>
      <details>
        <summary className="cursor-pointer font-semibold">
          Load synthetic CSV
        </summary>
        <p>
          Paste up to 3,000 unquoted rows. Use unique synthetic IDs and site
          codes, A/B arms, M/F/U sex, time in days, event 1 or 0. Leave missing
          numbers blank.
        </p>
        <code>{header}</code>
        <textarea
          aria-label="Synthetic CSV"
          maxLength={500000}
          className="border rounded-lg p-3 w-full font-mono text-xs"
          rows={5}
          value={input}
          onChange={(e) => edit(e.target.value)}
        />
        <button
          className={btn}
          onClick={() => {
            try {
              const parsed = parse(input);
              load(parsed);
              scope('');
              warn('');
              select('Overview');
              edit('');
            } catch (e) {
              warn((e as Error).message + ' Previous dataset retained.');
            }
          }}
        >
          Apply CSV
        </button>
        <button
          className={btn}
          onClick={() => {
            edit(sample());
            warn('');
          }}
        >
          Fill sample
        </button>
        {error && <p role="alert">{error}</p>}
      </details>
      <div className="flex flex-wrap gap-2">
        {tabs.map((k) => (
          <button
            aria-pressed={tab === k}
            key={k}
            className={tab === k ? primary : btn}
            onClick={() => select(k)}
          >
            {k}
          </button>
        ))}
      </div>
      {tab === 'Overview' && (
        <div className={box}>
          <h3 className="font-bold">Baseline characteristics</h3>
          <Table data={baseline} />
          <h3 className="font-bold">
            Observed events · unadjusted for follow-up
          </h3>
          <Table data={outcome} />
        </div>
      )}
      {tab === 'Tests' && (
        <div className={box}>
          <label>
            Analysis wizard{' '}
            <select
              className={btn}
              value={goal}
              onChange={(e) => choose(+e.target.value)}
            >
              {methods.map((m, i) => (
                <option value={i} key={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <p>
            Suggested method · {tests[goal].Method} · {tests[goal].Result}
          </p>
          <Table data={tests} />
          <p>
            Exploratory, complete cases per method. Check independence,
            residuals and equal variances for ANOVA. No multiple-testing
            correction. A dash indicates unavailable or inapplicable.
          </p>
        </div>
      )}
      {tab === 'ROC' &&
        (curve ? (
          <>
            <p>
              AUC {fmt(curve.auc)} · {curve.pos} cases / {curve.neg} controls.{' '}
              {curve.best
                ? 'Sample Youden cut-off ≥ ' +
                  curve.best.cut +
                  ' · sensitivity ' +
                  fmt(curve.best.y) +
                  ' · specificity ' +
                  fmt(1 - curve.best.x)
                : 'No positive Youden index.'}{' '}
              Higher markers predict events. No external validation.
            </p>
            <Chart
              title="ROC"
              xlabel="1 − specificity"
              lines={[
                { label: 'Sensitivity', points: curve.points },
                {
                  label: 'Chance',
                  points: [
                    { x: 0, y: 0 },
                    { x: 1, y: 1 },
                  ],
                },
              ]}
            />
          </>
        ) : (
          <p>{tests[5].Result}</p>
        ))}
      {tab === 'Survival' && (
        <>
          <p>
            {tests[6].Result} · Unadjusted Cox model, Breslow ties. Event 0
            indicates right censoring. Proportional hazards not tested.
          </p>
          {km.curves.some((c) => c.n > 0) && (
            <Chart
              title="Kaplan–Meier survival probability"
              xlabel="Time (days)"
              max={Math.max(
                1,
                ...km.curves.flatMap((c) => c.points.map((p) => p.x)),
              )}
              lines={km.curves.map((c, i) => ({
                label:
                  'Arm ' + arms[i] + ' · n=' + c.n + ' · events=' + c.events,
                points: c.n ? c.points : [],
              }))}
            />
          )}
        </>
      )}
      {tab === 'Forest plot' &&
        (forest.length ? (
          <Chart
            title="Event proportions by site and arm"
            xlabel="Observed proportion · 95% Wilson CI"
            lines={[]}
            forest={forest}
          />
        ) : (
          <p>No recorded outcomes.</p>
        ))}
      {tab === 'Quality' && (
        <div className={box}>
          <p>
            Missing values by site · darker cells indicate larger fractions.
            Unpaired counts rows with only one of time and event.
          </p>
          <div className="max-h-80 overflow-auto">
            <table className="w-full">
              <thead>
                <tr>
                  {Object.keys(quality[0]).map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {quality.map((r) => (
                  <tr key={r.Site}>
                    {Object.values(r).map((v, i) => (
                      <td
                        key={i}
                        className="text-center p-2"
                        style={
                          i > 1
                            ? {
                                backgroundColor:
                                  'rgba(245,120,30,' +
                                  (Number(v) / r.N) * 0.75 +
                                  ')',
                              }
                            : {}
                        }
                      >
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {tab === 'CDISC' && (
        <div className={box}>
          <p>
            Draft mappings only · no submission validation. ID → USUBJID, arm →
            ARM / TRT01P, time → AVAL, CNSR = 1 − event. ADTTE excludes
            incomplete time/event pairs. Full sheets in Analysis Excel.
          </p>
          {Object.entries(maps).map(([key, list]) => (
            <div key={key}>
              <strong>
                {key === 'dm' ? 'SDTM' : 'ADaM'} · {key.toUpperCase()} ·{' '}
                {list.length} rows (first 5 shown)
              </strong>
              <Table data={list.slice(0, 5)} />
            </div>
          ))}
        </div>
      )}
      {tab === 'Planning' && <Planning />}
      {tab === 'SAP & results' && (
        <div className={box}>
          <label>
            Primary objective{' '}
            <select
              className={btn}
              value={goal}
              onChange={(e) => choose(+e.target.value)}
            >
              {methods.map((m, i) => (
                <option value={i} key={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <p className="whitespace-pre-wrap">{sap}</p>
          <p className="whitespace-pre-wrap">{summary}</p>
          <button
            className={btn}
            onClick={() => save('SAP-results.txt', sap + '\n\n' + summary)}
          >
            Download drafts
          </button>
        </div>
      )}
    </div>
  );
}
export default function Research37() {
  return (
    <details className="rounded-2xl border bg-white shadow-sm p-5">
      <summary className="cursor-pointer font-bold text-lg">
        <FlaskConical className="inline mr-2 text-teal-700" />
        V3.7 · Biostatistics & CDISC lab
      </summary>
      <Workbench />
    </details>
  );
}
