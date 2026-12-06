import {apply,boot,pack,unpack} from './archive.mjs';
import {allowed,quality} from './master.mjs';
import {status} from './receiving.mjs';
import * as report from './record.mjs';
import {boards,card,limit,reader,readers,side} from './stock.mjs';
import {sample} from './tree.mjs';
import {DEFAULT_ORDER,normalizeOrder} from './workorder.mjs';
import * as planApi from './plan.mjs';
import * as carriageApi from './carriage.mjs';
import * as compareApi from './compare.mjs';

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
function el(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;}
function draw(id,values){
 const canvas=by(id),ctx=canvas.getContext('2d');
 ctx.clearRect(0,0,canvas.width,canvas.height);
 if(values)ctx.putImageData(new ImageData(report.rgba(values),canvas.width,canvas.height),0,0);
}
function drawRgba(id,rgba){
 const canvas=by(id),ctx=canvas.getContext('2d');
 ctx.clearRect(0,0,canvas.width,canvas.height);
 ctx.putImageData(new ImageData(rgba,canvas.width,canvas.height),0,0);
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
 write('sample-reading',desk.plate.raw?`${card(desk.key).serial} (${x},${y}) = ${desk.plate.raw[y*side+x]}`:'');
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

/* ---------- two-plate comparison and traceability ---------- */
function paintComparison(){
 const rep=compareApi.plateComparison();
 draw('cmp-legacy-maple',rep.plates[0].legacy);
 draw('cmp-legacy-turned',rep.plates[1].legacy);
 drawRgba('cmp-diff',compareApi.differenceImage(rep));
 by('cmp-cap-maple').textContent=`${rep.plates[0].serial} ${rep.plates[0].name} · legacy 2×2 [${rep.legacyPrint.join(', ')}]`;
 by('cmp-cap-turned').textContent=`${rep.plates[1].serial} ${rep.plates[1].name} · legacy 2×2 [${rep.legacyPrint.join(', ')}]`;
 write('cmp-summary',`The two physical plates produce the SAME old handoff 2×2 averages [${rep.legacyPrint.join(', ')}] — the legacy print cannot tell them apart. Their native 8×8 maps differ in ${rep.differingCount} cells, all inside the top-left 4×4 block (Turned Maple is a quarter turn of Maple; total absolute cell difference ${rep.totalDifference}). Witness: cell (3,0) reads ${rep.witness.maple} on ${rep.plates[0].serial} but ${rep.witness.turned} on ${rep.plates[1].serial}.`);
}

/* ---------- work order and counter plan ---------- */
function readOrderControls(){
 return normalizeOrder({
  left:by('order-left').value,right:by('order-right').value,
  leaves:by('order-leaves').value,reader:by('order-reader').value,
 });
}
function updateOrder(patch={}){
 const next={...readOrderControls(),...patch};
 // Live input events already commit each keystroke; a later blur/change with
 // the same normalized order must not re-render the panel mid-click (which
 // would detach the adopt button while the click gesture is completing).
 if(JSON.stringify(next)===JSON.stringify(desk.order))return false;
 return change(['order',next],'Work order updated — the counter proposal was recomputed from the current leaves.');
}
function paintOrder(){
 const o=desk.order;
 for(const [id,key] of [['order-left','left'],['order-right','right'],['order-leaves','leaves']]){
  const input=by(id);if(document.activeElement!==input)input.value=o[key];
 }
 if(document.activeElement!==by('order-reader'))by('order-reader').value=o.reader;
}
function metricsLine(q,order){
 return `Left ${q.left}/${order.left} · Right ${q.right}/${order.right} · Leaves ${q.leaves}/${order.leaves}`;
}
function readerLine(p){
 const r=p.reader;
 if(p.walk?.complete)return `Target walk for ${r.label} ${r.serial} (marks ${r.marks.join(' / ')}): all 64 original cells readable, peak ${p.walk.peak}/${carriageApi.SLOTS} slots.`;
 return `Target machine ${r.label} ${r.serial}.`;
}
function renderReadyPlan(p){
 const box=el('div','plan-ready');
 const title=p.steps.length?`Adoptable continuation for ${p.reader.label} ${p.reader.serial} — ${p.steps.length} real quarter split${p.steps.length===1?'':'s'}`
   :`Current leaves already meet the order for ${p.reader.label} ${p.reader.serial}`;
 box.append(el('div','plan-title',title));
 if(p.steps.length){
  box.append(el('p','',`Now ${metricsLine(p.current,p.order)} → after the suggested sequence ${metricsLine(p.final,p.order)}. Suggested actions are advice only until adopted; they never enter the leaf ledger.`));
  const list=el('ol','plan-steps');
  for(const s of p.steps){
   const li=el('li');
   li.append(el('span','step-key',`${s.index}. split ${s.key}`));
   li.append(el('span','',`${s.leaf.size}×${s.leaf.size} leaf at (${s.leaf.x},${s.leaf.y}) → four quarters`));
   li.append(el('span','step-metrics',`then ${metricsLine(s.after,p.order)}`));
   list.append(li);
  }
  box.append(list);
  box.append(el('p','',readerLine(p)));
  const actions=el('div','plan-actions');
  const next=el('button','primary',`Adopt next cut: split ${p.steps[0].key}`);next.type='button';next.dataset.adopt='next';
  const all=el('button','',`Adopt all ${p.steps.length} steps (real splits)`);all.type='button';all.dataset.adopt='all';
  actions.append(next,all);box.append(actions);
 }else{
  box.append(el('p','',`${metricsLine(p.final,p.order)}. ${readerLine(p)} Seal the cut when ready.`));
 }
 return box;
}
function renderBlockedPlan(p){
 const box=el('div','plan-blocked');
 box.append(el('div','plan-title','No directly adoptable proposal from this state'));
 const ul=el('ul','plan-reasons');
 for(const reason of p.reasons)ul.append(el('li','',reason));
 box.append(ul);
 if(p.block){
  const tag=el('p','',null);
  tag.append(el('span','block-tag',`block at (${p.block.at.x},${p.block.at.y}) · need ${p.block.needLeaf} · live ${p.block.busy.join(', ')}`));
  box.append(tag);
 }
 const working=(p.alternatives||[]).filter(a=>a.read);
 if(working.length){
  const actions=el('div','plan-actions');
  for(const a of working){
   const btn=el('button','alt-button',`Send proposal to ${a.label} ${a.serial} instead`);
   btn.type='button';btn.dataset.switchReader=a.readerKey;
   actions.append(btn);
  }
  box.append(actions);
 }
 return box;
}
function renderSealedVerdict(v){
 const box=el('div',v.status==='sealed-ready'?'plan-ready':'plan-blocked');
 box.append(el('div','plan-title',`Fixed seal ${v.sealId} · source ${v.source} · order for ${v.reader.label} ${v.reader.serial}`));
 box.append(el('p','',`Sealed per-leaf account: ${metricsLine(v.q,v.order)}. The seal, its leaves and their floor means stay fixed when only the reading machine changes.`));
 if(v.walk?.complete){
  box.append(el('p','',`${v.reader.label} ${v.reader.serial} can read this same seal completely: 64 cells, peak ${v.walk.peak}/${carriageApi.SLOTS} slots. Use the Real carriage section to walk it and issue the receipt.`));
 }else if(v.walk?.pending){
  box.append(el('p','',`${v.reader.label} ${v.reader.serial} stays pending: a physical axis mark is covered (${v.reader.marks.join(' / ')}).`));
 }else if(v.block){
  const ul=el('ul','plan-reasons');ul.append(el('li','',v.block.message));box.append(ul);
  const tag=el('p','',null);tag.append(el('span','block-tag',`stop before (${v.block.at.x},${v.block.at.y}) · load ${v.block.needLeaf} · still live ${v.block.busy.join(', ')}`));
  box.append(tag);
 }
 const working=(v.alternatives||[]).filter(a=>a.read);
 if(working.length){
  const actions=el('div','plan-actions');
  for(const a of working){
   const btn=el('button','alt-button',`Re-evaluate the same seal on ${a.label} ${a.serial}`);
   btn.type='button';btn.dataset.switchReader=a.readerKey;actions.append(btn);
  }
  box.append(actions);
 }
 return box;
}
function paintPlan(){
 paintOrder();
 const panel=by('plan-panel');panel.replaceChildren();
 const plate=desk.plate;
 if(!plate.raw){panel.append(renderBlockedPlan({status:'blocked',reasons:['Mount a stock plate and press Capture; the counter plan is computed from the captured real 8×8 map.'],alternatives:[]}));return;}
 if(plate.seal){panel.append(renderSealedVerdict(planApi.evaluateSealed(plate.seal,desk.order)));return;}
 const p=planApi.planContinuation(plate,desk.order);
 panel.append(p.status==='ready'?renderReadyPlan(p):renderBlockedPlan(p));
}
function adoptPlan(all){
 const p=planApi.planContinuation(desk.plate,desk.order);
 if(p.status!=='ready'||!p.steps.length){notice('No adoptable continuation is available from the current state.',true);return;}
 const keys=all?p.steps.map(s=>s.key):[p.steps[0].key];
 try{
  for(const key of keys)desk=apply(desk,['split',key]);
  saveLocally();render();
  notice(all?`Adopted ${keys.length} suggested quarter splits; every action is now in the real per-leaf event account.`:`Adopted suggested split ${keys[0]}; the new suggestion continues from the preserved current leaves.`);
 }catch(error){saveLocally();render();notice(error.message,true);}
}

/* ---------- new real three-slot carriage ---------- */
function paintRigRow(r){
 const tr=document.createElement('tr');
 [`${r.step}`,`(${r.x},${r.y})`,r.leaf,r.value,r.slots,r.loaded??'—',r.released??'—',(r.liveAfter||[]).join(', ')||'—'].forEach(value=>{
  const td=document.createElement('td');td.textContent=value;tr.append(td);
 });
 return tr;
}
function paintRig(plate,rig){
 const verdict=rig?carriageApi.status(rig,plate.seal):null;
 const marks=rig?.reads??[];
 write('rig-axes',[0,1].map(i=>i<marks.length?marks[i]??'covered':'unread').join(' / '));
 write('rig-progress',`${rig?.position??0} / ${side**2}`);
 write('rig-peak',`${rig?.peak??0} / ${carriageApi.SLOTS}`);
 write('rig-verdict',({pending:'Awaiting marks',ready:'Reading',reject:'Blocked · return',accept:'Accepted'})[verdict]??'Awaiting seal');
 by('rig-verdict').dataset.verdict=verdict??'';
 disable('rig-fit',!plate.seal);
 disable('rig-probe',!rig||rig.reads.length>=2);
 disable('rig-step',verdict!=='ready');
 disable('rig-finish',verdict!=='ready');
 disable('rig-issue',!rig||!!rig.receipt||!['accept','reject'].includes(verdict));
 const b=rig?.blocked;
 write('rig-reading',b
  ?`${rig.serial} · stopped BEFORE cell (${b.x},${b.y}) at walk position ${b.position}: must load leaf ${b.leaf}; previously still-live real leaves ${b.busy.join(', ')||'none'} (${b.busy.length}/${carriageApi.SLOTS} slots).`
  :rig?`${rig.serial} · ${marks.includes(null)?'A physical axis mark is covered — intake stays pending.':`Fast mark ${marks[0]??'—'} · slow mark ${marks[1]??'—'} · live leaves ${rig.active.join(', ')||'—'}.`}`
  :'Seal a cut, choose a real carriage and fit it to mount the three-slot intake.');
 const rows=(rig?.output??[]).map(paintRigRow);
 if(b){
  const tr=document.createElement('tr');tr.className='rig-block-row';
  [`stop@${b.position}`,`(${b.x},${b.y})`,b.leaf,'not read',`${b.busy.length}/${carriageApi.SLOTS}`,'to load','—',`still live before stop: ${b.busy.join(', ')||'none'}`].forEach(value=>{
   const td=document.createElement('td');td.textContent=value;tr.append(td);
  });
  rows.push(tr);
 }
 by('rig-ledger').replaceChildren(...rows);
 by('rig-receipts').replaceChildren(...desk.rigReceipts.map(cert=>{
  const item=document.createElement('div');item.className='receipt';
  const label=document.createElement('span');label.className='receipt-meta';
  label.textContent=`${cert.serial} · ${cert.verdict} · ${cert.records.length} cells · peak ${cert.peak} slots${cert.blocked?` · return at (${cert.blocked.x},${cert.blocked.y}) needing ${cert.blocked.leaf}; live ${cert.blocked.busy.join(', ')}`:''}`;
  const button=document.createElement('button');button.type='button';button.textContent=`${cert.serial} rig receipt CSV`;
  button.addEventListener('click',()=>exportText(`${cert.parent}-${cert.serial}-rig.csv`,report.rigReceived(cert),'text/csv'));
  item.append(label,button);return item;
 }));
}

function render(){
 const {plate,head}=desk,q=quality(plate);
 draw('legacy',report.legacy(plate.key));draw('original',plate.raw);draw('rebuild',q?.pixels);
 write('plate-id',card(plate.key).serial);paintSample();
 disable('capture',!!plate.raw);disable('original-png',!plate.raw);disable('raw-csv',!plate.raw);
 paintCut(plate,q);paintIntake(plate,head);
 paintComparison();paintPlan();paintRig(plate,desk.rig);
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
populate('order-reader',readers,r=>`${r.label} · ${r.serial} (marks ${r.marks.join('/')})`);
populate('rig-reader',readers,r=>`${r.label} · ${r.serial}`);
by('stock').value=desk.key;if(desk.head)by('reader').value=desk.head.key;
by('order-reader').value=desk.order.reader;if(desk.rig)by('rig-reader').value=desk.rig.key;
by('mount').addEventListener('click',()=>{desk=fresh(by('stock').value);saveLocally();render();notice('Mounted a fresh plate.');});
by('capture').addEventListener('click',()=>change(['capture'],'Original pixels captured.'));
by('leaf').addEventListener('change',()=>paintBorders(desk.plate));
by('split').addEventListener('click',()=>change(['split',by('leaf').value],'Leaf split into four.'));
by('seal').addEventListener('click',()=>change(['seal'],'Cut sealed. Fit a carriage to read it.'));
by('original').addEventListener('click',event=>{
 const b=by('original').getBoundingClientRect();
 inspected=[(event.clientX-b.x)/b.width,(event.clientY-b.y)/b.height].map(i=>Math.min(side-1,Math.max(0,Math.floor(i*side))));paintSample();
});
by('cmp-diff').addEventListener('click',event=>{
 const b=by('cmp-diff').getBoundingClientRect();
 const [x,y]=[(event.clientX-b.x)/b.width,(event.clientY-b.y)/b.height].map(i=>Math.min(side-1,Math.max(0,Math.floor(i*side))));
 const tm=compareApi.traceCell('maple',x,y),tt=compareApi.traceCell('turned',x,y);
 let cover='';
 if(desk.plate.raw){
  const leaf=desk.plate.leaves.find(r=>r.x<=x&&x<r.x+r.size&&r.y<=y&&y<r.y+r.size);
  if(leaf)cover=` Open desk ${card(desk.key).serial}: this coordinate is in current leaf ${leaf.key} (${leaf.size}×${leaf.size} at ${leaf.x},${leaf.y}), written floor mean ${sample(desk.plate.raw,leaf)}.`;
 }
 write('cmp-trace',`Field trace (${x},${y}) — ${tm.serial}: ${tm.value} (${tm.quadrant} quadrant legacy mean ${tm.legacyMean}) | ${tt.serial}: ${tt.value} (legacy mean ${tt.legacyMean}) | absolute difference ${Math.abs(tm.value-tt.value)}.${cover}`);
});
by('cmp-csv').addEventListener('click',()=>exportText('two-plates-comparison.csv',compareApi.comparisonCsv(),'text/csv'));
by('cmp-png').addEventListener('click',()=>exportCanvas('cmp-diff','MP-408-vs-TM-491-difference.png'));
for(const id of ['order-left','order-right','order-leaves']){
 by(id).addEventListener('input',()=>updateOrder());
 by(id).addEventListener('change',()=>updateOrder());
}
by('order-reader').addEventListener('change',()=>updateOrder());
by('order-reset').addEventListener('click',()=>change(['order',{...DEFAULT_ORDER,reader:by('order-reader').value}],'Usual limits restored (left 120, right 960, ten leaves).'));
by('plan-panel').addEventListener('click',event=>{
 const btn=event.target.closest('button');if(!btn)return;
 if(btn.dataset.adopt==='next')adoptPlan(false);
 else if(btn.dataset.adopt==='all')adoptPlan(true);
 else if(btn.dataset.switchReader)updateOrder({reader:btn.dataset.switchReader});
});
by('fit').addEventListener('click',()=>change(['fit',by('reader').value],`Fitted ${reader(by('reader').value).serial}.`));
for(const [id,message] of [['probe','Physical mark checked.'],['step','Pixel step recorded.'],['finish','Reading reached its physical stop.'],['issue','Receipt issued for the sealed plate.']]){
 by(id).addEventListener('click',()=>change([id],message));
}
by('rig-fit').addEventListener('click',()=>change(['rig-fit',by('rig-reader').value],`Fitted real carriage ${reader(by('rig-reader').value).serial} with three slots.`));
for(const [id,message] of [['rig-probe','Physical axis mark probed.'],['rig-step','One original cell read under the slot rule.'],['rig-finish','Carriage reached completion or the fourth-live-leaf stop.'],['rig-issue','Real-carriage return receipt issued.']]){
 by(id).addEventListener('click',()=>change([id],message));
}
by('rig-save').addEventListener('click',()=>exportText(`${desk.id}-rig-point.json`,pack(desk),'application/json'));
by('save').addEventListener('click',()=>exportText(`${desk.id}.json`,pack(desk),'application/json'));
by('open').addEventListener('change',async event=>{
 const input=event.currentTarget,file=input.files[0];if(!file)return;
 try{
  desk=unpack(await file.text());
  by('stock').value=desk.key;if(desk.head)by('reader').value=desk.head.key;
  by('order-reader').value=desk.order.reader;if(desk.rig)by('rig-reader').value=desk.rig.key;
  saveLocally();render();notice('Desk restored at the last recorded operation, including marks and live leaves.');
 }catch(error){notice(error.message,true);}
 finally{input.value='';}
});
by('legacy-png').addEventListener('click',()=>exportCanvas('legacy',`${card(desk.key).serial}-legacy.png`));
by('original-png').addEventListener('click',()=>exportCanvas('original',`${card(desk.key).serial}-original.png`));
by('raw-csv').addEventListener('click',()=>exportText(`${card(desk.key).serial}-original.csv`,report.raw(desk.plate),'text/csv'));
by('tiles-csv').addEventListener('click',()=>exportText(`${desk.plate.seal.id}.csv`,report.tiles(desk.plate.seal),'text/csv'));
by('rebuild-png').addEventListener('click',()=>exportCanvas('rebuild',`${desk.plate.seal.id}.png`));
// Read-only hook for desk verification / phone-style resume tooling.
window.TilePress={
 get desk(){return desk;},
 apply,boot,pack,unpack,
 plan:()=>planApi.planContinuation(desk.plate,desk.order),
 sealedVerdict:()=>desk.plate.seal?planApi.evaluateSealed(desk.plate.seal,desk.order):null,
 comparison:()=>compareApi.plateComparison(),
 carriage:carriageApi,planApi,compareApi,normalizeOrder,
};
render();
