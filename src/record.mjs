import {card,side,source} from './stock.mjs';
import {root,sample} from './tree.mjs';

export const legacy=key=>root().map(leaf=>sample(source(key),leaf));
export const rgba=values=>Uint8ClampedArray.from(values.flatMap(x=>[x,x,x,255]));
const csv=rows=>rows.map(r=>r.join(',')).join('\n')+'\n';
export function raw(p){return csv([['source','x','y','value'],...p.raw.map((v,i)=>[card(p.key).serial,i%side,Math.floor(i/side),v])]);}
export function tiles(seal){return csv([['parent','source','path','x','y','size','mean','left_error','right_error'],...seal.leaves.map(r=>[seal.id,seal.source,r.key,r.x,r.y,r.size,r.value,seal.left,seal.right])]);}
export function received(cert){
 const rows=cert.records.map((r,i)=>[cert.parent,cert.serial,cert.axes.join('|'),cert.verdict,i+1,r.x,r.y,r.leaf,r.value,r.loaded,Number(r.released),0,'']);
 if(cert.blocked){const b=cert.blocked;rows.push([cert.parent,cert.serial,cert.axes.join('|'),cert.verdict,rows.length+1,b.x,b.y,b.leaf,'',cert.peak,'',1,b.busy.join('|')]);}
 return csv([['parent','head','axes','status','step','x','y','leaf','value','slots','released','blocked','busy_before'],...rows]);
}

// New three-slot carriage account: one row per actually read cell with the
// slot occupancy, mount/release events and the live-leaf sets; the final row
// (when blocked) is the sign-off / return entry for the cell that could not
// be started.
export function rigReceived(cert){
 const header=['parent','head','axes','verdict','step','position','x','y','leaf','mean','slots','loaded_leaf','released_leaf','live_before','live_after'];
 const rows=cert.records.map(r=>[
   cert.parent,cert.serial,cert.axes.join('|'),cert.verdict,r.step,r.position,r.x,r.y,r.leaf,r.value,
   r.slots,r.loaded??'',r.released??'',(r.liveBefore||[]).join('|'),(r.liveAfter||[]).join('|'),
 ]);
 if(cert.blocked){
   const b=cert.blocked;
   rows.push([cert.parent,cert.serial,cert.axes.join('|'),cert.verdict,rows.length+1,b.position,b.x,b.y,b.leaf,'',b.slots??cert.slots??3,'','',b.busy.join('|'),'BLOCKED_BEFORE_CELL']);
 }
 return csv([header,...rows]);
}

export function rigBlockNote(cert){
 if(!cert.blocked)return '';
 const b=cert.blocked;
 return `${cert.serial} ${cert.verdict.toUpperCase()}: stopped before (${b.x},${b.y}) at walk position ${b.position}; load leaf ${b.leaf}; previously live real leaves: ${b.busy.join(', ')||'none'} (${b.busy.length}/${cert.slots||3} slots).`;
}
