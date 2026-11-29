import {staffSettings,teamChannel,isTeam} from './team.mjs';
import {reportText,measureStatus} from '../shared/report-language.mjs';
import {checkPrivate,auditGroups,routing,channelRoutes} from './audit-setup.mjs';
import {destinations} from '../shared/audit-routing.mjs';
import {ContainerBuilder,TextDisplayBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,MessageFlags,escapeMarkdown} from 'discord.js';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';

export const actions={roleChange:'Mitgliedsrollen geändert',messageEdit:'Nachricht bearbeitet',messageDelete:'Nachricht entfernt',raidControl:'Raid-Schutz',purge:'Nachrichten aufgeräumt',ban:'Bann',unban:'Entbannung',timeout:'Timeout',untimeout:'Timeout aufgehoben',kick:'Kick',warn:'Verwarnung',delete:'Nachricht gelöscht'};
export const fields={before:'Alter Text',after:'Neuer Text',channel:'Quellkanal',caseId:'Fall-ID',user:'User',id:'ID',alts:'Alts',reason:'Grund',moderator:'Moderator',until:'Ablauf',status:'Ergebnis',time:'Zeitpunkt',source:'Quelle'};
const channel=z.string().regex(/^\d{17,20}$/);
export const routeSchema=z.object({channel,actions:z.array(z.enum(Object.keys(actions))).min(1),fields:z.array(z.enum(Object.keys(fields))).min(1)});
const stamp=t=>'<t:'+Math.floor(t/1000)+':f>';
export function notice(text, flags=0){
  return {flags:MessageFlags.IsComponentsV2|flags,components:[new TextDisplayBuilder().setContent(text)],allowedMentions:{parse:[]}};
}
export function auditCard(event,visible,{staff=false,controls=false,channelId,lang='de'}={}){
  const tr=key=>reportText(lang,key);
  const values={before:escapeMarkdown(event.before??'–'),after:escapeMarkdown(event.after??'–'),channel:event.channel?'<#'+event.channel+'>':'–',caseId:event.key||'–',user:event.user?'<@'+event.user+'>':(event.action==='purge'?'Mehrere Accounts':'Unbekannt'),id:event.user||'–',alts:event.alts.map(id=>'<@'+id+'> ('+id+')').join(', ')||'Keine',reason:escapeMarkdown(event.reason||'Ohne Angabe'),moderator:event.moderator?'<@'+event.moderator+'>':'Unbekannt',until:event.until?stamp(event.until):'–',status:escapeMarkdown(event.status),time:stamp(event.time),source:event.source};
  const accents={ban:0xdc7382,kick:0xdc7382,timeout:0xe8b568,warn:0xe8b568,unban:0x64bea2,untimeout:0x64bea2,messageEdit:0x73ace4,messageDelete:0x73ace4,delete:0x73ace4,purge:0x73ace4};
  const card=new ContainerBuilder().setAccentColor(event.ok?(accents[event.action]??0x9281ec):0xd96666);
  if(staff)visible=['user','reason','until','moderator','caseId','alts','status','time','id','source'].filter(k=>visible.includes(k) && (k!=='until'||event.until) && (k!=='alts'||event.alts.length));
  const selected=new Set(visible);
  const groups=[
    ['user','channel','moderator','alts','until','reason','before','after'],
    ['status','time','source','id','caseId'],
  ];
  card.addTextDisplayComponents(t=>t.setContent('## '+tr(actions[event.action])));
  let remaining=3550;
  for(const [index,keys] of groups.entries()){
    const lines=keys.filter(k=>selected.has(k) && values[k]!=null && values[k]!=='-' && (k!=='alts'||event.alts.length)).map(k=>{
      let value=String(values[k]??'-').slice(0,850);
      if(k==='status')value=measureStatus(lang,value);
      if(event.action==='roleChange'&&k==='reason'){
        if(!event.roleChanges)return '**'+tr('Rollenänderung')+'**\n'+value;
        const changes=event.roleChanges.map(r=>tr(r.added?'Rolle vergeben':'Rolle entfernt')+' · '+(/^\d{17,20}$/.test(r.id)?'<@&'+r.id+'>':escapeMarkdown(r.name))).join('\n');
        return changes+(event.reason?'\n**'+tr('Grund')+'**\n'+value:'');
      }
      if(event.action==='roleChange'&&k==='moderator')return tr('Ausgeführt von')+' · '+tr(value)+(event.executorBot?' (Bot)':'');
      if(['source','alts','moderator'].includes(k))value=tr(value);
      if(['before','after','reason'].includes(k))return '**'+tr(fields[k])+'**\n'+value;
      return (index?'-# ':'')+tr(fields[k])+' · '+value;
    });
    if(!lines.length||remaining<1)continue;
    const body=lines.join(index?'\n':'\n\n').slice(0,remaining);
    if(index)card.addSeparatorComponents(s=>s);
    card.addTextDisplayComponents(t=>t.setContent(body));
    remaining-=body.length;
  }
  if(staff && event.batch?.length>1){
    const failed=event.batch.filter(e=>!e.ok);
    const summary='**Alt-Pool · '+(event.batch.length-failed.length)+' von '+event.batch.length+' erfolgreich**';
    card.addTextDisplayComponents(t=>t.setContent(summary+(failed.length?'\n'+failed.map(e=>'<@'+e.user+'> · '+escapeMarkdown(e.status)).join('\n').slice(0,800):'')));
  }
  if(staff&&event.action==='purge')card.addTextDisplayComponents(t=>t.setContent('Kanal · <#'+event.channel+'>'));
  if(staff&&event.reportId)card.addTextDisplayComponents(t=>t.setContent('**'+tr('Meldeakte')+'** · '+event.reportId));
  if(staff&&event.incidents?.length>1){
    card.addTextDisplayComponents(t=>t.setContent('**Wiederholte Warnungen · letzte 24 Stunden**\n'+event.incidents.slice(-5).map(e=>stamp(e.time)+' · '+escapeMarkdown(e.reason).slice(0,180)).join('\n')));
    card.addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('warn-timeout:'+event.key).setLabel('Timeout festlegen').setStyle(ButtonStyle.Secondary)));
  }
  if(staff && event.appeal){
    const a=event.appeal;
    card.addTextDisplayComponents(t=>t.setContent('**Appeal · '+a.status+'**\n<#'+a.channel+'> · <@'+a.actor+'> · '+stamp(a.time)));
  }
  if(controls && event.user && (!event.appeal || event.appeal.status==='Offen' && event.appeal.channel===channelId)){
    const choices=event.appeal?[['accept','Appeal annehmen'],['reject','Appeal ablehnen']]:[['link','Mit diesem Ticket verknüpfen']];
    card.addActionRowComponents(new ActionRowBuilder().addComponents(choices.map(([action,label])=>new ButtonBuilder().setStyle(ButtonStyle.Secondary).setLabel(label).setCustomId('appeal:'+action+':'+event.key))));
  }
  return {flags:MessageFlags.IsComponentsV2,components:[card],allowedMentions:{parse:[]}};
}

