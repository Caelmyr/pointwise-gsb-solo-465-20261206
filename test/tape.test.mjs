import assert from 'node:assert/strict';
import test from 'node:test';
import * as archive from '../src/archive.mjs';
import * as master from '../src/master.mjs';
import * as tape from '../src/tape.mjs';
import * as pager from '../src/pager.mjs';
import {encodeHeader, decodeHeader} from '../src/header.mjs';
import {side} from '../src/stock.mjs';

const mapleSeal = () => {
  let s = archive.boot('maple', 'desk-test');
  for (const event of [['capture'], ['split', '0'], ['split', '1'], ['seal']]) s = archive.apply(s, event);
  return s.plate.seal;
};
const chosenTable = seal => tape.adopt(tape.evaluate(seal), 192, 8);

test('ledger | the sealed 64 grays survive untouched in X+ then Y+ order', () => {
  const seal = mapleSeal();
  const cells = tape.ledger(seal);
  assert.equal(cells.length, 64);
  assert.deepEqual(cells.map(c => [c.x, c.y]),
    Array.from({length: 64}, (_, i) => [i % side, Math.floor(i / side)]));
  assert.deepEqual(cells.map(c => c.gray), seal.pixels);
  // leaf partition still covers every pixel exactly once
  assert.equal(new Set(cells.map(c => `${c.x},${c.y}`)).size, 64);
  assert.deepEqual([...new Set(cells.map(c => c.leaf))].sort(),
    ['00', '01', '02', '03', '10', '11', '12', '13', '2', '3'].sort());
});

test('ledger | every actual gray traces back to its real sealed leaf', () => {
  const map = tape.grayLeafMap(mapleSeal());
  assert.deepEqual([...map.keys()].sort((a, b) => a - b), [30, 40, 84, 90, 108, 110, 160, 170]);
  assert.deepEqual(map.get(30), new Set(['00']));
  assert.deepEqual(map.get(40), new Set(['10', '12']));
  assert.deepEqual(map.get(108), new Set(['3']));
});

test('code | every legal table uses lengths 1..5, Kraft sum 1, prefix-free canonical words', () => {
  const tables = tape.evaluate(mapleSeal());
  assert.equal(tables.length, 5965);
  for (const t of tables) {
    assert.ok(t.lengths.every(L => L >= 1 && L <= 5));
    assert.ok(Math.abs(tape.kraft(t.lengths) - 1) < 1e-12);
    assert.equal(tape.isPrefixFree(t.codes), true);
    // canonical: shortest starts at all zero, increment, shift on length change
    const ordered = t.grays.slice().sort((a, b) => t.lens.get(a) - t.lens.get(b) || a - b);
    let value = 0, prev = null;
    for (const g of ordered) {
      const L = t.lens.get(g);
      if (prev !== null) value = (value + 1) << (L - prev);
      assert.equal(t.codes.get(g), value.toString(2).padStart(L, '0'));
      prev = L;
    }
    assert.equal(value.toString(2).padStart(prev, '0'), '1'.repeat(prev));
  }
});

test('code | the Pareto frontier is exactly the three cost tiers', () => {
  const front = tape.paretoFront(tape.evaluate(mapleSeal()));
  const costs = front.map(t => `${t.totalBits}/${t.rightPeak}`).sort();
  assert.deepEqual(costs, ['176/12', '184/10', '184/10', '184/10', '184/10', '192/8']);
  // every frontier table is truly undominated
  for (const t of front) {
    assert.equal(front.some(o => o !== t && o.totalBits <= t.totalBits && o.rightPeak <= t.rightPeak
      && (o.totalBits < t.totalBits || o.rightPeak < t.rightPeak)), false);
  }
});

test('regimes | tightening the half-line and the reel cap re-verifies each hard line', () => {
  const tables = tape.evaluate(mapleSeal());
  assert.equal(tape.compliant(tables, 192, 12).length, 173);
  assert.equal(tape.compliant(tables, 192, 10).length, 29);
  assert.equal(tape.compliant(tables, 192, 8).length, 1);
  assert.equal(tape.compliant(tables, 191, 8).length, 0);
  const t = tape.adopt(tables, 192, 8);
  assert.deepEqual([t.totalBits, t.rightPeak], [192, 8]);
  assert.throws(() => tape.adopt(tables, 192, 10), /unique undominated/);
  assert.throws(() => tape.adopt(tables, 191, 8), /No compliant/);
});

