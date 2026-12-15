import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {resolveWindow as time} from '../server/time-window.mjs';
import {plan} from '../server/resolve.mjs';
import {engine,loadRecords} from '../server/engine.mjs';
import {openStore} from '../server/store.mjs';
import {ROOT} from '../server/common.mjs';
import {nft,sector,liquidityEvents} from '../server/market.mjs';
import {enqueueReview} from '../server/social.mjs';

const now=Date.parse('2026-12-09T08:15:00Z'),zone='Africa/Lagos',records=loadRecords(fileURLToPath(new URL('data/',ROOT)));
const natural=(query,timeZone=zone)=>time({query,timeZone},now);
const custom=(start,end,timeZone=zone)=>time({query:'Nosana',timeZone,window:{start,end}},now);
test('calendar date pairs and named weeks resolve in the selected timezone',()=>{
 const r=natural('What happened to SOL between December 1 and December 5?');
 assert.equal(r.start,'2026-11-30T23:00:00.000Z');assert.equal(r.end,'2026-12-05T22:59:59.999Z');
 const week=natural('What happened to Mad Lads during the first week of December?');assert.equal(week.end,'2026-12-07T22:59:59.999Z');assert.equal(week.clean,'What happened to Mad Lads');
 const explicit=natural('NOS from 2026-12-01T10:10:18.123Z to 2026-12-01T13:10:18.123+01:00');assert.equal(explicit.end,'2026-12-01T12:10:18.123Z');
 const unix=natural('NOS between 1796112000 and 1796198400000');assert.equal(unix.start,'2026-12-01T08:00:00.000Z');assert.equal(Date.parse(unix.end)-Date.parse(unix.start),86400000);
 assert.equal(natural('NOS between December 1 and December 5 UTC').start,'2026-12-01T00:00:00.000Z');
});
test('yesterday and preset durations are anchored to an explicit instant',()=>{
 const p=natural('Replay BONK between 2 PM and 8 PM yesterday');assert.equal(p.start,'2026-12-08T13:00:00.000Z');assert.equal(p.end,'2026-12-08T19:00:00.000Z');
 for(const [preset,hours] of [['1h',1],['24h',24],['7d',168],['30d',720],['90d',2160]]){const r=time({query:'SOL',preset,timeZone:zone},now);assert.equal(Date.parse(r.end)-Date.parse(r.start),hours*3600000);}
 const spring=time({query:'SOL yesterday',timeZone:'America/New_York'},Date.parse('2026-03-09T13:00:00Z'));assert.equal(Date.parse(spring.end)-Date.parse(spring.start)+1,23*3600000);
});
test('future, reversed, overly long, invalid and DST-ambiguous intervals explain the error',()=>{
 for(const [a,b,re] of [['2027-01-01','2027-01-02',/future/],['2026-11-02T10:30','2026-11-02T09:00',/follow/],['2023-01-01','2026-01-01',/366/],['2026-02-30','2026-03-03',/calendar/]])assert.throws(()=>custom(a,b),re);
 assert.throws(()=>custom('2026-03-08T02:30','2026-03-08T04:00','America/New_York'),/gap/);
 assert.throws(()=>custom('2026-11-01T01:30','2026-11-01T03:00','America/New_York'),/twice/);
 assert.throws(()=>natural('SOL 03/04/2026'),/custom range/);assert.throws(()=>natural('SOL yesterday','Bogus/Zone'),/timezone/);
 const corrected=plan({query:'Mad Lads between 03/04/2026 and 03/05/2026',timeZone:zone,preset:'custom',window:{start:'2026-03-04',end:'2026-03-05'}},records,now);
 assert.equal(corrected.asset,'mad lads');assert.equal(corrected.window.start,'2026-03-03T23:00:00.000Z');assert.match(corrected.timeNote,/selected interval/);
 const chosen=time({query:'NOS yesterday UTC',timeZone:zone,preset:'custom',window:{start:'2026-12-03T11:00',end:'2026-12-03T17:00'}},now);assert.equal(chosen.start,'2026-12-03T10:00:00.000Z');
});
test('all six requested investigations resolve their asset and time semantics',()=>{
 const buyer=records.find(x=>x.kind==='wallet').asset.address,nos=records.find(x=>x.slug==='nosana-market').asset.address;
 for(const [q,kind,asset] of [['What happened to SOL between December 1 and December 5?','market','solana'],['Replay BONK between 2 PM and 8 PM yesterday','market','bonk'],['Investigate wallet '+buyer+' between November 10 and November 15','wallet',buyer],['What happened to Mad Lads during the first week of December?','nft','mad lads'],['Compare BTC and ETH between January 1 and March 1','market','bitcoin'],['Token contract '+nos+' between 2026-12-01T11:04Z and 2026-12-02T19:11Z','market',nos]]){
  const p=plan({query:q,timeZone:zone},records,now);assert.equal(p.kind,kind);assert.equal(p.asset,asset);assert.equal(p.explicit,true);if(q.startsWith('Compare'))assert.equal(p.peer,'ethereum');
 }
});
test('preview spends zero credits and a custom recorded interval becomes a separately linked, reproducible Frame',async()=>{
 const tmp=mkdtempSync(join(tmpdir(),'chainframe-window-')),db=openStore(tmp);
 try{const service=engine(db,records),body={query:'NOS',timeZone:zone,preset:'custom',window:{start:'2026-12-03T11:00',end:'2026-12-03T17:00'}},p=service.preview(body);assert.equal(p.source,'Recorded observations');assert.deepEqual(db.usage(),[]);
  const j=service.start(body);await new Promise(resolve=>setImmediate(resolve));assert.equal(j.state,'complete');const f=db.getFrame(j.slug);assert.equal(f.points.length,7);assert.equal(f.sourceMode,'Recorded observations');assert.equal(f.requestedWindow.start,'2026-12-03T10:00:00.000Z');assert.equal(f.asset.address,db.getFrame(f.parentSlug).asset.address);assert.equal(db.getFrame(f.parentSlug).points.length,169);assert.equal(service.start(body).slug,j.slug);assert.deepEqual(db.usage(),[]);
  const empty=service.start({...body,window:{start:'2026-12-03T11:10',end:'2026-12-03T11:15'}});await new Promise(resolve=>setImmediate(resolve));assert.equal(empty.state,'failed');assert.match(empty.message,/between recorded/);
  const alt=service.start({...body,timeZone:'UTC',window:p.window});await new Promise(resolve=>setImmediate(resolve));assert.notEqual(alt.slug,j.slug);assert.equal(db.getFrame(alt.slug).requestedTimeZone,'UTC');
  const sectorPreview=service.preview({query:'sector artificial intelligence'});assert.equal(sectorPreview.explicit,false);assert.match(sectorPreview.note,/snapshot/);
  assert.throws(()=>service.start({query:'sector artificial intelligence',expectedWindow:{start:'2001-01-01',end:'2001-01-02'}}),/window has advanced/);
  const social=enqueueReview(db,{id:'7790',author_id:'553',text:'@chainframe8 Replay BONK between 2 PM and 8 PM yesterday',timeZone:zone},records);assert.equal(social.request.timeZone,zone);assert.equal(social.request.explicit,true);
 }finally{db.db.close();rmSync(tmp,{recursive:true,force:true});}
});
test('current-only provider results do not replace an exact historical request',async()=>{
 const api={cg:async()=>({url:'https://example.com',at:'2026-12-08T00:00:00Z',data:{id:'mad-lads',name:'Mad Lads',native_currency_symbol:'SOL',floor_price:{native_currency:7}}})};
 await assert.rejects(nft({asset:'mad-lads',explicit:true,window:{start:'2026-11-10T00:00:00Z',end:'2026-11-15T00:00:00Z'}},api,()=>{}),/exact interval/);
 await assert.rejects(sector({explicit:true},api,()=>{}),/snapshots/);
});
test('pool flow totals use priced provider events inside the window and deduplicate event IDs',()=>{
 const sample=(id,kind,usd,t)=>({id,type:'liquidity_event',attributes:{kind,volume_in_usd:usd,block_timestamp:t,tx_hash:'fixture-only'}});
 const at='2026-10-16T10:53:26Z',row=sample('one','remove','38593.231589',at);
 const source={data:[row,row,sample('two','add','12','2026-10-16T09:00:00Z'),sample('old','add','100','2026-05-08T00:00:00Z'),sample('swap','trade','100',at),sample('bad','add','',at)]};
 const events=liquidityEvents(source,{start:'2026-10-16T00:00:00.000Z',end:'2026-10-16T23:59:59.999Z'});
 assert.deepEqual(events.map(e=>[e.kind,e.usd]),[['add',12],['remove',38593.231589]]);
});
