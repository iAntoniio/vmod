import {uiText} from './language';
import React,{useState} from 'react';
import ChannelPicker from './ChannelPicker';
import {api} from './api';

export default function ServerSecurity({guild,channels,settings}){
  const [draft,setDraft]=useState(settings),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  function change(key,value){setDraft(d=>({...d,[key]:value}));setMessage('');}
  function picker(key,label){
    const list=draft[key];
    return <div><ChannelPicker label={label} channels={channels.filter(c=>(key!=='targets'||c.type===0)&&!list.includes(c.id))} value="" onChange={id=>change(key,[...new Set([...list,id])])}/>
    {list.map(id=><button type="button" className="btn" key={id} onClick={()=>change(key,list.filter(x=>x!==id))}>#{channels.find(c=>c.id===id)?.name||id} ×</button>)}</div>;
  }
  async function save(e){e.preventDefault();setBusy(true);try{await api('/mod-audit/security',{guild,settings:draft},'PUT');setMessage(uiText("Gespeichert."));}catch(e){setMessage(e.message);}finally{setBusy(false);}}
  return <form className="panel audit-panel" onSubmit={save}><h2>{uiText("Server-Audit und Raid-Schutz")}</h2>
    <label><input type="checkbox" checked={draft.roles} onChange={e=>change('roles',e.target.checked)}/>{" "+uiText("Vergabe und Entzug von Mitgliedsrollen protokollieren")}</label>
    {picker('sources',uiText("Bearbeitete und gelöschte Nachrichten aus diesen Kanälen protokollieren"))}
    <p>{uiText("Zielkanäle und sichtbare Textfelder wählst du unter Discord-Protokolle. Für Rollenereignisse braucht V-Mod „Audit-Log anzeigen“.")}</p>
    <label><input type="checkbox" checked={draft.raid} onChange={e=>change('raid',e.target.checked)}/>{" "+uiText("Bei gehäuften Beitritten im Mod-Fallkanal alarmieren")}</label>
    {draft.raid&&<><div className="form-grid"><label className="field">{uiText("Beitritte ab")}<input type="number" min="2" max="100" required value={draft.threshold} onChange={e=>change('threshold',Number(e.target.value))}/></label>
    <label className="field">{uiText("Zeitfenster in Sekunden")}<input type="number" min="5" max="600" required value={draft.seconds} onChange={e=>change('seconds',Number(e.target.value))}/></label></div>
    {picker('targets',uiText("Textkanäle für Slowmode oder Schreibsperre"))}
    <p>{uiText("Für Beitrittsalarme im Discord Developer Portal den Server Members Intent einschalten. Nach dem Aktivieren den Bot neu verbinden.")}</p></>}
    <button className="btn primary" disabled={busy}>{uiText("Speichern")}</button><span role="status"> {message}</span></form>;
}