test('adopted | the unique 8-bit table has the expected canonical codewords', () => {
  const t = chosenTable(mapleSeal());
  const expected = new Map([
    [40, '00'], [108, '01'], [160, '10'], [84, '110'],
    [30, '11100'], [90, '11101'], [110, '11110'], [170, '11111'],
  ]);
  for (const [gray, word] of expected) assert.equal(t.codes.get(gray), word);
  assert.deepEqual(t.runs, Array(8).fill(8));
});

test('writer | one continuous stream, no padding inside words, half-rows or rows', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const w = tape.stamp(tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t)));
  assert.equal(w.bits.length, 192);
  assert.match(w.bits, /^[01]+$/);
  // concatenating span words reproduces the stream exactly with no gap
  assert.equal(w.spans.map(s => s.bits).join(''), w.bits);
  for (let i = 1; i < w.spans.length; i++) assert.equal(w.spans[i].start, w.spans[i - 1].end);
});

test('writer | right four-cell short runs are measured off the real stream, not cached', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const w = tape.stamp(tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t)));
  const runs = tape.measureRightRuns(w);
  assert.deepEqual(runs.map(r => r.bits), Array(8).fill(8));
  for (const r of runs) {
    // the measured window equals the actual substring from fifth word to row end
    assert.equal(w.bits.slice(r.startBit, r.endBit).length, r.bits);
    assert.equal(r.startBit, w.spans.find(s => s.x === 4 && s.y === r.row).start);
  }
  const partial = tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t), 7);
  assert.throws(() => tape.measureRightRuns(partial), /not fully written/);
});

test('writer | only a complete reel may carry the tape seal', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const w = tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t), 40);
  assert.throws(() => tape.stamp(w), /fully written/);
  assert.equal(w.stamped, false);
  tape.writeSome(w);
  tape.stamp(w);
  assert.throws(() => tape.writeCell(w), /closed/);
});

test('writer | a half-written row resumes from same seal, table and physical tail', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const w = tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t), 37);
  const reopened = tape.restoreWriter(tape.saveWriter(w), t);
  assert.throws(() => reopened.attachSeal({...seal, id: 'forged-seal'}), /same original seal/);
  reopened.attachSeal(seal);
  const before = reopened.bits;
  tape.writeSome(reopened);
  tape.stamp(reopened);
  const fresh = tape.stamp(tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t)));
  assert.equal(reopened.bits, fresh.bits);
  assert.equal(before.length, 126); // 37 cells on the physical tail, bit-identical on resume
  assert.equal(reopened.spans.length, 64);
});

test('writer | resume rejects a different table or a tampered tail', () => {
  const seal = mapleSeal();
  const tables = tape.evaluate(seal);
  const t = chosenTable(seal);
  const other = tape.paretoFront(tables).find(x => x.signature !== t.signature);
  const w = tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t), 10);
  assert.throws(() => tape.restoreWriter(tape.saveWriter(w), other), /same locked code table/);
  // a damaged physical tail: both the stream and its span log are corrupted
  const saved = JSON.parse(tape.saveWriter(w));
  saved.spans[0].bits = '00000';
  saved.bits = '00000' + saved.bits.slice(5);
  const bad = tape.restoreWriter(JSON.stringify(saved), t);
  assert.throws(() => bad.attachSeal(seal), /Tape tail/);
});

test('header | fixed-width length registry is stored separately and round-trips', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const header = encodeHeader(t, seal.id, 'reel-1');
  assert.equal(header.headerBits, 16 + 8 * 11); // count word + fixed records only
  assert.ok(!header.bits.includes(t.codes.get(30))); // no variable codeword stored
  const back = decodeHeader(header);
  assert.deepEqual(back.entries, t.grays.map((g, i) => ({gray: g, length: t.lengths[i]})));
});

