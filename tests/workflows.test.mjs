import test from 'node:test';
import assert from 'node:assert/strict';
import {Collection} from 'discord.js';
import {Store} from '../server/store.mjs';
import {simulate,SpamDetector} from '../server/automod.mjs';
import {addReport,getReport} from '../server/reports.mjs';
import {purge} from '../server/purge.mjs';

test('unsaved channel limits affect only that channel and simulations create no cases',()=>{
  const store=new Store(':memory:');
  try{
    const c=store.config(),channel='111111111111111111';
    const automod={...c.automod,enabled:true,channels:{[channel]:{emoji:{enabled:true,limit:2}}}};
    const input={channel,role:'',messages:['😀😀'],interval:2,automod};
    assert.match(simulate(store,null,input)[0].result,/Emoji-Spam/);
    assert.equal(simulate(store,null,{...input,channel:'222222222222222222'})[0].result,'Kein Treffer');
    assert.equal(store.db.prepare('SELECT COUNT(*) n FROM mod_events').get().n,0);
    const detector=new SpamDetector();
    for(let n=0;n<7;n++){
      const hit=detector.check({id:String(n),content:'😀'.repeat(12),guildId:'g',channelId:'c',author:{id:'u'}},automod,false,100000+n*10000);
      assert.equal(hit.muted,n!==0);
    }
  }finally{store.close();}
});
test('report reads current sanction and appeal together and isolates guilds',()=>{
  const store=new Store(':memory:');
  try{
    const {id}=addReport(store.db,'g',{id:'m',user:'u'},null,'member','Meldung');
    const event={user:'u',reportId:id,action:'timeout',appeal:{status:'Angenommen'}};
    for(const g of ['g','other'])store.db.prepare('INSERT INTO mod_events VALUES(?,?,?)').run('key-'+g,g,JSON.stringify(event));
    const {measures}=getReport(store.db,'g',id);
    assert.equal(measures.length,1);assert.equal(measures[0].appeal.status,'Angenommen');
  }finally{store.close();}
});
test('purge deletes only confirmed preview IDs, skips new pins and records the count once',async()=>{
  const store=new Store(':memory:');
  try{
    store.saveConfig({...store.config(),guildId:'g'});
    const batch=new Collection();
    for(const id of ['1','2','3'])batch.set(id,{id,createdTimestamp:Date.now(),author:{id:'target'},bulkDeletable:true});
    const deleted=[];
    const channel={permissionsFor:()=>({has:()=>true}),messages:{fetch:async opt=>opt.message?batch.get(opt.message):batch},bulkDelete:async ids=>{deleted.push(...ids);return new Set(ids);}};
    const actor={permissions:{has:()=>true}},guild={id:'g',members:{me:{}}};
    const input={guildId:'g',guild,channel,channelId:'c',member:actor,user:{id:'mod'},id:'op',options:{getInteger:k=>k==='anzahl'?2:24,getUser:()=>({id:'target'}),getString:()=>'Spam'},deferReply:async()=>{},editReply:async()=>{}};
    await purge(input,store);assert.deepEqual(deleted,[]);
    batch.get('1').pinned=true;
    const click={...input,customId:'purge:yes:op'};
    await purge({...click,user:{id:'other'}},store);assert.deepEqual(deleted,[]);
    await purge(click,store);await purge(click,store);
    assert.deepEqual(deleted,['2']);
    const event=JSON.parse(store.db.prepare("SELECT body FROM mod_events WHERE key='purge:op'").get().body);
    assert.equal(event.count,1);assert.equal(event.moderator,'mod');
  }finally{store.close();}
});
