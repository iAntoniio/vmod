import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.mjs';
import {handleAppeal,recordAudit} from '../server/mod-audit.mjs';
test('Public audit posts only selected fields, once, after successful matching actions',async()=>{
 const s=new Store(':memory:'),sent=[];
 const guild={id:'g',channels:{fetch:async()=>({guildId:'g',isSendable:()=>true,send:async p=>sent.push(JSON.stringify(p.components[0].toJSON()))})}};
 s.db.prepare('INSERT INTO mod_routes VALUES(?,?,?)').run('g','c',JSON.stringify({channel:'c',actions:['ban'],fields:['user','reason']}));
 const event={key:'1',action:'ban',user:'100',moderator:'SECRET_MOD',alts:['SECRET_ALT'],reason:'Spam',status:'OK',ok:true,source:'Slash-Command'};
 await recordAudit(s,guild,event);await recordAudit(s,guild,event);await recordAudit(s,guild,{...event,key:'2',ok:false});await recordAudit(s,guild,{...event,key:'3',action:'kick'});
 assert.equal(sent.length,1);assert.match(sent[0],/Spam/);assert.doesNotMatch(sent[0],/SECRET/);assert.equal(s.db.prepare('select count(*) n from mod_events').get().n,3);s.close();
});

test('Active cases use the latest successful action, expiry and guild isolation',()=>{
 const store=new Store(':memory:');
 const put=store.db.prepare('INSERT INTO mod_events VALUES(?,?,?)');
 const now=Date.now();
 function add(key,guild,user,action,time,ok=true,until=null){
   put.run(key,guild,JSON.stringify({user,action,time:now+time,until,ok}));
 }
 add('old','g','a','timeout',-1000,true,now+60000);
 add('failed','g','a','untimeout',-500,false);
 add('ban','g','b','ban',-400);
 add('expired','g','c','timeout',-1000,true,now-1);
 add('foreign','other','a','untimeout',-100);
 const keys=()=>store.db.prepare('SELECT key FROM active_mod_events WHERE guild=? ORDER BY key').all('g').map(r=>r.key);
 assert.deepEqual(keys(),['ban','old']);
 add('removed','g','a','untimeout',-100);
 add('unban','g','b','unban',-100);
 assert.deepEqual(keys(),[]);
 store.close();
});
test('Appeal can be linked and decided once by staff inside its ticket',async()=>{
 const store=new Store(':memory:'),guild='123456789012345678';
 store.saveConfig({...store.config(),guildId:guild});
 const key='interaction:user';
 const e={key,user:'123',action:'ban',alts:[],time:Date.now(),source:'Discord',ok:true,status:'OK'};
 store.db.prepare('INSERT INTO mod_events VALUES(?,?,?)').run(key,guild,JSON.stringify(e));
 async function click(action,channelId,allowed=true){
   await handleAppeal({guildId:guild,channelId,user:{id:'staff'},customId:'appeal:'+action+':'+key,
     guild:{members:{fetch:async()=>({permissions:{has:()=>allowed}})}},
     deferUpdate:async()=>{},editReply:async p=>p.components[0].toJSON(),followUp:async()=>{}},store);
   return JSON.parse(store.db.prepare('SELECT body FROM mod_events WHERE key=?').get(key).body);
 }
 assert.equal((await click('link','ticket',false)).appeal,undefined);
 assert.equal((await click('link','ticket')).appeal.status,'Offen');
 assert.equal((await click('accept','wrong')).appeal.status,'Offen');
 assert.equal((await click('reject','ticket')).appeal.status,'Abgelehnt');
 assert.equal((await click('accept','ticket')).appealHistory.length,2);
 store.close();
});
test('Setting changes record the actual differences and roll back together',()=>{
 const store=new Store(':memory:'),guild='123456789012345678';
 const c={...store.config(),guildId:guild};store.saveConfig(c,'Lokales Dashboard');
 store.saveConfig({...c,timeoutMinutes:11},'Lokales Dashboard');
 store.saveConfig({...c,timeoutMinutes:11},'Lokales Dashboard');
 const rows=store.db.prepare('SELECT body FROM mod_events ORDER BY rowid').all();
 assert.equal(rows.length,2);
 assert.deepEqual(JSON.parse(rows[1].body).changes,{timeoutMinutes:{before:c.timeoutMinutes,after:11}});
 assert.throws(()=>store.changeSettings(guild,'Test',{},c,()=>{throw Error('Fehler');}));
 assert.equal(store.db.prepare('SELECT count(*) n FROM mod_events').get().n,2);
 store.close();
});
