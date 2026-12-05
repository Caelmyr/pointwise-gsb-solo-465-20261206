import {compatible,hooks,tags} from './stock.mjs';

const key=(tag,hook)=>`${tag}${hook}`;
export function probe(state,tag,hook) {
  const fits=compatible(state.id,tag,hook);
  const k=key(tag,hook);
  if (Object.hasOwn(state.readings,k)) return state;
  if (state.log.length>=280) throw new RangeError('Start a new rack before adding more readings.');
  const readings={...state.readings,[k]:fits};
  return {...state,readings,log:[...state.log,{action:'probe',tag,hook}]};
}

export function cell(state,tag,hook) {
  return state.readings[key(tag,hook)]??null;
}

export function probedCells(state) {
  return tags.flatMap(tag=>hooks.map(hook=>[tag,hook,cell(state,tag,hook)]));
}
