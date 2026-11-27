import { AuditLogEvent, PermissionFlagsBits } from 'discord.js';
import {recordAudit} from './mod-audit.mjs';
import { pool } from './moderation.mjs';

export async function syncDiscordTimeout(entry,guild,bot){
  if(guild.id!==bot.store.config().guildId || entry.executorId===bot.client?.user.id || !entry.targetId)return;
  const linked=pool(bot.store.db,guild.id,entry.targetId).slice(1);
  const base={key:'discord:'+entry.id,user:entry.targetId,alts:linked,moderator:entry.executorId,reason:entry.reason,ok:true,status:'Ausgeführt',source:'Discord',time:entry.createdTimestamp};
  const action=({[AuditLogEvent.MemberBanAdd]:'ban',[AuditLogEvent.MemberBanRemove]:'unban',[AuditLogEvent.MemberKick]:'kick'})[entry.action];
  if(action){await recordAudit(bot.store,guild,{...base,action});return;}
  if(entry.action!==AuditLogEvent.MemberUpdate)return;
  const change=entry.changes?.find(c=>c.key==='communication_disabled_until');
  if(!change || !entry.targetId || !entry.executorId)return;
  const ids=pool(bot.store.db,guild.id,entry.targetId).slice(1);

  const until=change.new?Date.parse(change.new):null;
  if(change.new && !(until>Date.now()))return;
  await recordAudit(bot.store,guild,{...base,action:until?'timeout':'untimeout',until});
  if(!ids.length)return;
  const actor=await guild.members.fetch({user:entry.executorId,force:true});
  if(!actor.permissions.has(PermissionFlagsBits.ModerateMembers))return;
  for(const id of ids){
    try{
      const member=await guild.members.fetch({user:id,force:true});
      if(!member.moderatable || id===actor.id || (guild.ownerId!==actor.id && actor.roles.highest.comparePositionTo(member.roles.highest)<=0))throw Error('Rollenhierarchie');
      const current=member.communicationDisabledUntilTimestamp||0;
      if(until ? current>=until : !current)continue;
      await member.disableCommunicationUntil(until?new Date(until):null,'Alt-Pool · Discord-Aktion '+entry.id);
      await recordAudit(bot.store,guild,{...base,key:base.key+':'+id,user:id,alts:[entry.targetId,...ids.filter(other=>other!==id)],action:until?'timeout':'untimeout',until,source:'Alt-Synchronisierung'});
      bot.store.audit('Discord-Timeout synchronisiert',entry.targetId+' → '+id+' · '+entry.id);
    }catch(e){
      await recordAudit(bot.store,guild,{...base,key:base.key+':'+id,user:id,alts:[entry.targetId,...ids.filter(other=>other!==id)],action:until?'timeout':'untimeout',until,ok:false,status:e.message,source:'Alt-Synchronisierung'});
      bot.store.audit('Alt-Synchronisierung fehlgeschlagen',id+' · '+e.message,'warn');}
  }
}
