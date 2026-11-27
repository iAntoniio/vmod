import {uiText} from './language';
import React,{useEffect,useState} from 'react';
import {api} from './api';
import ChannelPicker from './ChannelPicker';

export default function ChatSettings({config,save,busy}){
  const [channel,setChannel]=useState(config.chatChannel||'');
  const [name,setName]=useState(config.chatName||'VoidBot');
  const [identity,setIdentity]=useState(config.chatIdentity||'Du bist das neugierige Maskottchen von Void. Antworte auf Deutsch, locker und kurz.');
  const [channels,setChannels]=useState([]),[error,setError]=useState('');
  useEffect(()=>{let live=true;api('/catalog').then(d=>{if(live)setChannels(d.channels.filter(c=>c.type===0));}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[]);
  return <><div className="page-heading"><h1>{uiText("KI-Chat")}</h1></div><form className="panel audit-panel" onSubmit={e=>{e.preventDefault();save({chatChannel:channel,chatName:name.trim(),chatIdentity:identity.trim()}).catch(()=>{});}}>
    <ChannelPicker label={uiText("Chatkanal")} optional channels={channels} value={channel} onChange={setChannel}/>
    <p>{uiText("Hier antwortet die KI auf Textnachrichten ohne Erwähnung. „Kein Kanal“ schaltet den Chat aus.")}</p>
    {error&&<p role="alert">{error}</p>}
    <label className="field"><span>{uiText("Name des Charakters")}</span><input required maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
    <label className="field"><span>{uiText("Identität und Schreibstil")}</span><textarea required rows={6} maxLength={4000} value={identity} onChange={e=>setIdentity(e.target.value)}/></label>
    <button className="btn primary" disabled={!!busy||!config.guildId||!name.trim()||!identity.trim()}>{uiText("Chat-Einstellungen speichern")}</button>
  </form></>;
}
