// Optional helper: serves this folder and fetches remote GIFs for the page (works around CORS).
// Run:  node server.js   then open http://localhost:8787
const http=require('http'),fs=require('fs'),path=require('path'),dns=require('dns').promises,net=require('net');
const PORT=8787,ROOT=__dirname,MAX=100*1024*1024;
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.gif':'image/gif','.png':'image/png','.md':'text/plain'};

function isPrivate(ip){
  if(net.isIPv4(ip)){const [a,b]=ip.split('.').map(Number);
    return a===10||a===127||a===0||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127)}
  const s=ip.toLowerCase();
  return s==='::1'||s==='::'||s.startsWith('fc')||s.startsWith('fd')||s.startsWith('fe80')||(s.startsWith('::ffff:')&&isPrivate(s.slice(7)));
}
async function safeFetch(u,hops=0){
  const url=new URL(u);
  if(!/^https?:$/.test(url.protocol))throw new Error('bad protocol');
  const addrs=await dns.lookup(url.hostname,{all:true});
  if(!addrs.length||addrs.some(a=>isPrivate(a.address)))throw new Error('blocked address');
  const r=await fetch(url,{redirect:'manual',headers:{'User-Agent':'Mozilla/5.0 gif-captioner'}});
  if(r.status>=300&&r.status<400&&r.headers.get('location')){
    if(hops>5)throw new Error('too many redirects');
    return safeFetch(new URL(r.headers.get('location'),url).href,hops+1);
  }
  return r;
}
const UPLOAD_HOST='https://catbox.moe/user/api.php';   // anonymous file host; change here to use another
function corsFor(req){
  const o=req.headers.origin;
  if(o&&o!=='null'&&o!==`http://localhost:${PORT}`&&o!==`http://127.0.0.1:${PORT}`)return null;  // other websites: no
  return {'Access-Control-Allow-Origin':o||'*','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
}
http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/health'||u.pathname==='/upload'){
    const cors=corsFor(req);
    if(!cors){res.writeHead(403);return res.end('forbidden')}
    if(req.method==='OPTIONS'){res.writeHead(204,cors);return res.end()}
    if(u.pathname==='/health'){res.writeHead(200,cors);return res.end('ok')}
    if(req.method!=='POST'){res.writeHead(405,cors);return res.end('POST only')}
    try{
      const chunks=[];let n=0;
      for await(const c of req){n+=c.length;if(n>MAX)throw new Error('too large');chunks.push(c)}
      const name=(u.searchParams.get('name')||'caption.gif').replace(/[^\w.\- ]/g,'_').slice(0,100);
      const fd=new FormData();
      fd.set('reqtype','fileupload');
      fd.set('fileToUpload',new Blob([Buffer.concat(chunks)],{type:/\.png$/i.test(name)?'image/png':'image/gif'}),name);
      const r=await fetch(UPLOAD_HOST,{method:'POST',body:fd});
      const t=(await r.text()).trim();
      if(!r.ok||!/^https:\/\//.test(t)){res.writeHead(502,cors);return res.end(t.slice(0,200)||('host answered '+r.status))}
      res.writeHead(200,{...cors,'Content-Type':'text/plain'});res.end(t);
    }catch(e){res.writeHead(502,cors);res.end(e.message)}
    return;
  }
  if(u.pathname==='/proxy'){
    // only answer requests from this page (or the local file), never from random websites
    const o=req.headers.origin;
    if(o&&o!=='null'&&o!==`http://localhost:${PORT}`&&o!==`http://127.0.0.1:${PORT}`){res.writeHead(403);return res.end('forbidden')}
    const cors={'Access-Control-Allow-Origin':o||'*'};
    try{
      const r=await safeFetch(u.searchParams.get('url')||'');
      if(!r.ok){res.writeHead(502,cors);return res.end('upstream '+r.status)}
      const buf=Buffer.from(await r.arrayBuffer());
      if(buf.length>MAX){res.writeHead(413,cors);return res.end('too large')}
      res.writeHead(200,{...cors,'Content-Type':r.headers.get('content-type')||'application/octet-stream'});
      res.end(buf);
    }catch(e){res.writeHead(502,cors);res.end('fetch failed: '+e.message)}
    return;
  }
  let p=path.normalize(decodeURIComponent(u.pathname));
  if(p==='/'||p==='\\')p='/index.html';
  const f=path.join(ROOT,p);
  if(!f.startsWith(ROOT)||/server\.js$|\.bat$/.test(f)){res.writeHead(404);return res.end('not found')}
  fs.readFile(f,(err,data)=>{
    if(err){res.writeHead(404);return res.end('not found')}
    res.writeHead(200,{'Content-Type':TYPES[path.extname(f)]||'application/octet-stream'});res.end(data);
  });
}).listen(PORT,'127.0.0.1',()=>console.log(`GIF Captioner running at http://localhost:${PORT}  (Ctrl+C to stop)`));
