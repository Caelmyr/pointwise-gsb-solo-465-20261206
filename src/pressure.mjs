import {branch} from './pipe.mjs';

export function pump(state, port, amount) {
  if (state.pass) throw new RangeError('The carrier is already at the receiving station.');
  if (amount !== 2 && amount !== -2) throw new RangeError('Use one two-unit pump stroke.');
  const linked = branch(state, port);
  const before = [...state.vacuum];
  const reservoir = linked.reduce((sum, index) => sum + before[index], amount);
  if (reservoir < 0 || reservoir > 5 * linked.length) throw new RangeError('That stroke exceeds this circuit’s range (0–5 per cup).');
  const each = Math.floor(reservoir / linked.length);
  const rem = reservoir % linked.length;
  const after = [...before];
  linked.forEach((index, order) => { after[index] = each + Number(order < rem); });
  return {...state, vacuum: after, events: [...state.events, {type: 'pump', port, amount, linked, before, after: [...after]}]};
}