export function withBatch(db,guild,event){
  if(!event.operation)return event;
  const rows=db.prepare("SELECT body FROM mod_events WHERE guild=? AND json_extract(body,'$.operation')=? ORDER BY rowid").all(guild,event.operation);
  return {...event,batch:rows.map(r=>{const {user,ok,status}=JSON.parse(r.body);return {user,ok,status};})};
}

export async function recordAudit(store,guild,details,{deferDelivery=false}={}){
  const event={time:Date.now(),alts:[],until:null,...details};
  const key=event.key||randomUUID();
  event.key=key;
  const saved=store.db.prepare('INSERT OR IGNORE INTO mod_events(key,guild,body) VALUES(?,?,?)').run(key,guild.id,JSON.stringify(event));
  if(saved.changes && !deferDelivery)await deliverAudit(store,guild,event);
  return event;
}
export async function deliverAudit(store,guild,event){
  const key=event.key;
  if(!event.ok)return event;
  const team=staffSettings(store.db,guild.id);
  if(event.ok&&event.source==='AutoMod'&&event.action==='warn'){
    event={...event,incidents:store.db.prepare("SELECT body FROM mod_events WHERE guild=? AND json_extract(body,'$.user')=? AND json_extract(body,'$.source')='AutoMod' AND json_extract(body,'$.ok')=1 AND json_extract(body,'$.time')>=? ORDER BY rowid DESC LIMIT 5").all(guild.id,event.user,Date.now()-86400000).reverse().map(r=>JSON.parse(r.body))};
  }
  if(team.channel && event.source!=='Server-Audit'){
    try{
      const ch=await teamChannel(guild,team);
      const message=await ch.send(auditCard(event,Object.keys(fields),{staff:true,lang:store.config().reportLanguage}));
      if(message?.id)store.db.prepare('INSERT OR REPLACE INTO mod_receipts VALUES(?,?,?,?)').run(guild.id,key,ch.id,message.id);
    }catch(e){store.audit('Mod-Bestätigung fehlgeschlagen',key+' · '+e.message,'warn');}
  }
  const category=Object.entries(auditGroups).find(([,actions])=>actions.includes(event.action));
  const routes=channelRoutes(store.db,guild.id);
  for(const route of category?destinations(routing(store.db,guild.id),...category,routes,event.action):[]){
    try{
      const managed=store.db.prepare('SELECT 1 FROM audit_setup WHERE guild=? AND channel=?').get(guild.id,route.channel);
      const ch=await guild.channels.fetch(route.channel,managed?{force:true}:undefined);
      if(ch?.guildId!==guild.id || !ch.isSendable())throw Error('Channel nicht erreichbar');
      if(managed)checkPrivate(ch,guild,team.adminRoles);
      await ch.send(auditCard(event,route.fields,{lang:store.config().reportLanguage}));
    }catch(e){store.audit('Audit-Zustellung fehlgeschlagen',route.channel+' · '+key+' · '+e.message,'warn');}
  }
  return event;
}

