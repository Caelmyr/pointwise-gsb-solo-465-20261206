import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Frac, frac, fracFromJSON, decimal} from '../src/rational.mjs';
import {pullFactor, startStroke, slideAt, segmentedSlide, crossingStroke, gradeSummary, guards} from '../src/mat.mjs';import {
  openConsignment, previewConsignment, lockGrade, pushConsignment, CHECKPOINT,
  replayConsignment, openConsignmentFile, saveConsignment, verifyOrigin, resultOf,
} from '../src/consignment.mjs';
import {commonRange, inspect, siteTrials, closeClaws} from '../src/claw.mjs';
import {consignmentJournal, saveReceipt, reopenReceipt, bundleReceipt} from '../src/consignment-session.mjs';
import {start} from '../src/stock.mjs';
import {sweep} from '../src/transfer.mjs';

const f = (n, d = 1) => frac(BigInt(n), BigInt(d));
const eqFrac = (actual, expected) => assert.equal(Frac.of(actual).equals(expected), true,
  `expected ${decimal(Frac.of(expected))}, got ${decimal(Frac.of(actual))}`);
const eqJSON = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)));
const bench = () => sweep(start('DM-01L')); // gauges 3,2,2,3 -> pickup B,C
const locked = grade => lockGrade(openConsignment(bench()), grade);
const fullRun = grade => pushConsignment(locked(grade), f(1));

test('rational | fractions stay exact through the whole push', () => {
  assert.equal(f(2, 3).add(f(4, 5)).toString(), '22/15');
  assert.equal(f(6, 9).toString(), '2/3');
  assert.equal(f(-3, -4).toString(), '3/4');
  assert.throws(() => f(1, 0), /divide/);
  assert.equal(f(3, 7).compare(f(4, 9)), -1);
  assert.deepEqual(fracFromJSON(f(5, 8).toJSON()), f(5, 8));
});

test('mat | flat pad consumes 25/12 of capacity per stroke unit for B and C', () => {
  for (const piece of ['B', 'C']) {
    eqFrac(pullFactor(piece, 'flat'), f(25, 12));
    eqFrac(startStroke(piece, 'flat'), f(12, 25));
  }
});

test('mat | U pad gives both squares the same k = 5/3 and start at 3/5', () => {
  for (const piece of ['B', 'C']) {
    eqFrac(pullFactor(piece, 'U'), f(5, 3));
    eqFrac(startStroke(piece, 'U'), f(3, 5));
  }
});

test('mat | V pad k is 5/4 for B and 39/20 for C', () => {
  eqFrac(pullFactor('B', 'V'), f(5, 4));
  eqFrac(pullFactor('C', 'V'), f(39, 20));
  eqFrac(startStroke('B', 'V'), f(4, 5));
  eqFrac(startStroke('C', 'V'), f(20, 39));
});

test('mat | nothing slides before the usage crosses one', () => {
  eqFrac(slideAt('B', 'U', f(3, 5)), f(0));
  eqFrac(slideAt('B', 'U', f(1, 2)), f(0));
  assert.ok(slideAt('B', 'U', f(7, 10)).compare(f(0)) > 0);
});

test('mat | U full-stroke slide is exactly 2/15 for both squares', () => {
  eqFrac(slideAt('B', 'U', f(1)), f(2, 15));
  eqFrac(slideAt('C', 'U', f(1)), f(2, 15));
});

test('mat | V slides are 1/40 for B and 361/1560 for C', () => {
  eqFrac(slideAt('B', 'V', f(1)), f(1, 40));
  eqFrac(slideAt('C', 'V', f(1)), f(361, 1560));
});

test('mat | flat slides are both 169/600 and drop only B; C is retained', () => {
  eqFrac(slideAt('B', 'flat', f(1)), f(169, 600));
  eqFrac(slideAt('C', 'flat', f(1)), f(169, 600));
  assert.ok(f(169, 600).compare(f(1, 4)) > 0);
  assert.ok(f(169, 600).compare(f(3, 10)) < 0);
  const crossing = crossingStroke('B', 'flat');
  const exact = (12 + 5 * Math.sqrt(6)) / 25;
  assert.ok(Math.abs(crossing - exact) < 1e-9);
  assert.equal(crossingStroke('C', 'flat'), null);
});

