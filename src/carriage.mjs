import {reader,side} from './stock.mjs';

// Real carriage intake (the new reading method).
//
// Unlike the legacy intake in receiving.mjs, this engine never reads the
// sender's expanded bitmap (seal.pixels). It walks the 8x8 original cells in
// the physical order established by the two probed axis marks, locates the
// one sealed leaf covering each coordinate, and decodes that leaf's own
// written floor mean (leaf.value from the per-leaf account).
//
// Slot rule: the first cell of an unseen leaf mounts it into one of three
// slots; the leaf stays live until its LAST cell in this walk has been read,
// then it is released. Before a cell that would need a fourth live leaf the
// walk stops at that cell and records a sign-off block (current cell, leaf to
// load, previously live leaves). A covered axis mark leaves the head pending.

export const SLOTS=3;

export function mount(seal,key){
  if(!seal)throw new RangeError('Fit a real sealed cut before mounting a carriage.');
  const r=reader(key); // unknown machines throw RangeError
  return {
    key,serial:r.serial,parent:seal.id,
    reads:[],                 // probed physical marks, e.g. ['X+','Y+'] or ['Y+',null]
    position:0,               // next cell index in walk order (0..64)
    active:[],                // leaf keys currently occupying slots, in mount order
    peak:0,                   // peak concurrent slots while reading a cell
    output:[],                // one row per actually read cell
    blocked:null,             // {position,x,y,leaf,busy,slots}
    receipt:null,
  };
}

export function probe(s){
  if(s.reads.length>=2)throw new RangeError('Both physical axis marks have already been probed.');
  const mark=reader(s.key).marks[s.reads.length];
  return {...s,reads:[...s.reads,mark]};
}

export function marksReady(s){
  return s.reads.length===2&&!s.reads.some(mark=>mark===null||mark===undefined);
}

export function status(s,seal){
  if(!seal||s.parent!==seal.id)return 'pending';
  if(s.reads.length<2)return 'pending';
  if(s.reads.some(mark=>mark===null||mark===undefined))return 'pending';
  if(s.blocked)return 'reject';
  return s.position===side*side?'accept':'ready';
}

// Position p decomposes into a fast index (incremented every step) and a slow
// index (incremented every side cells). The first probed mark is the fast
// scan axis, matching the physical carriages in stock.mjs.
export function cellAt(position,fastMark){
  const major=Math.floor(position/side),minor=position%side;
  const axis=String(fastMark??'X+')[0];
  return axis==='Y'?[major,minor]:[minor,major];
}

export function positionOf(x,y,fastMark){
  const axis=String(fastMark??'X+')[0];
  return axis==='Y'?x*side+y:y*side+x;
}

export function leafAt(leaves,[x,y]){
  return leaves.find(r=>r.x<=x&&x<r.x+r.size&&r.y<=y&&y<r.y+r.size)||null;
}

export function lastCellPosition(leaf,fastMark){
  let last=-1;
  for(let y=leaf.y;y<leaf.y+leaf.size;y++){
    for(let x=leaf.x;x<leaf.x+leaf.size;x++){
      last=Math.max(last,positionOf(x,y,fastMark));
    }
  }
  return last;
}

// Advance one physical cell. When the three slots are full and the current
// cell belongs to a not-yet-mounted fourth leaf, the head stops BEFORE the
// cell: position and output are unchanged and blocked is set.
export function advance(s,seal){
  if(status(s,seal)!=='ready')throw new RangeError('No next actual pixel is ready.');
  const fast=s.reads[0];
  const [x,y]=cellAt(s.position,fast);
  const leaf=leafAt(seal.leaves,[x,y]);
  if(!leaf)throw new RangeError(`Cell (${x},${y}) is not covered by any sealed leaf.`);

  const already=s.active.includes(leaf.key);
  if(!already&&s.active.length>=SLOTS){
    return {
      ...s,
      blocked:{position:s.position,x,y,leaf:leaf.key,busy:[...s.active],slots:SLOTS,serial:s.serial},
    };
  }

  const active=already?[...s.active]:[...s.active,leaf.key];
  const slots=active.length;
  const row={
    step:s.output.length+1,
    position:s.position,
    x,y,
    leaf:leaf.key,
    value:leaf.value,                 // the sealed leaf floor mean, not an expanded pixel
    slots,
    loaded:already?null:leaf.key,
    released:null,
    liveBefore:[...s.active],
    liveAfter:null,
  };
  const next={
    ...s,
    active,
    peak:Math.max(s.peak,slots),
    position:s.position+1,
    output:[...s.output,row],
  };
  if(lastCellPosition(leaf,fast)===s.position){
    row.released=leaf.key;
    next.active=next.active.filter(key=>key!==leaf.key);
  }
  row.liveAfter=[...next.active];
  return next;
}

export const step=advance;

export function finish(s,seal){
  let head=s;
  while(status(head,seal)==='ready')head=advance(head,seal);
  return head;
}

export function issue(s,seal){
  const verdict=status(s,seal);
  if(s.receipt||!['accept','reject'].includes(verdict)){
    throw new RangeError('Sweep until the plate is complete or blocked before issuing a receipt.');
  }
  const receipt={
    parent:s.parent,serial:s.serial,axes:[...s.reads],verdict,
    peak:s.peak,slots:SLOTS,
    records:s.output.map(row=>({...row,liveBefore:[...row.liveBefore],liveAfter:[...row.liveAfter]})),
    blocked:s.blocked?{...s.blocked,busy:[...s.blocked.busy]}:null,
  };
  return {...s,receipt};
}

// Full dry walk used by the continuation planner: same physical rules as the
// live head, without persistent state. `leaves` must carry `value` (the
// written floor mean). Returns the exact block the machine would sign.
export function evaluateWalk(leaves,marks){
  if(!Array.isArray(marks)||marks.length<2||marks.some(m=>m===null||m===undefined)){
    return {complete:false,pending:true,read:0,peak:0,blocked:null,rows:[]};
  }
  const fast=marks[0];
  const active=[];
  const rows=[];
  let peak=0;
  for(let p=0;p<side*side;p++){
    const [x,y]=cellAt(p,fast);
    const leaf=leafAt(leaves,[x,y]);
    if(!leaf)return {complete:false,error:`uncovered cell (${x},${y})`,read:rows.length,peak,blocked:null,rows};
    if(!active.includes(leaf.key)){
      if(active.length>=SLOTS){
        return {complete:false,read:rows.length,peak,
          blocked:{position:p,x,y,leaf:leaf.key,busy:[...active],slots:SLOTS},rows};
      }
      active.push(leaf.key);
    }
    peak=Math.max(peak,active.length);
    rows.push({position:p,x,y,leaf:leaf.key,value:leaf.value??null,slots:active.length});
    if(lastCellPosition(leaf,fast)===p){
      active.splice(active.indexOf(leaf.key),1);
    }
  }
  return {complete:true,read:rows.length,peak,blocked:null,rows};
}
