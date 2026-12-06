import {limit,readers} from './stock.mjs';
import {quality} from './master.mjs';
import {sample,split} from './tree.mjs';
import {evaluateWalk} from './carriage.mjs';
import {normalizeOrder} from './workorder.mjs';

// Counter planner: from the CURRENT work file's leaves (already executed cuts
// are never touched), find the shortest ordered sequence of the existing
// quarter-split actions that delivers a cut which simultaneously satisfies
//   - the tightened left loss budget,
//   - the tightened right loss budget,
//   - the tightened leaf count (hard ceiling ten),
//   - the target carriage's real three-slot walk (all 64 cells readable).
// The returned steps are ADVICE only. Nothing here writes the desk ledger;
// the foreman adopts a step through the normal split event, which is the only
// way an action enters the real per-leaf account.

export function valuedLeaves(leaves,raw){
  return leaves.map(leaf=>({...leaf,value:sample(raw,leaf)}));
}

const signature=leaves=>leaves.map(leaf=>leaf.key).join('|');

function walkFor(leaves,raw,readerKey){
  const r=readers[readerKey];
  if(!r)return {complete:false,pending:false,unknownReader:true,blocked:null,peak:0,read:0};
  return evaluateWalk(valuedLeaves(leaves,raw),r.marks);
}

function previewSteps(plate,path){
  const steps=[];
  let leaves=plate.leaves.map(leaf=>({...leaf}));
  path.forEach((key,index)=>{
    const before=leaves;
    leaves=split(leaves,key);
    const q=quality({raw:plate.raw,leaves});
    const acted=before.find(l=>l.key===key);
    steps.push({
      index:index+1,
      key,
      leaf:acted?{key:acted.key,x:acted.x,y:acted.y,size:acted.size}:{key},
      after:{left:q.left,right:q.right,leaves:q.leaves},
    });
  });
  return steps;
}

function blockDiagnosis(readerKey,walk){
  const r=readers[readerKey];
  const b=walk.blocked;
  if(!b)return null;
  return {
    readerKey,serial:r.serial,label:r.label,
    at:{position:b.position,x:b.x,y:b.y},
    needLeaf:b.leaf,
    busy:[...b.busy],
    slots:b.slots,
    message:`${r.label} ${r.serial} stops before cell (${b.x},${b.y}) (walk position ${b.position}): it must mount leaf ${b.leaf}, but leaves ${b.busy.join(', ')} are still live and already occupy all ${b.slots} slots.`,
  };
}

// Search every reachable partition within `cap` leaves. Returns BFS-ordered
// nodes with quality and walk verdict.
function explore(plate,cap,readerKey){
  const start=plate.leaves.map(l=>({...l}));
  const seen=new Set([signature(start)]);
  const queue=[{leaves:start,path:[]}];
  const explored=[];
  while(queue.length){
    const node=queue.shift();
    const q=quality({raw:plate.raw,leaves:node.leaves});
    const walk=walkFor(node.leaves,plate.raw,readerKey);
    explored.push({leaves:node.leaves,path:[...node.path],q,walk});
    if(q.leaves+3<=cap){
      for(const leaf of node.leaves){
        if(leaf.size<2)continue;
        const next=split(node.leaves,leaf.key);
        const sig=signature(next);
        if(seen.has(sig))continue;
        seen.add(sig);
        queue.push({leaves:next,path:[...node.path,leaf.key]});
      }
    }
  }
  return explored;
}

function alternativeReaders(plate,nodeLeaves,exceptKey){
  const out=[];
  for(const key of Object.keys(readers)){
    if(key===exceptKey)continue;
    const walk=walkFor(nodeLeaves,plate.raw,key);
    if(walk.complete){
      const r=readers[key];
      out.push({readerKey:key,serial:r.serial,label:r.label,marks:[...r.marks],peak:walk.peak,read:walk.read});
    }else if(walk.pending){
      const r=readers[key];
      out.push({readerKey:key,serial:r.serial,label:r.label,marks:[...r.marks],pending:true});
    }
  }
  return out;
}

