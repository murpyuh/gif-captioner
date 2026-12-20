(function(){
'use strict';
const {parseGIF,decompressFrames}=gifuct;
const {GIFEncoder,quantize,applyPalette}=gifenc;
const PROXY='http://localhost:8787/proxy?url=';   // optional helper: node server.js
const $=i=>document.getElementById(i);
const S={blob:null,url:null,name:'image',w:0,h:0,gif:false,out:null,outBlob:null,outName:''};
const msg=(el,t,err)=>{el.textContent=t||'';el.classList.toggle('err',!!err)};
const tick=()=>new Promise(r=>setTimeout(r,0));

/* ---------- caption bar layout (shared by preview and export) ---------- */
const mctx=document.createElement('canvas').getContext('2d');
function layout(width){
  const text=$('caption').value.replace(/\s+$/,'');
  if(!text.trim())return {lines:[],barH:0,fs:0,pad:0,lh:0,font:''};
  const fs=Math.max(10,Math.round(width*parseFloat($('size').value)/100));
  const font=($('bold').checked?'bold ':'')+fs+'px Arial, Helvetica, sans-serif';
  mctx.font=font;
  const maxW=width-fs,lines=[];
  for(const para of text.split('\n')){
    let cur='';
    for(const word of para.split(/\s+/).filter(Boolean)){
      const t=cur?cur+' '+word:word;
      if(cur&&mctx.measureText(t).width>maxW){lines.push(cur);cur=word}else cur=t;
    }
    lines.push(cur);
  }
  const pad=Math.round(fs*.5),lh=Math.round(fs*1.2);
  return {lines,fs,pad,lh,font,barH:pad*2+lh*lines.length};
}
function drawBar(ctx,width,L){
  if(!L.barH)return;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,L.barH);
  ctx.fillStyle='#000';ctx.font=L.font;ctx.textAlign='center';ctx.textBaseline='middle';
  L.lines.forEach((ln,i)=>ctx.fillText(ln,width/2,L.pad+L.lh*i+L.lh/2));
}
function renderPreview(){
  if(!S.blob)return;
  const c=$('barC'),L=layout(S.w);
  c.width=S.w;c.height=Math.max(L.barH,1);
  c.style.display=L.barH?'block':'none';
  drawBar(c.getContext('2d'),S.w,L);
}

/* ---------- loading ---------- */
async function sniff(blob){
  const b=new Uint8Array(await blob.slice(0,4096).arrayBuffer());
  const s=(o,t)=>[...t].every((c,i)=>b[o+i]===c.charCodeAt(0));
  if(s(0,'GIF8'))return {type:'gif',mime:'image/gif'};
  if(s(0,'RIFF')&&s(8,'WEBP')){const anim=new TextDecoder('latin1').decode(b).includes('ANIM');return {type:anim?'anim':'still',mime:'image/webp'}}
  if(b[0]===0x89&&s(1,'PNG')){const apng=new TextDecoder('latin1').decode(b).includes('acTL');return {type:apng?'anim':'still',mime:'image/png'}}
  if(b[0]===0xFF&&b[1]===0xD8)return {type:'still',mime:'image/jpeg'};
  if(s(4,'ftyp')||(b[0]===0x1A&&b[1]===0x45&&b[2]===0xDF&&b[3]===0xA3))return {type:'video',mime:blob.type||'video/mp4'};
  if(blob.type.startsWith('image/'))return {type:'still',mime:blob.type};
  return {type:'unknown'};
}
const LABEL={gif:'GIF',anim:'animated image',video:'video',still:'image'};
async function setSource(blob,name){
  msg($('loadMsg'),'');msg($('makeMsg'),'');
  const k=await sniff(blob);
  if(k.type==='unknown')return msg($('loadMsg'),'That isn’t an image, GIF or video I can read (it may be a web page instead of the file itself).',true),false;
  const url=URL.createObjectURL(new Blob([blob],{type:k.mime})),img=$('prev'),vid=$('pvid');
  let w,h,info='';
  if(k.type==='video'){
    const ok=await new Promise(r=>{vid.onloadedmetadata=()=>r(true);vid.onerror=()=>r(false);vid.src=url});
    if(!ok||!vid.videoWidth){URL.revokeObjectURL(url);return msg($('loadMsg'),'Couldn’t read that video.',true),false}
    w=Math.min(vid.videoWidth,640);h=Math.round(vid.videoHeight*w/vid.videoWidth);
    info=vid.duration.toFixed(1)+' s';
    vid.play().catch(()=>{});
  }else{
    const ok=await new Promise(r=>{img.onload=()=>r(true);img.onerror=()=>r(false);img.src=url});
    if(!ok||!img.naturalWidth){URL.revokeObjectURL(url);return msg($('loadMsg'),'Couldn’t read that image.',true),false}
    w=img.naturalWidth;h=img.naturalHeight;
    if(k.type==='gif'){
      try{const g=parseGIF(await blob.arrayBuffer());const n=g.frames.filter(f=>f.image).length;info=n+(n===1?' frame (not animated)':' frames')}catch(e){}
    }
  }
  if(S.url)URL.revokeObjectURL(S.url);
  Object.assign(S,{blob,url,kind:k.type,mime:k.mime,gif:k.type!=='still',name:(name||'image').replace(/\.[^.]+$/,'')||'image',w,h});
  img.classList.toggle('hide',k.type==='video');vid.classList.toggle('hide',k.type!=='video');
  $('empty').classList.add('hide');$('stage').classList.remove('hide');
  $('make').disabled=false;$('resCard').classList.add('hide');
  $('make').textContent=S.gif?'Create captioned GIF':'Create captioned image (PNG)';
  $('ext').textContent=S.gif?'.gif':'.png';
  renderPreview();
  msg($('loadMsg'),'Loaded '+LABEL[k.type]+' · '+w+'×'+h+(info?' · '+info:''));
  return true;
}
// "URL translator": when a site blocks direct reads, the link is rewritten to go through a free public
// image proxy that allows them. Set to '' to turn this off (then only direct links / the local helper work).
const TRANSLATE=u=>'https://wsrv.nl/?n=-1'+(/\.gif(\?|$)/i.test(u)?'&output=gif':'')+'&url='+encodeURIComponent(u);
async function fetchBlob(u){
  try{const r=await fetch(u,{referrerPolicy:'no-referrer'});if(!r.ok)throw 0;return {blob:await r.blob(),via:''}}catch(e){}
  // direct fetch failed (usually CORS): try the local helper server, if there is one
  try{
    const base=location.protocol.startsWith('http')?'/proxy?url=':PROXY;
    const r=await fetch(base+encodeURIComponent(u));
    if(r.ok){const b=await r.blob();if(b.size&&!/html/.test(b.type))return {blob:b,via:' (via local helper)'}}
  }catch(e){}
  if(TRANSLATE){
    const r=await fetch(TRANSLATE(u),{referrerPolicy:'no-referrer'});
    if(!r.ok)throw new Error('translator '+r.status);
    return {blob:await r.blob(),via:' (link translated through wsrv.nl)'};
  }
  throw new Error('blocked');
}
async function loadUrl(){
  const u=$('url').value.trim();
  if(!/^https?:\/\//i.test(u))return msg($('loadMsg'),'Enter a full link starting with https://',true);
  msg($('loadMsg'),'Loading…');
  try{
    const {blob:b,via}=await fetchBlob(u);
    const nm=decodeURIComponent(new URL(u).pathname.split('/').pop()||'image');
    if(await setSource(b,nm))$('loadMsg').textContent+=via;
  }catch(e){
    msg($('loadMsg'),'Couldn’t fetch that link, even through the translator. Check it opens in a browser tab and points to the file itself (not a web page), or save the file and upload it.',true);
  }
}
$('loadUrl').onclick=loadUrl;
$('url').addEventListener('keydown',e=>{if(e.key==='Enter')loadUrl()});
const drop=$('drop');
drop.onclick=()=>$('file').click();
$('file').onchange=e=>{const f=e.target.files[0];if(f)setSource(f,f.name);e.target.value=''};
['dragenter','dragover'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add('over')}));
['dragleave','drop'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.remove('over')}));
drop.addEventListener('drop',e=>{const f=e.dataTransfer.files[0];if(f)setSource(f,f.name)});
addEventListener('paste',e=>{const f=[...(e.clipboardData&&e.clipboardData.files||[])][0];if(f)setSource(f,f.name||'pasted')});
['caption','size','bold'].forEach(i=>$(i).addEventListener('input',()=>{$('sizeV').textContent=$('size').value+'%';renderPreview()}));
$('sizeV').textContent=$('size').value+'%';

