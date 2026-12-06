// Minimal dependency-free PNG encoder (RGBA8) for headless artifact exports.
// The browser desk exports PNGs through canvas.toBlob; this module lets the
// handoff script write the same original / legacy / diff maps to disk.
import {deflateSync} from 'node:zlib';

const CRC_TABLE=(()=>{
  const table=new Uint32Array(256);
  for(let n=0;n<256;n++){
    let c=n;
    for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;
    table[n]=c>>>0;
  }
  return table;
})();

function crc32(bytes){
  let c=0xffffffff;
  for(let i=0;i<bytes.length;i++)c=CRC_TABLE[(c^bytes[i])&0xff]^(c>>>8);
  return (c^0xffffffff)>>>0;
}

function chunk(type,data){
  const typeBytes=Uint8Array.from([...type].map(ch=>ch.charCodeAt(0)));
  const body=new Uint8Array(typeBytes.length+data.length);
  body.set(typeBytes,0);body.set(data,typeBytes.length);
  const out=new Uint8Array(12+body.length);
  const view=new DataView(out.buffer);
  view.setUint32(0,data.length);
  out.set(body,4);
  view.setUint32(4+body.length,crc32(body));
  return out;
}

export function encodePng(rgba,width,height){
  if(rgba.length!==width*height*4)throw new RangeError('RGBA buffer size does not match dimensions.');
  const sig=Uint8Array.from([137,80,78,71,13,10,26,10]);
  const ihdr=new Uint8Array(13);
  const v=new DataView(ihdr.buffer);
  v.setUint32(0,width);v.setUint32(4,height);
  ihdr[8]=8;ihdr[9]=6; // 8-bit RGBA
  const stride=width*4;
  const raw=new Uint8Array((stride+1)*height);
  for(let y=0;y<height;y++){
    raw[y*(stride+1)]=0; // filter none
    raw.set(rgba.subarray(y*stride,(y+1)*stride),y*(stride+1)+1);
  }
  const idat=deflateSync(raw,{level:9});
  const parts=[sig,chunk('IHDR',ihdr),chunk('IDAT',idat),chunk('IEND',new Uint8Array(0))];
  const total=parts.reduce((n,p)=>n+p.length,0);
  const png=new Uint8Array(total);
  let offset=0;
  for(const p of parts){png.set(p,offset);offset+=p.length;}
  return png;
}

export function writePng(path, rgba, width, height, writeFileSync){
  writeFileSync(path,Buffer.from(encodePng(rgba,width,height)));
}
