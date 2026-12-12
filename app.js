'use strict';
const $=id=>document.getElementById(id);
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;}
function btn(text,fn,cls){const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;}
const records=new Map();let serial=0,selected=null,tab='overview',active=null,preview=null;
const maxFiles=50,maxBytes=64*1024*1024;
const formatSize=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KiB':(n/1048576).toFixed(1)+' MiB';
function download(blob,name){const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function report(data,name){download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),name);}
function state(r){if(typeof cleaned!=='undefined'&&cleaned.has(r.id))return r.result.format+' · Cleaned';if(r.cleanError)return r.result.format+' · Cleaning failed';if(r.state==='done')return [r.result.format,r.result.location?'Location hints':null,r.result.signals.length?'Provenance hints':null].filter(Boolean).join(' · ');return r.state==='error'?'Scan failed':r.state==='scanning'?'Scanning…':'Queued';}
function renderQueue(){
 const all=[...records.values()],done=all.filter(r=>r.state==='done'),finished=all.filter(r=>r.state==='done'||r.state==='error');
 $('total').textContent=all.length;$('done').textContent=done.length;$('gps').textContent=done.filter(r=>r.result.location).length;$('signals').textContent=done.filter(r=>r.result.signals.length).length;
 $('progress').max=Math.max(1,all.length);$('progress').value=finished.length;
 $('status').textContent=all.length?finished.length+' of '+all.length+' processed · '+(finished.length-done.length)+' failed':'No files selected';
 $('batch').disabled=!done.length;$('clear').disabled=!all.length;
 const focus=document.activeElement?.dataset?.record,query=$('search').value.toLowerCase(),list=$('list');list.replaceChildren();
 for(const r of all.filter(r=>r.file.name.toLowerCase().includes(query))){
  const row=el('div','file-row'+(r.id===selected?' active':'')),pick=btn('',()=>{selected=r.id;tab='overview';renderQueue();renderDetail();},'file-select');
  pick.dataset.record=String(r.id);pick.setAttribute('aria-pressed',String(r.id===selected));pick.title=r.file.name;
  const ext=r.file.name.split('.').pop().slice(0,5),label=el('span','file-label');
  label.append(el('span','file-name',r.file.name),el('span','file-status',formatSize(r.file.size)+' · '+state(r)));
  pick.append(el('span','file-icon',ext||'FILE'),label);
  const remove=btn('×',()=>removeFile(r.id),'remove');remove.setAttribute('aria-label','Remove '+r.file.name);if(typeof batchCheckbox==='function'){row.append(batchCheckbox(r));remove.disabled=cleaning;}row.append(pick,remove);list.append(row);
 }
 if(!list.children.length)list.append(el('p','muted',all.length?'No matching files.':'Your file queue is empty.'));
 if(focus)Array.from(list.querySelectorAll('button[data-record]')).find(b=>b.dataset.record===focus)?.focus({preventScroll:true});if(typeof syncBatch==='function')syncBatch();
}
function section(title,...children){const box=el('section','section');box.append(el('h3',null,title),...children);return box;}
function table(obj){const dl=el('dl');for(const [k,v] of Object.entries(obj||{})){if(v===null||v===undefined)continue;const row=el('div','kv');row.append(el('dt',null,k),el('dd',null,typeof v==='object'?JSON.stringify(v,null,2):v));dl.append(row);}return dl;}
function raw(title,text){const d=el('details');d.append(el('summary',null,title),el('pre',null,text));return d;}
function renderDetail(){
 if(preview){URL.revokeObjectURL(preview);preview=null;}
 const r=records.get(selected),head=$('filehead'),view=$('view');head.replaceChildren();view.replaceChildren();
 $('empty').hidden=!!r;$('detail').hidden=!r;if(!r)return;
 if(r.state==='done'&&['JPEG','PNG','WebP','GIF','BMP','AVIF'].includes(r.result.format)&&r.result.dimensions&&r.result.dimensions.width*r.result.dimensions.height<=16000000&&r.file.size<=8*1024*1024){const img=el('img','preview');img.alt='Selected image preview';preview=URL.createObjectURL(r.file);img.src=preview;head.append(img);}
 const info=el('div','file-info');info.append(el('h2',null,r.file.name),el('p',null,formatSize(r.file.size)+' · '+state(r)));head.append(info);
 if(r.result)head.append(btn('Export JSON',()=>report(r.result,r.file.name+'-metadata.json')));if(typeof cleaned!=='undefined'&&cleaned.has(r.id)){const c=cleaned.get(r.id);head.append(btn('Download cleaned',()=>download(c.blob,cleanName(r.file.name,r.result.format,new Set())),'primary'));}
 for(const b of $('tabs').querySelectorAll('button')){b.setAttribute('aria-pressed',String(b.dataset.tab===tab));b.disabled=r.state!=='done';}
 if(r.state!=='done'){view.append(section(r.state==='error'?'Could not scan':'Processing file',el('p',r.state==='error'?'warn':null,r.error||'Files are scanned one at a time to protect memory.')));if(r.state==='error')view.append(btn('Retry',()=>{r.state='queued';r.error=null;renderQueue();renderDetail();pump();}));return;}
 const x=r.result;
 if(tab==='overview'){
  view.append(section('Privacy & provenance',table({'Location':x.location||'No recognised location data','Device':x.device||'No recognised device identifier','Provenance':x.signals.length?x.signals:'No recognised markers'}),el('p',null,'Metadata can be altered or absent. These are hints, not proof of AI generation, authenticity or origin. C2PA signatures are not verified.')));
  view.append(section('File information',table({'Detected format':x.format,'File size':formatSize(r.file.size),'Browser MIME type':r.file.type||'Not supplied','Last modified (filesystem)':new Date(r.file.lastModified).toISOString(),'Dimensions':x.dimensions?x.dimensions.width+' × '+x.dimensions.height:null,'SHA-256':x.sha256||'Unavailable'})));
  if(x.warnings.length)view.append(section('Scan limitations',...x.warnings.map(w=>el('p','warn',w))));
 }else if(tab==='metadata'){
  const entries=Object.entries(x.metadata);if(!entries.length)view.append(section('No structured metadata recovered',el('p',null,'Try Raw data for bounded string and byte previews.')));
  for(const [k,v] of entries)view.append(section(k,typeof v==='object'&&!Array.isArray(v)?table(v):el('pre',null,Array.isArray(v)?JSON.stringify(v,null,2):v)));
 }else if(tab==='raw'){
  view.append(section('Raw structure',raw('First 512 bytes',x.hex),raw('Printable strings (bounded)',x.strings.join('\n')),raw('Full JSON report',JSON.stringify(x,null,2))));
 }else{
  view.append(typeof cleanPanel==='function'?cleanPanel(r):section('Metadata cleaning',el('p',null,'Cleaning module unavailable. Refresh this page.')));
 }
}
function removeFile(id){if(typeof cleaning!=='undefined'&&cleaning)return;if(typeof batchForget==='function')batchForget(id);if(active?.id===id){active.cancel();active=null;}records.delete(id);if(selected===id){selected=records.keys().next().value??null;tab='overview';}renderQueue();renderDetail();pump();}
function clear(){if(typeof cleaning!=='undefined'&&cleaning)return;if(typeof batchReset==='function')batchReset();if(active){active.cancel();active=null;}records.clear();selected=null;tab='overview';$('notice').textContent='';renderQueue();renderDetail();}
function addFiles(files){if(typeof cleaning!=='undefined'&&cleaning)return;let rejected=0;for(const file of files){if(records.size>=maxFiles||file.size>maxBytes){rejected++;continue;}const id=++serial;records.set(id,{id,file,state:'queued'});if(selected===null)selected=id;}$('notice').textContent=rejected?rejected+' file(s) skipped: file count or size limit.':'';renderQueue();renderDetail();pump();}
function pump(){
 if(active||(typeof cleaning!=='undefined'&&cleaning))return;const r=[...records.values()].find(v=>v.state==='queued');if(!r)return;
 r.state='scanning';let worker,timer;
 function finish(error,result){if(active?.id!==r.id)return;active.cancel();active=null;r.state=error?'error':'done';r.error=error;r.result=result;if(!error&&typeof cleanable==='function'&&cleanable(r))cleanSelection.add(r.id);renderQueue();if(selected===r.id)renderDetail();pump();}
 try{worker=new Worker('./worker.js');active={id:r.id,cancel(){clearTimeout(timer);worker.terminate();}};timer=setTimeout(()=>finish('Scan timed out (25 seconds).'),25000);worker.onmessage=e=>finish(e.data.error,e.data.result);worker.onerror=()=>finish('Worker failed to run.');worker.postMessage(r.file);}
 catch(e){if(active?.id===r.id){active.cancel();active=null;}r.state='error';r.error='Could not start worker: '+e.message;queueMicrotask(pump);}
 renderQueue();if(selected===r.id)renderDetail();
}
$('pick').onclick=()=>$('input').click();$('input').onchange=()=>{addFiles(Array.from($('input').files||[]));$('input').value='';};$('clear').onclick=clear;$('search').oninput=renderQueue;$('batch').onclick=()=>report([...records.values()].filter(r=>r.result).map(r=>r.result),'latent-batch-metadata.json');
$('tabs').onclick=e=>{const b=e.target.closest('button[data-tab]');if(b&&!b.disabled){tab=b.dataset.tab;renderDetail();}};
const drop=$('drop');drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag');};drop.ondragleave=()=>drop.classList.remove('drag');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');addFiles(Array.from(e.dataTransfer.files||[]));};
window.addEventListener('dragover',e=>{if(Array.from(e.dataTransfer?.types||[]).includes('Files'))e.preventDefault();});window.addEventListener('drop',e=>{if(Array.from(e.dataTransfer?.types||[]).includes('Files'))e.preventDefault();});window.addEventListener('pagehide',()=>{if(preview)URL.revokeObjectURL(preview);});
renderQueue();renderDetail();