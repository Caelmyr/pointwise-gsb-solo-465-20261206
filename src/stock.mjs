export const tags = Object.freeze(['A','B','C','D','E','F','G']);
export const hooks = Object.freeze([1,2,3,4,5,6,7]);
export const rackIds = Object.freeze(['lichen','linen']);

function makeRack(name, holes, occupants) {
  return Object.freeze({name, holes:Object.freeze(Object.fromEntries(tags.map((tag,index)=>[tag,Object.freeze(holes[index])]))),
    occupants:Object.freeze(occupants),hand:'A',waxHook:1});
}

const racks = Object.freeze({
  lichen: makeRack('Lichen',[ [1,2],[1,2],[1,2],[3,4,5],[3,4,5],[5,6,7],[2,6,7] ],['B','C','D','E','F','G',null]),
  linen: makeRack('Linen',[ [1,2],[2,4],[2,6],[3,4,5],[1,3,5],[5,6,7],[1,2,7] ],['G','B','E','D','F','C',null]),
});

export function rack(id) {
  if (!rackIds.includes(id)) throw new RangeError('Choose an original rack.');
  return racks[id];
}

export function toHookIndex(hook) {
  if (!hooks.includes(hook)) throw new RangeError('Choose hook 1 to 7.');
  return hook-1;
}

export function compatible(id,tag,hook) {
  if (!tags.includes(tag)) throw new RangeError('Choose an original tag.');
  toHookIndex(hook);
  return rack(id).holes[tag].includes(hook);
}

export function counts(id) {
  const byTag=tags.map(tag=>rack(id).holes[tag].length);
  const byHook=hooks.map(hook=>tags.filter(tag=>compatible(id,tag,hook)).length);
  return {byTag,byHook};
}
