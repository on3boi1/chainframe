import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,renameSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {hash,Problem} from './common.mjs';

export const version='frame-film-v5';
// The encoder and its subprocesses need tools and fonts, never API credentials.
export function rendererEnvironment(source=process.env){
  const allowed=/^(?:Path|PATHEXT|SystemRoot|WINDIR|SystemDrive|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|PROGRAMDATA|ProgramFiles(?:\(x86\))?|LANG|LC_ALL|PYTHONPATH|PYTHONHOME|VIRTUAL_ENV|CHAINFRAME_FFMPEG)$/i;
  return Object.fromEntries(Object.entries(source).filter(([key])=>allowed.test(key)));
}
let busy=null;
export async function exportFrame(f,root,runtime,store,format){
  if(format!==undefined&&(format!=='portfolio'||f.kind!=='wallet'||!f.inventoryKnown))throw new Problem(422,'A portfolio card needs a saved inventory of wallet assets.');
  const animated=f.kind==='wallet'&&!f.receipt?f.transactions.length>=2:f.points.length>2;
  const ext=format?'png':animated?'mp4':'png';
  const rendererVersion=f.kind==='wallet'&&!f.receipt?'wallet-edition-v1':version;
  const key=hash([f.digest,rendererVersion,ext]),dir=join(runtime,'renders'),out=join(dir,key+'.'+ext);
  const url='/exports/'+key+'.'+ext;
  if(existsSync(out))return {url,cached:true,version};
  const editionDir=join(root,'static','editions'),manifestPath=join(editionDir,'manifest.json');
  if(f.sourceMode==='Recorded case'&&existsSync(manifestPath)){
    const edition=JSON.parse(readFileSync(manifestPath,'utf8'))[f.slug];
    if(edition?.digest===f.digest&&edition.version===version&&existsSync(join(editionDir,f.slug+'.'+ext)))return {url:'/editions/'+f.slug+'.'+ext,cached:true,version};
  }
  if(busy&&busy.key!==key)throw new Problem(429,'Another film is rendering. Please try again when it completes.');
  if(busy)return busy.promise;
  store.spend('render',1,12);mkdirSync(dir,{recursive:true});const src=join(dir,key+'.json'),temp=join(dir,key+'.partial.'+ext);
  writeFileSync(src,JSON.stringify(f));
  const promise=new Promise((resolve,reject)=>{
    const args=[join(root,'media','render.py'),'--frame',src,'--output',temp];if(process.env.CHAINFRAME_FFMPEG)args.push('--ffmpeg',process.env.CHAINFRAME_FFMPEG);
    const child=spawn(process.env.CHAINFRAME_PYTHON||'python',args,{cwd:root,env:rendererEnvironment(),windowsHide:true,stdio:'ignore',timeout:150000});
    child.once('error',()=>reject(new Problem(503,'The local renderer needs Python, Pillow, and FFmpeg.')));
    child.once('close',code=>{
      if(code!==0||!existsSync(temp))return reject(new Problem(503,'The export could not finish. Check the local media tools.'));
      try{renameSync(temp,out);resolve({url,cached:false,version});}
      catch{reject(new Problem(503,'The export could not be saved. Check available disk space and try again.'));}
    });
  }).finally(()=>{rmSync(src,{force:true});rmSync(temp,{force:true});busy=null;});
  busy={key,promise};return promise;
}
