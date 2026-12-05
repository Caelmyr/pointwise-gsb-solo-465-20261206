export const pads = Object.freeze(['A', 'B', 'C', 'D']);
export const seed = Object.freeze([3, 2, 2, 3]);
export const pieces = Object.freeze([
  {id: 'A', name: 'A · Verdigris corner', rgb: [38, 129, 111]},
  {id: 'B', name: 'B · Amber square', rgb: [210, 144, 64]},
  {id: 'C', name: 'C · Cobalt square', rgb: [78, 118, 170]},
  {id: 'D', name: 'D · Rose corner', rgb: [173, 77, 103]},
].map(piece => Object.freeze({...piece, rgb: Object.freeze(piece.rgb)})));
export const stockIds = Object.freeze(['DM-01L', 'DM-01R']);
export const pipeFor = Object.freeze({'DM-01L': 'AB', 'DM-01R': 'CD'});

export function start(stockId) {
  if (!stockIds.includes(stockId)) throw new RangeError('Choose an original tray from the rack.');
  return {stockId, vacuum: [...seed], sleeve: null, pass: null, events: []};
}

export function padIndex(pad) {
  const index = pads.indexOf(pad);
  if (index === -1) throw new RangeError('Choose a valid original cup.');
  return index;
}

export function trayPixels(identities) {
  if (!Array.isArray(identities) || identities.some(id => !pads.includes(id)) || new Set(identities).size !== identities.length) {
    throw new RangeError('Invalid original piece grouping.');
  }
  return pieces.flatMap(piece => identities.includes(piece.id) ? [...piece.rgb, 255] : [0, 0, 0, 0]);
}
