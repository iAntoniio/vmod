import React,{useState} from 'react';
import {Bell,ChevronDown,Eraser,FilePenLine,FolderCog,Gavel,Shield,Timer,Trash2,Users} from 'lucide-react';
import {categoryConfig,destinations,emptyRouting} from '../shared/audit-routing.mjs';
import ChannelPicker from './ChannelPicker';
import AuditSetup from './AuditSetup';
import {api} from './api';
import {uiText as t} from './language';

const sections={
  moderation:['Moderation',Gavel],timeouts:['Timeouts',Timer],warnings:['Verwarnungen',Bell],
  messages:['Bearbeitete Nachrichten',FilePenLine],deletions:['Gelöschte Nachrichten',Trash2],
  cleanup:['Nachrichtenbereinigung',Eraser],roles:['Rollen',Users],protection:['Raid-Schutz',Shield]
};
const samples={user:'@Luna',moderator:'@Tonno',channel:'#lobby',caseId:'VM-1042',id:'100000000000000003',alts:'@Nova',time:'14:32',until:'15:32',source:'V-Mod',status:'OK',before:'19:00',after:'20:00'};
const reasons={moderation:'Regelverstoß',timeouts:'Wiederholte Beleidigungen',warnings:'Emoji-Spam',messages:'Nachricht bearbeitet',deletions:'Nachricht entfernt',cleanup:'Nachrichten aufgeräumt',roles:'Mitgliedsrollen geändert',protection:'Raid-Schutz'};

