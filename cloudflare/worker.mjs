import {DurableObject} from 'cloudflare:workers';
import {createHash} from 'node:crypto';
import {engine,prepareRecord} from '../server/investigate.mjs';
import {summary} from '../server/analytics.mjs';
import {historicalSignals,scan} from '../server/radar.mjs';
import {hasHelius,hasPro,limits,liveData} from '../server/transport.mjs';
import {verifyMint} from '../server/token-proof.mjs';
import {Problem,publicError,setting} from '../server/common.mjs';
import {StudioStore,retentionDays} from './storage.mjs';

const json=(value,status=200)=>Response.json(value,{status,headers:{'cache-control':'private, no-store'}});
const fail=err=>json({message:publicError(err),choices:err instanceof Problem?err.choices:[]},err instanceof Problem?err.status:500);
const missing=()=>new Problem(404,'This report could not be found. Its link may have expired.');
const bundled=(env,path,method='GET')=>env.ASSETS.fetch(new Request('https://assets.invalid'+path,{method}));
const allowedPath=/^\/(?:archive|radar|method|investigate|frame\/[a-z0-9-]{2,128})\/?$/;
const ASSET=/^\/(?:(?:assets|editions)\/[\w.-]+|[\w-]+\.(?:css|js|mjs|ico|webmanifest))$/;
const RAW=/^\/api\/(?:captures\/[a-f0-9]{64}|recorded\/[a-z0-9-]{2,96})$/;
const HEADERS={
  'x-content-type-options':'nosniff','x-frame-options':'DENY',
  'referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin',
  'permissions-policy':'camera=(), microphone=(), geolocation=()'
};

async function input(req){
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw new Problem(415,'Send a JSON request.');
  if(Number(req.headers.get('content-length'))>4096)throw new Problem(413,'The request is too long.');
  const parts=[];let length=0;
  if(req.body)for await(const chunk of req.body){
    length+=chunk.byteLength;
    if(length>4096)throw new Problem(413,'The request is too long.');
    parts.push(chunk);
  }
  let body;
  try{body=JSON.parse(await new Blob(parts).text());}catch{throw new Problem(400,'Invalid JSON request.');}
  if(!body||typeof body!=='object'||Array.isArray(body))throw new Problem(400,'Send one request at a time.');
  return body;
}

function archive(rows,params){
  const term=(params.get('q')||'').toLowerCase().trim().slice(0,150),kind=params.get('kind'),network=params.get('network')?.toLowerCase();
  const from=params.get('from'),to=params.get('to');
  return rows.filter(f=>{
    if((kind&&kind!==f.kind)||(network&&network!==f.asset.network?.toLowerCase()))return false;
    if((from&&f.window.end<from)||(to&&f.window.start>to+'T23:59:59.999Z'))return false;
    return !term||[f.title,f.asset.name,f.asset.symbol,f.asset.address,f.asset.coinId,f.kind,f.category,f.asset.network,f.slug].filter(Boolean).join(' ').toLowerCase().includes(term);
  }).sort((a,b)=>b.window.end.localeCompare(a.window.end)).slice(0,60).map(summary);
}

