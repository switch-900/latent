'use strict';
// All rewriting is confined to recognised container structures. No image decoding.
const MAX=64*1024*1024, MAX_PARTS=100000;
const ascii=(b,p,n)=>String.fromCharCode(...b.subarray(p,p+n));
const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const CRC=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crc32(b){let c=0xffffffff;for(const x of b)c=CRC[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
const fail=msg=>{throw Error(msg);};
function join(parts){let size=0;for(const p of parts)size+=p.length;if(size>MAX)fail('Output too large');const out=new Uint8Array(size);let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;}
function orientation(b){try{const d=dv(b),le=ascii(b,0,2)==='II';if(b.length<8||(!le&&ascii(b,0,2)!=='MM')||d.getUint16(2,le)!==42)return null;const p=d.getUint32(4,le);if(p+2>b.length)return null;const n=d.getUint16(p,le);if(n>4096||p+2+12*n>b.length)return null;for(let i=0;i<n;i++){const a=p+2+12*i;if(d.getUint16(a,le)===274&&d.getUint16(a+2,le)===3&&d.getUint32(a+4,le)===1){const v=d.getUint16(a+8,le);return v>=1&&v<=8?v:null;}}}catch{}return null;}
function minimalExif(o){return Uint8Array.of(73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,o,0,0,0,0,0,0,0);}
function jpeg(b,opts){
 const d=dv(b),parts=[b.subarray(0,2)],removed=new Set();let p=2,inScan=false,scans=0,ended=false,guard=0,o=null,exifConflict=false;
 function keepExif(part){const v=orientation(part);if(v){if(o!==null&&o!==v)exifConflict=true;o=v;}}
 while(p<b.length&&guard++<MAX_PARTS){
  if(inScan){const start=p;while(p<b.length){if(b[p++]!==255)continue;const markStart=p-1;while(p<b.length&&b[p]===255)p++;if(p>=b.length)fail('Truncated JPEG scan');const mark=b[p];if(mark===0||(mark>=208&&mark<=215)){p++;continue;}p=markStart;break;}if(p>start)parts.push(b.subarray(start,p));inScan=false;continue;}
  const start=p;if(b[p++]!==255)fail('Malformed JPEG marker');while(p<b.length&&b[p]===255)p++;if(p>=b.length)fail('Truncated JPEG marker');const m=b[p++];
  if(m===217){parts.push(b.subarray(start,p));ended=true;if(p<b.length)removed.add('Trailing bytes');break;}
  if(m===216||m===0||m>=208&&m<=215)fail('Unexpected JPEG marker');
  if(m===1){parts.push(b.subarray(start,p));continue;}
  if(p+2>b.length)fail('Truncated JPEG segment');const len=d.getUint16(p);if(len<2||p+len>b.length)fail('Invalid JPEG segment length');const s=p+2,end=p+len,part=b.subarray(s,end);
  if(m===218){scans++;inScan=true;parts.push(b.subarray(start,end));}
  else if(m===225&&part.length>=6&&ascii(part,0,6)==='Exif\0\0'){keepExif(part.subarray(6));removed.add('EXIF (orientation retained if present)');}
  else if(m===224&&part.length===14&&ascii(part,0,5)==='JFIF\0'&&part[12]===0&&part[13]===0){parts.push(b.subarray(start,end));}
  else if(m===238&&part.length===12&&ascii(part,0,5)==='Adobe'){parts.push(b.subarray(start,end));}
  else if(m===226&&!opts.dropICC&&part.length>=14&&ascii(part,0,12)==='ICC_PROFILE\0'){parts.push(b.subarray(start,end));}
  else if(m===254||m>=224&&m<=239){removed.add(m===235?'APP11 / possible provenance':m===225?'APP1 / XMP':m===237?'APP13 / IPTC':m===254?'Comments':'APP'+(m-224)+' metadata');}
  else parts.push(b.subarray(start,end));
  p=end;
 }
 if(!ended||!scans)fail('Incomplete or unsupported JPEG structure');if(exifConflict)fail('Conflicting orientation tags');
 if(o&&o!==1){const t=minimalExif(o),seg=new Uint8Array(10+t.length);seg.set([255,225,0,0,69,120,105,102,0,0]);dv(seg).setUint16(2,seg.length-2);seg.set(t,10);const at=parts[1]&&parts[1][1]===224?2:1;parts.splice(at,0,seg);}
 return {bytes:join(parts),removed:[...removed],orientation:o};
}
function pngChunk(type,data){const out=new Uint8Array(12+data.length),d=dv(out);d.setUint32(0,data.length);for(let i=0;i<4;i++)out[4+i]=type.charCodeAt(i);out.set(data,8);d.setUint32(8+data.length,crc32(out.subarray(4,8+data.length)));return out;}
function png(b,opts){
 const d=dv(b),parts=[b.subarray(0,8)],removed=new Set(),keep=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','gAMA','cHRM','sRGB','sBIT','bKGD','pHYs','acTL','fcTL','fdAT','cICP','mDCV','cLLI']);if(!opts.dropICC)keep.add('iCCP');
 let p=8,ended=false,hasData=false,n=0,o=null;
 while(p+12<=b.length&&n++<MAX_PARTS){const len=d.getUint32(p),type=ascii(b,p+4,4),s=p+8,end=s+len;if(end+4>b.length||!/^[A-Za-z]{4}$/.test(type))fail('Invalid PNG chunk');if(d.getUint32(end)!==crc32(b.subarray(p+4,end)))fail('PNG CRC mismatch: '+type);if(n===1&&(type!=='IHDR'||len!==13))fail('Invalid PNG header');if(type==='IDAT')hasData=true;
  if(type==='eXIf'){const v=orientation(b.subarray(s,end));if(o&&v&&o!==v)fail('Conflicting orientation tags');o=v||o;removed.add('EXIF (orientation retained if present)');if(v&&v!==1)parts.push(pngChunk('eXIf',minimalExif(v)));}
  else if(keep.has(type))parts.push(b.subarray(p,end+4));
  else if(type[0]===type[0].toUpperCase())fail('Unknown critical PNG chunk: '+type);
  else removed.add(type);
  p=end+4;if(type==='IEND'){if(len!==0)fail('Invalid IEND');ended=true;if(p<b.length)removed.add('Trailing bytes');break;}
 }
 if(!ended||!hasData)fail('Incomplete PNG');return {bytes:join(parts),removed:[...removed],orientation:o};
}
function riffChunk(type,data){const out=new Uint8Array(8+data.length+(data.length&1));for(let i=0;i<4;i++)out[i]=type.charCodeAt(i);dv(out).setUint32(4,data.length,true);out.set(data,8);return out;}
function webp(b,opts){
 const d=dv(b),parts=[],removed=new Set(),keep=new Set(['VP8X','VP8 ','VP8L','ALPH','ANIM','ANMF']);if(!opts.dropICC)keep.add('ICCP');
 const limit=d.getUint32(4,true)+8;if(limit>b.length||limit<12)fail('Invalid WebP length');let p=12,n=0,vp8x=null,hasImage=false,o=null;
 while(p+8<=limit&&n++<MAX_PARTS){const type=ascii(b,p,4),len=d.getUint32(p+4,true),s=p+8,end=s+len,pad=end+(len&1);if(pad>limit)fail('Truncated WebP chunk');
  if(type==='EXIF'){const part=b.subarray(s,end),v=orientation(ascii(part,0,6)==='Exif\0\0'?part.subarray(6):part);if(o&&v&&o!==v)fail('Conflicting orientation tags');o=v||o;removed.add('EXIF (orientation retained if present)');}
  else if(keep.has(type)){const chunk=b.subarray(p,pad);if(type==='VP8X'){if(vp8x||len!==10||p!==12)fail('Invalid VP8X');vp8x=chunk.slice();parts.push(vp8x);}else{if(type==='VP8 '||type==='VP8L'||type==='ANMF')hasImage=true;if(type==='ANMF'){if(len<16)fail('Invalid animation frame');let q=s+16;while(q+8<=end){const ft=ascii(b,q,4),fl=d.getUint32(q+4,true);if(!['ALPH','VP8 ','VP8L'].includes(ft)||q+8+fl+(fl&1)>end)fail('Unsupported animation frame metadata');q+=8+fl+(fl&1);}if(q!==end)fail('Invalid animation frame');}parts.push(chunk);}}
  else removed.add(type);
  p=pad;
 }
 if(p!==limit||!hasImage)fail('Incomplete WebP');if(limit<b.length)removed.add('Trailing bytes');
 if(o&&o!==1){if(!vp8x)fail('Cannot safely retain WebP orientation');parts.push(riffChunk('EXIF',minimalExif(o)));}
 if(vp8x){vp8x[8]&=~(0x08|0x04);if(opts.dropICC)vp8x[8]&=~0x20;if(o&&o!==1)vp8x[8]|=0x08;}
 const header=b.subarray(0,12).slice(),size=parts.reduce((n,x)=>n+x.length,4);dv(header).setUint32(4,size,true);return {bytes:join([header,...parts]),removed:[...removed],orientation:o};
}
function cleanBytes(b,opts={}){
 if(b.length>MAX)fail('File too large');
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return jpeg(b,opts);
 if(b.length>=8&&[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))return png(b,opts);
 if(b.length>=12&&ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP')return webp(b,opts);
 fail('Cleaning is supported for JPEG, PNG and WebP only');
}
// A second pass must be byte-identical: no further recognised carriers removed.
function cleanAndCheck(b,opts){const r=cleanBytes(b,opts),again=cleanBytes(r.bytes,opts);if(r.bytes.length!==again.bytes.length||r.bytes.some((x,i)=>x!==again.bytes[i]))fail('Output failed structural recheck');return r;}
self.onmessage=async e=>{try{const {file,dropICC}=e.data;if(!(file instanceof Blob)||file.size>MAX)fail('Invalid file');const b=new Uint8Array(await file.arrayBuffer()),r=cleanAndCheck(b,{dropICC:!!dropICC}),crc=crc32(r.bytes);self.postMessage({bytes:r.bytes,crc,removed:r.removed,orientation:r.orientation},[r.bytes.buffer]);}catch(e){self.postMessage({error:String(e.message||e)});}};
