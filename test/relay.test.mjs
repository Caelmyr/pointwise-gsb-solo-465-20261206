import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compatible,counts,hooks,rack,rackIds,tags,toHookIndex} from '../src/stock.mjs';
import {completion,hang,mount} from '../src/play.mjs';
import {cell,probe,probedCells} from '../src/probe.mjs';
import {degreePhoto,movesCsv,nativeHeight,nativeWidth,probeCsv} from '../src/records.mjs';
import {localKey,pack,unpack} from '../src/archive.mjs';

const go=(id,...moves)=>moves.reduce(hang,mount(id));

test('stock | both original racks have the same named local counts',()=>{
  const expected={byTag:[2,2,2,3,3,3,3],byHook:[3,4,2,2,3,2,2]};
  for(const id of rackIds)assert.deepEqual(counts(id),expected);
});
test('stock | real lichen notches trap the first three distinct tags',()=>{
  assert.deepEqual(['A','B','C'].map(id=>rack('lichen').holes[id]),[[1,2],[1,2],[1,2]]);
  assert.ok(compatible('linen','B',4));assert.ok(!compatible('lichen','B',4));
});
test('stock | initial mounts are unique and use authentic notches',()=>{
  for(const id of rackIds){
    const original=rack(id);
    assert.equal(new Set([...original.occupants.filter(Boolean),original.hand]).size,7);
    for (const hook of hooks) {
      const tag=original.occupants[hook-1];if(tag)assert.ok(compatible(id,tag,hook));
    }
  }
});
test('stock | neither inherited rack name nor malformed hook can be mounted',()=>{
  assert.throws(()=>rack('toString'));
  for(const hook of [0,'1',8,2.1,null])assert.throws(()=>toHookIndex(hook));
});
test('stock | all tags and numbered hooks have one normal reading range',()=>{
  assert.equal(tags.length,7);assert.equal(hooks.length,7);
  assert.equal(rack('linen').waxHook,1);
  assert.throws(()=>compatible('linen','_',2));
});

test('play | using an occupied hook transfers the displaced tag to hand',()=>{
  const stage=go('linen',2,4);
  assert.equal(stage.hand,'D'); assert.deepEqual(stage.occupants,['G','A','E','B','F','C',null]);
  assert.deepEqual(stage.moves,[{hook:2,inserted:'A',displaced:'B',breaks:false},{hook:4,inserted:'B',displaced:'D',breaks:false}]);
});
test('play | short route really opens the old wax once and fills the rack',()=>{
  const final=go('linen',1,7);
  assert.ok(completion(final));assert.deepEqual(final.broken,[1]);
  assert.deepEqual(final.occupants,['A','B','E','D','F','C','G']);
  assert.deepEqual(final.moves.map(x=>x.breaks),[true,false]);
  assert.throws(()=>hang(final,7),/already full/);
});
test('play | the four moves really preserve wax on hook one',()=>{
  const final=go('linen',2,4,5,7);
  assert.equal(final.hand,null);assert.ok(completion(final));assert.deepEqual(final.broken,[]);
  assert.deepEqual(final.occupants,['G','A','E','B','D','C','F']);
});
test('play | lichen never gains a free hook by replacing one of the three blocked tags',()=>{
  const state=go('lichen',1,2,1,2);
  assert.ok(['A','B','C'].includes(state.hand));assert.equal(state.occupants[6],null);assert.ok(!completion(state));
  assert.throws(()=>hang(state,7),/does not fit/);
});
test('play | a second physical use of the wax hook cannot charge the wax twice',()=>{
  const state=go('linen',1,1,1);
  assert.deepEqual(state.broken,[1]);assert.deepEqual(state.moves.map(m=>m.breaks),[true,false,false]);
  const a=mount();assert.throws(()=>hang(a,4),/does not fit/);assert.equal(a.moves.length,0);
});

test('probe | a sampled false notch is different from an unread one',()=>{
  let state=mount('linen');assert.equal(cell(state,'C',3),null);
  state=probe(state,'C',3);assert.equal(cell(state,'C',3),false);
  assert.equal(cell(state,'C',6),null);state=probe(state,'C',6);assert.equal(cell(state,'C',6),true);
});
test('probe | the actual reading of B4 separates both original fixtures',()=>{
  assert.equal(cell(probe(mount('linen'),'B',4),'B',4),true);
  assert.equal(cell(probe(mount('lichen'),'B',4),'B',4),false);
});
test('probe | reading a buried notch never changes the hand or wax seal',()=>{
  const before=go('linen',2); const after=probe(before,'C',6);
  assert.equal(after.hand,before.hand);assert.deepEqual(after.occupants,before.occupants);assert.deepEqual(after.broken,[]);
});
test('probe | repeated inspection does not create a second reading',()=>{
  const clean=mount();const one=probe(clean,'B',2);
  assert.equal(probe(one,'B',2),one);assert.equal(one.log.length,1);assert.deepEqual(clean.log,[]);
});
test('probe | read table includes all physical cells and retained gaps',()=>{
  const data=probedCells(probe(mount(),'A',1));
  assert.equal(data.length,49);assert.deepEqual(data[0],['A',1,true]);assert.deepEqual(data.at(-1),['G',7,null]);
});

