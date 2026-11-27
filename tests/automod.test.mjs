import test from 'node:test';
import assert from 'node:assert/strict';
import {SpamDetector,autoModerate} from '../server/automod.mjs';
import {defaultAutoMod} from '../shared/automod.mjs';
import {Store} from '../server/store.mjs';

function fixture(){
 const c=structuredClone(defaultAutoMod),detector=new SpamDetector(),now=Date.now();
 let n=0;
 return {c,check(content,patch={},edit=false,at=now){
   return detector.check({guildId:'g',channelId:'c',author:{id:'u'},id:String(++n),content,...patch},c,edit,at);
 }};
}
test('Emoji threshold counts graphemes and Discord emojis, and suppresses repeated warnings',()=>{
 const {check,c}=fixture();c.emoji.limit=3;
 assert.equal(check('👨‍👩‍👦🇩🇪'),null);
 assert.deepEqual(check('👨‍👩‍👦🇩🇪<a:yay:1234>'),{rule:'emoji',muted:false});
 assert.equal(check('👍🏽👍🏽👍🏽').muted,true);
});
test('Flood, repeats and pings respect channel, user, edits and time window',()=>{
 let {check,c}=fixture();c.repeat.limit=3;
 check('Hallo',{id:'1'});check('HALLO',{id:'1'},true);check('hallo',{channelId:'other'});
 assert.equal(check('hallo'),null);assert.equal(check(' Hallo ').rule,'repeat');
 ({check,c}=fixture());c.flood.limit=3;
 check('A');check('B');assert.equal(check('C').rule,'flood');
 ({check,c}=fixture());c.ping.limit=2;
 const now=Date.now();check('<@123>',{},false,now);
 assert.equal(check('<@&456>',{},false,now+12000),null);
 assert.equal(check('<@!123>',{},false,now+13000).rule,'ping');
});
test('Word boundaries, invite exceptions, subdomains, caps, spoilers and mass mentions',()=>{
 const f=fixture();f.c.words=['Mist'];assert.equal(f.check('Mistkäfer'),null);assert.equal(f.check('MIST!').rule,'blocked');
 for(const [key,text,allowed] of [
   ['invite','https://discord.com/invite/bad','discord.gg/good'],
   ['domains','foo.example.com','hilfe.example.com'],
   ['caps','DAS IST EIN SEHR LANGER SATZ','GG'],
   ['mass','Hallo @everyone','Hallo @jemand'],
   ['spoiler','||a|| ||b||','||abc||'],
 ]){
   const {c,check}=fixture();c[key].enabled=true;c.spoiler.limit=2;c.allowedInvites=['good'];c.blockedDomains=['example.com'];c.allowedDomains=['hilfe.example.com'];
   assert.equal(check(allowed),null);assert.equal(check(text).rule,key);
 }
});
test('AutoMod warns with matching text, mentions only the author in channel and records one audit case',async()=>{
 const store=new Store(':memory:'),c=store.config();c.guildId='guild';c.automod.enabled=true;c.automod.words=['platzhalter'];store.saveConfig(c);
 const bot={store,spam:new SpamDetector()},sent=[];
 const m={guildId:'guild',guild:{id:'guild',name:'Test'},member:{permissions:{has:()=>false},roles:{cache:new Map()}},channelId:'room',channel:{send:async p=>{assert.deepEqual(p.allowedMentions.users,['u']);sent.push(p.components[0].toJSON().content);}},id:'1',author:{id:'u',send:async()=>{throw Error();}},content:'Platzhalter!',reply:async payload=>sent.push(payload.components[0].toJSON().content)};
 assert.equal(await autoModerate(bot,m),true);assert.equal(await autoModerate(bot,{...m,id:'2'}),true);
 assert.deepEqual(sent,['<@u> Bitte lass diesen Ausdruck hier im Chat weg.']);
 assert.equal(store.db.prepare("SELECT count(*) n FROM mod_events WHERE json_extract(body,'$.source')='AutoMod'").get().n,1);
 const answer='Bitte verwende diesen Ausdruck hier nicht mehr.';
 bot.ai={store,secrets:{get:()=>''},fetcher:async(_url,opts)=>{
   if(_url.endsWith('/api/tags'))return Response.json({models:[{name:c.model}]});
   assert.ok(opts.body.includes('Blockierte Wörter'));assert.ok(!opts.body.includes('Platzhalter!'));
   return Response.json({message:{content:answer}});
 }};
 await autoModerate(bot,{...m,id:'3',channelId:'other'});
 assert.equal(sent.at(-1),'<@u> '+answer);
 c.mode='paused';store.saveConfig(c);assert.equal(await autoModerate(bot,m),false);store.close();
});

test('AutoMod uses the current team mapping before counting and before sending',async()=>{
 const store=new Store(':memory:');
 try{
   const c=store.config();c.guildId='guild';c.automod.enabled=true;c.automod.words=['probe'];store.saveConfig(c);
   const saveRoles=(roles,adminRoles)=>store.db.prepare('INSERT OR REPLACE INTO mod_team VALUES(?,?)').run('guild',JSON.stringify({roles,adminRoles}));
   saveRoles(['mod'],['admin']);
   const member={permissions:{has:()=>false},roles:{cache:new Map()}};
   const m={id:'1',content:'probe',guildId:'guild',guild:{id:'guild'},member,channelId:'room',channel:{send:()=>assert.fail('Team gepingt')},author:{id:'actor'}};
   const bot={store,spam:new SpamDetector()};
   for(const role of ['mod','admin']){
     member.roles.cache=new Map([[role,{}]]);
     assert.equal(await autoModerate(bot,m),false);
   }
   member.roles.cache.clear();member.permissions.has=()=>true;
   assert.equal(await autoModerate(bot,m),false);
   assert.equal(bot.spam.users.size,0);
   member.permissions.has=()=>false;
   bot.ai={store,secrets:{get:()=>''},fetcher:async()=>{
     member.roles.cache.set('neu',{});saveRoles(['neu'],[]);
     throw Error('offline');
   }};
   await autoModerate(bot,m);
   assert.equal(store.db.prepare("SELECT count(*) n FROM mod_events WHERE json_extract(body,'$.source')='AutoMod'").get().n,0);
 }finally{store.close();}
});
