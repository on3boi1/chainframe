import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {wallet,transaction} from '../server/solana.mjs';

const archive=JSON.parse(readFileSync(new URL('../data/wallet/fox-7637-settlement.json',import.meta.url),'utf8'));
const address=archive.asset.address,signature=archive.transactions[0].signature;
const other=archive.receipt.nativeTransfers[0].toUserAccount;
const time='2023-01-11T13:54:01.000Z',eventTime=Date.parse(time)/1000,slot=171942732;
const pyusd='2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';
const window={start:'2023-01-11T13:54:00.250Z',end:'2023-01-11T13:55:00.250Z'};
const at='2026-12-09T11:00:00.000Z';
const row={slot,blockTime:eventTime,transaction:{signatures:[signature],message:{accountKeys:[address],instructions:[]}},meta:{err:null,fee:10000}};
const provider=data=>({data,at,digest:'fixture'});
const stage=()=>{};

test('DAS ownership uses a new read and history applies exact UTC boundaries',async()=>{
 const holdings=[
  {id:address,interface:'MplCoreAsset',ownership:{owner:address}},
  {id:other,interface:'V1_NFT',compression:{compressed:true},ownership:{owner:address}},
  {id:other,interface:'V1_NFT',compression:{compressed:true},ownership:{owner:address}},
  {id:'11111111111111111111111111111111',interface:'V1_NFT',ownership:{owner:other}},
  {id:pyusd,interface:'FungibleToken',ownership:{owner:address},token_info:{balance:2000000,decimals:6,symbol:'PYUSD',price_info:{total_price:900}}}
 ];
 const api={cg:async(path,params)=>{
  const data=path==='coins/list'?[{id:'paypal-usd',platforms:{solana:pyusd}}]:params.ids==='solana'?{solana:{usd:100}}:{'paypal-usd':{usd:1}};
  return {...provider(data),url:'https://api.coingecko.com/api/v3/'+path};
 },helius:async(method,params,cost,ttl)=>{
  if(method==='getAccountInfo'){assert.equal(ttl,0);return provider({value:{lamports:2e9,owner:'11111111111111111111111111111111'}});}
  if(method==='getAssetsByOwner'){assert.equal(ttl,0);return provider({items:holdings,nativeBalance:{price_per_sol:100}});}
  if(method==='getMultipleAccounts'){assert.deepEqual(params[0],[pyusd]);return provider({value:[{owner:'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'}]});}
  assert.equal(params[1].filters.blockTime.gte,eventTime);
  return provider({data:[row,row,{...row,blockTime:eventTime-1}],paginationToken:'1:1'});
 }};
 const f=await wallet({address,window},api,stage);
 assert.equal(f.inventoryAt,at);assert.equal(f.nativeUsd,200);
 assert.deepEqual(f.holdings.map(n=>n.standard),['Metaplex Core','Compressed NFT','Token-2022']);
 assert.equal(f.holdings.find(n=>n.mint===pyusd).usd,2);
 assert.equal(f.transactions.length,1);assert.ok(f.transactions[0].succeeded);
 assert.match(f.coverage.join(' '),/Older activity remains/);
});

test('independent finalized receipt must match the signature and carry a timestamp for a dated lookup',async()=>{
 const action={address:signature,explicit:true,window};
 const f=await transaction(action,{helius:async()=>provider(row)},stage);
 assert.equal(f.transactions[0].slot,slot);
 await assert.rejects(transaction(action,{helius:async()=>provider({...row,transaction:{signatures:[other]}})},stage),/did not match/);
 await assert.rejects(transaction(action,{helius:async()=>provider({...row,blockTime:null})},stage),/no block timestamp/);
});
