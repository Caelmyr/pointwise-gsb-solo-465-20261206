import {limit} from './stock.mjs';

// The standing work order. The desk always carries the usual limits; a work
// order may only tighten a region budget or the leaf count and must name the
// real carriage that is expected to receive the cut.
export const DEFAULT_ORDER=Object.freeze({
  left:limit.left,     // sum of |real cell - leaf floor mean| over x < 4
  right:limit.right,   // same over x >= 4
  leaves:limit.leaves, // total current leaves
  reader:'row',        // proposal target: 'row' | 'column' | 'covered'
});

const clampInt=(value,fallback,min,max)=>{
  const n=Number(value);
  if(!Number.isFinite(n))return fallback;
  return Math.max(min,Math.min(max,Math.round(n)));
};

export function normalizeOrder(input={}){
  const o=input&&typeof input==='object'?input:{};
  return {
    left:clampInt(o.left,DEFAULT_ORDER.left,0,10_000_000),
    right:clampInt(o.right,DEFAULT_ORDER.right,0,10_000_000),
    // The physical press allowance of ten leaves is a hard ceiling; an order
    // can only tighten the leaf count below it.
    leaves:clampInt(o.leaves,DEFAULT_ORDER.leaves,1,limit.leaves),
    reader:typeof o.reader==='string'&&o.reader?o.reader:DEFAULT_ORDER.reader,
  };
}

export function orderMatchesCurrent(order,readerKey){
  return normalizeOrder(order).reader===readerKey;
}
