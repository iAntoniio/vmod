import React, {useState} from 'react';
import {Search, X} from 'lucide-react';
import {uiText} from './language';

const sections = [
  [uiText("Moderation"), ['overview','cases','audit','alts','commands']],
  [uiText("Regeln & Schutz"), ['automod','rules','exceptions','learning']],
  [uiText("KI & Betrieb"), ['chat','ai','connections','settings','logs']],
];

export default function Navigation({items, current, pending, go}) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLocaleLowerCase();
  const groups = sections.map(([title, ids]) => [title, ids.map(id => items.find(item => item[0] === id))
    .filter(([id,label]) => [id, label, title].some(value => value.toLocaleLowerCase().includes(term)))]);
  return <nav className="section-menu" aria-label={uiText("Dashboard")}>
    <label className="menu-search"><Search size={15} aria-hidden="true"/>
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)}
        aria-label={uiText("Menü durchsuchen")} placeholder={uiText("Menü durchsuchen")}/>
      {query && <button type="button" onClick={()=>setQuery('')} aria-label={uiText("Suche löschen")}><X size={14}/></button>}
    </label>
    {groups.filter(([,links])=>links.length).map(([title,links])=><section key={title}>
      <h2 className="nav-label">{title}</h2>
      {links.map(([id,label,Icon])=><button key={id} className={'nav-item '+(id===current?'selected':'')}
        aria-current={id===current?'page':undefined} onClick={()=>{setQuery('');go(id);}}>
        <Icon size={18} strokeWidth={1.7}/><span>{label}</span>{id==='cases'&&pending>0&&<b>{pending}</b>}
      </button>)}
    </section>)}
    {!groups.some(([,links])=>links.length>0)&&<p className="menu-empty">{uiText("Kein Menüpunkt gefunden.")}</p>}
  </nav>;
}
