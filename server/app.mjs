import {installedVersion,installId} from '../shared/updates.mjs';
import {registeredCommands} from './commands.mjs';
import {getReport} from './reports.mjs';
import {setupAudit,auditGroups,compactGroups,routing,channelRoutes} from './audit-setup.mjs';
import {security,securitySchema} from './server-audit.mjs';
import {simulate} from './automod.mjs';
import {draftRules} from './rule-drafts.mjs';
import {staffSettings,teamChannel} from './team.mjs';
import {actions,fields,routeSchema} from './mod-audit.mjs';
import {link, pool} from './moderation.mjs';
import express from 'express';
import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { join } from 'node:path';
import { configSchema, migrateLocalConfig, aiVersion, policyVersion } from './config.mjs';

export function createApp({store,secrets,ai,bot,root,port=4317,onShutdown,updates}){
  const app=express();const session=randomBytes(32).toString('hex');
  const hosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);
  app.disable('x-powered-by');
  app.use((req,res,next)=>{
    if(!hosts.has(req.headers.host))return res.status(403).json({error:'Nur lokaler Zugriff erlaubt.'});
    if(req.headers.origin&&!['http://127.0.0.1:'+port,'http://localhost:'+port].includes(req.headers.origin))return res.status(403).json({error:'Fremde Herkunft blockiert.'});
    res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.discordapp.com; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});
    if(req.path.startsWith('/api/'))res.set('Cache-Control','no-store');
    if(!['GET','HEAD'].includes(req.method)){
      const token=req.headers['x-void-session'];
      if(typeof token!=='string'||token.length!==session.length||!timingSafeEqual(Buffer.from(token),Buffer.from(session)))return res.status(403).json({error:'Sitzung abgelaufen. Seite neu laden.'});
      if(!req.is('application/json'))return res.status(415).json({error:'JSON erforderlich.'});
    }
    next();
  });
  app.use(express.json({limit:'8mb'}));
  app.get('/api/session',(_req,res)=>res.json({token:session}));
  app.get('/api/commands',(_req,res)=>res.json(registeredCommands));
  app.get('/api/health',(_req,res)=>res.json({ok:true,app:'void-guard',version:installedVersion,installation:installId(root)}));
  app.post('/api/shutdown',(_req,res)=>{if(!onShutdown)return res.status(409).json({error:'Beenden ist in dieser Instanz nicht verfügbar.'});res.json({ok:true});setTimeout(onShutdown,50).unref();});
  app.get('/api/mod-audit', (req,res)=>{
    const guild=store.config().guildId;
    const page=z.coerce.number().int().min(1).max(1000000).parse(req.query.page||1);
    const routes=channelRoutes(store.db,guild);
    const q=z.string().trim().max(250).parse(req.query.q??'');
    const action=z.enum(['','settings',...Object.keys(actions)]).parse(req.query.action??'');
    const outcome=z.enum(['','success','failure']).parse(req.query.outcome??'');
    const active=req.query.scope==='active';
    const table=active?'active_mod_events':'mod_events';
    const clauses=['guild=?'], params=[guild];
    if(q){
      clauses.push(`(key=? OR json_extract(body,'$.user')=? OR json_extract(body,'$.moderator')=?
        OR EXISTS(SELECT 1 FROM json_each(${table}.body,'$.alts') WHERE value=?)
        OR instr(lower(json_extract(body,'$.reason')),lower(?))>0)`);
      params.push(q,q,q,q,q);
    }
    if(action){clauses.push("json_extract(body,'$.action')=?");params.push(action);}
    if(outcome){clauses.push("json_extract(body,'$.ok')=?");params.push(Number(outcome==='success'));}
    const rows=store.db.prepare('SELECT key,body FROM '+table+' WHERE '+clauses.join(' AND ')+' ORDER BY json_extract(body,\'$.time\') DESC,key DESC LIMIT 31 OFFSET ?').all(...params,(page-1)*30);
    const activeRows=store.db.prepare('SELECT key,body FROM active_mod_events WHERE guild=?').all(guild).map(r=>({...JSON.parse(r.body),key:r.key}));
    const current=new Map(activeRows.map(e=>[e.action+':'+e.user,e.key]));
    const events=rows.slice(0,30).map(row=>{
      const e={...JSON.parse(row.body),key:row.key};
      e.name=bot.client?.guilds.cache.get(guild)?.members.cache.get(e.user)?.displayName;
      if(['timeout','ban'].includes(e.action)){
        e.active=current.get(e.action+':'+e.user)===e.key;
        e.activeUsers=[e.user,...(e.alts||[])].filter(id=>current.has(e.action+':'+id));
      }
      return e;
    });
    res.json({guild,auditGroups,compactGroups,routing:routing(store.db,guild),security:security(store.db,guild),team:staffSettings(store.db,guild),routes,actions,fields,more:rows.length>30,events});
  });
  app.put('/api/mod-audit/routing',(req,res)=>{
    const guild=store.config().guildId;
    if(!guild||guild!==req.body.guild)return res.status(409).json({error:'Serverauswahl geändert.'});
    const id=z.string().regex(/^\d{17,20}$/);
    const groups=Object.fromEntries(Object.entries(auditGroups).map(([key,actions])=>[key,z.object({
      enabled:z.boolean(),target:z.union([id,z.enum(['main','existing'])]),actions:z.array(z.enum(actions)).max(actions.length)
    }).optional()]));
    const next=z.object({main:z.union([id,z.literal('')]),groups:z.object(groups).strict(),profiles:z.record(id,z.array(z.enum(Object.keys(fields))).min(1).max(Object.keys(fields).length))}).parse(req.body.routing);
    const before=routing(store.db,guild);
    if(JSON.stringify(before)!==JSON.stringify(req.body.previous))return res.status(409).json({error:'Einrichtung wurde geändert. Bitte neu laden.'});
    store.changeSettings(guild,'Audit-Zustellung',before,next,()=>store.db.prepare('INSERT OR REPLACE INTO audit_routing VALUES(?,?)').run(guild,JSON.stringify(next)),'Lokales Dashboard');
    res.json(next);
  });
  app.post('/api/mod-audit/setup',async(req,res)=>{
    const input=z.object({guild:z.string().regex(/^\d{17,20}$/),layout:z.enum(['single','split','detailed'])}).parse(req.body);
    const guild=bot.client?.guilds.cache.get(input.guild);
    if(!guild||store.config().guildId!==input.guild)return res.status(409).json({error:'Bitte V-Mod mit dem gewählten Server verbinden.'});
    res.json(await setupAudit(store,guild,input.layout,Object.keys(fields)));
  });
  app.put('/api/mod-audit/security',(req,res)=>{
    const guild=store.config().guildId;
    if(!guild||guild!==req.body.guild)return res.status(409).json({error:'Serverauswahl geändert.'});
    const next=securitySchema.parse(req.body.settings);
    if(next.raid&&(!next.targets.length||!staffSettings(store.db,guild).channel))return res.status(400).json({error:'Bitte zuerst Mod-Fallkanal und Schutzkanäle festlegen.'});
    store.changeSettings(guild,'Server-Audit und Raid-Schutz',security(store.db,guild),next,()=>store.db.prepare('INSERT OR REPLACE INTO server_security VALUES(?,?)').run(guild,JSON.stringify(next)),'Lokales Dashboard');
    res.json({ok:true});
  });
  app.put('/api/mod-audit/team',async(req,res)=>{
    const id=z.string().regex(/^\d{17,20}$/);
    const {guild,channel,roles,adminRoles}=z.object({guild:id,channel:z.union([id,z.literal('')]),roles:z.array(id).max(100),adminRoles:z.array(id).max(100).default([])}).parse(req.body);
    if(guild!==store.config().guildId||[...roles,...adminRoles].includes(guild))return res.status(400).json({error:'Ungültige Server- oder Rollenauswahl.'});
    if(channel){
      const server=bot.client?.guilds.cache.get(guild);
      if(!server)throw Error('Verbinde zuerst den Discord-Bot.');
      await teamChannel(server,{channel,roles,adminRoles});
    }
    const next={channel,roles,adminRoles};
    store.changeSettings(guild,'Mod-Team',staffSettings(store.db,guild),next,()=>store.db.prepare('INSERT OR REPLACE INTO mod_team VALUES(?,?)').run(guild,JSON.stringify(next)),'Lokales Dashboard');
    res.json({ok:true});
  });
  app.put('/api/mod-audit/route',(req,res)=>{
    const guild=store.config().guildId;
    if(!guild||guild!==req.body.guild)return res.status(409).json({error:'Serverauswahl geändert.'});
    const route=routeSchema.parse(req.body);
    const old=store.db.prepare('SELECT body FROM mod_routes WHERE guild=? AND channel=?').get(guild,route.channel);
    store.changeSettings(guild,'Protokollkanal '+route.channel,old?JSON.parse(old.body):{},route,()=>{
      store.db.prepare('INSERT OR REPLACE INTO mod_routes VALUES(?,?,?)').run(guild,route.channel,JSON.stringify(route));
      const config=routing(store.db,guild);
      if(config.profiles[route.channel]){
        config.profiles[route.channel]=route.fields;
        store.db.prepare('UPDATE audit_routing SET body=? WHERE guild=?').run(JSON.stringify(config),guild);
      }
    },'Lokales Dashboard');
    res.json({ok:true});
  });
  app.delete('/api/mod-audit/route',(req,res)=>{
    if(store.config().guildId!==req.body.guild)return res.status(409).json({error:'Serverauswahl geändert.'});
    const {guild,channel}=req.body;
    const old=store.db.prepare('SELECT body FROM mod_routes WHERE guild=? AND channel=?').get(guild,channel);
    if(old)store.changeSettings(guild,'Protokollkanal '+channel,JSON.parse(old.body),{},()=>store.db.prepare('DELETE FROM mod_routes WHERE guild=? AND channel=?').run(guild,channel),'Lokales Dashboard');
    res.json({ok:true});
  });
  app.get('/api/members/search',async(req,res)=>{
    const query=z.string().trim().min(1).max(100).parse(req.query.q).replace(/^<@!?(\d+)>$/,'$1').replace(/^@/,'');
    const guildId=store.config().guildId;
    if(req.query.guild!==guildId)return res.status(409).json({error:'Serverauswahl geändert.'});
    const guild=bot.client?.guilds.cache.get(guildId);
    if(!guild)return res.status(503).json({error:'Für die Namenssuche den Bot verbinden.'});
    if(!query)return res.json({members:[]});
    const members=new Map();
    if(/^\d{17,20}$/.test(query)){
      try{const member=await guild.members.fetch(query);members.set(member.id,member);}catch(e){if(e.code!==10007&&e.code!==10013)throw e;}
    }else{
      let denied=false;
      try{
        const found=await guild.members.search({query,limit:20});
        for(const m of found.values())members.set(m.id,m);
      }catch(e){if(e.status!==403)throw e;denied=true;}

      const term=query.toLowerCase();
      for(const m of guild.members.cache.values()){
        if(members.size>=20)break;
        if([m.user.username,m.displayName,m.user.globalName].some(n=>n?.toLowerCase().includes(term)))members.set(m.id,m);
      }
      if(denied&&!members.size)return res.status(403).json({error:"Discord erlaubt die vollständige Mitgliedersuche nicht. Server Members Intent prüfen oder ID eingeben."});
    }
    res.json({members:[...members.values()].map(m=>({id:m.id,username:m.user.username,displayName:m.displayName,avatar:m.displayAvatarURL({size:64,extension:'png'})}))});
  });
  app.post('/api/alts',(req,res)=>{
    const id=z.string().regex(/^\d{17,20}$/);
    const {guild,user,alt}=z.object({guild:id,user:id,alt:id}).parse(req.body);
    if(guild!==store.config().guildId)return res.status(409).json({error:'Serverauswahl geändert.'});
    if(user===alt)return res.status(400).json({error:'Bitte zwei verschiedene Accounts eingeben.'});
    const exists=pool(store.db,guild,user).includes(alt);
    if(!exists){
      link(store.db,guild,user,alt);
      store.audit('/addalt','Lokales Dashboard · '+user+' · '+alt);
    }
    res.json({exists});
  });
  app.get('/api/alts',(_req,res)=>{
    const guildId=store.config().guildId;
    const rows=store.db.prepare(`
      SELECT pool,user FROM alt_accounts
      WHERE guild=? AND pool IN (
        SELECT pool FROM alt_accounts WHERE guild=? GROUP BY pool HAVING count(*)>1
      ) ORDER BY pool,user
    `).all(guildId,guildId);
    const groups=new Map();
    const guild=bot.client?.guilds.cache.get(guildId);
    const known=rows.length?store.db.prepare(`
      SELECT json_extract(body,'$.authorId') AS id,
             json_extract(body,'$.authorName') AS username,
             json_extract(body,'$.displayName') AS displayName
      FROM cases WHERE guild_id=? ORDER BY created_at
    `).all(guildId):[];
    const names=new Map(known.map(row=>[row.id,row]));
    for(const {pool,user:id} of rows){
      const member=guild?.members.cache.get(id);
      const username=member?.user.username || bot.client?.users.cache.get(id)?.username || names.get(id)?.username || '';
      const displayName=member?.displayName || names.get(id)?.displayName || '';
      if(!groups.has(pool))groups.set(pool,[]);
      groups.get(pool).push({id,username,displayName});
    }
    res.json({groups:[...groups.values()]});
  });
  app.get('/api/state',(_req,res)=>res.json({updates:updates?.status()||{installed:installedVersion,available:false},config:store.config(),bot:bot.status(),secrets:secrets.status(),ai:{ready:ai.ready(),lastError:ai.lastError},stats:store.stats(),learning:store.learning(),latest:store.listCases({limit:5}).items,logs:store.logs().slice(0,8)}));
  app.post('/api/automod/simulate',(req,res)=>res.json(simulate(store,bot.client?.guilds.cache.get(store.config().guildId),req.body)));
  app.post('/api/rules/draft',async(req,res)=>{
    res.json({rules:await draftRules(ai,store.config(),req.body.text)});
  });
  app.post('/api/rules/append',(req,res)=>{
    const c=store.config();
    if(c.guildId!==req.body.guild)return res.status(409).json({error:'Serverauswahl geändert.'});
    const rules=z.array(z.object({name:z.string().trim().min(2).max(80),description:z.string().trim().min(10).max(2000)})).min(1).max(30).parse(req.body.rules);
    if(c.rules.length+rules.length>30)return res.status(400).json({error:'Maximal 30 Regeln. Wähle weniger Entwürfe aus.'});
    const names=new Set(c.rules.map(r=>r.name.toLocaleLowerCase('de')));
    for(const r of rules){
      const name=r.name.toLocaleLowerCase('de');
      if(names.has(name))return res.status(409).json({error:'Regelname bereits vorhanden: '+r.name+'. Entwurf umbenennen oder abwählen.'});
      names.add(name);
    }
    const additions=rules.map(r=>({...r,id:'rule_'+randomUUID(),enabled:true,action:'review',automatic:false}));
    const next=configSchema.parse({...c,rules:[...c.rules,...additions],mode:c.mode==='paused'?'paused':'shadow'});
    store.saveConfig(next,'Lokales Dashboard');bot.pause();res.json({added:additions.length});
  });
  app.put('/api/language',async(req,res)=>{
    const language=z.enum(['de','en','es']).parse(req.body.language);
    const config=store.config();
    if(language!==config.reportLanguage){
      store.saveConfig({...config,reportLanguage:language},'Dashboard');
      await bot.registerCommands?.();
    }
    res.json({language});
  });
  app.put('/api/config',(req,res)=>{
    const old=store.config();const c=configSchema.parse({...old,...req.body,mode:old.mode});
    if(old.guildId!==c.guildId||policyVersion(old)!==policyVersion(c))c.mode='shadow';
    if(aiVersion(old)!==aiVersion(c))ai.verified=null;
    bot.pause();store.saveConfig(c,'Lokales Dashboard');if(old.guildId!==c.guildId)void bot.registerCommands?.();store.prune(c.retentionDays);store.audit('Einstellungen gespeichert');res.json(c);
  });
  app.post('/api/mode',async(req,res)=>{
    const {mode}=z.object({mode:z.enum(['shadow','active','paused'])}).parse(req.body);const c=store.config();
    if(mode==='active'){
      if(!bot.status().connected||!c.guildId||!c.logChannelId||!ai.ready())throw new Error('Discord, Server, Protokoll-Channel und getestete KI zuerst einrichten.');
      const enabled=c.rules.filter(r=>r.enabled&&r.automatic&&r.action!=='review');const learning=store.learning(c);
      if(!enabled.length||enabled.some(r=>!learning.find(l=>l.id===r.id)?.ready))throw new Error('Jede automatische Regel braucht mindestens 20 geprüfte Treffer, mindestens 95 % Bestätigung und keine offenen übersehenen Verstöße in der aktuellen Stichprobe.');
      const channel=await bot.logChannel();const me=await channel.guild.members.fetchMe();
      const perms=channel.permissionsFor(me);if(!perms?.has(['ViewChannel','SendMessages','EmbedLinks']))throw new Error('Im Protokoll-Channel fehlen Sicht-, Sende- oder Embed-Rechte.');
    }
    bot.pause();c.mode=mode;store.saveConfig(c,'Lokales Dashboard');store.audit('Modus geändert',mode);res.json({mode});
  });
  app.put('/api/secrets',(req,res)=>{
    const data=z.object({discordToken:z.string().trim().min(20).max(300).optional()}).strict().parse(req.body);
    if(data.discordToken&&bot.status().connected)throw new Error('Bot vor dem Tokenwechsel trennen.');
    secrets.set(data);store.audit('Zugangsdaten aktualisiert');res.json(secrets.status());
  });
  app.post('/api/bot/connect',async(_req,res)=>res.json(await bot.connect()));
  app.post('/api/bot/disconnect',(_req,res)=>{bot.disconnect();res.json({ok:true});});
  app.get('/api/catalog',async(_req,res)=>res.json(await bot.catalog()));
  app.post('/api/ai/test',async(_req,res)=>res.json(await ai.test()));
  app.post('/api/log/test',async(_req,res)=>{await bot.testLog();res.json({ok:true});});
  app.post('/api/playground',async(req,res)=>{
    const {text,image}=z.object({text:z.string().max(6000),image:z.object({data:z.string().max(7000000).regex(/^[A-Za-z0-9+/]+=*$/),mimeType:z.enum(['image/png','image/jpeg','image/webp'])}).optional()}).parse(req.body);
    if(!text.trim()&&!image)throw new Error('Text oder ein Bild hinzufügen.');
    const c=store.config();const r=await ai.analyze({content:text,context:[],attachments:[],testImages:image?[{...image,name:'Testbild'}]:[]},c,{test:true});res.json(r);
  });
  app.get('/api/reports',(req,res)=>{
    const guild=store.config().guildId;
    const page=z.coerce.number().int().min(1).max(10000).parse(req.query.page||1);
    const query=z.string().max(150).parse(req.query.query||'');
    let where='guild=?';const params=[guild];
    if(req.query.filter==='reportsOpen')where+=" AND json_extract(body,'$.status')!='Abgeschlossen'";
    if(query){where+=' AND instr(lower(body),lower(?))>0';params.push(query);}
    const total=store.db.prepare('SELECT count(*) n FROM reports WHERE '+where).get(...params).n;
    const items=store.db.prepare('SELECT id FROM reports WHERE '+where+' ORDER BY rowid DESC LIMIT 30 OFFSET ?').all(...params,(page-1)*30).map(row=>getReport(store.db,guild,row.id));
    res.json({guild,total,items,page,pages:Math.max(1,Math.ceil(total/30))});
  });
  app.get('/api/cases',(req,res)=>{
    const q=z.object({query:z.string().max(150).default(''),filter:z.string().default('all'),page:z.coerce.number().int().min(1).max(10000).default(1)}).parse(req.query);res.json(store.listCases(q));
  });
  app.post('/api/cases/:id/category',async(req,res)=>{
    const {name,description,note}=z.object({name:z.string().trim().min(2).max(80),description:z.string().trim().min(10).max(2000),note:z.string().max(1000).default('')}).parse(req.body);
    res.json(await bot.newCategory(req.params.id,name,description,'Lokales Dashboard',note));
  });
  app.get('/api/cases/:id',(req,res)=>{const c=store.getCase(req.params.id);if(!c||c.guildId!==store.config().guildId)return res.status(404).json({error:'Fall nicht gefunden.'});res.json(c);});
  app.post('/api/cases/:id/feedback',async(req,res)=>{
    const input=z.object({choice:z.enum(['confirm','allow','context','violation']),ruleId:z.string().max(50).default(''),note:z.string().max(1000).default('')}).parse(req.body);res.json(await bot.feedback(req.params.id,input));
  });
  app.get('/api/logs',(_req,res)=>res.json(store.logs()));
  app.get('/api/export',(_req,res)=>{res.set('Content-Disposition','attachment; filename="void-guard-einstellungen.json"');res.json({version:1,exportedAt:new Date().toISOString(),config:{...store.config(),mode:'shadow',autoConnect:false}});});
  app.post('/api/import',(req,res)=>{
    const payload=z.object({version:z.literal(1),config:z.preprocess(migrateLocalConfig,configSchema),exportedAt:z.string().optional()}).parse(req.body);bot.pause();store.saveConfig({...payload.config,mode:'shadow',autoConnect:false},'Dashboard-Import');ai.verified=null;store.audit('Konfiguration importiert','Lernphase aktiviert');res.json({ok:true});
  });
  app.post('/api/privacy/delete-user',(req,res)=>{
    const {userId}=z.object({userId:z.string().regex(/^\d{17,20}$/)}).parse(req.body);const deleted=store.purgeUser(store.config().guildId,userId);bot.context.clear();store.audit('Lokale Nutzerdaten gelöscht',`${deleted} Fälle entfernt`);res.json({deleted});
  });
  app.use('/api',(_req,res)=>res.status(404).json({error:'Unbekannter Endpunkt.'}));
  app.use(express.static(join(root,'dist')));
  app.get('/{*path}',(_req,res)=>res.sendFile(join(root,'dist','index.html')));
  app.use((error,_req,res,_next)=>{
    const validation=error instanceof z.ZodError;
    const message=validation?error.issues.map(i=>`${i.path.join('.')}: ${i.message}`).slice(0,3).join(' · '):error.message||'Unbekannter Fehler';
    res.status(validation?400:422).json({error:message});
  });
  return app;
}
