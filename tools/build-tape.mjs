// Counter workflow: actually run the Maple desk through its real event stream,
// adopt one compliant undominated code table, write one continuous tape under
// the 8-bit/192-bit hard line, re-verify every tightening, resume a half-written
// row, and have two independent page heads read the same tape.
import {mkdirSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import * as archive from '../src/archive.mjs';
import * as master from '../src/master.mjs';
import * as record from '../src/record.mjs';
import * as tape from '../src/tape.mjs';
import {encodeHeader, decodeHeader} from '../src/header.mjs';
import * as pager from '../src/pager.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'artifacts');
mkdirSync(outDir, {recursive: true});
const write = (name, value) => writeFileSync(join(outDir, name), value);
const deskId = 'gsb-490-maple';

// 1. Real Maple work on the original desk: capture, split left leaf, archive,
//    reopen, split right leaf, then seal. Original page, image, leaf ledger and
//    the legacy reader are all provided by the untouched original modules.
const leftOnly = archive.apply(
  archive.apply(archive.boot('maple', deskId), ['capture']),
  ['split', '0']
);
const leftArchive = archive.pack(leftOnly);
write('01-desk-after-left-split.json', leftArchive + '\n');
const reopened = archive.unpack(leftArchive); // phone reopen: same seal-less desk
const ready = archive.apply(reopened, ['split', '1']);
const sealedState = archive.apply(ready, ['seal']);
const seal = sealedState.plate.seal;
tape.assertIntactSeal(seal);
write('02-sealed-desk.json', archive.pack(sealedState) + '\n');
write('03-sealed-leaves.csv', record.tiles(seal));
write('04-original-pixels.csv', record.raw(sealedState.plate));

const cells = tape.ledger(seal);
const grays = tape.graysOf(seal);
const grayLeaves = tape.grayLeafMap(seal);

// 2. Enumerate every legal canonical table and the undominated frontier.
const tables = tape.evaluate(seal);
const front = tape.paretoFront(tables);
const regimes = [
  {name: 'A_192_12', capTotal: 192, capPeak: 12},
  {name: 'B_192_10', capTotal: 192, capPeak: 10},
  {name: 'C_192_8', capTotal: 192, capPeak: 8},
  {name: 'D_191_8', capTotal: 191, capPeak: 8},
];
const regimeReport = regimes.map(r => {
  const survivors = tape.compliant(tables, r.capTotal, r.capPeak);
  let adopted = null, error = null;
  try { adopted = tape.adopt(tables, r.capTotal, r.capPeak); }
  catch (e) { error = {code: e.code, message: e.message}; }
  return {
    ...r,
    survivors: survivors.length,
    minTotal: survivors.length ? Math.min(...survivors.map(t => t.totalBits)) : null,
    minPeak: survivors.length ? Math.min(...survivors.map(t => t.rightPeak)) : null,
    adopted: adopted && {
      lengths: adopted.grays.map((g, i) => ({gray: g, length: adopted.lengths[i], code: adopted.codes.get(g)})),
      totalBits: adopted.totalBits,
      rightPeak: adopted.rightPeak,
      runs: adopted.runs,
      signature: adopted.signature,
    },
    error,
  };
});
const chosen = tape.adopt(tables, 192, 8);

// 3. The rejected middle-ground tables and their real costs.
const alternatives = front.map(t => ({
  lengths: t.grays.map((g, i) => ({gray: g, length: t.lengths[i]})),
  totalBits: t.totalBits,
  rightPeak: t.rightPeak,
  runs: t.runs,
  status: t.signature === chosen.signature
    ? 'adopted under the 8-bit half-line / 192-bit reel line'
    : `refused: right peak ${t.rightPeak} exceeds the 8-bit half-line`,
}));

// 4. Fixed-width header, stored separately.
const header = encodeHeader(chosen, seal.id, null);
const headerCheck = decodeHeader(header);

// 5. Resume demonstration: write 37 cells (row 4 is mid-row), save, reopen
//    against the same seal and table, then continue to the end.
const partial = tape.bindTable(tape.openWriter(seal, chosen), chosen);
tape.writeSome(partial, 37);
const saved = tape.saveWriter(partial);
write('05-half-written-reel.json', saved + '\n');
const resumed = tape.restoreWriter(saved, chosen);
resumed.attachSeal(seal);
tape.writeSome(resumed);
const writer = tape.stamp(resumed);

// 6. Measure the uncached right four-cell short runs off the real stream.
const runs = tape.measureRightRuns(writer);

// 7. Independent checks: rebuild from bits alone, no image consultation.
const rebuilt = [];
let scan = 0;
while (scan < writer.bits.length) {
  const match = [...chosen.codes.entries()].find(([, word]) => writer.bits.startsWith(word, scan));
  if (!match) throw new Error(`Undecodable bits at ${scan}`);
  rebuilt.push(match[0]);
  scan += match[1].length;
}
const lossless = JSON.stringify(rebuilt) === JSON.stringify(cells.map(c => c.gray));

// 8. Two independent page heads read the same physical reel.
const spanMeta = writer.spans.map(s => ({index: s.index, x: s.x, y: s.y, leaf: s.leaf, gray: s.gray}));
const h56 = pager.readAll('h56', writer.bits, chosen.codes, spanMeta, seal.id, writer.tapeId);
const h55 = pager.readAll('h55', writer.bits, chosen.codes, spanMeta, seal.id, writer.tapeId);
const v56 = h56.verdict === 'accept' ? pager.verifyAgainstSeal(h56, cells) : {ok: false, failures: [], skipped: 'rejected intake'};
const v55 = h55.verdict === 'accept' ? pager.verifyAgainstSeal(h55, cells) : {ok: false, failures: [], skipped: 'rejected intake'};

// 9. A damaged tape must not be rescued by the expanded image: flip one bit
//    inside a length-5 word so decoding diverges from the sealed cell ledger.
const damaged = writer.bits[2] === '0' ? writer.bits.slice(0, 2) + '1' + writer.bits.slice(3)
  : writer.bits.slice(0, 2) + '0' + writer.bits.slice(3);
let damagedVerdict;
try {
  const bad = pager.readAll('h56', damaged, chosen.codes, spanMeta, seal.id, writer.tapeId + '-damaged');
  damagedVerdict = {verdict: bad.verdict, reason: bad.stopped?.reason ?? null, cellsRead: bad.cells.length};
} catch (e) { damagedVerdict = {verdict: 'reject', error: e.message}; }

// 10. A pending head ticket whose page width was never confirmed.
const pending = pager.pendingTicket('h55', seal.id, writer.tapeId);

const report = {
  seal: {
    id: seal.id,
    source: seal.source,
    leaves: seal.leaves.map(l => ({key: l.key, x: l.x, y: l.y, size: l.size, value: l.value})),
    leftError: seal.left,
    rightError: seal.right,
    rows: Array.from({length: 8}, (_, y) => seal.pixels.slice(y * 8, y * 8 + 8)),
    grayToLeaves: [...grayLeaves.entries()].map(([g, set]) => ({gray: g, leaves: [...set]})),
  },
  tableSearch: {
    legalTables: tables.length,
    paretoFront: front.map(t => ({
      lengths: t.grays.map((g, i) => ({gray: g, length: t.lengths[i]})),
      totalBits: t.totalBits,
      rightPeak: t.rightPeak,
    })),
    regimes: regimeReport,
  },
  adopted: {
    codewords: chosen.grays.map(g => ({gray: g, length: chosen.lens.get(g), code: chosen.codes.get(g), leaves: [...grayLeaves.get(g)]})),
    totalBits: chosen.totalBits,
    rightPeak: chosen.rightPeak,
  },
  alternatives,
  header: {
    storedSeparate: true,
    headerBits: header.headerBits,
    bits: header.bits,
    decodedMatches: JSON.stringify(headerCheck.entries)
      === JSON.stringify(chosen.grays.map((g, i) => ({gray: g, length: chosen.lengths[i]}))),
  },
  tape: {
    tapeId: writer.tapeId,
    dataBits: writer.bits.length,
    bitStream: writer.bits,
    rightShortRuns: runs,
    losslessRebuildFromBitsOnly: lossless,
  },
  pages: {
    h56: pager.ticket(h56),
    h55: pager.ticket(h55),
    cellVerification: {h56: v56, h55: v55},
  },
  damagedTape: damagedVerdict,
  pending,
};
write('06-tape-report.json', JSON.stringify(report, null, 2) + '\n');
write('07-tape.bin', writer.bits + '\n');
write('08-header.bin', header.bits + '\n');
write('09-ticket-h56.json', JSON.stringify(pager.ticket(h56), null, 2) + '\n');
write('10-ticket-h55.json', JSON.stringify(pager.ticket(h55), null, 2) + '\n');
write('11-pending-ticket.json', JSON.stringify(pending, null, 2) + '\n');

console.log(JSON.stringify({
  sealId: seal.id,
  legalTables: tables.length,
  adopted: {totalBits: chosen.totalBits, rightPeak: chosen.rightPeak},
  regimes: regimeReport.map(r => ({line: r.name, survivors: r.survivors, error: r.error?.code ?? null})),
  runs: runs.map(r => r.bits),
  h56: {verdict: h56.verdict, pages: h56.pages.length, stop: h56.stopped},
  h55: {verdict: h55.verdict, pages: h55.pages.length, stop: h55.stopped},
  verify: {h56: v56.ok, h55: v55.ok},
  damaged: damagedVerdict.verdict,
  lossless,
}, null, 2));
