import {addressBytes,Problem} from './common.mjs';
import {resolveWindow} from './time-window.mjs';

export const networks={solana:['solana','solana'],ethereum:['ethereum','eth'],base:['base','base'],arbitrum:['arbitrum-one','arbitrum'],polygon:['polygon-pos','polygon_pos'],bsc:['binance-smart-chain','bsc'],avalanche:['avalanche','avax']};
const aliases={bitcoin:'bitcoin',btc:'bitcoin',ethereum:'ethereum',eth:'ethereum',solana:'solana',sol:'solana',nosana:'nosana',nos:'nosana',render:'render-token',rndr:'render-token',bonk:'bonk',usdc:'usd-coin',usdt:'tether',jupiter:'jupiter-exchange-solana',jup:'jupiter-exchange-solana',doge:'dogecoin'};
const kinds=['auto','market','wallet','transaction','nft','pool','sector','tvl'];
const assetWords=s=>s.trim().replace(/^[$#]/,'').trim();
export function plan(input,records=[],now=Date.now()) {
  if(!input||typeof input.query!=='string')throw new Problem(400,'Enter an investigation question.');
  const query=input.query.trim();
  if(query.length<2||query.length>320||/[\x00-\x1f<>]/.test(query))throw new Problem(400,'Enter 2–320 characters of plain text.');
  let kind=input.kind||'auto',network=String(input.network||'').toLowerCase();
  if(!kinds.includes(kind)||(network&&!Object.hasOwn(networks,network)))throw new Problem(400,'Choose a supported investigation type and network.');
  const days=Number(input.days||7);if(![1,7,14,30,90,365].includes(days))throw new Problem(400,'Choose a supported window.');
  const exactRecord=records.find(f=>[f.slug.toLowerCase(),f.title.toLowerCase()].includes(query.toLowerCase()));
  const w=resolveWindow({...input,query:exactRecord?exactRecord.asset.name:query},now),q=w.clean.toLowerCase();const window={start:w.start,end:w.end};
  let ids=[...new Set(query.match(/\b(?:0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,88})\b/g)||[])];
  if(ids.length>1)throw new Problem(422,'This request contains multiple addresses. Submit the single address you want to investigate.');
  const archived=exactRecord;
  const reuse=!w.explicit&&!input.fresh&&!input.days&&!/\b(latest|current|today|live|now)\b/.test(q);
  if(archived&&reuse&&(kind==='auto'||kind===archived.kind)&&(!network||network===archived.asset.network.toLowerCase()))return {archive:archived.slug};
  const ftx=/\bftx\b/.test(q)&&/collapse|chapter 11|bankrupt/.test(q)&&!ids.length&&['auto','market'].includes(kind)&&(!network||network==='solana');
  if(ftx&&reuse&&!/\b(btc|bitcoin|eth|ethereum|nos|nosana)\b/.test(q))return {archive:'solana-ftx'};
  const sns=query.match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:sol|sns)\b/i)?.[0]?.toLowerCase();
  if(sns&&ids.length)throw new Problem(422,'Choose either the domain name or the address for this investigation.');
  const addr=ids[0];const evm=addr?.startsWith('0x');const length=addr&&!evm?addressBytes(addr):0;
  if(addr&&!evm&&![32,64].includes(length))throw new Problem(422,'This value is not a 32-byte Solana address or a 64-byte signature.');
  if(kind==='auto'){
    if(sns||/\bwallet\b|\bportfolio\b|\bholding[s]?\b/.test(q))kind='wallet';
    else if(length===64||/\btransaction\b|\bsignature\b/.test(q))kind='transaction';
    else if(/liquidity pool|\bpool\b/.test(q))kind='pool';
    else if(/\btvl\b|total value locked/.test(q))kind='tvl';
    else if(/\bnfts?\b|collection|mad lads|cryptopunks|bored ape/.test(q))kind='nft';
    else if(/\bsector\b|\bcategory\b/.test(q))kind='sector';
    else if(addr&&!evm&&!/\btoken\b|\bcontract\b|\bmint\b/.test(q)){
      const listed=records.find(f=>f.asset.address===addr);
      if(listed)kind=listed.kind;else throw new Problem(422,'Which public record should this address open?', ['wallet','market','pool'].map(k=>({label:{wallet:'Solana wallet',market:'Token mint',pool:'Liquidity pool'}[k],query,kind:k,network:'solana',days})));
    }else kind='market';
  }
  if(evm&&!network)throw new Problem(422,'Choose the EVM network. The same address can exist on several chains.',Object.keys(networks).filter(n=>n!=='solana').map(n=>({label:n,kind,query,network:n,days})));
  if((addr&&((evm&&network==='solana')||(!evm&&network&&network!=='solana')))||(sns&&network&&network!=='solana'))throw new Problem(422,'The address format and selected network do not match.');
  if((kind==='transaction'&&length!==64)||(kind==='wallet'&&!sns&&length!==32))throw new Problem(422,kind==='transaction'?'Enter one complete Solana transaction signature.':'Enter a public Solana wallet address or an SNS name.');
  if(kind==='pool'&&!addr)throw new Problem(422,'Enter a pool contract address and its network.');
  if(kind==='market'&&length===64)throw new Problem(422,'A transaction signature belongs in a transaction investigation.');
  if(reuse&&addr){
    const exact=records.find(f=>f.asset.address===addr&&f.kind===kind);if(exact)return {archive:exact.slug};
  }
  if(/\blaunch\b/.test(q)&&!w.explicit)throw new Problem(422,'Include the launch date or a historical date range so the replay can use the right observations.');
  const clean=assetWords(q.replace(/\b(yesterday|today|this week|the last|last month|over the|over|during|what happened to|what happened|why did|compare|replay|investigate|explain|show me|tell me about|what is|the price of|the launch of|the launch|the past|contract address|on-chain|onchain|collection|sector|category|protocol|the tvl of|tvl of|tvl|between|from|until)\b/g,' ').replace(/\bon (solana|ethereum|base|polygon|arbitrum)\b/g,' ').replace(/[?!,.]/g,' ').replace(/\s+/g,' ').trim());
  const known=Object.keys(aliases).filter(a=>new RegExp('(^|[^a-z0-9])'+a+'([^a-z0-9]|$)').test(clean));
  known.sort((a,b)=>clean.indexOf(a)-clean.indexOf(b));
  const coins=[...new Set(known.map(a=>aliases[a]))];
  if(coins.length>2 || coins.length===2&&!/\bcompare\b|\bversus\b|\bvs\.?\b/.test(q))throw new Problem(422,'Choose one asset, or explicitly ask to compare two assets.');
  const asset=addr||sns||((kind==='market'&&coins[0])||(ftx&&'solana')||clean.replace(/^nft\s+/,'').trim());
  if(reuse&&!addr&&!sns&&coins.length<2){
    const record=records.find(f=>f.kind===kind&&f.category!=='Historical event'&&(!network||network===f.asset.network.toLowerCase())&&[f.asset.coinId,f.asset.nftId,f.asset.name].filter(Boolean).some(v=>v.toLowerCase()===asset));
    if(record)return {archive:record.slug};
  }
  if(!asset||(!addr&&!sns&&asset.length>90))throw new Problem(422,'Enter an asset name, exact CoinGecko ID, or public address.');
  return {kind,asset,address:addr||null,sns:sns||null,network:network||(addr&&!evm||kind==='wallet'||kind==='transaction'?'solana':''),window,days,peer:coins[1]||null,known:kind==='market'&&coins.length>0,explicit:w.explicit,timeZone:w.zone,timeNote:w.note,cleanQuery:w.clean,fresh:Boolean(input.fresh)};
}
