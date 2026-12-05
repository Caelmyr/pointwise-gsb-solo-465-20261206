import assert from 'node:assert/strict';
import {test} from 'node:test';
import {padIndex, pads, start, trayPixels} from '../src/stock.mjs';
import {branch, install, liveEdge} from '../src/pipe.mjs';
import {pump} from '../src/pressure.mjs';
import {group, sweep} from '../src/transfer.mjs';
import {replay, slip, verifySlip} from '../src/station.mjs';
import {journal, openShift, saveShift} from '../src/session.mjs';

const original = () => start('DM-01L');
const right = () => start('DM-01R');
const old = work => pump(work, 'B', 2);
const vent = work => pump(work, 'B', -2);
const beforePass = () => vent(old(original()));
const receipt = () => sweep(beforePass());
const sum = values => values.reduce((running, current) => running + current, 0);

test('stock | both real originals start with the same readings', () => assert.deepEqual(original().vacuum, right().vacuum));
test('stock | the four original gauges are three two two three', () => assert.deepEqual(original().vacuum, [3,2,2,3]));
test('stock | original stock cannot be invented', () => assert.throws(() => start('DM-02'), /original tray/));
test('stock | piece A and D use their original diagonal pixels', () => assert.deepEqual(trayPixels(['D','A']), [38,129,111,255,0,0,0,0,0,0,0,0,173,77,103,255]));
test('stock | no duplicate piece or supplementary pump port', () => { assert.throws(() => trayPixels(['A','A'])); assert.throws(() => padIndex('E')); });

test('pipe | only the installed original branch can redistribute a stroke', () => assert.deepEqual(branch(right(), 'B'), [1]));
test('pipe | a nozzle appears ahead of its actual neighbour', () => assert.deepEqual(branch(original(), 'B'), [1,0]));
test('pipe | an AB sleeve keeps all old readings yet removes the AB edge', () => {const prior = old(original());const next = install(prior,'AB');assert.deepEqual(next.vacuum,prior.vacuum);assert.equal(liveEdge(next),null);});
test('pipe | an AB sleeve leaves the separate CD original attached', () => assert.equal(liveEdge(install(right(),'AB')),'CD'));
test('pipe | the first sleeve is locked and a second fitting is rejected', () => assert.throws(() => install(install(original(),'AB'),'CD'), /locked/));

test('pressure | the earlier actual draw leaves identical exact four gauges', () => {assert.deepEqual(old(original()).vacuum,[3,4,2,3]);assert.deepEqual(old(right()).vacuum,[3,4,2,3]);});
test('pressure | the real B vent gives B the odd unit on the AB branch', () => assert.deepEqual(beforePass().vacuum,[2,3,2,3]));
test('pressure | a B vent cannot change the disconnected CD circuit', () => assert.deepEqual(vent(old(right())).vacuum,[3,2,2,3]));
test('pressure | a two-unit stroke changes exactly two total units', () => assert.equal(sum(beforePass().vacuum) - sum(old(original()).vacuum),-2));
test('pressure | an overrange stroke cannot partially update the circuit', () => { const input=pump(right(),'B',-2);const snap=structuredClone(input);assert.throws(() => vent(input), /range/);assert.deepEqual(input,snap); });

test('transfer | only the post-stroke gauges move the corresponding original pieces', () => assert.deepEqual(receipt().pass,{original:['B','D'],pickup:['A','C']}));
test('transfer | a gauge exactly at three keeps the actual original', () => assert.deepEqual(group([3,2,3,2]).original,['A','C']));
test('transfer | an actual receiver pass can only happen once', () => assert.throws(() => sweep(receipt()), /already/));
test('transfer | a receipt partitions all four original pieces', () => assert.deepEqual([...receipt().pass.original,...receipt().pass.pickup].sort(),pads));
test('transfer | an early downstream receipt must await a real pass', () => assert.equal(beforePass().pass,null));

test('station | swapping honest-looking same-count piece identities is rejected', () => {const forged=slip(receipt());forged.pass={original:['A','D'],pickup:['B','C']};assert.throws(() => verifySlip(forged), /disagree/);});
test('station | the actual report reconstructs all cup and transfer values', () => assert.deepEqual(verifySlip(slip(receipt())), receipt()));
test('station | standing slip preserves the old gauge report before a pass', () => assert.equal(slip(old(original())).kind,'standing'));
test('station | replacing the original source with another replayable tray is rejected', () => {const foreign=slip(receipt());foreign.source='DM-01R';assert.throws(() => verifySlip(foreign), /disagree/);});
test('station | omitting the real sleeve event invalidates a transfer receipt', () => {const report=slip(sweep(vent(install(old(original()),'AB'))));report.actions.splice(1,1);assert.throws(() => verifySlip(report), /disagree/);});

test('session | an old standing slip stays intact through new tray and reopen', () => {const oldSlip=slip(old(original()));const open=openShift(saveShift(right(),[oldSlip]));assert.deepEqual(open.archive,[oldSlip]);assert.deepEqual(open.current,right());});
test('session | mid-shift opened actual work can continue into the same pickup', () => assert.deepEqual(sweep(vent(openShift(saveShift(old(original()),[])).current)),receipt()));
test('session | a changed pressure row still fails when all totals are unchanged', () => {const saved=JSON.parse(saveShift(receipt(),[]));saved.current.actions[1].after=[3,2,2,3];assert.throws(() => openShift(JSON.stringify(saved)), /disagree/);});
test('session | every real action writes one CSV line per original pad', () => assert.equal(journal(receipt()).trim().split('\n').length,13));
test('session | CSV preserves pump direction and final actual pickup', () => {const csv=journal(receipt());assert.match(csv,/2,pump,B,-2,,B,4,3,carrier/);assert.match(csv,/3,sweep,,,,A,2,2,pickup/);});

test('pipe | both old originals with the AB sleeve actually retain the corners', () => {
  for (const variant of [original(),right()]) {
    const guarded=sweep(vent(install(old(variant),'AB')));
    assert.deepEqual(guarded.vacuum,[3,2,2,3]);
    assert.deepEqual(guarded.pass,{original:['A','D'],pickup:['B','C']});
  }
});
test('station | declaring a pass without recording one is rejected', () => {
  const report=slip(old(original()));report.kind='receipt';report.pass={original:['A','B','D'],pickup:['C']};
  assert.throws(() => verifySlip(report), /disagree/);
});
test('session | a moved original and an older slip both survive replacement and reopening', () => {
  const shifted=sweep(vent(install(old(original()),'AB')));
  const archive=[slip(old(original())),slip(shifted)];
  const opened=openShift(saveShift(right(),archive));
  assert.deepEqual(opened.archive,archive);
  assert.deepEqual(verifySlip(opened.archive[1]),shifted);
});
