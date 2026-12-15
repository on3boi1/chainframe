import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const base=process.env.STUDIO_URL||'http://127.0.0.1:4318';
async function request(path,body){
  const res=await fetch(base+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const data=await res.json();
  if(!res.ok)throw new Error(data.message||'Studio request failed at '+path);
  return data;
}
async function investigate(body){
  let job=await request('/api/investigate',body);
  for(let i=0;job.state==='running'&&i<100;i++){
    await new Promise(resolve=>setTimeout(resolve,500));job=await request('/api/jobs/'+job.id);
  }
  assert.equal(job.state,'complete',job.message);
  return request('/api/frames/'+job.slug);
}

const now=Date.now(),recent={start:new Date(now-7*86400000).toISOString(),end:new Date(now-60000).toISOString()};
if(process.argv.includes('--market')){
  const market=await investigate({query:'near',kind:'market',fresh:true,timeZone:'UTC',window:recent});
  assert.equal(market.sourceMode,'Provider investigation');assert.equal(market.asset.coinId,'near');assert.ok(market.points.length>1);
  console.log(JSON.stringify({market:market.slug,observations:market.points.length,context:market.analysis.comparisons.length,fingerprint:market.analysis.fingerprint.length,evidence:market.evidence.length}));
}
if(process.argv.includes('--helius')){
  const status=await request('/api/status');
  assert.equal(status.helius,'Configured','Enter the Mainnet key in the local .env file before the live check.');
  const archived=JSON.parse(readFileSync(new URL('../data/wallet/fox-7637-settlement.json',import.meta.url),'utf8'));
  const settlement=archived.transactions[0];
  const window={start:'2023-01-11T00:00:00.000Z',end:'2023-01-11T23:59:59.999Z'};
  const wallet=await investigate({query:archived.asset.address,kind:'wallet',fresh:true,timeZone:'UTC',window});
  assert.ok(wallet.inventoryKnown,'Helius DAS inventory unavailable');assert.ok(wallet.historyKnown,'Helius date-bounded history unavailable');
  assert.ok(wallet.transactions.some(tx=>tx.signature===settlement.signature),'Historical settlement is outside the returned page');
  const receipt=await investigate({query:settlement.signature,kind:'transaction',fresh:true,timeZone:'UTC',window});
  assert.equal(receipt.transactions[0].signature,settlement.signature);assert.equal(receipt.transactions[0].slot,settlement.slot);assert.equal(receipt.transactions[0].succeeded,true);
  const unseenAddress=archived.receipt.nativeTransfers[0].toUserAccount;
  assert.notEqual(unseenAddress,archived.asset.address);
  const unseen=await investigate({query:unseenAddress,kind:'wallet',fresh:true,timeZone:'UTC',window});
  assert.ok(unseen.inventoryKnown&&unseen.historyKnown);
  assert.equal(unseen.asset.address,unseenAddress);assert.equal(unseen.sourceMode,'Provider investigation');
  const nfts=[...wallet.holdings,...unseen.holdings].filter(x=>!x.fungible);
  console.log(JSON.stringify({wallet:wallet.slug,indexedAssets:wallet.holdings.length,nftRecords:nfts.length,nftStandards:[...new Set(nfts.map(x=>x.standard))],history:wallet.transactions.length,verifiedReceipt:receipt.slug,unseenWallet:unseen.slug}));
  assert.ok(nfts.length,'The two live DAS pages contained no NFT holdings. Use an address with current NFT holdings to verify that display.');
}
