import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Store } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';

test('Local API protects mutations, validates input, persists exclusions and never returns keys',async t=>{
 const store=new Store(':memory:');let paused=0;
 const secrets={status:()=>({discord:false,gemini:false}),set:()=>{}};
 const ai={ready:()=>false,lastError:''};
 const bot={status:()=>({connected:false}),pause:()=>paused++,context:new Map()};
 const app=createApp({store,secrets,ai,bot,root:'.',port:14317});
 const server=app.listen(14317,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 t.after(()=>{server.closeAllConnections();server.close();store.close();});
 const base='http://127.0.0.1:14317';
 assert.equal((await fetch(base+'/api/config',{method:'PUT',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
 const token=(await(await fetch(base+'/api/session')).json()).token;
 const headers={'Content-Type':'application/json','X-Void-Session':token};
 assert.equal((await fetch(base+'/api/config',{method:'PUT',headers:{...headers,Origin:'https://malicious.example'},body:'{}'})).status,403);
 const hostileHost=await new Promise((resolve,reject)=>{const req=http.get(base+'/api/state',{headers:{Host:'malicious.example'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);});assert.equal(hostileHost,403);
 assert.equal((await fetch(base+'/api/config',{method:'PUT',headers,body:JSON.stringify({excludedUsers:['invalid']})})).status,400);
 const saved=await fetch(base+'/api/config',{method:'PUT',headers,body:JSON.stringify({excludedUsers:['223456789012345678']})});assert.equal(saved.status,200);assert.deepEqual(store.config().excludedUsers,['223456789012345678']);assert.equal(paused,1);
 const state=await(await fetch(base+'/api/state')).json();assert.equal(state.config.mode,'shadow');assert.equal(state.secrets.discordToken,undefined);
 assert.equal((await fetch(base+'/api/mode',{method:'POST',headers,body:'{"mode":"active"}'})).status,422);
 const exported=await(await fetch(base+'/api/export')).json();assert.equal(exported.config.mode,'shadow');assert.equal(exported.secrets,undefined);
 const evil=JSON.parse('{"__proto__":{"polluted":true}}');await fetch(base+'/api/config',{method:'PUT',headers,body:JSON.stringify(evil)});assert.equal({}.polluted,undefined);
});

test('Audit history searches all pages, intersects filters and isolates servers',async t=>{
 const store=new Store(':memory:');
 const guild=store.config().guildId;
 const insert=store.db.prepare('INSERT INTO mod_events VALUES(?,?,?)');
 const event={action:'warn',user:'u',moderator:'m',reason:'Beispiel',alts:['a'],ok:false};
 insert.run('old',guild,JSON.stringify(event));
 insert.run('foreign','other',JSON.stringify(event));
 for(let i=0;i<31;i++)insert.run('new'+i,guild,JSON.stringify({...event,alts:[],ok:true,action:'ban'}));
 const port=14318,app=createApp({store,secrets:{},ai:{},bot:{},root:'.',port});
 const server=app.listen(port,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 t.after(()=>{server.closeAllConnections();server.close();store.close();});
 for(const q of ['a','old','u','m','beispiel']){
   const response=await fetch('http://127.0.0.1:'+port+'/api/mod-audit?action=warn&outcome=failure&q='+q);
   assert.equal(response.status,200);
   assert.deepEqual((await response.json()).events.map(e=>e.key),['old']);
 }
});

test('Imported rules append once and never enable automatic actions',async t=>{
  const store=new Store(':memory:');
  const port=14319,server=createApp({store,secrets:{},ai:{},bot:{pause(){}},root:'.',port}).listen(port,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  t.after(()=>{server.closeAllConnections();server.close();store.close();});
  const base='http://127.0.0.1:'+port, token=(await(await fetch(base+'/api/session')).json()).token;
  const before=store.config();
  const input={guild:before.guildId,rules:[{name:'Testregel',description:'Keine Werbung ohne Zustimmung.'}]};
  const submit=()=>fetch(base+'/api/rules/append',{method:'POST',headers:{'content-type':'application/json','x-void-session':token},body:JSON.stringify(input)});
  assert.equal((await submit()).status,200);
  assert.equal((await submit()).status,409);
  assert.deepEqual(store.config().rules.slice(0,-1),before.rules);
  assert.equal(store.config().rules.at(-1).automatic,false);
});

test('Dashboard looks up guild members and joins a third account through the second',async t=>{
 const store=new Store(':memory:'),g='123456789012345678';
 store.saveConfig({...store.config(),guildId:g});
 const ids=['223456789012345678','323456789012345678','423456789012345678'];
 const m={id:ids[0],displayName:'Main Account',user:{username:'main_user'},displayAvatarURL:()=>'https://cdn.discordapp.com/example.png'};
 const guild={members:{cache:new Map(),search:async({query})=>new Map(query==='main'?[[m.id,m]]:[])}};
 const port=14321,server=createApp({store,secrets:{},ai:{},bot:{client:{guilds:{cache:new Map([[g,guild]])},users:{cache:new Map()}}},root:'.',port}).listen(port,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close();store.close();});
 const base='http://127.0.0.1:'+port+'/api';
 const search=await fetch(base+'/members/search?guild='+g+'&q=main');
 assert.deepEqual((await search.json()).members,[{id:m.id,displayName:m.displayName,username:m.user.username,avatar:m.displayAvatarURL()}]);
 const token=(await(await fetch(base+'/session')).json()).token;
 for(const [user,alt] of [[ids[0],ids[1]],[ids[1],ids[2]]]){
   const r=await fetch(base+'/alts',{method:'POST',headers:{'Content-Type':'application/json','X-Void-Session':token},body:JSON.stringify({guild:g,user,alt})});
   assert.equal(r.status,200);
 }
 const {groups}=await(await fetch(base+'/alts')).json();
 assert.deepEqual(groups.map(group=>group.map(a=>a.id)),[ids]);
});
