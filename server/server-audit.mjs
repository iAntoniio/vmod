import {z} from 'zod';
import {AuditLogEvent,Events} from 'discord.js';
import {recordAudit} from './mod-audit.mjs';
const channels=z.array(z.string().regex(/^\d{17,20}$/)).max(100);
export const securitySchema=z.object({roles:z.boolean(),sources:channels,raid:z.boolean(),targets:channels,threshold:z.number().int().min(2).max(100),seconds:z.number().int().min(5).max(600)}).strict();
export function security(db,guild){
  const row=db.prepare('SELECT body FROM server_security WHERE guild=?').get(guild);
  return row?JSON.parse(row.body):{roles:false,sources:[],raid:false,targets:[],threshold:10,seconds:60};
}
export function registerAudit(bot,client){
  async function message(action,old,current){
    const m=current||old;
    if(!m.guild||m.guildId!==bot.store.config().guildId||m.author?.bot||m.webhookId)return;
    if(!security(bot.store.db,m.guildId).sources.includes(m.channelId))return;
    if(current&&!old.partial&&old.content===current.content)return;
    const before=old.partial||old.content==null?'Unbekannt':old.content||'[Ohne Text]';
    const after=current?(current.content??'Unbekannt'):undefined;
    await recordAudit(bot.store,m.guild,{action,user:m.author?.id||null,channel:m.channelId,reason:'Nachricht '+m.id,moderator:null,before,after,key:action+':'+m.id+(current?':'+current.editedTimestamp:''),source:'Server-Audit',ok:true,status:'Erfasst'});
  }
  const fail=e=>bot.fail('Server-Audit fehlgeschlagen',e);
  client.on(Events.MessageUpdate,(old,m)=>message('messageEdit',old,m).catch(fail));
  client.on(Events.MessageDelete,m=>message('messageDelete',m).catch(fail));
  client.on(Events.MessageBulkDelete,messages=>{for(const m of messages.values())message('messageDelete',m).catch(fail);});
  client.on(Events.GuildAuditLogEntryCreate,(entry,guild)=>{
    if(entry.action!==AuditLogEvent.MemberRoleUpdate||guild.id!==bot.store.config().guildId||!security(bot.store.db,guild.id).roles)return;
    const roleChanges=(entry.changes||[]).filter(c=>['$add','$remove'].includes(c.key))
      .flatMap(c=>(c.new||c.old||[]).map(r=>({added:c.key==='$add',id:r.id,name:r.name})));
    if(roleChanges.length)recordAudit(bot.store,guild,{key:'roles:'+entry.id,time:entry.createdTimestamp,action:'roleChange',user:entry.targetId,moderator:entry.executorId,executorBot:entry.executor?.bot===true,roleChanges,reason:entry.reason||'',ok:true,status:'Erfasst',source:'Server-Audit'}).catch(fail);
  });
}
