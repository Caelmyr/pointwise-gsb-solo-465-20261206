import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import * as stock from '../src/stock.mjs';
import * as master from '../src/master.mjs';
import * as archive from '../src/archive.mjs';
import * as carriage from '../src/carriage.mjs';
import * as plan from '../src/plan.mjs';
import * as compare from '../src/compare.mjs';
import * as record from '../src/record.mjs';
import {encodePng} from '../src/png.mjs';
import {normalizeOrder} from '../src/workorder.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const src=join(here,'..','src');
const maplePlate=()=>master.capture(master.mount('maple','handoff-test'));
const deskWith=(id,events)=>events.reduce((s,e)=>archive.apply(s,e),archive.boot('maple',id));
const orderL=normalizeOrder({left:0,right:960,leaves:10,reader:'row'});
const orderR=normalizeOrder({left:120,right:0,leaves:10,reader:'column'});
const fixedRightSeal=()=>{
 const d=deskWith('handoff-seal',[['capture'],['order',orderR],['split','0'],['split','1'],['seal']]);
 return d.plate.seal;
};

test('compare | both physical plates share the old 2x2 handoff but differ in 16 native cells',()=>{
 const rep=compare.plateComparison();
 assert.equal(rep.legacyEqual,true);
 assert.deepEqual(rep.legacyPrint,[100,100,84,108]);
 assert.equal(rep.plates[0].serial,'MP-408');
 assert.equal(rep.plates[1].serial,'TM-491');
 assert.equal(rep.differingCount,16);
 assert.equal(rep.onlyTopLeftBlock,true);
 assert.equal(rep.totalDifference,1120);
 assert.deepEqual(rep.witness,{x:3,y:0,maple:110,turned:0});
 const t=compare.traceCell('maple',3,0);
 assert.equal(t.serial,'MP-408');assert.equal(t.value,110);assert.equal(t.quadrant,'TL');assert.equal(t.legacyMean,100);
 const u=compare.traceCell('turned',3,0);
 assert.equal(u.serial,'TM-491');assert.equal(u.value,0);
 assert.throws(()=>compare.traceCell('maple',8,0),RangeError);
 assert.ok(compare.comparisonCsv(rep).split('\n').length>=17);
});

test('order | defaults are the usual 120 / 960 / ten and tighten-only leaf cap',()=>{
 assert.deepEqual(normalizeOrder({}),{left:120,right:960,leaves:10,reader:'row'});
 assert.equal(normalizeOrder({leaves:3}).leaves,3);
 assert.equal(normalizeOrder({leaves:99}).leaves,10);
 assert.equal(normalizeOrder({left:-5}).left,0);
});

test('plan | left-zero order for Row returns the executable 0 then 00 sequence',()=>{
 const p=plan.planContinuation(maplePlate(),orderL);
 assert.equal(p.status,'ready');
 assert.deepEqual(p.steps.map(s=>s.key),['0','00']);
 assert.deepEqual(p.steps.map(s=>s.after),[
  {left:120,right:960,leaves:7},
  {left:0,right:960,leaves:10},
 ]);
 assert.deepEqual(p.final,{left:0,right:960,leaves:10});
 assert.equal(p.walk.complete,true);assert.equal(p.walk.peak,3);
 assert.equal(p.reader.serial,'RR-3');
});

test('plan | right-zero order for Column returns 0 then 1 and the column walk clears 64 cells',()=>{
 const p=plan.planContinuation(maplePlate(),orderR);
 assert.equal(p.status,'ready');
 assert.deepEqual(p.steps.map(s=>s.key),['0','1']);
 assert.deepEqual(p.final,{left:120,right:0,leaves:10});
 assert.equal(p.walk.complete,true);assert.equal(p.walk.read,64);assert.equal(p.walk.peak,3);
 assert.equal(p.reader.serial,'CR-3');
});

test('plan | the same right-zero cut is refused for Row with the exact fourth-leaf block',()=>{
 const p=plan.planContinuation(maplePlate(),{...orderR,reader:'row'});
 assert.equal(p.status,'blocked');
 assert.equal(p.kind,'limits');
 assert.ok(p.block);
 assert.deepEqual(p.block.at,{position:6,x:6,y:0});
 assert.equal(p.block.needLeaf,'11');
 assert.deepEqual(p.block.busy,['00','01','10']);
 assert.ok(p.reasons.some(r=>r.includes('RR-3')));
 const alt=p.alternatives.find(a=>a.readerKey==='column');
 assert.ok(alt&&alt.read===64&&alt.peak===3);
});

