import {boards,card,side} from './stock.mjs';
import {legacy} from './record.mjs';

// The old handoff only carried the four 4x4 floor averages (the 2x2 print).
// Maple MP-408 and Turned Maple TM-491 are two physical plates whose legacy
// prints are identical, while their native 8x8 maps differ: the top-left
// 4x4 block of Turned Maple is a quarter turn of Maple's block.
export const QUADRANT_NAMES=['TL','TR','BL','BR'];

export function plateComparison(){
  const maple=boards.maple;
  const turned=boards.turned;
  const legacyMaple=legacy('maple');
  const legacyTurned=legacy('turned');
  const differingCells=[];
  for(let y=0;y<side;y++){
    for(let x=0;x<side;x++){
      const i=y*side+x;
      const a=maple.pixels[i],b=turned.pixels[i];
      if(a!==b){
        differingCells.push({
          x,y,maple:a,turned:b,delta:Math.abs(a-b),
          quadrant:QUADRANT_NAMES[Math.floor(y/4)*2+Math.floor(x/4)],
        });
      }
    }
  }
  const totalDifference=differingCells.reduce((sum,c)=>sum+c.delta,0);
  const legacyEqual=legacyMaple.every((v,i)=>v===legacyTurned[i]);
  const tl=differingCells.filter(c=>c.x<4&&c.y<4);
  return {
    plates:[
      {key:'maple',name:maple.name,serial:maple.serial,legacy:legacyMaple},
      {key:'turned',name:turned.name,serial:turned.serial,legacy:legacyTurned},
    ],
    legacyPrint:legacyMaple,
    legacyEqual,
    differingCells,
    differingCount:differingCells.length,
    totalDifference,
    onlyTopLeftBlock:differingCells.every(c=>c.x<4&&c.y<4)&&differingCells.length===16,
    turnedBlockTransform:'90 degree clockwise turn of the top-left 4x4 block',
    witness:{x:3,y:0,maple:maple.pixels[3],turned:turned.pixels[3]},
  };
}

// Trace one field coordinate (as seen on a receipt ledger row) back to the
// physical source card and the legacy average that hid the difference.
export function traceCell(key,x,y){
  const plate=card(key);
  if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=side||y>=side){
    throw new RangeError('Trace a real 8x8 original cell.');
  }
  const value=plate.pixels[y*side+x];
  const qx=Math.floor(x/4),qy=Math.floor(y/4);
  const quadrantIndex=qy*2+qx;
  return {
    key,serial:plate.serial,name:plate.name,x,y,value,
    quadrant:QUADRANT_NAMES[quadrantIndex],
    legacyMean:legacy(key)[quadrantIndex],
    note:`${plate.serial} native cell (${x},${y}) = ${value}; its 4x4 ${QUADRANT_NAMES[quadrantIndex]} leaf average is ${legacy(key)[quadrantIndex]}.`,
  };
}

export function comparisonCsv(report=plateComparison()){
  const lines=[['source_a','serial_a','source_b','serial_b','x','y','maple_mp408','turned_tm491','abs_delta','quadrant'].join(',')];
  for(const c of report.differingCells){
    lines.push(['maple',report.plates[0].serial,'turned',report.plates[1].serial,c.x,c.y,c.maple,c.turned,c.delta,c.quadrant].join(','));
  }
  return lines.join('\n')+'\n';
}

// RGBA map of the difference: Maple grayscale as the base, changed cells tinted.
export function differenceImage(report=plateComparison()){
  const rgba=Uint8ClampedArray.from(boards.maple.pixels.flatMap(v=>[v,v,v,255]));
  for(const c of report.differingCells){
    const i=(c.y*side+c.x)*4;
    rgba[i]=214;rgba[i+1]=128;rgba[i+2]=32;rgba[i+3]=255;
  }
  return rgba;
}
