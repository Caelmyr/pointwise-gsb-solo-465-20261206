import * as master from './master.mjs';
import * as receiving from './receiving.mjs';
import * as carriage from './carriage.mjs';
import {DEFAULT_ORDER,normalizeOrder} from './workorder.mjs';

export function boot(key,id){
 if(typeof id!=='string'||!/^[-\w]{3,80}$/.test(id))throw new RangeError('Choose a valid desk ID.');
 return {id,key,plate:master.mount(key,id),head:null,rig:null,order:{...DEFAULT_ORDER},receipts:[],rigReceipts:[],events:[]};
}

export function apply(s,event){
 if(!Array.isArray(event))throw new RangeError('Check the stored operation.');
 const [type,arg]=event;
 let {plate,head,rig,order,receipts,rigReceipts}=s;
 switch(type){
 case 'capture':plate=master.capture(plate);break;
 case 'split':plate=master.refine(plate,arg);break;
 case 'seal':plate=master.seal(plate);break;
 case 'order':order=normalizeOrder(arg);break;
 case 'fit':head=receiving.mount(plate.seal,arg);break;
 case 'probe':case 'step':case 'issue':case 'finish':
  if(!head)throw new RangeError('Fit an original carriage first.');
  if(type==='finish'){
   if(receiving.status(head,plate.seal)!=='ready')throw new RangeError('No next actual pixel is ready.');
   while(receiving.status(head,plate.seal)==='ready')head=receiving.step(head,plate.seal);
  }else head=(type==='probe'?receiving.probe:type==='step'?receiving.step:receiving.issue)(head,plate.seal);
  if(type==='issue')receipts=[...receipts,head.receipt];
  break;
 case 'rig-fit':rig=carriage.mount(plate.seal,arg);break;
 case 'rig-probe':
  if(!rig)throw new RangeError('Fit a real three-slot carriage first.');
  rig=carriage.probe(rig);break;
 case 'rig-step':
  if(!rig)throw new RangeError('Fit a real three-slot carriage first.');
  rig=carriage.step(rig,plate.seal);break;
 case 'rig-finish':
  if(!rig)throw new RangeError('Fit a real three-slot carriage first.');
  rig=carriage.finish(rig,plate.seal);break;
 case 'rig-issue':
  if(!rig)throw new RangeError('Fit a real three-slot carriage first.');
  rig=carriage.issue(rig,plate.seal);
  rigReceipts=[...rigReceipts,rig.receipt];
  break;
 default:throw new RangeError('Unknown operation in desk file.');
 }
 return {...s,plate,head,rig,order,receipts,rigReceipts,events:[...s.events,[...event]]};
}

export function pack(s){return JSON.stringify({version:1,id:s.id,key:s.key,events:s.events},null,2);}
export function unpack(text){
 const {version,id,key,events}=JSON.parse(text);
 if(version!==1||!Array.isArray(events)||events.length>10000)throw new RangeError('Open an intact Tile Press desk.');
 return events.reduce(apply,boot(key,id));
}

export {carriage,normalizeOrder};