export async function handleAppeal(i,store){
  await i.deferUpdate();
  try{
    const guild=i.guildId;
    if(!guild || guild!==store.config().guildId)throw Error('Falscher Server.');
    const team=staffSettings(store.db,guild);
    const member=await i.guild.members.fetch({user:i.user.id,force:true});
    if(!isTeam(member,[...team.roles,...team.adminRoles]))throw Error('Berechtigung fehlt.');
    const [,action,...parts]=i.customId.split(':');
    const key=parts.join(':');
    const row=store.db.prepare('SELECT body FROM mod_events WHERE guild=? AND key=?').get(guild,key);
    const event=row && {...JSON.parse(row.body),key};
    if(!event?.user || !i.channelId)throw Error('Fall oder Ticket nicht gefunden.');
    const old=event.appeal;
    if(action==='link'&&!old){
      event.appeal={status:'Offen',channel:i.channelId};
    }else if(['accept','reject'].includes(action)&&old?.status==='Offen'&&old.channel===i.channelId){
      event.appeal={...old,status:action==='accept'?'Angenommen':'Abgelehnt'};
    }else throw Error('Der Fall wurde bereits bearbeitet. Bitte erneut öffnen.');
    Object.assign(event.appeal,{actor:i.user.id,time:Date.now()});
    (event.appealHistory??=[]).push({...event.appeal});
    store.db.prepare('UPDATE mod_events SET body=? WHERE guild=? AND key=?').run(JSON.stringify(event),guild,key);
    await i.editReply(auditCard(withBatch(store.db,guild,event),Object.keys(fields),{staff:true,controls:true,channelId:i.channelId}));
    if(event.reportId){
      try{const {publish}=await import('./reports.mjs');await publish(store,i.guild,event.reportId);}catch(error){store.audit('Meldekarte nicht aktualisiert',error.message,'warn');}
    }
    const receipt=store.db.prepare('SELECT * FROM mod_receipts WHERE guild=? AND key=?').get(guild,key);
    if(receipt && receipt.channel===team.channel){
      try{
        const ch=await teamChannel(i.guild,team);
        const latest=JSON.parse(store.db.prepare('SELECT body FROM mod_events WHERE guild=? AND key=?').get(guild,key).body);
        await ch.messages.edit(receipt.message,auditCard(withBatch(store.db,guild,latest),Object.keys(fields),{staff:true}));
      }catch(error){store.audit('Appeal-Karte konnte nicht aktualisiert werden',key+' · '+error.message,'warn');}
    }
  }catch(error){await i.followUp(notice(error.message,MessageFlags.Ephemeral));}
}
