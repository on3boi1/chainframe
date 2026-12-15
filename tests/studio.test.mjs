import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {ROOT,addressBytes,safeUrl} from '../server/common.mjs';
import {loadRecords} from '../server/engine.mjs';
import {analyze,compare,cleanPoints} from '../server/analytics.mjs';
import {plan} from '../server/resolve.mjs';
import {classify,dasAsset,receipt} from '../server/solana.mjs';
import {corroboratedReceipt} from '../server/token-proof.mjs';
import {openStore} from '../server/store.mjs';
import {enqueueReview,decideReview,optOut} from '../server/social.mjs';
import {historicalSignals} from '../server/radar.mjs';

const root=fileURLToPath(ROOT),read=path=>JSON.parse(readFileSync(join(root,path),'utf8'));
const records=loadRecords(join(root,'data')),nos=records.find(f=>f.slug==='nosana-market'),fox=records.find(f=>f.kind==='wallet'),nft=records.find(f=>f.kind==='nft');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const close=(a,b)=>assert.ok(Math.abs(a-b)<.00001,[a,b].join(' vs '));
test('source bytes match the archive manifest and the issuer mint',()=>{
  const manifest=read('data/market/sources/manifest.json');
  for(const [k,row] of Object.entries(manifest))if(row.sha256)assert.equal(digest(readFileSync(join(root,'data/market/sources',k+'.json'))),row.sha256);
  assert.equal(read('data/market/sources/nosana-id.json').platforms.solana,nos.asset.address);
  assert.equal(addressBytes(nos.asset.address),32);
});
test('the exact NOS mint and the ordinary Nosana request resolve to the frozen edition',()=>{
  for(const q of [nos.asset.address,'Replay Nosana','NOS',nos.title])assert.equal(plan({query:q},records).archive,nos.slug);
  assert.equal(plan({query:'Mad Lads'},records).archive,nft.slug);
  assert.equal(plan({query:fox.asset.address},records).archive,fox.slug);
  assert.equal(plan({query:'Nosana last 7 days'},records).archive,undefined);
  assert.equal(plan({query:'latest Nosana'},records).archive,undefined);
  assert.equal(plan({query:'Solana'},records).archive,undefined);
});
test('ambiguous addresses, network mismatches and malformed dates require clarification',()=>{
  assert.throws(()=>plan({query:nos.asset.address+' '+fox.asset.address},records),/multiple addresses/);
  assert.throws(()=>plan({query:nos.asset.address,network:'base'},records),/do not match/);
  assert.throws(()=>plan({query:'0x'+'a'.repeat(40)},records),/EVM network/);
  assert.throws(()=>plan({query:'Nosana 2026-02-31'},records),/calendar date/);
});
test('dated NOS market statistics can be reproduced from hourly prices',()=>{
  assert.equal(nos.points.length,169);assert.equal(nos.analysis.cadence,3600000);
  close(nos.analysis.metrics[0].value,-8.7983675);close(nos.analysis.drawdown.change,-28.4346952);
  assert.equal(nos.analysis.drawdown.peak.t,'2026-12-02T03:00:00.000Z');assert.equal(nos.analysis.drawdown.trough.t,'2026-12-05T16:00:00.000Z');
  assert.match(nos.analysis.fingerprint.find(f=>f.label==='Historical percentile').basis,/503 earlier/);
  close(nos.analysis.comparisons[0].peerReturn,-18.3674181);close(nos.analysis.comparisons[1].peerReturn,-17.5438427);
  assert.equal(nos.analysis.comparisons[0].pairs,169);assert.equal(nos.analysis.comparisons[1].pairs,169);
  assert.equal(nos.evidence.some(e=>e.kind==='verified'),false);
  assert.ok(historicalSignals(records).some(f=>f.slug===nos.slug));
});
test('NFT floor, venue candle and buyer settlement keep their own units',()=>{
  assert.equal(nft.points.length,118);assert.equal(nft.unit,'SOL');assert.equal(nft.points[0].v,7.1);assert.equal(nft.points.at(-1).v,9.0803);assert.ok(nft.points.some(p=>p.volume24h>0));
  assert.equal(fox.transactions.length,1);assert.equal(fox.receipt.nativeTransfers.length,5);assert.equal(fox.receipt.grossLamports,72000000000);
  assert.equal(fox.receipt.buyerNativeChangeLamports,-72938049280);assert.equal(fox.receipt.feeLamports,10000);
  const candles=records.find(f=>f.slug==='solana-ftx').points;assert.equal(candles.length,41);assert.ok(candles.every(p=>p.h>=p.o&&p.h>=p.c&&p.l<=p.o&&p.l<=p.c&&p.volumeBase>=0));
});
test('series alignment excludes missing peers and invalid samples',()=>{
  const t='2025-01-01T00:00:00Z',u='2025-01-01T01:00:00Z';const p=cleanPoints([{t:u,v:11},{t,v:10},{t:'bad',v:9},{t,v:null}]);
  assert.equal(p.length,2);assert.equal(compare(p,[{t:'2025-01-05T00:00:00Z',v:1},{t:'2025-01-05T01:00:00Z',v:2}]),null);
  const a=analyze({kind:'market',points:p,unit:'USD'});assert.ok(!a.fingerprint.some(x=>x.label==='Historical percentile'));
});
test('DAS asset interfaces and parsed account types stay distinct',()=>{
  const tok='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
  assert.equal(classify({owner:tok,data:{parsed:{type:'mint'}}}),'mint');assert.equal(classify({executable:true}),'program');
  assert.equal(dasAsset({id:'a',interface:'MplCoreAsset'}).standard,'Metaplex Core');
  assert.equal(dasAsset({id:'a',interface:'V1_NFT',compression:{compressed:true}}).standard,'Compressed NFT');
  assert.equal(dasAsset({id:'a',interface:'FungibleToken',token_info:{balance:'1234',decimals:2}}).amount,12.34);
});
test('only finalized-query rows with a successful result, matching mint and date can count as corroboration',()=>{
  const time=Date.parse(nos.points[1].t)/1000, sig=fox.transactions[0].signature;
  const row={slot:12,blockTime:time,meta:{err:null,postTokenBalances:[{mint:nos.asset.address}]},transaction:{signatures:[sig]}};
  assert.equal(corroboratedReceipt(row,nos.asset.address,nos.window).kind,'verified');
  assert.equal(corroboratedReceipt({...row,blockTime:time-4000000},nos.asset.address,nos.window),null);
  assert.equal(corroboratedReceipt({...row,meta:{...row.meta,err:{}}},nos.asset.address,nos.window),null);
  assert.equal(corroboratedReceipt(row,fox.asset.address,nos.window),null);
  assert.equal(receipt({meta:{err:{},fee:5000}},sig,'').kind,'Failed transaction');
});
test('evidence links exclude secrets and unsafe schemes',()=>{
  assert.equal(safeUrl('https://example.com/?api-key=bogus'),null);assert.equal(safeUrl('javascript:void(0)'),null);assert.equal(safeUrl('https://example.com/x'),'https://example.com/x');
});
test('successful Jupiter instructions and wallet transfer directions require matching receipt fields',()=>{
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let value=BigInt('0x'+digest('global:route').slice(0,16)),data='';
  while(value){data=alphabet[Number(value%58n)]+data;value/=58n;}
  const programId='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',owner=fox.asset.address;
  const tx={blockTime:1,slot:1,meta:{err:null,fee:5000,postTokenBalances:[{accountIndex:1,owner}]},transaction:{message:{accountKeys:[owner,'token-account'],instructions:[{programId,data},{program:'spl-token',parsed:{type:'transfer',info:{source:'elsewhere',destination:'token-account',amount:'2'}}}]}}};
  assert.equal(receipt(tx,'signature',owner).kind,'Jupiter v6 swap route');
  assert.equal(receipt(tx,'signature',owner).transfers[0].direction,'Incoming');
  tx.transaction.message.instructions[0].programId='different-program';
  assert.equal(receipt(tx,'signature',owner).kind,'Transfer activity');
  tx.meta.err={InstructionError:0};assert.deepEqual(receipt(tx,'signature',owner).transfers,[]);
});
test('immutable Frames, capped usage, review deduplication and opt-outs survive in SQLite',()=>{
  const dir=mkdtempSync(join(tmpdir(),'chainframe-test-')),store=openStore(dir);
  try{store.save(nos);store.save({...nos,title:'other'});assert.equal(store.getFrame(nos.slug).title,nos.title);
    store.spend('test',2,3);assert.throws(()=>store.spend('test',2,3),/allowance/);
    const input={id:'123',author_id:'456',text:'@chainframe8 '+nos.asset.address};
    assert.equal(enqueueReview(store,input,records).state,'review');assert.equal(enqueueReview(store,input,records).state,'review');assert.equal(store.db.prepare('SELECT count(*) n FROM reviews').get().n,1);
    assert.equal(decideReview(store.db,input.id,'approve'),'approved-draft');
    assert.equal(enqueueReview(store,{...input,id:'789',text:'explain this',parent:{text:nos.asset.address+' '+fox.asset.address}},records).state,'clarify');
    optOut(store.db,'456');assert.throws(()=>enqueueReview(store,{...input,id:'987'},records),/opted out/);
  }finally{store.db.close();rmSync(dir,{recursive:true,force:true});}
});
test('bundled media match the exact Frame digest and file checksum',()=>{
  const media=read('static/editions/manifest.json');
  for(const f of records){const edition=media[f.slug];assert.equal(edition.digest,f.digest);assert.equal(digest(readFileSync(join(root,'static','editions',edition.file))),edition.sha256);}
});
