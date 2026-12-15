import {analyze,cleanPoints} from './analytics.mjs';
import {client,unavailableReason} from './transport.mjs';
import {HOUR,hash,iso,nowIso,Problem,setting} from './common.mjs';

export function historicalSignals(records){
  return records.filter(f=>['market','nft'].includes(f.kind)).flatMap(f=>{
    const p=f.analysis.fingerprint.find(x=>x.label==='Historical percentile'),shock=f.analysis.fingerprint.find(x=>x.label==='Price shock');
    if(!p||!shock||p.value<95)return [];
    return [{id:f.slug,title:f.asset.name,slug:f.slug,kind:f.kind,t:shock.time,value:shock.value,percentile:p.value,source:f.source,mode:'Archive',description:'Largest comparable interval in this recorded window.'}];
  });
}
export async function scan(store){
  const reason=unavailableReason({kind:'market'});
  if(reason)throw new Problem(503,reason);
  const interval=setting('RADAR_INTERVAL_MINUTES',120,15,1440)*60000,last=store.note('radar');
  if(last&&Date.now()-Date.parse(last.at)<interval)return last;
  store.spend('radar',1,setting('RADAR_SCANS_PER_DAY',3,0,24));
  const assets=[...new Set(String(process.env.RADAR_ASSETS||'nosana,solana,render-token').split(',').map(s=>s.trim()).filter(s=>/^[a-z0-9-]{2,55}$/.test(s)))].slice(0,4);
  const api=client(store),end=Math.floor(Date.now()/HOUR)*HOUR,at=nowIso(),candidates=[],issues=[];
  for(const id of assets){try{
    const r=await api.cg('coins/'+id+'/market_chart/range',{vs_currency:'usd',from:Math.floor((end-7*24*HOUR)/1000),to:end/1000});
    const p=cleanPoints((r.data.prices||[]).map(([t,v])=>({t:iso(t),v})));
    if(p.length<26||end-Date.parse(p.at(-1).t)>3*HOUR){issues.push(id+': insufficient recent baseline.');continue;}
    const analysis=analyze({kind:'market',points:p.slice(-3),unit:'USD'},p.slice(0,-3));
    const rank=analysis.fingerprint.find(x=>x.label==='Historical percentile'),shock=analysis.fingerprint.find(x=>x.label==='Price shock');
    if(rank?.value>=95&&shock)candidates.push({id:hash([id,shock.time]).slice(0,16),title:id,kind:'market',t:shock.time,value:shock.value,percentile:rank.value,source:'CoinGecko',mode:'Provider scan',query:id,description:'Largest of the last two comparable intervals ranked against preceding observations.'});
  }catch(e){issues.push(id+': '+(e instanceof Problem?e.message:'Provider failure.'));}}
  const out={at,assets,candidates,issues};store.putNote('radar',out);return out;
}