test('plan | tightening both region losses to zero is impossible inside ten leaves and preserves the state',()=>{
 const before=maplePlate();
 const p=plan.planContinuation(before,{left:0,right:0,leaves:10,reader:'column'});
 assert.equal(p.status,'blocked');
 assert.ok(p.reasons.some(r=>r.includes('together')));
 assert.equal(before.leaves.length,4); // planner never mutates the work file
});

test('plan | a leaf limit below the current executed count is a precise preserve-only block',()=>{
 const d=deskWith('handoff-cap',[['capture'],['split','0'],['split','00']]); // 10 real leaves
 const p=plan.planContinuation(d.plate,{left:0,right:960,leaves:8,reader:'row'});
 assert.equal(p.status,'blocked');assert.equal(p.kind,'leaf-cap-current');
 assert.ok(p.reasons[0].includes('already holds 10 real leaves'));
 assert.equal(d.plate.leaves.length,10);
});

test('plan | reopening a file with one genuine split continues from the current leaves',()=>{
 const d=deskWith('handoff-resume',[['capture'],['split','0'],['order',orderL]]);
 assert.equal(d.plate.leaves.length,7);
 const reopened=archive.unpack(archive.pack(d));
 const p=plan.planContinuation(reopened.plate,reopened.order);
 assert.equal(p.status,'ready');
 assert.deepEqual(p.steps.map(s=>s.key),['00']);
 // The parent leaf 0 no longer exists as a current leaf; advice uses 00.
 assert.ok(reopened.plate.leaves.some(l=>l.key==='00'));
 assert.ok(!reopened.plate.leaves.some(l=>l.key==='0'));
});

test('plan | an already compliant current partition needs zero steps',()=>{
 let p=master.capture(master.mount('maple','handoff-done'));
 p=master.refine(p,'0');p=master.refine(p,'00');
 const advice=plan.planContinuation(p,orderL);
 assert.equal(advice.status,'ready');assert.equal(advice.steps.length,0);
});

test('plan | changing the target machine changes the executable advice',()=>{
 const plate=maplePlate();
 const row=plan.planContinuation(plate,{...orderR,reader:'row'});
 const col=plan.planContinuation(plate,orderR);
 assert.equal(row.status,'blocked');assert.equal(col.status,'ready');
});

test('carriage | the fixed right-zero seal blocks Row before (6,0) with the live leaves',()=>{
 const seal=fixedRightSeal();
 let h=carriage.mount(seal,'row');
 h=carriage.probe(h);h=carriage.probe(h);
 assert.deepEqual(h.reads,['X+','Y+']);
 for(let i=0;i<6;i++)h=carriage.step(h,seal);
 assert.equal(h.position,6);assert.equal(h.output.length,6);
 h=carriage.step(h,seal); // the seventh attempt stops before p6
 assert.ok(h.blocked);
 assert.deepEqual(h.blocked,{position:6,x:6,y:0,leaf:'11',busy:['00','01','10'],slots:3,serial:'RR-3'});
 assert.equal(h.position,6);assert.equal(h.output.length,6); // current cell not skipped/read
 assert.equal(carriage.status(h,seal),'reject');
 const cert=carriage.issue(h,seal).receipt;
 assert.equal(cert.verdict,'reject');assert.equal(cert.records.length,6);assert.equal(cert.peak,3);
 const csv=record.rigReceived(cert).trim().split('\n');
 assert.equal(csv.length,8); // header + 6 cells + block row
 assert.ok(csv[csv.length-1].includes('BLOCKED_BEFORE_CELL'));
 assert.ok(csv[csv.length-1].includes('00|01|10'));
 assert.ok(record.rigBlockNote(cert).includes('RR-3'));
 assert.ok(record.rigBlockNote(cert).includes('(6,0)'));
 assert.ok(record.rigBlockNote(cert).includes('leaf 11'));
});

