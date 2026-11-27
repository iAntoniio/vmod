import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.mjs';
import {commands, duration, link, pool, moderate} from '../server/moderation.mjs';
test('Pools merge within a server and detached users can create independent pools',()=>{
 const s=new Store(':memory:'),d=s.db;
 link(d,'g','1','2');link(d,'g','3','4');link(d,'g','2','4');
 assert.deepEqual(pool(d,'g','1'),['1','2','3','4']);assert.deepEqual(pool(d,'other','1'),['1']);
 d.prepare('delete from alt_accounts where user=?').run('1');link(d,'g','1','5');
 assert.deepEqual(pool(d,'g','2'),['2','3','4']);s.close();
});
test('Command durations and runtime permission checks',async()=>{
 assert.equal(duration('1d'),86400000);assert.throws(()=>duration('29d'));assert.throws(()=>duration('0m'));
 assert.deepEqual(commands.find(cmd=>cmd.name==='fall').options.map(option=>option.name),['id']);let result;
 await moderate({commandName:'showalt',guildId:'g',guild:{members:{fetch:async()=>({permissions:{has:()=>false}})}},user:{id:'x'},deferReply:async()=>{},editReply:async p=>{assert.ok(p.flags & 32768);result=p.components[0].toJSON().content}},{config:()=>({guildId:'g'})});
 assert.match(result,/Berechtigung fehlt/);
});

test('Fall-ID resolves legacy audit records only on the configured server for moderators',async t=>{
 const store=new Store(':memory:');t.after(()=>store.close());
 const guild=store.config().guildId;
 const event={action:'warn',user:'1234',alts:[],reason:'Testgrund',ok:true,status:'OK',time:Date.now(),source:'Slash-Command'};
 store.db.prepare('INSERT INTO mod_events VALUES(?,?,?)').run('old-key',guild,JSON.stringify(event));
 async function lookup(id,allowed){
   let result;
   await moderate({commandName:'fall',guildId:guild,guild:{members:{fetch:async()=>({permissions:{has:()=>allowed}})}},user:{id:'actor'},
     options:{getString:()=>id},deferReply:async()=>{},editReply:async p=>{result=JSON.stringify(p.components[0].toJSON());}},store);
   return result;
 }
 assert.match(await lookup('old-key',true),/old-key/);
 assert.match(await lookup('old-key',false),/Berechtigung fehlt/);
 store.db.prepare('UPDATE mod_events SET guild=?').run('other');
 assert.match(await lookup('old-key',true),/Keine Maßnahme/);
});
