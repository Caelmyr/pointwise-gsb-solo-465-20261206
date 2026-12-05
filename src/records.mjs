import {probedCells} from './probe.mjs';
import {counts} from './stock.mjs';

export const nativeWidth=16;
export const nativeHeight=9;

export function degreePhoto(state) {
  const {byTag,byHook}=counts(state.id);
  const occupied=state.occupants.filter(Boolean).length;
  const pixels=new Uint8ClampedArray(nativeWidth*nativeHeight*4);
  for(let y=0;y<nativeHeight;y+=1){
    for(let x=0;x<nativeWidth;x+=1){
      const left=x<7 && y>6-byTag[x] && y<=6;
      const right=x>=9 && y>6-byHook[x-9] && y<=6;
      const tick=y===8 && x<occupied;
      const rgba=left?[231,182,118,255]:right?[119,192,180,255]:tick?[218,221,195,255]:[31,49,44,255];
      pixels.set(rgba,(y*nativeWidth+x)*4);
    }
  }
  return pixels;
}

export function movesCsv(state) {
  const rows=state.moves.map(({hook,inserted,displaced,breaks},index)=>[index+1,hook,inserted,displaced??'',Number(breaks)]);
  return 'turn,hook,inserted,displaced,wax_broken\n'+rows.map(row=>row.join(',')+'\n').join('');
}

export function probeCsv(state) {
  const rows=probedCells(state).map(([tag,hook,fits])=>[tag,hook,fits===null?'':Number(fits)]);
  return 'tag,hook,fit\n'+rows.map(row=>row.join(',')+'\n').join('');
}