test('carriage | the same fixed seal is fully read by Column: 64 cells, once each, peak 3',()=>{
 const seal=fixedRightSeal();
 let h=carriage.mount(seal,'column');
 h=carriage.probe(h);h=carriage.probe(h);
 h=carriage.finish(h,seal);
 assert.equal(carriage.status(h,seal),'accept');
 assert.equal(h.output.length,64);
 assert.deepEqual(h.output.map(r=>r.position),Array.from({length:64},(_,i)=>i));
 assert.equal(new Set(h.output.map(r=>`${r.x},${r.y}`)).size,64);
 assert.equal(h.peak,3);assert.deepEqual(h.active,[]);
 const cert=carriage.issue(h,seal).receipt;
 assert.equal(cert.verdict,'accept');assert.equal(cert.blocked,null);
 const csv=record.rigReceived(cert).trim().split('\n');
 assert.equal(csv.length,65);
 // Every per-cell proof corresponds to the fixed seal leaf account.
 for(const r of cert.records){
  const leaf=seal.leaves.find(l=>l.x<=r.x&&r.x<l.x+l.size&&l.y<=r.y&&r.y<l.y+l.size);
  assert.equal(r.leaf,leaf.key);
  assert.equal(r.value,leaf.value);
  assert.ok(r.slots>=1&&r.slots<=3);
 }
 assert.ok(cert.records.some(r=>r.loaded==='00'));
 assert.ok(cert.records.some(r=>r.released==='00'));
});

test('carriage | a 1x1 leaf mounts and releases within its single cell',()=>{
 const d=deskWith('handoff-pixel',[['capture'],['split','0'],['split','00'],['seal']]);
 const seal=d.plate.seal;
 let h=carriage.mount(seal,'row');h=carriage.probe(h);h=carriage.probe(h);
 h=carriage.step(h,seal); // p0 = (0,0) leaf 000
 const r=h.output[0];
 assert.equal(r.leaf,'000');assert.equal(r.loaded,'000');assert.equal(r.released,'000');
 assert.deepEqual(r.liveAfter,[]);assert.equal(r.slots,1);
});

test('carriage | a covered mark keeps the head pending and no cell can be stepped',()=>{
 const seal=fixedRightSeal();
 let h=carriage.mount(seal,'covered');
 h=carriage.probe(h);assert.deepEqual(h.reads,['Y+']);
 h=carriage.probe(h);assert.deepEqual(h.reads,['Y+',null]);
 assert.equal(carriage.status(h,seal),'pending');
 assert.throws(()=>carriage.step(h,seal),RangeError);
 assert.throws(()=>carriage.issue(h,seal),RangeError);
});

test('carriage | the new engine never borrows the sender expanded bitmap',()=>{
 const source=readFileSync(join(src,'carriage.mjs'),'utf8');
 const code=source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
 assert.ok(!/\.pixels\b/.test(code));
 assert.ok(code.includes('leaf.value'));
});

test('archive | rig reads and work-order changes survive pack/unpack and resume continuously',()=>{
 let d=deskWith('handoff-resume-read',[['capture'],['order',orderR],['split','0'],['split','1'],['seal'],
  ['rig-fit','column'],['rig-probe'],['rig-probe']]);
 for(let i=0;i<20;i++)d=archive.apply(d,['rig-step']);
 const mid=d.rig;
 assert.equal(mid.position,20);assert.equal(mid.output.length,20);
 const reopened=archive.unpack(archive.pack(d));
 assert.deepEqual(reopened.rig.active,mid.active);
 assert.equal(reopened.rig.position,20);
 // Resume exactly where the phone/desk left off, then finish and issue.
 let resumed=archive.apply(reopened,['rig-finish']);
 resumed=archive.apply(resumed,['rig-issue']);
 const cert=resumed.rigReceipts[0];
 assert.equal(cert.verdict,'accept');
 assert.equal(cert.records.length,64);
 assert.deepEqual(cert.records.map(r=>r.position),Array.from({length:64},(_,i)=>i));
 assert.equal(cert.parent,resumed.plate.seal.id);
 // A one-shot full run produces the same per-cell proof.
 const oneShot=carriage.issue(carriage.finish(
   (()=>{let h=carriage.mount(resumed.plate.seal,'column');h=carriage.probe(h);h=carriage.probe(h);return h;})(),
   resumed.plate.seal),resumed.plate.seal).receipt;
 assert.deepEqual(cert.records.map(r=>[r.position,r.x,r.y,r.leaf,r.value,r.slots]),
   oneShot.records.map(r=>[r.position,r.x,r.y,r.leaf,r.value,r.slots]));
});

