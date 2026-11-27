import {uiText} from './language';
import React,{useEffect,useId,useState} from 'react';
import {api} from './api';

function Identity({member}){
  return <><img src={member.avatar} alt="" width="36" height="36"/><span><strong>{member.displayName}</strong><small>@{member.username} · {member.id}</small></span></>;
}
export default function MemberSearch({label,guild,value,onChange,exclude,disabled}){
  const id=useId(),[text,setText]=useState(''),[selected,select]=useState(null),[open,setOpen]=useState(false),[reply,setReply]=useState(null),[index,highlight]=useState(-1);
  const term=text.trim();
  useEffect(()=>{
    if(selected&&!value){select(null);setText('');}
  },[value,selected]);
  useEffect(()=>{
    if(!open||!term||selected)return;
    let live=true;
    const timer=setTimeout(async()=>{
      try{
        const data=await api('/members/search?'+new URLSearchParams({q:term,guild}));
        if(live)setReply({term,members:data.members});
      }catch(e){if(live)setReply({term,error:e.message});}
    },220);
    return ()=>{live=false;clearTimeout(timer);};
  },[term,open,guild,selected]);
  function choose(m){select(m);setText('');onChange(m.id);setOpen(false);}
  const ready=reply?.term===term,rows=ready?(reply.members||[]).filter(m=>m.id!==exclude):[];
  return <div className="member-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
    <label htmlFor={id}>{label}</label>
    {selected?<div className="member-choice"><Identity member={selected}/><button type="button" id={id} className="btn" disabled={disabled} onClick={()=>{onChange('');select(null);setText('');}}>{uiText("Ändern")}</button></div>:
    <input id={id} role="combobox" aria-expanded={!!(open&&term)} aria-controls={id+'-list'} aria-autocomplete="list" aria-activedescendant={open&&rows[index]?id+'-'+index:undefined} autoComplete="off" disabled={disabled} placeholder={uiText("Name oder Discord-ID suchen")} value={text} onFocus={()=>setOpen(true)} onChange={e=>{
      const v=e.target.value;setText(v);setOpen(true);highlight(-1);setReply(null);
      onChange(v.trim().match(/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/)?.slice(1).find(Boolean)||'');
    }} onKeyDown={e=>{
      if(e.key==='Escape'){setOpen(false);return;}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);highlight(i=>Math.max(0,Math.min(rows.length-1,i+(e.key==='ArrowDown'?1:-1))));}
      if(e.key==='Enter'&&open&&rows.length){e.preventDefault();choose(rows[index<0?0:index]);}
    }}/>}
    {open&&term&&!selected&&<div className="member-results" id={id+'-list'} role="listbox" aria-label={label}>
      {rows.map((m,i)=><button type="button" role="option" id={id+'-'+i} aria-selected={index===i} key={m.id} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(m)}><Identity member={m}/></button>)}
      {!rows.length&&<small role="status">{!ready?uiText("Suche läuft …"):reply.error||uiText("Keine passenden Mitglieder gefunden.")}</small>}
    </div>}
  </div>;
}
