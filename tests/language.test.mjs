import test from 'node:test';
import assert from 'node:assert/strict';

test('Dashboard defaults to English, persists Spanish, and supports native German text', async t => {
  let saved = null;
  let reloads = 0;
  t.mock.method(globalThis, 'fetch', () => { throw Error('Language changes must be local'); });
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:()=>saved, setItem:(key,value)=>{assert.equal(key,'vmod.dashboard.language');saved=value;}
  }});
  globalThis.document = {documentElement:{}};
  globalThis.window = {location:{reload:()=>{reloads++;}}};
  t.after(()=>{delete globalThis.window;delete globalThis.document;delete globalThis.localStorage;});
  const load = step => import('../web/language.js?test='+step);
  const en = await load(1);
  assert.equal(en.uiLocale,'en');
  assert.equal(en.uiText('Übersicht'),'Overview');
  en.changeLanguage('es');
  const es = await load(2);
  assert.equal(document.documentElement.lang,'es');
  assert.equal(es.uiText('Einstellungen'),'Configuración');
  assert.equal(es.uiText('My custom rule'),'My custom rule');
  es.changeLanguage('de');
  const de = await load(3);
  assert.equal(de.uiText('Übersicht'),'Übersicht');
  de.changeLanguage('fr');
  assert.equal(reloads,2);
  saved='invalid';
  assert.equal((await load(4)).uiLocale,'en');
});
