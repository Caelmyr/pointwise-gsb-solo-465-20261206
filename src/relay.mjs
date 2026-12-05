import {compatible, hooks, tags} from './stock.mjs';
import {completion} from './play.mjs';

export const relayVersion = 'seal-hangers-relay-v1';
export const LAYERS = Object.freeze([0, 1]);

function permutationOfHooks(order) {
  return Array.isArray(order) && order.length === hooks.length &&
    order.every(h => hooks.includes(h)) && new Set(order).size === hooks.length;
}

// The wire from each left label goes to the actual hook it really hangs on.
// Upstream tags are never reordered: the match comes straight from the finished board.
export function wireMatch(board) {
  const occupants = board.occupants ?? [];
  const hasAllSeven = occupants.length === hooks.length &&
    occupants.every(tag => tag !== null && tags.includes(tag)) &&
    new Set(occupants).size === tags.length;
  if (!hasAllSeven || board.hand !== null) {
    const duplicateTags = occupants.length === hooks.length &&
      occupants.every(tag => tag !== null) && new Set(occupants).size !== tags.length;
    const err = new RangeError(duplicateTags
      ? 'The board does not carry the seven distinct real tags.'
      : 'This board is not a genuinely full rack; the relay cannot be built.');
    err.code = duplicateTags ? 'WRONG_TAGS' : 'NOT_FULL';
    throw err;
  }
  const match = {};
  for (const [index, tag] of occupants.entries()) {
    if (match[tag] !== undefined) {
      const err = new RangeError('The board does not carry the seven distinct real tags.');
      err.code = 'WRONG_TAGS';
      throw err;
    }
    if (!compatible(board.id, tag, index + 1)) {
      const err = new RangeError(`Tag ${tag} is not really compatible with hook ${index + 1}.`);
      err.code = 'WRONG_TAGS';
      throw err;
    }
    match[tag] = index + 1;
  }
  if (!completion(board)) {
    const err = new RangeError('This board is not a genuinely full rack; the relay cannot be built.');
    err.code = 'NOT_FULL';
    throw err;
  }
  return match;
}

function crossingEdges(match, rightOrder) {
  const rowOfHook = new Map(rightOrder.map((hook, row) => [hook, row]));
  const rightRow = tag => rowOfHook.get(match[tag]);
  const edges = [];
  for (let i = 0; i < tags.length; i += 1) {
    for (let j = i + 1; j < tags.length; j += 1) {
      const a = tags[i];
      const b = tags[j];
      // Left order is fixed A..G top-to-bottom; wires cross exactly when right rows are inverted.
      if (rightRow(a) > rightRow(b)) edges.push([a, b]);
    }
  }
  return {rightRow, edges};
}

function twoColor(edges) {
  const adj = Object.fromEntries(tags.map(tag => [tag, []]));
  for (const [a, b] of edges) {
    adj[a].push(b);
    adj[b].push(a);
  }
  const layer = {};
  const oddEdges = [];
  for (const start of tags) {
    if (layer[start] !== undefined) continue;
    layer[start] = 0;
    const queue = [start];
    while (queue.length) {
      const u = queue.shift();
      for (const v of adj[u]) {
        if (layer[v] === undefined) {
          layer[v] = layer[u] ^ 1;
          queue.push(v);
        } else if (layer[v] === layer[u] && !oddEdges.some(([x, y]) => (x === u && y === v) || (x === v && y === u))) {
          oddEdges.push([u, v]);
        }
      }
    }
  }
  return {layer, oddEdges};
}

function triangleCertificate(edges) {
  const set = new Set(edges.map(([a, b]) => `${a}|${b}`));
  const has = (a, b) => set.has(`${a}|${b}`) || set.has(`${b}|${a}`);
  for (let i = 0; i < tags.length; i += 1) {
    for (let j = i + 1; j < tags.length; j += 1) {
      for (let k = j + 1; k < tags.length; k += 1) {
        const a = tags[i];
        const b = tags[j];
        const c = tags[k];
        if (has(a, b) && has(b, c) && has(a, c)) return {pairwiseCrossing: [a, b, c], reason: `${a}, ${b}, ${c} cross pairwise, so three layers are required and two cannot hold them.`};
      }
    }
  }
  return null;
}

