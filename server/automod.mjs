import {staffSettings,isTeam} from './team.mjs';
import {generateText} from './chat.mjs';
import {defaultAutoMod,filters} from '../shared/automod.mjs';
import {z} from 'zod';
import {recordAudit,notice} from './mod-audit.mjs';
import {excluded} from './policy.mjs';

const baseSchema=z.object({
  blockedDomains:z.array(z.string().trim().regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i)).max(250),
  allowedDomains:z.array(z.string().trim().regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i)).max(250),
  allowedInvites:z.array(z.string().trim().regex(/^[a-z0-9_-]{1,100}$/i)).max(250),
  enabled:z.boolean(),words:z.array(z.string().trim().min(1).max(80)).max(250),
  ...Object.fromEntries(Object.entries(filters).map(([key,r])=>[key,z.object({
    enabled:z.boolean(),...(r.initial?{limit:z.number().int().min(r.min).max(r.max)}:{}),
  }).strict()])),
}).strict();
const overrideSchema=baseSchema.omit({enabled:true}).partial();
export const autoModSchema=baseSchema.extend({channels:z.record(z.string().regex(/^\d{17,20}$/),overrideSchema).default({})}).default(defaultAutoMod);
export function channelPolicy(base,id){return {...base,...base.channels?.[id]};}
export function simulate(store,guild,input){
  const cfg=store.config();
  const data=z.object({channel:z.string().regex(/^\d{17,20}$/),role:z.string().default(''),interval:z.number().min(0).max(600),messages:z.array(z.string().min(1).max(4000)).min(1).max(100),automod:autoModSchema}).parse(input);
  const c=channelPolicy(data.automod,data.channel);
  const team=staffSettings(store.db,cfg.guildId);
  const ch=guild?.channels.cache.get(data.channel);
  const role=data.role?guild?.roles.cache.get(data.role):guild?.roles.everyone;
  if(data.role&&!role)throw Error('Rolle nicht geladen. Discord-Verbindung prüfen.');
  const member={permissions:role?.permissions||{has:()=>false},roles:{cache:new Set([data.role])}};
  const exempt=isTeam(member,[...team.roles,...team.adminRoles])||excluded({guildId:cfg.guildId,channelId:data.channel,parentId:ch?.parentId,categoryId:ch?.parent?.parentId,roles:[data.role]},cfg);
  const detector=new SpamDetector();
  const start=Date.now();
  return data.messages.map((content,index)=>{
    const sec=index*data.interval;
    if(exempt||!c.enabled||cfg.mode==='paused')return {sec,result:exempt?'Ausgenommen':'Prüfung deaktiviert'};
    const hit=detector.check({content,id:String(index),guildId:cfg.guildId,channelId:data.channel,author:{id:'simulation'}},c,false,start+sec*1000,true);
    return {sec,result:hit?filters[hit.rule].name+(hit.observed!=null?' · '+hit.observed+' in '+hit.seconds+' s':'')+(c[hit.rule].limit?' · Grenze '+c[hit.rule].limit+' '+filters[hit.rule].unit:'')+(hit.muted?' · bereits gewarnt':' · Warnung'):'Kein Treffer'};
  });
}

const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
const segmenter=new Intl.Segmenter('de',{granularity:'grapheme'});
function countEmoji(text){
  let count=0;
  const plain=text.replace(/<a?:\w+:\d+>/gu,()=>{count++;return ' ';});
  for(const {segment} of segmenter.segment(plain)){
    if(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(segment))count++;
  }
  return count;
}
function wordMatch(content,words){
  const text=normalize(content);
  return words.some(value=>{
    const word=normalize(value);
    let start=0,at;
    while(word&&(at=text.indexOf(word,start))!==-1){
      start=at+word.length;
      if(!/[\p{L}\p{M}\p{N}_]$/u.test(text.slice(0,at))&&!/^[\p{L}\p{M}\p{N}_]/u.test(text.slice(start)))return true;
    }
    return false;
  });
}

