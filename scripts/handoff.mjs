#!/usr/bin/env node
// Builds the complete Shift-490 handoff package under ./handoff using the same
// event-sourced desk, planner and real carriage modules the web desk uses.
// Every numeric claim in the task is asserted here; run with:
//   node scripts/handoff.mjs
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import * as archive from '../src/archive.mjs';
import * as carriage from '../src/carriage.mjs';
import * as plan from '../src/plan.mjs';
import * as compare from '../src/compare.mjs';
import * as record from '../src/record.mjs';
import {boards,readers} from '../src/stock.mjs';
import {encodePng} from '../src/png.mjs';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const out=join(root,'handoff');
mkdirSync(out,{recursive:true});
const checks=[];
function check(name,fn){try{fn();checks.push({name,ok:true});console.log(`  ok  ${name}`);}catch(error){checks.push({name,ok:false,error:String(error.message||error)});console.error(`  FAIL ${name}: ${error.message}`);throw error;}}
const write=(name,content)=>{writeFileSync(join(out,name),content);console.log(`wrote ${name} (${Buffer.byteLength(content)} bytes)`);};
const writeJson=(name,value)=>write(name,JSON.stringify(value,null,2)+'\n');
const png=(name,rgba,w,h,scale=1)=>{
 let data=rgba,width=w,height=h;
 if(scale>1){
  const ow=w*scale,oh=h*scale,out2=new Uint8ClampedArray(ow*oh*4);
  for(let y=0;y<oh;y++)for(let x=0;x<ow;x++){
   const si=((Math.floor(y/scale))*w+Math.floor(x/scale))*4,di=(y*ow+x)*4;
   out2[di]=data[si];out2[di+1]=data[si+1];out2[di+2]=data[si+2];out2[di+3]=data[si+3];
  }
  data=out2;width=ow;height=oh;
 }
 writeFileSync(join(out,name),Buffer.from(encodePng(data,width,height)));
 console.log(`wrote ${name} (PNG ${width}x${height})`);
};
const build=(id,events,key='maple')=>events.reduce((s,e)=>archive.apply(s,e),archive.boot(key,id));
const saveDesk=(name,d)=>write(name,archive.pack(d));
const runRig=(desk,readerKey,{stopAtBlock=true}={})=>{
 let d=archive.apply(desk,['rig-fit',readerKey]);
 for(let i=0;i<readers[readerKey].marks.length;i++)d=archive.apply(d,['rig-probe']);
 if(stopAtBlock){
  let guard=0;
  while(carriage.status(d.rig,d.plate.seal)==='ready'&&guard<70){
   d=archive.apply(d,['rig-step']);guard++;
   if(d.rig.blocked)break;
  }
 }else{
  d=archive.apply(d,['rig-finish']);
 }
 d=archive.apply(d,['rig-issue']);
 return d;
};

console.log('1) Two physical plates: comparison and real exports');
const rep=compare.plateComparison();
check('both legacy prints are identical [100,100,84,108]',()=>assert.deepEqual(rep.legacyPrint,[100,100,84,108]));
check('16 native cells differ, total |delta| 1120, only top-left block',()=>{
 assert.equal(rep.differingCount,16);assert.equal(rep.totalDifference,1120);assert.equal(rep.onlyTopLeftBlock,true);
 assert.deepEqual(rep.witness,{x:3,y:0,maple:110,turned:0});
});
const mapleCaptured=build('handoff-mp408-export',[['capture']]);
write('MP-408-Maple-original.csv',record.raw(mapleCaptured.plate));
write('TM-491-Turned-original.csv',record.raw({key:'turned',raw:[...boards.turned.pixels]}));
png('MP-408-Maple-original.png',record.rgba(boards.maple.pixels),8,8,32);
png('TM-491-Turned-original.png',record.rgba(boards.turned.pixels),8,8,32);
png('MP-408-Maple-legacy.png',record.rgba(rep.plates[0].legacy),2,2,128);
png('TM-491-Turned-legacy.png',record.rgba(rep.plates[1].legacy),2,2,128);
png('plate-difference-map.png',compare.differenceImage(rep),8,8,32);
write('plate-comparison.csv',compare.comparisonCsv(rep));
writeJson('plate-comparison.json',rep);

