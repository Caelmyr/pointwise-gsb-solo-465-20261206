// Scratch exploration: sealed Maple ledger, code-table enumeration, costs, pager.
import * as stock from '../src/stock.mjs';
import * as tree from '../src/tree.mjs';
import * as master from '../src/master.mjs';

const side = stock.side;
const plate = master.seal(
  ['0', '1'].reduce(master.refine, master.capture(master.mount('maple', 'desk-explore')))
);
const seal = plate.seal;
const pixels = seal.pixels;
console.log('seal id:', seal.id);
console.log('leaves:', seal.leaves.map(l => `${l.key}@(${l.x},${l.y})s${l.size}=${l.value}`));
console.log('rows:');
for (let y = 0; y < side; y++) console.log(pixels.slice(y * 8, y * 8 + 8).join(','));

const grays = [...new Set(pixels)].sort((a, b) => a - b);
const freq = new Map(grays.map(g => [g, pixels.filter(v => v === g).length]));
console.log('grays:', grays.map(g => `${g}:${freq.get(g)}`).join(' '));

// canonical codewords: ordered by (length, gray); start all-zero, increment, shift on length change
export function canonical(grays, lens) {
  const order = grays.slice().sort((a, b) => lens.get(a) - lens.get(b) || a - b);
  const codes = new Map();
  let code = 0, prev = null;
  for (const g of order) {
    const L = lens.get(g);
    if (prev === null) code = 0;
    else code = (code + 1) << (L - prev);
    codes.set(g, code.toString(2).padStart(L, '0'));
    prev = L;
  }
  return codes;
}

// enumerate all length vectors 1..5 satisfying Kraft
function* vectors(n, maxL) {
  const v = Array(n).fill(1);
  while (true) {
    yield v.slice();
    let i = n - 1;
    while (i >= 0 && v[i] === maxL) { v[i] = 1; i--; }
    if (i < 0) return;
    v[i]++;
  }
}
const kraft = v => v.reduce((s, L) => s + 2 ** -L, 0);

const tables = [];
for (const v of vectors(grays.length, 5)) {
  if (Math.abs(kraft(v) - 1) > 1e-12) continue;
  const lens = new Map(grays.map((g, i) => [g, v[i]]));
  const codes = canonical(grays, lens);
  let total = 0;
  const right = [];
  for (let y = 0; y < 8; y++) {
    const row = pixels.slice(y * 8, y * 8 + 8);
    total += row.reduce((s, g) => s + lens.get(g), 0);
    right.push(row.slice(4).reduce((s, g) => s + lens.get(g), 0));
  }
  tables.push({ lens: v, total, peak: Math.max(...right), right, codes });
}
console.log('legal Kraft tables:', tables.length);

const pareto = tables.filter(t => !tables.some(o =>
  o !== t && o.total <= t.total && o.peak <= t.peak && (o.total < t.total || o.peak < t.peak)));
pareto.sort((a, b) => a.total - b.total || a.peak - b.peak);
console.log('Pareto frontier:');
for (const t of pareto) {
  console.log(`  lens{${grays.map((g, i) => `${g}:${t.lens[i]}`).join(' ')}} total=${t.total} peak=${t.peak}`);
}
for (const [capT, capP] of [[192, 12], [192, 10], [192, 8], [191, 8]]) {
  const ok = tables.filter(t => t.total <= capT && t.peak <= capP)
    .sort((a, b) => a.total - b.total || a.peak - b.peak);
  console.log(`regime total<=${capT}, peak<=${capP}: survivors=${ok.length}`,
    ok.slice(0, 4).map(t => `(total=${t.total},peak=${t.peak})`).join(' '));
}
