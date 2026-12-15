import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ROOT} from '../server/common.mjs';
import {openStore} from '../server/store.mjs';
import {loadRecords} from '../server/engine.mjs';
import {enqueueReview,decideReview,optOut,authenticationPlan} from '../server/social.mjs';

const root=fileURLToPath(ROOT),store=openStore(join(root,'.runtime','studio')),[command='list',arg]=process.argv.slice(2);
try{
  let result;
  if(command==='list')result=store.db.prepare('SELECT mention,author,state,created FROM reviews ORDER BY created DESC LIMIT 100').all();
  else if(command==='show'){const row=store.db.prepare('SELECT state,data FROM reviews WHERE mention=?').get(arg);result=row?{state:row.state,...JSON.parse(row.data)}:null;}
  else if(command==='add'){const frames=loadRecords(join(root,'data'));for(const f of frames)store.seed(f);result=enqueueReview(store,JSON.parse(readFileSync(arg,'utf8')),frames);}
  else if(command==='approve'||command==='reject')result=decideReview(store.db,arg,command);
  else if(command==='optout'){optOut(store.db,arg);result='Opt-out saved';}
  else if(command==='auth')result=authenticationPlan();
  else throw new Error('Use list, show <id>, add <mention.json>, approve <id>, reject <id>, optout <author-id>, or auth.');
  console.log(JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1;}finally{store.db.close();}