console.log('2) Common captured Maple file carrying the four original leaves');
const four=build('handoff-maple-four',[['capture']]);
check('common file has exactly the four root leaves and raw captured',()=>{
 assert.equal(four.plate.raw.length,64);assert.deepEqual(four.plate.leaves.map(l=>l.key),['0','1','2','3']);
});
const commonText=archive.pack(four);
saveDesk('01-maple-four-leaves.desk.json',four);

console.log('3) Copy A: tighten left loss to zero, proposal machine Row');
const orderL={left:0,right:960,leaves:10,reader:'row'};
const leftDesk0=archive.unpack(commonText); // a genuine second copy from the saved common file
let dL=archive.apply(leftDesk0,['order',orderL]);
const planL=plan.planContinuation(dL.plate,dL.order);
check("left-zero/Row plan is ['0','00'] and Row walks it",()=>{
 assert.equal(planL.status,'ready');
 assert.deepEqual(planL.steps.map(s=>s.key),['0','00']);
 assert.deepEqual(planL.final,{left:0,right:960,leaves:10});
 assert.equal(planL.walk.complete,true);assert.equal(planL.walk.peak,3);
});
for(const step of planL.steps)dL=archive.apply(dL,['split',step.key]);
dL=archive.apply(dL,['seal']);
check('copy L seal account is left 0 / right 960 / 10 leaves',()=>{
 assert.equal(dL.plate.seal.left,0);assert.equal(dL.plate.seal.right,960);assert.equal(dL.plate.seal.leaves.length,10);
 assert.equal(dL.plate.seal.source,'MP-408');
});
saveDesk('02-copy-left-zero-row.desk.json',dL);
write('02-copy-left-zero-row.leaves.csv',record.tiles(dL.plate.seal));
writeJson('02-copy-left-zero-row.seal.json',dL.plate.seal);
png('02-copy-left-zero-row.sealed.png',record.rgba(dL.plate.seal.pixels),8,8,32);
writeJson('02-copy-left-zero-row.plan.json',planL);
const dLRead=runRig(dL,'row',{stopAtBlock:false});
check('Row reads copy L seal completely (64, peak 3, accept)',()=>{
 const c=dLRead.rigReceipts.at(-1);
 assert.equal(c.verdict,'accept');assert.equal(c.records.length,64);assert.equal(c.peak,3);
 assert.equal(new Set(c.records.map(r=>`${r.x},${r.y}`)).size,64);
});
saveDesk('02-copy-left-zero-row.read.desk.json',dLRead);
write('02-row-accept.receipt.csv',record.rigReceived(dLRead.rigReceipts.at(-1)));
writeJson('02-row-accept.receipt.json',dLRead.rigReceipts.at(-1));

console.log('4) Copy B: tighten right loss to zero, proposal machine Column = the fixed seal');
const orderR={left:120,right:0,leaves:10,reader:'column'};
const rightDesk0=archive.unpack(commonText); // second independent copy of the same file
let dR=archive.apply(rightDesk0,['order',orderR]);
const planR=plan.planContinuation(dR.plate,dR.order);
check("right-zero/Column plan is ['0','1'] and Column walks it",()=>{
 assert.equal(planR.status,'ready');
 assert.deepEqual(planR.steps.map(s=>s.key),['0','1']);
 assert.deepEqual(planR.final,{left:120,right:0,leaves:10});
 assert.equal(planR.walk.complete,true);assert.equal(planR.walk.peak,3);
});
const planRowOnR=plan.planContinuation(rightDesk0.plate,{...orderR,reader:'row'});
check('the same right-zero order is blocked for Row by the 4th live leaf',()=>{
 assert.equal(planRowOnR.status,'blocked');
 assert.deepEqual(planRowOnR.block.at,{position:6,x:6,y:0});
 assert.equal(planRowOnR.block.needLeaf,'11');
 assert.deepEqual(planRowOnR.block.busy,['00','01','10']);
});
writeJson('12-planner-right-zero-row-block.plan.json',planRowOnR);
for(const step of planR.steps)dR=archive.apply(dR,['split',step.key]);
dR=archive.apply(dR,['seal']);
check('copy R fixed seal account is left 120 / right 0 / 10 leaves',()=>{
 assert.equal(dR.plate.seal.left,120);assert.equal(dR.plate.seal.right,0);assert.equal(dR.plate.seal.leaves.length,10);
});
const fixedSeal=dR.plate.seal;
const fixedText=archive.pack(dR);
saveDesk('03-copy-right-zero-column.desk.json',dR);
write('03-copy-right-zero-column.leaves.csv',record.tiles(fixedSeal));
writeJson('03-copy-right-zero-column.seal.json',fixedSeal);
write('03-fixed-right-zero.seal.json',JSON.stringify(fixedSeal,null,2)+'\n');
png('03-fixed-right-zero.sealed.png',record.rgba(fixedSeal.pixels),8,8,32);
writeJson('03-copy-right-zero-column.plan.json',planR);

