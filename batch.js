'use strict';
// ZIP32 stored entries: no dependency, no automatic multiple-download requests.
const cleanSelection=new Set(),cleaned=new Map(),CLEAN_CAP=128*1024*1024;
let cleaning=false,archiveUrl=null;
const cleanable=r=>r?.state==='done'&&['JPEG','PNG','WebP'].includes(r.result?.format);
function invalidateArchive(){if(archiveUrl)URL.revokeObjectURL(archiveUrl);archiveUrl=null;const a=$('zip-ready');a.hidden=true;a.removeAttribute('href');}
function cleanName(input,fmt,used){
 const ext={JPEG:'.jpg',PNG:'.png',WebP:'.webp'}[fmt],base=(String(input).replace(/\.[^.]*$/,'').replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'_').replace(/^[. ]+|[. ]+$/g,'').slice(0,100)||'image');
 let n=base+'-clean'+ext,i=2;while(used.has(n.toLowerCase()))n=base+'-clean-'+i+++ext;used.add(n.toLowerCase());return n;
}
function zipHeaders(entries){
 const parts=[],central=[];let off=0,centralSize=0;
 for(const entry of entries){const name=new TextEncoder().encode(entry.name),size=entry.blob.size;if(!Number.isInteger(size)||size<0||size>0xffffffff||off+size+30+name.length>0xffffffff)throw Error('ZIP size limit exceeded');
  const local=new Uint8Array(30+name.length),l=new DataView(local.buffer);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x0800,true);l.setUint16(12,0x0021,true);l.setUint32(14,entry.crc,true);l.setUint32(18,size,true);l.setUint32(22,size,true);l.setUint16(26,name.length,true);local.set(name,30);parts.push(local,entry.blob);
  const c=new Uint8Array(46+name.length),d=new DataView(c.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x0800,true);d.setUint16(14,0x0021,true);d.setUint32(16,entry.crc,true);d.setUint32(20,size,true);d.setUint32(24,size,true);d.setUint16(28,name.length,true);d.setUint32(42,off,true);c.set(name,46);central.push(c);centralSize+=c.length;off+=local.length+size;
 }
 const end=new Uint8Array(22),d=new DataView(end.buffer);d.setUint32(0,0x06054b50,true);d.setUint16(8,entries.length,true);d.setUint16(10,entries.length,true);d.setUint32(12,centralSize,true);d.setUint32(16,off,true);return [...parts,...central,end];
}
function batchCheckbox(r){const label=el('label','batch-check'),cb=el('input');cb.type='checkbox';cb.checked=cleanSelection.has(r.id);cb.disabled=cleaning||!cleanable(r);cb.setAttribute('aria-label','Select for cleaning: '+r.file.name);cb.onchange=()=>{if(cb.checked)cleanSelection.add(r.id);else cleanSelection.delete(r.id);syncBatch();};label.append(cb);return label;}
function batchForget(id){cleanSelection.delete(id);cleaned.delete(id);invalidateArchive();}
function batchReset(){cleanSelection.clear();cleaned.clear();invalidateArchive();$('clean-status').textContent='';}
function syncBatch(){
 const eligible=[...records.values()].filter(cleanable),chosen=eligible.filter(r=>cleanSelection.has(r.id));
 $('select-all').checked=!!eligible.length&&chosen.length===eligible.length;$('select-all').indeterminate=chosen.length>0&&chosen.length<eligible.length;$('select-all').disabled=cleaning||!eligible.length;
 $('selected-count').textContent=chosen.length+' selected';$('clean-selected').disabled=cleaning||!!active||!chosen.length;$('drop-icc').disabled=cleaning;
 $('zip-build').disabled=cleaning||!cleaned.size;$('zip-build').textContent='Prepare ZIP ('+cleaned.size+')';$('pick').disabled=cleaning;$('clear').disabled=cleaning||!records.size;
}
function cleanOne(file,dropICC){return new Promise((resolve,reject)=>{let w,timer;try{w=new Worker('./clean-worker.js');}catch(e){reject(e);return;}const finish=(err,value)=>{clearTimeout(timer);w.terminate();err?reject(Error(err)):resolve(value);};timer=setTimeout(()=>finish('Cleaning timed out'),45000);w.onmessage=e=>finish(e.data.error,e.data);w.onerror=()=>finish('Cleaning worker failed');try{w.postMessage({file,dropICC});}catch(e){finish(e.message);}});}
async function cleanBatch(ids){
 if(cleaning||active)return;const list=ids.map(id=>records.get(id)).filter(cleanable);if(!list.length)return;
 const replacing=new Set(list.map(r=>r.id)),retained=[...cleaned].filter(([id])=>!replacing.has(id)).reduce((n,[,r])=>n+r.blob.size,0);
 if(retained+list.reduce((n,r)=>n+r.file.size,0)>CLEAN_CAP){$('clean-status').textContent='Batch exceeds the 128 MiB cleaned-output budget. Remove files or clear the session and clean a smaller batch.';return;}
 cleaning=true;invalidateArchive();renderQueue();renderDetail();let ok=0,bad=0;const dropICC=$('drop-icc').checked;
 try{for(const [i,r] of list.entries()){$('clean-status').textContent='Cleaning '+(i+1)+' of '+list.length+': '+r.file.name;cleaned.delete(r.id);r.cleanError=null;
   try{const result=await cleanOne(r.file,dropICC);const type={JPEG:'image/jpeg',PNG:'image/png',WebP:'image/webp'}[r.result.format];const blob=new Blob([result.bytes],{type});cleaned.set(r.id,{blob,crc:result.crc,removed:result.removed,orientation:result.orientation,dropICC});ok++;}
   catch(e){r.cleanError=e.message;bad++;}renderQueue();if(selected===r.id)renderDetail();
 }}finally{cleaning=false;renderQueue();renderDetail();$('clean-status').textContent=ok+' cleaned, '+bad+' failed. '+(ok?'Prepare a ZIP or download individual files.':'No new output available.');pump();}
}
function cleanPanel(r){const nodes=[el('p',null,'Creates a separate copy without recognised EXIF personal fields, XMP, text/comment and provenance carriers. Keeps encoded image data, orientation and colour profiles by default. This is not proof that all traces are gone; pixel watermarks, filenames and undiscovered metadata may remain.')];if(!cleanable(r))nodes.push(el('p','warn','Cleaning is currently available for JPEG, PNG and WebP only.'));else{const b=btn('Clean this file',()=>cleanBatch([r.id]),'primary');b.disabled=cleaning||!!active;nodes.push(b);const c=cleaned.get(r.id);if(c){nodes.push(el('p',null,'Structural recheck passed. Removed carriers: '+(c.removed.join(', ')||'none detected')+'.'+(c.orientation&&c.orientation!==1?' Orientation retained.':'')+(!c.dropICC?' ICC profile retained if present.':'')));nodes.push(btn('Download cleaned file',()=>download(c.blob,cleanName(r.file.name,r.result.format,new Set()))));}if(r.cleanError)nodes.push(el('p','warn',r.cleanError));}return section('Metadata cleaning',...nodes);}
$('select-all').onchange=e=>{for(const r of records.values())if(cleanable(r)){if(e.target.checked)cleanSelection.add(r.id);else cleanSelection.delete(r.id);}renderQueue();};
$('clean-selected').onclick=()=>cleanBatch([...cleanSelection]);
$('zip-build').onclick=()=>{invalidateArchive();try{const used=new Set(),entries=[];for(const [id,c] of cleaned){const r=records.get(id);if(r)entries.push({...c,name:cleanName(r.file.name,r.result.format,used)});}if(!entries.length)throw Error('Nothing to download');const zip=new Blob(zipHeaders(entries),{type:'application/zip'});archiveUrl=URL.createObjectURL(zip);const a=$('zip-ready');a.href=archiveUrl;a.download='latent-cleaned.zip';a.hidden=false;a.focus();$('clean-status').textContent=entries.length+' files ready in one ZIP ('+formatSize(zip.size)+'). Tap Download ZIP.';}catch(e){$('clean-status').textContent='ZIP creation failed: '+e.message;}};
window.addEventListener('pagehide',invalidateArchive);renderQueue();renderDetail();