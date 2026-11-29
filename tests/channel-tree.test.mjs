import test from 'node:test';
import assert from 'node:assert/strict';
import {channelTree,channelGroups} from '../shared/channel-tree.mjs';
import {excluded} from '../server/policy.mjs';

test('Discord positions survive picker filtering and category searches include threads',()=>{
  const rows=[
    {id:'90',name:'Alpha',type:4,rawPosition:5},{id:'30',name:'Zulu',type:4,rawPosition:2},
    {id:'44',name:'B',type:0,parentId:'30',rawPosition:3},{id:'45',name:'A',type:0,parentId:'30',rawPosition:3},
    {id:'46',name:'Thread',type:11,parentId:'44'},{id:'10',name:'Lobby',type:0},
    {id:'91',name:'Chat',type:0,parentId:'90'}
  ];
  const ordered=channelTree(rows);
  assert.deepEqual(ordered.map(c=>c.id),['10','30','44','46','45','90','91']);
  assert.deepEqual(channelGroups(ordered.filter(c=>c.type!==4),'zulu')[0].channels.map(c=>c.id),['44','46','45']);
  const config={guildId:'g',excludedChannels:['30'],excludedRoles:[],excludedUsers:[]};
  assert.ok(excluded({guildId:'g',channelId:'new',parentId:'30'},config));
  assert.ok(excluded({guildId:'g',channelId:'thread',parentId:'new',categoryId:'30'},config));
});