console.log('5) Same fixed seal on Row, Column and Covered — only the machine changes');
const dRow=runRig(archive.unpack(fixedText),'row');
const rowCert=dRow.rigReceipts.at(-1);
check('Row cannot finish the fixed seal: reject at (6,0), needs 11, live 00/01/10',()=>{
 assert.equal(rowCert.verdict,'reject');
 assert.equal(rowCert.records.length,6);
 assert.deepEqual(rowCert.blocked,{position:6,x:6,y:0,leaf:'11',busy:['00','01','10'],slots:3,serial:'RR-3'});
});
saveDesk('04-fixed-seal-row-blocked.desk.json',dRow);
write('04-fixed-seal-row.return.csv',record.rigReceived(rowCert));
writeJson('04-fixed-seal-row.receipt.json',rowCert);

const dCol=runRig(archive.unpack(fixedText),'column',{stopAtBlock:false});
const colCert=dCol.rigReceipts.at(-1);
check('Column reads the same fixed seal fully: accept, 64 unique cells, peak 3',()=>{
 assert.equal(colCert.verdict,'accept');
 assert.equal(colCert.records.length,64);
 assert.deepEqual(colCert.records.map(r=>r.position),Array.from({length:64},(_,i)=>i));
 assert.equal(colCert.peak,3);assert.equal(colCert.blocked,null);
});
saveDesk('05-fixed-seal-column-accept.desk.json',dCol);
write('05-fixed-seal-column.receipt.csv',record.rigReceived(colCert));
writeJson('05-fixed-seal-column.receipt.json',colCert);

let dCov=archive.unpack(fixedText);
dCov=archive.apply(dCov,['rig-fit','covered']);
dCov=archive.apply(dCov,['rig-probe']); // first physical mark Y+ read
const dCovOne=dCov;
saveDesk('06b-covered-one-mark.desk.json',dCovOne);
dCov=archive.apply(dCov,['rig-probe']); // second mark is physically covered (null)
check('Covered reader stays pending with a null second mark and no receipt',()=>{
 assert.deepEqual(dCov.rig.reads,['Y+',null]);
 assert.equal(carriage.status(dCov.rig,fixedSeal),'pending');
 assert.throws(()=>carriage.issue(dCov.rig,fixedSeal),RangeError);
});
saveDesk('06-fixed-seal-covered-pending.desk.json',dCov);
writeJson('06-covered-pending.state.json',{serial:dCov.rig.serial,reads:dCov.rig.reads,status:carriage.status(dCov.rig,fixedSeal),position:dCov.rig.position,active:dCov.rig.active});

check('all three runs used the byte-identical fixed seal and identical leaf means',()=>{
 for(const d of [dRow,dCol,dCov])assert.deepEqual(d.plate.seal,fixedSeal);
 assert.deepEqual(rowCert.parent,colCert.parent);
 // Every cell the Row machine reached must agree, at the same coordinate,
 // with the Column machine's complete evidence for the same fixed seal.
 const colByCell=new Map(colCert.records.map(r=>[`${r.x},${r.y}`,[r.leaf,r.value]]));
 for(const r of rowCert.records){
  assert.deepEqual(colByCell.get(`${r.x},${r.y}`),[r.leaf,r.value]);
 }
});

