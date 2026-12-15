import {setLocalConfigReader} from './transport.mjs';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
const localEnv=new URL('../.env',import.meta.url);
setLocalConfigReader(()=>{
  let local={};
  try{local=parseEnv(readFileSync(localEnv,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  return local;
});
