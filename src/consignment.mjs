import {Frac, frac, fracFromJSON} from './rational.mjs';
import {grades, guards, pieces, pullFactor, slideAt, segmentedSlide, crossingStroke} from './mat.mjs';

export const CHECKPOINT = frac(3n, 4n);
export const FULL_STROKE = frac(1n);

function freshPiece(pieceId) {
  return {
    piece: pieceId,
    slide: frac(0n).toJSON(),
    status: 'guided', // guided -> sliding -> retained | dropped
    startedAt: null,
    crossing: null, // recorded once, with lip ruler position and stroke p
  };
}

// A consignment can only be opened on top of a real trolley pass that
// actually delivered B and C into the pickup tray. A and D remain on the
// original carrier and can never enter the new tray.
export function openConsignment(bench) {
  if (!bench?.pass) throw new RangeError('ORIGIN | open the consignment only after a real trolley pass.');
  const {pickup, original} = bench.pass;
  if (!pickup.includes('B') || !pickup.includes('C')) {
    throw new RangeError('ORIGIN | only B and C that truly fell into the pickup tray may be consigned.');
  }
  if (original.some(id => id === 'B' || id === 'C')) {
    throw new RangeError('ORIGIN | a guided square cannot be both on the original carrier and the new tray.');
  }
  const origin = {
    stockId: bench.stockId,
    vacuum: [...bench.vacuum],
    original: [...original],
    pickup: [...pickup],
  };
  return {
    schema: 'vacuum-tray-consignment@1',
    origin,
    grade: null,
    stroke: frac(0n).toJSON(),
    pieces: Object.fromEntries(pieces.map(id => [id, freshPiece(id)])),
    completed: false,
    events: [{type: 'open', origin: structuredClone(origin)}],
  };
}

export function previewConsignment(consignment, grade) {
  if (!grades.includes(grade)) throw new RangeError('Choose one of the three woven-pad grades.');
  const from = fracFromJSON(consignment.stroke);
  return {
    grade,
    locked: consignment.grade,
    fromStroke: from.toJSON(),
    projected: pieces.map(pieceId => {
      const k = pullFactor(pieceId, grade);
      const start = frac(1n).div(k);
      const total = slideAt(pieceId, grade, FULL_STROKE);
      const guard = guards[pieceId];
      const dropped = total.compare(guard) > 0;
      const crossing = crossingStroke(pieceId, grade);
      return {
        piece: pieceId,
        k: k.toJSON(),
        startStroke: start.toJSON(),
        finalSlide: total.toJSON(),
        guard: guard.toJSON(),
        remaining: (dropped ? frac(0n) : guard.sub(total)).toJSON(),
        status: dropped ? 'dropped' : 'retained',
        crossing: crossing === null ? null : Number(crossing.toFixed(6)),
      };
    }),
    note: 'preview moves no square and locks no grain',
  };
}

export function lockGrade(consignment, grade) {
  if (consignment.grade) throw new RangeError('Each consignment locks exactly one grain direction.');
  if (!grades.includes(grade)) throw new RangeError('Choose one of the three woven-pad grades.');
  if (consignment.completed) throw new RangeError('This consignment already reached the station.');
  return {
    ...structuredClone(consignment),
    grade,
    events: [...consignment.events, {type: 'lock', grade}],
  };
}

function advancePiece(record, pieceId, grade, from, to) {
  const next = structuredClone(record);
  const k = pullFactor(pieceId, grade);
  const start = frac(1n).div(k);
  if (next.startedAt === null && from.compare(start) < 0 && to.compare(start) > 0) {
    next.startedAt = start.toJSON();
  } else if (next.startedAt === null && to.compare(start) >= 0) {
    next.startedAt = start.toJSON();
  }
  if (next.status === 'guided' && next.startedAt) next.status = 'sliding';
  if (next.status === 'dropped') return next; // a boxed square never returns to the tray
  const crossing = crossingStroke(pieceId, grade);
  if (crossing !== null && to.toNumber() > crossing && from.toNumber() <= crossing) {
    // First crossing recorded once: lip ruler position and the stroke.
    next.status = 'dropped';
    next.slide = guards[pieceId].toJSON();
    next.crossing = {
      stroke: Number(crossing.toFixed(6)),
      lip: guards[pieceId].toJSON(),
      note: 'first and only lip crossing; later slides cannot put the square back',
    };
    return next;
  }
  // Resume from the ruler distance already accumulated: the added distance is
  // the analytic slide gained over this push interval.
  const before = fracFromJSON(next.slide);
  const gained = slideAt(pieceId, grade, to).sub(slideAt(pieceId, grade, from));
  next.slide = before.add(gained).toJSON();
  return next;
}

function requireOpen(consignment) {
  if (!consignment.grade) throw new RangeError('Lock one woven-pad grain before pushing.');
  if (consignment.completed) throw new RangeError('This consignment already reached the station.');
}

