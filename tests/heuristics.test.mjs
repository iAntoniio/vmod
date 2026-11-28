import test from 'node:test';
import assert from 'node:assert/strict';
import {isExpressiveText,isSpeculativeTone,hasExplicitStyleRule,smoothExpressive} from '../server/heuristics.mjs';

test('gedehnte Schreibweise und Lachen werden erkannt',()=>{
  assert.ok(isExpressiveText('hahaha das ist gut'));
  assert.ok(isExpressiveText('jaaaa genau'));
  assert.ok(!isExpressiveText('Das ist ein normaler Satz.'));
});
test('spekulative Tonbewertung wird erkannt',()=>{
  assert.ok(isSpeculativeTone({verdict:'review',reason:'Respektlos wirkt die Nachricht.'}));
  assert.ok(isSpeculativeTone({verdict:'violation',reason:'Das könnte als Beleidigung gedeutet werden.'}));
  assert.ok(!isSpeculativeTone({verdict:'violation',reason:'Direkte Beleidigung gegen eine Person.'}));
  assert.ok(!isSpeculativeTone({verdict:'review',reason:'Unklarer Link.'}));
});
test('Schreibstil-Regeln werden erkannt',()=>{
  assert.ok(hasExplicitStyleRule([{name:'Caps',description:'Kein Capslock-Spam'}]));
  assert.ok(!hasExplicitStyleRule([{name:'Respekt',description:'Keine Beleidigungen'}]));
});
test('gedehnte Schreibweise wird für die Zweitprüfung vereinfacht',()=>{
  assert.equal(smoothExpressive('jaaaa'),'ja');
  assert.equal(smoothExpressive('hahaha'),'haha');
});