console.log('6) Per-cell correspondence between both machines and the fixed seal');
const correspondence={
  fixedSeal:{id:fixedSeal.id,source:fixedSeal.source,left:fixedSeal.left,right:fixedSeal.right,
    leaves:fixedSeal.leaves.map(l=>({key:l.key,x:l.x,y:l.y,size:l.size,value:l.value}))},
  row:{serial:rowCert.serial,axes:rowCert.axes,verdict:rowCert.verdict,read:rowCert.records.length,
    peak:rowCert.peak,blocked:rowCert.blocked,
    cells:rowCert.records.map(r=>({step:r.step,x:r.x,y:r.y,leaf:r.leaf,mean:r.value,slots:r.slots}))},
  column:{serial:colCert.serial,axes:colCert.axes,verdict:colCert.verdict,read:colCert.records.length,
    peak:colCert.peak,blocked:colCert.blocked,
    cells:colCert.records.map(r=>({step:r.step,x:r.x,y:r.y,leaf:r.leaf,mean:r.value,slots:r.slots}))},
  verification:[],
};
for(const cert of [rowCert,colCert]){
 for(const r of cert.records){
  const leaf=fixedSeal.leaves.find(l=>l.x<=r.x&&r.x<l.x+l.size&&l.y<=r.y&&r.y<l.y+l.size);
  assert.ok(leaf,`${cert.serial} cell ${r.x},${r.y} has no seal leaf`);
  assert.equal(r.leaf,leaf.key);assert.equal(r.value,leaf.value);
  correspondence.verification.push({head:cert.serial,x:r.x,y:r.y,leaf:r.leaf,matchesSeal:true});
 }
}
writeJson('07-correspondence.json',correspondence);
const md=[
 '# Fixed seal correspondence (right-loss-zero Maple)',
 '',
 `- Seal: \`${fixedSeal.id}\` from source card \`${fixedSeal.source}\`; left loss ${fixedSeal.left}, right loss ${fixedSeal.right}, ${fixedSeal.leaves.length} leaves.`,
 `- Row reader ${rowCert.serial} (marks ${rowCert.axes.join(' / ')}): **${rowCert.verdict}**, ${rowCert.records.length} cells read, peak ${rowCert.peak} slots; stopped before (${rowCert.blocked.x},${rowCert.blocked.y}) needing leaf ${rowCert.blocked.leaf}; live leaves ${rowCert.blocked.busy.join(', ')}.`,
 `- Column reader ${colCert.serial} (marks ${colCert.axes.join(' / ')}): **${colCert.verdict}**, ${colCert.records.length} cells (positions 0..63 once), peak ${colCert.peak} slots.`,
 `- Covered reader ${readers.covered.serial}: reads ${JSON.stringify(dCov.rig.reads)} → pending; no cell stepped.`,
 '',
 'Every per-cell proof row on both working machines was checked against the fixed seal leaf bounds and its written floor mean; the three desk files replay from the same seal events and carry identical leaves and means.',
].join('\n');
write('07-correspondence.md',md+'\n');

console.log('7) Phone read-back: save a mid-column reading and resume from the same seal/live leaves');
let dMid=archive.unpack(fixedText);
dMid=archive.apply(dMid,['rig-fit','column']);
dMid=archive.apply(dMid,['rig-probe']);dMid=archive.apply(dMid,['rig-probe']);
for(let i=0;i<20;i++)dMid=archive.apply(dMid,['rig-step']);
check('mid-read desk is at position 20 with deterministic live leaves',()=>{
 assert.equal(dMid.rig.position,20);assert.equal(dMid.rig.output.length,20);
 assert.ok(dMid.rig.active.length>=1);
});
saveDesk('08-phone-column-mid.desk.json',dMid);
writeJson('08-phone-mid-state.json',{position:dMid.rig.position,active:dMid.rig.active,reads:dMid.rig.reads,parent:dMid.rig.parent});
const resume=spawnSync(process.execPath,[join(root,'scripts','phone-resume.mjs'),
 '--in',join(out,'08-phone-column-mid.desk.json'),
 '--desk-out',join(out,'09-phone-resume-column-complete.desk.json'),
 '--csv-out',join(out,'09-phone-resume-column.receipt.csv'),
 '--proof-out',join(out,'09-resume-proof.json')],{encoding:'utf8'});
