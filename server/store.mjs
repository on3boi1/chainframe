import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {nowIso, Problem} from './common.mjs';

// A proof is a separately dated edition. Keep the source immutable and link
// only a child with this exact Solana mint and an actual corroborating receipt.
export function savedMintProof(db,frame){
  if(frame.kind!=='market'||frame.asset.network?.toLowerCase()!=='solana'||!frame.asset.address)return null;
  return db.prepare(
    "SELECT id FROM frames WHERE kind='market' AND lower(network)='solana' "+
    "AND json_extract(body,'$.parentSlug')=? AND json_extract(body,'$.asset.address')=? "+
    "AND EXISTS (SELECT 1 FROM json_each(frames.body,'$.evidence') e "+
      "WHERE json_extract(e.value,'$.kind')='verified' "+
      "AND json_extract(e.value,'$.label')='Finalized receipt involving this mint') "+
    "ORDER BY json_extract(body,'$.observedAt') DESC, id DESC LIMIT 1"
  ).get(frame.slug,frame.asset.address)?.id??null;
}

export function openStore(directory) {
  mkdirSync(directory,{recursive:true});
  const db=new DatabaseSync(join(directory,'chainframe.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON;');
  db.exec([
    'CREATE TABLE IF NOT EXISTS frames (id TEXT PRIMARY KEY, kind TEXT, network TEXT, start TEXT, end TEXT, terms TEXT, body TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS resolutions (key TEXT PRIMARY KEY, frame TEXT REFERENCES frames(id), until INTEGER)',
    'CREATE TABLE IF NOT EXISTS editions (digest TEXT PRIMARY KEY, body TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS responses (key TEXT PRIMARY KEY, until INTEGER, data TEXT)',
    'CREATE TABLE IF NOT EXISTS usage (day TEXT, provider TEXT, amount INTEGER NOT NULL, PRIMARY KEY(day,provider))',
    'CREATE TABLE IF NOT EXISTS notes (key TEXT PRIMARY KEY, value TEXT)',
    'CREATE TABLE IF NOT EXISTS reviews (mention TEXT PRIMARY KEY, author TEXT, state TEXT, data TEXT, created TEXT)',
    'CREATE TABLE IF NOT EXISTS optouts (author TEXT PRIMARY KEY)'
  ].join(';'));
  db.prepare('DELETE FROM responses WHERE until < ?').run(Date.now());
  const getFrame=id=>{const row=db.prepare('SELECT body FROM frames WHERE id=?').get(id);return row?JSON.parse(row.body):null;};
  function save(f) {
    const terms=[f.title,f.asset.name,f.asset.symbol,f.asset.address,f.asset.coinId,f.kind,f.category,f.asset.network,f.window.start,f.window.end].filter(Boolean).join(' ').toLowerCase();
    db.prepare('INSERT OR IGNORE INTO frames VALUES(?,?,?,?,?,?,?)').run(f.slug,f.kind,f.asset.network||'',f.window.start,f.window.end,terms,JSON.stringify(f));
    return getFrame(f.slug);
  }
  function archive({q='',kind='',network='',from='',to='',limit=60}={}) {
    const esc=s=>s.replace(/[\\%_]/g,c=>'\\'+c);
    const sql="SELECT body FROM frames WHERE terms LIKE ? ESCAPE '\\' AND (?='' OR kind=?) AND (?='' OR lower(network)=lower(?)) AND (?='' OR end>=?) AND (?='' OR start<=?) ORDER BY end DESC,id LIMIT ?";
    return db.prepare(sql).all('%'+esc(q.toLowerCase())+'%',kind,kind,network,network,from,from,to,to?to+'T23:59:59.999Z':'',limit).map(r=>JSON.parse(r.body));
  }
  function seed(f){
    const previous=getFrame(f.slug);
    if(!previous)return save(f);
    if(previous.sourceMode==='Recorded case'&&previous.digest!==f.digest){
      db.exec('BEGIN IMMEDIATE');
      try{
        db.prepare('INSERT OR IGNORE INTO editions VALUES(?,?)').run(previous.digest,JSON.stringify(previous));
        db.prepare('UPDATE frames SET body=? WHERE id=?').run(JSON.stringify(f),f.slug);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
    }
    return getFrame(f.slug);
  }
  function spend(provider,cost,cap) {
    if(!Number.isSafeInteger(cost)||cost<=0||!Number.isSafeInteger(cap)||cap<0)throw new Problem(503,'This source needs a valid request allowance.');
    const day=nowIso().slice(0,10);
    if (cost>cap) throw new Problem(429,'The configured '+provider+' allowance is exhausted or disabled.');
    const change=db.prepare('INSERT INTO usage VALUES(?,?,?) ON CONFLICT(day,provider) DO UPDATE SET amount=amount+excluded.amount WHERE amount+excluded.amount<=?').run(day,provider,cost,cap);
    if (!change.changes) throw new Problem(429,'The daily '+provider+' allowance has been reached.');
  }
  return {db,getFrame,save,seed,archive,spend,
    usage:()=>db.prepare('SELECT provider,amount FROM usage WHERE day=?').all(nowIso().slice(0,10)),
    cached:key=>{const row=db.prepare('SELECT data FROM responses WHERE key=? AND until>?').get(key,Date.now());return row?JSON.parse(row.data):null;},
    cache:(key,value,ttl)=>db.prepare('INSERT OR REPLACE INTO responses VALUES(?,?,?)').run(key,Date.now()+ttl,JSON.stringify(value)),
    remember:(key,id,until)=>db.prepare('INSERT OR REPLACE INTO resolutions VALUES(?,?,?)').run(key,id,until),
    resolve:key=>db.prepare('SELECT frame FROM resolutions WHERE key=? AND until>?').get(key,Date.now())?.frame,
    note:key=>{const r=db.prepare('SELECT value FROM notes WHERE key=?').get(key);return r?JSON.parse(r.value):null;},
    putNote:(key,v)=>db.prepare('INSERT OR REPLACE INTO notes VALUES(?,?)').run(key,JSON.stringify(v))
  };
}
