import {pads} from './stock.mjs';

export function group(vacuum) {
  if (vacuum.length !== pads.length || vacuum.some(level => !Number.isInteger(level) || level < 0 || level > 5)) {
    throw new RangeError('A real pass needs all four cup pressures within range.');
  }
  const original = pads.filter((_, index) => vacuum[index] >= 3);
  const pickup = pads.filter(pad => !original.includes(pad));
  return {original, pickup};
}

export function sweep(state) {
  if (state.pass) throw new RangeError('The trolley has already made its pass.');
  const pass = group(state.vacuum);
  const event = {type: 'sweep', vacuum: [...state.vacuum], original: [...pass.original], pickup: [...pass.pickup]};
  return {...state, pass, events: [...state.events, event]};
}