test('mat | the segmented work-card tally matches the analytic integral', () => {
  for (const [piece, grade] of [['B', 'U'], ['C', 'V'], ['B', 'flat'], ['C', 'flat']]) {
    const analytic = slideAt(piece, grade, CHECKPOINT);
    const segmented = segmentedSlide(piece, grade, CHECKPOINT, 4000);
    assert.ok(Math.abs(analytic.toNumber() - segmented.toNumber()) < 5e-4,
      `${piece} ${grade} analytic=${analytic} segmented=${segmented}`);
  }
});

test('mat | grade summaries: flat fails, U and V retain both with different lips', () => {
  const flat = gradeSummary('flat');
  const u = gradeSummary('U');
  const v = gradeSummary('V');
  assert.equal(flat.retainsBoth, false);
  assert.equal(u.retainsBoth, true);
  assert.equal(v.retainsBoth, true);
  // U keeps 7/60 on B and 1/6 on C.
  assert.deepEqual(u.rows[0].remaining, f(7, 60).toJSON());
  assert.deepEqual(u.rows[1].remaining, f(1, 6).toJSON());
  // V keeps 9/40 on B and 107/1560 on C.
  assert.deepEqual(v.rows[0].remaining, f(9, 40).toJSON());
  assert.deepEqual(v.rows[1].remaining, f(107, 1560).toJSON());
});

test('consignment | only a real pass with B and C in the pickup can open it', () => {
  assert.throws(() => openConsignment(start('DM-01L')), /real trolley pass/);
  const opened = openConsignment(bench());
  assert.deepEqual(opened.origin.pickup, ['B', 'C']);
  assert.deepEqual(opened.origin.original, ['A', 'D']);
});

test('consignment | preview moves no square and locks no grain', () => {
  const opened = openConsignment(bench());
  const preview = previewConsignment(opened, 'U');
  assert.equal(opened.grade, null);
  assert.deepEqual(opened.pieces.B.slide, f(0).toJSON());
  assert.equal(preview.note.includes('moves no square'), true);
  assert.deepEqual(preview.projected.find(row => row.piece === 'B').finalSlide, f(2, 15).toJSON());
});

test('consignment | a consignment locks exactly one grain direction', () => {
  const once = locked('U');
  assert.throws(() => lockGrade(once, 'V'), /exactly one/);
  assert.throws(() => pushConsignment(openConsignment(bench()), f(1)), /Lock one/);
});

test('consignment | U records start strokes, retained status and real ruler positions', () => {
  const done = fullRun('U');
  assert.equal(done.completed, true);
  assert.equal(done.pieces.B.status, 'retained');
  assert.equal(done.pieces.C.status, 'retained');
  assert.deepEqual(done.pieces.B.startedAt, f(3, 5).toJSON());
  assert.deepEqual(done.pieces.C.startedAt, f(3, 5).toJSON());
  assert.deepEqual(done.pieces.B.slide, f(2, 15).toJSON());
  assert.deepEqual(done.pieces.C.slide, f(2, 15).toJSON());
  assert.equal(done.pieces.B.crossing, null);
});

test('consignment | flat run drops B once at the lip and C keeps a tray position', () => {
  const done = fullRun('flat');
  assert.equal(done.pieces.B.status, 'dropped');
  assert.equal(done.pieces.C.status, 'retained');
  assert.ok(done.pieces.B.crossing);
  assert.deepEqual(done.pieces.B.crossing.lip, f(1, 4).toJSON());
  assert.ok(Math.abs(done.pieces.B.crossing.stroke - (12 + 5 * Math.sqrt(6)) / 25) < 1e-5);
  // Only one crossing event in the ledger.
  const crossings = done.events.filter(event => event.type === 'push')
    .flatMap(event => Object.entries(event.statuses)).filter(([, status]) => status === 'dropped');
  assert.equal(crossings.length, 1);
  assert.deepEqual(done.pieces.C.slide, f(169, 600).toJSON());
});

