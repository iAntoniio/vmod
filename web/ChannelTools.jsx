import {uiText} from './language';
import React,{useEffect,useState} from 'react';
import {api} from './api';
import ChannelPicker from './ChannelPicker';
import {filters} from '../shared/automod.mjs';

export default function ChannelTools({draft,setDraft,policy}){
  const [catalog,setCatalog]=useState({channels:[],roles:[]}),[channel,select]=useState(''),[role,setRole]=useState(''),[messages,setMessages]=useState(''),[interval,setIntervalValue]=useState(2),[result,setResult]=useState([]),[error,setError]=useState('');
  useEffect(()=>{api('/catalog').then(setCatalog).catch(e=>setError(e.message));},[]);
  const local=draft.channels?.[channel]||{};
  function update(key,value){
    const next={...local,[key]:value};
    if(value===undefined)delete next[key];
    const channels={...draft.channels,[channel]:next};
    if(!Object.keys(next).length)delete channels[channel];
    setDraft({...draft,channels});setResult([]);
  }
  async function test(){
    setError('');setResult([]);
    try{setResult(await api('/automod/simulate',{channel,role,interval,messages:messages.split(/\r?\n/).filter(Boolean),automod:policy()}));}catch(e){setError(e.message);}
  }
  return <section className="panel automod-master"><h2>{uiText("Kanalregeln und Testbereich")}</h2>
    <ChannelPicker label={uiText("Kanal")} channels={catalog.channels.filter(c=>c.type!==4)} value={channel} onChange={id=>{select(id);setResult([]);}}/>
    {channel&&<><details><summary>{uiText("Abweichende Filter für diesen Kanal")}</summary>{Object.entries(filters).map(([key,r])=><div className="setting-row" key={key}>
      <label>{uiText(r.name)}<select value={local[key]?(local[key].enabled?'on':'off'):'inherit'} onChange={e=>update(key,e.target.value==='inherit'?undefined:{...draft[key],enabled:e.target.value==='on'})}>
      <option value="inherit">{uiText("Servereinstellung")}</option><option value="on">{uiText("Aktiv")}</option><option value="off">{uiText("Aus")}</option></select></label>
      {local[key]?.enabled&&r.initial&&<label>{uiText(r.unit)}<input type="number" required min={r.min} max={r.max} value={local[key].limit} onChange={e=>update(key,{...local[key],limit:Number(e.target.value)})}/></label>}</div>)}
      <label className="field">{uiText("Erlaubte Einladungscodes für diesen Kanal (ersetzen die Serverliste)")}<input key={channel} defaultValue={(local.allowedInvites||[]).join(', ')} placeholder={uiText("Codes durch Komma trennen")} onChange={e=>update('allowedInvites',e.target.value.trim()?e.target.value.split(/[,\s]+/).filter(Boolean):undefined)}/></label>
    </details><details><summary>{uiText("Nachrichtenfolge simulieren")}</summary><label className="field">{uiText("Rolle")}<select value={role} onChange={e=>setRole(e.target.value)}><option value="">{uiText("Normales Mitglied")}</option>{catalog.roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
    <label className="field">{uiText("Abstand in Sekunden")}<input type="number" min="0" max="600" value={interval} onChange={e=>setIntervalValue(Number(e.target.value))}/></label>
    <label className="field">{uiText("Eine Nachricht pro Zeile")}<textarea rows={5} value={messages} onChange={e=>setMessages(e.target.value)}/></label>
    <button type="button" className="btn" disabled={!messages.trim()} onClick={test}>{uiText("Entwurf testen")}</button>
    <ol>{result.map((r,i)=><li key={i}>{r.sec}{" "+uiText("s ·")+" "}{r.result}</li>)}</ol></details></>}{error&&<p role="alert">{error}</p>}</section>;
}