export default function AuditRouting({data,channels,guild,refresh}){
  const saved=data.routing||emptyRouting();
  const [draft,setDraft]=useState(null),[base,setBase]=useState(null),[open,setOpen]=useState(''),[selected,setSelected]=useState('moderation'),[event,setEvent]=useState(''),[preview,setPreview]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const config=draft||saved,groups=data.auditGroups||{},routes=data.routes;
  const name=id=>channels.find(c=>c.id===id)?.name||id;
  function change(next){if(!draft)setBase(saved);setDraft(next);setNotice('');}
  function modify(key,patch){change({...config,groups:{...config.groups,[key]:{...categoryConfig(config,key,groups[key],routes),...patch}}});}
  async function save(){
    setBusy(true);
    try{await api('/mod-audit/routing',{guild,previous:base,routing:config},'PUT');await refresh();setDraft(null);setNotice(t('Gespeichert.'));}
    catch(e){setNotice(e.message);}finally{setBusy(false);}
  }
  const actions=groups[selected]||[],action=actions.includes(event)?event:actions[0];
  const targets=destinations(config,selected,actions,routes,action);
  const target=targets.find(r=>r.channel===preview)||targets[0];
  const hasSetup=!!config.main||routes.length>0;
  return <div className="audit-layout"><div className="audit-config-main">
    <section className="panel audit-panel"><ChannelPicker optional channels={channels} value={config.main} label={t('Hauptkanal')} onChange={main=>change({...config,main})}/></section>
    <section className="panel audit-panel"><h2>{t('Kategorien')}</h2>
      {Object.entries(groups).map(([key,items])=>{
        const [title,Icon]=sections[key],group=categoryConfig(config,key,items,routes);
        const legacy=routes.filter(r=>items.some(a=>r.actions.includes(a)));
        const current=group.target==='main'?config.main:group.target;
        const ids=[...new Set([...(group.target==='existing'?[]:[current].filter(Boolean)),...legacy.filter(r=>group.target==='existing'||!r.managed).map(r=>r.channel)])];
        const problem=group.enabled&&ids.some(id=>channels.find(c=>c.id===id)?.canPost===false);
        const missing=group.enabled&&ids.some(id=>channels.length&&!channels.some(c=>c.id===id));
        const options=[{id:'main',name:t('Hauptkanal')+(config.main?' · #'+name(config.main):'')},...(legacy.length?[{id:'existing',name:legacy.map(r=>'#'+name(r.channel)).join(' · ')}]:[]),...channels];
        return <div className="routing-row" key={key}><div className="routing-line">
          <button className="routing-name" aria-expanded={open===key} onClick={()=>{setOpen(open===key?'':key);setSelected(key);setEvent('');}}><Icon size={18}/><span>{t(title)}</span><ChevronDown size={14}/></button>
          <ChannelPicker label={t(title)+' · '+t('Zielkanal')} channels={options} value={group.target} onChange={value=>{modify(key,{target:value});setSelected(key);}}/>
          <button className={'switch '+(group.enabled?'on':'')} role="switch" aria-label={t(title)} aria-checked={group.enabled} onClick={()=>modify(key,{enabled:!group.enabled})}><span/></button>
        </div>{group.target!=='existing'&&ids.some(id=>id!==current)&&<small>{t('Zusätzliche Kanalziele')} · {ids.filter(id=>id!==current).map(id=>'#'+name(id)).join(', ')}</small>}{problem&&<small className="routing-error">{t('Lesen oder Senden fehlt.')} {ids.filter(id=>channels.find(c=>c.id===id)?.canPost===false).map(id=>'#'+name(id)).join(', ')}</small>}{missing&&<small className="routing-error">{t('Zielkanal nicht gefunden.')}</small>}{group.enabled&&!ids.length&&<small>{t('Kein Zielkanal gewählt.')}</small>}
        {open===key&&<div className="routing-events">{items.map(a=><label key={a}><input type="checkbox" checked={group.actions.includes(a)} onChange={()=>modify(key,{actions:group.actions.includes(a)?group.actions.filter(x=>x!==a):[...group.actions,a]})}/>{t(data.actions[a])}</label>)}</div>}</div>;
      })}
    </section>
    <details className="panel audit-panel" key={hasSetup?'configured':'new'} open={!hasSetup||undefined}><summary><FolderCog size={16}/> {t('Einrichtung ändern')}</summary><AuditSetup data={data} guild={guild} refresh={refresh}/></details>
    </div><aside className="panel audit-panel routing-preview"><h2>{t('Log-Vorschau')}</h2>
      <label>{t('Maßnahme')}<select value={action||''} onChange={e=>setEvent(e.target.value)}>{actions.map(a=><option key={a} value={a}>{t(data.actions[a])}</option>)}</select></label>
      {target?<><ChannelPicker label={t('Zielkanal')} allowManual={false} value={target.channel} onChange={setPreview} channels={[...channels.filter(c=>targets.some(r=>r.channel===c.id)),...targets.filter(r=>!channels.some(c=>c.id===r.channel)).map(r=>({id:r.channel,name:r.channel}))]}/>
        <article className="routing-card"><strong>{t(data.actions[action])}</strong>{target.fields.filter(k=>!['before','after'].includes(k)||action==='messageEdit'||k==='before'&&action==='messageDelete').filter(k=>k!=='until'||action==='timeout').map(k=><div key={k}><small>{t(data.fields[k])}</small><span>{k==='reason'?t(reasons[selected]):samples[k]}</span></div>)}</article>
        <details><summary>{t('Sichtbare Felder')} · #{name(target.channel)}</summary><div className="routing-events">{Object.entries(data.fields).map(([k,label])=><label key={k}><input type="checkbox" checked={target.fields.includes(k)} disabled={target.fields.length===1&&target.fields[0]===k} onChange={()=>change({...config,profiles:{...config.profiles,[target.channel]:target.fields.includes(k)?target.fields.filter(x=>x!==k):[...target.fields,k]}})}/>{t(label)}</label>)}</div></details>
      </>:<p>{t('Für dieses Ereignis ist keine Zustellung aktiv.')}</p>}
      {draft&&<div className="routing-save"><button className="btn primary" disabled={busy||!guild} onClick={save}>{t('Speichern')}</button><button className="btn" disabled={busy} onClick={()=>{setDraft(null);setNotice('');}}>{t('Verwerfen')}</button></div>}
      {notice&&<p role="status">{notice}</p>}
    </aside></div>;
}
