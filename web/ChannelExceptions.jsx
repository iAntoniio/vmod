import React from 'react';
import {Folder,Hash} from 'lucide-react';
import {channelGroups} from '../shared/channel-tree.mjs';
import {uiText} from './language';

export default function ChannelExceptions({channels,ids,query,toggle}){
  const known=new Set(channels.map(c=>c.id));
  const manual=ids.filter(id=>!known.has(id)).map(id=>({id,name:uiText('Manuell hinterlegte ID')}));
  const groups=channelGroups([...channels,...manual],query);
  if(!groups.length)return <p>{uiText('Keine passenden Einträge.')}</p>;
  return <div className="channel-exclusions">{groups.map(group=>{
    const category=group.category||channels.find(c=>c.id===group.key&&c.type===4);
    const full=category&&ids.includes(category.id);
    return <section key={group.key}>
      {category?<label className="category-control"><input type="checkbox" checked={full} onChange={()=>toggle(category.id)}/><Folder size={16}/><strong>{category.name}</strong><small>{uiText('Ganze Kategorie')}</small></label>
        :<strong className="channel-section">{uiText(group.key==='options'?'Manuell hinterlegte ID':'Ohne Kategorie')}</strong>}
      {group.channels.map(c=>{
        const inherited=full||ids.includes(c.parentId);
        return <label className={'channel-choice'+(inherited?' inherited':'')} key={c.id}>
          <input type="checkbox" checked={Boolean(inherited||ids.includes(c.id))} disabled={Boolean(inherited)} onChange={()=>toggle(c.id)}/>
          <Hash size={14}/><span>{c.name}</span>{inherited&&<small>{uiText('Geerbt')}</small>}{!known.has(c.id)&&<small>{c.id}</small>}
        </label>;
      })}
    </section>;
  })}</div>;
}