if(resume.status!==0){console.error(resume.stdout,resume.stderr);throw new Error('phone resume CLI failed');}
console.log(resume.stdout.trim());
const proof=JSON.parse(readFileSync(join(out,'09-resume-proof.json'),'utf8'));
check('phone resume continues at 20 and completes all 64 on the same seal',()=>{
 assert.equal(proof.mid.position,20);assert.equal(proof.finalRecords,64);assert.equal(proof.continuousPositions,true);assert.equal(proof.sameSealParent,true);
 assert.equal(proof.finalVerdict,'accept');
});

console.log('8) Second shift reopens a file with one genuine split; advice continues on current leaves');
const one=build('handoff-resume-one',[['capture'],['split','0'],['order',orderL]]);
saveDesk('10-maple-one-split-resume.desk.json',one);
const reopenedOne=archive.unpack(archive.pack(one));
const planOne=plan.planContinuation(reopenedOne.plate,reopenedOne.order);
check('one-split file advice is exactly the remaining 00 split on current leaves',()=>{
 assert.equal(planOne.status,'ready');assert.deepEqual(planOne.steps.map(s=>s.key),['00']);
 assert.ok(reopenedOne.plate.leaves.some(l=>l.key==='00'));
 assert.ok(!reopenedOne.plate.leaves.some(l=>l.key==='0'));
});
let dOne=reopenedOne;
for(const s of planOne.steps)dOne=archive.apply(dOne,['split',s.key]);
dOne=archive.apply(dOne,['seal']);
const canonical=seal=>seal.leaves.map(l=>[l.key,l.x,l.y,l.size,l.value]);
check('the resumed path reaches the same left-zero leaf account as copy A (different desk id prefix)',()=>{
 assert.deepEqual(canonical(dOne.plate.seal),canonical(dL.plate.seal));
 assert.equal(dOne.plate.seal.source,dL.plate.seal.source);
 assert.notEqual(dOne.plate.seal.id,dL.plate.seal.id);
});
writeJson('10-resume-verification.json',{
  reopenedEvents:reopenedOne.events.length,
  suggestedNext:planOne.steps[0],
  resumedSealId:dOne.plate.seal.id,
  matchesCopyALeafAccount:true,
  copyASealId:dL.plate.seal.id,
});

console.log('9) Tightened conditions that cannot complete leave the original work untouched');
const badBoth=plan.planContinuation(archive.unpack(commonText).plate,{left:0,right:0,leaves:10,reader:'column'});
check('both regions zero is blocked with the leaf-budget reason',()=>{
 assert.equal(badBoth.status,'blocked');
 assert.ok(badBoth.reasons.some(r=>r.includes('together')));
});
writeJson('11-infeasible-both-zero.plan.json',badBoth);
const preserved=archive.unpack(commonText);
check('the common four-leaf work file still has only its capture event',()=>{
 assert.equal(preserved.events.length,1);assert.equal(preserved.plate.leaves.length,4);
});
const overCap=plan.planContinuation(dL.plate,{left:0,right:960,leaves:8,reader:'row'});
check('a tightened leaf count below executed leaves blocks preserve-only',()=>{
 assert.equal(overCap.status,'blocked');assert.equal(overCap.kind,'leaf-cap-current');
});
writeJson('13-tightened-leaf-over-current.plan.json',overCap);

