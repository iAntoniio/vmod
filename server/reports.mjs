import {ApplicationCommandType,ActionRowBuilder,ButtonBuilder,ButtonStyle,ContainerBuilder,MessageFlags,ModalBuilder,TextInputBuilder,TextInputStyle,escapeMarkdown} from 'discord.js';
import {notice} from './mod-audit.mjs';
import {measureNames,measureStatus,reportText} from '../shared/report-language.mjs';
import {moderate} from './moderation.mjs';
import {staffSettings,isTeam,teamChannel} from './team.mjs';

export const reportCommand={name:'Nachricht melden',type:ApplicationCommandType.Message};
const pending=new Map(), deliveries=new Map();
const privateReply=text=>notice(text,MessageFlags.Ephemeral);
const clip=(value,max)=>escapeMarkdown(String(value||'')).slice(0,max);
const capture=m=>({id:m.id,user:m.author.id,name:m.author.username,text:m.content||'',channel:m.channelId,
  at:m.createdTimestamp,attachments:[...m.attachments.values()].map(a=>({name:a.name,url:a.url}))});
export function getReport(db,guild,id){
  const row=db.prepare('SELECT body FROM reports WHERE guild=? AND id=?').get(guild,id);
  if(!row)return null;
  const report=JSON.parse(row.body);
  report.measures=db.prepare("SELECT key,body FROM mod_events WHERE guild=? AND json_extract(body,'$.reportId')=? ORDER BY rowid").all(guild,id).map(row=>({...JSON.parse(row.body),key:row.key}));
  return report;
}
function save(db,guild,r){
  const {measures,...body}=r;
  db.prepare('INSERT INTO reports VALUES(?,?,?) ON CONFLICT(guild,id) DO UPDATE SET body=excluded.body').run(guild,r.id,JSON.stringify(body));
}
export function addReport(db,guild,snapshot,parent,user,reason){
  const id='M-'+snapshot.id;
  const r=getReport(db,guild,id)||{id,source:snapshot,parent,status:'Offen',entries:[],notes:[],created:Date.now()};
  if(!r.entries.some(e=>e.user===user)){
    r.entries.push({user,reason,at:Date.now()});
    save(db,guild,r);
  }
  return r;
}
export function updateReport(db,guild,id,user,op,text){
  const r=getReport(db,guild,id);
  if(!r)throw Error('Meldung nicht gefunden.');
  if(r.status==='Abgeschlossen')throw Error('Der Fall ist bereits abgeschlossen.');
  if(op==='claim'){
    if(r.owner&&r.owner!==user)throw Error('Ein anderer Mod bearbeitet den Fall bereits.');
    r.owner=user;r.status='In Bearbeitung';
  }else if(op==='note'||op==='close'){
    if(!text?.trim())throw Error('Bitte Text eingeben.');
    if(op==='close'){
      if(r.owner&&r.owner!==user)throw Error('Nur der zuständige Mod kann diesen Fall abschließen.');
      r.owner=user;r.status='Abgeschlossen';r.decision=text.trim();r.closed=Date.now();
    }else r.notes.push({user,text:text.trim(),at:Date.now()});
  }else throw Error('Unbekannte Aktion.');
  save(db,guild,r);return r;
}
export function reportCard(guild,r,lang='de'){
  const t=key=>reportText(lang,key);
  const s=r.source;
  const card=new ContainerBuilder().setAccentColor(r.status==='Abgeschlossen'?0x648b78:0x9382ed);
  const line=text=>card.addTextDisplayComponents(t=>t.setContent(text));
  line(('## '+t("Mitgliedermeldung")+' · ')+t(r.status)+'\n<@'+s.user+'> · <#'+s.channel+'> · '+r.entries.length+(' '+t("Meldung(en)")));
  line(('**'+t("Originaltext")+'**\n')+clip(s.text||t("[Ohne Text]"),620));
  if(s.attachments.length)line(('**'+t("Anhänge")+'** · ')+clip(s.attachments.map(a=>a.name).join(', '),150));
  if(r.parent)line(('**'+t("Antwort auf")+' <@')+r.parent.user+'>**\n'+clip(r.parent.text||t("[Ohne Text]"),220));
  line(('**'+t("Meldegrund")+'**\n')+clip(r.entries.at(-1)?.reason,300));
  if(r.owner)line(('**'+t("Zuständig")+'** · <@')+r.owner+'>');
  if(r.notes.length)line(('**'+t("Letzte interne Notiz")+'** · <@')+r.notes.at(-1).user+'>\n'+clip(r.notes.at(-1).text,300));
  if(r.measures?.length)line(('**'+t("Maßnahmen")+'**\n')+r.measures.slice(-4).map(e=>t(measureNames[e.action]||e.action)+' · '+(e.ok?t("Erfolgreich"):t("Fehlgeschlagen"))+' · '+e.key+(e.appeal?(' · '+t("Appeal")+' ')+t(e.appeal.status):'')).join('\n'));
  if(r.decision)line(('**'+t("Entscheidung")+'**\n')+clip(r.decision,400));
  line(('-# '+t("Fall")+' ')+r.id);
  const row=new ActionRowBuilder();
  if(!r.owner)row.addComponents(new ButtonBuilder().setCustomId('report:claim:'+r.id).setLabel(t("Übernehmen")).setStyle(ButtonStyle.Primary));
  if(!r.decision)for(const [op,label] of [['note',t("Notiz / Beleg")],['close',t("Abschließen")]])row.addComponents(new ButtonBuilder().setCustomId('report:'+op+':'+r.id).setLabel(label).setStyle(ButtonStyle.Secondary));
  row.addComponents(new ButtonBuilder().setCustomId('report:read:'+r.id).setLabel(t("Fallakte")).setStyle(ButtonStyle.Secondary));
  row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL('https://discord.com/channels/'+guild+'/'+s.channel+'/'+s.id).setLabel(t("Zum Original")));
  card.addActionRowComponents(row);
  card.addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('report:attach:'+r.id).setLabel(t("Maßnahme verknüpfen")).setStyle(ButtonStyle.Secondary)));
  if(!r.decision)card.components.at(-1).addComponents(new ButtonBuilder().setCustomId('report:act:'+r.id).setLabel(t('Maßnahme ergreifen')).setStyle(ButtonStyle.Primary));
  return {flags:MessageFlags.IsComponentsV2,components:[card],allowedMentions:{parse:[]}};
}
export async function publish(store,guild,id){
  const key=guild.id+':'+id;
  const task=(deliveries.get(key)||Promise.resolve()).catch(()=>{}).then(async()=>{
    const channel=await teamChannel(guild,staffSettings(store.db,guild.id));
    const r=getReport(store.db,guild.id,id);
    if(r.receipt?.channel===channel.id){
      try{await channel.messages.edit(r.receipt.id,reportCard(guild.id,r,store.config().reportLanguage));return;}catch(e){if(e.code!==10008)throw e;}
    }
    const msg=await channel.send(reportCard(guild.id,r,store.config().reportLanguage));
    const latest=getReport(store.db,guild.id,id);
    latest.receipt={channel:channel.id,id:msg.id};save(store.db,guild.id,latest);
  });
  deliveries.set(key,task);
  try{await task;}finally{if(deliveries.get(key)===task)deliveries.delete(key);}
}
function modal(key,title,label,max=1000){
  return new ModalBuilder().setCustomId(key).setTitle(title).addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('text').setStyle(TextInputStyle.Paragraph).setLabel(label).setRequired(true).setMaxLength(max)));
}
export async function reportInteraction(i,store){
  const lang=store.config().reportLanguage||'de',t=key=>reportText(lang,key);
  try{
    if(!i.guild||i.guildId!==store.config().guildId)throw Error('Falscher Server.');
    const db=store.db,g=i.guildId,user=i.user.id;
    if(i.isMessageContextMenuCommand?.()){
      if(!staffSettings(db,g).channel)throw Error('Das Team muss zuerst einen Mod-Fallkanal einrichten.');
      for(const [key,item] of pending)if(item.expires<Date.now())pending.delete(key);
      const m=i.targetMessage;
      if(m.guildId!==g||m.channelId!==i.channelId)throw Error('Nachricht nicht erreichbar.');
      pending.set(i.id,{source:capture(m),ref:m.reference?.channelId===m.channelId?m.reference.messageId:null,user,g,expires:Date.now()+900000});
      await i.showModal(modal('report:submit:'+i.id,t("Nachricht melden"),t("Warum meldest du diese Nachricht?")));return;
    }
    const [,op,id]=i.customId.split(':');
    if(op==='submit'){
      const item=pending.get(id);
      if(!item||item.user!==user||item.g!==g||item.source.channel!==i.channelId||item.expires<Date.now())throw Error('Bitte die Meldung erneut über die Nachricht öffnen.');
      const reason=i.fields.getTextInputValue('text').trim();
      if(!reason)throw Error('Bitte einen Meldegrund angeben.');
      pending.delete(id);
      await i.deferReply({flags:MessageFlags.Ephemeral});
      let parent=null;
      if(item.ref){try{parent=capture(await i.channel.messages.fetch(item.ref));}catch{}}
      const r=addReport(db,g,item.source,parent,user,reason);
      try{await publish(store,i.guild,r.id);}catch(e){store.audit('Meldekarte nicht zugestellt',r.id+' · '+e.message,'warn');}
      await i.editReply(notice((t("Meldung beim Team gespeichert")+' · ')+r.id));return;
    }
    const team=staffSettings(db,g);
    const member=await i.guild.members.fetch(user);
    if(!isTeam(member,[...team.roles,...team.adminRoles]))throw Error('Mod-Rolle erforderlich.');
    if(op==='act'||op==='measure'){
      const report=getReport(db,g,id);
      if(!report)throw Error('Meldung nicht gefunden.');
      if(report.decision)throw Error('Der Fall ist bereits abgeschlossen.');
      if(op==='act'){
        const choices=new ActionRowBuilder().addComponents(Object.entries(measureNames).map(([action,label])=>new ButtonBuilder().setCustomId('report:measure:'+id+':'+action).setLabel(t(label)).setStyle(action==='ban'?ButtonStyle.Danger:ButtonStyle.Secondary)));
        const payload=privateReply(t('Maßnahme ergreifen')+' · <@'+report.source.user+'>');
        payload.components.push(choices);return await i.reply(payload);
      }
      const action=i.customId.split(':')[3];
      if(!Object.hasOwn(measureNames,action))throw Error('Unbekannte Aktion.');
      if(i.isButton()){
        const form=modal(i.customId,t(measureNames[action]),t('Grund'),350);
        const field=(key,label,required)=>new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(key).setStyle(TextInputStyle.Short).setLabel(t(label)).setRequired(required).setMaxLength(10));
        if(action==='timeout')form.addComponents(field('duration','Dauer (30m, 6h, 1d)',true));
        form.addComponents(field('dm','DM senden? (ja/nein)',false));
        return await i.showModal(form);
      }
      const reason=i.fields.getTextInputValue('text').trim(),dm=i.fields.getTextInputValue('dm').trim().toLowerCase();
      if(!reason||reason.length>350)throw Error('Bitte Text eingeben.');
      if(!['','ja','yes','sí','si','nein','no'].includes(dm))throw Error('Bitte ja oder nein eingeben.');
      return await moderate(i,store,{action,user:report.source.user,reportId:id,reason,dm:['ja','yes','sí','si'].includes(dm),duration:action==='timeout'?i.fields.getTextInputValue('duration'):undefined});
    }
    if(op==='read'){
      const r=getReport(db,g,id);
      if(!r)throw Error('Meldung nicht gefunden.');
      await i.deferReply({flags:MessageFlags.Ephemeral});
      const sections=['**Original · '+r.source.name+'**',r.source.text||t("[Ohne Text]"),...r.source.attachments.map(a=>a.name+' · '+a.url)];
      if(r.parent)sections.push(('**'+t("Antwort auf")+' ')+r.parent.name+'**',r.parent.text||t("[Ohne Text]"));
      for(const e of r.entries)sections.push((t("Meldung")+' · <@')+e.user+'> · <t:'+Math.floor(e.at/1000)+':f>\n'+e.reason);
      for(const n of r.notes)sections.push((t("Notiz")+' · <@')+n.user+'> · <t:'+Math.floor(n.at/1000)+':f>\n'+n.text);
      for(const e of r.measures)sections.push(t(measureNames[e.action]||e.action)+' · <@'+e.user+'> · '+measureStatus(lang,e.status)+' · '+e.reason+' · '+e.key+(e.appeal?(' · '+t("Appeal")+' ')+t(e.appeal.status)+' in <#'+e.appeal.channel+'>':''));
      if(r.decision)sections.push((t("Entscheidung")+' · <@')+r.owner+'>\n'+r.decision);
      const body=sections.join('\n\n');
      for(let pos=0;pos<body.length;pos+=3600){
        const payload=notice(body.slice(pos,pos+3600));
        if(pos===0)await i.editReply(payload);else await i.followUp({...payload,flags:payload.flags|MessageFlags.Ephemeral});
      }
      return;
    }
    if(op==='attach'){
      if(i.isButton())return i.showModal(modal(i.customId,t("Maßnahme verknüpfen"),t("Fall-ID der protokollierten Maßnahme")));
      await i.deferReply({flags:MessageFlags.Ephemeral});
      const key=i.fields.getTextInputValue('text').trim();
      const report=getReport(db,g,id);
      const row=db.prepare('SELECT body FROM mod_events WHERE guild=? AND key=?').get(g,key);
      const event=row&&JSON.parse(row.body);
      if(!report||!event?.user||event.source==='Server-Audit'||event.user!==report.source.user)throw Error('Account oder Fall-ID passt nicht zur Meldung.');
      if(event.reportId&&event.reportId!==id)throw Error('Maßnahme gehört bereits zu einer anderen Meldung.');
      db.prepare("UPDATE mod_events SET body=json_set(body,'$.reportId',?) WHERE guild=? AND key=?").run(id,g,key);
      await publish(store,i.guild,id);
      return i.editReply(notice((t("Maßnahme verknüpft")+' · ')+id));
    }
    if(i.isButton?.()&&['close','note'].includes(op)){
      const close=op==='close';
      await i.showModal(modal(i.customId,close?t("Fall abschließen"):t("Interne Notiz / Beleg"),close?t("Entscheidung und Begründung"):t("Notiz oder Beleglink")));return;
    }
    await i.deferReply({flags:MessageFlags.Ephemeral});
    updateReport(db,g,id,user,op,i.fields?.getTextInputValue('text'));
    await publish(store,i.guild,id);
    await i.editReply(notice((t("Fall aktualisiert")+' · ')+id));
  }catch(e){
    if(i.deferred)await i.editReply(notice(t(e.message)));else await i.reply(privateReply(t(e.message)));
  }
}