test('archive | the Row block event stream round-trips with its return receipt',()=>{
 let d=deskWith('handoff-row-block',[['capture'],['order',orderR],['split','0'],['split','1'],['seal'],
  ['rig-fit','row'],['rig-probe'],['rig-probe']]);
 while(carriage.status(d.rig,d.plate.seal)==='ready'){
  d=archive.apply(d,['rig-step']);
  if(d.rig.blocked)break;
 }
 d=archive.apply(d,['rig-issue']);
 const again=archive.unpack(archive.pack(d));
 assert.deepEqual(again,d);
 assert.equal(again.rigReceipts.length,1);
 assert.equal(again.rigReceipts[0].verdict,'reject');
 assert.deepEqual(again.rig.blocked.busy,['00','01','10']);
});

test('archive | rig events require a sealed plate and unknown events are rejected',()=>{
 const d=deskWith('handoff-no-seal',[['capture']]);
 assert.throws(()=>archive.apply(d,['rig-fit','row']),RangeError);
 assert.throws(()=>archive.apply(d,['rig-probe']),RangeError);
 const forged=archive.pack(deskWith('handoff-forge',[['capture']])).replace('"capture"','"rig-issue"');
 assert.throws(()=>archive.unpack(forged),RangeError);
});

test('record | rig CSV carries parent, real axes and every live-leaf transition',()=>{
 const seal=fixedRightSeal();
 let h=carriage.mount(seal,'column');h=carriage.probe(h);h=carriage.probe(h);
 h=carriage.finish(h,seal);const cert=carriage.issue(h,seal).receipt;
 const csv=record.rigReceived(cert);
 const first=csv.split('\n')[1].split(',');
 assert.deepEqual(first.slice(0,15),[seal.id,'CR-3','Y+|X+','accept','1','0','0','0','00','30','1','00','','','00']);
 assert.equal(csv.trim().split('\n').length,65);
});

test('png | encoder writes a valid 8x8 RGBA PNG',()=>{
 const rgba=new Uint8ClampedArray(8*8*4);rgba.fill(128);
 const png=encodePng(rgba,8,8);
 assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 assert.equal(String.fromCharCode(...png.subarray(12,16)),'IHDR');
 assert.throws(()=>encodePng(rgba,9,8),RangeError);
});

test('plan | evaluateSealed re-verifies one fixed seal per machine without rebuilding it',()=>{
 const right=fixedRightSeal();
 const row=plan.evaluateSealed(right,orderR,'row');
 assert.equal(row.status,'sealed-blocked');
 assert.deepEqual(row.block.at,{position:6,x:6,y:0});
 assert.equal(row.block.needLeaf,'11');
 const col=plan.evaluateSealed(right,orderR,'column');
 assert.equal(col.status,'sealed-ready');assert.equal(col.walk.read,64);assert.equal(col.walk.peak,3);
 const cov=plan.evaluateSealed(right,orderR,'covered');
 assert.equal(cov.status,'sealed-blocked');assert.equal(cov.walk.pending,true);
 const left=deskWith('handoff-sealed-left',[['capture'],['split','0'],['split','00'],['seal']]).plate.seal;
 const lrow=plan.evaluateSealed(left,orderL,'row');
 assert.equal(lrow.status,'sealed-ready');assert.equal(lrow.walk.complete,true);
 // The seal object itself is untouched by evaluation.
 assert.equal(right.leaves.length,10);assert.equal(right.right,0);
});

test('plan | advice API exposes the shortest ordered sequence as plain data',()=>{
 const p=plan.planContinuation(maplePlate(),orderL);
 assert.equal(plan.nextStep(maplePlate(),orderL).key,'0');
 assert.equal(p.steps[0].leaf.x,0);assert.equal(p.steps[0].leaf.y,0);assert.equal(p.steps[0].leaf.size,4);
});
