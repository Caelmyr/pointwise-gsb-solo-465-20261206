import {Frac, frac, fracFromJSON, decimal} from './rational.mjs';

// One lockable woven pad sits under the pickup tray. The strong grain is one
// of the three listed unit directions; the weak grain is that direction
// rotated by a quarter turn.
export const grades = Object.freeze(['flat', 'U', 'V']);

const direction = {
  flat: {strong: [frac(1n), frac(0n)], weak: [frac(0n), frac(1n)]},
  U: {strong: [frac(4n, 5n), frac(3n, 5n)], weak: [frac(-3n, 5n), frac(4n, 5n)]},
  V: {strong: [frac(3n, 5n), frac(4n, 5n)], weak: [frac(-4n, 5n), frac(3n, 5n)]},
};

// The pulling force on each guided square grows linearly with the stroke p.
export const pulls = Object.freeze({
  B: [frac(3n), frac(4n)],
  C: [frac(-3n), frac(4n)],
});

export const ratings = Object.freeze({strong: frac(4n), weak: frac(3n)});
export const guards = Object.freeze({B: frac(1n, 4n), C: frac(3n, 10n)});
export const pieces = Object.freeze(['B', 'C']);

function dot(vector, axis) {
  return vector[0].mul(axis[0]).add(vector[1].mul(axis[1]));
}

// Signed pull factor: the stroke multiplies this by p before projection.
export function pullFactor(pieceId, grade) {
  if (!pieces.includes(pieceId)) throw new RangeError('Only the guided B and C squares carry pulls.');
  if (!grades.includes(grade)) throw new RangeError('Choose one of the three woven-pad grades.');
  const pull = pulls[pieceId];
  const grain = direction[grade];
  const strong = dot(pull, grain.strong).abs().div(ratings.strong);
  const weak = dot(pull, grain.weak).abs().div(ratings.weak);
  return strong.add(weak);
}

// Consumption of the shared shear capacity at stroke p.
export function usage(pieceId, grade, p) {
  p = Frac.of(p);
  return pullFactor(pieceId, grade).mul(p);
}

// First stroke at which the square actually starts sliding.
export function startStroke(pieceId, grade) {
  return frac(1n).div(pullFactor(pieceId, grade));
}

// Accumulated ruler distance slid along the guide at stroke p:
// integral over [0,p] of max(0, k*q - 1) dq.
export function slideAt(pieceId, grade, p) {
  p = Frac.of(p);
  if (p.isZero) return frac(0n);
  const k = pullFactor(pieceId, grade);
  const start = frac(1n).div(k);
  if (p.compare(start) <= 0) return frac(0n);
  const span = p.sub(start);
  // (k/2) * (p - start)^2
  return k.div(2n).mul(span.mul(span));
}

// Left-Riemann segmented tally exactly as the work card phrases it: on every
// small segment, the part of consumption above one times the segment stroke
// is added. Used as the independently implemented cross-check of the
// analytic integral and for shift-checkpoint evidence.
export function segmentedSlide(pieceId, grade, p, steps = 20000) {
  p = Frac.of(p);
  const k = pullFactor(pieceId, grade);
  const dp = p.div(BigInt(steps));
  let total = frac(0n);
  for (let i = 0; i < steps; i += 1) {
    const q = dp.mul(BigInt(i));
    const over = k.mul(q).sub(1n);
    if (over.compare(0n) > 0) total = total.add(over.mul(dp));
  }
  return total;
}

function sqrtApprox(radicand) {
  let x = Math.sqrt(radicand);
  // Two Newton refinements guard against sloppy platform roots.
  for (let i = 0; i < 2; i += 1) x = (x + radicand / x) / 2;
  return x;
}

// Stroke at which the square crosses its guard lip for the first time.
// Returns null when the full stroke never reaches the lip. Crossing exactly
// on the lip still keeps the square on the carrier.
export function crossingStroke(pieceId, grade) {
  const k = pullFactor(pieceId, grade);
  const guard = guards[pieceId];
  const finalSlide = slideAt(pieceId, grade, frac(1n));
  if (finalSlide.compare(guard) <= 0) return null;
  // S(p)=g  =>  p = (1 + sqrt(2 k g)) / k, with p > 1/k.
  const under = k.mul(guard).mul(2n).toNumber();
  return (1 + sqrtApprox(under)) / k.toNumber();
}

export function gradeSummary(grade) {
  const rows = pieces.map(pieceId => {
    const k = pullFactor(pieceId, grade);
    const start = startStroke(pieceId, grade);
    const total = slideAt(pieceId, grade, frac(1n));
    const guard = guards[pieceId];
    const dropped = total.compare(guard) > 0;
    const crossing = crossingStroke(pieceId, grade);
    return {
      piece: pieceId,
      k: k.toJSON(),
      startStroke: start.toJSON(),
      totalSlide: total.toJSON(),
      guard: guard.toJSON(),
      remaining: (dropped ? frac(0n) : guard.sub(total)).toJSON(),
      status: dropped ? 'dropped' : 'retained',
      crossing: crossing === null ? null : Number(crossing.toFixed(6)),
    };
  });
  return {
    grade,
    rows,
    retainsBoth: rows.every(row => row.status === 'retained'),
  };
}

export function describeGrade(summary) {
  return summary.rows.map(row =>
    `${row.piece}: start p=${decimal(fracFromJSON(row.startStroke), 4)}, ` +
    `slide=${decimal(fracFromJSON(row.totalSlide), 4)}, ` +
    `${row.status === 'dropped' ? `dropped at p=${row.crossing}` : `remaining lip=${decimal(fracFromJSON(row.remaining), 4)}`}`
  );
}
