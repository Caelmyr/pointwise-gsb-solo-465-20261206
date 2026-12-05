import assert from 'node:assert/strict';
import test from 'node:test';
import * as stock from '../src/stock.mjs';
import * as tree from '../src/tree.mjs';
import * as master from '../src/master.mjs';
import * as receiving from '../src/receiving.mjs';
import * as archive from '../src/archive.mjs';
import * as record from '../src/record.mjs';

const plate=(key='maple')=>master.capture(master.mount(key,'ink-01'));
const cut=(base,keys)=>keys.reduce(master.refine,base);
const seal=(keys=['0','1'])=>master.seal(cut(plate(),keys)).seal;
const begin=(p,key)=>receiving.probe(receiving.probe(receiving.mount(p,key)));
const steps=(state,p,count)=>Array.from({length:count}).reduce(s=>receiving.step(s,p),state);
const actions=(list)=>list.reduce(archive.apply,archive.boot('maple','desk-88'));
const finished=[['capture'],['split','0'],['split','1'],['seal']];

test('stock | true rotation hides under equal average prints',()=>{
 assert.deepEqual(record.legacy('maple'),[100,100,84,108]);
 assert.deepEqual(record.legacy('turned'),record.legacy('maple'));
 assert.equal(stock.source('maple')[3],110);assert.equal(stock.source('turned')[3],0);
});
test('stock | rotation leaves the other three quadrants intact',()=>{
 const a=stock.source('maple'),b=stock.source('turned');
 for(let y=0;y<8;y++)for(let x=0;x<8;x++)assert.equal(b[y*8+x],x<4&&y<4?a[(3-x)*8+y]:a[y*8+x]);
});
test('stock | capture never mutates a material original',()=>{
 const draw=stock.source('maple');draw[3]=31;assert.equal(stock.source('maple')[3],110);
});
test('stock | the two physical axes belong to the actual carriage',()=>{
 assert.deepEqual(stock.reader('row').marks,['X+','Y+']);
 assert.deepEqual(stock.reader('column').marks,['Y+','X+']);
 assert.deepEqual(stock.reader('covered').marks,['Y+',null]);
});
test('stock | only real source cards can be mounted',()=>{
 assert.throws(()=>stock.card('missing'),RangeError);assert.throws(()=>stock.reader('missing'),RangeError);
});

test('tree | the ten leaf allowance blocks a third split',()=>{
 const a=cut(plate(),['0','00']);assert.equal(a.leaves.length,10);assert.throws(()=>master.refine(a,'1'),RangeError);
});
test('tree | all source pixels occur in exactly one real leaf',()=>{
 const {leaves}=cut(plate(),['0','00']);const pixels=leaves.flatMap(tree.coordinates).map(([x,y])=>y*8+x).sort((a,b)=>a-b);
 assert.deepEqual(pixels,Array.from({length:64},(_,i)=>i));
});
test('tree | a split cannot remove the same parent twice',()=>{
 const l=tree.split(tree.root(),'0');assert.throws(()=>tree.split(l,'0'),RangeError);
});
test('tree | real descendants preserve coordinates and four sizes',()=>{
 assert.deepEqual(tree.split(tree.root(),'1').slice(1,5),[
  {key:'10',x:4,y:0,size:2},{key:'11',x:6,y:0,size:2},
  {key:'12',x:4,y:2,size:2},{key:'13',x:6,y:2,size:2},
 ]);
});
test('tree | rounded leaf sample renders each actual pixel',()=>{
 assert.equal(tree.sample([11,12,0,0,0,0,0,0,11,11],{x:0,y:0,size:2}),11);
 const a=plate(),render=tree.render(a.raw,tree.root());assert.deepEqual(render.slice(0,8),Array(8).fill(100));
});

test('master | two fixed cuts trade actual left and right error',()=>{
 const a=master.quality(cut(plate(),['0','00']));const b=master.quality(cut(plate(),['0','1']));
 assert.deepEqual([a.left,a.right,a.leaves,b.left,b.right,b.leaves],[0,960,10,120,0,10]);
});
test('master | a genuine original is required before splitting',()=>{
 const raw=master.mount('maple','paper');assert.equal(master.quality(raw),null);
 assert.throws(()=>master.refine(raw,'0'),RangeError);assert.throws(()=>master.seal(raw),RangeError);
});
test('master | limits are checked together before sealing',()=>{
 const base=plate();assert.deepEqual([master.quality(base).left,master.quality(base).right],[640,960]);
 assert.throws(()=>master.seal(cut(base,['1'])),RangeError);assert.equal(master.allowed(master.refine(base,'0')),true);
});
test('master | separate branches from one source keep distinct seal identities',()=>{
 const left=seal(['0','00']),right=seal();assert.notEqual(left.id,right.id);assert.equal(left.source,right.source);
});
test('master | a sealed partition cannot be silently refined',()=>{
 const sealed=master.seal(cut(plate(),['0']));assert.throws(()=>master.refine(sealed,'00'),RangeError);
 assert.equal(sealed.seal.leaves.find(l=>l.key==='00').value,30);
});

