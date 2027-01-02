import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze,
  parse,
  sample,
  header,
  interval,
  mapping,
  roc,
  survival,
} from '../src/lib/research37';
import { proportionSampleSize } from '../src/lib/advancedStudy';
const demo = parse(sample());
function close(a: number, b: number, e = 1e-9) {
  assert.ok(Math.abs(a - b) < e, a + ' vs ' + b);
}
test('Synthetic 120-row fixture agrees with independent SciPy calculations', () => {
  const { test: t, anova, regression, chi } = analyze(demo);
  close(t!.t, -2.278816324661645);
  close(t!.p, 0.024476356503233633);
  close(anova!.F, 13.918573147332584);
  close(anova!.p, 3.7791600759553954e-6, 1e-14);
  close(chi!.p, 0.851647581581511, 1e-6);
  assert.equal(regression!.n, 119);
  close(regression!.slope, 0.3698457627091814);
  close(regression!.r, 0.5380859737269674);
  close(roc(demo)!.auc, 0.7025709219858156);
  close(survival(demo).cox!.hr, 0.9184146044740944, 1e-7);
});
test('All equal markers have chance AUC and no usable threshold', () => {
  const tied = demo.map((r) => ({ ...r, marker: 0.1 }));
  assert.equal(roc(tied)?.auc, 0.5);
  assert.equal(roc(tied)?.best, null);
  assert.equal(analyze(tied).regression, null);
});
test('Risk set includes censoring at the event time', () => {
  const a = demo
    .slice(0, 3)
    .map((r, i) => ({
      ...r,
      arm: 'A',
      time: i === 2 ? 2 : 1,
      event: i === 1 ? 0 : 1,
    }));
  const s = survival(a);
  close(s.curves[0].points[2].y, 2 / 3);
  assert.equal(s.curves[0].s, 0);
  assert.equal(s.cox, null);
  assert.equal(roc(a.map((r) => ({ ...r, event: 0 }))), null);
});
test('Missing pairs stay out of ADTTE and event maps to censor flag', () => {
  const { dm, adsl, adtte } = mapping([
    { ...demo[0], time: null },
    { ...demo[1], event: 0 },
    { ...demo[2], event: 1 },
  ]);
  assert.equal(dm.length, 3);
  assert.equal(adsl[1].USUBJID, adtte[0].USUBJID);
  assert.deepEqual(
    adtte.map((r) => r.CNSR),
    [1, 0],
  );
});
test('Reject duplicate identifiers, formulas and invalid event codes', () => {
  const data = 'X,S1,A,20,F,1,2,3,1';
  for (const row of [data + '\n' + data, '=' + data, data + '5'])
    assert.throws(() => parse(header + '\n' + row));
});
test('Wilson and sample size calculator boundaries', () => {
  assert.equal(interval(2, 1), null);
  close(interval(0, 10)!.hi, 0.2775327998628892);
  assert.equal(proportionSampleSize(0.2, 0.2, 80, 0), null);
  assert.deepEqual(proportionSampleSize(0.3, 0.2, 80, 0.1), {
    perGroup: 294,
    adjusted: 327,
  });
});