export function pushConsignment(consignment, to) {
  requireOpen(consignment);
  to = Frac.of(to);
  const from = fracFromJSON(consignment.stroke);
  if (to.compare(from) <= 0) throw new RangeError('A push must advance the stroke forward.');
  if (to.compare(FULL_STROKE) > 0) throw new RangeError('The stroke ends at the receiving stop (p = 1).');
  const nextPieces = Object.fromEntries(pieces.map(pieceId =>
    [pieceId, advancePiece(consignment.pieces[pieceId], pieceId, consignment.grade, from, to)]));
  const event = {
    type: 'push',
    from: from.toJSON(),
    to: to.toJSON(),
    slides: Object.fromEntries(pieces.map(pieceId => [pieceId, nextPieces[pieceId].slide])),
    statuses: Object.fromEntries(pieces.map(pieceId => [pieceId, nextPieces[pieceId].status])),
  };
  const next = {
    ...structuredClone(consignment),
    stroke: to.toJSON(),
    pieces: nextPieces,
    completed: to.compare(FULL_STROKE) === 0,
    events: [...consignment.events, event],
  };
  if (next.completed) {
    // At the stop, every guided square is either boxed or retained on the
    // carrier. Exactly resting on the lip is retained, not dropped.
    pieces.forEach(pieceId => {
      if (next.pieces[pieceId].status === 'guided' || next.pieces[pieceId].status === 'sliding') {
        next.pieces[pieceId].status = 'retained';
      }
    });
    next.events.at(-1).statuses = Object.fromEntries(pieces.map(pieceId =>
      [pieceId, next.pieces[pieceId].status]));
    if (!next.events.some(event => event.type === 'complete')) {
      next.events.push({type: 'complete', result: resultOf(next)});
    }
  }
  if (to.compare(CHECKPOINT) === 0) {
    // Independent small-segment evidence of the accumulated ruler distance.
    next.events.push({
      type: 'checkpoint',
      stroke: CHECKPOINT.toJSON(),
      analytic: Object.fromEntries(pieces.map(pieceId =>
        [pieceId, slideAt(pieceId, consignment.grade, CHECKPOINT).toJSON()])),
      segmented: Object.fromEntries(pieces.map(pieceId =>
        [pieceId, segmentedSlide(pieceId, consignment.grade, CHECKPOINT).toJSON()])),
      note: 'shift saved at 3/4; reopening resumes from these ruler distances',
    });
  }
  if (next.completed) {
    next.events.push({type: 'complete', result: resultOf(next)});
  }
  return next;
}

export function resultOf(consignment) {
  return {
    grade: consignment.grade,
    retained: pieces.filter(id => consignment.pieces[id].status !== 'dropped'),
    dropped: pieces.filter(id => consignment.pieces[id].status === 'dropped')
      .map(id => ({piece: id, crossing: consignment.pieces[id].crossing})),
    ruler: Object.fromEntries(pieces.map(id => [id, consignment.pieces[id].status === 'dropped'
      ? null : consignment.pieces[id].slide])),
  };
}

// Rebuild a consignment from its ledger to make saved shifts replayable.
export function replayConsignment(events) {
  if (!Array.isArray(events) || events.length === 0 || events[0].type !== 'open') {
    throw new RangeError('SHIFT | a consignment ledger must open with its origin event.');
  }
  let state = openConsignment({
    stockId: events[0].origin.stockId,
    vacuum: events[0].origin.vacuum,
    pass: {original: events[0].origin.original, pickup: events[0].origin.pickup},
  });
  for (const event of events.slice(1)) {
    if (event.type === 'lock') state = lockGrade(state, event.grade);
    else if (event.type === 'push') state = pushConsignment(state, fracFromJSON(event.to));
    else if (event.type === 'checkpoint' || event.type === 'complete') continue;
    else throw new RangeError(`SHIFT | unknown consignment event ${event.type}.`);
  }
  return state;
}

export function saveConsignment(consignment) {
  return JSON.stringify(consignment, null, 2) + '\n';
}

export function openConsignmentFile(text) {
  const file = JSON.parse(text);
  if (file?.schema !== 'vacuum-tray-consignment@1') throw new RangeError('Open a transfer-consignment shift file.');
  const replayed = replayConsignment(file.events);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(replayed.pieces, file.pieces) || !same(replayed.stroke, file.stroke) ||
      replayed.grade !== file.grade || replayed.completed !== file.completed) {
    throw new RangeError('SHIFT | the saved ruler distances disagree with the ledger replay.');
  }
  return replayed;
}

// Receiving-side provenance check against the original bench evidence.
export function verifyOrigin(consignment, bench) {
  if (!bench?.pass) throw new RangeError('PROVENANCE | no original trolley receipt is on file.');
  const origin = consignment.origin;
  if (origin.stockId !== bench.stockId) throw new RangeError('PROVENANCE | original carrier identity mismatch.');
  if (JSON.stringify(origin.vacuum) !== JSON.stringify(bench.vacuum)) {
    throw new RangeError('PROVENANCE | original four gauges mismatch.');
  }
  if (JSON.stringify([...origin.pickup].sort()) !== JSON.stringify([...bench.pass.pickup].sort())) {
    throw new RangeError('PROVENANCE | pickup piece identities mismatch.');
  }
  if (JSON.stringify([...origin.original].sort()) !== JSON.stringify([...bench.pass.original].sort())) {
    throw new RangeError('PROVENANCE | original-tray pieces mismatch.');
  }
  const reallyMoved = pieces.every(id => bench.pass.pickup.includes(id) && !bench.pass.original.includes(id));
  if (!reallyMoved) throw new RangeError('PROVENANCE | the real B and C transfer cannot be confirmed.');
  return true;
}
