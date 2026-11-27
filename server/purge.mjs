import {SlashCommandBuilder,PermissionFlagsBits as P,MessageFlags,ActionRowBuilder,ButtonBuilder,ButtonStyle,ContainerBuilder} from 'discord.js';
import {notice,recordAudit} from './mod-audit.mjs';
import {staffSettings,isTeam} from './team.mjs';

export const purgeCommand=new SlashCommandBuilder().setName('purge').setDescription('Nachrichten im aktuellen Kanal nach Vorschau entfernen')
  .setDefaultMemberPermissions(P.ManageMessages)
  .addIntegerOption(o=>o.setName('anzahl').setDescription('Maximal zu löschende Nachrichten').setRequired(true).setMinValue(1).setMaxValue(100))
  .addStringOption(o=>o.setName('grund').setDescription('Grund für das Audit').setRequired(true).setMaxLength(350))
  .addUserOption(o=>o.setName('user').setDescription('Nur Nachrichten dieses Accounts'))
  .addIntegerOption(o=>o.setName('stunden').setDescription('Zeitraum in Stunden (Standard 24)').setMinValue(1).setMaxValue(336)).toJSON();
const pending=new Map();
function check(i,store){
  const ch=i.channel;
  if(i.guildId!==store.config().guildId||!ch?.bulkDelete)throw Error('Kein geeigneter Serverkanal.');
  const team=staffSettings(store.db,i.guildId);
  const roles=[...team.roles,...team.adminRoles];
  if(roles.length&&!isTeam(i.member,roles))throw Error('Mod-Rolle erforderlich.');
  const required=[P.ManageMessages,P.ReadMessageHistory,P.ViewChannel];
  if(!ch.permissionsFor(i.member)?.has(required)||!ch.permissionsFor(i.guild.members.me)?.has(required))throw Error('Mod und Bot benötigen Kanalzugriff, Nachrichtenverlauf und Nachrichten verwalten.');
}
export async function purge(i,store){
  await i.deferReply({flags:MessageFlags.Ephemeral});
  try{
    check(i,store);
    if(!i.customId){
      const limit=i.options.getInteger('anzahl',true),hours=i.options.getInteger('stunden')||24;
      const user=i.options.getUser('user')?.id,reason=i.options.getString('grund',true);
      const cutoff=Date.now()-hours*3600000,ids=[];
      let before;
      for(let page=0;page<5&&ids.length<limit;page++){
        const messages=await i.channel.messages.fetch({limit:100,before});
        for(const m of messages.values())if(ids.length<limit&&m.createdTimestamp>cutoff&&!m.pinned&&m.bulkDeletable&&(!user||m.author.id===user))ids.push(m.id);
        const last=messages.last();
        if(messages.size<100||last.createdTimestamp<=cutoff)break;
        before=last.id;
      }
      if(!ids.length)return i.editReply(notice('Keine passenden Nachrichten gefunden.'));
      for(const [k,item] of pending)if(item.expires<Date.now())pending.delete(k);
      pending.set(i.id,{ids,reason,user,guild:i.guildId,channel:i.channelId,actor:i.user.id,expires:Date.now()+120000});
      const card=new ContainerBuilder().addTextDisplayComponents(t=>t.setContent('**Löschung bestätigen**\n<#'+i.channelId+'> · letzte '+hours+' Stunden · '+ids.length+' Treffer'+(user?' · <@'+user+'>':'')+'\n'+reason+'\n-# Bis zu 500 Nachrichten durchsucht. Angeheftete Nachrichten sind ausgenommen.'))
        .addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Jetzt löschen').setStyle(ButtonStyle.Danger).setCustomId('purge:yes:'+i.id),new ButtonBuilder().setLabel('Abbrechen').setStyle(ButtonStyle.Secondary).setCustomId('purge:no:'+i.id)));
      return i.editReply({flags:MessageFlags.IsComponentsV2,components:[card],allowedMentions:{parse:[]}});
    }
    const [,choice,key]=i.customId.split(':');
    const item=pending.get(key);
    if(!item||item.expires<Date.now()||item.actor!==i.user.id||item.guild!==i.guildId||item.channel!==i.channelId)throw Error('Vorschau abgelaufen oder bereits verwendet.');
    pending.delete(key);
    if(choice!=='yes')return i.editReply(notice('Löschung abgebrochen.'));
    let count=0,error;
    try{
      const candidates=[];
      for(const id of item.ids){
        try{const m=await i.channel.messages.fetch({message:id,force:true});if(!m.pinned&&m.bulkDeletable)candidates.push(id);}catch(e){if(e.code!==10008)throw e;}
      }
      check(i,store);
      if(candidates.length)count=(await i.channel.bulkDelete(candidates,true)).size;
    }catch(e){error=e.message;}
    const status=count+' von '+item.ids.length+' gelöscht'+(error?' · '+error:'');
    await recordAudit(store,i.guild,{key:'purge:'+key,action:'purge',user:item.user||null,moderator:i.user.id,ok:!error,status,reason:item.reason,channel:i.channelId,count,source:'Slash-Command'});
    await i.editReply(notice(status));
  }catch(e){await i.editReply(notice(e.message));}
}