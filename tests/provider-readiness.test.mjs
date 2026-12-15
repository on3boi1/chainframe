// All HTTP responses in this suite are fixtures. No .env file, provider
// credentials, /api/status from a running studio or external requests required.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {ROOT} from '../server/common.mjs';
import {client,hasHelius,hasPro,limits,liveData} from '../server/transport.mjs';
import {engine,loadRecords} from '../server/engine.mjs';
import {scan} from '../server/radar.mjs';
import {verifyMint} from '../server/token-proof.mjs';
import {rendererEnvironment} from '../server/render.mjs';
import {plan} from '../server/resolve.mjs';
import {nft,pool} from '../server/market.mjs';
import {transaction,wallet} from '../server/solana.mjs';
import {DatabaseSync} from 'node:sqlite';
import {savedMintProof} from '../server/store.mjs';

const records=loadRecords(fileURLToPath(new URL('data/',ROOT)));
const nos=records.find(f=>f.slug==='nosana-market');

test('saved mint link selects only the latest matching child backed by a verified receipt',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE frames (id TEXT, kind TEXT, network TEXT, body TEXT)');
  const add=(id,date,changes={})=>{
    const frame={parentSlug:nos.slug,asset:nos.asset,observedAt:date,
      evidence:[{kind:'verified',label:'Finalized receipt involving this mint'}],...changes};
    db.prepare('INSERT INTO frames VALUES(?,?,?,?)').run(id,'market','Solana',JSON.stringify(frame));
  };
  add('wrong-mint','2026-12-12',{asset:{address:nos.asset.address.toLowerCase()}});
  add('wrong-parent','2026-12-12',{parentSlug:'other-market'});
  add('account-only','2026-12-12',{evidence:[{kind:'verified',label:'Finalized SPL mint account'}]});
  add('not-verified','2026-12-12',{evidence:[{kind:'reported',label:'Finalized receipt involving this mint'}]});
  assert.equal(savedMintProof(db,nos),null);
  add('newer-proof','2026-12-10');
  add('older-proof','2026-12-09');
  assert.equal(savedMintProof(db,nos),'newer-proof');
  assert.equal(savedMintProof(db,{...nos,kind:'wallet'}),null);
});
function fakeStore(){
  const rows=new Map(records.map(f=>[f.slug,f])),cache=new Map(),usage=[];
  return {
    usage,spend:(...args)=>usage.push(args),cached:key=>cache.get(key),cache:(k,v)=>cache.set(k,v),
    seed:()=>{},save:f=>rows.set(f.slug,f),getFrame:key=>rows.get(key),resolve:()=>null,remember:()=>{}
  };
}
function fixtureTransport(t,handle){
  // Install the network stop before opting this isolated test into the adapter.
  const spy=t.mock.method(globalThis,'fetch',handle);
  const settings={CHAINFRAME_LIVE_DATA:'true',COINGECKO_CALLS_PER_DAY:'12',COINGECKO_PRO_API_KEY:'mock-only'};
  for(const [key,value] of Object.entries(settings)){
    const previous=process.env[key];
    t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
    process.env[key]=value;
  }
  return spy;
}

test('saved-only mode stops lookups before cache, request budgets, network and scan side effects',async t=>{
  // The process may have inherited opt-in settings. The preview must still win.
  const spy=fixtureTransport(t,async()=>{throw new Error('Unexpected fetch');});
  delete process.env.CHAINFRAME_LIVE_DATA;
  assert.equal(liveData(),false);
  process.env.CHAINFRAME_LIVE_DATA='false';
  assert.equal(hasHelius(),false);
  assert.equal(hasPro(),false);
  assert.ok(Object.values(limits()).every(v=>v===0));
  const store=fakeStore(),api=client(store),service=engine(store,records);
  store.cached=()=>assert.fail('Unexpected cache access');
  store.note=()=>assert.fail('Unexpected scan');
  for(const body of [{query:'Bitcoin now'},{query:'nosana',fresh:true},{query:'test.sol',kind:'wallet'}]){
    const p=service.preview(body);
    assert.equal(p.available,false);
    assert.equal(p.liveData,false);
    assert.ok(p.window.start<p.window.end);
    assert.throws(()=>service.start(body),{status:503,message:p.unavailableReason});
  }
  for(const call of [()=>api.cg('ping'),()=>api.helius('getAccountInfo',[]),
    ()=>api.request({url:'https://sdk-proxy-v2.sns.id/safe-resolve/test.sol',provider:'context'}),
    ()=>scan(store),()=>verifyMint(nos,store)])await assert.rejects(call,{status:503});
  assert.equal(spy.mock.callCount(),0);
  assert.deepEqual(store.usage,[]);
});

test('saved dates, market comparisons and exact local IDs keep their own source labels',async()=>{
  const store=fakeStore(),service=engine(store,records);
  for(const [query,parent,count] of [
    ['Mad Lads between November 1 2026 and November 30 2026 UTC','mad-lads-november-2026',118],
    ['SOL between November 7 2022 and November 12 2022 UTC','solana-ftx',24],
    ['Compare NOS and Render between December 3 2026 and December 6 2026 UTC','nosana-market',96]
  ]){
    const p=service.preview({query});
    assert.equal(p.available,true);
    assert.equal(p.source,'Recorded observations');
    const job=service.start({query:p.query,preset:'custom',window:p.window,timeZone:p.timeZone});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(job.state,'complete');
    const f=store.getFrame(job.slug);
    assert.equal(f.parentSlug,parent);
    assert.equal(f.points.length,count);
    assert.ok(f.points.every(row=>row.t>=p.window.start&&row.t<=p.window.end));
    if(parent==='nosana-market')assert.deepEqual(f.analysis.comparisons.map(c=>c.name),['Render']);
    assert.equal(service.preview({query:f.slug}).source,'Recorded observations');
    assert.equal(service.start({query:f.slug}).slug,f.slug);
  }
  assert.deepEqual(store.usage,[]);
  assert.throws(()=>plan({query:'NOS',network:'constructor'}),{status:400});
});

