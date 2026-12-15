import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {loadRecords} from '../server/engine.mjs';
import {ROOT} from '../server/common.mjs';
import {version} from '../server/render.mjs';

const root=fileURLToPath(ROOT), output=join(root,'static','editions'), temp=mkdtempSync(join(tmpdir(),'chainframe-editions-'));
mkdirSync(output,{recursive:true});
try{
  const manifest={};
  for(const f of loadRecords(join(root,'data'))){
    const ext=f.points.length>2?'mp4':'png', filename=f.slug+'.'+ext;
    const input=join(temp,f.slug+'.json'),result=join(output,f.slug+'.building.'+ext);
    writeFileSync(input,JSON.stringify(f));
    const cmd=spawnSync(process.env.CHAINFRAME_PYTHON||'python',[join(root,'media','render.py'),'--frame',input,'--output',result],{cwd:root,stdio:'inherit',windowsHide:true});
    if(cmd.status!==0)throw new Error('Could not render '+filename);
    renameSync(result,join(output,filename));
    manifest[f.slug]={digest:f.digest,version,file:filename,sha256:createHash('sha256').update(readFileSync(join(output,filename))).digest('hex')};
    console.log(filename,manifest[f.slug].sha256);
  }
  writeFileSync(join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
}finally{rmSync(temp,{recursive:true,force:true});}