// Build a relay from a truly finished board and this station's independently read right end order.
export function buildRelay(board, rightOrder) {
  const match = wireMatch(board); // throws NOT_FULL / WRONG_TAGS first
  if (!permutationOfHooks(rightOrder)) {
    const err = new RangeError('The station needs all seven real hook ends, each read once.');
    err.code = 'MISSING_ENDS';
    throw err;
  }
  const {rightRow, edges} = crossingEdges(match, rightOrder);
  const {layer, oddEdges} = twoColor(edges);
  const feasible = oddEdges.length === 0;
  const groups = feasible
    ? LAYERS.map(l => tags.filter(tag => layer[tag] === l))
    : [null, null];
  const certificate = feasible ? null : (triangleCertificate(edges) ?? {pairwiseCrossing: null,
    reason: `The crossing graph is not bipartite; clashing edge ${oddEdges[0].join('=')} cannot be split over two layers.`});
  return {
    version: relayVersion,
    rack: board.id,
    rightOrder: [...rightOrder],
    match: {...match},
    rightRows: Object.fromEntries(tags.map(tag => [tag, rightRow(tag) + 1])),
    crossings: edges.map(([a, b]) => ({a, b})),
    feasible,
    // Unbuilt layers stay null: an unmade layer is never reported as an actual success.
    layers: groups,
    certificate,
    installed: false,
  };
}

export function markInstalled(relay) {
  if (!relay.feasible) throw new RangeError('Only a feasible two-layer relay can be installed.');
  return {...relay, installed: true};
}

function permutations(values) {
  if (values.length <= 1) return [values.slice()];
  const out = [];
  for (let i = 0; i < values.length; i += 1) {
    const rest = values.slice(0, i).concat(values.slice(i + 1));
    for (const tail of permutations(rest)) out.push([values[i], ...tail]);
  }
  return out;
}

// A partial station read: known rows plus one adjacent pair whose top/bottom order is unknown.
// Both readings are kept as candidates until this station supplies the deciding evidence.
export function buildPartialRelay(board, known, adjacentPair) {
  const match = wireMatch(board);
  const [low, high] = adjacentPair;
  if (!hooks.includes(low) || !hooks.includes(high)) {
    const err = new RangeError('The adjacent middle ends must be real hook numbers.');
    err.code = 'MISSING_ENDS';
    throw err;
  }
  if (known.length !== hooks.length || known.filter(h => h === null).length !== 2) {
    const err = new RangeError('Exactly two adjacent rows may be undecided.');
    err.code = 'MISSING_ENDS';
    throw err;
  }
  const fixedHooks = known.filter(h => h !== null);
  if (new Set(fixedHooks).size !== fixedHooks.length || fixedHooks.some(h => !hooks.includes(h)) ||
      fixedHooks.includes(low) || fixedHooks.includes(high)) {
    const err = new RangeError('The partial read conflicts with itself or names the unknown adjacent ends.');
    err.code = 'MISSING_ENDS';
    throw err;
  }
  const candidates = permutations([low, high]).map(pair => {
    const order = known.map(h => (h === null ? pair.shift() : h));
    return {order, relay: buildRelay(board, order)};
  });
  return {
    version: relayVersion,
    rack: board.id,
    known: [...known],
    adjacentPair: [low, high],
    candidates,
    unresolved: candidates.some(c => c.relay.feasible) && candidates.some(c => !c.relay.feasible)
      ? 'feasibility-pending-station-read'
      : candidates.every(c => c.relay.feasible) ? 'all-feasible' : 'all-blocked',
    // The rack's own hook numbering must never be substituted for this station read.
  };
}

export function packRelay(relay) {
  return JSON.stringify(relay, null, 2) + '\n';
}

export function unpackRelay(text) {
  const saved = JSON.parse(text);
  if (saved?.version !== relayVersion) throw new RangeError('Use a Seal Hangers relay file.');
  if (Array.isArray(saved.rightOrder) && saved.rightOrder.length === hooks.length) {
    if (!permutationOfHooks(saved.rightOrder)) throw new RangeError('The saved right order is not a real hook permutation.');
    return {
      version: relayVersion, rack: saved.rack, rightOrder: [...saved.rightOrder],
      match: {...saved.match}, rightRows: {...saved.rightRows},
      crossings: saved.crossings.map(c => ({...c})),
      feasible: Boolean(saved.feasible),
      layers: Array.isArray(saved.layers) ? saved.layers.map(g => (g ? [...g] : null)) : [null, null],
      certificate: saved.certificate ? {...saved.certificate} : null,
      installed: Boolean(saved.installed) && Boolean(saved.feasible),
    };
  }
  if (Array.isArray(saved.candidates)) {
    return {
      version: relayVersion, rack: saved.rack, known: [...saved.known],
      adjacentPair: [...saved.adjacentPair], unresolved: saved.unresolved,
      candidates: saved.candidates.map(c => ({order: [...c.order], relay: unpackRelay(JSON.stringify(c.relay))})),
    };
  }
  throw new RangeError('This relay file contains no station read.');
}
