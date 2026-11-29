import React,{useState} from 'react';
import {FolderLock,Hash,Layers} from 'lucide-react';
import {api} from './api';
import {uiText} from './language';

export default function AuditSetup({data,guild,refresh}){
  const [layout,setLayout]=useState('single'),[busy,setBusy]=useState(false);
  const [message,setMessage]=useState(''),[error,setError]=useState('');
  const groups=(layout==='split'?data.compactGroups:data.auditGroups)||{};
  const destinations=layout==='single'?{all:Object.values(groups).flat()}:groups;
  async function apply(){
    setBusy(true);setError('');setMessage('');
    try{
      await api('/mod-audit/setup',{guild,layout});
      setMessage(uiText("Zustellung eingerichtet.")+' '+Object.keys(destinations).map(key=>'#log-'+key).join(', '));
      refresh();
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <section className="panel audit-panel audit-wizard">
    <h2><FolderLock size={19}/>{uiText("Private Auditkanäle einrichten")}</h2>
    <fieldset disabled={busy}><legend>{uiText("Aufteilung in Discord")}</legend>
      {[[Hash,'single',uiText("Ein Sammelkanal")],[Layers,'split',uiText("Fünf Kategorien")],[Layers,'detailed',uiText("Acht Kategorien")]].map(([Icon,key,title])=>
        <label key={key}><input type="radio" name="audit-layout" checked={layout===key} onChange={()=>{setLayout(key);setMessage('');setError('');}}/><Icon size={16}/>{title}</label>)}
    </fieldset>
    <ul>{Object.entries(destinations).map(([key,actions])=><li key={key}><strong>#log-{key}</strong><span>{actions.map(a=>uiText(data.actions[a])).join(' · ')}</span></li>)}</ul>
    <p>{uiText("Zugriff haben V-Mod, Discord-Administratoren und die unter Mod-Team gewählten Bot-Admin-Rollen.")}</p>
    <p>{uiText("Beim Wechsel bleibt der alte Kanalverlauf erhalten. Manuell konfigurierte Ziele erhalten weiterhin Logs. Quellen für Nachrichten und Rollen wählst du unter Server-Schutz.")}</p>
    <button className="btn primary" disabled={busy||!guild} onClick={apply}>{busy?uiText("Einrichtung läuft …"):uiText("In Discord einrichten")}</button>
    {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}
