import {hang,mount} from './play.mjs';
import {probe} from './probe.mjs';

const version='seal-hangers-v1';
export const localKey='seal-hangers/board';

export function pack(state) {
  return JSON.stringify({version,rack:state.id,actions:state.log},null,2)+'\n';
}

export function unpack(text) {
  const saved=JSON.parse(text);
  if (saved?.version!==version || !Array.isArray(saved.actions) || saved.actions.length>280) {
    throw new RangeError('Use a Seal Hangers board file.');
  }
  let state=mount(saved.rack);
  for(const action of saved.actions){
    if(action?.action==='hang') state=hang(state,action.hook);
    else if(action?.action==='probe') state=probe(state,action.tag,action.hook);
    else throw new RangeError('An unknown action is in this board file.');
  }
  return state;
}