/* ---------- export ---------- */
function makeStill(){
  const L=layout(S.w),c=document.createElement('canvas');
  c.width=S.w;c.height=S.h+L.barH;
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
  drawBar(x,S.w,L);x.drawImage($('prev'),0,L.barH,S.w,S.h);
  return new Promise(r=>c.toBlob(r,'image/png'));
}
function progress(i,n){$('barI').style.width=((i+1)/n*100)+'%';msg($('makeMsg'),'Encoding frame '+(i+1)+' of '+n+'…')}
function addFrame(enc,ox,W,OH,delay){
  const px=ox.getImageData(0,0,W,OH).data,pal=quantize(px,256);
  enc.writeFrame(applyPalette(px,pal),W,OH,{palette:pal,delay:Math.max(Math.round(delay)||100,20)});
}
function outCanvas(W,H){
  const L=layout(W),OH=H+L.barH,oc=document.createElement('canvas');oc.width=W;oc.height=OH;
  const ox=oc.getContext('2d',{willReadFrequently:true});
  return {L,OH,ox,prep(){ox.fillStyle='#fff';ox.fillRect(0,0,W,OH);drawBar(ox,W,L)}};
}
async function makeGif(){
  const gif=parseGIF(await S.blob.arrayBuffer());
  const frames=decompressFrames(gif,true);
  const W=gif.lsd.width,H=gif.lsd.height,o=outCanvas(W,H);
  const fc=document.createElement('canvas');fc.width=W;fc.height=H;
  const fx=fc.getContext('2d',{willReadFrequently:true});
  const tc=document.createElement('canvas'),tx=tc.getContext('2d');
  const enc=GIFEncoder();
  let prevDisp=0,prevDims=null,restore=null;
  for(let i=0;i<frames.length;i++){
    const f=frames[i],d=f.dims;
    if(prevDisp===2&&prevDims)fx.clearRect(prevDims.left,prevDims.top,prevDims.width,prevDims.height);
    else if(prevDisp===3&&restore)fx.putImageData(restore,0,0);
    if(f.disposalType===3)restore=fx.getImageData(0,0,W,H);
    tc.width=d.width;tc.height=d.height;
    tx.putImageData(new ImageData(new Uint8ClampedArray(f.patch),d.width,d.height),0,0);
    fx.drawImage(tc,d.left,d.top);
    o.prep();o.ox.drawImage(fc,0,o.L.barH);
    addFrame(enc,o.ox,W,o.OH,f.delay||100);
    prevDisp=f.disposalType;prevDims=d;
    progress(i,frames.length);await tick();
  }
  enc.finish();
  return new Blob([enc.bytesView()],{type:'image/gif'});
}
async function makeFromDecoder(){           // animated WebP / APNG
  if(typeof ImageDecoder==='undefined')throw new Error('This browser can’t decode animated WebP/PNG. Use Chrome or Edge.');
  const dec=new ImageDecoder({data:await S.blob.arrayBuffer(),type:S.mime});
  await dec.tracks.ready;
  const n=dec.tracks.selectedTrack.frameCount,enc=GIFEncoder();
  let o=null;
  for(let i=0;i<n;i++){
    const {image}=await dec.decode({frameIndex:i});
    const W=image.displayWidth,H=image.displayHeight;
    if(!o)o=outCanvas(W,H);
    o.prep();o.ox.drawImage(image,0,o.L.barH);
    addFrame(enc,o.ox,W,o.OH,(image.duration||100000)/1000);
    image.close();progress(i,n);await tick();
  }
  enc.finish();
  return new Blob([enc.bytesView()],{type:'image/gif'});
}
async function makeFromVideo(){
  const v=document.createElement('video');v.muted=true;v.playsInline=true;v.src=S.url;
  await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=no});
  const FPS=12,MAXS=15,dur=Math.min(v.duration,MAXS),n=Math.max(1,Math.floor(dur*FPS));
  const o=outCanvas(S.w,S.h),enc=GIFEncoder();
  for(let i=0;i<n;i++){
    v.currentTime=Math.min(i/FPS,v.duration-0.01);
    await new Promise(r=>{v.onseeked=r});
    o.prep();o.ox.drawImage(v,0,o.L.barH,S.w,S.h);
    addFrame(enc,o.ox,S.w,o.OH,1000/FPS);
    progress(i,n);await tick();
  }
  enc.finish();
  return new Blob([enc.bytesView()],{type:'image/gif'});
}
$('make').onclick=async()=>{
  if(!S.blob)return;
  if(!$('caption').value.trim())return msg($('makeMsg'),'Type a caption first.',true);
  $('make').disabled=true;$('bar').style.display='block';$('barI').style.width='0';msg($('makeMsg'),'Working…');
  try{
    const out=S.kind==='gif'?await makeGif():S.kind==='anim'?await makeFromDecoder():S.kind==='video'?await makeFromVideo():await makeStill();
    if(S.out)URL.revokeObjectURL(S.out);
    S.out=URL.createObjectURL(out);S.outBlob=out;
    if(!$('fname').value.trim())$('fname').value=S.name+'-captioned';
    $('shareRow').classList.add('hide');$('shareMsg').classList.add('hide');
    $('res').src=S.out;$('resCard').classList.remove('hide');
    msg($('makeMsg'),'Done · '+(out.size/1048576).toFixed(2)+' MB');
    $('resCard').scrollIntoView({behavior:'smooth',block:'nearest'});
  }catch(e){
    console.error(e);
    msg($('makeMsg'),'Couldn’t create it: '+(e&&e.message?e.message:'very large files can run out of memory; try a smaller one.'),true);
  }
  $('make').disabled=false;$('bar').style.display='none';
};
function outName(){
  const base=$('fname').value.replace(/[\\/:*?"<>|]/g,'').replace(/\.(gif|png)$/i,'').trim()||S.name+'-captioned';
  return base+(S.gif?'.gif':'.png');
}
$('dl').onclick=()=>{
  if(!S.outBlob)return;
  const a=document.createElement('a');a.href=S.out;a.download=outName();
  document.body.appendChild(a);a.click();a.remove();
};
/* ---------- shareable link (needs the helper server: start.bat) ---------- */
const BASE=location.protocol.startsWith('http')?'':'http://localhost:8787';
fetch(BASE+'/health').then(r=>{if(r.ok)$('share').classList.remove('hide')}).catch(()=>{});
$('share').onclick=async()=>{
  if(!S.outBlob)return;
  const m=$('shareMsg');m.classList.remove('hide');msg(m,'Uploading…');$('share').disabled=true;
  try{
    const r=await fetch(BASE+'/upload?name='+encodeURIComponent(outName()),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:S.outBlob});
    const t=(await r.text()).trim();
    if(!r.ok||!/^https:\/\//.test(t))throw new Error(t||('HTTP '+r.status));
    $('shareUrl').value=t;$('shareRow').classList.remove('hide');
    msg(m,'Paste this link into Discord and it should embed. Anyone with the link can see it.');
  }catch(e){msg(m,'Upload failed: '+e.message,true)}
  $('share').disabled=false;
};
$('copy').onclick=async()=>{
  const i=$('shareUrl');i.select();
  try{await navigator.clipboard.writeText(i.value)}catch(e){document.execCommand('copy')}
  $('copy').textContent='Copied';setTimeout(()=>{$('copy').textContent='Copy'},1500);
};
/* ---------- share sheet (phones, and some desktops): send the file straight to Discord etc. ---------- */
function shareFileObj(){return S.outBlob&&new File([S.outBlob],outName(),{type:S.gif?'image/gif':'image/png'})}
function canShareFile(){try{return !!(navigator.canShare&&S.outBlob&&navigator.canShare({files:[shareFileObj()]}))}catch(e){return false}}
const _make=$('make').onclick;
$('make').onclick=async function(){await _make.apply(this,arguments);$('shareFile').classList.toggle('hide',!canShareFile())};
$('shareFile').onclick=async()=>{
  try{await navigator.share({files:[shareFileObj()],title:outName()})}
  catch(e){if(e&&e.name!=='AbortError')msg($('dlMsg'),'Couldn’t open the share menu. Use Download instead.',true)}
};
/* ---------- send without saving: share sheet / clipboard (shown only where the browser supports them) ---------- */
function outFile(){return new File([S.outBlob],outName(),{type:S.outBlob.type})}
try{
  const probe=new File([new Blob(['x'],{type:'image/gif'})],'a.gif',{type:'image/gif'});
  if(navigator.share&&navigator.canShare&&navigator.canShare({files:[probe]}))$('send').classList.remove('hide');
}catch(e){}
try{if(window.ClipboardItem&&ClipboardItem.supports&&ClipboardItem.supports('image/gif'))$('copyGif').classList.remove('hide')}catch(e){}
$('send').onclick=async()=>{
  if(!S.outBlob)return;
  try{await navigator.share({files:[outFile()]})}
  catch(e){if(e&&e.name!=='AbortError')msg($('dlMsg'),'Couldn’t open the share sheet. Use Download instead.',true)}
};
$('copyGif').onclick=async()=>{
  if(!S.outBlob)return;
  try{await navigator.clipboard.write([new ClipboardItem({[S.outBlob.type]:S.outBlob})]);msg($('dlMsg'),'Copied. Paste it into Discord.')}
  catch(e){msg($('dlMsg'),'Couldn’t copy. Use Download instead.',true)}
};
})();
