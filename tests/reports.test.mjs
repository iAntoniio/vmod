import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.mjs';
import {addReport,getReport,updateReport,reportCard,reportInteraction} from '../server/reports.mjs';

test('Spanish report form executes a timeout against the reported author and links the audit',async t=>{
  const store=new Store(':memory:');t.after(()=>store.close());
  const guildId='123456789012345678',target='223456789012345678',actor='323456789012345678';
  store.saveConfig({...store.config(),guildId,reportLanguage:'es'});
  const {id}=addReport(store.db,guildId,{id:'423456789012345678',user:target,attachments:[],text:'original',channel:guildId},null,actor,'motivo');
  const record=getReport(store.db,guildId,id);
  for(const [lang,label] of [['de','Maßnahme ergreifen'],['es','Tomar medidas'],['en','Take action']]){
    assert.ok(JSON.stringify(reportCard(guildId,record,lang).components[0].toJSON()).includes(label));
  }
  let timeout,form,result;
  const moderator={id:actor,permissions:{has:()=>true}};
  const guild={id:guildId,ownerId:actor,members:{fetch:async arg=>(arg.user||arg)===actor?moderator:{
    manageable:true,moderatable:true,disableCommunicationUntil:async until=>{timeout=until;}
  }}};
  const i={id:'action',customId:'report:measure:'+id+':timeout',guildId,guild,user:{id:actor},client:{user:{id:'bot'}},
    isButton:()=>true,showModal:async modal=>{form=modal.toJSON();},deferReply:async()=>{},editReply:async p=>{result=p.components[0].toJSON().content;}};
  await reportInteraction(i,store);
  assert.equal(form.title,'Aislamiento');
  await reportInteraction({...i,isButton:()=>false,fields:{getTextInputValue:k=>({text:'Spam',duration:'1d',dm:'no'})[k]}},store);
  assert.ok(timeout>Date.now());assert.match(result,/Correcto/);
  const [event]=getReport(store.db,guildId,id).measures;
  assert.equal(event.user,target);assert.equal(event.reason,'Spam');assert.equal(event.action,'timeout');
});

test('Reports keep original evidence and group distinct reporters within one guild',()=>{
 const s=new Store(':memory:');
 try{
  const source={id:'5',channel:'3',user:'1',name:'Test',attachments:[],text:'Original'};
  const r=addReport(s.db,'a',source,{...source,text:'Antwortkontext'},'2','Erste Meldung');
  addReport(s.db,'a',{...source,text:'Bearbeitet'},null,'2','Wiederholt');
  addReport(s.db,'a',source,null,'4','Zweiter Hinweis');
  const saved=getReport(s.db,'a',r.id);
  assert.equal(saved.entries.length,2);assert.equal(saved.source.text,'Original');
  assert.equal(saved.parent.text,'Antwortkontext');assert.equal(getReport(s.db,'b',r.id),null);
  assert.doesNotThrow(()=>reportCard('a',saved).components[0].toJSON());
 }finally{s.close();}
});
test('Claim, note and resolution preserve ownership and final decision',()=>{
 const s=new Store(':memory:');
 try{
  const {id}=addReport(s.db,'a',{id:'5'},null,'user','Test');
  updateReport(s.db,'a',id,'mod','claim');
  assert.throws(()=>updateReport(s.db,'a',id,'other','claim'));
  updateReport(s.db,'a',id,'other','note','Beleg im Ticket');
  assert.throws(()=>updateReport(s.db,'a',id,'other','close','Nein'));
  const r=updateReport(s.db,'a',id,'mod','close','Kein Verstoß');
  assert.equal(r.notes[0].user,'other');assert.equal(r.decision,'Kein Verstoß');
  assert.throws(()=>updateReport(s.db,'a',id,'mod','close','Noch einmal'));
 }finally{s.close();}
});
