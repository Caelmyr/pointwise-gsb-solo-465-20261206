import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceTicket, openTicket, packTicket, planRoutes, simulate, unpackTicket} from '../src/plan.mjs';
import {completion, hang, mount} from '../src/play.mjs';
import {rack} from '../src/stock.mjs';

test('plan | linen offers exactly the two nondominated routes and nothing dominates them', () => {
  const plan = planRoutes('linen');
  assert.equal(plan.shortestMoves, 2);
  assert.equal(plan.fewestBreaks, 0);
  assert.deepEqual(plan.front.map(r => r.route), [[1, 7], [2, 4, 5, 7]]);
  assert.deepEqual(plan.front.map(r => [r.moves, r.breaks]), [[2, 1], [4, 0]]);
  for (const solution of plan.allSolutions) {
    assert.ok(plan.front.some(f =>
      (f.moves <= solution.moves && f.breaks <= solution.breaks)) ||
      plan.front.some(f => f.moves === solution.moves && f.breaks === solution.breaks));
  }
  // No (2,0) or better route exists in the full solution set.
  assert.equal(plan.allSolutions.some(s => s.moves <= 2 && s.breaks === 0), false);
  assert.equal(plan.allSolutions.some(s => s.breaks === 0 && s.moves < 4), false);
});

test('plan | planning mutates no mounted board: previews consume zero real moves', () => {
  const live = mount('linen');
  const snapshot = JSON.stringify(live);
  planRoutes('linen');
  simulate('linen', [1, 7]);
  simulate('linen', [2, 4, 5, 7]);
  assert.equal(JSON.stringify(live), snapshot);
  assert.deepEqual(live.moves, []);
});

test('plan | the short route really breaks the old seal once and hangs G on the empty hook', () => {
  const sim = simulate('linen', [1, 7]);
  assert.ok(sim.completed);
  assert.deepEqual(sim.finalOccupants, ['A', 'B', 'E', 'D', 'F', 'C', 'G']);
  assert.equal(sim.moves, 2);
  assert.equal(sim.breaks, 1);
  const state = mount('linen');
  const first = hang(state, 1);
  assert.equal(first.hand, 'G'); // the sealed G is pushed into the hand
  assert.deepEqual(first.broken, [1]);
  assert.equal(first.occupants[6], null); // hook 7 stays empty until the real fill
});

test('plan | the seal-preserving route uses four moves and leaves the wax intact', () => {
  const sim = simulate('linen', [2, 4, 5, 7]);
  assert.ok(sim.completed);
  assert.deepEqual(sim.finalOccupants, ['G', 'A', 'E', 'B', 'D', 'C', 'F']);
  assert.equal(sim.breaks, 0);
});

test('plan | lichen has no completing route at all', () => {
  const plan = planRoutes('lichen');
  assert.deepEqual(plan.front, []);
  assert.deepEqual(plan.allSolutions, []);
  assert.throws(() => openTicket('lichen', [1, 2]), /really fills/);
});

test('ticket | a short-route ticket runs for real and counts the seal break exactly once', () => {
  const ticket = openTicket('linen', [1, 7], 'short-shift');
  const one = advanceTicket(ticket, 1);
  assert.equal(one.status, 'open');
  assert.deepEqual(one.actual, [1]);
  assert.equal(one.board.hand, 'G');
  assert.deepEqual(one.board.broken, [1]);
  // Re-passing hook 1 cannot be charged twice (and is off-route anyway).
  assert.throws(() => advanceTicket(one, 1), /Next planned hook is 7/);
  assert.deepEqual(one.board.moves.length, 1);
  const done = advanceTicket(one, 7);
  assert.equal(done.status, 'complete');
  assert.ok(completion(done.board));
  assert.deepEqual(done.board.broken, [1]);
});

test('ticket | a wrong or off-route hook moves nothing on the real board', () => {
  const ticket = openTicket('linen', [2, 4, 5, 7], 'seal-shift');
  assert.throws(() => advanceTicket(ticket, 3), /Next planned hook is 2/);
  assert.deepEqual(ticket.board.occupants, [...rack('linen').occupants]);
  assert.equal(ticket.board.hand, 'A');
  // A genuinely incompatible notch is also rejected without any move.
  assert.throws(() => hang(ticket.board, 4), /does not fit/);
  assert.equal(ticket.board.moves.length, 0);
});

test('ticket | the seal route saved after two real moves reopens with D in hand and wax intact', () => {
  let ticket = openTicket('linen', [2, 4, 5, 7], 'seal-shift');
  ticket = advanceTicket(ticket, 2);
  ticket = advanceTicket(ticket, 4);
  assert.equal(ticket.board.hand, 'D'); // the exact hand required on the new page
  assert.deepEqual(ticket.board.broken, []); // old seal still unbroken
  const reopened = unpackTicket(packTicket(ticket));
  assert.deepEqual(reopened, ticket);
  const finished = [5, 7].reduce(advanceTicket, reopened);
  assert.equal(finished.status, 'complete');
  assert.ok(completion(finished.board));
  assert.deepEqual(finished.board.broken, []);
});

test('ticket | short and seal shift files reopen independently with their own hand and seal records', () => {
  const short = advanceTicket(advanceTicket(openTicket('linen', [1, 7], 'short'), 1), 7);
  let seal = openTicket('linen', [2, 4, 5, 7], 'seal');
  seal = advanceTicket(advanceTicket(seal, 2), 4);
  const shortBack = unpackTicket(packTicket(short));
  const sealBack = unpackTicket(packTicket(seal));
  assert.equal(shortBack.name, 'short');
  assert.equal(sealBack.name, 'seal');
  assert.equal(shortBack.board.hand, null);
  assert.equal(sealBack.board.hand, 'D');
  assert.deepEqual(shortBack.board.broken, [1]);
  assert.deepEqual(sealBack.board.broken, []);
});

test('ticket | an edited ticket cannot smuggle an off-route or fake action past replay', () => {
  const data = JSON.parse(packTicket(openTicket('linen', [1, 7])));
  data.actions = [{action: 'hang', hook: 2}];
  assert.throws(() => unpackTicket(JSON.stringify(data)), /planned route/);
  data.actions = [{action: 'sign'}];
  assert.throws(() => unpackTicket(JSON.stringify(data)), /unknown action/);
});

test('ticket | replay never double-charges the seal when the same wax hook is revisited', () => {
  const state = [1, 1, 1].reduce(hang, mount('linen'));
  assert.deepEqual(state.broken, [1]);
  assert.deepEqual(state.moves.map(m => m.breaks), [true, false, false]);
});

test('ticket | a reopened sealed ticket still records exactly one broken seal at the end', () => {
  const done = [5, 7].reduce(advanceTicket,
    unpackTicket(packTicket([2, 4].reduce(advanceTicket, openTicket('linen', [2, 4, 5, 7])))));
  assert.deepEqual(done.board.broken, []);
});
