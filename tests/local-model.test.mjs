import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults, configSchema, migrateLocalConfig} from '../server/config.mjs';
import {requestLocalModel} from '../server/ollama.mjs';

test('Legacy exports keep server rules and local models when cloud pricing is retired', () => {
  const legacy = {...defaults, provider:'gemini', model:'gemini-2.5-flash-lite', inputPrice:1, outputPrice:2};
  assert.deepEqual(configSchema.parse(migrateLocalConfig(legacy)), configSchema.parse(defaults));
  const local = {...legacy, provider:'ollama', model:'my-model:latest'};
  assert.equal(migrateLocalConfig(local).model, local.model);
});

test('Remote Ollama aliases never receive the chat payload', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, undefined);
    return Response.json({models:[{name:defaults.model,remote_model:'remote'}]});
  };
  await assert.rejects(requestLocalModel(fetcher, defaults, {messages:[]}, 1000), /lokal installiert/);
  assert.deepEqual(calls,[defaults.ollamaUrl+'/api/tags']);
});