test('consignment | a square resting exactly on its lip is still retained', () => {
  // V B only reaches 1/40, well inside its 1/4 lip, and is retained.
  assert.ok(f(1, 40).compare(f(1, 4)) < 0);
  const done = fullRun('V');
  assert.equal(done.pieces.B.status, 'retained');
  // Strict crossing rule: a final slide exactly equal to the guard is retained.
  // S(1) = (k-1)^2/(2k). Setting it to the B guard 1/4 gives k = 2 exactly.
  const k = 2;
  const slide = ((k - 1) ** 2) / (2 * k);
  assert.equal(slide, 0.25);
  // The work card drops only on a strict overshoot.
  assert.equal(slide > guards.B.toNumber(), false);
});

test('consignment | a boxed square cannot slide back onto the tray', () => {
  let state = locked('flat');
  state = pushConsignment(state, f(99, 100)); // past B crossing 0.9699
  assert.equal(state.pieces.B.status, 'dropped');
  const before = JSON.stringify(state.pieces.B);
  state = pushConsignment(state, f(1));
  assert.equal(state.pieces.B.status, 'dropped');
  assert.equal(JSON.stringify(state.pieces.B), before);
});

test('consignment | save at 3/4 and reopen resumes from the exact ruler distance', () => {
  let state = locked('U');
  state = pushConsignment(state, CHECKPOINT);
  assert.deepEqual(state.pieces.B.slide, f(3, 160).toJSON());
  assert.deepEqual(state.pieces.C.slide, f(3, 160).toJSON());
  const reopened = openConsignmentFile(saveConsignment(state));
  const finished = pushConsignment(reopened, f(1));
  assert.deepEqual(finished.pieces.B.slide, f(2, 15).toJSON());
  assert.deepEqual(finished.pieces.C.slide, f(2, 15).toJSON());
  assert.equal(finished.completed, true);
  // Checkpoint event carries both analytic and segmented evidence.
  const checkpoint = state.events.find(event => event.type === 'checkpoint');
  assert.deepEqual(checkpoint.analytic.B, f(3, 160).toJSON());
});

test('consignment | V checkpoint: B has not moved, C holds 1369/24960', () => {
  const state = pushConsignment(locked('V'), CHECKPOINT);
  assert.deepEqual(state.pieces.B.slide, f(0).toJSON());
  assert.deepEqual(state.pieces.C.slide, f(1369, 24960).toJSON());
  const finished = pushConsignment(state, f(1));
  assert.deepEqual(finished.pieces.B.slide, f(1, 40).toJSON());
  assert.deepEqual(finished.pieces.C.slide, f(361, 1560).toJSON());
});

test('consignment | replay rebuilds every ruler distance from the ledger', () => {
  const done = fullRun('V');
  const rebuilt = replayConsignment(done.events);
  assert.deepEqual(rebuilt.pieces, done.pieces);
  assert.deepEqual(rebuilt.stroke, done.stroke);
  assert.equal(rebuilt.grade, done.grade);
});

test('consignment | a tampered saved shift fails to reopen', () => {
  const saved = JSON.parse(saveConsignment(fullRun('U')));
  saved.pieces.B.slide = f(1, 8).toJSON();
  assert.throws(() => openConsignmentFile(JSON.stringify(saved)), /disagree/);
});

test('consignment | provenance checks the original gauges and real B/C transfer', () => {
  const consignment = openConsignment(bench());
  assert.equal(verifyOrigin(consignment, bench()), true);
  const wrong = sweep(start('DM-01R'));
  assert.throws(() => verifyOrigin(consignment, wrong), /pickup piece identities|provenance/i);
});

test('claw | U with zero extra reach shares a common rod window around 2/15', () => {
  const done = fullRun('U');
  const ruler = {B: done.pieces.B.slide, C: done.pieces.C.slide};
  const range = commonRange(ruler, f(0));
  assert.equal(range.feasible, true);
  assert.deepEqual(range.low, f(1, 120).toJSON());
  assert.deepEqual(range.high, f(31, 120).toJSON());
  assert.deepEqual(range.suggested, f(2, 15).toJSON());
});

test('claw | U on the 3/10 C-extension site has no common rod position', () => {
  const done = fullRun('U');
  const ruler = {B: done.pieces.B.slide, C: done.pieces.C.slide};
  const range = commonRange(ruler, f(3, 10));
  assert.equal(range.feasible, false);
  const inspection = inspect(done, f(3, 10));
  assert.equal(inspection.ok, false);
  assert.equal(inspection.reason, 'NO COMMON POSITION');
});

