import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.mjs';
import {addReport,getReport,updateReport,reportCard} from '../server/reports.mjs';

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
