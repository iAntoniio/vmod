import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import {updateMonitor} from './updates.mjs';
import { Store } from './store.mjs';
import { Secrets } from './secrets.mjs';
import { AI } from './ai.mjs';
import { Bot } from './bot.mjs';
import { createApp } from './app.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dataDir=process.env.VOID_DATA_DIR||join(root,'data');
const port=Number(process.env.PORT||4317);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid PORT.');
const store=new Store(dataDir),secrets=new Secrets(dataDir),ai=new AI(store),bot=new Bot(store,secrets,ai);
const previous=store.config();if(previous.mode==='active'){store.saveConfig({...previous,mode:'shadow'});store.audit('Lernphase nach Neustart','Automatik muss nach jedem Neustart bewusst freigegeben werden.');}
store.prune(store.config().retentionDays);
const updates=updateMonitor(store,bot);
const timer=setInterval(updates.tick,60000);timer.unref();
const app=createApp({updates,store,secrets,ai,bot,root,port,onShutdown:shutdown});
const server=app.listen(port,'127.0.0.1',()=>{
  void updates.tick();
  console.log(`V-Mod is running at http://localhost:${port}`);
  if(process.argv.includes('--open')&&process.platform==='win32')execFile('rundll32.exe',['url.dll,FileProtocolHandler',`http://localhost:${port}`],{windowsHide:true},()=>{});
  store.audit('Dashboard gestartet','Nur auf diesem Rechner erreichbar');
  if(store.config().autoConnect)ai.test().then(()=>bot.connect()).catch(e=>store.audit('Autostart fehlgeschlagen',e.message,'error'));
});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?`Port ${port} is in use. V-Mod may already be running.`:e.message);process.exitCode=1;});
const pruning=setInterval(()=>store.prune(store.config().retentionDays),3600000);pruning.unref();
function shutdown(){updates.close();clearInterval(timer);bot.disconnect();clearInterval(pruning);server.close(()=>{store.close();process.exit(0);});setTimeout(()=>process.exit(0),5000).unref();}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
