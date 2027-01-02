import { ibeta, welch } from './advancedStudy';
export const header = 'id,site,arm,age,sex,marker,score,time,event';
export type Subject = {
  id: string;
  site: string;
  arm: string;
  age: number | null;
  sex: string;
  marker: number | null;
  score: number | null;
  time: number | null;
  event: number | null;
};
export function parse(text: string) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/);
  if (lines.shift()?.trim() !== header || !lines.length || lines.length > 3000)
    throw Error('Use the exact template and 1–3000 rows.');
  const ids = new Set<string>();
  return lines.map((line, i) => {
    const cells = line.split(',').map((x) => x.trim());
    const [id, site, arm, a, sex, m, s, t, e] = cells;
    const fail = (): never => {
      throw Error(
        'Check row ' +
          (i + 2) +
          ' for invalid values, extra fields or duplicate ID.',
      );
    };
    if (
      cells.length !== 9 ||
      ![id, site].every((x) => /^[a-z0-9][a-z0-9_-]{0,29}$/i.test(x)) ||
      ids.has(id) ||
      !['A', 'B'].includes(arm) ||
      !['M', 'F', 'U'].includes(sex)
    )
      fail();
    ids.add(id);
    function num(x: string, min = -1e8, max = 1e8) {
      if (!x) return null;
      if (!/^-?\d+(\.\d+)?$/.test(x) || +x < min || +x > max) fail();
      return +x;
    }
    const event = num(e, 0, 1);
    if (event !== null && event !== 0 && event !== 1) fail();
    return {
      id,
      site,
      arm,
      age: num(a, 0, 130),
      sex,
      marker: num(m),
      score: num(s),
      time: num(t, 0),
      event,
    };
  });
}
export function sample() {
  let seed = 123;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return [
    header,
    ...Array.from({ length: 120 }, (_, i) => {
      const arm = i % 2,
        marker = Math.floor(random() * 80),
        site = i % 3;
      return [
        'D' + (100 + i),
        'S' + (site + 1),
        arm ? 'B' : 'A',
        30 + Math.floor(random() * 50),
        random() < 0.5 ? 'M' : 'F',
        i === 2 ? '' : marker,
        Math.round(10 + marker * 0.4 + random() * 40 + site * 5 + arm * 4),
        1 + Math.floor(random() * 90),
        +(random() < 0.2 + marker * 0.007 - arm * 0.1),
      ].join(',');
    }),
  ].join('\n');
}
const sum = (x: number[]) => x.reduce((s, n) => s + n, 0);
const sq = (x: number) => x * x;
export function stats(x: number[]) {
  const n = x.length,
    mean = n ? x[0] + sum(x.map((v) => v - x[0])) / n : NaN,
    ss = sum(x.map((v) => sq(v - mean)));
  return { n, mean, ss, variance: n > 1 ? ss / (n - 1) : NaN };
}
export const arms = ['A', 'B'];
export function analyze(rows: Subject[]) {
  const groups = arms.map((a) => rows.filter((r) => r.arm === a));
  const scores = (g: Subject[]) =>
    g.flatMap((r) => (r.score === null ? [] : [r.score]));
  const test = welch(
    groups.map((g, i) => ({ ...stats(scores(g)), category: arms[i] })),
  );
  const sites = new Map<string, number[]>();
  for (const r of rows)
    if (r.score !== null) {
      if (!sites.has(r.site)) sites.set(r.site, []);
      sites.get(r.site)!.push(r.score);
    }
  const strata = Array.from(sites.values(), stats),
    all = stats(scores(rows)),
    df1 = strata.length - 1,
    df2 = all.n - strata.length;
  const within = sum(strata.map((g) => g.ss)),
    between = sum(strata.map((g) => g.n * sq(g.mean - all.mean)));
  const F =
    df1 > 0 && df2 > 0 && within > 0 ? between / df1 / (within / df2) : NaN;
  const anova = Number.isFinite(F)
    ? { F, p: ibeta(df2 / (df2 + df1 * F), df2 / 2, df1 / 2), df1, df2 }
    : null;
  const pairs = rows.filter((r) => r.marker !== null && r.score !== null),
    x = stats(pairs.map((r) => r.marker!)),
    y = stats(scores(pairs));
  const cov = sum(pairs.map((r) => (r.marker! - x.mean) * (r.score! - y.mean)));
  const corr = Math.max(-1, Math.min(1, cov / Math.sqrt(x.ss * y.ss))),
    slope = cov / x.ss;
  const regression =
    x.n > 2 && x.ss > 0 && y.ss > 0
      ? {
          n: x.n,
          r: corr,
          slope,
          intercept: y.mean - slope * x.mean,
          p: ibeta(1 - corr * corr, (x.n - 2) / 2, 0.5),
        }
      : null;
  const [[a, b], [c, d]] = groups.map((g) =>
    [1, 0].map((v) => g.filter((r) => r.event === v).length),
  );
  const n = a + b + c + d,
    chi = (n * sq(a * d - b * c)) / ((a + b) * (c + d) * (a + c) * (b + d));
  const sparse = Math.min(a + b, c + d) * Math.min(a + c, b + d) < 5 * n;
  return {
    test,
    anova,
    regression,
    chi: Number.isFinite(chi)
      ? { value: chi, n, sparse, p: normalP(Math.sqrt(chi)) }
      : null,
  };
}
// Two-sided normal tail via the Abramowitz and Stegun 7.1.26 erf approximation.
function normalP(z: number) {
  const x = Math.abs(z) / Math.SQRT2,
    t = 1 / (1 + 0.3275911 * x);
  return z === 0
    ? 1
    : t *
        (0.254829592 +
          t *
            (-0.284496736 +
              t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
        Math.exp(-x * x);
}
export function roc(rows: Subject[]) {
  const set = rows
    .filter((r) => r.marker !== null && r.event !== null)
    .sort((a, b) => b.marker! - a.marker!);
  const pos = sum(set.map((r) => r.event!)),
    neg = set.length - pos;
  if (!pos || !neg) return null;
  let tp = 0,
    fp = 0,
    auc = 0;
  const points = [{ x: 0, y: 0, cut: Infinity }];
  set.forEach((r, i) => {
    if (r.event) tp++;
    else fp++;
    if (set[i + 1]?.marker === r.marker) return;
    const prev = points[points.length - 1],
      x = fp / neg,
      y = tp / pos;
    auc += ((x - prev.x) * (y + prev.y)) / 2;
    points.push({ x, y, cut: r.marker! });
  });
  const best = points
    .slice(1)
    .reduce((a, b) => (a.y - a.x >= b.y - b.x ? a : b));
  return { points, auc, pos, neg, best: best.y > best.x ? best : null };
}
export function survival(rows: Subject[]) {
  const set = rows
    .filter((r) => r.time !== null && r.event !== null)
    .sort((a, b) => a.time! - b.time!);
  const risk = arms.map((a) => set.filter((r) => r.arm === a).length);
  const curves = risk.map((n) => ({
    n,
    events: 0,
    s: 1,
    points: [{ x: 0, y: 1 }],
  }));
  const ties: { a: number; b: number; d: number; db: number }[] = [];
  for (let i = 0; i < set.length;) {
    const x = set[i].time!,
      exit = [0, 0],
      events = [0, 0];
    while (i < set.length && set[i].time === x) {
      const r = set[i++],
        k = r.arm === 'A' ? 0 : 1;
      exit[k]++;
      events[k] += r.event!;
    }
    if (events[0] + events[1])
      ties.push({
        a: risk[0],
        b: risk[1],
        d: events[0] + events[1],
        db: events[1],
      });
    curves.forEach((c, j) => {
      if (!exit[j]) return;
      c.points.push({ x, y: c.s });
      c.s *= 1 - events[j] / risk[j];
      c.events += events[j];
      c.points.push({ x, y: c.s });
      risk[j] -= exit[j];
    });
  }
  // Binary arm covariate, A as reference, Breslow tied event times.
  let beta = 0;
  if (curves.every((c) => c.events > 0))
    for (let k = 0; k < 50; k++) {
      let u = 0,
        info = 0;
      for (const { a, b, d, db } of ties) {
        const p = (b * Math.exp(beta)) / (a + b * Math.exp(beta));
        u += db - d * p;
        info += d * p * (1 - p);
      }
      if (info < 1e-7 || Math.abs(beta) > 18) break;
      if (Math.abs(u / info) < 1e-9) {
        const se = 1 / Math.sqrt(info);
        return {
          curves,
          cox: {
            hr: Math.exp(beta),
            lo: Math.exp(beta - 1.96 * se),
            hi: Math.exp(beta + 1.96 * se),
            p: normalP(beta / se),
          },
        };
      }
      beta += Math.max(-2, Math.min(2, u / info));
    }
  return { curves, cox: null };
}
export function interval(events: number, n: number) {
  if (
    !Number.isSafeInteger(events) ||
    !Number.isSafeInteger(n) ||
    n <= 0 ||
    events < 0 ||
    events > n
  )
    return null;
  const p = events / n,
    z = 1.95996398454,
    h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)),
    m = p + (z * z) / (2 * n),
    d = 1 + (z * z) / n;
  return { p, lo: Math.max(0, (m - h) / d), hi: Math.min(1, (m + h) / d) };
}
export function mapping(rows: Subject[]) {
  const dm = rows.map((r) => ({
    STUDYID: 'DEMO',
    DOMAIN: 'DM',
    USUBJID: 'DEMO-' + r.id,
    SUBJID: r.id,
    SITEID: r.site,
    AGE: r.age ?? '',
    AGEU: r.age === null ? '' : 'YEARS',
    SEX: r.sex,
    ARMCD: r.arm,
    ARM: 'Arm ' + r.arm,
  }));
  const adsl = dm.map(({ STUDYID, USUBJID, SITEID, AGE, SEX, ARM }) => ({
    STUDYID,
    USUBJID,
    SITEID,
    AGE,
    SEX,
    TRT01P: ARM,
  }));
  const adtte = rows.flatMap((r, i) =>
    r.time === null || r.event === null
      ? []
      : [
          {
            STUDYID: 'DEMO',
            USUBJID: dm[i].USUBJID,
            PARAMCD: 'TTE',
            PARAM: 'Time to demo event (days)',
            AVAL: r.time,
            CNSR: 1 - r.event,
          },
        ],
  );
  return { dm, adsl, adtte };
}