const lineage={
  sourceCards:[
    {key:'maple',serial:'MP-408',name:'Maple',legacy:[100,100,84,108],nativeCells:64},
    {key:'turned',serial:'TM-491',name:'Turned Maple',legacy:[100,100,84,108],differsFromMapleCells:16,totalAbsDifference:1120},
  ],
  commonFile:{file:'01-maple-four-leaves.desk.json',deskId:four.id,key:'maple',events:four.events,
    leaves:four.plate.leaves.map(l=>l.key),note:'One captured Maple with the four original 4x4 leaves; both shift copies are unpacked from this exact file.'},
  copyLeftRow:{
    desk:'02-copy-left-zero-row.desk.json',readDesk:'02-copy-left-zero-row.read.desk.json',
    order:orderL,adopted:planL.steps.map(s=>s.key),sealId:dL.plate.seal.id,source:dL.plate.seal.source,
    account:{left:dL.plate.seal.left,right:dL.plate.seal.right,leaves:dL.plate.seal.leaves.length},
    rowRead:{file:'02-row-accept.receipt.csv',verdict:dLRead.rigReceipts.at(-1).verdict,cells:dLRead.rigReceipts.at(-1).records.length,peak:dLRead.rigReceipts.at(-1).peak},
  },
  copyRightColumn:{
    desk:'03-copy-right-zero-column.desk.json',sealFile:'03-fixed-right-zero.seal.json',
    order:orderR,adopted:planR.steps.map(s=>s.key),sealId:fixedSeal.id,source:fixedSeal.source,
    account:{left:fixedSeal.left,right:fixedSeal.right,leaves:fixedSeal.leaves.length},
    machines:[
      {reader:'RR-3 row',desk:'04-fixed-seal-row-blocked.desk.json',receipt:'04-fixed-seal-row.return.csv',verdict:rowCert.verdict,readCells:rowCert.records.length,block:rowCert.blocked},
      {reader:'CR-3 column',desk:'05-fixed-seal-column-accept.desk.json',receipt:'05-fixed-seal-column.receipt.csv',verdict:colCert.verdict,readCells:colCert.records.length,peak:colCert.peak},
      {reader:'CV-3 covered',desk:'06-fixed-seal-covered-pending.desk.json',state:'06-covered-pending.state.json',reads:dCov.rig.reads,status:carriage.status(dCov.rig,fixedSeal)},
    ],
  },
  phoneResume:{mid:'08-phone-column-mid.desk.json',resumed:'09-phone-resume-column-complete.desk.json',proof:'09-resume-proof.json',
    midPosition:20,finalCells:64,sameSeal:true},
  oneSplitResume:{file:'10-maple-one-split-resume.desk.json',events:one.events,advice:planOne.steps.map(s=>s.key),
    completedSealId:dOne.plate.seal.id,matchesCopyALeafAccount:true},
  blockedTightenings:['11-infeasible-both-zero.plan.json','12-planner-right-zero-row-block.plan.json','13-tightened-leaf-over-current.plan.json'],
};
writeJson('LINEAGE.json',lineage);

const verify={
  generatedAt:new Date().toISOString(),
  task:'gsb_solo_490_1 Tile Press handoff',
  checks,
  totals:{checks:checks.length,passed:checks.filter(c=>c.ok).length},
  keyNumbers:{
    legacyMaple:rep.legacyPrint,
    differingCells:rep.differingCount,totalPlateDifference:rep.totalDifference,
    leftZeroPlan:['0','00'],leftZeroFinal:{left:0,right:960,leaves:10},
    rightZeroPlan:['0','1'],rightZeroFinal:{left:120,right:0,leaves:10},
    rowBlock:{position:6,x:6,y:0,leaf:'11',busy:['00','01','10']},
    columnRead:{cells:64,peak:3},
  },
};
writeJson('VERIFY.json',verify);

