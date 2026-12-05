import {padIndex, pipeFor} from './stock.mjs';

export function liveEdge(state) {
  const built = pipeFor[state.stockId];
  return state.sleeve === built ? null : built;
}

export function branch(state, port) {
  const index = padIndex(port);
  const edge = liveEdge(state);
  if (!edge?.includes(port)) return [index];
  return [index, padIndex([...edge].find(pad => pad !== port))];
}

export function install(state, edge) {
  if (state.pass) throw new RangeError('The carrier is already at the receiving station.');
  if (!['AB', 'CD'].includes(edge)) throw new RangeError('The sleeve fits only the AB and CD seats.');
  if (state.sleeve) throw new RangeError('The original tray has a sleeve locked in place.');
  return {...state, sleeve: edge, events: [...state.events, {type: 'sleeve', edge}]};
}
