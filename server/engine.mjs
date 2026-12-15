import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {prepareRecord} from './investigate.mjs';
export {engine} from './investigate.mjs';
export function loadRecords(directory) {
  const sources=[];
  for(const sub of ['market','nft','wallet']){
    const path=join(directory,sub);
    for(const name of readdirSync(path).filter(x=>x.endsWith('.json'))){
      const raw=JSON.parse(readFileSync(join(path,name),'utf8'));if(raw.slug){sources.push(prepareRecord(raw));}
    }
  }
  return sources;
}
