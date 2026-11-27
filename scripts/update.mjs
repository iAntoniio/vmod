import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,rename,rm,stat,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {basename,dirname,join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {latest,github,repository,installedVersion,installId,releaseFiles,sourceDirs} from '../shared/updates.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const work=join(root,'.vmod-update');
const stage=join(work,'stage');
const backup=join(work,'previous');
const managed=[...releaseFiles,...sourceDirs,'dist','node_modules'];
const journal=join(work,'transaction.json');
const base='http://127.0.0.1:'+Number(process.env.PORT||4317);
async function exists(path) {
  try {await stat(path);return true;} catch(e){if(e.code==='ENOENT')return false;throw e;}
}
function run(command,args,cwd) {
  return new Promise((ok,fail)=>{
    const child=spawn(command,args,{cwd,stdio:'inherit',windowsHide:true});
    child.on('error',fail);
    child.on('exit',code=>code===0?ok():fail(Error(command+' failed ('+code+').')));
  });
}
async function prepare(release) {
  const tree=await (await github('https://api.github.com/repos/'+repository+'/git/trees/'+release.sha+'?recursive=1')).json();
  if(tree.truncated || !Array.isArray(tree.tree))throw Error('Incomplete release tree.');
  const files=tree.tree.filter(e=>e.type==='blob' && (releaseFiles.includes(e.path)||sourceDirs.includes(e.path.split('/')[0])));
  const paths=new Set();
  for(const {path,mode} of files){
    if(!['100644','100755'].includes(mode)||path.split('/').some(s=>!/^\.?[a-z0-9_-][\w.-]*$/i.test(s)||s.endsWith('.')||/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(s))||paths.has(path.toLowerCase()))throw Error('Unsupported release path: '+path);
    paths.add(path.toLowerCase());
  }
  for(const name of [...releaseFiles,'server/index.mjs','scripts/update.mjs','shared/updates.mjs','web/main.jsx']){
    if(!paths.has(name.toLowerCase()))throw Error('Incomplete release: '+name);
  }
  await mkdir(stage,{recursive:true});
  for(let i=0;i<files.length;i+=6){
    const batch=await Promise.allSettled(files.slice(i,i+6).map(async file=>{
      const url='https://raw.githubusercontent.com/'+repository+'/'+release.sha+'/'+file.path.split('/').map(encodeURIComponent).join('/');
      const bytes=Buffer.from(await (await github(url)).arrayBuffer());
      const hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
      if(hash!==file.sha)throw Error('Download verification failed: '+file.path);
      const dest=join(stage,file.path);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,bytes);
    }));
    const failed=batch.find(r=>r.status==='rejected');if(failed)throw failed.reason;
  }
  const manifest=JSON.parse(await readFile(join(stage,'package.json'),'utf8'));
  if(manifest.version!==release.version)throw Error('Version mismatch.');
  for(const args of [['ci','--no-fund','--no-audit'],['run','build']]){
    if(process.platform==='win32')await run('cmd.exe',['/d','/c','npm.cmd',...args],stage);
    else await run('npm',args,stage);
  }
}
async function running(){
  let response;
  try {response=await fetch(base+'/api/health',{signal:AbortSignal.timeout(3000)});}
  catch(e){if(e.cause?.code==='ECONNREFUSED')return false;throw e;}
  const info=await response.json();
  if(info.installation!==installId(root)||info.app!=='void-guard')throw Error('Another installation uses this port. Close it before updating.');
  return true;
}
async function stop(){
  const {token}=await (await fetch(base+'/api/session')).json();
  const r=await fetch(base+'/api/shutdown',{method:'POST',headers:{'Content-Type':'application/json','X-Void-Session':token},body:'{}'});
  if(!r.ok)throw Error('Cannot stop V-Mod.');
  for(let i=0;i<60;i++){await wait(200);if(!await running())return;}
  throw Error('V-Mod is still running.');
}
async function start(){
  const child=spawn(process.execPath,['server/index.mjs'],{cwd:root,detached:true,stdio:'ignore',windowsHide:true});
  await new Promise((ok,fail)=>{child.once('spawn',ok);child.once('error',fail);});
  child.unref();
  for(let i=0;i<60;i++){await wait(250);if(await running())return;}
  throw Error('V-Mod did not restart.');
}
async function restore(transaction){
  // Restore only entries that the interrupted swap actually moved.
  for(const name of [...managed].reverse()){
    const saved=join(backup,name),live=join(root,name);
    if(await exists(saved)){
      await rm(live,{recursive:true,force:true});await rename(saved,live);
    }else if(!transaction.original.includes(name)&&!await exists(join(stage,name))){
      await rm(live,{recursive:true,force:true});
    }
  }
}
async function clean(){
  if(dirname(work)!==root || basename(work)!=='.vmod-update')throw Error('Unexpected staging directory.');
  await rm(work,{recursive:true,force:true});
}
async function update(){
  if(await exists(journal)){
    const transaction=JSON.parse(await readFile(journal,'utf8'));
    if(await running())await stop();
    await restore(transaction);
    if(transaction.wasRunning)await start();
    await clean();
  }else if(await exists(work)) await clean();
  console.log('Checking '+repository+' ...');
  const release=await latest();
  if(!release.available){console.log('V-Mod v'+installedVersion+' is up to date.');return;}
  console.log('Preparing v'+release.version+' ...');
  await prepare(release);
  const wasRunning=await running();
  const original=(await readdir(root)).filter(name=>managed.includes(name));
  const transaction={original,wasRunning};
  await mkdir(backup,{recursive:true});
  await writeFile(journal+'.tmp',JSON.stringify(transaction));
  await rename(journal+'.tmp',journal);
  try{
    if(wasRunning)await stop();
    for(const name of managed){
      if(original.includes(name))await rename(join(root,name),join(backup,name));
      await rename(join(stage,name),join(root,name));
    }
    if(wasRunning)await start();
  }catch(e){
    if(await running())await stop();
    await restore(transaction);
    if(wasRunning)await start();
    await clean();
    throw e;
  }
  // Commit before cleaning up so an interrupted cleanup never rolls back a good update.
  await rm(journal);
  await clean();
  console.log('Updated V-Mod to v'+release.version+'.');
}
const lock=createServer();
try{
  const pipe=process.platform==='win32'?'\\\\.\\pipe\\vmod-update-'+installId(root):join(root,'.vmod-update.sock');
  await new Promise((ok,fail)=>{lock.once('error',fail);lock.listen(pipe,ok);});
  await update();
}catch(e){console.error(e.code==='EADDRINUSE'?'Another updater is already running.':e.message);process.exitCode=1;}
finally{if(lock.listening)lock.close();}
