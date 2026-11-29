import {ChannelType, OverwriteType, PermissionFlagsBits as P} from 'discord.js';
import {staffSettings} from './team.mjs';
import {emptyRouting} from '../shared/audit-routing.mjs';

export function routing(db,guild){
  const row=db.prepare('SELECT body FROM audit_routing WHERE guild=?').get(guild);
  return row?JSON.parse(row.body):emptyRouting();
}

export function channelRoutes(db,guild){
  return db.prepare('SELECT r.body, EXISTS(SELECT 1 FROM audit_setup s WHERE s.guild=r.guild AND s.channel=r.channel) AS managed FROM mod_routes r WHERE r.guild=? ORDER BY r.channel').all(guild)
    .map(row=>({...JSON.parse(row.body),managed:Boolean(row.managed)}));
}

export const compactGroups = {
  moderation: ['ban','unban','kick','timeout','untimeout'],
  warnings: ['warn'],
  messages: ['messageEdit','messageDelete','delete','purge'],
  roles: ['roleChange'],
  protection: ['raidControl'],
};
export const auditGroups={moderation:['ban','unban','kick'],timeouts:['timeout','untimeout'],warnings:['warn'],messages:['messageEdit'],deletions:['messageDelete','delete'],cleanup:['purge'],roles:['roleChange'],protection:['raidControl']};
const running = new Set();

export function checkPrivate(channel,guild,admins){
  const grants=channel.permissionOverwrites.cache;
  if(!grants.get(guild.id)?.deny.has(P.ViewChannel))throw Error('Der Logbereich ist nicht mehr privat.');
  for(const grant of grants.values()){
    if(grant.allow.has(P.ViewChannel) && grant.id!==guild.client.user.id && !admins.includes(grant.id))
      throw Error('Eine weitere Rolle oder Person kann den Logbereich sehen. Bitte Kanalrechte prüfen.');
  }
}

export async function setupAudit(store,guild,layout,fields){
  if(running.has(guild.id))throw Error('Einrichtung läuft bereits.');
  running.add(guild.id);
  try{
    const me=await guild.members.fetchMe();
    if(!me.permissions.has([P.ManageChannels,P.ManageRoles,P.ViewChannel,P.SendMessages,P.ReadMessageHistory]))
      throw Error('V-Mod braucht Kanäle verwalten, Rollen verwalten sowie Lese- und Schreibrechte.');
    const admins=staffSettings(store.db,guild.id).adminRoles;
    if(admins.includes(guild.id))throw Error('@everyone darf keine Bot-Admin-Rolle sein.');
    const allow=[P.ViewChannel,P.ReadMessageHistory];
    const permissionOverwrites=[
      {id:guild.id,type:OverwriteType.Role,deny:[P.ViewChannel]},
      {id:me.id,type:OverwriteType.Member,allow:[...allow,P.SendMessages]},
      ...admins.map(id=>({id,type:OverwriteType.Role,allow})),
    ];
    const db=store.db;
    async function ensure(key,name,type,parent){
      const row=db.prepare('SELECT channel FROM audit_setup WHERE guild=? AND slot=?').get(guild.id,key);
      let ch;
      if(row)try{ch=await guild.channels.fetch(row.channel,{force:true});}catch(e){if(e.code!==10003)throw e;}
      if(ch){
        checkPrivate(ch,guild,admins);
        if(ch.type!==type || (parent && ch.parentId!==parent))throw Error('Ein eingerichteter Logkanal wurde verschoben. Bitte Zuordnung prüfen.');
        for(const id of admins)if(!ch.permissionOverwrites.cache.get(id)?.allow.has(P.ViewChannel))throw Error('Bitte der neuen Bot-Admin-Rolle im Logbereich Leserechte geben.');
      }else{
        ch=await guild.channels.create({name,type,parent,permissionOverwrites,reason:'V-Mod Audit-Einrichtung'});
        db.prepare('INSERT OR REPLACE INTO audit_setup VALUES(?,?,?)').run(guild.id,key,ch.id);
      }
      return ch;
    }
    const groups=layout==='single'?{all:Object.values(auditGroups).flat()}:layout==='detailed'?auditGroups:compactGroups;
    const routes=[];
    for(const [key,actions] of Object.entries(groups)){
      const category=await ensure((layout==='detailed'?'detailed/':'')+key+'/category','V-Mod · '+key,ChannelType.GuildCategory);
      const channel=await ensure((layout==='detailed'?'detailed/':'')+key+'/log','log-'+key,ChannelType.GuildText,category.id);
      routes.push({channel:channel.id,actions,fields});
    }
    if(store.config().guildId!==guild.id)throw Error('Serverauswahl geändert.');
    const slots=db.prepare("SELECT channel FROM audit_setup WHERE guild=? AND slot LIKE '%/log'").all(guild.id);
    const before=db.prepare('SELECT channel,body FROM mod_routes WHERE guild=?').all(guild.id);
    store.changeSettings(guild.id,'Audit-Einrichtung',{channels:before.filter(r=>slots.some(s=>s.channel===r.channel)).map(r=>r.channel)},{channels:routes.map(r=>r.channel)},()=>{
      const previous=routing(db,guild.id);
      for(const {channel} of slots){
        if(!routes.some(route=>route.channel===channel))db.prepare('DELETE FROM mod_routes WHERE guild=? AND channel=?').run(guild.id,channel);
      }
      for(const route of routes)db.prepare('INSERT OR IGNORE INTO mod_routes VALUES(?,?,?)').run(guild.id,route.channel,JSON.stringify(route));
      const next={...emptyRouting(),profiles:previous.profiles,main:layout==='single'?routes[0].channel:''};
      const actual=channelRoutes(db,guild.id);
      for(const [key,items] of Object.entries(auditGroups)){
        const route=actual.find(r=>r.managed&&items.every(a=>r.actions.includes(a)));
        if(route)next.groups[key]={enabled:true,actions:items,target:layout==='single'?'main':route.channel};
      }
      db.prepare('INSERT OR REPLACE INTO audit_routing VALUES(?,?)').run(guild.id,JSON.stringify(next));
    },'Lokales Dashboard');
    return {channels:routes.map(r=>r.channel)};
  }finally{running.delete(guild.id);}
}