export function planContinuation(plate,orderInput={},readerKeyOverride){
  const order=normalizeOrder(orderInput);
  const readerKey=readerKeyOverride||order.reader;
  const reader=readers[readerKey];

  if(!plate||!Array.isArray(plate.raw)){
    return {status:'needs-capture',order,readerKey,reasons:['Capture the real 8x8 original plate before asking for a continuation plan.']};
  }
  if(!reader){
    return {status:'bad-reader',order,readerKey,reasons:[`Unknown receiving machine ${readerKey}. Choose a real carriage.`]};
  }

  const current=quality(plate);
  const cap=Math.min(order.leaves,limit.leaves);

  if(current.leaves>order.leaves){
    return {
      status:'blocked',kind:'leaf-cap-current',order,readerKey,current,
      reasons:[`The current work file already holds ${current.leaves} real leaves, but this order tightens the leaf count to ${order.leaves}. Executed leaves must be preserved and cannot be merged back; loosen the leaf limit (or open an earlier copy) to continue.`],
      block:null,alternatives:[],
    };
  }

  const explored=explore(plate,cap,readerKey);
  const isCompliant=n=>n.q.left<=order.left&&n.q.right<=order.right&&n.q.leaves<=order.leaves;
  const goal=explored.find(n=>isCompliant(n)&&n.walk.complete);

  if(goal){
    const steps=previewSteps(plate,goal.path);
    return {
      status:'ready',kind:'plan',order,readerKey,
      reader:{key:readerKey,serial:reader.serial,label:reader.label,marks:[...reader.marks]},
      current:{left:current.left,right:current.right,leaves:current.leaves},
      steps,
      final:{left:goal.q.left,right:goal.q.right,leaves:goal.q.leaves},
      walk:{complete:true,read:goal.walk.read,peak:goal.walk.peak,blocked:null},
      reasons:[],
    };
  }

  // No directly adoptable proposal. Classify the binding limit precisely.
  const compliant=explored.filter(isCompliant);
  const reasons=[];
  let block=null;
  let alternatives=[];

  if(compliant.length===0){
    const bestLeft=Math.min(...explored.map(n=>n.q.left));
    const bestRight=Math.min(...explored.map(n=>n.q.right));
    if(bestLeft>order.left){
      reasons.push(`Left-region loss cannot be tightened to ${order.left}: within ${cap} leaves the finest reachable left loss is ${bestLeft} (each quarter split replaces one leaf by four and adds three leaves).`);
    }
    if(bestRight>order.right){
      reasons.push(`Right-region loss cannot be tightened to ${order.right}: within ${cap} leaves the finest reachable right loss is ${bestRight}.`);
    }
    if(bestLeft<=order.left&&bestRight<=order.right){
      reasons.push(`Left≤${order.left} and Right≤${order.right} are each reachable, but not together inside the ${order.leaves}-leaf order: resolving both regions needs more quarter splits than the leaf budget allows.`);
    }
    // Would the hard ten-leaf ceiling rescue the region targets?
    const deeper=explore(plate,limit.leaves,readerKey);
    const deeperCompliant=deeper.filter(n=>n.q.left<=order.left&&n.q.right<=order.right&&n.q.leaves<=limit.leaves);
    if(deeperCompliant.length&&!compliant.length){
      const n=deeperCompliant.find(x=>x.walk.complete)||deeperCompliant[0];
      reasons.push(`The universal ten-leaf allowance reaches a compliant cut at ${n.q.leaves} leaves; loosen the work-order leaf limit to ${n.q.leaves} (or more) to unblock the cut.`);
    }
  }else{
    // Region and leaf budgets are met by some cut, but the named machine's
    // three-slot walk cannot finish it. Report the exact sign-off block.
    const first=compliant[0];
    if(first.walk.pending){
      reasons.push(`${reader.label} ${reader.serial} has a covered physical axis mark (${reader.marks.join(' / ')}); intake stays pending until the mark is uncovered. It cannot be the receiving machine for this order.`);
    }else if(first.walk.blocked){
      block=blockDiagnosis(readerKey,first.walk);
      reasons.push(block.message);
    }else if(first.walk.error){
      reasons.push(`Walk error: ${first.walk.error}.`);
    }
    alternatives=alternativeReaders(plate,first.leaves,readerKey);
    const working=alternatives.find(a=>!a.pending);
    if(working){
      reasons.push(`Switch the proposal machine to ${working.label} ${working.serial} (fast axis ${working.marks[0]}): the same compliant cut walks all ${working.read} cells with peak ${working.peak}/3 slots.`);
    }
    // Could extra splits under the hard ceiling make THIS reader feasible?
    if(cap<limit.leaves){
      const deeper=explore(plate,limit.leaves,readerKey);
      const dGoal=deeper.find(n=>isCompliant(n)&&n.walk.complete);
      if(dGoal){
        reasons.push(`Keeping ${reader.serial}, splitting further to ${dGoal.q.leaves} leaves (within the hard ten-leaf ceiling) releases slots earlier and makes the walk complete; loosen the leaf limit to ${dGoal.q.leaves}.`);
      }
    }
  }

  return {
    status:'blocked',kind:'limits',order,readerKey,current,
    reasons,block,alternatives,
    closest:compliant[0]?{left:compliant[0].q.left,right:compliant[0].q.right,leaves:compliant[0].q.leaves,
      walk:{complete:compliant[0].walk.complete,pending:!!compliant[0].walk.pending,blocked:compliant[0].walk.blocked}}:
      {bestLeft:Math.min(...explored.map(n=>n.q.left)),bestRight:Math.min(...explored.map(n=>n.q.right))},
  };
}

