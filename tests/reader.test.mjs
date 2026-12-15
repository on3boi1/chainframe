import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRecords} from '../server/engine.mjs';
import {summary} from '../server/analytics.mjs';
import {historicalSignals} from '../server/radar.mjs';
import {chaptersFor,stageMarkup} from '../static/viewer-stage.js';
import {homeMarkup,radarRow,sourceLabel} from '../static/templates.js';
import {requestBody} from '../static/time-form.js';
import {networkName} from '../static/ui.js';
import {fileURLToPath} from 'node:url';

const records=loadRecords(fileURLToPath(new URL('../data/',import.meta.url)));
const nos=records.find(f=>f.slug==='nosana-market');

test('the main action plays a real recorded case and every Radar link preserves its exact sample time',()=>{
  const signals=historicalSignals(records),html=homeMarkup(records.map(summary),signals);
  assert.match(html,/data-play href="\/frame\/nosana-market"/);
  assert.ok(signals.length>0);
  for(const signal of signals){
    const link=new URL(radarRow(signal).match(/href="([^"]+)"/)[1],'http://localhost');
    assert.equal(link.pathname,'/frame/'+signal.slug);
    assert.ok(records.find(f=>f.slug===signal.slug).points.some(p=>p.t===link.searchParams.get('at')));
  }
});

test('saved observations and previous provider results remain distinct',()=>{
  assert.equal(sourceLabel(nos),'Recorded case');
  assert.match(sourceLabel({sourceMode:'Recorded observations'}),/Custom dates/);
  assert.equal(sourceLabel({sourceMode:'Provider investigation'}),'Saved lookup');
  assert.match(sourceLabel({slug:'mint-proof-test'}),/token check/);
  assert.equal(networkName('solana'),'Solana');
  const req=requestBody(new URLSearchParams({q:'NOS',tz:'Africa/Lagos',preset:'custom',start:'2026-12-03T11:00',end:'2026-12-03T17:00'}));
  assert.equal(req.fresh,false);
  assert.equal(req.timeZone,'Africa/Lagos');
  assert.deepEqual(req.window,{start:'2026-12-03T11:00',end:'2026-12-03T17:00'});
});

test('fixture currency and transaction units render as text',()=>{
  const f={...nos,points:nos.points.slice(0,1),unit:'<i>unit</i>'};
  assert.doesNotMatch(stageMarkup(f,[]),/<i>unit/);
  const tx={...f,kind:'transaction',transactions:[{kind:'Transfer',amount:1,unit:f.unit}]};
  assert.match(stageMarkup(tx,[]),/&lt;i&gt;unit/);
});

test('fixture wallet chapters group equal block times and identify swaps without adding a price',()=>{
  const t=nos.points[0].t,u=nos.points[1].t;
  const f={kind:'wallet',points:[{t,v:2},{t:u,v:3}],transactions:[
    {time:u,kind:'Transfer',netChange:-0.000001},{time:t,kind:'Transfer'},{time:t,kind:'Jupiter v6 swap route'}]};
  const chapters=chaptersFor(f);
  assert.equal(chapters.length,2);
  assert.match(chapters[0].title,/2 transactions · 1 swap/);
  assert.match(chapters[1].caption,/3 of 3/);
  assert.match(chapters[1].caption,/-0.000001 SOL/);
});
