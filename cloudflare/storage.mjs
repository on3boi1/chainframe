import {DAY,Problem,hash} from '../server/common.mjs';

export const retentionDays=7;
const dayKey=()=>new Date().toISOString().slice(0,10);
const budgets={
  helius:[1000,150],
  public:[48,16],
  context:[12,4],
  coingecko:[0,0],
  radar:[3,1],
  reports:[600,40]
};

// One SQLite-backed object coordinates every region. Reserve before the first
// outbound call and again for each retry. A failed reservation rolls back both
// counters. The visitor token is salted and rotated each UTC day.
export class StudioStore {
  constructor(storage){
    this.storage=storage;
    this.sql=storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS counters (period TEXT, type TEXT, who TEXT, amount INTEGER, PRIMARY KEY(period,type,who))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS reports (slug TEXT PRIMARY KEY, expires INTEGER, body TEXT)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS report_expiry ON reports(expires)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY,value TEXT)');
    this.sql.exec("INSERT OR IGNORE INTO settings VALUES ('salt',?)",crypto.randomUUID());
    this.salt=this.sql.exec("SELECT value FROM settings WHERE name='salt'").one().value;
    this.responses=new Map();
    this.cacheBytes=0;
    this.nextSweep=0;
  }
  sweep(){
    const now=Date.now();
    if(this.nextSweep>now)return;
    this.sql.exec('DELETE FROM reports WHERE expires<=?',now);
    this.sql.exec('DELETE FROM counters WHERE period<?',dayKey());
    this.nextSweep=now+3600000;
  }
  reserve(period,type,who,cost,globalCap,userCap){
    if(!Number.isSafeInteger(cost)||cost<1||!Number.isSafeInteger(globalCap)||cost>globalCap)throw new Problem(429,'This lookup is unavailable with the current allowance.');
    const increment=(owner,cap)=>{
      const q='INSERT INTO counters VALUES(?,?,?,?) ON CONFLICT(period,type,who) DO UPDATE SET amount=amount+excluded.amount WHERE amount+excluded.amount<=?';
      const result=this.sql.exec(q,period,type,owner,cost,cap);
      if(!result.rowsWritten||cost>cap)throw new Problem(429,type==='minute'?'Too many requests. Wait a minute and try again.':'The daily limit for this lookup has been reached. Try again after midnight UTC or open a saved case.');
    };
    this.storage.transactionSync(()=>{
      increment('*',globalCap);
      increment(who,userCap);
    });
  }
  cache(key,value,ttl){
    // Raw third-party data stays in bounded isolate memory, separate from
    // normalized reports. This also supports the large public coin index.
    const size=JSON.stringify(value).length*2;
    if(size>10_000_000)return;
    for(const [k,v] of this.responses){
      if(k===key||v.until<=Date.now()||this.cacheBytes+size>12_000_000){
        this.responses.delete(k);
        this.cacheBytes-=v.size;
      }
    }
    this.responses.set(key,{until:Date.now()+ttl,size,value});
    this.cacheBytes+=size;
  }
  report(slug){
    const r=this.sql.exec('SELECT body FROM reports WHERE slug=? AND expires>?',slug,Date.now()).toArray()[0];
    return r?JSON.parse(r.body):null;
  }
  scope(ip,curated){
    this.sweep();
    const who=hash([this.salt,dayKey(),ip]);
    const spend=(type,cost,cap)=>{
      const [globalMax,userMax]=budgets[type]||[0,0];
      this.reserve(dayKey(),type,who,cost,Math.min(globalMax,cap),userMax);
    };
    return {
      edgeRuntime:true,
      spend,
      throttle:()=>this.reserve(new Date().toISOString().slice(0,16),'minute',who,1,600,30),
      seed(){},
      getFrame:slug=>curated.get(slug)||this.report(slug),
      save:f=>{
        spend('reports',1,budgets.reports[0]);
        // Never use the deterministic workspace slug as a public capability.
        const slug='report-'+crypto.randomUUID();
        const expires=Date.now()+retentionDays*DAY;
        const report={...f,slug,expiresAt:new Date(expires).toISOString()};
        const body=JSON.stringify(report);
        if(new TextEncoder().encode(body).length>1_950_000)throw new Problem(422,'This report is too large. Choose a shorter time range.');
        this.sql.exec('INSERT INTO reports VALUES(?,?,?)',slug,expires,body);
        return report;
      },
      // Never resolve someone else's permalink from a matching question.
      resolve(){return null;},
      remember(){},
      cached:key=>{
        const entry=this.responses.get(key);
        return entry&&entry.until>Date.now()?entry.value:null;
      },
      cache:(...args)=>this.cache(...args),
      note:key=>{
        const row=this.sql.exec('SELECT value FROM settings WHERE name=?',key).toArray()[0];
        return row?JSON.parse(row.value):null;
      },
      putNote:(key,v)=>this.sql.exec('INSERT OR REPLACE INTO settings VALUES(?,?)',key,JSON.stringify(v))
    };
  }
}
