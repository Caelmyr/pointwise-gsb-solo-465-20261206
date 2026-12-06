// Independent page heads read one continuous tape through fixed seamless page
// windows (56 bits or 55 bits). Each gray's whole codeword must lie inside one
// actual page. When a word would straddle a page boundary the head stops in
// front of that word, leaves the original cell and its real bit address on the
// ticket, and rejects the intake. The head only ever looks at tape bits and
// the separately registered fixed header; it never consults the expanded image.

import {CELLS} from './tape.mjs';

export const HEADS = Object.freeze({
  h56: {key: 'h56', serial: 'PH-56', pageBits: 56},
  h55: {key: 'h55', serial: 'PH-55', pageBits: 55},
});

export function mountHead(headKey, sealId, tapeId) {
  const head = HEADS[headKey];
  if (!head) throw new RangeError('Mount an independent 56-bit or 55-bit page head.');
  return {
    key: head.key,
    serial: head.serial,
    pageBits: head.pageBits,
    sealId,
    tapeId,
    position: 0, // absolute bit cursor on the common tape
    pageIndex: 0,
    pages: [],
    cells: [],
    stopped: null,
    verdict: null,
  };
}

// Read until a page boundary decision is needed for the next word. Returns the
// updated head; a straddle is recorded on head.stopped and the intake rejects.
// The head decides from bits plus the locked table: the whole codeword must fit
// inside the remaining page window, with no half-codeword carried between pages.
export function readPage(head, tapeBits, codes, cells) {
  if (head.verdict) throw new RangeError('This head has already closed its intake.');
  const pageStart = head.position;
  const pageEnd = Math.min(head.position + head.pageBits, tapeBits.length);
  let cursor = pageStart;
  while (cursor < pageEnd) {
    const cell = cells[head.cells.length];
    const window = tapeBits.slice(cursor, pageEnd);
    const match = [...codes.entries()].find(([, word]) => window.startsWith(word));
    if (!match) {
      // The next word starts inside this page but finishes past the boundary.
      head.stopped = {
        reason: 'straddle',
        cell,
        bitAddress: cursor,
        pageIndex: head.pageIndex,
        pageStart,
        pageEnd,
        spareBits: pageEnd - cursor,
      };
      head.pages.push({index: head.pageIndex, startBit: pageStart, endBit: cursor, short: cursor === pageStart});
      head.verdict = 'reject';
      return head;
    }
    const [gray, word] = match;
    if (cell.gray !== gray) {
      // The stream decodes to a different gray than the tape's own cell
      // ledger: the tape is bad. The expanded image is never used to repair it.
      head.stopped = {
        reason: 'mismatch',
        cell,
        bitAddress: cursor,
        decodedGray: gray,
        expectedGray: cell.gray,
        pageIndex: head.pageIndex,
        pageStart,
        pageEnd,
      };
      head.pages.push({index: head.pageIndex, startBit: pageStart, endBit: cursor});
      head.verdict = 'reject';
      return head;
    }
    head.cells.push({...cell, startBit: cursor, endBit: cursor + word.length, code: word});
    cursor += word.length;
  }
  head.pages.push({index: head.pageIndex, startBit: pageStart, endBit: cursor});
  head.position = cursor;
  head.pageIndex++;
  if (cursor === tapeBits.length) {
    head.verdict = head.cells.length === CELLS ? 'accept' : 'reject';
  }
  return head;
}

// The head only sees tape bits plus the code table reconstructed from the
// fixed header. The cell metadata comes from the tape's own span log (its
// sealed-leaf annotations), never from the expanded image.
export function readAll(headKey, tapeBits, codes, cells, sealId, tapeId) {
  const head = mountHead(headKey, sealId, tapeId);
  while (!head.verdict) readPage(head, tapeBits, codes, cells);
  return head;
}

// After a full read, every decoded cell must trace back, cell by cell, to the
// original sealed gray and leaf at the same X+/Y+ address.
export function verifyAgainstSeal(head, sealCells) {
  if (head.verdict !== 'accept') throw new RangeError('Only a fully read tape can be cell-verified.');
  const failures = [];
  for (let i = 0; i < sealCells.length; i++) {
    const got = head.cells[i];
    const want = sealCells[i];
    if (!got || got.gray !== want.gray || got.leaf !== want.leaf || got.x !== want.x || got.y !== want.y) {
      failures.push({index: i, want, got: got ?? null});
    }
  }
  return {ok: failures.length === 0, failures};
}

export function ticket(head) {
  const base = {
    version: 1,
    head: head.serial,
    pageBits: head.pageBits,
    sealId: head.sealId,
    tapeId: head.tapeId,
    verdict: head.verdict,
    cellsRead: head.cells.length,
    pages: head.pages,
  };
  if (head.stopped) base.stop = head.stopped;
  return base;
}

// A head whose page width was never confirmed reads nothing and stays pending;
// its ticket is held for later completion and cannot close the intake.
export function pendingTicket(headKey, sealId, tapeId) {
  const head = HEADS[headKey];
  return {
    version: 1,
    head: head ? head.serial : 'unknown-head',
    sealId,
    tapeId,
    verdict: 'pending',
    note: 'Page head not clearly read; ticket held for completion.',
  };
}
