import {reportText,measureStatus} from '../shared/report-language.mjs';
import {getReport,reportCard,publish} from './reports.mjs';
import {staffSettings,isTeam} from './team.mjs';
import {notice,auditCard,recordAudit,deliverAudit,withBatch,fields,actions} from './mod-audit.mjs';
import { randomUUID } from "node:crypto";
import { SlashCommandBuilder, PermissionFlagsBits as P, MessageFlags } from 'discord.js';

const permissions = {fall:P.ModerateMembers,modfall:P.ModerateMembers,timeout:P.ModerateMembers, untimeout:P.ModerateMembers, ban:P.BanMembers, unban:P.BanMembers, kick:P.KickMembers, warn:P.ManageMessages, showalt:P.ModerateMembers, addalt:P.Administrator, removealt:P.Administrator};
const descriptions = {fall:'Eine protokollierte Maßnahme anhand ihrer Fall-ID öffnen',modfall:'Alle protokollierten Moderationsmaßnahmen eines Accounts anzeigen',timeout:'Timeout für den gesamten Alt-Pool setzen',untimeout:'Timeout für den gesamten Alt-Pool aufheben',ban:'Alle Konten im Alt-Pool bannen',unban:'Alle Konten im Alt-Pool entbannen',kick:'Ein Mitglied kicken',warn:'Eine Verwarnung protokollieren',showalt:'Verknüpfte Accounts privat anzeigen',addalt:'Zwei Accounts und ihre Pools verknüpfen',removealt:'Einen Account aus seinem Pool lösen'};
export const commands = Object.entries(descriptions).map(([name,description])=>{
  const cmd=new SlashCommandBuilder().setName(name).setDescription(description).setDefaultMemberPermissions(['fall','modfall','showalt','addalt','removealt'].includes(name)?null:permissions[name]);
  if(name==='fall') cmd.addStringOption(o=>o.setName('id').setDescription('Fall-ID aus der Bestätigung oder dem Dashboard').setRequired(true).setMaxLength(250));
  else if(name==='modfall'){
    cmd.addUserOption(o=>o.setName('user').setDescription('Servermitglied auswählen'))
      .addStringOption(o=>o.setName('id').setDescription('Alternativ: Discord-ID des Accounts'))
      .addIntegerOption(o=>o.setName('seite').setDescription('Seite im Verlauf (je zehn Einträge)').setMinValue(1).setMaxValue(1000000));
  }else if(name==='unban') cmd.addStringOption(o=>o.setName('user').setDescription('Discord-ID des gebannten Accounts').setRequired(true));
  else cmd.addUserOption(o=>o.setName('user').setDescription('Discord-Account').setRequired(true));
  if(name==='addalt') cmd.addUserOption(o=>o.setName('alt').setDescription('Zweiter Discord-Account').setRequired(true));
  if(name==='timeout') cmd.addStringOption(o=>o.setName('time').setDescription('Zum Beispiel 30m, 6h oder 1d (maximal 28d)').setRequired(true));
  if(name!=='fall'&&name!=='modfall'&&!name.endsWith('alt')){
    cmd.addStringOption(o=>o.setName('reason').setDescription('Grund für die Maßnahme').setRequired(true).setMaxLength(350));
    cmd.addStringOption(o=>o.setName('meldung').setDescription('Optional: zugehörige Melde-ID (M-…)').setMaxLength(40));
    cmd.addBooleanOption(o=>o.setName('dm').setDescription('Per Direktnachricht informieren? Standard: nein'));
  }
  return cmd.toJSON();
});

export function duration(value){
  const m=/^(\d+)([smhd])$/i.exec(value.trim());
  const ms=m && Number(m[1])*({s:1000,m:60000,h:3600000,d:86400000}[m[2].toLowerCase()]);
  if(!ms || ms>28*86400000) throw Error('Ungültige Dauer. Beispiele: 30m, 6h, 1d. Maximum: 28d.');
  return ms;
}

export function pool(db,guild,user){
  return [user,...db.prepare('SELECT user FROM alt_accounts WHERE guild=? AND pool=(SELECT pool FROM alt_accounts WHERE guild=? AND user=?) AND user<>? ORDER BY user').all(guild,guild,user,user).map(r=>r.user)];
}

