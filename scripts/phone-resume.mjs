#!/usr/bin/env node
// Phone / second-shift read-back resume tool.
//
// Usage:
//   node scripts/phone-resume.mjs --in handoff/08-phone-column-mid.desk.json \
//     --desk-out handoff/09-phone-resume-column-complete.desk.json \
//     --csv-out handoff/09-phone-resume-column.receipt.csv \
//     --proof-out handoff/09-resume-proof.json
//
// It opens a saved Tile Press desk whose real carriage has read a mark and/or
// walked some cells, replays the same sealed package, real marks and live
// leaves, and continues from the recorded position. It never skips a cell and
// never completes early: the final receipt must contain all 64 positions.
import {readFileSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {apply,pack,unpack} from '../src/archive.mjs';
import {rigReceived} from '../src/record.mjs';
import {status} from '../src/carriage.mjs';

export function resumePhoneRead({inPath,deskOut,csvOut,proofOut}){
  const before=unpack(readFileSync(inPath,'utf8'));
  if(!before.rig)throw new Error('The opened desk has no real-carriage reading point.');
  const mid={position:before.rig.position,active:[...before.rig.active],reads:[...before.rig.reads],parent:before.rig.parent};
  if(before.plate.seal&&before.rig.parent!==before.plate.seal.id){
    throw new Error('The reading point belongs to a different seal than the current work file.');
  }
  if(status(before.rig,before.plate.seal)==='accept'){
    throw new Error('This reading point is already complete; refusing to fabricate a resume.');
  }
  let desk=apply(before,['rig-finish']);
  desk=apply(desk,['rig-issue']);
  const cert=desk.rigReceipts[desk.rigReceipts.length-1];
  const positions=cert.records.map(r=>r.position);
  const continuous=positions.length===64&&positions.every((p,i)=>p===i);
  if(!continuous)throw new Error(`Resume did not walk every cell once (got ${positions.length} records).`);
  writeFileSync(deskOut,pack(desk));
  writeFileSync(csvOut,rigReceived(cert));
  const proof={
    input:inPath,
    mid,
    resumedFromPosition:mid.position,
    finalVerdict:cert.verdict,
    finalRecords:cert.records.length,
    peakSlots:cert.peak,
    continuousPositions:continuous,
    sameSealParent:cert.parent===mid.parent,
    axes:cert.axes,
    completedAt:new Date().toISOString(),
  };
  writeFileSync(proofOut,JSON.stringify(proof,null,2));
  return {desk,cert,proof};
}

function main(){
  const {values}=parseArgs({
    args:process.argv.slice(2),
    options:{
      in:{type:'string'},'desk-out':{type:'string'},'csv-out':{type:'string'},'proof-out':{type:'string'},
    },
  });
  for(const key of ['in','desk-out','csv-out','proof-out']){
    if(!values[key]){console.error(`Missing --${key}`);process.exit(2);}
  }
  const {proof}=resumePhoneRead({inPath:values.in,deskOut:values['desk-out'],csvOut:values['csv-out'],proofOut:values['proof-out']});
  console.log(`phone resume: ${proof.mid.position} cells already read -> ${proof.finalVerdict} with ${proof.finalRecords} cells, peak ${proof.peakSlots} slots; same seal ${proof.sameSealParent}`);
}

if(import.meta.url===`file://${process.argv[1]}`)main();