test('record | raw CSV carries the actual source and all points',()=>{
 const rows=record.raw(plate()).trim().split('\n');assert.equal(rows.length,65);assert.equal(rows[4],'MP-408,3,0,110');
});
test('record | 2 by 2 view keeps raw grayscale and opaque alpha',()=>{
 assert.deepEqual([...record.rgba(record.legacy('maple'))],[100,100,100,255,100,100,100,255,84,84,84,255,108,108,108,255]);
});
test('record | each sealed leaf row carries its actual origin and bounds',()=>{
 const p=seal(),rows=record.tiles(p).trim().split('\n');assert.equal(rows.length,11);
 assert.ok(rows.includes(`${p.id},MP-408,11,6,0,2,160,120,0`));
});
test('record | receipt CSV carries the same parent on each read',()=>{
 const p=seal(),cert=receiving.issue(steps(begin(p,'column'),p,64),p).receipt;
 const rows=record.received(cert).trim().split('\n');assert.equal(rows.length,65);assert.ok(rows[2].startsWith(`${p.id},CR-3,Y+|X+,accept,2,0,1,00,30`));
});
test('record | correspondence retains actual means after finer cuts',()=>{
 const p=seal(['0','00']);assert.equal(p.pixels[0],0);assert.equal(p.pixels[8],60);assert.equal(p.pixels[6],100);
});

test('archive | one real split survives handoff',()=>{
 const resumed=archive.unpack(archive.pack(actions([['capture'],['split','0']])));
 assert.equal(resumed.plate.leaves.length,7);assert.ok(resumed.plate.leaves.some(l=>l.key==='00'));
 assert.throws(()=>archive.apply(resumed,['split','0']),RangeError);
});
test('archive | same work state can yield two different sealed cuts',()=>{
 const saved=archive.pack(actions([['capture'],['split','0']]));
 const finish=key=>[['split',key],['seal']].reduce(archive.apply,archive.unpack(saved)).plate.seal;
 assert.notEqual(finish('00').id,finish('1').id);
});
test('archive | completed reads and a physical probe retain the parent on reopen',()=>{
 const a=actions([...finished,['fit','column'],['probe'],['probe'],['step'],['step']]);
 const b=archive.unpack(archive.pack(a));assert.deepEqual(a,b);assert.deepEqual(archive.apply(b,['step']).head.output[2],{x:0,y:2,leaf:'02',value:90,loaded:1,released:true});
});
test('archive | save keeps both independent carriage receipts',()=>{
 const a=actions([...finished,...['row','column'].flatMap(key=>[['fit',key],['probe'],['probe'],['finish'],['issue']])]);
 const opened=archive.unpack(archive.pack(a));assert.equal(opened.receipts.length,2);
 assert.deepEqual(opened.receipts.map(x=>x.parent),Array(2).fill(a.plate.seal.id));
});
test('archive | an invalid stored action does not mint a receipt',()=>{
 const forged=archive.pack(actions([['capture']])).replace('"capture"','"issue"');
 assert.throws(()=>archive.unpack(forged),RangeError);
});

test('receiving | pixel visits keep the real leaf identity across boundaries',()=>{
 const p=seal(),h=steps(begin(p,'row'),p,7);
 assert.deepEqual(h.output.map(r=>r.leaf),['00','00','01','01','10','10','11']);
 assert.deepEqual(h.output.map(r=>r.value),[30,30,110,110,40,40,160]);
});
test('receiving | identical capacity does not determine the physical order',()=>{
 const p=seal(),r=steps(begin(p,'row'),p,3),c=steps(begin(p,'column'),p,3);
 assert.deepEqual(r.output.map(x=>[x.x,x.y]),[[0,0],[1,0],[2,0]]);
 assert.deepEqual(c.output.map(x=>[x.x,x.y]),[[0,0],[0,1],[0,2]]);
});
test('receiving | a covered mark cannot issue a complete read',()=>{
 const p=seal(),h=begin(p,'covered');assert.equal(receiving.status(h,p),'pending');
 assert.throws(()=>receiving.step(h,p),RangeError);assert.throws(()=>receiving.issue(h,p),RangeError);
});
test('receiving | an unsealed cut cannot be fitted to a physical reader',()=>{
 assert.throws(()=>receiving.mount(null,'row'),RangeError);const p=seal(),h=begin(p,'row');
 assert.equal(receiving.status(h,seal(['0','00'])),'pending');
});
test('receiving | the legacy complete receipt has every actual pixel once',()=>{
 const p=seal(),h=steps(begin(p,'column'),p,64),cert=receiving.issue(h,p).receipt;
 assert.equal(cert.verdict,'accept');assert.equal(cert.peak,1);
 assert.equal(new Set(cert.records.map(r=>`${r.x},${r.y}`)).size,64);
});
