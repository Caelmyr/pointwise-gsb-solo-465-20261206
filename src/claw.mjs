import {Frac, frac, fracFromJSON, maxFrac, minFrac, midpoint, decimal} from './rational.mjs';
import {pieces} from './mat.mjs';

export const ROD_MIN = frac(0n);
export const ROD_MAX = frac(1n, 2n);
export const TOLERANCE = frac(1n, 8n);

function targetOf(pieceId, ruler, extensionC) {
  const position = fracFromJSON(ruler[pieceId]);
  if (pieceId === 'C') return position.add(extensionC);
  return position;
}

// One shared rod moves both claws to the same ruler position in [0, 1/2].
// A claw can reach a target when their distance is at most 1/8.
export function commonRange(ruler, extensionC) {
  extensionC = Frac.of(extensionC);
  const windows = pieces.map(pieceId => {
    const target = targetOf(pieceId, ruler, extensionC);
    return {
      piece: pieceId,
      target: target.toJSON(),
      low: maxFrac(ROD_MIN, target.sub(TOLERANCE)),
      high: minFrac(ROD_MAX, target.add(TOLERANCE)),
    };
  });
  const low = maxFrac(...windows.map(window => window.low));
  const high = minFrac(...windows.map(window => window.high));
  return {
    windows,
    low: low.toJSON(),
    high: high.toJSON(),
    feasible: low.compare(high) <= 0,
    suggested: low.compare(high) <= 0 ? midpoint(low, high).toJSON() : null,
  };
}

export function inspect(consignment, extensionC) {
  extensionC = Frac.of(extensionC ?? 0n);
  if (extensionC.compare(0n) < 0) throw new RangeError('MEASURE | the C-claw extra reach cannot be negative.');
  const dropped = pieces.filter(id => consignment.pieces[id].status === 'dropped');
  if (dropped.length) {
    return {ok: false, reason: 'DROPPED', detail: `real piece in the supplementary box: ${dropped.join(', ')}`};
  }
  const ruler = Object.fromEntries(pieces.map(id => [id, consignment.pieces[id].slide]));
  if (pieces.some(id => fracFromJSON(ruler[id]).compare(ROD_MAX) > 0)) {
    return {ok: false, reason: 'OUT OF RULER', detail: 'a real slide sits beyond the shared rod range'};
  }
  const range = commonRange(ruler, extensionC);
  if (!range.feasible) {
    return {ok: false, reason: 'NO COMMON POSITION', range,
      detail: 'the shared rod cannot keep both claws within 1/8 of their targets'};
  }
  return {ok: true, range, ruler, extensionC: extensionC.toJSON(),
    detail: 'a common rod position can lift both retained squares'};
}

// Run the same real retained set on the e = 0 and e = 3/10 receiving sites.
export function siteTrials(consignment) {
  const dropped = pieces.filter(id => consignment.pieces[id].status === 'dropped');
  if (dropped.length) {
    return {ok: false, reason: 'DROPPED', detail: 'boxed pieces cannot be tried at the receiving claws'};
  }
  const ruler = Object.fromEntries(pieces.map(id => [id, consignment.pieces[id].slide]));
  return {
    ruler,
    sites: [frac(0n), frac(3n, 10n)].map(extension => ({
      extensionC: extension.toJSON(),
      ...commonRange(ruler, extension),
    })),
  };
}

// Actually move the shared rod to one ruler position and close the claws.
export function closeClaws(consignment, extensionC, rodPosition) {
  const check = inspect(consignment, extensionC);
  if (!check.ok) return {...check, closed: false};
  const rod = Frac.of(rodPosition);
  if (rod.compare(ROD_MIN) < 0 || rod.compare(ROD_MAX) > 0) {
    return {ok: false, closed: false, reason: 'ROD RANGE', detail: 'the rod only travels between 0 and 1/2'};
  }
  const windows = check.range.windows;
  const outside = windows.find(window => {
    const target = fracFromJSON(window.target);
    return rod.sub(target).abs().compare(TOLERANCE) > 0;
  });
  if (outside) {
    return {ok: false, closed: false, reason: 'NO COMMON POSITION',
      detail: `the ${outside.piece} claw cannot reach at that rod position`};
  }
  const gaps = Object.fromEntries(windows.map(window =>
    [window.piece, rod.sub(fracFromJSON(window.target)).abs().toJSON()]));
  return {
    ok: true,
    closed: true,
    reason: null,
    rodPosition: rod.toJSON(),
    extensionC: fracFromJSON(check.extensionC).toJSON(),
    gaps,
    delivered: [...pieces],
    receipt: {
      family: 'DM-01-receipt',
      stockId: consignment.origin.stockId,
      grade: consignment.grade,
      extensionC: fracFromJSON(check.extensionC).toJSON(),
      rodPosition: rod.toJSON(),
      targets: Object.fromEntries(windows.map(window => [window.piece, window.target])),
      gaps,
      ruler: check.ruler,
      origin: structuredClone(consignment.origin),
      dropped: [],
    },
  };
}

export function describeRange(range) {
  if (!range.feasible) return 'no common rod position';
  return `[${decimal(fracFromJSON(range.low), 4)}, ${decimal(fracFromJSON(range.high), 4)}]`;
}