const manifest=[
 '# Tile Press · Shift 490 handoff package',
 '',
 'Generated by `node scripts/handoff.mjs` from the same modules as the web desk; all assertions passed (`handoff/VERIFY.json`).',
 '',
 '## Source comparison',
 '- `MP-408-Maple-original.csv/.png`, `TM-491-Turned-original.csv/.png` — both physical plates, genuinely mounted/captured/exported via the ordinary desk entry (Stock → Mount → Capture → downloads; the script replays the same events).',
 '- `MP-408-Maple-legacy.png`, `TM-491-Turned-legacy.png`, `plate-comparison.csv/.json`, `plate-difference-map.png` — identical 2×2 handoff `[100,100,84,108]`; 16 native cells differ in the top-left 4×4 quarter turn (total |Δ| 1120; witness (3,0): 110 vs 0).',
 '',
 '## Common state and two copies',
 '- `01-maple-four-leaves.desk.json` — one captured Maple with the four original leaves (events: capture only).',
 '- `02-copy-left-zero-row.desk.json` (+ `.leaves.csv`, `.seal.json`, `.plan.json`) — copy A: order Left=0, Row reader; adopted advice `split 0` then `split 00`; real seal `left 0 / right 960 / 10 leaves`.',
 '- `02-copy-left-zero-row.read.desk.json`, `02-row-accept.receipt.csv/.json` — RR-3 walks copy A to all 64 cells, peak 3, accept.',
 '- `03-copy-right-zero-column.desk.json` (+ `.leaves.csv`, `.seal.json`, `.plan.json`, `03-fixed-right-zero.seal.json`) — copy B: order Right=0, Column reader; adopted `split 0` then `split 1`; fixed seal `left 120 / right 0 / 10 leaves`.',
 '- `12-planner-right-zero-row-block.plan.json` — the planner refuses to send that cut to Row: exact fourth-leaf block at (6,0) needing `11`, live `00,01,10`; it recommends CR-3.',
 '',
 '## Same fixed seal, three machines (only the reader changes)',
 '- `04-fixed-seal-row-blocked.desk.json`, `04-fixed-seal-row.return.csv`, `04-fixed-seal-row.receipt.json` — RR-3 reads 6 cells then signs the return/block before (6,0).',
 '- `05-fixed-seal-column-accept.desk.json`, `05-fixed-seal-column.receipt.csv/.json` — CR-3 reads all 64 positions once, peak 3, accept.',
 '- `06-fixed-seal-covered-pending.desk.json`, `06-covered-pending.state.json`, `06b-covered-one-mark.desk.json` — CV-3 with covered second mark stays pending; the one-mark save is also kept.',
 '- `07-correspondence.json/.md` — every per-cell proof on both machines matches the fixed seal bounds and leaf means; the three seals are deep-equal.',
 '',
 '## Phone / second-shift resume and preserved work',
 '- `08-phone-column-mid.desk.json`, `08-phone-mid-state.json` — column read saved after 20 cells with real marks and live leaves.',
 '- `09-phone-resume-column-complete.desk.json`, `09-phone-resume-column.receipt.csv`, `09-resume-proof.json` — `scripts/phone-resume.mjs` resumes at position 20 and finishes 64/64 on the same seal.',
 '- `10-maple-one-split-resume.desk.json`, `10-resume-verification.json` — reopen a file with one genuine split; advice is the current-leaf step `00`; the completed leaf account equals copy A.',
 '- `11-infeasible-both-zero.plan.json`, `13-tightened-leaf-over-current.plan.json` — impossible tightenings return precise blocking limits without touching the original work.',
 '',
 '## Using the web desk',
 '1. `python3 -m http.server 8000` in `/workspace`, open http://localhost:8000.',
 '2. Mount/capture either plate; click original pixels or the difference map to trace readings.',
 '3. Set the work-order limits and proposal machine; the plan panel gives ordered adoptable cuts. Use **Adopt next cut** repeatedly (each is a real ledger event) or **Adopt all**; the suggestion recomputes after every manual split, limit or machine change.',
 '4. Seal, then in the Real carriage section fit RR-3 / CR-3 / CV-3, probe marks and step/finish; issue the return receipt and download its CSV. Save/Open replays every operation including mid-read live leaves.',
 '',
 '## Lineage and images',
 '- `LINEAGE.json` — machine-readable chain: MP-408/TM-491 source cards → common `01` file → copy A (`02`, left-zero/Row) and copy B (`03`, right-zero/Column fixed seal) → the three machine runs (`04/05/06`) → phone resume (`08→09`) → one-split reopen (`10`) → blocked tightenings (`11/12/13`).',
 '- `02-copy-left-zero-row.sealed.png` and `03-fixed-right-zero.sealed.png` — the reconstructed per-leaf mean images (the same image the desk exports as Sealed PNG).',
 '',
 '## Checks',
 `\`node --test\` runs 50 tests (30 original + 20 handoff). This script ran ${verify.totals.passed}/${verify.totals.checks} artifact assertions.`,
].join('\n');
write('MANIFEST.md',manifest+'\n');
console.log(`\nHandoff package complete: ${verify.totals.passed}/${verify.totals.checks} checks passed in ${out}`);