test('records | old native photo carries no information about which original is mounted',()=>{
  assert.deepEqual(degreePhoto(mount('linen')),degreePhoto(mount('lichen')));
});
test('records | original photo has independent tag and hook colors and a real occupancy row',()=>{
  const pixels=degreePhoto(mount());const at=(x,y)=>Array.from(pixels.slice(4*(16*y+x),4*(16*y+x)+4));
  assert.deepEqual([nativeWidth,nativeHeight],[16,9]);
  assert.deepEqual(at(0,5),[231,182,118,255]);assert.deepEqual(at(10,3),[119,192,180,255]);
  assert.deepEqual(at(5,8),[218,221,195,255]);assert.deepEqual(at(6,8),[31,49,44,255]);
});
test('records | occupied count changes only after a real empty-hook placement',()=>{
  const initial=degreePhoto(mount());const first=go('linen',1);
  assert.deepEqual(degreePhoto(first),initial);assert.notDeepEqual(degreePhoto(hang(first,7)),initial);
});
test('records | native ledger saves only actual exchanges and their real displaced tags',()=>{
  assert.equal(movesCsv(go('linen',1,7)),'turn,hook,inserted,displaced,wax_broken\n1,1,A,G,1\n2,7,G,,0\n');
  assert.equal(movesCsv(mount()),'turn,hook,inserted,displaced,wax_broken\n');
});
test('records | exported support distinguishes blanks from measured zeros',()=>{
  const data=probeCsv(probe(probe(mount(),'A',3),'A',1));
  assert.match(data,/tag,hook,fit\nA,1,1\nA,2,\nA,3,0\n/);
});

test('archive | a two-move board reopens with the authentic hand and intact wax',()=>{
  const half=go('linen',2,4), reopened=unpack(pack(half));
  assert.deepEqual(reopened,half); assert.equal(reopened.hand,'D');
  assert.deepEqual(hang(hang(reopened,5),7),go('linen',2,4,5,7));
});
test('archive | the read tray and exact selected rack restore independently',()=>{
  const worked=probe(go('lichen',1),'D',5);
  const rebuilt=unpack(pack(worked));assert.equal(rebuilt.id,'lichen');assert.equal(cell(rebuilt,'D',5),true);
  assert.deepEqual(rebuilt,worked);
});
test('archive | claims about derived occupants never manufacture a winning board',()=>{
  const data=JSON.parse(pack(mount()));data.hand=null;data.occupants=tags.slice();
  assert.ok(!completion(unpack(JSON.stringify(data))));
});
test('archive | incompatible attempts and fake actions fail static replay',()=>{
  const data=JSON.parse(pack(mount()));data.actions=[{action:'hang',hook:7}];assert.throws(()=>unpack(JSON.stringify(data)),/does not fit/);
  data.actions=[{action:'sign'}];assert.throws(()=>unpack(JSON.stringify(data)),/unknown/);
});
test('archive | a finished board cannot process extra actions as games',()=>{
  const data=JSON.parse(pack(go('linen',1,7)));data.actions.push({action:'hang',hook:1});assert.throws(()=>unpack(JSON.stringify(data)),/already full/);
});

const html=()=>readFile(new URL('../index.html',import.meta.url),'utf8');
const source=()=>readFile(new URL('../src/panel.mjs',import.meta.url),'utf8');
test('panel | normal game and compatibility plate share one page entry',async()=>{
  const content=await html();assert.match(content,/<div id="hooks"/);assert.match(content,/id="probe-grid"/);
  assert.match(content,/type="module" src="src\/panel.mjs"/);
});
test('panel | the normal hook button dispatches the actual occupied move',async()=>{
  assert.match(await source(),/click',\(\)=>doAction\(\(\)=>hang\(state,hook\)\)/);
});
test('panel | true probe statuses are visible and do not use one blank label',async()=>{
  assert.match(await source(),/sampled===null\?'unread':sampled\?'fits':'blocked'/);
});
test('panel | the original native photo is built from real board counts',async()=>{
  assert.match(await source(),/new ImageData\(degreePhoto\(state\),nativeWidth,nativeHeight\)/);
  assert.match(await source(),/toBlob\(blob=>download\(blob,'image\/png'/);
});
test('panel | portable save and open retain the current game independently',async()=>{
  assert.equal(localKey,'seal-hangers/board');
  assert.match(await source(),/localStorage.setItem\(localKey,pack\(state\)\)/);
  assert.match(await html(),/id="open" type="file"/);
});

const panelSource=()=>readFile(new URL('../src/panel.mjs',import.meta.url),'utf8');
test('panel | evidence, ticket and relay workspaces each get their own page section',async()=>{
  const content=await html();
  for (const id of ['evidence-grid','diagnosis','route-list','ticket-hooks','relay-report','right-order']){
    assert.match(content,new RegExp(`id="${id}"`));
  }
});
test('panel | evidence seeds only probe reads and never the selected rack name',async()=>{
  assert.match(await panelSource(),/evidence=evidenceFromReadings\(state\.readings\)/);
});
test('panel | route planning runs on detached copies and real tickets advance separately',async()=>{
  const code=await panelSource();
  assert.match(code,/planRoutes\(state\.id\)/);
  assert.match(code,/ticket=advanceTicket\(ticket,hook\)/);
  assert.match(code,/openTicket\(state\.id,route\.route/);
});
test('panel | relay building uses the finished short ticket and the independently read right order',async()=>{
  const code=await panelSource();
  assert.match(code,/buildRelay\(source,readRightOrder\(\)\)/);
  assert.match(code,/buildPartialRelay\(source,known,unknown\)/);
});
test('panel | evidence, ticket and relay each persist under their own storage key',async()=>{
  const code=await panelSource();
  assert.match(code,/const evidenceKey='seal-hangers\/evidence'/);
  assert.match(code,/const ticketKey='seal-hangers\/ticket'/);
  assert.match(code,/const relayKey='seal-hangers\/relay'/);
});