export function link(db,guild,user,alt){
  if(user===alt)throw Error('Bitte zwei verschiedene Accounts wählen.');
  db.exec('BEGIN IMMEDIATE');
  try{
    const members=new Set([...pool(db,guild,user),...pool(db,guild,alt)]);
    const put=db.prepare('INSERT OR REPLACE INTO alt_accounts(guild,user,pool) VALUES(?,?,?)');
    const key=randomUUID();
    for(const id of members)put.run(guild,id,key);
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
}

async function apply(i,name,id,actor,reason,until,dm,lang){
  const guild=i.guild;
  if(id===actor.id || id===guild.ownerId || id===i.client.user.id) throw Error('Geschützter Account');
  let member;
  try{member=await guild.members.fetch({user:id,force:true});}
  catch(e){if(e.code!==10007 || !['ban','unban'].includes(name))throw e;}
  if(member && actor.id!==guild.ownerId && actor.roles.highest.comparePositionTo(member.roles.highest)<=0)throw Error('Rollenhierarchie');
  if(member && name!=='unban' && (!member.manageable || (['timeout','untimeout'].includes(name)&&!member.moderatable)))throw Error('Bot-Rechte oder Rollenhierarchie');
  const account=member?.user;
  let dmStatus='',replaced=false;
  async function notify(){
    try{await (account||await i.client.users.fetch(id)).send(notice(guild.name+' · /'+name+(until?' '+reportText(lang,'Bis')+' <t:'+Math.floor(until/1000)+':f>':'')+'\n'+reason));dmStatus=' · DM gesendet';}
    catch{dmStatus=' · DM fehlgeschlagen';}
  }
  const auditReason=actor.id+' · '+reason;
  if(dm && ['kick','ban'].includes(name))await notify();
  if(name==='timeout'){
    replaced=(member.communicationDisabledUntilTimestamp||0)>Date.now();
    await member.disableCommunicationUntil(new Date(until),auditReason);
  }
  if(name==='untimeout')await member.timeout(null,auditReason);
  if(name==='ban')await guild.members.ban(id,{reason:auditReason});
  if(name==='unban')await guild.members.unban(id,auditReason);
  if(name==='kick')await member.kick(auditReason);
  if(dm && !['kick','ban'].includes(name))await notify();
  return {status:'OK'+(replaced?' · bisheriger Timeout ersetzt':'')+dmStatus,until};
}

export async function moderate(i,store,escalation){
  const name=escalation?(escalation.action||'timeout'):i.commandName;
  const lang=store.config().reportLanguage||'de',t=k=>reportText(lang,k);
  if(!Object.hasOwn(permissions,name))return;
  await i.deferReply({flags:MessageFlags.Ephemeral});
  const lines=[];
  try{
    if(i.guildId!==store.config().guildId || !i.guild)throw Error('Falscher Server.');
    const actor=await i.guild.members.fetch({user:i.user.id,force:true});
    const settings=store.db?staffSettings(store.db,i.guildId):{roles:[],adminRoles:[]};
    const roles=[...settings.roles,...settings.adminRoles];
    if(['addalt','removealt'].includes(name)){
      if(!actor.permissions.has(P.Administrator)&&!settings.adminRoles.some(id=>actor.roles.cache.has(id)))throw Error('Bot-Admin-Rolle erforderlich.');
    }else if(['showalt','modfall','fall'].includes(name)){
      if(!isTeam(actor,roles))throw Error('Berechtigung fehlt.');
    }else{
      if(!actor.permissions.has(permissions[name]))throw Error('Berechtigung fehlt.');
      if(roles.length&&!isTeam(actor,roles))throw Error('Mod-Rolle erforderlich.');
    }
    if(name==='fall'){
      const key=i.options.getString('id',true).trim();
      if(key.startsWith('M-')){const report=getReport(store.db,i.guildId,key);if(!report)throw Error('Meldung nicht gefunden.');await i.editReply(reportCard(i.guildId,report,lang));return;}
      const row=store.db.prepare('SELECT key,body FROM mod_events WHERE guild=? AND key=?').get(i.guildId,key);
      if(!row || JSON.parse(row.body).action==='settings'||JSON.parse(row.body).source==='Server-Audit')throw Error('Keine Maßnahme mit dieser Fall-ID gefunden.');
      await i.editReply(auditCard(withBatch(store.db,i.guildId,{...JSON.parse(row.body),key:row.key}),Object.keys(fields),{staff:true,controls:true,channelId:i.channelId}));
      return;
    }
    let user;
    if(name==='modfall'){
      const selected=i.options.getUser('user');
      const id=i.options.getString('id')?.trim();
      if(Boolean(selected)===Boolean(id))throw Error('Wähle ein Mitglied unter user oder gib seine Discord-ID unter id ein.');
      user=selected?.id||id;
    }else if(escalation)user=escalation.user;
    else user=name==='unban'?i.options.getString('user',true):i.options.getUser('user',true).id;
    if(!/^\d{17,20}$/.test(user))throw Error('Ungültige Discord-ID.');
    const db=store.db,g=i.guildId;
    if(name==='modfall'){
      const page=i.options.getInteger('seite')||1;
      const filter=" FROM mod_events WHERE guild=? AND json_extract(body,'$.user')=? AND coalesce(json_extract(body,'$.source'),'')!='Server-Audit'";
      const total=db.prepare('SELECT count(*) n'+filter).get(g,user).n;
      const pages=Math.ceil(total/10);
      if(total && page>pages)throw Error('Der Verlauf hat '+pages+' Seite(n).');
      const rows=db.prepare('SELECT key,body'+filter+' ORDER BY rowid DESC LIMIT 10 OFFSET ?').all(g,user,(page-1)*10);
      const ids=pool(db,g,user);
      const active=db.prepare("SELECT key,body FROM active_mod_events WHERE guild=? AND json_extract(body,'$.user') IN (SELECT value FROM json_each(?))").all(g,JSON.stringify(ids)).map(r=>({...JSON.parse(r.body),key:r.key}));
      lines.push('## Moderationsakte · <@'+user+'>');
      for(const action of ['timeout','ban']){
        const entries=active.filter(e=>e.action===action);
        if(!entries.length)continue;
        lines.push('**'+(action==='ban'?'Bann':'Timeout')+' aktiv · '+entries.length+' von '+ids.length+' Accounts**');
        if(entries.length<ids.length)lines.push('Ohne aktiven Eintrag: '+ids.filter(id=>!entries.some(e=>e.user===id)).map(id=>'<@'+id+'>').join(', ').slice(0,900));
        for(const e of entries)lines.push('<@'+e.user+'>'+(e.until?' · endet <t:'+Math.floor(e.until/1000)+':R>':'')+' · '+(e.reason||'Ohne Angabe')+' · `'+e.key+'`');
      }
      if(!active.length)lines.push('Keine aktive Maßnahme im Protokoll.');
      lines.push('**Verlauf · Seite '+page+' von '+Math.max(1,pages)+'**');
      for(const row of rows){
        const e=JSON.parse(row.body);
        lines.push('<t:'+Math.floor(e.time/1000)+':d> · '+actions[e.action]+' · '+(e.ok?'':'Fehlgeschlagen · ')+(e.reason||'Ohne Angabe')+' · `'+row.key+'`'+(e.appeal?' · Appeal '+e.appeal.status:''));
      }
      if(!rows.length)lines.push('Keine Einträge.');
    }else if(name.endsWith('alt')){
      if(name==='addalt')link(db,g,user,i.options.getUser('alt',true).id);
      if(name==='removealt')db.prepare('DELETE FROM alt_accounts WHERE guild=? AND user=?').run(g,user);
      const ids=pool(db,g,user);
      if(name!=='showalt')store.audit('/'+name,actor.id+' · '+user+' · '+(i.options.getUser('alt')?.id||''));
      lines.push(name==='removealt'?'Account aus dem Pool gelöst.':'Verknüpfte Accounts ('+ids.length+')',...ids.map(id=>'<@'+id+'> · '+id));
    }else{
      const ids=['timeout','untimeout','ban','unban'].includes(name)?pool(db,g,user):[user];
      const reason=escalation?.reason??i.options.getString('reason',true);
      const reportId=escalation?escalation.reportId:i.options.getString('meldung')?.trim();
      const report=reportId&&getReport(db,g,reportId);
      if(reportId&&report?.source.user!==user)throw Error('Melde-ID und Zielaccount passen nicht zusammen.');
      if(escalation?.reportId&&report.decision)throw Error('Der Fall ist bereits abgeschlossen.');
      const until=name==='timeout'?Date.now()+duration(escalation?.duration??i.options.getString('time',true)):null;
      if(escalation&&!reportId&&!store.claim("warning-timeout:"+g+":"+escalation.key))throw Error("Dieser Vorfall wurde bereits für einen Timeout verwendet.");
      const events=[];
      const linked=pool(db,g,user);
      for(const id of ids){
        let status,effectiveUntil=until;
        try{({status,until:effectiveUntil}=await apply(i,name,id,actor,reason,until,escalation?Boolean(escalation.dm):i.options.getBoolean('dm'),lang));}
        catch(e){status='Fehlgeschlagen · '+e.message;}
        store.audit('/'+name,actor.id+' → '+id+' · '+reason+' · '+status);
        events.push(await recordAudit(store,i.guild,{reportId,operation:i.id,key:i.id+':'+id,action:name,user:id,alts:linked.filter(other=>other!==id),moderator:actor.id,reason,until:effectiveUntil,status,ok:status.startsWith('OK'),source:escalation?.reportId?'Report':'Slash-Command'},{deferDelivery:true}));
      }
      for(const event of events)await deliverAudit(store,i.guild,{...event,batch:events});
      if(reportId)try{await publish(store,i.guild,reportId);}catch(e){store.audit('Meldekarte nicht aktualisiert',e.message,'warn');}
      lines.push(events.filter(e=>e.ok).length+' '+t('Erfolgreich')+' · '+events.filter(e=>!e.ok).length+' '+t('Fehlgeschlagen'));
      for(const event of events.filter(e=>!e.ok))lines.push(event.user+' · '+measureStatus(lang,event.status));

    }
  }catch(e){lines.push(t(e.message));}
  let chunk='',first=true;
  for(const line of lines){
    if((chunk+line).length>1900){await send(chunk);chunk='';}
    chunk+=line+'\n';
  }
  if(chunk)await send(chunk);
  async function send(content){
    const payload=notice(content);
    if(first){first=false;await i.editReply(payload);}else await i.followUp({...payload,flags:payload.flags|MessageFlags.Ephemeral});
  }
}
