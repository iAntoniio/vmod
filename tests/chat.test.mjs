import test from 'node:test';
import assert from 'node:assert/strict';
import {chatListener} from '../server/chat.mjs';
test('Configured chat replies without mentions, keeps turn order and ignores other channels and bots',async()=>{
 const client={}, requests=[], replies=[];
 const config={guildId:'g',chatChannel:'chat',chatIdentity:'Freundlich',chatName:'VoidBot',model:'gemma3:4b',ollamaUrl:'http://localhost:11434',dailyRequestLimit:10};
 const store={config:()=>config,usage(){},countRequests:()=>0,audit(){}};
 const listen=chatListener({client,store,ai:{store,fetcher:async(url,opts)=>{if(url.endsWith('/api/tags'))return Response.json({models:[{name:config.model}]});requests.push(JSON.parse(opts.body));return Response.json({message:{content:'Hallo!'}});}}},client);
 const m={guildId:'g',channelId:'chat',author:{username:'Test'},content:'Hi',channel:{sendTyping:async()=>{}},reply:async p=>replies.push(p)};
 await listen({...m,channelId:'other'});await listen({...m,author:{bot:true}});
 await Promise.all([listen(m),listen({...m,content:'Wie gehts?'})]);
 assert.equal(replies.length,2);assert.equal(replies[0].content,'Hallo!');assert.equal(replies[0].components,undefined);assert.match(requests[0].messages[0].content,/Freundlich/);assert.equal(requests[1].messages[2].content,'Hallo!');
 assert.equal(replies[0].allowedMentions.repliedUser,false);
});