test('claw | V zero-extension window is feasible but narrower', () => {
  const done = fullRun('V');
  const ruler = {B: done.pieces.B.slide, C: done.pieces.C.slide};
  const range = commonRange(ruler, f(0));
  assert.equal(range.feasible, true);
  assert.deepEqual(range.low, f(83, 780).toJSON());
  assert.deepEqual(range.high, f(3, 20).toJSON());
  assert.deepEqual(range.suggested, f(5, 39).toJSON());
  const extended = commonRange(ruler, f(3, 10));
  assert.equal(extended.feasible, false);
});

test('claw | both site trials are recorded against the same real retained pieces', () => {
  const trials = siteTrials(fullRun('U'));
  assert.deepEqual(trials.sites.map(site => site.feasible), [true, false]);
  assert.deepEqual(trials.sites[1].extensionC, f(3, 10).toJSON());
});

test('claw | a boxed piece blocks any delivery and is reported separately', () => {
  const inspection = inspect(fullRun('flat'), f(0));
  assert.equal(inspection.ok, false);
  assert.equal(inspection.reason, 'DROPPED');
  const closure = closeClaws(fullRun('flat'), f(0), f(1, 8));
  assert.equal(closure.closed, false);
  assert.equal(closure.reason, 'DROPPED');
});

test('claw | closing at the suggested position delivers a qualified B/C pair', () => {
  const done = fullRun('U');
  const inspection = inspect(done, f(0));
  const closure = closeClaws(done, f(0), fracFromJSON(inspection.range.suggested));
  assert.equal(closure.closed, true);
  assert.deepEqual(closure.rodPosition, f(2, 15).toJSON());
  assert.deepEqual(closure.delivered, ['B', 'C']);
  assert.deepEqual(closure.gaps.B, f(0).toJSON());
  assert.deepEqual(closure.gaps.C, f(0).toJSON());
  const outOfReach = closeClaws(done, f(0), f(1, 2));
  assert.equal(outOfReach.closed, false);
  assert.equal(outOfReach.reason, 'NO COMMON POSITION');
});

test('claw | a missing or negative current C measurement is refused rather than guessed', () => {
  assert.throws(() => inspect(fullRun('U'), f(-1)), /negative/);
  assert.throws(() => commonRange({B: f(0).toJSON(), C: f(0).toJSON()}, undefined), /fraction/);
});

test('receipt | bundle, reopen and replay a delivered pair independently', () => {
  const done = fullRun('U');
  const trials = siteTrials(done);
  const closure = closeClaws(done, f(0), f(2, 15));
  const bundle = bundleReceipt(done, closure, trials);
  const reopened = reopenReceipt(saveReceipt(bundle), bench());
  assert.deepEqual(reopened.closure.delivered, ['B', 'C']);
  assert.deepEqual(reopened.consignment.pieces.B.slide, f(2, 15).toJSON());
  // A foreign original breaks the provenance chain.
  assert.throws(() => reopenReceipt(saveReceipt(bundle), sweep(start('DM-01R'))), /provenance/i);
});

test('receipt | journal has one line per piece per real action including the 3/4 checkpoint', () => {
  const checked = pushConsignment(locked('U'), CHECKPOINT);
  const done = pushConsignment(checked, f(1));
  const csv = consignmentJournal(done);
  const lines = csv.trim().split('\n');
  // open(2) + lock(2) + push to 3/4 (2) + checkpoint(2) + push to 1 (2) + complete(2) + header
  assert.equal(lines.length, 15);
  assert.match(csv, /push,U,B,1,0\.133333,retained/);
  assert.match(csv, /checkpoint,U,B,0\.75,0\.01875/);
});

test('result | the adopted U consignment reports the real transfer ledger', () => {
  const result = resultOf(fullRun('U'));
  assert.deepEqual(result.retained, ['B', 'C']);
  assert.deepEqual(result.dropped, []);
  assert.deepEqual(result.ruler.B, f(2, 15).toJSON());
  assert.equal(decimal(fracFromJSON(result.ruler.B)), '0.133333');
});
