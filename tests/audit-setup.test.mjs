import test from 'node:test';
import assert from 'node:assert/strict';
import {PermissionsBitField,PermissionFlagsBits as P} from 'discord.js';
import {Store} from '../server/store.mjs';
import {checkPrivate,setupAudit,auditGroups} from '../server/audit-setup.mjs';
import {actions} from '../server/mod-audit.mjs';
import {destinations} from '../shared/audit-routing.mjs';

test('private setup resumes partial creation, switches layouts and preserves manual routes',async t=>{
  const store=new Store(':memory:');t.after(()=>store.close());
  const id='100000000000000001',channels=new Map();
  store.saveConfig({...store.config(),guildId:id});
  store.db.prepare('INSERT INTO mod_routes VALUES(?,?,?)').run(id,'manual','{}');
  let interrupt=true;
  const guild={id,client:{user:{id:'bot'}},members:{fetchMe:async()=>({id:'bot',permissions:new PermissionsBitField(P.Administrator)})},channels:{
    fetch:async i=>channels.get(i),
    create:async options=>{
      if(interrupt&&channels.size===3){interrupt=false;throw Error('disconnected');}
      const cache=new Map(options.permissionOverwrites.map(o=>[o.id,{...o,allow:new PermissionsBitField(o.allow),deny:new PermissionsBitField(o.deny)}]));
      const ch={id:String(channels.size+1),type:options.type,parentId:options.parent,permissionOverwrites:{cache}};
      channels.set(ch.id,ch);return ch;
    }
  }};
  const routes=()=>store.db.prepare('SELECT count(*) n FROM mod_routes').get().n;
  assert.deepEqual(Object.values(auditGroups).flat().sort(),Object.keys(actions).sort());
  await assert.rejects(setupAudit(store,guild,'split',['user']),/disconnected/);
  assert.equal(routes(),1);
  await setupAudit(store,guild,'split',['user']);
  assert.equal(channels.size,10);assert.equal(routes(),6);
  await setupAudit(store,guild,'single',['user']);
  await setupAudit(store,guild,'single',['user']);
  assert.equal(channels.size,12);assert.equal(routes(),2);
  const ch=channels.get('12');
  ch.permissionOverwrites.cache.set('outsider',{id:'outsider',allow:new PermissionsBitField(P.ViewChannel)});
  assert.throws(()=>checkPrivate(ch,guild,[]),/Kanalrechte/);
  await setupAudit(store,guild,'detailed',['user']);
  assert.equal(routes(),9);
  assert.equal(channels.size,28);
});

test('category routes retain manual field visibility, deduplicate and respect disabled events',()=>{
  const routes=[{channel:'public',actions:['timeout'],fields:['user']},{channel:'old',managed:true,actions:['timeout'],fields:['moderator']}];
  const config={main:'public',groups:{timeouts:{enabled:true,target:'main',actions:['timeout']}},profiles:{}};
  const get=()=>destinations(config,'timeouts',['timeout'],routes,'timeout');
  assert.deepEqual(get(),[{channel:'public',fields:['user']}]);
  config.main='private';config.profiles.private=['moderator','reason'];
  assert.deepEqual(get(),[{channel:'private',fields:['moderator','reason']},{channel:'public',fields:['user']}]);
  config.groups.timeouts.enabled=false;assert.deepEqual(get(),[]);
  config.groups.timeouts.enabled=true;config.groups.timeouts.actions=[];assert.deepEqual(get(),[]);
});