test('pager | the 56-bit head reads four seamless pages and every cell verifies', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const w = tape.stamp(tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t)));
  const meta = w.spans.map(s => ({index: s.index, x: s.x, y: s.y, leaf: s.leaf, gray: s.gray}));
  const h = pager.readAll('h56', w.bits, t.codes, meta, seal.id, w.tapeId);
  assert.equal(h.verdict, 'accept');
  assert.deepEqual(h.pages.map(p => p.endBit - p.startBit), [56, 56, 56, 24]);
  assert.deepEqual(h.cells.map(c => c.gray), seal.pixels);
  const check = pager.verifyAgainstSeal(h, tape.ledger(seal));
  assert.equal(check.ok, true);
});

test('pager | the 55-bit head stops before the straddling word with cell and real address', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const w = tape.stamp(tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t)));
  const meta = w.spans.map(s => ({index: s.index, x: s.x, y: s.y, leaf: s.leaf, gray: s.gray}));
  const h = pager.readAll('h55', w.bits, t.codes, meta, seal.id, w.tapeId);
  assert.equal(h.verdict, 'reject');
  assert.equal(h.cells.length, 15);
  assert.deepEqual(h.stopped.cell, {index: 15, x: 7, y: 1, leaf: '11', gray: 160});
  assert.equal(h.stopped.bitAddress, 54);
  assert.equal(h.stopped.spareBits, 1);
  assert.throws(() => pager.verifyAgainstSeal(h, tape.ledger(seal)), /fully read/);
  const ticket = pager.ticket(h);
  assert.equal(ticket.sealId, seal.id);
  assert.equal(ticket.tapeId, w.tapeId);
  assert.equal(ticket.stop.cell.leaf, '11');
});

test('pager | a damaged bit stream is rejected without consulting the expanded image', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const w = tape.stamp(tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t)));
  const meta = w.spans.map(s => ({index: s.index, x: s.x, y: s.y, leaf: s.leaf, gray: s.gray}));
  // flip a bit inside a length-5 word so decoding diverges from the sealed cell
  const damaged = w.bits.slice(0, 2) + (w.bits[2] === '0' ? '1' : '0') + w.bits.slice(3);
  const h = pager.readAll('h56', damaged, t.codes, meta, seal.id, w.tapeId);
  assert.equal(h.verdict, 'reject');
  assert.equal(h.stopped.reason, 'mismatch');
});

test('pager | metadata mismatch is a rejection ticket, not an image-assisted fix', () => {
  const seal = mapleSeal(), t = chosenTable(seal);
  const w = tape.stamp(tape.writeSome(tape.bindTable(tape.openWriter(seal, t), t)));
  const meta = w.spans.map((s, i) => i === 0 ? {...s, gray: 84} : {...s});
  const h = pager.readAll('h56', w.bits, t.codes, meta, seal.id, w.tapeId);
  assert.equal(h.verdict, 'reject');
  assert.equal(h.stopped.reason, 'mismatch');
});

test('pager | an unread page head stays pending and cannot close the intake', () => {
  const ticket = pager.pendingTicket('h55', 'seal-x', 'tape-x');
  assert.equal(ticket.verdict, 'pending');
  assert.match(ticket.note, /held for completion/);
});

test('integrity | changed grays or a substituted image cannot open a writer', () => {
  const seal = mapleSeal();
  const t = chosenTable(seal);
  const tampered = {...seal, pixels: seal.pixels.map((v, i) => i === 0 ? v + 1 : v)};
  assert.throws(() => tape.openWriter(tampered, t), /tampering is refused/);
  const foreign = {...seal, leaves: seal.leaves.map(l => ({...l, value: l.value + 7}))};
  assert.throws(() => tape.openWriter(foreign, t), /tampering is refused/);
  const gap = {...seal, leaves: seal.leaves.filter(l => l.key !== '3')};
  assert.throws(() => tape.openWriter(gap, t), /[Cc]over/);
  assert.equal(tape.assertIntactSeal(seal), true);
});
