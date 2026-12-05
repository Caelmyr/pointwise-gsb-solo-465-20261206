#!/usr/bin/env node
// End-to-end evidence run for the DM-01L B/C transfer work order.
// Usage: node scripts/run-order.mjs
import {start} from '../src/stock.mjs';
import {sweep} from '../src/transfer.mjs';
import {frac, fracFromJSON, decimal} from '../src/rational.mjs';
import {gradeSummary, describeGrade, guards} from '../src/mat.mjs';
import {
  openConsignment, previewConsignment, lockGrade, pushConsignment,
  CHECKPOINT, saveConsignment, openConsignmentFile, verifyOrigin, resultOf,
} from '../src/consignment.mjs';
import {inspect, siteTrials, closeClaws, commonRange, describeRange} from '../src/claw.mjs';
import {bundleReceipt, saveReceipt, reopenReceipt, consignmentJournal} from '../src/consignment-session.mjs';

const line = title => console.log(`\n=== ${title} ===`);

// 1. Fit the normal DM-01L carrier with the original 3,2,2,3 gauges.
const bench = sweep(start('DM-01L'));
line('1 · real trolley pass on DM-01L (original gauges 3,2,2,3)');
console.log('gauges      :', bench.vacuum.join(','));
console.log('pickup tray :', bench.pass.pickup.join(','), ' (only these may enter the new carrier)');
console.log('original    :', bench.pass.original.join(','), ' (A and D stay on the original carrier)');

// 2. Evaluate all three pad grades by previews (no square moves, nothing locks).
line('2 · pad-grade previews (preview moves no square)');
let opened = openConsignment(bench);
for (const grade of ['flat', 'U', 'V']) {
  const preview = previewConsignment(opened, grade);
  console.log(`grade ${grade.padEnd(4)}:`, describeGrade(gradeSummary(grade)).join(' | '));
}

// 3. Adopt U: lock once, push to 3/4, save shift, reopen, resume to the stop.
line('3 · adopted grade U · real push with 3/4 shift save and reopen');
let work = lockGrade(openConsignment(bench), 'U');
work = pushConsignment(work, CHECKPOINT);
const saved = saveConsignment(work);
console.log('at p=3/4    : B slide =', decimal(fracFromJSON(work.pieces.B.slide)),
  '| C slide =', decimal(fracFromJSON(work.pieces.C.slide)));
work = pushConsignment(openConsignmentFile(saved), frac(1));
const result = resultOf(work);
console.log('start slide : B p0 =', decimal(fracFromJSON(work.pieces.B.startedAt)),
  '| C p0 =', decimal(fracFromJSON(work.pieces.C.startedAt)));
console.log('final ruler : B =', decimal(fracFromJSON(result.ruler.B)),
  `(${result.ruler.B.n}/${result.ruler.B.d})`,
  '| C =', decimal(fracFromJSON(result.ruler.C)), `(${result.ruler.C.n}/${result.ruler.C.d})`);
console.log('status      : B =', work.pieces.B.status, '| C =', work.pieces.C.status);
console.log('lip left    : B =', decimal(guards.B.sub(fracFromJSON(result.ruler.B))),
  '| C =', decimal(guards.C.sub(fracFromJSON(result.ruler.C))));

// 4. Receiving-side provenance and claw checks.
line('4 · receiving checks');
verifyOrigin(work, bench);
console.log('provenance  : original carrier, original gauges, B/C identities and real transfer confirmed');
const trials = siteTrials(work);
for (const site of trials.sites) {
  console.log(`site e(C)=${decimal(fracFromJSON(site.extensionC))}: common rod range ${describeRange(site)}`);
}

// 5. Close the claws at the current site (e = 0 measured this shift).
line('5 · actual claw closure (current measured C extra reach e = 0)');
const check = inspect(work, frac(0));
console.log('range before closing:', describeRange(check.range));
const closure = closeClaws(work, frac(0), fracFromJSON(check.range.suggested));
console.log('rod moved to:', decimal(fracFromJSON(closure.rodPosition)),
  '| claw gaps B =', decimal(fracFromJSON(closure.gaps.B)), 'C =', decimal(fracFromJSON(closure.gaps.C)));
console.log('delivered   :', closure.delivered.join(' + '), '-> qualified paired handover');

// 6. Standalone receiving receipt, independently reopened and replayed.
line('6 · standalone receipt file (independent reopen + replay)');
const bundle = bundleReceipt(work, closure, trials);
const reopened = reopenReceipt(saveReceipt(bundle), bench);
console.log('reopen      : receipt replay passes; delivered =', reopened.closure.delivered.join(','));

// 7. Same-source parallel work orders: V re-grade and the failing flat run.
line('7 · parallel same-source work orders');
const vRun = pushConsignment(lockGrade(openConsignment(bench), 'V'), frac(1));
const vCheck = inspect(vRun, frac(0));
console.log('V re-grade  : B remaining lip =',
  decimal(guards.B.sub(fracFromJSON(vRun.pieces.B.slide))),
  '| C remaining lip =', decimal(guards.C.sub(fracFromJSON(vRun.pieces.C.slide))),
  '| e=0 rod range', describeRange(vCheck.range));
const flatRun = pushConsignment(lockGrade(openConsignment(bench), 'flat'), frac(1));
console.log('flat fail   : B', flatRun.pieces.B.status,
  `at p=${flatRun.pieces.B.crossing.stroke}, lip ruler ${flatRun.pieces.B.crossing.lip.n}/${flatRun.pieces.B.crossing.lip.d}`,
  '| C', flatRun.pieces.C.status,
  'ruler', decimal(fracFromJSON(flatRun.pieces.C.slide)));
const flatCheck = inspect(flatRun, frac(0));
console.log('flat receipt:', flatCheck.ok ? 'qualified' : `blocked (${flatCheck.reason}) - recorded separately`);
console.log('\nCSV evidence lines:', consignmentJournal(work).trim().split('\n').length);
