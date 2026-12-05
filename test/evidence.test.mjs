import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceCell, evidenceCsv, evidenceFromReadings, emptyEvidence,
  packEvidence, parseEvidenceCsv, recordReading, unpackEvidence} from '../src/evidence.mjs';
import {mount} from '../src/play.mjs';
import {probe} from '../src/probe.mjs';

test('evidence | an untouched cell stays pending and is distinct from a measured block', () => {
  const e = emptyEvidence();
  assert.equal(evidenceCell(e, 'A', 1), null);
  const {evidence} = recordReading(e, 'A', 3, false);
  assert.equal(evidenceCell(evidence, 'A', 3), false);
  assert.equal(evidenceCell(evidence, 'A', 1), null);
});

test('evidence | a contradicting re-read is kept separately and never overwrites the measured value', () => {
  let e = emptyEvidence();
  let r = recordReading(e, 'B', 4, true);
  e = r.evidence;
  assert.equal(r.conflict, null);
  r = recordReading(e, 'B', 4, false);
  assert.deepEqual(r.conflict, {tag: 'B', hook: 4, measured: true, attempted: false});
  assert.equal(evidenceCell(r.evidence, 'B', 4), true);
  assert.deepEqual(r.evidence.conflicts, [{tag: 'B', hook: 4, measured: true, attempted: false}]);
  // Repeating the same measured value stays conflict-free.
  assert.equal(recordReading(r.evidence, 'B', 4, true).conflict, null);
});

test('evidence | CSV round trip keeps blanks pending and real zeroes measured', () => {
  let e = emptyEvidence();
  ({evidence: e} = recordReading(e, 'A', 1, true));
  ({evidence: e} = recordReading(e, 'A', 3, false));
  const csv = evidenceCsv(e);
  assert.match(csv, /tag,hook,fit\nA,1,1\nA,2,\nA,3,0\n/);
  const back = parseEvidenceCsv(csv);
  assert.equal(evidenceCell(back.evidence, 'A', 1), true);
  assert.equal(evidenceCell(back.evidence, 'A', 2), null);
  assert.equal(evidenceCell(back.evidence, 'A', 3), false);
  assert.deepEqual(back.conflicts, []);
});

test('evidence | a CSV that disagrees with existing readings surfaces conflicts without mutation', () => {
  const {evidence: measured} = parseEvidenceCsv('tag,hook,fit\nB,4,1\nB,2,0\n');
  const clash = recordReading(measured, 'B', 4, false);
  assert.equal(evidenceCell(clash.evidence, 'B', 4), true); // measured value never overwritten
  assert.deepEqual(clash.conflict, {tag: 'B', hook: 4, measured: true, attempted: false});
  assert.throws(() => parseEvidenceCsv('wrong,header\n'), /probe CSV/);
});

test('evidence | seeding from a live probe tray borrows only the readings, not the rack name', () => {
  let board = mount('lichen');
  board = probe(board, 'D', 5);
  board = probe(board, 'B', 4);
  const evidence = evidenceFromReadings(board.readings);
  assert.equal(evidenceCell(evidence, 'D', 5), true);
  assert.equal(evidenceCell(evidence, 'B', 4), false);
  assert.equal(Object.hasOwn(evidence, 'rack'), false);
});

test('evidence | archive pack/unpack restores cells and logged conflicts', () => {
  let e = emptyEvidence();
  ({evidence: e} = recordReading(e, 'C', 6, true));
  ({evidence: e} = recordReading(e, 'C', 6, false));
  const back = unpackEvidence(packEvidence(e));
  assert.deepEqual(back, e);
  assert.throws(() => unpackEvidence('{"version":"nope"}'), /evidence file/);
  assert.throws(() => unpackEvidence(JSON.stringify({version: packEvidence(e).match(/"version": "([^"]+)"/)[1], cells: {Z9: true}})), /Unknown evidence cell/);
});
