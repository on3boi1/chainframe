import {num, iso, safeUrl, hash, nowIso} from './common.mjs';
export const ANALYSIS_VERSION='1.1.0';
export function cleanPoints(input=[]) {
  const distinct=new Map();
  for(const row of input){
    const time=new Date(row.t).getTime(), value=num(row.v);
    if(!Number.isFinite(time)||value===null||value<0)continue;
    const point={t:iso(time),v:value};
    for(const k of ['o','h','l','c','volume','volume24h','volumeBase']){const v=num(row[k]);if(v!==null&&v>=0)point[k]=v;}
    distinct.set(time,point);
  }
  return [...distinct.values()].sort((a,b)=>a.t.localeCompare(b.t));
}
const median=a=>{const v=[...a].sort((x,y)=>x-y);return v.length?v.length%2?v[v.length>>1]:(v[v.length/2-1]+v[v.length/2])/2:null;};
export const pct=(a,b)=>a>0?(b/a-1)*100:null;
const sd=(n,unit='')=>n==null?'unavailable':new Intl.NumberFormat('en',{maximumFractionDigits:2}).format(n)+unit;
function intervals(series){return series.slice(1).map((p,i)=>Date.parse(p.t)-Date.parse(series[i].t));}
function returns(series,cadence) {
  return series.slice(1).flatMap((p,i)=>{
    const v=pct(series[i].v,p.v), gap=Date.parse(p.t)-Date.parse(series[i].t);
    return v!==null && (!cadence||Math.abs(gap/cadence-1)<=.3)?[{i:i+1,v}]:[];
  });
}
export function compare(asset,peer) {
  if(asset.length<2||peer.length<2)return null;
  const limit=Math.min(median(intervals(asset)),median(intervals(peer)))*.51;
  let j=0; const aligned=[];
  for(const p of asset){
    const t=Date.parse(p.t);
    while(j+1<peer.length && Math.abs(Date.parse(peer[j+1].t)-t)<Math.abs(Date.parse(peer[j].t)-t))j++;
    if(Math.abs(Date.parse(peer[j].t)-t)<=limit && (!aligned.length||aligned.at(-1).sourceTime!==peer[j].t)) aligned.push({t:p.t,v:peer[j].v,asset:p.v,sourceTime:peer[j].t});
  }
  if(aligned.length<2)return null;
  const first=aligned[0],last=aligned.at(-1),assetReturn=pct(first.asset,last.asset),peerReturn=pct(first.v,last.v);
  if(assetReturn===null||peerReturn===null)return null;
  return {points:aligned.map(({t,v})=>({t,v})),pairs:aligned.length,assetReturn,peerReturn,excess:assetReturn-peerReturn,start:first.t,end:last.t};
}
export function analyze(frame,prior=[]) {
  const p=frame.points, first=p[0],last=p.at(-1);
  if(!p.length)return {metrics:[],chapters:[],comparisons:[],fingerprint:[],cadence:null};
  const cadence=median(intervals(p)), changes=returns(p,cadence);
  const shock=changes.reduce((best,c)=>!best||Math.abs(c.v)>Math.abs(best.v)?c:best,null);
  const market=!['wallet','transaction'].includes(frame.kind);
  const result={cadence,metrics:[],chapters:[],comparisons:[],fingerprint:[],range:{low:Math.min(...p.map(q=>q.v)),high:Math.max(...p.map(q=>q.v))}};
  const ch=(i,title,caption)=>({index:i,t:p[i].t,title,caption});
  if(market){
    const change=p.length>1?pct(first.v,last.v):null;
    result.metrics=[{name:'Window change',value:change,unit:'%'},{name:frame.kind==='nft'?'Lowest observed floor':'Lowest observation',value:result.range.low,unit:frame.unit},{name:'Observations',value:p.length,unit:'count'}];
    result.chapters.push(ch(0,'The opening record','The first recorded '+(frame.kind==='nft'?'collection ask':'value')+' was '+sd(first.v)+' '+frame.unit+'.'));
    let peak=0,deepest=null;
    for(let i=1;i<p.length;i++){
      if(p[i].v>p[peak].v)peak=i;
      const decline=pct(p[peak].v,p[i].v);
      if(decline!==null&&decline<0&&(!deepest||decline<deepest.change))deepest={peak,trough:i,change:decline};
    }
    if(deepest){
      const {peak,trough,change}=deepest;
      result.drawdown={change,peak:p[peak],trough:p[trough]};
      const level=i=>new Intl.NumberFormat('en',{maximumSignificantDigits:5}).format(p[i].v)+' '+frame.unit;
      if(peak>0)result.chapters.push(ch(peak,'Before the decline','The largest observed drawdown started at '+level(peak)+'.'));
      result.chapters.push(ch(trough,'The drawdown low','The series reached '+level(trough)+', '+sd(Math.abs(change),'%')+' below its preceding peak.'));
      result.fingerprint.push({label:'Maximum drawdown',value:change,unit:'%',basis:'Largest peak-to-later-trough decline among the observed values. Peak '+p[peak].t+', trough '+p[trough].t+'. Intraperiod extremes can differ.',time:p[trough].t});
    }
    if(shock && p.length>2){
      result.chapters.push(ch(shock.i,'The sharpest interval','The largest comparable interval moved '+sd(shock.v,'%')+'. This measures the recorded change. Its cause needs separate evidence.'));
      result.fingerprint.push({label:'Price shock',value:Math.abs(shock.v),unit:'%',basis:'Largest absolute change between consecutive observations within 30% of the median sample interval.',time:p[shock.i].t});
      const pre=cleanPoints(prior).filter(row=>row.t<first.t);
      const baseline=returns(pre.length>=9?pre:p.slice(0,shock.i),cadence).map(x=>Math.abs(x.v));
      if(baseline.length>=8){
        const rank=100*baseline.filter(v=>v<=Math.abs(shock.v)).length/baseline.length;
        result.fingerprint.push({label:'Historical percentile',value:rank,unit:'%',basis:'Share of '+baseline.length+' earlier comparable absolute returns at or below the selected move. '+(pre.length>=9?'Baseline precedes the replay window.':'Baseline precedes the selected interval within this window.'),time:p[shock.i].t});
        const center=median(baseline),mad=median(baseline.map(v=>Math.abs(v-center)));
        if(mad>0)result.fingerprint.push({label:'Robust deviation',value:.67448975*(Math.abs(shock.v)-center)/mad,unit:'MAD z',basis:'0.67449 × (absolute return − baseline median) / median absolute deviation; '+baseline.length+' preceding returns.',time:p[shock.i].t});
      }
      const vol=p[shock.i].volume, earlier=(pre.length>=9?pre:p.slice(0,shock.i)).map(x=>x.volume).filter(x=>Number.isFinite(x)&&x>=0);
      if(Number.isFinite(vol)&&earlier.length>=8&&median(earlier)>0)result.fingerprint.push({label:'Volume multiple',value:vol/median(earlier),unit:'×',basis:'Volume at the selected observation divided by the median of '+earlier.length+' earlier observations in the same series. '+(frame.volumeDefinition||'Provider-reported volume.'),time:p[shock.i].t});
    }
    if(frame.category==='Stablecoin'&&frame.unit==='USD')result.fingerprint.push({label:'Largest $1 deviation',value:Math.max(...p.map(x=>Math.abs(x.v-1)*100)),unit:'%',basis:'Maximum observed absolute percentage distance from the $1 reference.'});
    for(const c of frame.comparisons||[]){const ar=compare(p,cleanPoints(c.points));if(ar)result.comparisons.push({name:c.name,...ar});}
    if(last!==first && !result.chapters.some(c=>c.index===p.length-1))result.chapters.push(ch(p.length-1,'The closing record','Across the available observations the '+(frame.kind==='nft'?'collection floor':'series')+' changed '+sd(change,'%')+'.'));
  }else{
    result.chapters.push(ch(0,'First recorded activity','The replay opens at the earliest transaction in this evidence set.'));
    if(p.length>1)result.chapters.push(ch(p.length-1,'Last recorded activity','This is the last transaction covered by the available records.'));
  }
  result.chapters.sort((a,b)=>a.index-b.index);
  return result;
}
export function compose(raw,{archived=false}={}) {
  const asset={...raw.asset},kind=raw.kind||'market',transactions=raw.transactions||[];
  let points=cleanPoints(raw.points||[]);
  if(!points.length && ['wallet','transaction'].includes(kind))points=cleanPoints(transactions.filter(x=>x.time).slice().sort((a,b)=>String(a.time).localeCompare(String(b.time))).map((x,i)=>({t:x.time,v:i+1})));
  const at=raw.observedAt||nowIso(), win=raw.window||{start:points[0]?.t||at,end:points.at(-1)?.t||at};
  const frame={...raw,asset,kind,points,window:{start:iso(win.start),end:iso(win.end)},observedAt:at,unit:raw.unit||(kind==='wallet'||kind==='transaction'?'events':'USD'),sourceMode:archived?'Recorded case':'Provider investigation',analysisVersion:ANALYSIS_VERSION,
    title:raw.title||asset.name+' in focus',coverage:raw.coverage||[],evidence:(raw.evidence||[]).map(e=>({...e,url:safeUrl(e.url),observedAt:e.observedAt||at})),transactions};
  frame.analysis=analyze(frame,raw.baseline||raw.baselinePoints||[]);
  delete frame.baseline;delete frame.baselinePoints;
  const identity=[frame.asset,frame.window,frame.points,frame.evidence,frame.holdings,frame.transactions,frame.analysis,ANALYSIS_VERSION];
  if(frame.requestedWindow)identity.push(frame.requestedWindow,frame.requestedTimeZone);
  if(frame.liquidityEvents?.length)identity.push(frame.liquidityEvents);
  frame.digest=hash(identity);
  frame.slug=raw.slug||kind+'-'+String(asset.symbol||asset.name).toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,30)+'-'+frame.digest.slice(0,12);
  return frame;
}
export function summary(f) {
  return {slug:f.slug,parentSlug:f.parentSlug||null,kind:f.kind,category:f.category,asset:f.asset,title:f.title,subtitle:f.subtitle,window:f.window,requestedWindow:f.requestedWindow||null,observedAt:f.observedAt,unit:f.unit,sourceMode:f.sourceMode,
    metric:f.analysis.metrics[0]||null,shock:f.analysis.fingerprint.find(x=>x.label==='Price shock')||null,records:f.points.length,evidenceCount:f.evidence.length,
    trace:f.points.filter((_,i)=>i%Math.max(1,Math.ceil(f.points.length/85))===0||i===f.points.length-1).map(x=>x.v)};
}