// Convenience for the UI: the single next action to adopt from the current state.
export function nextStep(plate,order,readerKey){
  const plan=planContinuation(plate,order,readerKey);
  if(plan.status==='ready'&&plan.steps.length)return plan.steps[0];
  return null;
}

// Evaluate an already sealed, FIXED cut against the current order and the
// chosen carriage. This is the "same seal, only the machine changes" view:
// the seal object (leaves and means) is never rebuilt or altered.
export function evaluateSealed(seal,orderInput={},readerKeyOverride){
  const order=normalizeOrder(orderInput);
  const readerKey=readerKeyOverride||order.reader;
  const reader=readers[readerKey];
  if(!seal)return {status:'no-seal',order,readerKey,reasons:['Seal a cut first.']};
  if(!reader)return {status:'bad-reader',order,readerKey,reasons:[`Unknown receiving machine ${readerKey}.`]};
  const q={left:seal.left,right:seal.right,leaves:seal.leaves.length};
  const regionOK=q.left<=order.left&&q.right<=order.right&&q.leaves<=order.leaves;
  const walk=evaluateWalk(seal.leaves,reader.marks);
  const reasons=[];
  if(!regionOK){
    if(q.left>order.left)reasons.push(`Seal left loss ${q.left} exceeds the tightened order budget ${order.left}.`);
    if(q.right>order.right)reasons.push(`Seal right loss ${q.right} exceeds the tightened order budget ${order.right}.`);
    if(q.leaves>order.leaves)reasons.push(`Seal has ${q.leaves} leaves but the order allows ${order.leaves}.`);
  }
  let block=null;
  if(walk.pending){
    reasons.push(`${reader.label} ${reader.serial} has a covered physical axis mark (${reader.marks.join(' / ')}); intake stays pending.`);
  }else if(walk.blocked){
    block=blockDiagnosis(readerKey,walk);
    reasons.push(block.message);
  }else if(!walk.complete){
    reasons.push(walk.error||'The walk could not cover all cells.');
  }
  const alternatives=[];
  for(const key of Object.keys(readers)){
    if(key===readerKey)continue;
    const r=readers[key];
    const w=evaluateWalk(seal.leaves,r.marks);
    if(w.complete)alternatives.push({readerKey:key,serial:r.serial,label:r.label,marks:[...r.marks],peak:w.peak,read:w.read});
    else if(w.pending)alternatives.push({readerKey:key,serial:r.serial,label:r.label,marks:[...r.marks],pending:true});
  }
  return {
    status:regionOK&&walk.complete?'sealed-ready':'sealed-blocked',
    order,readerKey,
    reader:{key:readerKey,serial:reader.serial,label:reader.label,marks:[...reader.marks]},
    q,regionOK,walk,block,reasons,alternatives,
    sealId:seal.id,source:seal.source,
  };
}
