import {DAY,iso,num,Problem,publicError} from './common.mjs';
import {hasPro} from './transport.mjs';
import {networks} from './resolve.mjs';

const ev=(label,r,detail)=>({label,kind:'observed',url:r.url,observedAt:r.at,sha256:r.digest,detail});
const sid=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,100}$/.test(s);
const sameAddress=(a,actual)=>typeof actual==='string'&&(a.network==='solana'?actual===a.address:actual.toLowerCase()===a.address.toLowerCase());
const short=s=>String(s??'').slice(0,120);
function chartPoints(r) {
  const vols=new Map((r.data.total_volumes||[]).map(x=>[x[0],num(x[1])]));
  return (r.data.prices||[]).filter(x=>Array.isArray(x)&&Number.isFinite(x[0])&&num(x[1])>0).map(([t,v])=>({t:iso(t),v:Number(v),volume:vols.get(t)??undefined}));
}
function windowParts(points,w){return {points:points.filter(p=>p.t>=w.start&&p.t<=w.end),baseline:points.filter(p=>p.t<w.start)};}
function requireData(p){if(!p.length)throw new Problem(404,'The source returned no observations in the requested UTC window. Try a different range or a recorded case.');}
async function nameId(a,api){
  if(a.known&&sid(a.asset))return {id:a.asset,name:null,symbol:null};
  const result=await api.cg('search',{query:a.asset},86400000);
  const m=(result.data.coins||[]).filter(c=>[c.id,c.symbol,c.name].some(v=>String(v).toLowerCase()===a.asset.toLowerCase()));
  if(m.length!==1)throw new Problem(422,m.length?'Several assets use that identifier. Select a CoinGecko ID.':'No exact CoinGecko asset match. Select a result or enter the exact ID.',(m.length?m:result.data.coins||[]).slice(0,6).map(c=>({label:c.name+' · '+c.id,query:c.id,kind:'market',coinId:c.id,days:a.days})));
  return m[0];
}
async function series(id,w,api){
  const seconds=t=>Math.floor(Date.parse(t)/1000),from=seconds(w.start),to=seconds(w.end);
  const span=to-from,band=span<=86400?86400:span<=90*86400?90*86400:Infinity;
  const previous=Math.min(span*2,28*86400,Math.max(0,band-span));
  const result=await api.cg('coins/'+id+'/market_chart/range',{vs_currency:'usd',from:from-previous,to});
  return {raw:result,...windowParts(chartPoints(result),w)};
}
export async function market(a,api,stage){
  stage('Resolving the asset and its network');
  let id,meta,contractResult;
  if(a.address){
    const platform=networks[a.network]?.[0];if(!platform)throw new Problem(422,'Choose a supported network for this contract.');
    try{contractResult=await api.cg('coins/'+platform+'/contract/'+encodeURIComponent(a.address),{},3600000);}
    catch(err){if(err.status===404)return tokenPool(a,api,stage);throw err;}
    meta=contractResult.data;id=meta.id;
    const actual=meta.platforms?.[platform]||meta.detail_platforms?.[platform]?.contract_address;
    if(!sameAddress(a,actual))throw new Problem(422,'CoinGecko did not confirm this contract on the selected network.');
  }else{const match=await nameId(a,api);id=match.id;meta=match;}
  if(!sid(id))throw new Problem(422,'The provider returned an unsupported asset identifier.');
  if(!meta.name){const rr=await api.cg('coins/'+id,{localization:false,tickers:false,market_data:false,community_data:false,developer_data:false,sparkline:false},86400000);meta=rr.data;contractResult=rr;}
  const nativeNet={solana:'Solana',bitcoin:'Bitcoin',ethereum:'Ethereum'};
  const network=a.network||nativeNet[id]||meta.asset_platform_id||'Multi-chain';
  const symbol=short(meta.symbol||id).toUpperCase(),name=short(meta.name||id);
  const categories=(meta.categories||[]).filter(x=>typeof x==='string');
  const category=/stablecoin/i.test(categories.join(' '))?'Stablecoin':/real.world|tokenized/i.test(categories.join(' '))?'Tokenised asset':/meme/i.test(categories.join(' '))?'Memecoin':'Token market';
  stage('Reading historical market observations');
  if(a.explicit&&meta.genesis_date&&Date.parse(a.window.end)<Date.parse(meta.genesis_date))throw new Problem(422,'The selected interval precedes the provider-reported launch date of '+meta.genesis_date+'.');
  const history=await series(id,a.window,api);requireData(history.points);
  const evidence=[ev(symbol+' market series',history.raw,'USD price and trailing 24-hour USD volume. The earlier interval supplies the statistical baseline.')];
  if(contractResult)evidence.push(ev('Asset identity',contractResult,'CoinGecko metadata binds this record to the provider ID and selected network where supplied.'));
  const comparisons=[],coverage=['Global market observations from CoinGecko. Rolling 24-hour volume overlaps across timestamps. A price change alone does not establish causation.'];
  const peer=a.peer||(String(network).toLowerCase()==='solana'&&id!=='solana'?'solana':id==='bitcoin'?'ethereum':'bitcoin');
  stage('Aligning the market benchmark');
  try{
    const bench=await series(peer,a.window,api);if(bench.points.length>1){comparisons.push({name:peer,symbol:peer,points:bench.points});evidence.push(ev('Benchmark · '+peer,bench.raw,'Aligned in UTC against the investigated series.'));}else coverage.push('The benchmark returned insufficient observations.');
  }catch(err){coverage.push('Benchmark unavailable. '+publicError(err));}
  return {kind:'market',category,title:name+' in the market record',subtitle:'A reconstruction of '+symbol+' market observations and the movement around them.',asset:{name,symbol,network,address:a.address||meta.platforms?.solana||null,coinId:id},...history,raw:undefined,window:a.window,observedAt:history.raw.at,unit:'USD',volumeDefinition:'Trailing 24-hour USD volume reported by CoinGecko.',source:'CoinGecko',chartUrl:'https://www.coingecko.com/en/coins/'+id,comparisons,evidence,coverage};
}
export async function tokenPool(a,api,stage){
  const n=networks[a.network]?.[1];if(!n)throw new Problem(422,'Choose a supported pool network.');
  stage('Discovering pools for this token');
  const list=await api.cg('onchain/networks/'+n+'/tokens/'+a.address+'/pools',{page:1});
  const options=(list.data?.data||[]).slice(0,5).filter(x=>x.attributes?.address).map(p=>({label:short(p.attributes.name)+' · '+p.attributes.address.slice(0,6),query:p.attributes.address,network:a.network,kind:'pool',days:a.days}));
  throw new Problem(422,options.length?'This token is available through individual pools. Choose the venue to reconstruct.':'No listed coin or supported pool was returned for this token.',options);
}
export function liquidityEvents(payload,window){
  const events=new Map();
  for(const row of payload?.data||[]){
    const attr=row.attributes||{},stamp=Date.parse(attr.block_timestamp),usd=num(attr.volume_in_usd);
    if(!row.id||row.type!=='liquidity_event'||!['add','remove'].includes(attr.kind)||!Number.isFinite(stamp)||usd===null||usd<=0)continue;
    const t=iso(stamp);if(t<window.start||t>window.end)continue;
    events.set(row.id,{t,kind:attr.kind,usd,signature:short(attr.tx_hash)});
  }
  return [...events.values()].sort((a,b)=>a.t.localeCompare(b.t));
}
export async function pool(a,api,stage){
  const n=networks[a.network]?.[1];if(!n||!a.address)throw new Problem(422,'A pool requires its network and exact contract address.');
  stage('Reading pool identity and liquidity');
  const root='onchain/networks/'+n+'/pools/'+a.address, meta=await api.cg(root);
  const att=meta.data?.data?.attributes;if(!sameAddress(a,att?.address))throw new Problem(404,'No pool matched this address.');
  const hrs=(Date.parse(a.window.end)-Date.parse(a.window.start))/3600000, period=hrs<=8?'minute':hrs<=24*30?'hour':'day';
  stage('Reading venue-specific OHLCV candles');
  const step=period==='minute'?60:period==='hour'?3600:86400;
  const r=await api.cg(root+'/ohlcv/'+period,{aggregate:1,limit:Math.min(1000,Math.ceil(hrs*3600/step)+30),before_timestamp:Math.floor(Date.parse(a.window.end)/1000),currency:'usd',token:'base'});
  const series=(r.data?.data?.attributes?.ohlcv_list||[]).map(([t,o,h,l,c,v])=>({t:iso((t+step)*1000),o,h,l,c,v:c,volume:v})).sort((a,b)=>a.t.localeCompare(b.t)),parts=windowParts(series,a.window);requireData(parts.points);
  const evidence=[ev('Pool candles',r,'GeckoTerminal via CoinGecko. Base-token USD OHLCV. Timestamps mark the end of each provider bar.'),ev('Pool identity and current reserve',meta,'The reserve is a point-in-time estimate at retrieval. It does not reconstruct deposits or withdrawals.')];
  const coverage=['Single venue and base asset. Historical changes in liquidity cannot be inferred from price candles.'];
  const dex=String(meta.data?.data?.relationships?.dex?.data?.id||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const flowSource=n==='solana'&&['pumpswap','meteoradammv2'].includes(dex)&&a.window.end>='2026-05-01';
  let flows=[];
  if(flowSource&&hasPro()){
    stage('Reading recorded liquidity additions and removals');
    try{
      const page=await api.cg(root+'/liquidity_events',{per_page:50});
      flows=liquidityEvents(page.data,a.window);
      const detail=flows.length+' priced additions or removals matched the selected window on one page of up to 50 provider events. '+(page.data.meta?.next_cursor?'Older pages were outside this request budget.':'The provider returned no further page.');
      evidence.push(ev('Pool liquidity events',page,detail));coverage.push(detail);
    }catch(err){coverage.push('Liquidity event records unavailable. '+publicError(err));}
  }else if(hasPro()){
    stage('Checking same-network pool discovery');
    try{const peers=await api.cg('onchain/pools/megafilter',{networks:n,page:1,sort:'h24_volume_usd_desc'});evidence.push(ev('Same-network discovery set',peers,'Returned '+(peers.data.data||[]).length+' pools. Discovery membership alone does not establish a comparable return.'));}
    catch(err){coverage.push('Advanced pool discovery unavailable. '+publicError(err));}
  }
  if(!flowSource||!hasPro())coverage.push('Priced deposit and withdrawal records require eligible Analyst access and a supported Solana venue and period.');
  return {kind:'pool',category:'Liquidity pool',title:short(att.name)+' pool replay',subtitle:'Venue-specific trades measured in completed candles.',asset:{name:short(att.name),symbol:short(att.name),network:a.network,address:a.address},...parts,window:a.window,observedAt:r.at,unit:'USD',source:'CoinGecko / GeckoTerminal',reserveUsd:num(att.reserve_in_usd),liquidityEvents:flows,chartUrl:'https://www.geckoterminal.com/'+n+'/pools/'+a.address,volumeDefinition:'Trading volume within each pool candle.',evidence,coverage};
}
export async function nft(a,api,stage){
  let id=a.asset.replace(/\s+/g,'-').toLowerCase(),m;
  stage('Resolving the collection');
  if(a.address){const n=networks[a.network]?.[0];m=await api.cg('nfts/'+n+'/contract/'+a.address);id=m.data.id;}
  else {if(!sid(id))throw new Problem(422,'Enter an exact collection ID, for example mad-lads.');m=await api.cg('nfts/'+id);}
  const d=m.data;
  if(!sid(id)||d?.id!==id||a.address&&!sameAddress(a,d.contract_address))throw new Problem(422,'This source could not confirm the requested collection.');
  const unit=String(d.native_currency_symbol||d.native_currency||'native').toUpperCase();
  const evidence=[ev('Collection market snapshot',m,'Collection-level floor is the lowest reported ask. Completed sale statistics are reported separately.')],coverage=['A collection floor is an observed asking price. Individual NFT valuations can differ.'];
  let points=[],at=m.at;
  if(hasPro()){
    stage('Reading collection floor history');
    try{const days=Math.min(366,Math.max(1,Math.ceil((Date.now()-Date.parse(a.window.start))/DAY)));
      const rr=await api.cg('nfts/'+id+'/market_chart',{days});points=(rr.data.floor_price_native||[]).map(([t,v])=>({t:iso(t),v})).filter(p=>p.t>=a.window.start&&p.t<=a.window.end);
      if(points.length){evidence.push(ev('Collection floor history',rr,'Native-unit collection floor observations.'));at=rr.at;}
    }catch(e){coverage.push(publicError(e));}
  }
  if(!points.length&&a.explicit)throw new Problem(422,'The configured CoinGecko access returned no collection floor history in this exact interval. Try a recorded collection window or another interval.');
  if(!points.length){const v=num(d.floor_price?.native_currency);if(v===null)throw new Problem(404,'The collection has no quotable floor in the available response.');points=[{t:m.at,v}];coverage.push('Only a current snapshot is available. The requested historical window could not be reconstructed.');}
  return {kind:'nft',category:'NFT collection',title:short(d.name)+' · collection floor',subtitle:points.length===1?(a.explicit?'One observed collection floor in the selected interval.':'Latest available collection snapshot.'):'A history of the lowest observed collection asks.',asset:{name:short(d.name),symbol:short(d.symbol||d.name),network:short(d.asset_platform_id||a.network),address:d.contract_address||null},unit,points,window:points.length===1&&!a.explicit?{start:m.at,end:m.at}:a.window,observedAt:at,source:'CoinGecko',chartUrl:'https://www.coingecko.com/en/nft/'+id,sales:{count24h:num(d.one_day_sales),average24h:num(d.one_day_average_sale_price?.native_currency),at:m.at},evidence,coverage};
}
export async function sector(a,api,stage){
  if(a.explicit)throw new Problem(422,'This category endpoint supplies current snapshots. Historical sector windows are unavailable with this adapter.');
  stage('Reading the category index');
  const rr=await api.cg('coins/categories'),query=a.asset.toLowerCase(),hits=rr.data.filter(row=>[row.name,row.id].some(v=>String(v).toLowerCase()===query));
  if(hits.length!==1)throw new Problem(422,'Choose an exact CoinGecko category ID.',rr.data.filter(x=>x.name.toLowerCase().includes(query)).slice(0,6).map(c=>({label:c.name,query:c.id,kind:'sector'})));
  const d=hits[0],value=num(d.market_cap);if(value===null)throw new Problem(404,'The category has no reported market capitalization.');
  const at=d.updated_at&&Number.isFinite(Date.parse(d.updated_at))?iso(d.updated_at):rr.at;
  return {kind:'sector',category:'Market sector',asset:{name:short(d.name),symbol:d.id,network:'Multi-chain'},title:short(d.name)+' · sector record',subtitle:'Aggregate capitalization at the provider observation.',unit:'USD',points:[{t:at,v:value}],window:{start:at,end:at},observedAt:rr.at,source:'CoinGecko',evidence:[ev('Category capitalization',rr,'CoinGecko aggregated category market capitalization.')],coverage:['Snapshot only. Category membership and constituent weights may change.']};
}
