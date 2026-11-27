import {createHash} from 'node:crypto';
import {Events,PermissionFlagsBits as P,ChannelType,ContainerBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,MessageFlags} from 'discord.js';
import {security} from './server-audit.mjs';
import {staffSettings,teamChannel,isTeam} from './team.mjs';
import {recordAudit,notice} from './mod-audit.mjs';

const working=new Set();
const targetsKey=cfg=>createHash('sha256').update([...cfg.targets].sort().join(',')).digest('hex').slice(0,16);
export function channelValue(ch,kind){
  if(kind==='slow')return ch.rateLimitPerUser||0;
  const entry=ch.permissionOverwrites.cache.get(ch.guild.id);
  if(!entry)return 2;
  return entry.deny.has(P.SendMessages)?-1:entry.allow.has(P.SendMessages)?1:0;
}
async function apply(ch,kind,value){
  if(kind==='slow')await ch.setRateLimitPerUser(value,'VoidGuard · Raid-Schutz');
  else if(value===2){
    const entry=ch.permissionOverwrites.cache.get(ch.guild.id);
    if(entry&&entry.allow.bitfield===0n&&entry.deny.bitfield===P.SendMessages)await entry.delete('VoidGuard · Raid-Schutz abgelaufen');
    else if(entry)await ch.permissionOverwrites.edit(ch.guild.id,{SendMessages:null},{reason:'VoidGuard · Raid-Schutz abgelaufen'});
  }else await ch.permissionOverwrites.edit(ch.guild.id,{SendMessages:value===0?null:value===1},{reason:'VoidGuard · Raid-Schutz'});
}
async function fresh(guild,id){
  const ch=await guild.channels.fetch(id,{force:true});
  if(!ch||ch.type!==ChannelType.GuildText)throw Error('Kein Textkanal.');
  return ch;
}
async function audit(store,guild,channel,moderator,reason,ok,status){
  await recordAudit(store,guild,{user:null,channel,moderator,action:'raidControl',reason,ok,status,source:'Server-Audit'});
}
export async function restoreRaid(bot,guild){
  if(working.has(guild.id))return;
  working.add(guild.id);
  try{
    const db=bot.store.db;
    for(const r of db.prepare('SELECT * FROM raid_restore WHERE guild=? AND until<=?').all(guild.id,Date.now())){
      let status;
      try{
        const ch=await fresh(guild,r.channel);
        if(channelValue(ch,r.kind)===r.applied){await apply(ch,r.kind,r.previous);status='Vorherigen Wert wiederhergestellt';}
        else status='Zwischenzeitliche Änderung beibehalten';
      }catch(e){if(e.code!==10003){bot.fail('Raid-Rücksetzung ausstehend',e);continue;}status='Kanal gelöscht';}
      db.prepare('DELETE FROM raid_restore WHERE guild=? AND channel=? AND kind=?').run(guild.id,r.channel,r.kind);
      await audit(bot.store,guild,r.channel,bot.client?.user?.id,'Raid-Schutz abgelaufen',true,status);
    }
  }finally{working.delete(guild.id);}
}
export function registerRaid(bot,client){
  let joins=[],last=0;
  client.on(Events.GuildMemberAdd,async member=>{
    const guild=member.guild;
    if(guild.id!==bot.store.config().guildId)return;
    const cfg=security(bot.store.db,guild.id),now=Date.now();
    if(!cfg.raid)return;
    joins=joins.filter(x=>now-x.time<cfg.seconds*1000&&x.id!==member.id);
    joins.push({time:now,id:member.id});
    if(joins.length<cfg.threshold||now-last<600000)return;
    last=now;
    try{
      const ch=await teamChannel(guild,staffSettings(bot.store.db,guild.id));
      const card=new ContainerBuilder().setAccentColor(0xe7a367).addTextDisplayComponents(t=>t.setContent('## Beitrittsalarm\n'+joins.length+' Accounts in '+cfg.seconds+' Sekunden.\nSchutzkanäle: '+cfg.targets.map(id=>'<#'+id+'>').join(', ')+'\nSlowmode: 10 Sekunden. Sperre: Schreibrecht für @everyone. Dauer jeweils 10 Minuten.'));
      card.addActionRowComponents(new ActionRowBuilder().addComponents(...[['slow','Slowmode aktivieren'],['lock','Kanäle sperren']].map(([k,label])=>new ButtonBuilder().setCustomId('raid:'+k+':'+now+':'+targetsKey(cfg)).setLabel(label).setStyle(ButtonStyle.Secondary))));
      await ch.send({flags:MessageFlags.IsComponentsV2,components:[card],allowedMentions:{parse:[]}});
    }catch(e){last=0;bot.fail('Raid-Alarm fehlgeschlagen',e);}
  });
  const sweep=()=>{if(bot.client!==client||!client.isReady())return;for(const guild of client.guilds.cache.values())restoreRaid(bot,guild).catch(e=>bot.fail('Raid-Rücksetzung',e));};
  client.once(Events.ClientReady,sweep);
  const timer=setInterval(sweep,15000);timer.unref();
  return ()=>clearInterval(timer);
}
export async function raidInteraction(i,store){
  await i.deferReply({flags:MessageFlags.Ephemeral});
  const guild=i.guild;
  try{
    if(!guild||guild.id!==store.config().guildId)throw Error('Falscher Server.');
    const [,kind,time,targets]=i.customId.split(':');
    const cfg=security(store.db,guild.id),team=staffSettings(store.db,guild.id);
    if(!cfg.raid||targets!==targetsKey(cfg)||!['slow','lock'].includes(kind)||Date.now()-Number(time)>600000||i.channelId!==team.channel)throw Error('Dieser Alarm ist abgelaufen.');
    const member=await guild.members.fetch({user:i.user.id,force:true});
    if(!isTeam(member,[...team.roles,...team.adminRoles]))throw Error('Mod-Rolle erforderlich.');
    if(working.has(guild.id))throw Error('Eine Kanaländerung läuft bereits.');
    working.add(guild.id);
    let count=0;const skipped=[];
    try{
      for(const id of cfg.targets){
        try{
          const ch=await fresh(guild,id);
          const perm=kind==='lock'?P.ManageRoles:P.ManageChannels;
          if(!ch.permissionsFor(member)?.has(perm)||!ch.permissionsFor(guild.members.me)?.has(perm))throw Error('Berechtigung fehlt.');
          const previous=channelValue(ch,kind),applied=kind==='lock'?-1:10;
          if(previous===applied||(kind==='slow'&&previous>applied)){skipped.push('<#'+id+'> bereits geschützt');continue;}
          const saved=store.db.prepare('INSERT OR IGNORE INTO raid_restore VALUES(?,?,?,?,?,?)').run(guild.id,id,kind,previous,applied,Date.now()+600000);
          if(!saved.changes){skipped.push('<#'+id+'> bereits eingeplant');continue;}
          await apply(ch,kind,applied);count++;
          await audit(store,guild,id,i.user.id,kind==='lock'?'Schreibsperre':'Slowmode',true,'10 Minuten');
        }catch(e){skipped.push('<#'+id+'> · '+e.message);await audit(store,guild,id,i.user.id,'Raid-Schutz',false,e.message);}
      }
    }finally{working.delete(guild.id);}
    await i.editReply(notice(count+' Kanäle geändert.'+(skipped.length?'\n'+skipped.join('\n').slice(0,1700):'')));
  }catch(e){await i.editReply(notice(e.message));}
}