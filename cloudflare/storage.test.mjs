// Run locally with node --test cloudflare/storage.test.mjs. No remote resources.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {StudioStore} from './storage.mjs';

function isolated(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  // Exercise the exact SQL and synchronous transaction boundary used by workerd.
  const storage={
    sql:{exec(query,...args){
      const statement=db.prepare(query);
      if(statement.columns().length)return {one:()=>statement.get(...args),toArray:()=>statement.all(...args)};
      return {rowsWritten:statement.run(...args).changes};
    }},
    transactionSync(callback){
      db.exec('BEGIN IMMEDIATE');
      try{callback();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
    }
  };
  const parent=new StudioStore(storage);
  return {db,scope:user=>parent.scope(user,new Map()),restart:()=>new StudioStore(storage)};
}
test('visitor and global reservations roll back atomically and survive a fresh object',t=>{
  const {db,scope,restart}=isolated(t);
  const one=scope('example-1');
  one.spend('helius',150,1000);
  assert.throws(()=>one.spend('helius',1,1000),{status:429});
  assert.equal(db.prepare("SELECT amount FROM counters WHERE type='helius' AND who='*'").get().amount,150);
  for(let n=2;n<=6;n++)scope('example-'+n).spend('helius',150,1000);
  scope('example-7').spend('helius',100,1000);
  assert.throws(()=>restart().scope('example-8',new Map()).spend('helius',1,9999),{status:429});
  for(let n=1;n<=3;n++)scope('example-'+n).spend('coingecko',16,48);
  assert.throws(()=>scope('example-4').spend('public',1,48),{status:429});
  assert.throws(()=>scope('example-4').spend('coingecko',1,999),{status:429});
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM counters WHERE who LIKE 'example-%'").get().n,0);
});
test('matching inputs cannot discover a previous report, and expiry prevents further reads',t=>{
  const {db,scope,restart}=isolated(t);
  const a=scope('a'),b=scope('b'),f={slug:'predictable',kind:'wallet',digest:'test-only'};
  const first=a.save(f),second=b.save(f);
  assert.match(first.slug,/^report-[0-9a-f-]{36}$/);
  assert.notEqual(first.slug,second.slug);
  assert.equal(b.resolve(f.digest),null);
  assert.equal(b.getFrame('predictable'),null);
  assert.deepEqual(restart().report(first.slug),first);
  db.prepare('UPDATE reports SET expires=0 WHERE slug=?').run(first.slug);
  assert.equal(a.getFrame(first.slug),null);
  assert.deepEqual(a.getFrame(second.slug),second);
});

test('server-side CoinGecko requests are bounded per visitor and per day and public calls cannot spend',t=>{
  const {db,scope,restart}=isolated(t);
  const one=scope('first');
  assert.throws(()=>one.spend('public',1,1000),{status:429});
  for(let i=0;i<16;i++)one.spend('coingecko',1,48);
  assert.throws(()=>one.spend('coingecko',1,48),{status:429});
  scope('second').spend('coingecko',16,48);
  scope('third').spend('coingecko',16,48);
  assert.throws(()=>restart().scope('fourth',new Map()).spend('coingecko',1,9999),{status:429});
  assert.equal(db.prepare("SELECT amount FROM counters WHERE type='coingecko' AND who='*'").get().amount,48);
});
