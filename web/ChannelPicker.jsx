import {channelGroups} from '../shared/channel-tree.mjs';
import {uiText} from './language';
import React,{useState,useRef,useId} from 'react';
import {Hash,ChevronDown,Check,Search} from 'lucide-react';

export default function ChannelPicker({label,channels,value,onChange,optional=false,allowManual=true}){
  const [open,setOpen]=useState(false),[search,setSearch]=useState('');
  const trigger=useRef(null),id=useId();
  const current=channels.find(c=>c.id===value);
  const term=search.trim().replace(/^#/,'').toLowerCase();
  const groups=channelGroups(channels.filter(c=>c.type!==4),term);
  const options=[];
  if(allowManual && !optional && /^\d{17,20}$/.test(term)&&!groups.length)options.push({id:term,name:uiText("Kanal-ID übernehmen")});
  if(optional&&!term)options.unshift({id:'',name:uiText("Kein Kanal")});
  if(options.length)groups.unshift({key:'special',channels:options});
  function close(){setOpen(false);trigger.current?.focus();}
  return <div className="vg-channel" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}} onKeyDown={e=>{
    if(e.key==='Escape'&&open){e.preventDefault();close();}
    if(open&&['ArrowDown','ArrowUp'].includes(e.key)){
      const rows=[...e.currentTarget.querySelectorAll('.vg-channel-row')];
      if(!rows.length)return;
      e.preventDefault();const index=rows.indexOf(document.activeElement);
      rows[(index<0?(e.key==='ArrowDown'?0:rows.length-1):(index+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length)].focus();
    }
  }}>
    <span id={id}>{label}</span>
    <button type="button" ref={trigger} className="vg-channel-trigger" aria-labelledby={id+' '+id+'-value'} aria-expanded={open} onClick={()=>{setSearch('');setOpen(!open);}}>
      <Hash size={17}/><strong id={id+'-value'}>{current?.name||value||(optional?uiText("Kein Kanal"):uiText("Kanal auswählen"))}</strong><ChevronDown size={16}/>
    </button>
    {open&&<div className="vg-channel-menu">
      <label className="vg-channel-search"><Search size={16}/><input autoFocus type="search" onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} aria-label={label+" "+uiText("durchsuchen")} placeholder={uiText("Name oder Kanal-ID suchen")} value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <div className="vg-channel-results">{groups.map(g=><div key={g.key}>{(g.name||g.key==='uncategorized')&&<div className="channel-section">{g.name||uiText("Ohne Kategorie")}</div>}{g.channels.map(c=><button type="button" key={c.id} className={'vg-channel-row'+(c.id===value?' chosen':'')} onClick={()=>{onChange(c.id);close();}}>
        <Hash size={15}/><span>{c.name}</span>{c.id===value&&<Check size={16}/>}
      </button>)}</div>)}{!groups.length&&<p>{uiText("Keine Kanäle gefunden.")}</p>}</div>
    </div>}
  </div>;
}