function linkRule(content,c){
  if(!c.invite.enabled&&!c.domains.enabled)return;
  for(const match of content.matchAll(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,63}(?:[:/][^\s<>|]*)?/giu)){
    let url;
    try{url=new URL(/^https?:/i.test(match[0])?match[0]:'https://'+match[0]);}catch{continue;}
    const host=url.hostname.toLowerCase();
    const matches=d=>host===d||host.endsWith('.'+d);
    if(c.invite.enabled){
      const parts=url.pathname.split('/');
      const code=matches('discord.gg')?parts[1]:((matches('discord.com')||matches('discordapp.com'))&&parts[1]==='invite'?parts[2]:'');
      if(code&&!c.allowedInvites.includes(code.replace(/[^a-z0-9_-].*$/i,'')))return 'invite';
    }
    if(c.domains.enabled&&!c.allowedDomains.some(matches)&&c.blockedDomains.some(matches))return 'domains';
  }
}
export class SpamDetector{
  users=new Map();
  check(m,c,edit=false,now=Date.now(),details=false){
    const key=[m.guildId,m.channelId,m.author.id].join(':');
    const state=this.users.get(key)||{events:[],warned:0};
    const previous=state.events.filter(e=>now-e.at<15000);
    const same=previous.find(e=>e.id===m.id);
    const text=normalize(m.content||'');
    const pings=(m.content.match(/<@(?:!|&)?\d+>|@everyone\b|@here\b/gu)||[]).length;
    const event={id:m.id,text,pings,at:same?.at??now};
    state.events=previous.filter(e=>e.id!==m.id);
    if(!edit||same)state.events.push(event);
    state.events=state.events.slice(-100);
    this.users.delete(key);this.users.set(key,state);
    while(this.users.size>5000)this.users.delete(this.users.keys().next().value);
    const recent=state.events.filter(e=>now-e.at<10000);
    let rule;
    if(c.blocked.enabled&&wordMatch(text,c.words))rule='blocked';
    else if(c.mass.enabled&&/@(?:everyone|here)\b/u.test(m.content))rule='mass';
    else if(c.ping.enabled&&Math.max(pings,recent.reduce((n,e)=>n+e.pings,0))>=c.ping.limit)rule='ping';
    else if(c.emoji.enabled&&countEmoji(m.content)>=c.emoji.limit)rule='emoji';
    else if(!edit&&text&&c.repeat.enabled&&state.events.filter(e=>e.text===text).length>=c.repeat.limit)rule='repeat';
    else if(!edit&&c.flood.enabled&&recent.length>=c.flood.limit)rule='flood';
    if(!rule)rule=linkRule(m.content,c);
    if(!rule&&c.spoiler.enabled&&(m.content.match(/\|\|[^|]+?\|\|/gu)||[]).length>=c.spoiler.limit)rule='spoiler';
    if(!rule&&c.caps.enabled){
      const letters=m.content.match(/[\p{Lu}\p{Ll}]/gu)||[];
      if(letters.length>=15 && letters.filter(l=>/\p{Lu}/u.test(l)).length*100>=letters.length*c.caps.limit)rule='caps';
    }
    if(!rule)return null;
    const muted=now-state.warned<30000;
    // Extend the quiet period while the same burst continues.
    state.warned=now;

    if(!details)return {rule,muted};
    const repeated=state.events.filter(e=>e.text===text);
    const observed=rule==='ping'?recent.reduce((n,e)=>n+e.pings,0):rule==='flood'?recent.length:rule==='repeat'?repeated.length:rule==='emoji'?countEmoji(m.content):null;
    const samples=rule==='repeat'?repeated:recent;
    return {rule,muted,observed,seconds:rule==='emoji'?0:(now-Math.min(...samples.map(e=>e.at)))/1000};
  }
}
export async function autoModerate(bot,m,edit=false){
  const cfg=bot.store.config(),c=channelPolicy(cfg.automod,m.channelId);
  if(!c?.enabled||cfg.mode==='paused'||!m.guildId||cfg.guildId!==m.guildId||m.author?.bot||m.webhookId||!m.author||!m.content)return false;
  const epoch=bot.epoch;
  if(m.author.id===m.guild.ownerId)return false;
  let member=m.member;
  if(!member){
    try{member=await m.guild.members.fetch(m.author.id);}catch{return false;}
  }
  const exempt=current=>{
    const team=staffSettings(bot.store.db,m.guildId);
    return !current||isTeam(current,[...team.roles,...team.adminRoles]);
  };
  if(epoch!==bot.epoch||exempt(member))return false;
  if(excluded({guildId:m.guildId,authorId:m.author.id,channelId:m.channelId,parentId:m.channel.parentId,categoryId:m.channel.parent?.parentId,roles:member?[...member.roles.cache.keys()]:[]},cfg))return false;
  const hit=bot.spam.check(m,c,edit);
  if(!hit)return false;
  if(hit.muted)return true;
  const key='automod:'+m.id+':'+hit.rule;
  if(!bot.store.claim(key))return true;
  const rule=filters[hit.rule];
  let warning=rule.warning,generated=false;
  bot.lastWarnings??=new Map();
  const lastKey=cfg.guildId+':'+hit.rule;
  try{
    const instruction='Formuliere genau einen kurzen freundlichen Moderationshinweis auf Deutsch. Sprich die Person mit du an. Sage konkret, was sie ändern soll. Variiere die Wortwahl gegenüber der letzten Formulierung. Keine Einleitung, Drohung, Strafe, Namen, Pings, Links oder Anführungszeichen. Nur den sendefertigen Satz ausgeben.';
    const context={verstoß:rule.name,anliegen:rule.warning,zuletzt:bot.lastWarnings.get(lastKey)||''};
    const answer=await generateText(bot.ai,cfg,[{role:'user',content:JSON.stringify(context)}],instruction);
    if(answer.length<=240&&!/[\r\n@<>]|https?:|timeout|gebannt|bann(?:en)?\b/iu.test(answer)){
      warning=answer;generated=true;
    }
  }catch{/* The fixed rule hint also works offline or when the daily quota is exhausted. */}
  if(epoch!==bot.epoch||exempt(m.guild.members?.cache?.get(m.author.id)??member))return true;
  let ok=true,status=generated?'KI-Hinweis im Kanal':'Standardhinweis im Kanal';
  try{
    await m.channel.send({...notice('<@'+m.author.id+'> '+warning),allowedMentions:{parse:[],users:[m.author.id],repliedUser:false}});
    bot.lastWarnings.set(lastKey,warning);
  }catch{ok=false;status='Kanalhinweis fehlgeschlagen';}
  await recordAudit(bot.store,m.guild,{key,user:m.author.id,action:'warn',moderator:bot.client?.user?.id,reason:rule.name+' · '+warning,ok,status,source:'AutoMod'});
  return true;
}
