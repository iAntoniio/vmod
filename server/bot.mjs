import {reportText} from '../shared/report-language.mjs';
import {channelTree} from '../shared/channel-tree.mjs';
import {registerRaid,raidInteraction} from './raid.mjs';
import {registerAudit,security} from './server-audit.mjs';
import {purge} from './purge.mjs';
import {reportCommand,reportInteraction} from './reports.mjs';
import {autoModerate,SpamDetector} from './automod.mjs';
import { StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, Client, GatewayIntentBits, Partials, Events, PermissionsBitField, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, escapeMarkdown, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ChannelType, MessageType } from 'discord.js';
import {staffSettings} from './team.mjs';
import {chatListener} from './chat.mjs';
import {notice,handleAppeal,recordAudit} from './mod-audit.mjs';
import { syncDiscordTimeout } from './timeout-sync.mjs';
import {aboutCommand, registeredCommands} from './commands.mjs';
import { moderate, pool } from './moderation.mjs';
import { randomUUID, createHash } from 'node:crypto';
import { excluded, selectAction } from './policy.mjs';
import { configSchema, policyVersion } from './config.mjs';

export const revisionOf=m=>createHash('sha256').update(JSON.stringify([
  m.content,
  [...m.attachments.values()].map(a=>[a.id,a.size,a.name,a.contentType]),
  [...m.stickers.values()].map(s=>s.id),
  m.embeds.map(e=>[e.type,e.image?.url,e.video?.url,e.thumbnail?.url]),
])).digest('hex').slice(0,24);
const short=(s,n=1000)=>String(s||'—').slice(0,n);
const display = text => new TextDisplayBuilder().setContent(text);

