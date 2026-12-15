import {readFileSync,writeFileSync,mkdirSync,cpSync,existsSync,readdirSync,renameSync,mkdtempSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {parseEnv} from 'node:util';
import {loadRecords} from '../server/engine.mjs';
import {summary} from '../server/analytics.mjs';
import {historicalSignals} from '../server/radar.mjs';
import {homeMarkup} from '../static/templates.js';
const seed=['wallet-sol-e456fd8deb1e','wallet-sol-d51dfd2a30b2','transaction-sol-b804658a70e6','mint-proof-7e9e3d9cfcc9a748','market-near-85b96992f1b9'];
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const keys=Object.entries(existsSync('.env')?parseEnv(readFileSync('.env','utf8')):{}).filter(([k,v])=>/KEY|TOKEN|SECRET/i.test(k)&&v.trim()).map(([,v])=>v.trim());
function check(path){
 const data=readFileSync(path);
 if(keys.some(k=>data.includes(k))||/api-key=[a-z0-9-]{20}|gh[pousr]_[a-zA-Z0-9]{30}|-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(data.toString('utf8')))throw Error('Sensitive file rejected: '+path);
}
mkdirSync('.runtime',{recursive:true});
const out=mkdtempSync('.runtime/build-');
const to=f=>join(out,f);
cpSync('static',out,{recursive:true,filter:f=>!f.split(/[\\/]/).some(part=>part.startsWith('.'))});
for(const folder of ['api/recorded','api/captures'])mkdirSync(to(folder),{recursive:true});
const records=loadRecords('data');
if(records.length!==4)throw Error('Unexpected recorded cases');
const hashes=new Set();
for(const [name,row] of Object.entries(read('data/market/sources/manifest.json'))){
 if(!row.sha256)continue;
 const original='data/market/sources/'+name+'.json';
 if(digest(original)!==row.sha256)throw Error('Capture mismatch: '+name);
 cpSync(original,to('api/captures/'+row.sha256+'.json'));hashes.add(row.sha256);
}
for(const f of records){
 const source=['market','nft','wallet'].map(x=>'data/'+x+'/'+f.slug+'.json').find(x=>existsSync(x));
 cpSync(source,to('api/recorded/'+f.slug+'.json'));
}
const rows=[...records,...seed.map(id=>{const f=read('data/showcase/'+id+'.json');if(f.slug!==id)throw Error('Incorrect showcase frame');return f;})];
for(const row of rows)for(const e of row.evidence)if(hashes.has(e.sha256))e.capture='/api/captures/'+e.sha256;
writeFileSync(to('api/curated.json'),JSON.stringify(rows));
const shell=readFileSync('static/index.html','utf8').replace('<html lang="en"','<html lang="en" data-hosted="true"');
const home=homeMarkup(records.map(summary),historicalSignals(records));
writeFileSync(to('shell.html'),shell);
writeFileSync(to('index.html'),shell.replace('<link id="viewer-style" rel="stylesheet" href="/viewer.css">','').replace('<main id="main" tabindex="-1"></main>',()=>'<main id="main" tabindex="-1">'+home+'</main>'));
cpSync('output/studio/helius/live-wallet-replay.mp4',to('editions/'+seed[1]+'.mp4'));
cpSync('output/studio/helius/live-portfolio.png',to('editions/'+seed[0]+'.png'));
cpSync('output/studio/helius/live-portfolio.png',to('editions/'+seed[0]+'-portfolio.png'));
for(const name of readdirSync(out,{recursive:true}))if(statSync(to(name)).isFile())check(to(name));
if(existsSync('.runtime/public')){
  for(const name of readdirSync('.runtime/public',{recursive:true})){
    if(!existsSync(to(name)))throw Error('Unexpected file in public output: '+name);
  }
  cpSync(out,'.runtime/public',{recursive:true,force:true});
}else renameSync(out,'.runtime/public');
console.log('Cloudflare assets ready',rows.length,'cases,',hashes.size,'verified captures.');
