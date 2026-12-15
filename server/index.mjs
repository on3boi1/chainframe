import './local-config.mjs';
import {homeMarkup} from '../static/templates.js';
import http from 'node:http';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {join,resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createReadStream,existsSync,statSync,mkdirSync,readFileSync} from 'node:fs';
import {openStore,savedMintProof} from './store.mjs';
import {loadRecords,engine} from './engine.mjs';
import {summary} from './analytics.mjs';
import {historicalSignals,scan} from './radar.mjs';
import {limits,hasHelius,hasPro,liveData} from './transport.mjs';
import {ROOT,Problem,publicError,setting} from './common.mjs';
import {exportFrame} from './render.mjs';
import {verifyMint} from './token-proof.mjs';

const root=fileURLToPath(ROOT),publicDir=resolve(root,'static'),runtime=resolve(root,'.runtime','studio');
mkdirSync(runtime,{recursive:true});
const db=openStore(runtime),records=loadRecords(join(root,'data')),service=engine(db,records);
const sourceDir=join(root,'data','market','sources');
const manifest=JSON.parse(readFileSync(join(sourceDir,'manifest.json'),'utf8'));
const captures=new Map(Object.entries(manifest).filter(([,row])=>row.sha256).map(([name,row])=>[row.sha256,join(sourceDir,name+'.json')]));
const frozen=new Map(records.map(f=>[f.slug,join(root,'data',f.kind,f.slug+'.json')]));
const themeCode=readFileSync(join(publicDir,'theme.js'),'utf8').replace(/\r\n?/g,'\n');
const themeHash=createHash('sha256').update(themeCode).digest('base64');
const homeBody=homeMarkup(records.map(summary),historicalSignals(records));
const compressedFiles=new Map();
const homePages=new Map();
const port=setting('PORT',4318,1024,65535),host='127.0.0.1';
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.ico':'image/x-icon','.mp4':'video/mp4','.txt':'text/plain; charset=utf-8'};
let lastStart=0,starts=0,scanPromise;
function checkRate(){const now=Date.now();if(now-lastStart>60000){lastStart=now;starts=0;}if(++starts>25)throw new Problem(429,'The local request limit is 25 investigations per minute.');}
async function jsonInput(req){
  if(String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='application/json')throw new Problem(415,'Use a JSON request.');
  let n=0,chunks=[];for await(const b of req){n+=b.length;if(n>4096)throw new Problem(413,'Request too large.');chunks.push(b);}
  let input;
  try{input=JSON.parse(Buffer.concat(chunks).toString());}catch{throw new Problem(400,'Invalid JSON document.');}
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Problem(400,'Send one request at a time.');
  return input;
}
function acceptsGzip(req){
  return String(req.headers['accept-encoding']||'').split(',').some(part=>{
    const [name,quality]=part.trim().toLowerCase().split(/\s*;\s*q=/);
    return name==='gzip'&&(quality===undefined||Number(quality)>0);
  });
}
function sendText(req,res,status,type,plain,cache,compressed){
  const gzip=plain.length>=2048&&acceptsGzip(req);
  const bytes=gzip?(compressed?compressed():gzipSync(plain)):plain;
  res.writeHead(status,{'content-type':type,'cache-control':cache,'content-length':bytes.length,'vary':'Accept-Encoding',...(gzip?{'content-encoding':'gzip'}:{})});
  res.end(req.method==='HEAD'?undefined:bytes);
}
function json(res,status,data){sendText(res.req,res,status,'application/json; charset=utf-8',Buffer.from(JSON.stringify(data)),'no-store');}
function sendHome(req,res){
  const path=join(publicDir,'index.html'),stylePath=join(publicDir,'studio.css');
  const mtime=statSync(path).mtimeMs+':'+statSync(stylePath).mtimeMs;
  const light=/(?:^|;\s*)chainframe_theme=light(?:;|$)/.test(req.headers.cookie||'');
  let homePage=homePages.get(light);
  if(homePage?.mtime!==mtime){
    const style=readFileSync(stylePath,'utf8');
    const page=readFileSync(path,'utf8').replace('<script src="/theme.js"></script>','<script>'+themeCode+'</script>').replace('<link rel="stylesheet" href="/studio.css">',()=>'<style>'+style+'</style>').replace('<link id="viewer-style" rel="stylesheet" href="/viewer.css">','').replace('<main id="main" tabindex="-1"></main>',()=>'<main id="main" tabindex="-1">'+homeBody.replaceAll('archive-reader-night-',light?'archive-reader-day-':'archive-reader-night-')+'</main>');
    homePage={mtime,plain:Buffer.from(page)};
    homePages.set(light,homePage);
  }
  return sendText(req,res,200,mime['.html'],homePage.plain,'no-cache',()=>homePage.gzip??=gzipSync(homePage.plain));
}
function file(req,res,path,download=false){
  if(!existsSync(path)||!statSync(path).isFile())throw new Problem(404,'File unavailable.');
  const {size,mtimeMs}=statSync(path),ext=extname(path),m=ext==='.json'?'application/json; charset=utf-8':mime[ext]||'application/octet-stream',options={'content-type':m,'cache-control':ext==='.html'?'no-cache':'public, max-age=60','accept-ranges':'bytes'};
  if(!req.headers.range&&!download&&['.css','.js','.mjs','.svg','.html'].includes(ext)){
    let entry=compressedFiles.get(path);
    if(entry?.mtimeMs!==mtimeMs||entry?.plain.length!==size){entry={mtimeMs,plain:readFileSync(path)};compressedFiles.set(path,entry);}
    return sendText(req,res,200,m,entry.plain,options['cache-control'],()=>entry.gzip??=gzipSync(entry.plain));
  }
  if(download){
    options['content-disposition']='attachment; filename="chainframe-'+download+extname(path)+'"';
    options['cache-control']='private, no-store';
  }
  let start=0,end=size-1,status=200;const match=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  if(match){start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),end):end;if(start>end||start>=size){res.writeHead(416,{'content-range':'bytes */'+size});res.end();return;}status=206;options['content-range']='bytes '+start+'-'+end+'/'+size;}
  res.writeHead(status,{...options,'content-length':end-start+1});if(req.method==='HEAD')res.end();else{const stream=createReadStream(path,{start,end});res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);}
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('cross-origin-resource-policy','same-origin');
  res.setHeader('x-content-type-options','nosniff');res.setHeader('referrer-policy','no-referrer');res.setHeader('x-frame-options','DENY');res.setHeader('permissions-policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('content-security-policy',`default-src 'self'; script-src 'self' 'sha256-${themeHash}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; media-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);
  try{
    if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host))throw new Problem(403,'Only the local studio host is accepted.');
    if(!['GET','POST','HEAD'].includes(req.method))throw new Problem(405,'Unsupported request method.');
    let u,p;
    try{u=new URL(req.url,'http://'+host+':'+port);p=decodeURIComponent(u.pathname);}catch{throw new Problem(400,'This link is invalid.');}
    if(/[\x00-\x1F\\:]/.test(p))throw new Problem(400,'This link is invalid.');
    if(req.method==='POST'){
      if(req.headers['sec-fetch-site']==='cross-site'||req.headers.origin&&!['http://127.0.0.1:'+port,'http://localhost:'+port].includes(req.headers.origin))throw new Problem(403,'Cross-origin writes are disabled.');
      if(p==='/api/preview'){const body=await jsonInput(req);return json(res,200,service.preview(body));}
      checkRate();
      if(p==='/api/investigate'){const body=await jsonInput(req);const j=service.start(body);return json(res,j.state==='running'?202:200,j);}
      const mintId=p.match(/^\/api\/frames\/([\w-]+)\/mint-proof$/);
      if(mintId){await jsonInput(req);const f=db.getFrame(mintId[1]);if(!f)throw new Problem(404,'Frame not found.');return json(res,200,await verifyMint(f,db));}
      if(p==='/api/radar/scan'){await jsonInput(req);scanPromise??=scan(db).finally(()=>{scanPromise=null;});return json(res,200,await scanPromise);}
      const exportId=p.match(/^\/api\/frames\/([\w-]+)\/export$/);if(exportId){const body=await jsonInput(req);const f=db.getFrame(exportId[1]);if(!f)throw new Problem(404,'Frame not found.');return json(res,200,await exportFrame(f,root,runtime,db,body?.format));}
      throw new Problem(404,'Unknown action.');
    }
    if(p==='/api/status'){
      const enabled=liveData(),allowances=limits();
      return json(res,200,{liveData:enabled,analysis:'Deterministic',market:hasPro()?'Analyst configured':allowances.public?'Public access configured':'Saved only',helius:hasHelius()?'Configured':'Saved only',allowances,usage:db.usage(),x:'Manual review only',grok:'Disabled',recorded:records.length});
    }
    if(p==='/api/featured')return json(res,200,records.map(summary));
    if(p==='/api/archive'){const q=Object.fromEntries(u.searchParams);return json(res,200,db.archive({q:String(q.q||'').slice(0,150),kind:q.kind||'',network:q.network||'',from:q.from||'',to:q.to||''}).map(summary));}
    if(p==='/api/radar')return json(res,200,{liveData:liveData(),archive:historicalSignals(records),scan:db.note('radar'),interval:setting('RADAR_INTERVAL_MINUTES',120,15,1440)});
    const fId=p.match(/^\/api\/frames\/([\w-]+)$/);
    if(fId){
      const f=db.getFrame(fId[1]);
      if(!f)throw new Problem(404,'This replay could not be found.');
      return json(res,200,{...f,liveData:liveData(),mintVerificationAvailable:hasHelius(),
        savedMintProof:savedMintProof(db.db,f),
        evidence:f.evidence.map(e=>captures.has(e.sha256)?{...e,capture:'/api/captures/'+e.sha256}:e)});
    }
    const capture=p.match(/^\/api\/captures\/([a-f0-9]{64})$/);if(capture&&captures.has(capture[1]))return file(req,res,captures.get(capture[1]));
    const frozenCase=p.match(/^\/api\/recorded\/([\w-]+)$/);if(frozenCase&&frozen.has(frozenCase[1]))return file(req,res,frozen.get(frozenCase[1]));
    const jId=p.match(/^\/api\/jobs\/([\w-]+)$/);if(jId){const j=service.job(jId[1]);if(!j)throw new Problem(404,'This investigation has expired. Submit the question again.');return json(res,200,j);}
    const exportFile=p.match(/^\/exports\/([a-f0-9]{64}\.(?:png|mp4))$/);if(exportFile)return file(req,res,join(runtime,'renders',exportFile[1]),'replay');
    if(p.startsWith('/api/'))throw new Problem(404,'Unknown API route.');
    if(p==='/')return sendHome(req,res);
    if(/^\/(?:archive|radar|method|investigate|frame\/[a-z0-9-]+)\/?$/.test(p))return file(req,res,join(publicDir,'index.html'));
    const path=resolve(publicDir,'.'+p);if(!path.startsWith(publicDir+sep)||p.includes('\\')||p.split('/').some(x=>x.startsWith('.')))throw new Problem(404,'File unavailable.');
    return file(req,res,path);
  }catch(e){if(!res.headersSent)json(res,e.status||500,{message:publicError(e),choices:e.choices||[]});else res.end();}
});
server.requestTimeout=30000;server.headersTimeout=10000;
server.listen(port,host,()=>console.log('Chainframe Studio  http://'+host+':'+port+'  ('+records.length+' recorded investigations)'));
if(liveData()&&process.env.RADAR_AUTOSCAN==='true')setInterval(()=>{if(!scanPromise)scanPromise=scan(db).catch(()=>{}).finally(()=>{scanPromise=null;});},setting('RADAR_INTERVAL_MINUTES',120,15,1440)*60000).unref();
