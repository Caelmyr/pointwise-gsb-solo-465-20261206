import {compatible,rack,toHookIndex} from './stock.mjs';

export function mount(id='linen') {
  const board=rack(id);
  return {id,hand:board.hand,occupants:[...board.occupants],broken:[],moves:[],readings:{},log:[]};
}

export function hang(state,hook) {
  const index=toHookIndex(hook);
  if (state.hand===null) throw new RangeError('This rack is already full.');
  if (state.log.length>=280) throw new RangeError('Start a new rack before making more moves.');
  if (!compatible(state.id,state.hand,hook)) throw new RangeError(`${state.hand} does not fit hook ${hook}.`);
  const hand=state.occupants[index];
  const occupants=state.occupants.map((tag,position)=>position===index?state.hand:tag);
  const breaks=hand!==null && hook===rack(state.id).waxHook && !state.broken.includes(hook);
  const broken=breaks?[...state.broken,hook]:state.broken;
  const move={hook,inserted:state.hand,displaced:hand,breaks};
  return {...state,hand,occupants,broken,moves:[...state.moves,move],log:[...state.log,{action:'hang',hook}]};
}

export function completion(state) {
  return state.hand===null && state.occupants.length===7 && new Set(state.occupants).size===7 &&
    state.occupants.every((tag,index)=>tag!==null && compatible(state.id,tag,index+1));
}
