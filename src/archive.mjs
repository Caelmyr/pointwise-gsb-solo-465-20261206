import * as master from './master.mjs';
import * as receiver from './receiving.mjs';
import {status} from './receiving.mjs';

export function boot(key,id){
 if(typeof id!=='string'||!/^[-\w]{3,80}$/.test(id))throw new RangeError('Choose a valid desk ID.');
 return {id,key,plate:master.mount(key,id),head:null,receipts:[],events:[]};
}
export function apply(s,event){
 if(!Array.isArray(event))throw new RangeError('Check the stored operation.');
 const [type,arg]=event;let {plate,head,receipts}=s;
 switch(type){
 case 'capture':plate=master.capture(plate);break;
 case 'split':plate=master.refine(plate,arg);break;
 case 'seal':plate=master.seal(plate);break;
 case 'fit':head=receiver.mount(plate.seal,arg);break;
 case 'probe':case 'step':case 'issue':case 'finish':
  if(!head)throw new RangeError('Fit an original carriage first.');
  if(type==='finish'){
   if(status(head,plate.seal)!=='ready')throw new RangeError('No next actual pixel is ready.');
   while(status(head,plate.seal)==='ready')head=receiver.step(head,plate.seal);
  }else head=(type==='probe'?receiver.probe:type==='step'?receiver.step:receiver.issue)(head,plate.seal);
  if(type==='issue')receipts=[...receipts,head.receipt];
  break;
 default:throw new RangeError('Unknown operation in desk file.');
 }
 return {...s,plate,head,receipts,events:[...s.events,[...event]]};
}
export function pack(s){return JSON.stringify({version:1,id:s.id,key:s.key,events:s.events},null,2);}
export function unpack(text){
 const {version,id,key,events}=JSON.parse(text);
 if(version!==1||!Array.isArray(events)||events.length>10000)throw new RangeError('Open an intact Tile Press desk.');
 return events.reduce(apply,boot(key,id));
}
