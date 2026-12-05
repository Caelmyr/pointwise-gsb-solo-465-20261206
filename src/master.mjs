import {card,limit,side,source} from './stock.mjs';
import {root,render,sample,split} from './tree.mjs';

export function mount(key,id){card(key);return {key,id,raw:null,leaves:root(),seal:null};}
export function capture(s){
 if(s.raw)throw new RangeError('This plate has already been captured.');
 return {...s,raw:source(s.key)};
}
export function refine(s,key){
 if(!s.raw||s.seal||s.leaves.length+3>limit.leaves)throw new RangeError('Capture first and keep within the leaf allowance.');
 return {...s,leaves:split(s.leaves,key)};
}
export function quality(s){
 if(!s.raw)return null;
 const pixels=render(s.raw,s.leaves),error=[0,0];
 for(let i=0;i<side*4;i++)error[Number(i%side>=4)]+=Math.abs(pixels[i]-s.raw[i]);
 return {pixels,left:error[0],right:error[1],leaves:s.leaves.length};
}
export function allowed(s){const q=quality(s);return !!q&&q.left<=limit.left&&q.right<=limit.right;}
export function seal(s){
 if(s.seal||!allowed(s))throw new RangeError('Capture a plate and meet both error limits.');
 const leaves=s.leaves.map(leaf=>({...leaf,value:sample(s.raw,leaf)}));
 const {left,right,pixels}=quality(s);
 return {...s,seal:{id:`${s.id}-${leaves.map(x=>x.key).join('.')}`,source:card(s.key).serial,leaves,left,right,pixels}};
}
