'use strict';
const utf=new TextDecoder(),MAX_TEXT=65536,SCAN=8*1024*1024,MAX_OUTPUT=512*1024;
const map=()=>Object.create(null);
const ascii=(b,s,n)=>{if(!Number.isSafeInteger(s)||s<0||n<0||s+n>b.length)throw Error('Invalid byte range');let out='';for(let i=s;i<s+n;i++)out+=String.fromCharCode(b[i]);return out;};
const text=(b,s,n)=>utf.decode(b.subarray(s,s+Math.min(n,MAX_TEXT)));
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const sig=(b,s)=>b.length>=s.length&&s.every((v,i)=>b[i]===v);
function format(b){
 if(sig(b,[255,216,255]))return 'JPEG';if(sig(b,[137,80,78,71,13,10,26,10]))return 'PNG';
 if(b.length>=6&&/^GIF8[79]a$/.test(ascii(b,0,6)))return 'GIF';
 if(sig(b,[66,77]))return 'BMP';if(sig(b,[37,80,68,70,45]))return 'PDF';
 if(sig(b,[80,75,3,4])||sig(b,[80,75,5,6]))return 'ZIP / Office';
 if(sig(b,[73,73,42,0])||sig(b,[77,77,0,42]))return 'TIFF';
 if(b.length>=12&&ascii(b,0,4)==='RIFF'){const f=ascii(b,8,4);return f==='WEBP'?'WebP':f==='WAVE'?'WAV':'RIFF';}
 if(sig(b,[102,76,97,67]))return 'FLAC';
 if(b.length>=12&&ascii(b,4,4)==='ftyp'){const brand=ascii(b,8,4);return /^avi[fs]$/.test(brand)?'AVIF':/^(hei.|mif1|msf1)$/.test(brand)?'HEIF / HEIC':'MP4 / MOV';}
 if(sig(b,[73,68,51])||(b.length>2&&b[0]===255&&(b[1]&224)===224))return 'MP3';
 return 'Unknown';
}
const tags={256:'Width',257:'Height',270:'Description',271:'Make',272:'Model',274:'Orientation',305:'Software',306:'DateTime',315:'Artist',33432:'Copyright',33434:'ExposureTime',33437:'FNumber',34855:'ISO',36867:'DateTimeOriginal',36868:'DateTimeDigitised',37386:'FocalLength',37510:'UserComment',40962:'PixelWidth',40963:'PixelHeight',42032:'CameraOwnerName',42033:'BodySerialNumber',42036:'LensModel',42037:'LensSerialNumber'};
function exif(b,start=0){
 if(start<0||start+8>b.length)return null;const d=view(b),order=ascii(b,start,2),le=order==='II';if(!le&&order!=='MM'||d.getUint16(start+2,le)!==42)return null;
 const out=map(),seen=new Set(),types={1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8};
 function walk(rel,label,depth=0){
  const p=start+rel;if(depth>3||seen.has(p)||p<start||p+2>b.length)return;seen.add(p);
  const count=Math.min(d.getUint16(p,le),512),fields=map();out[label]=fields;
  for(let i=0;i<count;i++){const e=p+2+i*12;if(e+12>b.length)break;const tag=d.getUint16(e,le),type=d.getUint16(e+2,le),n=d.getUint32(e+4,le),unit=types[type];if(!unit||!n||n>4096)continue;const len=n*unit,at=len<=4?e+8:start+d.getUint32(e+8,le);if(at<start||at+len>b.length)continue;
   if(tag===34665||tag===34853){if(type===4&&n===1)walk(d.getUint32(at,le),tag===34665?'EXIF':'GPS',depth+1);continue;}
   let v;if(type===2)v=text(b,at,len).replace(/\0.*$/s,'');else if(type===7)v='['+n+' binary bytes]';else{const vals=[];for(let j=0;j<Math.min(n,32);j++){const k=at+j*unit;if(type===1)vals.push(b[k]);else if(type===3)vals.push(d.getUint16(k,le));else if(type===4)vals.push(d.getUint32(k,le));else if(type===9)vals.push(d.getInt32(k,le));else if(type===5||type===10){const a=type===5?d.getUint32(k,le):d.getInt32(k,le),z=type===5?d.getUint32(k+4,le):d.getInt32(k+4,le);vals.push(z?a/z:null);}}v=n===1?vals[0]:vals;}
   const gpsNames={0:'Version',1:'LatitudeRef',2:'Latitude',3:'LongitudeRef',4:'Longitude',5:'AltitudeRef',6:'Altitude',7:'Time',29:'Date'};
   fields[(label==='GPS'?gpsNames[tag]:tags[tag])||'Tag 0x'+tag.toString(16)]=v;
  }
 }
 walk(d.getUint32(start+4,le),'IFD0');return out;
}
async function inflate(b,kind='deflate'){
 if(typeof DecompressionStream==='undefined')throw Error('Decompression unavailable');
 const reader=new Blob([b]).stream().pipeThrough(new DecompressionStream(kind)).getReader();let total=0,parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_TEXT){await reader.cancel();throw Error('Compressed metadata exceeded limit');}parts.push(value);}return new Uint8Array(await new Blob(parts).arrayBuffer());}finally{reader.releaseLock();}
}
function xmp(s,r){const t=s.slice(0,MAX_TEXT),fields=map();const re=/(?:<([\w]+:[\w]+)(?:\s[^>]*)?>([^<]{1,8192})<\/\1>|([\w]+:[\w]+)="([^"]{1,8192})")/g;let m,count=0;while((m=re.exec(t))&&count++<150){const key=m[1]||m[3];if(!key.startsWith('xmlns:')&&!key.startsWith('rdf:'))fields[key]=(m[2]||m[4]).trim();}r.metadata.XMP=fields;r.metadata['Raw XMP']=t;}
function pngText(b,s,n,type){const a=b.subarray(s,s+n),z=a.indexOf(0);if(z<1||z>79)return null;const key=ascii(a,0,z);if(type==='tEXt')return {key,data:a.subarray(z+1),compressed:false};if(type==='zTXt'){if(a[z+1]!==0)return null;return {key,data:a.subarray(z+2),compressed:true};}const flag=a[z+1];if((flag!==0&&flag!==1)||a[z+2]!==0)return null;const l=a.indexOf(0,z+3),t=l<0?-1:a.indexOf(0,l+1);if(t<0)return null;return {key,data:a.subarray(t+1),compressed:flag===1};}
async function parse(b,r){
 const d=view(b),m=r.metadata,f=r.format;
 if(f==='JPEG'){
  let p=2,n=0;const segments=[];
  while(p+4<=b.length&&n++<4096){if(b[p++]!==255)throw Error('Malformed JPEG marker');while(p<b.length&&b[p]===255)p++;const mark=b[p++];if(mark===218||mark===217)break;if(mark===1||mark>=208&&mark<=215)continue;if(p+2>b.length)throw Error('Truncated JPEG');const len=d.getUint16(p);if(len<2||p+len>b.length)throw Error('Malformed JPEG segment');const s=p+2,end=p+len,part=b.subarray(s,end);segments.push('0x'+mark.toString(16));
   if(mark===225&&part.length>=6&&ascii(part,0,6)==='Exif\0\0')m.EXIF=exif(part,6);
   else if(mark===225&&part.length>=29&&ascii(part,0,29)==='http://ns.adobe.com/xap/1.0/\0')xmp(text(part,29,part.length-29),r);
   else if(mark===254)m['JPEG comment']=text(part,0,part.length);
   else if(mark===235&&part.length>=2&&ascii(part,0,2)==='JP')r.signals.push('JUMBF carrier found (not verified)');
   else if(mark===237)m['APP13 metadata']='Present; IPTC decoding not included in this release';
   else if(mark===226&&part.length>=12&&ascii(part,0,12)==='ICC_PROFILE\0')m['ICC profile']='Present';
   else if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(mark)&&part.length>=6)r.dimensions={height:d.getUint16(s+1),width:d.getUint16(s+3)};
   p=end;
  }m['JPEG segments']=segments;
 }else if(f==='PNG'){
  let p=8,n=0,metaBytes=0;const fields=map(),chunks=[];
  while(p+12<=b.length&&n++<4096){const len=d.getUint32(p),type=ascii(b,p+4,4),s=p+8,end=s+len;if(end+4>b.length)throw Error('Truncated PNG chunk');chunks.push(type);
   if(type==='IHDR'&&len===13)r.dimensions={width:d.getUint32(s),height:d.getUint32(s+4)};
   else if(type==='eXIf')m.EXIF=exif(b.subarray(s,end));
   else if(type==='caBX')r.signals.push('PNG Content Credentials carrier (not verified)');
   else if(type==='iCCP')m['ICC profile']='Present';
   else if(type==='pHYs'&&len===9)m['Physical dimensions']={x:d.getUint32(s),y:d.getUint32(s+4),unit:b[s+8]};
   else if(['tEXt','iTXt','zTXt'].includes(type)&&metaBytes<MAX_OUTPUT&&Object.keys(fields).length<100){const item=pngText(b,s,len,type);if(item){try{const bytes=item.compressed?await inflate(item.data):item.data;const v=text(bytes,0,bytes.length);metaBytes+=v.length;fields[item.key]=v;if(item.key==='XML:com.adobe.xmp')xmp(v,r);}catch(e){r.warnings.push('PNG text could not be decoded: '+e.message);}}}
   p=end+4;if(type==='IEND')break;
  }m['PNG text']=fields;m['PNG chunks']=chunks;
 }else if(f==='TIFF'){m.EXIF=exif(b);const a=m.EXIF?.IFD0;if(a?.Width&&a?.Height)r.dimensions={width:a.Width,height:a.Height};}
 else if(f==='GIF'&&b.length>=13)r.dimensions={width:d.getUint16(6,true),height:d.getUint16(8,true)};
 else if(f==='BMP'&&b.length>=54){r.dimensions={width:d.getInt32(18,true),height:Math.abs(d.getInt32(22,true))};m.Bitmap={bitsPerPixel:d.getUint16(28,true),compression:d.getUint32(30,true)};}
 else if(f==='WebP'||f==='WAV'){
  let p=12,n=0;const chunks=[];while(p+8<=b.length&&n++<4096){const type=ascii(b,p,4),len=d.getUint32(p+4,true),s=p+8,end=s+len;if(end+(len&1)>b.length)throw Error('Truncated RIFF chunk');chunks.push(type);
   if(type==='VP8X'&&len>=10)r.dimensions={width:1+(b[s+4]|b[s+5]<<8|b[s+6]<<16),height:1+(b[s+7]|b[s+8]<<8|b[s+9]<<16)};
   else if(type==='EXIF'){const part=b.subarray(s,end);m.EXIF=exif(part,part.length>=6&&ascii(part,0,6)==='Exif\0\0'?6:0);}
   else if(type==='XMP ')xmp(text(b,s,len),r);
   else if(type==='ICCP')m['ICC profile']='Present';
   else if(type==='fmt '&&len>=16)m.Audio={channels:d.getUint16(s+2,true),sampleRate:d.getUint32(s+4,true),bitsPerSample:d.getUint16(s+14,true)};
   else if(type==='LIST'&&len>=4&&ascii(b,s,4)==='INFO'){const info=map();let q=s+4;while(q+8<=end&&Object.keys(info).length<100){const k=ascii(b,q,4),l=d.getUint32(q+4,true);if(q+8+l>end)break;info[k]=text(b,q+8,l).replace(/\0+$/,'');q+=8+l+(l&1);}m['WAV info']=info;}
   p=end+(len&1);
  }m['RIFF chunks']=chunks;
 }else if(f==='PDF'){
  const s=new TextDecoder('latin1').decode(b.subarray(0,Math.min(b.length,SCAN))),info=map();for(const k of ['Title','Author','Subject','Keywords','Creator','Producer','CreationDate','ModDate']){const hit=s.match(new RegExp('/'+k+'\\s*\\(((?:[^()\\\\]|\\\\.){0,4096})\\)'));if(hit)info[k]=hit[1];}info['Possible embedded JavaScript']=/\/JavaScript|\/JS\b/.test(s);info['Possible encryption']=/\/Encrypt\b/.test(s);m['PDF properties (text scan)']=info;const i=s.indexOf('<x:xmpmeta');if(i>=0)xmp(s.slice(i,i+MAX_TEXT),r);r.warnings.push('PDF inspection uses a bounded text scan, not a full PDF object parser.');
 }else if(f==='ZIP / Office'){
  let e=-1;for(let p=b.length-22;p>=Math.max(0,b.length-65557);p--)if(d.getUint32(p,true)===0x06054b50&&p+22+d.getUint16(p+20,true)===b.length){e=p;break;}if(e<0)throw Error('ZIP central directory not found');
  let p=d.getUint32(e+16,true),n=Math.min(d.getUint16(e+10,true),1000);const entries=[];
  for(let i=0;i<n&&p+46<=b.length;i++){if(d.getUint32(p,true)!==0x02014b50)break;const a=d.getUint16(p+28,true),c=d.getUint16(p+30,true),z=d.getUint16(p+32,true),end=p+46+a+c+z;if(end>b.length)break;const name=text(b,p+46,Math.min(a,512));entries.push(name);
   if(['docProps/core.xml','docProps/app.xml','meta.xml'].includes(name)&&!(d.getUint16(p+8,true)&1)){const off=d.getUint32(p+42,true),size=d.getUint32(p+20,true),method=d.getUint16(p+10,true);if(off+30<=b.length&&d.getUint32(off,true)===0x04034b50){const s=off+30+d.getUint16(off+26,true)+d.getUint16(off+28,true);if(s+size<=b.length&&size<=MAX_TEXT){try{const raw=b.subarray(s,s+size),bytes=method===8?await inflate(raw,'deflate-raw'):method===0?raw:null;if(bytes)m[name]=text(bytes,0,bytes.length);}catch(e){r.warnings.push('Office metadata decode failed: '+e.message);}}}}
   p=end;
  }m['Archive entries']=entries;
 }else if(f==='MP3'){
  const frames=map();if(b.length>=10&&ascii(b,0,3)==='ID3'){const version=b[3],sync=(p)=>((b[p]&127)<<21)|((b[p+1]&127)<<14)|((b[p+2]&127)<<7)|(b[p+3]&127),end=Math.min(b.length,10+sync(6));let p=10,n=0;if((version===3||version===4)&&!(b[5]&0xc0))while(p+10<=end&&n++<256){const id=ascii(b,p,4);if(!/^[A-Z0-9]{4}$/.test(id))break;const len=version===4?sync(p+4):d.getUint32(p+4);p+=10;if(!len||p+len>end)break;if(id[0]==='T'){const enc=b[p],dec=new TextDecoder(enc===1?'utf-16':enc===2?'utf-16be':enc===3?'utf-8':'windows-1252');frames[id]=dec.decode(b.subarray(p+1,p+Math.min(len,MAX_TEXT))).replace(/\0+$/,'');}else frames[id]='['+len+' bytes]';p+=len;}else r.warnings.push('ID3 version/flags not supported by this parser.');}
  if(b.length>=128&&ascii(b,b.length-128,3)==='TAG'){const p=b.length-128;m['ID3v1']={title:text(b,p+3,30).replace(/\0+$/,''),artist:text(b,p+33,30).replace(/\0+$/,''),album:text(b,p+63,30).replace(/\0+$/,'')};}m['ID3v2']=frames;
 }else if(f==='FLAC'){
  let p=4,n=0;const comments=map();while(p+4<=b.length&&n++<256){const type=b[p]&127,last=b[p]&128,len=b[p+1]<<16|b[p+2]<<8|b[p+3],s=p+4,end=s+len;if(end>b.length)throw Error('Truncated FLAC block');if(type===4&&len>=8){let q=s;const vendor=d.getUint32(q,true);q+=4+vendor;if(q+4<=end){const count=Math.min(d.getUint32(q,true),100);q+=4;for(let i=0;i<count&&q+4<=end;i++){const l=d.getUint32(q,true);q+=4;if(q+l>end)break;const t=text(b,q,l),eq=t.indexOf('=');if(eq>0)comments[t.slice(0,eq)]=t.slice(eq+1);q+=l;}}}p=end;if(last)break;}m['Vorbis comments']=comments;
 }else if(['MP4 / MOV','HEIF / HEIC','AVIF'].includes(f)){
  let p=0,n=0;const boxes=[];while(p+8<=b.length&&n++<1000){let len=d.getUint32(p),head=8;const type=ascii(b,p+4,4);if(len===1){if(p+16>b.length)break;len=Number(d.getBigUint64(p+8));head=16;}else if(!len)len=b.length-p;if(!Number.isSafeInteger(len)||len<head||p+len>b.length)break;boxes.push({type,size:len});if(type==='ftyp'&&len>=head+4)m['Major brand']=ascii(b,p+head,4);p+=len;}m['Container boxes']=boxes;r.warnings.push('Container-level inspection only; HEIF EXIF items and QuickTime metadata are not decoded.');
 }else r.warnings.push('No structured parser for this format; hashes and bounded raw scans are available.');
}
function findings(b,r){
 const ex=r.metadata.EXIF,g=ex?.GPS,ifd=ex?.IFD0;
 if(g&&Object.keys(g).length){r.location='EXIF GPS fields present';if(Array.isArray(g.Latitude)&&Array.isArray(g.Longitude)&&g.Latitude.length>=3&&g.Longitude.length>=3&&/^[NS]$/.test(g.LatitudeRef)&&/^[EW]$/.test(g.LongitudeRef)&&[...g.Latitude,...g.Longitude].every(Number.isFinite)){const coord=(a,ref)=>((a[0]+a[1]/60+a[2]/3600)*(/[SW]/.test(ref)?-1:1));const lat=coord(g.Latitude,g.LatitudeRef),lon=coord(g.Longitude,g.LongitudeRef);if(Math.abs(lat)<=90&&Math.abs(lon)<=180)r.location={latitude:lat,longitude:lon,source:'EXIF GPS (unverified)'};}}
 if(ifd?.Make||ifd?.Model)r.device=[ifd.Make,ifd.Model].filter(Boolean).join(' ');
 const xm=r.metadata.XMP||{},pt=r.metadata['PNG text']||{};
 if(xm['exif:GPSLatitude']||xm['exif:GPSLongitude'])r.location=r.location||'XMP GPS fields present';
 if(/trainedAlgorithmicMedia|algorithmicMedia|algorithmicallyEnhanced|compositeSynthetic/i.test(String(xm['Iptc4xmpExt:DigitalSourceType']||xm['photoshop:DigitalSourceType']||'')))r.signals.push('XMP declares an algorithmic or synthetic source (unverified)');
 if(Object.keys(pt).some(k=>/^(parameters|prompt|workflow|invokeai_metadata|sd-metadata)$/i.test(k)))r.signals.push('Possible generation settings in PNG text');
 if(/\b(midjourney|dall[- ]?e|stable diffusion|comfyui|firefly|chatgpt|openai|sdxl|automatic1111|invokeai)\b/i.test([ifd?.Software,xm['xmp:CreatorTool'],pt.Software].filter(Boolean).join(' ')))r.signals.push('Possible AI-related software name in metadata');
 const raw=b.subarray(0,Math.min(b.length,SCAN));const strings=[];let start=-1;
 for(let i=0;i<=raw.length;i++){const v=raw[i];if(v>=32&&v<=126){if(start<0)start=i;}else if(start>=0){if(i-start>=5&&strings.length<250)strings.push(ascii(raw,start,Math.min(i-start,512)));start=-1;}if(strings.length>=250)break;}
 r.strings=strings;
 const needle=new Uint8Array([99,50,112,97]);let found=false;
 for(let i=0;i<=raw.length-4;i++){if((raw[i]|32)===needle[0]&&raw[i+1]===needle[1]&&(raw[i+2]|32)===needle[2]&&(raw[i+3]|32)===needle[3]){found=true;break;}}
 if(found&&!r.signals.some(s=>/carrier/.test(s)))r.signals.push('C2PA-related byte sequence found; may be incidental');
 if(b.length>SCAN)r.warnings.push('Generic byte/text searches limited to first 8 MiB.');
}
self.onmessage=async e=>{
 try{const f=e.data;if(!(f instanceof Blob)||f.size>64*1024*1024)throw Error('Invalid file or size limit');const b=new Uint8Array(await f.arrayBuffer()),r={name:f.name,size:f.size,format:format(b),sha256:null,dimensions:null,metadata:map(),location:null,device:null,signals:[],warnings:[],hex:'',strings:[]};
 try{r.sha256=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));}catch{r.warnings.push('SHA-256 unavailable');}
 try{await parse(b,r);}catch(err){r.warnings.push('Partial scan: '+err.message);}
 try{findings(b,r);}catch(err){r.warnings.push('Summary incomplete: '+err.message);}
 const lines=[];for(let p=0;p<Math.min(b.length,512);p+=16){const part=b.subarray(p,Math.min(p+16,512));lines.push(p.toString(16).padStart(6,'0')+'  '+Array.from(part,v=>v.toString(16).padStart(2,'0')).join(' ')+'  '+Array.from(part,v=>v>=32&&v<=126?String.fromCharCode(v):'.').join(''));}r.hex=lines.join('\n');
 let budget=MAX_OUTPUT,nodes=0,clipped=false;function compact(v,depth=0){if(++nodes>10000||depth>12||budget<=0){clipped=true;return null;}if(typeof v==='string'){const n=Math.min(v.length,budget,MAX_TEXT);budget-=n;if(n<v.length)clipped=true;return v.slice(0,n);}if(!v||typeof v!=='object')return v;const o=Array.isArray(v)?[]:map();for(const [k,x] of Object.entries(v)){if(budget<=0||nodes>10000){clipped=true;break;}if(k.length>1024){clipped=true;continue;}budget-=k.length;o[k]=compact(x,depth+1);}return o;}
 const result=compact(r);if(!Array.isArray(result.warnings))result.warnings=[];if(!Array.isArray(result.signals))result.signals=[];if(!Array.isArray(result.strings))result.strings=[];if(clipped)result.warnings.push('Report truncated to protect browser memory.');self.postMessage({result});
 }catch(err){self.postMessage({error:String(err.message||err)});}
};