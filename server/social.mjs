import {plan} from './resolve.mjs';
import {Problem,nowIso,safeUrl,setting} from './common.mjs';

const idPattern=/^\d{1,22}$/;
const trim=(s,limit)=>typeof s==='string'?s.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,limit):'';
export function ingestMention(raw){
  if(!idPattern.test(raw.id)||!idPattern.test(raw.author_id))throw new Problem(400,'A mention needs its numeric post ID and author ID.');
  const text=trim(raw.text,320).replace(/@chainframe8\b/gi,'').trim();
  return {id:String(raw.id),author:String(raw.author_id),timeZone:trim(raw.timeZone,70)||'UTC',text,parent:trim(raw.parent?.text,1200),parentId:idPattern.test(raw.parent?.id)?String(raw.parent.id):null};
}
export function authenticationPlan(){return {enabled:false,mode:'User-context OAuth with separately approved X access',requiredScopes:['tweet.read','tweet.write','users.read','media.write']};}
export function grokEvidence(frame){
  return {mode:'offline',asset:frame.asset.name,window:frame.window,metrics:frame.analysis.metrics,comparisons:frame.analysis.comparisons.map(c=>({name:c.name,return:c.peerReturn})),sources:frame.evidence.map((e,i)=>({id:i+1,classification:e.kind,label:trim(e.label,140)})),coverage:frame.coverage};
}
export function mediaUploadPlan(frame){return {enabled:false,frame:frame.slug,digest:frame.digest,type:frame.points.length>2?'video/mp4':'image/png',endpoint:'/2/media/upload'};}
export function replyPlan(mention,frame){
  const m=frame.analysis.metrics.find(x=>x.name==='Window change');
  const subject=m?.value!=null?frame.asset.name+' moved '+m.value.toFixed(2)+'% across the recorded window.':frame.title+'.';
  const configured=safeUrl(process.env.CHAINFRAME_PUBLIC_ORIGIN);
  const link=process.env.X_INCLUDE_REPORT_LINK==='true'&&configured?new URL('/frame/'+encodeURIComponent(frame.slug),configured).href:null;
  return {enabled:false,requiresHumanReview:true,endpoint:'/2/tweets',body:{text:subject+' '+frame.window.start.slice(0,10)+' UTC.'+(link?' '+link:''),reply:{in_reply_to_tweet_id:mention.id}},media:mediaUploadPlan(frame)};
}
export function enqueueReview(store,raw,records){
  const m=ingestMention(raw),db=store.db;
  if(db.prepare('SELECT 1 FROM optouts WHERE author=?').get(m.author))throw new Problem(403,'This author opted out.');
  const existing=db.prepare('SELECT state,data FROM reviews WHERE mention=?').get(m.id);
  if(existing)return {state:existing.state,...JSON.parse(existing.data)};
  const addresses=s=>[...new Set(s.match(/\b(?:0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,88})\b/g)||[])];
  let state='review',data={mention:m};
  const direct=addresses(m.text),parent=addresses(m.parent);
  if(direct.length>1||(!direct.length&&parent.length>1)){state='clarify';data.reason='Select one public address.';}
  else{
    const q=!direct.length&&parent.length===1?(m.text+' '+parent[0]).trim():m.text;
    try{const action=plan({query:q,timeZone:m.timeZone},records);data.request=action;
      if(action.archive){const frame=store.getFrame(action.archive);data.publication=replyPlan(m,frame);data.evidence=grokEvidence(frame);}
      else state='research';}
    catch(error){if(!(error instanceof Problem))throw error;state='clarify';data.reason=error.message;}
  }
  db.exec('BEGIN IMMEDIATE');
  try{
    store.spend('social-drafts',1,setting('SOCIAL_DRAFTS_PER_DAY',8,0,100));
    db.prepare('INSERT INTO reviews VALUES(?,?,?,?,?)').run(m.id,m.author,state,JSON.stringify(data),nowIso());
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return {state,...data};
}
export function decideReview(db,id,decision){
  if(!idPattern.test(id)||!['approve','reject'].includes(decision))throw new Problem(400,'Choose approve or reject and a numeric mention ID.');
  const state=decision==='approve'?'approved-draft':'rejected';
  const changed=db.prepare("UPDATE reviews SET state=? WHERE mention=? AND state IN ('review','clarify','research') AND (?!='approved-draft' OR state='review') AND author NOT IN (SELECT author FROM optouts)").run(state,id,state);
  if(!changed.changes)throw new Problem(422,'No eligible draft for this decision.');
  return state;
}
export function optOut(db,id){
  if(!idPattern.test(id))throw new Problem(400,'Use a numeric author ID.');
  db.exec('BEGIN IMMEDIATE');
  try{db.prepare('INSERT OR IGNORE INTO optouts VALUES(?)').run(id);db.prepare("UPDATE reviews SET state='opted-out' WHERE author=?").run(id);db.exec('COMMIT');}
  catch(error){db.exec('ROLLBACK');throw error;}
}