test('CoinGecko adapter fixture restricts credential host, shares a concurrent read and uses its cache',async t=>{
  const spy=fixtureTransport(t,async(url,options)=>{
    assert.equal(url.origin,'https://pro-api.coingecko.com');
    assert.equal(options.headers['x-cg-pro-api-key'],'mock-only');
    assert.equal(options.redirect,'error');
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({solana:{usd:1}});
  });
  const store=fakeStore(),api=client(store);
  const lookup=()=>api.cg('simple/price',{ids:'solana',vs_currencies:'usd'});
  const [a,b]=await Promise.all([lookup(),lookup()]);
  assert.deepEqual(a,b);assert.deepEqual(a,await lookup());
  assert.equal(a.data.solana.usd,1);
  assert.ok(!JSON.stringify(a).includes('mock-only'));
  for(const url of ['https://api.coingecko.com','https://pro-api.coingecko.com:8100','http://pro-api.coingecko.com','https://example.com']){
    await assert.rejects(api.request({url,provider:'coingecko'}),{status:400});
  }
  assert.equal(spy.mock.callCount(),1);
  assert.deepEqual(store.usage,[['coingecko',1,12]]);
});

test('failed and malformed response fixtures are sanitized, uncached and retried only within bounds',async t=>{
  const responses=[
    new Response('private-data',{status:429}),new Response('private-data',{status:403}),
    new Response('private-data',{status:401}),new Response('not-json'),Response.json({error:'private-data'}),
    new Response('private-data',{status:502}),Response.json({ok:true})
  ];
  const spy=fixtureTransport(t,async()=>{
    if(responses.length)return responses.shift();
    throw new DOMException('private-data','TimeoutError');
  });
  const store=fakeStore(),limited=client(store),api=client(store);
  await assert.rejects(limited.cg('fixture'),{status:429});
  await assert.rejects(limited.cg('other'),{status:429});
  assert.equal(spy.mock.callCount(),1);
  for(const status of [503,503,502,502]){
    await assert.rejects(api.cg('fixture'),error=>error.status===status&&!error.message.includes('private-data'));
  }
  assert.equal((await api.cg('fixture')).data.ok,true);
  await assert.rejects(api.cg('timeout'),error=>error.status===503&&!error.message.includes('private-data'));
  assert.equal(spy.mock.callCount(),9);
  assert.equal(store.usage.length,9);
});

test('provider fixtures with a different address or incomplete transaction never become evidence',async()=>{
  const owner=records.find(f=>f.kind==='wallet'),signature=owner.transactions[0].signature;
  const stage=()=>{},address=owner.asset.address,window=owner.window;
  const wrong=nos.asset.address,action={address,asset:address,network:'solana',window};
  const cg=async()=>({data:{id:'fixture',contract_address:wrong,data:{attributes:{address:wrong}}}});
  await assert.rejects(nft(action,{cg},stage),{status:422});
  await assert.rejects(pool(action,{cg},stage),{status:404});
  const row={slot:33,blockTime:Date.parse(window.start)/1000,transaction:{signatures:[signature],message:{accountKeys:[wrong]}},meta:{}};
  await assert.rejects(transaction({address:signature},{helius:async()=>({data:row})},stage),{status:502});
  row.meta.err=null;
  const helius=async method=>{
    const data=method==='getAccountInfo'?{value:{lamports:0,owner:'11111111111111111111111111111111'}}:method==='getAssetsByOwner'?{items:[]}:{data:[row]};
    return {data,at:window.start,digest:'fixture'};
  };
  const f=await wallet(action,{helius,cg},stage);
  assert.equal(f.transactions.length,0);
  assert.match(f.coverage.join(' '),/clear link/);
  assert.ok(!f.evidence.some(e=>e.url.includes(signature)));
});

test('a local cache error cannot trigger a second billable request',async t=>{
  const spy=fixtureTransport(t,async()=>Response.json({ok:true}));
  const store=fakeStore();
  store.cache=()=>{throw new Error('fixture storage failure');};
  await assert.rejects(client(store).cg('fixture'),{status:503});
  assert.equal(spy.mock.callCount(),1);
  assert.equal(store.usage.length,1);
});

test('media subprocesses receive local tools without the provider or social credentials',()=>{
  assert.deepEqual(rendererEnvironment({Path:'tools',SystemRoot:'os',TEMP:'temp',CHAINFRAME_FFMPEG:'ff',
    HELIUS_API_KEY:'fixture',COINGECKO_PRO_API_KEY:'fixture',X_BEARER_TOKEN:'fixture',XAI_API_KEY:'fixture'}),
  {Path:'tools',SystemRoot:'os',TEMP:'temp',CHAINFRAME_FFMPEG:'ff'});
});
