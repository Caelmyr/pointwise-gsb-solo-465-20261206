import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPartialRelay, buildRelay, markInstalled, packRelay, unpackRelay, wireMatch} from '../src/relay.mjs';
import {hang, mount} from '../src/play.mjs';
import {simulate} from '../src/plan.mjs';

const shortBoard = () => simulate('linen', [1, 7]).state;
const sealBoard = () => simulate('linen', [2, 4, 5, 7]).state;

test('relay | each left label wires to the actual hook it hangs on with no upstream reordering', () => {
  const match = wireMatch(shortBoard());
  assert.deepEqual(match, {A: 1, B: 2, C: 6, D: 4, E: 3, F: 5, G: 7});
});

test('relay | not full, missing ends and wrong tags are distinct failures', () => {
  assert.throws(() => buildRelay(mount('linen'), [1, 2, 4, 3, 5, 6, 7]), err => err.code === 'NOT_FULL');
  const full = shortBoard();
  assert.ok(wireMatch(full)); // the genuine board passes the tag check on its own
  assert.throws(() => buildRelay(full, [1, 2, 4, 3, 5, 6, 6]), err => err.code === 'MISSING_ENDS');
  assert.throws(() => buildRelay(full, [1, 2, 4, 3, 5, 6]), err => err.code === 'MISSING_ENDS');
  const wrong = {...full, occupants: ['A', 'A', 'E', 'D', 'F', 'C', 'G']};
  assert.throws(() => wireMatch(wrong), err => err.code === 'WRONG_TAGS');
  const missing = {...full, occupants: [null, 'B', 'E', 'D', 'F', 'C', 'G'], hand: 'A'};
  assert.throws(() => wireMatch(missing), err => err.code === 'NOT_FULL');
});

test('relay | right order 1 2 4 3 5 6 7 fits two layers and every layer keeps wires non-crossing', () => {
  const relay = buildRelay(shortBoard(), [1, 2, 4, 3, 5, 6, 7]);
  assert.equal(relay.feasible, true);
  assert.equal(relay.certificate, null);
  assert.deepEqual(relay.rightRows, {A: 1, B: 2, C: 6, D: 3, E: 4, F: 5, G: 7});
  assert.deepEqual(relay.crossings.map(c => `${c.a}x${c.b}`), ['CxD', 'CxE', 'CxF']);
  for (const layer of relay.layers) {
    const rows = layer.map(tag => relay.rightRows[tag]);
    assert.deepEqual(rows, [...rows].sort((a, b) => a - b)); // no same-layer crossing
  }
  assert.deepEqual([...relay.layers[0]].sort(), ['A', 'B', 'C', 'G']);
  assert.deepEqual([...relay.layers[1]].sort(), ['D', 'E', 'F']);
  const installed = markInstalled(relay);
  assert.equal(installed.installed, true);
});

test('relay | identity right order is a real block: C D E cross pairwise and two layers cannot hold them', () => {
  const relay = buildRelay(shortBoard(), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(relay.feasible, false);
  assert.deepEqual(relay.layers, [null, null]); // unmade layers are never reported as success
  assert.deepEqual(relay.certificate.pairwiseCrossing, ['C', 'D', 'E']);
  const pairs = relay.crossings.map(c => `${c.a}x${c.b}`);
  for (const p of ['CxD', 'CxE', 'DxE']) assert.ok(pairs.includes(p));
  assert.throws(() => markInstalled(relay), /feasible/);
});

test('relay | an adjacent middle pair of unknown order keeps both real candidates open', () => {
  const partial = buildPartialRelay(shortBoard(), [1, 2, null, null, 5, 6, 7], [3, 4]);
  assert.equal(partial.candidates.length, 2);
  assert.deepEqual(partial.candidates.map(c => c.order), [[1, 2, 3, 4, 5, 6, 7], [1, 2, 4, 3, 5, 6, 7]]);
  const byFeasible = Object.groupBy(partial.candidates, c => String(c.relay.feasible));
  assert.equal(byFeasible.true.length, 1);
  assert.equal(byFeasible.false.length, 1);
  assert.equal(partial.unresolved, 'feasibility-pending-station-read');
  // The blocked candidate still carries the concrete C D E certificate.
  const blocked = partial.candidates.find(c => !c.relay.feasible).relay;
  assert.deepEqual(blocked.certificate.pairwiseCrossing, ['C', 'D', 'E']);
});

test('relay | the rack hook order is never substituted for an undecided station read', () => {
  const partial = buildPartialRelay(shortBoard(), [1, 2, null, null, 5, 6, 7], [3, 4]);
  for (const {order} of partial.candidates) {
    assert.ok(JSON.stringify(order) === JSON.stringify([1, 2, 3, 4, 5, 6, 7]) ||
      JSON.stringify(order) === JSON.stringify([1, 2, 4, 3, 5, 6, 7]));
  }
  assert.throws(() => buildPartialRelay(shortBoard(), [1, 2, null, 5, null, 6], [3, 4]), /two adjacent rows/);
  assert.throws(() => buildPartialRelay(shortBoard(), [1, 2, null, null, 5, 6, 7], [3, 8]), /real hook numbers/);
});

test('relay | the seal-shift board is a different work piece and cannot be wired as the short ticket', () => {
  const seal = sealBoard();
  assert.ok(!seal.occupants.every((t, i) => t === shortBoard().occupants[i]));
  const relay = buildRelay(seal, [1, 2, 3, 4, 5, 6, 7]); // valid build, but its own match differs
  assert.notDeepEqual(relay.match, {A: 1, B: 2, C: 6, D: 4, E: 3, F: 5, G: 7});
});

test('relay | relay archives export and reopen including layers and install state', () => {
  const relay = markInstalled(buildRelay(shortBoard(), [1, 2, 4, 3, 5, 6, 7]));
  const back = unpackRelay(packRelay(relay));
  assert.deepEqual(back, relay);
  const blocked = buildRelay(shortBoard(), [1, 2, 3, 4, 5, 6, 7]);
  const blockedBack = unpackRelay(packRelay(blocked));
  assert.deepEqual(blockedBack.layers, [null, null]);
  assert.equal(blockedBack.installed, false);
  const partial = buildPartialRelay(shortBoard(), [1, 2, null, null, 5, 6, 7], [3, 4]);
  const partialBack = unpackRelay(packRelay(partial));
  assert.deepEqual(partialBack.candidates.map(c => c.order), partial.candidates.map(c => c.order));
  assert.throws(() => unpackRelay('{"version":"nope"}'), /relay file/);
});

test('relay | an unfinished board mid-hang cannot produce relay evidence', () => {
  const mid = hang(mount('linen'), 1); // G in hand, hook 7 still empty
  assert.throws(() => buildRelay(mid, [1, 2, 4, 3, 5, 6, 7]), err => err.code === 'NOT_FULL');
});
