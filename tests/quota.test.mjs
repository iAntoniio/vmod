import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.mjs';

test('Chat und Moderation zählen KI-Anfragen getrennt',()=>{
  const store=new Store(':memory:');
  store.usage('chat-request');store.usage('chat-request');store.usage('request');
  assert.equal(store.countRequests(),1);
  assert.equal(store.countRequests('chat-request'),2);
  store.close();
});