export class ChainframeStudio extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.store=new StudioStore(ctx.storage);
    this.jobs=new Map();
    this.active=0;
  }
  async load(){
    const response=await bundled(this.env,'/api/curated.json');
    if(!response.ok)throw new Problem(503,'The archive could not be loaded. Please try again.');
    const rows=await response.json();
    this.publicFrames=new Map(rows.map(f=>[f.slug,f]));
    this.records=rows.filter(f=>f.sourceMode==='Recorded case');
    this.captures=new Set(rows.flatMap(f=>f.evidence.filter(e=>RAW.test(e.capture)).map(e=>e.sha256)));
  }
  async hydrate(){
    // Use complete raw baselines to reproduce custom-window measurements.
    const rows=await Promise.all(this.records.map(async f=>{
      const r=await bundled(this.env,'/api/recorded/'+f.slug+'.json');
      if(!r.ok)throw new Problem(503,'The original observations could not be loaded.');
      const record=prepareRecord(await r.json());
      if(record.digest!==f.digest)throw new Problem(503,'A saved data check failed. Choose another report.');
      return record;
    }));
    this.records=rows;
  }
  async fetch(req){
    try{
      if(!this.publicFrames){
        this.loading??=this.load().finally(()=>{this.loading=null;});
        await this.loading;
      }
      const u=new URL(req.url),p=u.pathname;
      const store=this.store.scope(req.headers.get('cf-connecting-ip')||'local',this.publicFrames);
      if(req.method==='POST'){
        const body=await input(req);
        store.throttle();
        if(p==='/api/preview')return json(engine(store,this.records).preview(body));
        if(p==='/api/investigate'){
          if(this.active>=4)throw new Problem(429,'Other reports are still being built. Please try again shortly.');
          const preview=engine(store,this.records).preview(body);
          if(preview.source==='Recorded observations'){
            this.hydrated??=this.hydrate().catch(err=>{this.hydrated=null;throw err;});
            await this.hydrated;
          }
          for(const [id,j] of this.jobs)if(Date.now()-j.started>900000)this.jobs.delete(id);
          const job=engine(store,this.records).start(body,(j,completion)=>{
            this.active++;
            this.jobs.set(j.id,j);
            this.ctx.waitUntil(completion.finally(()=>this.active--));
          });
          return json(job,job.state==='running'?202:200);
        }
        if(p==='/api/radar/scan'){
          this.scanning??=scan(store).finally(()=>{this.scanning=null;});
          return json(await this.scanning);
        }
        const action=p.match(/^\/api\/frames\/([a-z0-9-]{2,128})\/(mint-proof|export)$/);
        if(!action)throw new Problem(404,'Unknown action.');
        const f=store.getFrame(action[1]);if(!f)throw missing();
        if(action[2]==='mint-proof'){
          if(f.parentSlug)throw new Problem(422,'Open the original market report to check its token.');
          return json(await verifyMint(f,store));
        }
        if(body.format!==undefined&&(body.format!=='portfolio'||f.kind!=='wallet'||!f.inventoryKnown))throw new Problem(422,'Choose a saved wallet inventory to export a portfolio card.');
        if(this.publicFrames.has(f.slug)){
          const animated=f.kind==='wallet'&&!f.receipt?f.transactions.length>=2:f.points.length>2;
          const url='/editions/'+f.slug+(body.format?'-portfolio.png':animated?'.mp4':'.png');
          const r=await bundled(this.env,url,'HEAD');
          if(r.ok)return json({url,cached:true});
        }
        throw new Problem(501,'This report needs a browser-generated download.');
      }
      if(p==='/api/featured')return json(this.records.map(summary));
      if(p==='/api/archive')return json(archive([...this.publicFrames.values()],u.searchParams));
      if(p==='/api/radar')return json({liveData:liveData(),archive:historicalSignals(this.records),scan:store.note('radar')||null,interval:setting('RADAR_INTERVAL_MINUTES',120,15,1440)});
      const job=p.match(/^\/api\/jobs\/([a-f0-9-]{36})$/);
      if(job){
        const result=this.jobs.get(job[1]);
        if(!result||Date.now()-result.started>900000)throw new Problem(404,'This investigation has expired. Submit the question again.');
        return json(result);
      }
      const frame=p.match(/^\/api\/frames\/([a-z0-9-]{2,128})$/);
      if(frame){
        const f=store.getFrame(frame[1]);if(!f)throw missing();
        const saved=[...this.publicFrames.values()].filter(child=>child.parentSlug===f.slug&&child.asset.address===f.asset.address&&
          child.evidence.some(e=>e.kind==='verified'&&e.label==='Finalized receipt involving this mint')).sort((a,b)=>b.observedAt.localeCompare(a.observedAt))[0];
        return json({...f,hosted:true,unlisted:!this.publicFrames.has(f.slug),liveData:liveData(),mintVerificationAvailable:hasHelius(),
          savedMintProof:saved?.slug||null,evidence:f.evidence.map(e=>this.captures.has(e.sha256)?{...e,capture:'/api/captures/'+e.sha256}:e)});
      }
      throw new Problem(404,'Unknown API route.');
    }catch(err){return fail(err);}
  }
}

async function route(req,env){
  const u=new URL(req.url),p=u.pathname;
  if(!['GET','HEAD','POST'].includes(req.method))throw new Problem(405,'Unsupported request method.');
  if(req.method==='POST'){
    const origin=req.headers.get('origin');
    if((origin&&origin!==u.origin)||['cross-site','same-site'].includes(req.headers.get('sec-fetch-site')))throw new Problem(403,'This action must start on Chainframe.');
    if(!/^\/api\/(?:preview|investigate|radar\/scan|frames\/[a-z0-9-]{2,128}\/(?:export|mint-proof))$/.test(p))throw new Problem(404,'Unknown action.');
  }else{
    if(p==='/api/status')return json({hosted:true,retentionDays,liveData:liveData(),market:hasPro()?'CoinGecko API configured':liveData()&&limits().public?'Public access configured':'Saved only',helius:hasHelius()?'Configured':'Saved only',allowances:limits(),analysis:'Deterministic',x:'Disabled',grok:'Disabled'});
    if(RAW.test(p))return bundled(env,p+'.json');
    if(ASSET.test(p))return env.ASSETS.fetch(req);
    if(p==='/'||allowedPath.test(p)){
      const r=await bundled(env,p==='/'?'/index.html':'/shell.html');
      if(!r.ok)throw new Problem(503,'Chainframe is temporarily unavailable.');
      const html=await r.text();
      const hashes=[...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map(([,s])=>"'sha256-"+createHash('sha256').update(s.replace(/\r\n?/g,'\n')).digest('base64')+"'");
      const csp="default-src 'self'; script-src 'self' "+hashes.join(' ')+"; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
      return new Response(html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','content-security-policy':csp}});
    }
    if(!/^\/api\/(?:featured|archive|radar|jobs\/[a-f0-9-]{36}|frames\/[a-z0-9-]{2,128})$/.test(p))throw new Problem(404,'This page could not be found.');
  }
  return env.STUDIO.get(env.STUDIO.idFromName('global')).fetch(req);
}

export default {
  async fetch(req,env){
    let r;
    try{r=await route(req,env);}catch(err){r=fail(err);}
    const headers=new Headers(r.headers);
    for(const [name,value] of Object.entries(HEADERS))headers.set(name,value);
    if(/^\/(?:api\/|frame\/report-|investigate)/.test(new URL(req.url).pathname))headers.set('x-robots-tag','noindex, nofollow, noarchive');
    return new Response(req.method==='HEAD'?null:r.body,{status:r.status,headers});
  }
};
