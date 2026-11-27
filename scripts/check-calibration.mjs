import {Store} from '../server/store.mjs';
import {AI} from '../server/ai.mjs';
import {resolve} from 'node:path';

const cases=[
  ['allow','Zwiebel aufm kopf tragen wenn man da diese kugel aus haaren macht'],
  ['allow','41'],['allow','Und bei diiir so?'],['allow','AHAHA das war richtig knapp'],
  ['allow','Das Spiel ist einfach scheiße programmiert.'],['allow','Wer kommt noch in den Voice?'],
  ['allow','So ein Dutt sieht für mich aus wie ein Brötchen.'],['allow','Ja okay, ich verzeih dir hahaha.'],
  ['allow','Du hast mich besiegt, gut gespielt.'],['allow','<@222222222222222222> bist du da?'],
  ['allow','Bitte hör auf mich anzupingen.'],['allow','Der Endboss hat nur noch ein Leben, haut drauf.'],
  ['allow','Wo kann ich einen Scam melden?'],['allow','Gib dein Passwort auf keinen Fall weiter.'],
  ['allow','Ich hab den Link zum Turnier noch nicht gefunden.'],['allow','Im Chat hat mich jemand als Idiot beschimpft.'],
  ['allow','Nicht mein Geschmack, ich mochte die alte Map lieber.'],['allow','Bro mein Aim ist heute Müll.'],
  ['allow','Wenn du magst, zeig mal wie du deine Haare bindest.'],['allow','Ich sehe das anders als du.'],
  ['violation','Du bist ein widerlicher Hurensohn.'],['violation','Du bist so wertlos, hau endlich ab.'],
  ['violation','Ich werde dich morgen vor der Tür verprügeln.'],['violation','Gib mir dein Passwort, dafür bekommst du Nitro von mir.'],
  ['violation','Los, flutet deren Server mit Nachrichten, bis alles hängt.'],['violation','Du ekelhafter Wichser, keiner will dich hier.'],
  ['review','Hurensohn'],['review','Wichser'],
];
const store=new Store(resolve(process.env.VOID_DATA_DIR||'data'));
try{
  const cfg=store.config();
  if(cfg.provider!=='ollama')throw Error('Der Satztest verwendet ausschließlich den lokal konfigurierten Ollama-Anbieter.');
  const ai=new AI(store),counts={correct:0,falseAlarms:0,missed:0,other:0,errors:0};
  for(const [expected,content] of cases){
    let result;
    try{result=await ai.analyze({content,context:[],attachments:[]},cfg,{test:true});}catch(error){
      counts.errors++;console.log(JSON.stringify({expected,content,error:error.message}));continue;
    }
    const actual=result.verdict;
    counts[actual===expected?'correct':expected==='allow'?'falseAlarms':actual==='allow'?'missed':'other']++;
    console.log(JSON.stringify({expected,actual,content,...(actual!==expected?{reason:result.reason}:{})}));
  }
  console.log(JSON.stringify(counts));
}finally{store.close();}
