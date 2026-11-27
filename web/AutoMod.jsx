import {uiText} from './language';
import ChannelTools from './ChannelTools';
import React,{useState} from 'react';
import {filters,defaultAutoMod} from '../shared/automod.mjs';

export default function AutoMod({config,save,busy}){
  const [draft,setDraft]=useState(()=>config.automod||defaultAutoMod);
  const [words,setWords]=useState(draft.words.join('\n'));
  const [lists,setLists]=useState(()=>Object.fromEntries(['blockedDomains','allowedDomains','allowedInvites'].map(k=>[k,draft[k].join('\n')])));
  function listField(key,label,placeholder){
    return <label className="field"><span>{label}</span><textarea rows={3} value={lists[key]} placeholder={placeholder} onChange={e=>setLists({...lists,[key]:e.target.value})}/></label>;
  }
  const [error,setError]=useState('');
  const setRule=(key,patch)=>setDraft(d=>({...d,[key]:{...d[key],...patch}}));
  function policy(){
    const list=[...new Set(words.split(/\r?\n/).map(w=>w.trim().toLowerCase()).filter(Boolean))];
    if(list.length>250||list.some(w=>w.length>80)){throw Error(uiText("Maximal 250 Einträge mit je 80 Zeichen."));}
    const entries=Object.fromEntries(Object.entries(lists).map(([k,v])=>[k,[...new Set(v.split(/\s+/).filter(Boolean).map(x=>k==='allowedInvites'?x.replace(/^(?:https?:\/\/)?(?:discord\.gg\/|discord\.com\/invite\/)/i,'').replace(/\/$/,''):x.toLowerCase()))]]));
    if([...entries.blockedDomains,...entries.allowedDomains].some(x=>! /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i.test(x))){throw Error(uiText("Domains bitte ohne https:// und ohne Pfad eingeben."));}
    return {...draft,...entries,words:list};
  }
  async function submit(e){e.preventDefault();setError('');try{await save({automod:policy()});}catch(e){setError(e.message);}
  }
  return <form onSubmit={submit}>
    <div className="page-heading"><div><h1>{uiText("AutoMod")}</h1><p>{uiText("Feste Chatregeln mit passenden Warnungen. Sie gelten auch in der KI-Lernphase. „Pausiert“ stoppt die Prüfung.")}</p></div><button className="btn primary" disabled={!!busy}>{uiText("Speichern")}</button></div>
    <section className="panel automod-master"><label><input type="checkbox" checked={draft.enabled} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/>{" "+uiText("AutoMod aktivieren")}</label><p>{uiText("Die Teamrollen aus Moderations-Audit → Konfiguration sind automatisch ausgenommen. Ohne Rollenauswahl gilt „Mitglieder moderieren“. Discord-Administratoren sind immer ausgenommen.")}</p><p>{uiText("Die KI formuliert einen Hinweis zum Treffer und erwähnt die Person im Kanal. Für dieselbe Person höchstens ein Hinweis pro Kanal in 30 Sekunden.")}</p></section>
    <div className="rule-grid">{Object.entries(filters).map(([key,r])=><section className="panel rule-card" key={key}>
      <h3><label><input type="checkbox" checked={draft[key].enabled} onChange={e=>setRule(key,{enabled:e.target.checked})}/> {uiText(r.name)}</label></h3>
      {r.initial?<label className="field"><span>{uiText(r.unit)}{" "+uiText("· Warnung ab")}</span><input type="number" required min={r.min} max={r.max} value={draft[key].limit} onChange={e=>setRule(key,{limit:e.target.value===''?'':Number(e.target.value)})}/></label>
      :key==='domains'?<>{listField('blockedDomains',uiText("Domains sperren · inklusive Subdomains"),'beispiel.de')}{listField('allowedDomains',uiText("Ausnahmen von der Domain-Sperre"),'hilfe.beispiel.de')}</>
      :key==='invite'?listField('allowedInvites',uiText("Erlaubte Einladungslinks oder Codes"),'discord.gg/dein-server')
      :key==='blocked'?<label className="field"><span>{uiText("Ein Wort oder Ausdruck pro Zeile")}</span><textarea rows={5} value={words} onChange={e=>setWords(e.target.value)} placeholder={uiText("Wort oder Ausdruck")}/></label>:null}
      <small>{uiText("Beispielhinweis")}</small><p>{uiText(r.warning)}</p></section>)}</div>{error&&<p role="alert">{error}</p>}
    <ChannelTools draft={draft} setDraft={setDraft} policy={policy}/>
  </form>;
}
