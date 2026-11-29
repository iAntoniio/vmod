import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {Events,AuditLogEvent,ChannelType} from 'discord.js';
import {Store} from '../server/store.mjs';
import {registerAudit,security} from '../server/server-audit.mjs';
import {raidInteraction,restoreRaid} from '../server/raid.mjs';

test('Server audit scopes messages to selected channels and keeps content out of unselected route fields',async()=>{
 const store=new Store(':memory:');
 try{
  const guild={id:'g',channels:{fetch:async()=>({guildId:'g',isSendable:()=>true,send:async payload=>sent.push(JSON.stringify(payload.components))})}};
  const sent=[],client=new EventEmitter();
  store.saveConfig({...store.config(),guildId:'g'});
  store.db.prepare('INSERT INTO server_security VALUES(?,?)').run('g',JSON.stringify({...security(store.db,'g'),roles:true,sources:['c']}));
  store.db.prepare('INSERT INTO mod_routes VALUES(?,?,?)').run('g','log',JSON.stringify({channel:'log',actions:['messageDelete'],fields:['reason']}));
  registerAudit({store,fail:(_,e)=>{throw e;}},client);
  const m={id:'x',guildId:'g',guild,channelId:'c',author:{id:'u'},content:'private content'};
  client.emit(Events.MessageDelete,{...m,id:'hidden',channelId:'other'});
  client.emit(Events.MessageDelete,m);
  client.emit(Events.MessageUpdate,m,{...m,editedTimestamp:100,content:'edited'});
  client.emit(Events.GuildAuditLogEntryCreate,{action:AuditLogEvent.MemberRoleUpdate,id:'r',targetId:'u',executorId:'mod',changes:[{key:'$add',new:[{name:'Admin',id:'role'}]}]},guild);
  await new Promise(setImmediate);
  const events=store.db.prepare("SELECT body FROM mod_events WHERE json_extract(body,'$.source')='Server-Audit'").all().map(r=>JSON.parse(r.body));
  assert.equal(events.length,3);assert.equal(events[0].before,'private content');assert.equal(events[0].moderator,null);
  assert.equal(events[1].after,'edited');assert.equal(events[2].moderator,'mod');assert.deepEqual(events[2].roleChanges,[{added:true,id:'role',name:'Admin'}]);assert.equal(events[2].reason,'');assert.equal(sent.length,1);assert.ok(!sent[0].includes('private content'));
 }finally{store.close();}
});
test('Raid slowmode restores a persisted prior value and preserves subsequent manual changes',async()=>{
 const store=new Store(':memory:');
 try{
  store.saveConfig({...store.config(),guildId:'g'});
  const cfg={...security(store.db,'g'),raid:true,targets:['c']};
  store.db.prepare('INSERT INTO server_security VALUES(?,?)').run('g',JSON.stringify(cfg));
  store.db.prepare('INSERT INTO mod_team VALUES(?,?)').run('g',JSON.stringify({channel:'staff'}));
  const member={permissions:{has:()=>true}};
  const ch={id:'c',type:ChannelType.GuildText,rateLimitPerUser:3,permissionsFor:()=>member.permissions,setRateLimitPerUser:async v=>{ch.rateLimitPerUser=v;}};
  const guild={id:'g',members:{fetch:async()=>member,me:member},channels:{fetch:async()=>ch}};
  const i={guild,channelId:'staff',customId:'raid:slow:'+Date.now()+':'+createHash('sha256').update('c').digest('hex').slice(0,16),user:{id:'mod'},deferReply:async()=>{},editReply:async()=>{}};
  for(const manual of [false,true]){
    await raidInteraction(i,store);assert.equal(ch.rateLimitPerUser,10);
    if(manual)ch.rateLimitPerUser=5;
    store.db.exec('UPDATE raid_restore SET until=0');
    await restoreRaid({store},guild);
    assert.equal(ch.rateLimitPerUser,manual?5:3);
  }
 }finally{store.close();}
});