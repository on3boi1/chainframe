import {setting} from '../server/common.mjs';
const response=await fetch('http://127.0.0.1:'+setting('PORT',4318,1024,65535)+'/api/radar/scan',{method:'POST',headers:{'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(120000)});
console.log(JSON.stringify(await response.json(),null,2));
if(!response.ok)process.exitCode=1;
