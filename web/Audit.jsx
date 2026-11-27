import {uiText, uiLocale} from './language';
import ServerSecurity from './ServerSecurity';
import ChannelPicker from './ChannelPicker';
import React,{useEffect,useState} from 'react';
import {api} from './api';

const blank=()=>({channel:'',actions:[],fields:['user','reason']});
function RolePicker({title,roles,selected,onChange}){
  const [search,setSearch]=useState('');
  const q=search.trim().toLowerCase();
  const matches=roles.filter(r=>r.name.toLowerCase().includes(q)||r.id.includes(q));
  return <fieldset className="role-picker"><legend>{title} · {selected.length}{" "+uiText("gewählt")}</legend>
    <input type="search" aria-label={title+" "+uiText("durchsuchen")} placeholder={uiText("Rollenname oder ID suchen")} value={search} onChange={e=>setSearch(e.target.value)}/>
    <div className="role-options">{matches.map(r=><label key={r.id}>
      <input type="checkbox" checked={selected.includes(r.id)} onChange={()=>onChange(selected.includes(r.id)?selected.filter(id=>id!==r.id):[...selected,r.id])}/>
      <span className="role-dot" style={{color:r.color?'#'+r.color.toString(16).padStart(6,'0'):undefined}}>●</span>{r.name}
    </label>)}{!matches.length&&<p>{roles.length?uiText("Keine passende Rolle."):uiText("Keine Rollen geladen. Prüfe die Discord-Verbindung.")}</p>}</div>
  </fieldset>;
}
export default function Audit({guild}){
  const [data,setData]=useState(null),[channels,setChannels]=useState([]),[draft,setDraft]=useState(blank),[page,setPage]=useState(1),[rev,refresh]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [tab,setTab]=useState('history');
  const [query,setQuery]=useState(''),[filters,setFilters]=useState({q:'',action:'',outcome:''});
  function filter(values){setFilters(current=>({...current,...values}));setPage(1);}
  const [roles,setRoles]=useState([]),[team,setTeam]=useState(null);
  useEffect(()=>{
    let live=true;
    api('/catalog').then(d=>{if(live){setChannels(d.channels.filter(c=>[0,5].includes(c.type)));setRoles(d.roles);}}).catch(()=>{});
    return ()=>{live=false;};
  },[guild]);
  useEffect(()=>{
    let live=true;
    api('/mod-audit?'+new URLSearchParams({...filters,page})).then(d=>{if(live)setData(d);}).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false;};
  },[page,rev,guild,filters]);
  useEffect(()=>{
    if(tab!=='history')return;
    const timer=setInterval(()=>refresh(v=>v+1),30000);
    return ()=>clearInterval(timer);
  },[tab]);
  function select(channel){setDraft(data.routes.find(r=>r.channel===channel)||{...blank(),channel});}
  function toggle(group,key){
    setDraft(prev=>({...prev,[group]:prev[group].includes(key)?prev[group].filter(x=>x!==key):[...prev[group],key]}));
  }
  async function save(method){
    setBusy(true);setError('');
    try{await api('/mod-audit/route',{guild,...draft},method);setDraft(blank());refresh(v=>v+1);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const channelName=id=>channels.find(c=>c.id===id)?.name||id;
  return <><div className="page-heading"><h1>{uiText("Moderations-Audit")}</h1><button className="btn" onClick={()=>refresh(v=>v+1)}>{uiText("Aktualisieren")}</button></div>
    {error&&<p role="alert">{error}</p>}
    <nav className="audit-tabs" aria-label={uiText("Audit-Ansicht")}>{[['history',uiText("Verlauf")],['config',uiText("Konfiguration")]].map(([key,label])=><button key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}</nav>
    {data&&tab==='config'&&<><section className="panel audit-panel"><h2>{uiText("Fallbestätigungen für Mods")}</h2>
    <p>{uiText("Hier erscheinen erfolgreiche Maßnahmen als gemeinsame V2-Karte. Für Appeals durchsucht /modfall den Maßnahmenverlauf per Mitglied oder Discord-ID.")}</p>
    <ChannelPicker label={uiText("Mod-Fallkanal")} optional channels={channels.filter(c=>c.type===0)} value={(team||data.team).channel} onChange={channel=>setTeam({...team||data.team,channel})}/>
    <div className="role-pickers">{[['roles',uiText("Mod-Rollen")],['adminRoles',uiText("Bot-Admin-Rollen")]].map(([key,title])=><RolePicker key={key} title={title} roles={roles} selected={(team||data.team)[key]||[]} onChange={ids=>setTeam({...team||data.team,[key]:ids})}/>)}</div>
    <p>{uiText("Mods sehen Moderationsfälle und verknüpfte Accounts. Bot-Admins können zusätzlich Accounts verknüpfen und trennen. Der Head Admin mit Discord-Administratorrecht hat automatisch Zugriff.")}</p>
    <button className="btn primary" disabled={busy||!team} onClick={async()=>{setBusy(true);setError('');try{await api('/mod-audit/team',{guild,...team},'PUT');setData({...data,team});setTeam(null);}catch(e){setError(e.message);}finally{setBusy(false);}}}>{uiText("Mod-Einstellungen speichern")}</button></section><ServerSecurity guild={guild} channels={channels} settings={data.security}/><section className="panel audit-panel"><h2>{uiText("Discord-Protokolle")}</h2>
    <p>{uiText("Wähle pro Kanal die Maßnahmen und die Felder, die dort sichtbar sein sollen. Das Dashboard zeigt auch fehlgeschlagene Maßnahmen.")}</p>
    {data.routes.map(r=><button className="btn" key={r.channel} onClick={()=>select(r.channel)}>#{channelName(r.channel)}{" "+uiText("bearbeiten")}</button>)}
    <ChannelPicker label={uiText("Zielkanal")} channels={channels} value={draft.channel} onChange={select}/>

    {[['actions',uiText("Maßnahmen")],['fields',uiText("Sichtbare Felder")]].map(([group,label])=><fieldset key={group}><legend>{label}</legend>{Object.entries(data[group]).map(([key,title])=><label key={key}><input type="checkbox" checked={draft[group].includes(key)} onChange={()=>toggle(group,key)}/> {uiText(title)}</label>)}</fieldset>)}
    <button className="btn primary" disabled={busy||!guild||!/^\d{17,20}$/.test(draft.channel)||!draft.actions.length||!draft.fields.length} onClick={()=>save('PUT')}>{uiText("Kanal speichern")}</button>
    {data.routes.some(r=>r.channel===draft.channel)&&<button className="btn" disabled={busy} onClick={()=>save('DELETE')}>{uiText("Zustellung deaktivieren")}</button>}</section>
    </>}{data&&tab==='history'&&<section className="panel audit-panel audit-history">
    <div className="audit-scopes">{[['',uiText("Alle Einträge")],['active',uiText("Aktiv")],['settings',uiText("Einstellungen")]].map(([key,label])=><button className="btn" key={key} aria-pressed={(filters.scope||'')===key} onClick={()=>filter({scope:key,action:key==='settings'?'settings':'',outcome:''})}>{label}</button>)}</div>
    <form onSubmit={e=>{e.preventDefault();filter({q:query.trim()});}}>
      <label>{uiText("Fall-ID, Nutzer-ID, Moderator-ID oder Grund")}<input type="search" maxLength={250} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      {filters.scope!=='settings'&&<label>{uiText("Maßnahme")}<select value={filters.action} onChange={e=>filter({action:e.target.value})}><option value="">{uiText("Alle Maßnahmen")}</option>{Object.entries(data.actions).filter(([key])=>filters.scope!=='active'||['timeout','ban'].includes(key)).map(([key,label])=><option key={key} value={key}>{uiText(label)}</option>)}</select></label>}
      {!filters.scope&&<label>{uiText("Ergebnis")}<select value={filters.outcome} onChange={e=>filter({outcome:e.target.value})}><option value="">{uiText("Alle Ergebnisse")}</option><option value="success">{uiText("Erfolgreich")}</option><option value="failure">{uiText("Fehlgeschlagen")}</option></select></label>}
      <button className="btn" type="submit">{uiText("Suchen")}</button>
      <button className="btn" type="button" onClick={()=>{setQuery('');filter({q:'',scope:'',action:'',outcome:''});}}>{uiText("Filter zurücksetzen")}</button>
    </form>{!data.events.length?<p>{uiText("Keine passenden Einträge.")}</p>:data.events.map(e=><EventRow key={e.key} e={e} data={data}/>)}
    {(page>1||data.more)&&<div><button className="btn" disabled={page===1} onClick={()=>setPage(p=>p-1)}>{uiText("Zurück")}</button>{" "+uiText("Seite")+" "}{page} <button className="btn" disabled={!data.more} onClick={()=>setPage(p=>p+1)}>{uiText("Weiter")}</button></div>}</section>}</>;
}

const labels={channel:uiText("Kanal"),roles:uiText("Mod-Rollen"),adminRoles:uiText("Admin-Rollen"),actions:uiText("Maßnahmen"),fields:uiText("Sichtbare Felder"),mode:uiText("Betriebsmodus"),rules:uiText("Regelwerk"),chatIdentity:uiText("KI-Identität"),guildId:uiText("Server"),logChannelId:uiText("Protokollkanal"),autoConnect:uiText("Automatisch verbinden")};
function EventRow({e,data}){
  const setting=e.action==='settings';
  const title=setting?e.reason:(e.name?'@'+e.name:e.user||(e.action==='purge'?uiText("Mehrere Accounts"):uiText("Unbekannt")));
  const detail=setting?uiText("Einstellungen"):data.actions[e.action];
  const state=!e.ok?uiText("Fehlgeschlagen"):e.active?(e.until?uiText("Noch")+" "+Math.max(1,Math.ceil((e.until-Date.now())/60000))+" "+uiText("Min."):uiText("Aktiv")):e.appeal?'Appeal · '+e.appeal.status:'';
  const date=t=>new Date(t).toLocaleString(uiLocale,{dateStyle:'short',timeStyle:'short'});
  function value(v){
    if(v==null)return '—';
    if(typeof v==='boolean')return v?uiText("Ein"):uiText("Aus");
    if(Array.isArray(v))return v.map(x=>typeof x==='object'?JSON.stringify(x):data.fields[x]||data.actions[x]||x).join(', ')||uiText("Keine");
    return String(v)||uiText("Keine");
  }
  const info=setting?{'Quelle':e.source}:{
    ...(e.channel?{Kanal:e.channel}:{}),...(e.reportId?{Meldeakte:e.reportId}:{}),...(e.before!=null?{'Alter Text':e.before}:{}),...(e.after!=null?{'Neuer Text':e.after}:{}),'Fall-ID':e.key,'Nutzer-ID':e.user,'Grund':e.reason||uiText("Ohne Angabe"),'Moderator':e.moderator||uiText("Unbekannt"),
    'Ergebnis':e.status,'Quelle':e.source,...(e.until?{'Ablauf':date(e.until)}:{}),
    ...(e.alts?.length?{'Verknüpfte Accounts':e.alts.join(', ')}:{}),
    ...(e.activeUsers && e.alts?.length?{'Aktuell im Pool':[e.user,...e.alts].map(id=>id+' · '+(e.activeUsers.includes(id)?'aktiv':uiText("kein aktiver Eintrag"))).join('\n')}:{}),
    ...(e.appeal?{'Appeal':e.appeal.status}:{}),
  };
  return <details className="audit-event"><summary><span><strong>{title}</strong><small>{uiText(detail)}{e.active&&e.alts?.length?' · '+e.activeUsers.length+'/'+(1+e.alts.length)+" "+uiText("aktiv"):''}</small></span>
    {state&&<span className={'audit-state '+(!e.ok?'failure':'')}>{state}</span>}<time>{date(e.time)}</time></summary>
    <dl>{Object.entries(info).map(([k,v])=><React.Fragment key={k}><dt>{uiText(k)}</dt><dd>{v}</dd></React.Fragment>)}
    {Object.entries(e.changes||{}).map(([k,v])=><React.Fragment key={k}><dt>{labels[k]||k}</dt><dd>{value(v.before)} → {value(v.after)}</dd></React.Fragment>)}
    {e.appeal&&<><dt>{uiText("Ticket")}</dt><dd><a href={'https://discord.com/channels/'+data.guild+'/'+e.appeal.channel}>{uiText("Ticket öffnen")}</a></dd><dt>{uiText("Bearbeitung")}</dt><dd>{e.appealHistory?.map(a=>a.status+' · '+a.actor+' · '+date(a.time)).join('\n')}</dd></>}
    </dl></details>;
}
