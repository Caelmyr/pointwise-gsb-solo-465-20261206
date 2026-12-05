import {side} from './stock.mjs';

export const coordinates=(leaf)=>Array.from({length:leaf.size**2},(_,i)=>[leaf.x+i%leaf.size,leaf.y+Math.floor(i/leaf.size)]);
export function sample(pixels,leaf){return Math.floor(coordinates(leaf).reduce((sum,[x,y])=>sum+pixels[y*side+x],0)/(leaf.size**2));}
export function cut(leaf){
 if(leaf.size<2)throw new RangeError('That leaf is already one actual pixel.');
 const size=leaf.size/2;
 return [0,1,2,3].map(i=>({key:leaf.key+i,x:leaf.x+(i%2)*size,y:leaf.y+Math.floor(i/2)*size,size}));
}
export const root=()=>cut({key:'',x:0,y:0,size:side});
export function split(leaves,key){
 if(!leaves.some(r=>r.key===key))throw new RangeError('Choose a current unsplit leaf.');
 return leaves.flatMap(leaf=>leaf.key===key?cut(leaf):leaf);
}
export function render(pixels,leaves){
 const output=Array(side*side);
 for(const leaf of leaves){
  const flat=sample(pixels,leaf);
  for(const [x,y] of coordinates(leaf))output[y*side+x]=flat;
 }
 return output;
}
