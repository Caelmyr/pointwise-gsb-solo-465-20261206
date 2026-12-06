// Succession code tape for a sealed Tile Press plate.
// The tape losslessly encodes the already sealed, full-size 64-gray ledger.
// It never mutates gray values, never re-splits leaves, and never substitutes
// another image. Writing order is X+ then Y+ (row major, left to right).
import {side} from './stock.mjs';

export const MAX_CODE_LEN = 5;
export const CELLS = side * side;

// --- Real sealed ledger -----------------------------------------------------

export function ledger(seal) {
  if (!seal || !Array.isArray(seal.leaves) || !Array.isArray(seal.pixels) || seal.pixels.length !== CELLS)
    throw new RangeError('A real sealed 8x8 ledger is required.');
  const cells = [];
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const index = y * side + x;
      const leaf = seal.leaves.find(l => l.x <= x && x < l.x + l.size && l.y <= y && y < l.y + l.size);
      if (!leaf) throw new RangeError(`Sealed leaf coverage missing at (${x},${y}).`);
      cells.push({index, x, y, leaf: leaf.key, gray: seal.pixels[index]});
    }
  }
  return cells;
}

// Every actual gray must trace back to the sealed leaf (or leaves) it came from.
export function grayLeafMap(seal) {
  const map = new Map();
  for (const cell of ledger(seal)) {
    if (!map.has(cell.gray)) map.set(cell.gray, new Set());
    map.get(cell.gray).add(cell.leaf);
  }
  return map;
}

export function graysOf(seal) {
  return [...new Set(ledger(seal).map(c => c.gray))].sort((a, b) => a - b);
}

// The new counter accepts only the genuine sealed ledger: the expanded pixels
// must equal each sealed leaf's own sampled value, and the leaves must form an
// exact non-overlapping 8x8 cover. A changed gray or a substituted image fails.
export function assertIntactSeal(seal) {
  const cells = ledger(seal);
  const covered = new Set();
  for (const leaf of seal.leaves) {
    for (let y = leaf.y; y < leaf.y + leaf.size; y++) {
      for (let x = leaf.x; x < leaf.x + leaf.size; x++) {
        const key = y * side + x;
        if (covered.has(key)) throw new RangeError('Sealed leaves overlap; not the original partition.');
        covered.add(key);
      }
    }
  }
  const keys = [...covered].sort((a, b) => a - b);
  if (covered.size !== CELLS || keys.some((k, i) => k !== i))
    throw new RangeError('Sealed leaves do not cover the full 8x8 plate once.');
  for (const cell of cells) {
    const leaf = seal.leaves.find(l => l.key === cell.leaf);
    if (typeof leaf.value !== 'number' || leaf.value !== cell.gray)
      throw new RangeError(`Gray at (${cell.x},${cell.y}) no longer matches its sealed leaf; tampering is refused.`);
  }
  return true;
}

// --- Canonical prefix code table -------------------------------------------

export const kraft = lengths => lengths.reduce((sum, L) => sum + 2 ** -L, 0);

// Canonical rule: order by (code length, gray value). The shortest code starts
// at all zero; within one length the value increments; when the length grows,
// increment first and then left-shift by the length difference.
export function canonicalCodes(grays, lengths) {
  const lens = new Map(grays.map((g, i) => [g, lengths[i]]));
  const order = grays.slice().sort((a, b) => lens.get(a) - lens.get(b) || a - b);
  const codes = new Map();
  let value = 0;
  let previous = null;
  for (const gray of order) {
    const L = lens.get(gray);
    if (previous === null) value = 0;
    else value = (value + 1) << (L - previous);
    codes.set(gray, value.toString(2).padStart(L, '0'));
    previous = L;
  }
  return codes;
}

export function isPrefixFree(codes) {
  const words = [...codes.values()];
  return words.every(w => words.every(o => w === o || !o.startsWith(w)));
}

function* lengthVectors(count, maxLen) {
  const vector = Array(count).fill(1);
  while (true) {
    yield vector.slice();
    let i = count - 1;
    while (i >= 0 && vector[i] === maxLen) { vector[i] = 1; i--; }
    if (i < 0) return;
    vector[i]++;
  }
}

export function evaluate(seal) {
  const grays = graysOf(seal);
  const cells = ledger(seal);
  const tables = [];
  for (const lengths of lengthVectors(grays.length, MAX_CODE_LEN)) {
    if (lengths.some(L => L < 1 || L > MAX_CODE_LEN)) continue;
    if (Math.abs(kraft(lengths) - 1) > 1e-12) continue;
    const codes = canonicalCodes(grays, lengths);
    if (!isPrefixFree(codes)) continue;
    const lens = new Map(grays.map((g, i) => [g, lengths[i]]));
    let totalBits = 0;
    const runs = Array(side).fill(0);
    for (const cell of cells) {
      const L = lens.get(cell.gray);
      totalBits += L;
      if (cell.x >= 4) runs[cell.y] += L; // measured again from the live tape later
    }
    tables.push({
      grays,
      lengths,
      lens,
      codes,
      signature: JSON.stringify(grays.map(g => [g, lens.get(g)])),
      totalBits,
      rightPeak: Math.max(...runs),
      runs,
    });
  }
  return tables;
}

