import {reader,side} from './stock.mjs';

export function mount(seal,key){
 if(!seal)throw new RangeError('Use an actual sealed tree.');
 return {key,serial:reader(key).serial,parent:seal.id,reads:[],position:0,active:[],peak:0,output:[],blocked:null,receipt:null};
}
export function probe(s){
 if(s.reads.length===2)throw new RangeError('Both probe marks have been checked.');
 return {...s,reads:[...s.reads,reader(s.key).marks[s.reads.length]]};
}
export function status(s,seal){
 if(s.parent!==seal.id||s.reads.length<2||s.reads.some(v=>v===null))return 'pending';
 if(s.blocked)return 'reject';
 return s.position===side**2?'accept':'ready';
}
export function pixel(position,axis){
 const major=Math.floor(position/side),minor=position%side;
 return axis==='X+'?[minor,major]:[major,minor];
}
export function nodeAt(seal,[x,y]){return seal.leaves.find(r=>r.x<=x&&x<r.x+r.size&&r.y<=y&&y<r.y+r.size);}
export function step(s,seal){
 if(status(s,seal)!=='ready')throw new RangeError('No next actual pixel is ready.');
 const [x,y]=pixel(s.position,s.reads[0]),leaf=nodeAt(seal,[x,y]);
 // The legacy intake reads from the already expanded bitmap, one value at a time.
 const row={x,y,leaf:leaf.key,value:seal.pixels[y*side+x],loaded:1,released:true};
 return {...s,active:[],peak:Math.max(1,s.peak),position:s.position+1,output:[...s.output,row]};
}
export function issue(s,seal){
 const verdict=status(s,seal);
 if(s.receipt||!['accept','reject'].includes(verdict))throw new RangeError('Sweep until confirmed complete or blocked.');
 return {...s,receipt:{parent:s.parent,serial:s.serial,axes:[...s.reads],verdict,peak:s.peak,records:[...s.output],blocked:s.blocked}};
}
