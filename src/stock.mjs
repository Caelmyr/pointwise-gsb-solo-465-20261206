export const side=8;
export const limit=Object.freeze({leaves:10,left:120,right:960,memory:3});
const pair=(left,right)=>[left,left,right,right];
const A=[
 [...pair(0,110),...pair(40,160)],
 [...pair(60,110),...pair(40,160)],
 ...Array.from({length:2},()=>[...pair(90,170),...pair(40,160)]),
 ...Array.from({length:4},()=>[84,84,84,84,108,108,108,108]),
];
const B=A.map((line,y)=>line.map((value,x)=>x<4&&y<4?A[3-x][y]:value));
const board=(name,serial,grid)=>Object.freeze({name,serial,pixels:Object.freeze(grid.flat())});
export const boards=Object.freeze({maple:board('Maple','MP-408',A),turned:board('Turned Maple','TM-491',B)});
const scanner=(label,serial,marks)=>Object.freeze({label,serial,marks:Object.freeze(marks)});
export const readers=Object.freeze({row:scanner('Row reader','RR-3',['X+','Y+']),column:scanner('Column reader','CR-3',['Y+','X+']),covered:scanner('Covered reader','CV-3',['Y+',null])});
export function card(key){if(!Object.hasOwn(boards,key))throw new RangeError('Mount an original gray plate.');return boards[key];}
export function reader(key){if(!Object.hasOwn(readers,key))throw new RangeError('Mount an independent reading carriage.');return readers[key];}
export function source(key){return [...card(key).pixels];}
