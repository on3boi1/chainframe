import {Buffer} from 'node:buffer';
import {hash,Problem,setting} from './common.mjs';
let readLocal=()=>({});
export function setLocalConfigReader(reader){readLocal=reader;}
// A populated .env is not consent to use a provider. Every outbound route,
// including anonymous requests and the background scanner, shares this gate.
export const liveData=()=>process.env.CHAINFRAME_LIVE_DATA==='true';
export const pausedMessage='Live lookups are off in this preview. Open a saved replay or choose dates within its recorded range.';
export function requireLive(){if(!liveData())throw new Problem(503,pausedMessage);}
function heliusConfig(){
  if(!liveData())return {key:'',cap:0};
  const local=readLocal();
  const key=(local.HELIUS_API_KEY??process.env.HELIUS_API_KEY??'').trim();
  const cap=Number(local.HELIUS_CREDITS_PER_DAY??process.env.HELIUS_CREDITS_PER_DAY??0);
  return {key,cap:Number.isInteger(cap)?Math.min(100000,Math.max(0,cap)):0};
}
const inFlight=new Map();let active=0;const waiters=[];
async function slot(fn){if(active>=3)await new Promise(resolve=>waiters.push(resolve));else active++;try{return await fn();}finally{const next=waiters.shift();if(next)next();else active--;}}
function allowance(provider){
  if(!liveData())return 0;
  switch(provider){
    case 'public':return setting('PUBLIC_CALLS_PER_DAY',48,0,10000);
    case 'coingecko':return setting('COINGECKO_CALLS_PER_DAY',0,0,10000);
    case 'context':return setting('CONTEXT_CALLS_PER_DAY',12,0,1000);
    case 'helius':return heliusConfig().cap;
    default:return 0;
  }
}
export const limits=()=>Object.fromEntries(Object.keys(providerHosts).map(name=>[name,allowance(name)]));
export const hasPro=()=>Boolean(liveData()&&process.env.COINGECKO_PRO_API_KEY?.trim()&&setting('COINGECKO_CALLS_PER_DAY',0,0,10000));
export function hasHelius(){const {key,cap}=heliusConfig();return Boolean(key&&cap);}
const providerHosts={coingecko:'pro-api.coingecko.com',public:'api.coingecko.com',helius:'mainnet.helius-rpc.com',context:'sdk-proxy-v2.sns.id'};
export function unavailableReason(action){
  if(!liveData())return pausedMessage;
  if(['wallet','transaction'].includes(action.kind)){
    if(!hasHelius())return 'Solana lookups are unavailable. Open a saved wallet or transaction instead.';
    if(action.sns&&!allowance('context'))return 'Name lookup is off. Use a public Solana address instead.';
  }else if(!hasPro()&&!allowance('public'))return 'Market lookups are off. Open a saved replay instead.';
  else if(action.kind==='nft'&&action.explicit&&!hasPro())return 'Historical collection prices need additional access. Choose a saved collection and dates within its recorded range.';
  return null;
}
export function client(store){
  let jobRequests=0;
  const paused=new Map();
  async function request({url,provider,headers={},body=null,ttl=600000,cost=1,tag=''}) {
    requireLive();
    const u=new URL(url);
    if(u.protocol!=='https:'||u.port||u.username||u.password||providerHosts[provider]!==u.hostname)throw new Problem(400,'Unsupported data provider.');
    const clean=new URL(u);clean.searchParams.delete('api-key');
    const cacheKey=hash([provider,clean.href,body,tag]);
    const hit=ttl>0&&store.cached(cacheKey);if(hit)return hit;
    if(inFlight.has(cacheKey))return inFlight.get(cacheKey);
    const promise=slot(async()=>{
      for(let attempt=0;attempt<2;attempt++){
        requireLive();
        if(paused.has(provider))throw paused.get(provider);
        if(++jobRequests>12)throw new Problem(429,'The per-investigation request budget was reached.');
        store.spend(provider,cost,allowance(provider));
        try{
          // Reject redirects via the !res.ok path. Workerd supports manual redirects.
          const res=await fetch(u,{method:body?'POST':'GET',redirect:store.edgeRuntime?'manual':'error',headers:{accept:'application/json',...(body?{'content-type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(9500)});
          if(res.status>=500&&attempt===0){await res.body?.cancel();await new Promise(r=>setTimeout(r,300));continue;}
          if(!res.ok){await res.body?.cancel();throw new Problem([404,429].includes(res.status)?res.status:503,({401:'This source needs a different access plan or key.',403:'This data is unavailable with the current access.',404:'The provider could not find this record.',429:'The data source is busy. Try later or open a saved replay.'})[res.status]||'The data source is temporarily unavailable.');}
          let bytes=0;const pieces=[];
          for await(const piece of res.body){bytes+=piece.length;if(bytes>5_000_000)throw new Problem(502,'The provider response exceeded the bounded investigation size.');pieces.push(piece);}
          let data;try{data=JSON.parse(Buffer.concat(pieces).toString('utf8'));}catch{throw new Problem(502,'The provider returned an unreadable response.');}
          if(!data||typeof data!=='object'||data.error)throw new Problem(502,'The data source could not complete this lookup.');
          if(provider==='helius'&&(data.jsonrpc!=='2.0'||data.id!==body.id||!Object.hasOwn(data,'result')))throw new Problem(502,'The data source returned an incomplete transaction response.');
          const result={data:provider==='helius'?data.result:data,at:new Date().toISOString(),digest:hash(data)};
          if(ttl>0){
            // A local disk error is not a reason to bill a second remote read.
            try{store.cache(cacheKey,result,ttl);}catch{throw new Problem(503,'This lookup could not be saved locally. Check the available disk space.');}
          }
          return result;
        }catch(err){
          if(err instanceof Problem){
            if(err.status===429)paused.set(provider,err);
            throw err;
          }
          if(attempt===1){
            const timedOut=err?.name==='TimeoutError'||err?.name==='AbortError';
            throw new Problem(503,timedOut?'The data source did not respond in time. Saved replays are still available.':'The provider connection failed. Try again or open a saved replay.');
          }
        }
      }
    });
    inFlight.set(cacheKey,promise);
    try{return await promise;}finally{inFlight.delete(cacheKey);}
  }
  const cg=async(path,params={},ttl)=>{
    requireLive();
    const pro=hasPro(),provider=pro?'coingecko':'public',base=pro?'https://pro-api.coingecko.com':'https://api.coingecko.com';
    const u=new URL('/api/v3/'+path,base);for(const [k,v] of Object.entries(params))if(v!==null&&v!==undefined)u.searchParams.set(k,String(v));
    const key=pro?process.env.COINGECKO_PRO_API_KEY:process.env.COINGECKO_DEMO_API_KEY;
    const resp=await request({url:u.href,provider,headers:key?{[pro?'x-cg-pro-api-key':'x-cg-demo-api-key']:key}:{},ttl});
    return {...resp,url:u.href};
  };
  const helius=async(method,params,cost=10,ttl=300000)=>{
    requireLive();
    const {key,cap}=heliusConfig();
    if(!key||!cap)throw new Problem(503,'Solana lookups are unavailable. Open a saved wallet or transaction instead.');
    return request({url:'https://mainnet.helius-rpc.com/?api-key='+encodeURIComponent(key),provider:'helius',cost,body:{jsonrpc:'2.0',id:'frame',method,params},ttl,tag:hash(key)});
  };
  return {cg,helius,request};
}
