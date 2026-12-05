import {apply,boot,pack,unpack} from './archive.mjs';
import {allowed,quality} from './master.mjs';
import {status} from './receiving.mjs';
import * as report from './record.mjs';
import {boards,card,limit,reader,readers,side} from './stock.mjs';

const by=id=>document.getElementById(id);
const write=(id,value)=>{by(id).textContent=value;};
const disable=(id,value)=>{by(id).disabled=value;};
const storageKey='tile-press-desk-v1';
let desk=restore();
let inspected=[3,0];
function fresh(key='maple'){return boot(key,crypto.randomUUID());}
function restore(){
 try{const saved=localStorage.getItem(storageKey);return saved?unpack(saved):fresh();}
 catch{return fresh();}
}
function saveLocally(){try{localStorage.setItem(storageKey,pack(desk));}catch{}}
function notice(message,error=false){write('notice',message);by('notice').classList.toggle('error',error);}
function change(event,message){
 try{desk=apply(desk,event);saveLocally();render();notice(message);return true;}
 catch(error){notice(error.message,true);return false;}
}
function draw(id,values){
 const canvas=by(id),ctx=canvas.getContext('2d');
 ctx.clearRect(0,0,canvas.width,canvas.height);
 if(values)ctx.putImageData(new ImageData(report.rgba(values),canvas.width,canvas.height),0,0);
}
function paintCut(plate,q){
 const selected=by('leaf').value;
 const choices=plate.leaves.filter(leaf=>leaf.size>1);
 by('leaf').replaceChildren(...choices.map(leaf=>new Option(`${leaf.key} · ${leaf.size}×${leaf.size} at (${leaf.x},${leaf.y})`,leaf.key)));
 if(choices.some(leaf=>leaf.key===selected))by('leaf').value=selected;
 paintBorders(plate);
 write('quality',q?`Left ${q.left} / ${limit.left} · Right ${q.right} / ${limit.right} · Leaves ${q.leaves} / ${limit.leaves}`:`${plate.leaves.length} / ${limit.leaves} leaves · capture to measure error`);
 disable('split',!q||!!plate.seal||q.leaves+3>limit.leaves);
 disable('leaf',!q||!!plate.seal);
 disable('seal',!!plate.seal||!allowed(plate));
 disable('tiles-csv',!plate.seal);disable('rebuild-png',!plate.seal);
 write('seal-id',plate.seal?`Seal ${plate.seal.id}`:'');
}
function paintBorders(plate){
 const selected=by('leaf').value;
 by('leaf-outline').replaceChildren(...plate.leaves.map(leaf=>{
  const box=document.createElement('div');box.className=`leaf-border${leaf.key===selected?' selected':''}`;
  box.style.left=`${leaf.x/side*100}%`;box.style.top=`${leaf.y/side*100}%`;
  box.style.width=`${leaf.size/side*100}%`;box.style.height=box.style.width;return box;
 }));
}
function paintSample(){
 const [x,y]=inspected;
 write('sample-reading',desk.plate.raw?`(${x},${y}) = ${desk.plate.raw[y*side+x]}`:'');
}
function paintRow(r,i){
 const row=document.createElement('tr');
 [i+1,`(${r.x},${r.y})`,r.leaf,r.value,r.loaded,r.released?r.leaf:'—'].forEach(value=>{row.insertCell().textContent=value;});
 return row;
}
function paintIntake(plate,head){
 const verdict=head?status(head,plate.seal):null;
 const marks=head?.reads??[];
 write('axes',[0,1].map(i=>i<marks.length?marks[i]??'covered':'unread').join(' / '));
 write('progress',`${head?.position??0} / ${side**2}`);write('peak',`${head?.peak??0} / ${limit.memory}`);
 write('verdict',({pending:'Awaiting marks',ready:'Reading',reject:'Rejected',accept:'Accepted'})[verdict]??'Awaiting carriage');
 by('verdict').dataset.verdict=verdict??'';
 disable('fit',!plate.seal);disable('probe',!head||marks.length===2);
 disable('step',verdict!=='ready');disable('finish',verdict!=='ready');
 disable('issue',!head||!!head.receipt||!['accept','reject'].includes(verdict));
 const b=head?.blocked;
 write('reading',b?`${head.serial} · (${b.x},${b.y}) needs leaf ${b.leaf}. Leaves ${b.busy.join(', ')} are still live. ${head.peak} slots required.`
  :head?`${head.serial} · ${marks.includes(null)?'A physical mark is covered.':`Live leaves ${head.active.join(', ')||'—'}.`}`:'');
 by('ledger').replaceChildren(...(head?.output??[]).map(paintRow));
 by('receipts').replaceChildren(...desk.receipts.map(cert=>{
  const item=document.createElement('div');item.className='receipt';
  const label=document.createElement('span');label.textContent=`${cert.serial} · ${cert.verdict} · ${cert.records.length} pixels · ${cert.peak} peak slots`;
  const button=document.createElement('button');button.type='button';button.textContent=`${cert.serial} receipt CSV`;
  button.addEventListener('click',()=>exportText(`${cert.parent}-${cert.serial}.csv`,report.received(cert),'text/csv'));
  item.append(label,button);return item;
 }));
}
function render(){
 const {plate,head}=desk,q=quality(plate);
 draw('legacy',report.legacy(plate.key));draw('original',plate.raw);draw('rebuild',q?.pixels);
 write('plate-id',card(plate.key).serial);paintSample();
 disable('capture',!!plate.raw);disable('original-png',!plate.raw);disable('raw-csv',!plate.raw);
 paintCut(plate,q);paintIntake(plate,head);
}
function exportBlob(name,blob){
 if(!blob)return;
 const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;
 document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function exportText(name,value,type){exportBlob(name,new Blob([value],{type}));}
function exportCanvas(id,name){by(id).toBlob(blob=>exportBlob(name,blob),'image/png');}
const populate=(id,choices,name)=>by(id).replaceChildren(...Object.entries(choices).map(([key,item])=>new Option(name(item),key)));
populate('stock',boards,b=>`${b.name} · ${b.serial}`);populate('reader',readers,r=>`${r.label} · ${r.serial}`);
by('stock').value=desk.key;if(desk.head)by('reader').value=desk.head.key;
by('mount').addEventListener('click',()=>{desk=fresh(by('stock').value);saveLocally();render();notice('Mounted a fresh plate.');});
by('capture').addEventListener('click',()=>change(['capture'],'Original pixels captured.'));
by('leaf').addEventListener('change',()=>paintBorders(desk.plate));
by('split').addEventListener('click',()=>change(['split',by('leaf').value],'Leaf split into four.'));
by('seal').addEventListener('click',()=>change(['seal'],'Cut sealed. Fit a carriage to read it.'));
by('original').addEventListener('click',event=>{
 const b=by('original').getBoundingClientRect();
 inspected=[(event.clientX-b.x)/b.width,(event.clientY-b.y)/b.height].map(i=>Math.min(side-1,Math.max(0,Math.floor(i*side))));paintSample();
});
by('fit').addEventListener('click',()=>change(['fit',by('reader').value],`Fitted ${reader(by('reader').value).serial}.`));
for(const [id,message] of [['probe','Physical mark checked.'],['step','Pixel step recorded.'],['finish','Reading reached its physical stop.'],['issue','Receipt issued for the sealed plate.']]){
 by(id).addEventListener('click',()=>change([id],message));
}
by('save').addEventListener('click',()=>exportText(`${desk.id}.json`,pack(desk),'application/json'));
by('open').addEventListener('change',async event=>{
 const input=event.currentTarget,file=input.files[0];if(!file)return;
 try{desk=unpack(await file.text());by('stock').value=desk.key;if(desk.head)by('reader').value=desk.head.key;saveLocally();render();notice('Desk restored at the last recorded operation.');}
 catch(error){notice(error.message,true);}
 finally{input.value='';}
});
by('legacy-png').addEventListener('click',()=>exportCanvas('legacy',`${card(desk.key).serial}-legacy.png`));
by('original-png').addEventListener('click',()=>exportCanvas('original',`${card(desk.key).serial}-original.png`));
by('raw-csv').addEventListener('click',()=>exportText(`${card(desk.key).serial}-original.csv`,report.raw(desk.plate),'text/csv'));
by('tiles-csv').addEventListener('click',()=>exportText(`${desk.plate.seal.id}.csv`,report.tiles(desk.plate.seal),'text/csv'));
by('rebuild-png').addEventListener('click',()=>exportCanvas('rebuild',`${desk.plate.seal.id}.png`));
render();