// A table is dominated when another legal table is no worse on both real costs
// and strictly better on at least one of them. Dominated tables may not be used.
export function paretoFront(tables) {
  return tables.filter(t => !tables.some(o =>
    o !== t && o.totalBits <= t.totalBits && o.rightPeak <= t.rightPeak
    && (o.totalBits < t.totalBits || o.rightPeak < t.rightPeak)));
}

export function compliant(tables, capTotal, capPeak) {
  return tables.filter(t => t.totalBits <= capTotal && t.rightPeak <= capPeak);
}

// The counter adopts a table only under hard lines that leave a unique
// undominated choice; anything else is refused rather than guessed.
export function adopt(tables, capTotal, capPeak) {
  const legal = compliant(tables, capTotal, capPeak);
  const front = paretoFront(legal);
  if (front.length === 0) {
    const err = new RangeError(`No compliant prefix table under total<=${capTotal}, peak<=${capPeak}.`);
    err.code = 'NO_TABLE';
    throw err;
  }
  const minTotal = Math.min(...front.map(t => t.totalBits));
  const bestTotal = front.filter(t => t.totalBits === minTotal);
  const minPeak = Math.min(...bestTotal.map(t => t.rightPeak));
  const winners = bestTotal.filter(t => t.rightPeak === minPeak);
  if (winners.length !== 1) {
    const err = new RangeError('Hard lines do not resolve a unique undominated table.');
    err.code = 'AMBIGUOUS';
    throw err;
  }
  return winners[0];
}

// --- Continuous tape writer (resumable, no padding anywhere) ----------------

export function openWriter(seal, table) {
  assertIntactSeal(seal);
  const cells = ledger(seal);
  return {
    sealId: seal.id,
    sourceSerial: seal.source,
    tableSignature: table.signature,
    bits: '', // valid data bits only; header and seal number live elsewhere
    cursor: 0,
    cells,
    spans: [], // {index,x,y,leaf,gray,start,end} absolute bit addresses
    stamped: false,
  };
}

export function writeCell(writer) {
  if (writer.stamped) throw new RangeError('A stamped tape is closed.');
  if (writer.cursor >= writer.cells.length) throw new RangeError('Every leaf cell is already written.');
  const cell = writer.cells[writer.cursor];
  const table = writer._table;
  if (!table) throw new RangeError('Bind the code table before writing.');
  const word = table.codes.get(cell.gray);
  const start = writer.bits.length;
  writer.bits += word;
  writer.spans.push({...cell, start, end: writer.bits.length, bits: word});
  writer.cursor++;
  return writer;
}

export function bindTable(writer, table) {
  if (writer.tableSignature !== table.signature) throw new RangeError('A reel locks one table for its whole length.');
  writer._table = table;
  return writer;
}

export function writeSome(writer, count = writer.cells.length) {
  for (let i = 0; i < count && writer.cursor < writer.cells.length; i++) writeCell(writer);
  return writer;
}

// The right four cells of every row are short runs that are measured, never
// cached: the bit count is read off the actual written stream.
export function measureRightRuns(writer) {
  const runs = [];
  for (let y = 0; y < side; y++) {
    const fifth = writer.spans.find(s => s.x === 4 && s.y === y);
    const last = writer.spans.find(s => s.x === 7 && s.y === y);
    if (!fifth || !last) throw new RangeError(`Row ${y} is not fully written yet.`);
    runs.push({row: y, startBit: fifth.start, endBit: last.end, bits: last.end - fifth.start});
  }
  return runs;
}

export function stamp(writer) {
  if (writer.cursor !== writer.cells.length) throw new RangeError('Only a fully written reel may carry the tape seal.');
  if (writer.stamped) throw new RangeError('Tape already sealed.');
  writer.stamped = true;
  writer.tapeId = `${writer.sealId}::tape@${writer.bits.length}b`;
  return writer;
}

// Save / reopen: a half-written row resumes from the same seal, the same locked
// table and the same physical tape tail. Pre-scheduling is not issuing.
export function saveWriter(writer) {
  return JSON.stringify({
    version: 1,
    sealId: writer.sealId,
    sourceSerial: writer.sourceSerial,
    tableSignature: writer.tableSignature,
    bits: writer.bits,
    cursor: writer.cursor,
    spans: writer.spans,
    stamped: writer.stamped,
    tapeId: writer.tapeId ?? null,
  });
}

export function restoreWriter(text, table) {
  const data = JSON.parse(text);
  if (data.version !== 1) throw new RangeError('Unknown tape file version.');
  if (data.tableSignature !== table.signature) throw new RangeError('Resume requires the same locked code table.');
  const writer = {
    sealId: data.sealId,
    sourceSerial: data.sourceSerial,
    tableSignature: data.tableSignature,
    bits: data.bits,
    cursor: data.cursor,
    cells: null, // rebound against the live seal on resume
    spans: data.spans,
    stamped: data.stamped,
    tapeId: data.tapeId ?? undefined,
    _table: table,
  };
  writer.attachSeal = seal => {
    if (seal.id !== writer.sealId) throw new RangeError('Resume requires the same original seal.');
    assertIntactSeal(seal);
    const cells = ledger(seal);
    writer.cells = cells;
    for (const span of writer.spans) {
      const cell = cells[span.index];
      if (cell.gray !== span.gray || cell.leaf !== span.leaf) throw new RangeError('Tape tail does not match the sealed ledger.');
      if (table.codes.get(cell.gray) !== span.bits) throw new RangeError('Tape tail does not match the locked code table.');
    }
    return writer;
  };
  return writer;
}
