import {randomUUID} from 'node:crypto';
import {compose,summary,ANALYSIS_VERSION} from './analytics.mjs';
import {plan} from './resolve.mjs';
import {client,liveData,unavailableReason} from './transport.mjs';
import {market,pool,nft,sector} from './market.mjs';
import {wallet,transaction} from './solana.mjs';
import {hash,nowIso,Problem,publicError} from './common.mjs';

const originals=new WeakMap();
export function prepareRecord(raw){const f=compose(raw,{archived:true});originals.set(f,raw);return f;}
function matchPeer(c,peer){
  return !peer||[c.symbol,c.name].some(v=>v?.toLowerCase()===(peer==='render-token'?'render':peer));
}
function covers(f,window){
  // A collection's calendar window includes the short gaps before its first
  // and after its last capture. Never create samples to fill those gaps.
  const bounds=f.calendarWindow;
  return bounds?Date.parse(window.start)>=Date.parse(bounds.startInclusive)&&Date.parse(window.end)<Date.parse(bounds.endExclusive)
    :window.start>=f.window.start&&window.end<=f.window.end;
}
function sourceFor(action,records){
  if(!action.explicit||action.fresh||!['market','nft','pool'].includes(action.kind))return null;
  return records.find(f=>f.kind===action.kind&&(!action.network||f.asset.network?.toLowerCase()===action.network)&&
    [f.asset.address,f.asset.name?.toLowerCase(),f.asset.coinId,f.asset.nftId,f.slug].includes(action.asset)&&
    (!action.peer||(f.comparisons||[]).some(c=>matchPeer(c,action.peer)))&&covers(f,action.window));
}
function sliceSource(f,action){
  const raw=originals.get(f)||f,start=Date.parse(action.window.start),end=Date.parse(action.window.end);
  const inside=p=>Date.parse(p.t)>=start&&Date.parse(p.t)<=end,points=raw.points.filter(inside);
  if(!points.length)throw new Problem(422,'This interval falls between recorded observations. Widen the range to include a saved price.');
  return {...raw,slug:undefined,window:action.window,points,parentSlug:f.slug,
    baseline:[...(raw.baseline||[]),...raw.points.filter(p=>Date.parse(p.t)<start)],
    comparisons:(raw.comparisons||[]).filter(c=>matchPeer(c,action.peer)).map(c=>({...c,points:c.points.filter(inside)})),
    events:(raw.events||[]).filter(inside),...(raw.liquidityEvents?{liquidityEvents:raw.liquidityEvents.filter(inside)}:{}),coverage:[...raw.coverage,'Recomputed from the observations inside the selected interval of '+f.title+'.']};
}
export function engine(store,records){
  for(const f of records)store.seed(f);
  const jobs=new Map(),running=new Map();
  const handlers={market,pool,nft,sector,wallet,transaction};
  function resolve(input){
    // Reopen local editions only when explicitly named. A wallet address or
    // unqualified market query must never silently reuse a previous snapshot.
    const q=typeof input?.query==='string'?input.query.trim().toLowerCase():'';
    const saved=/^[a-z0-9-]{2,96}$/.test(q)&&!input.fresh&&!input.window&&store.getFrame(q);
    return plan(input,saved?[...records,saved]:records);
  }
  function blocked(a){
    if(a.kind==='tvl')return 'Standalone TVL reports are unavailable. Open a saved market replay instead.';
    if(a.kind==='sector'&&a.explicit)return 'Only current snapshots are available for sectors. Remove the dates to request a snapshot.';
    return unavailableReason(a);
  }
  function preview(input){
    const a=resolve(input),f=a.archive?store.getFrame(a.archive):sourceFor(a,records);
    if(a.archive&&!f)throw new Problem(404,'This saved replay is unavailable.');
    const reason=f?null:blocked(a);
    const snapshotNotes={transaction:'This undated lookup opens the timestamp of the finalized signature.',sector:'The provider supplies the current category snapshot at retrieval.',nft:'The provider returns sampled floor history when available. With an undated request, current-only coverage is identified as a snapshot.'};
    return {available:!reason,unavailableReason:reason,liveData:liveData(),source:a.archive?f.sourceMode:f?'Recorded observations':'Provider investigation',kind:f?.kind||a.kind,asset:f?.asset.name||a.asset,peer:a.peer,slug:a.archive||null,
      window:a.archive?f.window:a.window,timeZone:a.timeZone||input.timeZone||'UTC',note:a.timeNote||(!a.explicit&&snapshotNotes[a.kind])||'',query:a.cleanQuery||input.query,explicit:Boolean(a.explicit)};
  }
  function start(input,defer) {
    const a=resolve(input);
    if(a.archive){if(!store.getFrame(a.archive))throw new Problem(404,'This recorded Frame is unavailable.');return {state:'complete',slug:a.archive,reused:true};}
    if(input.expectedWindow&&(input.expectedWindow.start!==a.window.start||input.expectedWindow.end!==a.window.end))throw new Problem(409,'The default time window has advanced. Preview the question again to confirm the new dates.');
    const source=sourceFor(a,records);
    const reason=source?null:blocked(a);
    if(reason)throw new Problem(['tvl','sector'].includes(a.kind)?422:503,reason);
    const key=hash([ANALYSIS_VERSION,a.kind,a.asset,a.network,a.window,a.peer,a.explicit,a.timeZone,source?.digest||'provider']);
    const reuse=!(a.fresh||a.kind==='wallet');
    const hit=reuse&&store.resolve(key);if(hit)return {state:'complete',slug:hit,reused:true};
    if(running.has(key))return running.get(key);
    if(running.size>=4)throw new Problem(429,'Four investigations are collecting evidence. Try again shortly.');
    for(const [id,j] of jobs)if(j.state!=='running'&&Date.now()-j.started>900000)jobs.delete(id);
    const job={id:randomUUID(),started:Date.now(),state:'running',stage:'Resolving the request',stages:[]};
    jobs.set(job.id,job);running.set(key,job);
    const stage=name=>{job.stage=name;job.stages.push({name,at:nowIso()});};
    const completion=Promise.resolve().then(async()=>{
      let raw;
      if(source){stage('Selecting recorded observations');raw=sliceSource(source,a);}
      else raw=await handlers[a.kind](a,client(store),stage);
      if(a.explicit){
        raw.requestedWindow=a.window;raw.requestedTimeZone=a.timeZone;
        if(raw.kind==='transaction'&&raw.transactions?.[0]?.time){const t=Date.parse(raw.transactions[0].time);if(t<Date.parse(a.window.start)||t>Date.parse(a.window.end))throw new Problem(422,'The finalized receipt falls outside the requested interval.');}
        if(raw.points?.length){const first=raw.points[0].t,last=raw.points.at(-1).t;raw.coverage=[...(raw.coverage||[]),'Requested '+a.window.start+' through '+a.window.end+'. Available observations run from '+first+' through '+last+'. Endpoints between samples remain unobserved.'];}
      }
      stage('Calculating the fingerprint and aligning evidence');const f=compose(raw);if(source)f.sourceMode='Recorded observations';
      stage('Saving the immutable Frame');const slug=store.save(f)?.slug||f.slug;if(reuse)store.remember(key,slug,Date.now()+600000);
      job.slug=slug;job.state='complete';
    }).catch(e=>{job.state='failed';job.message=publicError(e);job.choices=e.choices||[];job.status=e.status||500;}).finally(()=>{running.delete(key);if(!defer)console.log(JSON.stringify({event:'investigation',kind:a.kind,state:job.state,ms:Date.now()-job.started}));});
    if(defer)defer(job,completion);
    return job;
  }
  return {start,preview,job:id=>jobs.get(id),library:()=>records.map(summary)};
}
