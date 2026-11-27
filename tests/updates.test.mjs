import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.mjs';
import {updateMonitor} from '../server/updates.mjs';
import {newer, latest} from '../shared/updates.mjs';

test('compare stable versions numerically and pin the manifest to the checked commit',async()=>{
  assert.ok(newer('0.10.0','0.9.9'));
  assert.equal(newer('1.0.0','1.0.0'),false);
  assert.equal(newer('0.1.0','0.2.0'),false);
  assert.throws(()=>newer('latest'));
  const sha='a'.repeat(40), urls=[];
  const result=await latest(async url=>{
    urls.push(url);
    return Response.json(url.includes('/commits/')?{sha}:{name:'void-guard',version:'1.0.0'});
  });
  assert.equal(result.available,true);
  assert.match(urls[1],new RegExp(sha+'/package.json$'));
});

test('Discord opt-out preserves the dashboard alert; restart and newer releases share a rolling 24h slot',async()=>{
  const store=new Store(':memory:');
  try{
    let now=86400000,version='0.3.0';
    const config={...store.config(),guildId:'test',logChannelId:'mod',discordUpdateNotices:false};
    store.saveConfig(config);
    const sent=[];
    const bot={client:{isReady:()=>true},logChannel:async()=>({id:'mod',send:async card=>sent.push(card)})};
    const monitor=()=>updateMonitor(store,bot,async()=>({available:true,version}),()=>now);
    const first=monitor();
    await first.tick();
    assert.ok(first.status().available);
    assert.equal(sent.length,0);
    store.saveConfig({...config,discordUpdateNotices:true});
    await Promise.all([first.tick(),first.tick()]);
    assert.equal(sent.length,1);
    now+=86400000-1;version='0.4.0';
    const second=monitor();await second.tick();
    assert.equal(second.status().version,version);
    assert.equal(sent.length,1);
    now++;await second.tick();assert.equal(sent.length,2);
  }finally{store.close();}
});
