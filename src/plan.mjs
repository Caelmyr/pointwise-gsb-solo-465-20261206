import {compatible, rack} from './stock.mjs';
import {completion, hang, mount} from './play.mjs';
import {probe} from './probe.mjs';

export const ticketVersion = 'seal-hangers-ticket-v1';
const stateKey = s => `${s.hand ?? '_'}|${(s.occ ?? s.occupants).map(x => x ?? '_').join('')}|${(s.broken ?? []).join('.')}`;
const dominates = (a, b) => a.moves <= b.moves && a.breaks <= b.breaks && (a.moves < b.moves || a.breaks < b.breaks);

// All nondominated completing routes, computed on detached copies only.
// A planning call never touches a mounted board, so previews cannot consume real moves.
export function planRoutes(id) {
  const board = rack(id);
  const start = {hand: board.hand, occ: board.occupants.slice(), broken: []};
  const labels = new Map([[stateKey(start), [{moves: 0, breaks: 0, route: []}]]]);
  const queue = [start];
  const goals = [];
  const full = s => s.hand === null && new Set(s.occ).size === 7 &&
    s.occ.every((tag, i) => tag !== null && compatible(id, tag, i + 1));

  while (queue.length) {
    const s = queue.shift();
    const here = labels.get(stateKey(s));
    if (full(s)) {
      goals.push(...here.map(label => ({...label, finalOccupants: s.occ.slice()})));
      continue;
    }
    for (let hook = 1; hook <= 7; hook += 1) {
      if (!compatible(id, s.hand, hook)) continue;
      const i = hook - 1;
      const displaced = s.occ[i];
      const occ = s.occ.slice();
      occ[i] = s.hand;
      const breaksSeal = displaced !== null && hook === board.waxHook && !s.broken.includes(hook);
      const next = {hand: displaced, occ, broken: breaksSeal ? [...s.broken, hook] : s.broken};
      const nk = stateKey(next);
      const existing = labels.get(nk) ?? [];
      let added = false;
      for (const label of here) {
        const candidate = {moves: label.moves + 1, breaks: label.breaks + Number(breaksSeal), route: [...label.route, hook]};
        if (existing.some(e => dominates(e, candidate))) continue;
        for (let k = existing.length - 1; k >= 0; k -= 1) {
          if (dominates(candidate, existing[k])) existing.splice(k, 1);
        }
        if (!existing.some(e => e.moves === candidate.moves && e.breaks === candidate.breaks &&
          e.route.join() === candidate.route.join())) {
          existing.push(candidate);
          added = true;
        }
      }
      if (added && !labels.has(nk)) {
        labels.set(nk, existing);
        queue.push(next);
      }
    }
  }

  const front = goals.filter(g => !goals.some(o => o !== g && dominates(o, g)))
    .sort((a, b) => a.moves - b.moves || a.breaks - b.breaks);
  return {
    allSolutions: goals.map(({route, moves, breaks}) => ({route, moves, breaks})),
    front: front.map(({route, moves, breaks, finalOccupants}) => ({route, moves, breaks, finalOccupants})),
    shortestMoves: Math.min(...goals.map(g => g.moves)),
    fewestBreaks: Math.min(...goals.map(g => g.breaks)),
  };
}

// Walk a planned route on a detached mount; used to verify a route really completes.
export function simulate(id, route) {
  let state = mount(id);
  for (const hook of route) state = hang(state, hook);
  return {state, completed: completion(state), finalOccupants: state.occupants.slice(),
    moves: state.moves.length, breaks: state.broken.length};
}

// A competition ticket owns its own board and replay record, separate from any other shift file.
export function openTicket(id, route, name = 'competition-ticket') {
  const check = simulate(id, route);
  if (!check.completed) throw new RangeError('Only a route that really fills the rack can be ticketed.');
  return {version: ticketVersion, name, rack: id, plan: [...route], board: mount(id), actual: [], status: 'open'};
}

// Real execution: only the next planned hook advances; a wrong/off-route attempt changes nothing.
export function advanceTicket(ticket, hook) {
  if (ticket.status === 'complete') throw new RangeError('This ticket is already complete.');
  const expected = ticket.plan[ticket.actual.length];
  if (hook !== expected) {
    throw new RangeError(`Next planned hook is ${expected}; nothing moved.`);
  }
  const board = hang(ticket.board, hook); // play.hang itself rejects a non-fitting notch without mutating
  const actual = [...ticket.actual, hook];
  const status = actual.length === ticket.plan.length && completion(board) ? 'complete' : 'open';
  return {...ticket, board, actual, status};
}

export function packTicket(ticket) {
  return JSON.stringify({version: ticketVersion, name: ticket.name, rack: ticket.rack,
    plan: ticket.plan, actions: ticket.board.log, actual: ticket.actual, status: ticket.status}, null, 2) + '\n';
}

export function unpackTicket(text) {
  const saved = JSON.parse(text);
  if (saved?.version !== ticketVersion || !Array.isArray(saved.plan) || !Array.isArray(saved.actions)) {
    throw new RangeError('Use a Seal Hangers ticket file.');
  }
  let board = mount(saved.rack);
  for (const action of saved.actions) {
    if (action?.action === 'hang') board = hang(board, action.hook);
    else if (action?.action === 'probe') board = probe(board, action.tag, action.hook);
    else throw new RangeError('An unknown action is in this ticket file.');
  }
  const actual = board.moves.map(move => move.hook);
  if (actual.length > saved.plan.length || actual.some((hook, i) => hook !== saved.plan[i])) {
    throw new RangeError('Ticket actions do not follow its planned route.');
  }
  const status = actual.length === saved.plan.length && completion(board) ? 'complete' : 'open';
  return {version: ticketVersion, name: saved.name ?? 'competition-ticket', rack: saved.rack,
    plan: [...saved.plan], board, actual, status};
}