export class Bot {
  constructor(store,secrets,ai){this.store=store;this.secrets=secrets;this.ai=ai;this.client=null;this.spam=new SpamDetector();this.queue=[];this.running=false;this.epoch=0;this.context=new Map();this.lastError='';this.connectedAt=null;this.actionTimes=[];this.userActions=new Map();this.lastOverflow=0;this.lastUnavailable=0;}
  status(){return {connected:!!this.client?.isReady(),connecting:!!this.connecting,name:this.client?.user?.username||null,applicationId:this.client?.user?.id||null,queue:this.queue.length,busy:this.running,lastError:this.lastError,connectedAt:this.connectedAt,guilds:this.client?.isReady()?[...this.client.guilds.cache.values()].map(g=>({id:g.id,name:g.name})):[]};}
  async connect(){
    if(this.client?.isReady())return this.status();
    if(this.connecting)throw new Error('Die Verbindung wird bereits aufgebaut.');
    const token=this.secrets.get('discordToken');if(!token)throw new Error('Discord Bot-Token fehlt.');
    this.connecting=true;this.client?.destroy();
    const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildModeration,...(security(this.store.db,this.store.config().guildId).raid?[GatewayIntentBits.GuildMembers]:[]),GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent],partials:[Partials.Message,Partials.Channel],allowedMentions:{parse:[]},rest:{timeout:15000,retries:1}});
    this.client=client;
    this.stopRaid?.();this.stopRaid=registerRaid(this,client);registerAudit(this,client);
    client.on(Events.GuildAuditLogEntryCreate,(entry,guild)=>syncDiscordTimeout(entry,guild,this).catch(e=>this.fail('Alt-Synchronisierung fehlgeschlagen',e)));
    client.on(Events.MessageCreate,m=>this.receive(m));
    client.on(Events.MessageCreate,chatListener(this,client));
    client.on(Events.MessageUpdate,(_old,m)=>{if(this.store.config().scanEdits)this.receive(m,true);});
    client.on(Events.InteractionCreate,i=>this.interaction(i).catch(e=>this.fail('Feedback fehlgeschlagen',e)));
    client.on(Events.Error,e=>this.fail('Discord-Fehler',e));
    client.on(Events.ShardError,()=>this.fail('Discord-Verbindung','Verbindung unterbrochen. Discord.js versucht erneut zu verbinden.'));
    try {
      await Promise.race([client.login(token),new Promise((_,reject)=>{const t=setTimeout(()=>reject(new Error('Discord-Verbindung dauert zu lange. Token, Internet und Message Content Intent prüfen.')),25000);t.unref();})]);
      if(!client.isReady())await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('Discord wurde nicht bereit.')),15000);client.once(Events.ClientReady,()=>{clearTimeout(t);resolve();});});
      this.connectedAt=new Date().toISOString();this.lastError='';this.store.audit('Discord verbunden',client.user.username);await this.registerCommands();return this.status();
    } catch(e){this.stopRaid?.();client.destroy();this.client=null;const msg=e.code==='DisallowedIntents'||String(e.message).includes('disallowed')?'Message Content Intent im Discord Developer Portal einschalten.':'Discord-Verbindung fehlgeschlagen. Bot-Token, Internet und Message Content Intent prüfen.';this.fail('Verbindung fehlgeschlagen',msg);throw new Error(msg);}finally{this.connecting=false;}
  }
  async registerCommands(){
    const guild=this.client?.guilds.cache.get(this.store.config().guildId);
    if(!guild)return;
    try {
      const names=['de','en','es'].map(lang=>reportText(lang,reportCommand.name));
      const name=reportText(this.store.config().reportLanguage,reportCommand.name);
      const existing=(await guild.commands.fetch()).find(cmd=>cmd.type===reportCommand.type&&names.includes(cmd.name));
      if(existing&&existing.name!==name)await guild.commands.edit(existing.id,{name});
      for(const command of registeredCommands){
        if(command===reportCommand&&existing)continue;
        await guild.commands.create(command===reportCommand?{...command,name}:command);
      }
    }
    catch(e){this.fail('Slash-Commands konnten nicht registriert werden',e);}
  }
  disconnect(){this.stopRaid?.();this.epoch++;this.queue=[];this.context.clear();this.spam=new SpamDetector();this.client?.destroy();this.client=null;this.connectedAt=null;this.store.audit('Discord getrennt');}
  pause(){this.epoch++;this.queue=[];this.context.clear();this.spam=new SpamDetector();}
  fail(event,e){this.lastError=typeof e==='string'?e:String(e.message||'Unbekannter Fehler');this.store.audit(event,this.lastError,'error');}
  async catalog(){
    const c=this.store.config();const guild=this.client?.guilds.cache.get(c.guildId);if(!guild)return {channels:[],roles:[],permissions:[],name:null};
    await Promise.all([guild.channels.fetch(),guild.roles.fetch(),guild.channels.fetchActiveThreads().catch(()=>null)]);
    const me=await guild.members.fetchMe();
    return {name:guild.name,channels:channelTree([...guild.channels.cache.values()].filter(ch=>[ChannelType.GuildText,ChannelType.GuildAnnouncement,ChannelType.GuildCategory,ChannelType.GuildForum,ChannelType.GuildMedia,ChannelType.GuildVoice,ChannelType.GuildStageVoice,ChannelType.AnnouncementThread,ChannelType.PublicThread,ChannelType.PrivateThread].includes(ch.type)).map(ch=>({id:ch.id,name:ch.name,type:ch.type,parentId:ch.parentId,rawPosition:ch.rawPosition,canPost:ch.permissionsFor(me)?.has([PermissionsBitField.Flags.ViewChannel,PermissionsBitField.Flags.SendMessages])??false}))),roles:[...guild.roles.cache.values()].filter(r=>r.id!==guild.id).sort((a,b)=>b.comparePositionTo(a)).map(r=>({id:r.id,name:r.name,color:r.hexColor})),permissions:['ViewChannel','ReadMessageHistory','SendMessages','EmbedLinks','ManageMessages','ModerateMembers'].map(name=>({name,ok:me.permissions.has(PermissionsBitField.Flags[name])}))};
  }
  snapshot(m,member=m.member){return {guildId:m.guildId,channelId:m.channelId,parentId:m.channel.parentId,categoryId:m.channel.parent?.parentId,authorId:m.author.id,authorName:m.author.username,displayName:member?.displayName||m.author.username,bot:m.author.bot,webhook:!!m.webhookId,roles:member?[...member.roles.cache.keys()]:[],content:m.content||'',attachments:[...m.attachments.values()].map(a=>({id:a.id,name:a.name,size:a.size,contentType:a.contentType,url:a.url})),unsupportedMedia:m.stickers.size>0||m.embeds.some(e=>e.image||e.video||e.thumbnail),channelName:m.channel.name||m.channelId,messageId:m.id,revision:revisionOf(m),messageUrl:`https://discord.com/channels/${m.guildId}/${m.channelId}/${m.id}`,sentAt:m.createdAt.toISOString()};}
  async receive(m,edit=false){
    const epoch=this.epoch;
    try{
      const warned=await autoModerate(this,m,edit);
      if(epoch===this.epoch)this.enqueue(m,warned);
    }catch(error){this.fail('AutoMod-Prüfung fehlgeschlagen',error);}
  }
  enqueue(m,warned=false){
    const c=this.store.config();if(c.mode==='paused'||!m.guildId||m.guildId!==c.guildId||m.author?.bot)return;
    if(!this.ai.ready(c)){this.store.usage('unavailable');if(Date.now()-this.lastUnavailable>60000){this.lastUnavailable=Date.now();this.store.audit('Prüfung ausgesetzt','KI-Verbindung im Dashboard testen.','warn');}return;}
    if(this.queue.length>=150){this.store.usage('overflow');if(Date.now()-this.lastOverflow>10000){this.lastOverflow=Date.now();this.store.audit('Warteschlange voll','Nachrichten werden übersprungen. Durchsatz/Limit prüfen.','warn');}return;}
    this.queue.push({message:m,epoch:this.epoch,warned});void this.drain();
  }
  async drain(){if(this.running)return;this.running=true;try{while(this.queue.length){const item=this.queue.shift();if(item.epoch===this.epoch)try{await this.process(item.message,item.epoch,item.warned);}catch(e){this.fail('Nachricht konnte nicht geprüft werden',e);}}}finally{this.running=false;}}
  async replyContext(message, config) {
    if (message.type !== MessageType.Reply) return undefined;
    const unavailable = {available:false};
    const ref = message.reference;
    if (!ref?.messageId || ref.channelId !== message.channelId || (ref.guildId && ref.guildId !== message.guildId)) return unavailable;
    try {
      const parent = await message.channel.messages.fetch({message:ref.messageId, force:true});
      if (parent.guildId !== message.guildId || parent.channelId !== message.channelId || !parent.author) return unavailable;
      const member = config.excludedRoles.length ? await message.guild.members.fetch({user:parent.author.id, force:true}) : null;
      const snapshot = this.snapshot(parent, member);
      if (excluded(snapshot, this.store.config())) return unavailable;
      if(this.store.hasModerationContext(snapshot))return {available:true,author:snapshot.authorId,previousCase:true};
      return {available:true, author:snapshot.authorId, text:snapshot.content.slice(0,1200)};
    } catch {
      return unavailable;
    }
  }
  async process(original,epoch,warned=false){
    const c=this.store.config();if(c.mode==='paused')return;
    let m;try{m=await original.fetch();}catch{return;}
    if(!m.author||m.author.bot)return;
    const member=await m.guild.members.fetch({user:m.author.id,force:true});
    if(epoch!==this.epoch)return;
    const snap=this.snapshot(m,member);
    if(excluded(snap,c)){this.store.usage('excluded');return;}
    if (m.type === MessageType.Reply) {
      snap.replyTo = await this.replyContext(m,c);
      if (epoch !== this.epoch || JSON.stringify(c) !== JSON.stringify(this.store.config())) return;
    }
    if(!this.store.claim(`${snap.guildId}:${snap.messageId}:${snap.revision}`))return;
    this.store.usage('received');
    const history=this.context.get(snap.channelId)||[];
    snap.context=history.filter(x=>Date.now()-x.at<900000&&!excluded(x,c)&&x.messageId!==m.id&&!this.store.hasModerationContext(x)).slice(-c.contextCount||history.length).map(x=>({author:x.authorId,text:x.content.slice(0,1200)}));
    if(c.contextCount===0)snap.context=[];
    this.context.set(snap.channelId,[...history.filter(x=>x.messageId!==m.id),{...snap,at:Date.now(),context:[]}].slice(-12));
    if(this.context.size>100)this.context.delete(this.context.keys().next().value);
    const policy=policyVersion(c);let result;
    try {result=await this.ai.analyze(snap,c);}catch(e){result={verdict:'error',ruleId:'',confidence:0,reason:e.message,complete:false,mediaNotes:[]};this.store.usage('error',{guildId:c.guildId});}
    if(result.verdict!=='error')this.store.usage('analyzed',{guildId:c.guildId,latency:result.latency});
    const fresh=this.store.config();
    if(excluded(snap,fresh)||epoch!==this.epoch)return;
    let decision=selectAction(result,fresh,this.store.learning(fresh),{complete:result.complete&&policy===policyVersion(fresh)});
    if(warned && decision.action==='warn')decision={action:'none',reason:'Hinweis durch AutoMod bearbeitet'};
    if(result.verdict==='error')decision={action:'review',reason:'KI-Prüfung fehlgeschlagen'};
    const sampled=result.verdict==='allow'&&Math.random()<c.sampleRate;
    if(result.verdict==='allow'&&!sampled)return;
    const rule=c.rules.find(r=>r.id===result.ruleId);
    const record=this.store.addCase({...snap,...result,policy,mode:c.mode,sampled,suggestedAction:rule?.action||'review',decision,ruleName:rule?.name||'',actions:[]});
    if(!record)return;
    // A visible audit entry must exist before any automatic action.
    try {await this.publish(record);}catch(e){record.logError=e.message;this.store.updateCase(record);this.fail('Discord-Protokoll fehlgeschlagen',e);return;}
    if(!['none','review'].includes(decision.action))await this.execute(record,decision.action,{epoch,policy});
  }
  async logChannel(){const c=this.store.config();if(!c.logChannelId)throw new Error('Protokoll-Channel fehlt.');const ch=await this.client?.channels.fetch(c.logChannelId);if(!ch||ch.guildId!==c.guildId||!ch.isTextBased()||!('send'in ch))throw new Error('Protokoll-Channel ist nicht verfügbar.');return ch;}
  caseMessage(record) {
    const label = {allow:'Unauffällige Stichprobe', review:'Kontext prüfen', violation:'Möglicher Regelverstoß', error:'Prüfung fehlgeschlagen'}[record.verdict];
    const color = {allow:0x649d88, review:0x9b8bfa, violation:0xe7a367, error:0xea7189}[record.verdict];
    const status = record.actions.length ? record.actions.map(a => a.type + ' · ' + a.status + (a.error ? ' · ' + a.error : '')).join('\n') : record.decision.reason;
    const clip = (s,n) => escapeMarkdown(String(s ?? '')).slice(0,n);
    const card = new ContainerBuilder().setAccentColor(color)
      .addTextDisplayComponents(display('## ' + label + '\n' + clip(record.authorName,90) + ' · <#' + record.channelId + '> · ' + (record.mode==='shadow'?'Lernphase':'Moderation')))
      .addTextDisplayComponents(display('**Nachricht**\n' + clip(record.content || '[Ohne Text]',1400).split('\n').map(line=>'> '+line).join('\n').slice(0,1500)))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(display('**' + clip(record.ruleName || 'Einschätzung',120) + '**\n' + clip(record.reason,700)))
      .addTextDisplayComponents(display('**Status** · ' + clip(status,370) + '\nVorschlag · ' + clip(record.suggestedAction,60)));
    if(record.attachments.length) card.addTextDisplayComponents(display('Anhänge · ' + clip(record.attachments.map(a=>a.name).join(', '),250)));
    if(record.feedback) card.addTextDisplayComponents(display('**Mod-Feedback** · ' + clip(record.feedback.verdict,40) + ' · ' + clip(record.feedback.note || record.feedback.choice,240)));
    const row = new ActionRowBuilder();
    for(const [choice,label,style] of [['confirm','Richtig kategorisiert',ButtonStyle.Success],['category','Falsche Kategorie',ButtonStyle.Primary],['allow','Kein Verstoß',ButtonStyle.Secondary],['context','Fehlender Kontext',ButtonStyle.Secondary]]) {
      row.addComponents(new ButtonBuilder().setCustomId('vg:'+choice+':'+record.id).setLabel(label).setStyle(style));
    }
    row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Zum Original').setURL(record.messageUrl));
    card.addTextDisplayComponents(display('-# Fall '+record.id+' · User '+record.authorId+' · <t:'+Math.floor(Date.parse(record.createdAt)/1000)+':f> · KI '+Math.round(record.confidence*100)+' % (unkalibriert)')).addActionRowComponents(row);
    return {flags:MessageFlags.IsComponentsV2,components:[card],allowedMentions:{parse:[]}};
  }
  async publish(record) {
    const ch=await this.logChannel();
    const sent=await ch.send(this.caseMessage(record));
    record.logMessageId=sent.id;
    record.logChannelId=ch.id;
    this.store.updateCase(record);
  }
  async refreshLog(record) {
    if(!record.logMessageId)return;
    try {
      const ch=await this.client?.channels.fetch(record.logChannelId);
      const message=await ch?.messages.fetch(record.logMessageId);
      await message?.edit({...this.caseMessage(record),embeds:[]});
    } catch { this.store.audit('Protokoll nicht aktualisiert',record.id,'warn'); }
  }
  async feedback(id,{choice,ruleId='',note=''},actor='Lokales Dashboard'){
    const c=this.store.config();const item=this.store.getCase(id);if(!item||item.guildId!==c.guildId)throw new Error('Fall nicht gefunden.');
    if(choice==='confirm'&&item.verdict==='error')throw new Error('Technische Fehler können nicht als KI-Bewertung bestätigt werden.');
    const verdict=choice==='confirm'?item.verdict:choice==='allow'?'allow':choice==='violation'?'violation':'review';
    const selectedRule=choice==='confirm'?item.ruleId:choice==='violation'?ruleId:'';
    if(verdict==='violation'&&!c.rules.some(r=>r.id===selectedRule))throw new Error('Gültige Regel auswählen.');
    item.feedback={choice,verdict,ruleId:selectedRule,note,actor,at:new Date().toISOString()};this.store.updateCase(item);this.store.audit('Fall bewertet',`${item.id} · ${choice} · ${actor}`);await this.refreshLog(item);return item;
  }
  async newCategory(id,name,description,actor='Lokales Dashboard',note=''){
    const current=this.store.config(),item=this.store.getCase(id);
    if(!item||item.guildId!==current.guildId)throw Error('Fall nicht gefunden.');
    if(current.rules.some(r=>r.name.toLowerCase()===name.trim().toLowerCase()))throw Error('Kategorie existiert bereits.');
    const rule={id:'rule_'+randomUUID().slice(0,8),name:name.trim(),description:description.trim(),enabled:true,automatic:false,action:'review'};
    const config=configSchema.parse({...current,mode:current.mode==='active'?'shadow':current.mode,rules:[...current.rules,rule]});
    this.store.db.exec('BEGIN IMMEDIATE');
    try{
      this.store.saveConfig(config,actor);
      item.feedback={choice:'violation',verdict:'violation',ruleId:rule.id,note,actor,at:new Date().toISOString()};
      this.store.updateCase(item);
      this.store.audit('Regelkategorie erstellt',rule.name+' · '+id+' · '+actor);
      this.store.db.exec('COMMIT');
    }catch(e){this.store.db.exec('ROLLBACK');throw e;}
    this.pause();
    await this.refreshLog(item);
    return item;
  }
  async interaction(i){
    if (i.isChatInputCommand?.() && i.commandName === aboutCommand.name) {
      return i.reply(notice([
        '## V-Mod',
        'Mr Tonno entwickelt mich für die Moderation auf VOID. Ich erkenne Spam und helfe dem Team, Meldungen zu prüfen und Entscheidungen zu dokumentieren.',
        'Mit **/modfall** kann das Team bei einem Einspruch nachsehen, welche Maßnahme verhängt wurde und warum.',
        'Du möchtest etwas melden? Öffne das Menü der betreffenden Nachricht und wähle **Apps → Nachricht melden**.',
        '[Mehr über das Projekt](https://mrtonno.com/#projekte)'
      ].join('\n\n'), MessageFlags.Ephemeral));
    }
    if(i.customId?.startsWith('raid:'))return raidInteraction(i,this.store);
    if(i.commandName==='purge'||i.customId?.startsWith('purge:'))return purge(i,this.store);
    if((i.isMessageContextMenuCommand?.()&&['de','en','es'].some(lang=>i.commandName===reportText(lang,reportCommand.name)))||i.customId?.startsWith('report:'))return reportInteraction(i,this.store);
    if(i.customId?.startsWith('warn-timeout:')){
      const key=i.customId.slice('warn-timeout:'.length);
      const row=this.store.db.prepare('SELECT body FROM mod_events WHERE guild=? AND key=?').get(i.guildId,key);
      const e=row&&JSON.parse(row.body);
      if(i.guildId!==this.store.config().guildId||e?.source!=='AutoMod'||!e.ok||!i.memberPermissions?.has(PermissionsBitField.Flags.ModerateMembers))return i.reply(notice('Timeout nicht verfügbar.',MessageFlags.Ephemeral));
      if(i.isButton())return i.showModal(new ModalBuilder().setTitle('Timeout für wiederholte Warnungen').setCustomId(i.customId).addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('duration').setLabel('Dauer, z. B. 10m').setStyle(TextInputStyle.Short).setRequired(true)),new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('Grund').setStyle(TextInputStyle.Short).setMaxLength(350).setRequired(true))));
      if(i.isModalSubmit())return moderate(i,this.store,{key,user:e.user,duration:i.fields.getTextInputValue('duration'),reason:i.fields.getTextInputValue('reason')});
    }
    if(i.isButton?.() && i.customId.startsWith('appeal:'))return handleAppeal(i,this.store);
    if(i.isChatInputCommand?.())return moderate(i,this.store);
    if(!(i.isButton()||i.isStringSelectMenu?.()||i.isModalSubmit?.())||!i.customId.startsWith('vg:'))return;
    if(i.guildId!==this.store.config().guildId||!i.memberPermissions?.has(PermissionsBitField.Flags.ManageMessages)){await i.reply(notice('Dafür brauchst du „Nachrichten verwalten“.',MessageFlags.Ephemeral));return;}
    const [,choice,id]=i.customId.split(':');
    if(choice==='category'){
      const rules=this.store.config().rules.filter(r=>r.enabled);
      const payload=notice('Wähle die zutreffende Regel.',MessageFlags.Ephemeral);
      for(let start=0;start<rules.length;start+=25){
        payload.components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('vg:pick:'+id+':'+start).setPlaceholder('Regelkategorie wählen').addOptions(rules.slice(start,start+25).map(r=>({label:r.name,value:r.id})))));
      }
      const adminRoles=staffSettings(this.store.db,i.guildId).adminRoles;
      if(i.memberPermissions.has(PermissionsBitField.Flags.Administrator)||adminRoles.some(r=>i.member.roles.cache.has(r)))payload.components.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('vg:create:'+id).setLabel('Neue Regelkategorie').setStyle(ButtonStyle.Secondary)));
      await i.reply(payload);return;
    }
    if(choice==='create'||choice==='created'){
      const adminRoles=staffSettings(this.store.db,i.guildId).adminRoles;
      if(!i.memberPermissions.has(PermissionsBitField.Flags.Administrator)&&!adminRoles.some(r=>i.member.roles.cache.has(r))){await i.reply(notice('Bot-Admin-Rolle erforderlich.',MessageFlags.Ephemeral));return;}
      if(choice==='create'){
        const modal=new ModalBuilder().setCustomId('vg:created:'+id).setTitle('Neue Regelkategorie');
        for(const [key,label,style,min,max] of [['name','Name',TextInputStyle.Short,2,80],['description','Was fällt unter diese Regel?',TextInputStyle.Paragraph,10,2000]])modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(key).setLabel(label).setStyle(style).setMinLength(min).setMaxLength(max).setRequired(true)));
        await i.showModal(modal);return;
      }
    }
    await i.deferReply({flags:MessageFlags.Ephemeral});
    try {
      if(choice==='created')await this.newCategory(id,i.fields.getTextInputValue('name'),i.fields.getTextInputValue('description'),i.user.id);
      else if(choice==='pick')await this.feedback(id,{choice:'violation',ruleId:i.values[0]},i.user.id);
      else await this.feedback(id,{choice},i.user.id);await i.editReply(notice('Feedback gespeichert. Es wird keine nachträgliche Strafe ausgelöst.'));}catch(e){await i.editReply(notice(e.message));}
  }
  async execute(item,action,{epoch=this.epoch,policy=item.policy}={}){
    let c=this.store.config();
    if(c.mode!=='active'||epoch!==this.epoch||policy!==policyVersion(c))return;
    if(item.actions.some(a=>a.status==='pending'||a.status==='success'))return;
    if(this.actionTimes.filter(t=>Date.now()-t<60000).length>=5){item.decision={action:'review',reason:'Maximal fünf automatische Maßnahmen pro Minute'};this.store.updateCase(item);await this.refreshLog(item);return;}
    const guild=this.client?.guilds.cache.get(c.guildId);if(!guild)return;
    let m,member;
    try{const ch=await guild.channels.fetch(item.channelId);m=await ch.messages.fetch({message:item.messageId,force:true});member=await guild.members.fetch({user:item.authorId,force:true});}catch{return;}
    c=this.store.config();
    if(c.mode!=='active'||epoch!==this.epoch||policy!==policyVersion(c)||excluded(this.snapshot(m,member),c)||revisionOf(m)!==item.revision)return;
    if(selectAction(item,c,this.store.learning(c),{complete:item.complete}).action!==action)return;
    if(!item.logMessageId)return;
    if(action!=='delete'&&Date.now()-(this.userActions.get(item.authorId)||0)<300000)return;
    if(action==='timeout'&&(!member.moderatable||member.communicationDisabledUntilTimestamp>Date.now())){item.decision={action:'review',reason:'Timeout nicht möglich oder bereits aktiv'};this.store.updateCase(item);await this.refreshLog(item);return;}
    const record={type:action,status:'pending',at:new Date().toISOString()};item.actions.push(record);this.store.updateCase(item);
    this.actionTimes=this.actionTimes.filter(t=>Date.now()-t<60000);this.actionTimes.push(Date.now());
    try {
      const reason=`V-Mod: ${item.ruleName} · Fall ${item.id}`;
      if(action==='delete'){if(!m.deletable)throw new Error('Berechtigung Nachrichten verwalten fehlt.');await m.delete();}
      else if(action==='warn')await member.send(notice(`Hinweis von ${guild.name}: Deine Nachricht wurde wegen „${item.ruleName}“ beanstandet.\n${short(item.reason,700)}\nBei einem Fehler melde dich beim Mod-Team.\nFall: ${item.id}`));
      else if(action==='timeout'){
        const until=Date.now()+c.timeoutMinutes*60000;
        await member.timeout(c.timeoutMinutes*60000,reason);
        for(const id of pool(this.store.db,guild.id||item.guildId,item.authorId).slice(1)){
          try{
            const alt=await guild.members.fetch({user:id,force:true});
            const fresh=this.store.config();
            if(epoch!==this.epoch||fresh.mode!=='active'||policyVersion(fresh)!==policy||!alt.moderatable||excluded({...item,authorId:id,bot:alt.user.bot,roles:[...alt.roles.cache.keys()]},fresh))throw Error('Ausgeschlossen oder nicht moderierbar');
            if((alt.communicationDisabledUntilTimestamp||0)<until)await alt.disableCommunicationUntil(new Date(until),reason);
            this.store.audit('Alt-Timeout',item.id+' · '+id);
          }catch(e){this.store.audit('Alt-Timeout fehlgeschlagen',item.id+' · '+id+' · '+e.message,'warn');}
        }
      }
      else throw new Error('Unzulässige Aktion.');
      record.status='success';this.userActions.set(item.authorId,Date.now());this.store.usage('action');this.store.audit('Maßnahme ausgeführt',`${action} · ${item.id}`);
    }catch(e){record.status='failed';record.error='Discord konnte die Maßnahme nicht bestätigen. Berechtigungen, Rollenhierarchie oder DMs prüfen.';this.store.audit('Maßnahme fehlgeschlagen',`${item.id} · ${record.error}`,'error');}
    this.store.updateCase(item);await this.refreshLog(item);
    if(guild.id)await recordAudit(this.store,guild,{action,user:item.authorId,alts:pool(this.store.db,guild.id,item.authorId).slice(1),reason:item.reason,moderator:this.client?.user?.id,until:action==='timeout'?Date.parse(record.at)+c.timeoutMinutes*60000:null,ok:record.status==='success',status:record.error||'Ausgeführt',source:'KI-Moderation'});
  }
  async testLog(){const ch=await this.logChannel();await ch.send(notice('**Verbindung bestätigt**\nV-Mod kann in diesen Kanal schreiben. Modus · '+this.store.config().mode));this.store.audit('Protokoll getestet',ch.id);}
}
