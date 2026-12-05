import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyEvidence, evidenceFromReadings, recordReading} from '../src/evidence.mjs';
import {candidateRacks, diagnose, fullAssignment, hallObstruction} from '../src/diagnose.mjs';
import {compatible, rack, rackIds, tags} from '../src/stock.mjs';
import {hang, mount} from '../src/play.mjs';
import {probe} from '../src/probe.mjs';

test('diagnose | the identical count photo alone leaves both real racks possible', () => {
  assert.deepEqual(candidateRacks(emptyEvidence()), [...rackIds]);
  assert.deepEqual(diagnose(emptyEvidence()).identified, null);
});

test('diagnose | one real reading B4 still keeps both explanations until it is measured', () => {
  // No reading: both racks survive.
  assert.deepEqual(candidateRacks(emptyEvidence()), ['lichen', 'linen']);
  // A reading that both racks agree on changes nothing.
  let e = emptyEvidence();
  ({evidence: e} = recordReading(e, 'A', 1, true));
  assert.deepEqual(candidateRacks(e), ['lichen', 'linen']);
});

test('diagnose | the actual B4 notch read identifies each rack without using its name', () => {
  let e = emptyEvidence();
  ({evidence: e} = recordReading(e, 'B', 4, false));
  assert.deepEqual(candidateRacks(e), ['lichen']);
  assert.equal(diagnose(e).identified, 'lichen');
  let f = emptyEvidence();
  ({evidence: f} = recordReading(f, 'B', 4, true));
  assert.deepEqual(candidateRacks(f), ['linen']);
});

test('diagnose | every real cell measured settles the rack and the read is fully retained', () => {
  let board = mount('linen');
  for (const tag of tags) for (let hook = 1; hook <= 7; hook += 1) board = probe(board, tag, hook);
  const evidence = evidenceFromReadings(board.readings);
  const verdict = diagnose(evidence);
  assert.equal(verdict.fullyRead, true);
  assert.deepEqual(verdict.candidates, ['linen']);
  assert.equal(verdict.reports[0].completable, true);
});

test('diagnose | lichen gives the named A B C obstruction on the two shared hooks 1 and 2', () => {
  const obstruction = hallObstruction('lichen');
  assert.deepEqual(obstruction.tags, ['A', 'B', 'C']);
  assert.deepEqual(obstruction.sharedHooks, [1, 2]);
  for (const tag of ['A', 'B', 'C']) assert.deepEqual(rack('lichen').holes[tag], [1, 2]);
  assert.equal(fullAssignment('lichen'), null);
  const verdict = diagnose(emptyEvidence());
  const bad = verdict.blocked.find(b => b.rack === 'lichen');
  assert.deepEqual(bad.obstruction.tags, ['A', 'B', 'C']);
});

test('diagnose | linen provides a real full assignment where each tag and hook is used once', () => {
  const assignment = fullAssignment('linen');
  assert.ok(assignment);
  assert.deepEqual([...new Set(Object.values(assignment))].sort(), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(Object.keys(assignment).sort(), [...tags]);
  for (const [tag, hook] of Object.entries(assignment)) {
    assert.ok(compatible('linen', tag, hook), `${tag} must really fit hook ${hook}`);
  }
  assert.equal(hallObstruction('linen'), null);
});

test('diagnose | partial evidence never eliminates a rack that still explains the readings', () => {
  let e = emptyEvidence();
  ({evidence: e} = recordReading(e, 'G', 7, true)); // both racks allow G at 7
  assert.deepEqual(candidateRacks(e), ['lichen', 'linen']);
  ({evidence: e} = recordReading(e, 'D', 4, true)); // linen D: 3,4,5 ; lichen D: 3,4,5 -> still both
  assert.deepEqual(candidateRacks(e), ['lichen', 'linen']);
});

test('diagnose | on the bad rack trying A on hook 1 then hook 2 only cycles A B C while hook 7 stays empty', () => {
  let board = mount('lichen');
  board = hang(board, 1);
  assert.equal(board.hand, 'B'); // B is pushed into the hand
  board = hang(board, 2);
  assert.ok(['A', 'C'].includes(board.hand));
  assert.equal(board.occupants[6], null); // the empty hook 7 is still there
  assert.equal(completionLike(board), false);
  // Hanging on a real wrong hole moves nothing at all.
  const frozen = board.occupants.slice();
  assert.throws(() => hang(board, 7), /does not fit/);
  assert.deepEqual(board.occupants, frozen);
});

function completionLike(board) {
  return board.hand === null && new Set(board.occupants).size === 7 &&
    board.occupants.every((t, i) => t !== null && compatible('lichen', t, i + 1));
}
