import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { defaults, migrateLocalConfig, berlinDay, policyVersion } from './config.mjs';

export class Store {
  constructor(directory) {
    if (directory !== ':memory:') mkdirSync(directory, {recursive:true});
    this.db = new DatabaseSync(directory === ':memory:' ? directory : join(directory,'void.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS audit_routing(guild TEXT PRIMARY KEY,body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audit_setup(guild TEXT,slot TEXT,channel TEXT,PRIMARY KEY(guild,slot));
      CREATE INDEX IF NOT EXISTS audit_setup_channel ON audit_setup(guild,channel);
      CREATE TABLE IF NOT EXISTS server_security(guild TEXT PRIMARY KEY,body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS raid_restore(guild TEXT,channel TEXT,kind TEXT,previous INTEGER,applied INTEGER,until INTEGER,PRIMARY KEY(guild,channel,kind));
      CREATE TABLE IF NOT EXISTS reports(guild TEXT,id TEXT,body TEXT NOT NULL,PRIMARY KEY(guild,id));
      CREATE TABLE IF NOT EXISTS mod_team(guild TEXT PRIMARY KEY,body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS mod_events(key TEXT PRIMARY KEY,guild TEXT NOT NULL,body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS mod_event_guild ON mod_events(guild);
      CREATE VIEW IF NOT EXISTS active_mod_events AS
        SELECT guild,key,body FROM (
          SELECT guild,key,body,row_number() OVER (
            PARTITION BY guild,json_extract(body,'$.user'),
              CASE WHEN json_extract(body,'$.action') IN ('ban','unban') THEN 'ban' ELSE 'timeout' END
            ORDER BY json_extract(body,'$.time') DESC,rowid DESC) AS rank
          FROM mod_events WHERE json_extract(body,'$.ok')=1
          AND json_extract(body,'$.action') IN ('timeout','untimeout','ban','unban'))
        WHERE rank=1 AND (json_extract(body,'$.action')='ban' OR
          (json_extract(body,'$.action')='timeout' AND json_extract(body,'$.until')>unixepoch('subsec')*1000));
      CREATE TABLE IF NOT EXISTS mod_receipts(guild TEXT,key TEXT,channel TEXT,message TEXT,PRIMARY KEY(guild,key));
      CREATE TABLE IF NOT EXISTS mod_routes(guild TEXT NOT NULL,channel TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(guild,channel));
      CREATE TABLE IF NOT EXISTS alt_accounts(guild TEXT NOT NULL,user TEXT NOT NULL,pool TEXT NOT NULL,PRIMARY KEY(guild,user));
      CREATE INDEX IF NOT EXISTS alt_pool ON alt_accounts(guild,pool);
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cases (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, created_at TEXT NOT NULL, message_id TEXT, revision TEXT, policy TEXT, verdict TEXT, feedback TEXT, body TEXT NOT NULL, UNIQUE(guild_id,message_id,revision));
      CREATE INDEX IF NOT EXISTS cases_guild_date ON cases(guild_id,created_at);
      CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY, guild_id TEXT, day TEXT, created_at TEXT, kind TEXT, input INTEGER DEFAULT 0, output INTEGER DEFAULT 0, cost REAL DEFAULT 0, latency INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, created_at TEXT, level TEXT, event TEXT, detail TEXT);
      CREATE TABLE IF NOT EXISTS seen (key TEXT PRIMARY KEY, created_at TEXT);
    `);
    this.db.prepare('INSERT OR IGNORE INTO settings VALUES(1,?)').run(JSON.stringify(defaults));
  }
  config() { return {ollamaOutputTokens:defaults.ollamaOutputTokens,automod:defaults.automod,...migrateLocalConfig(JSON.parse(this.db.prepare('SELECT value FROM settings WHERE id=1').get().value))}; }
  saveConfig(c,origin) {
    const old=this.config();
    this.changeSettings(c.guildId||old.guildId,'Bot-Konfiguration',old,c,()=>{
      this.db.prepare('UPDATE settings SET value=? WHERE id=1').run(JSON.stringify(c));
    },origin);
  }
  changeSettings(guild,section,before,after,save,origin='System') {
    this.db.exec('SAVEPOINT setting_change');
    try {
      save();
      const changes={};
      for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
        if(JSON.stringify(before[key])!==JSON.stringify(after[key]))changes[key]={before:before[key]??null,after:after[key]??null};
      }
      if(guild && Object.keys(changes).length){
        const key=randomUUID();
        const body={key,time:Date.now(),action:'settings',reason:section,status:'Gespeichert',ok:true,source:origin,alts:[],changes};
        this.db.prepare('INSERT INTO mod_events VALUES(?,?,?)').run(key,guild,JSON.stringify(body));
      }
      this.db.exec('RELEASE setting_change');
    }catch(error){this.db.exec('ROLLBACK TO setting_change; RELEASE setting_change');throw error;}
  }
  audit(event, detail='', level='info') { this.db.prepare('INSERT INTO audit(created_at,level,event,detail) VALUES(?,?,?,?)').run(new Date().toISOString(),level,event,String(detail).slice(0,2000)); }
  logs() { return this.db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 100').all(); }
  claim(key) { return this.db.prepare('INSERT OR IGNORE INTO seen VALUES(?,?)').run(key,new Date().toISOString()).changes > 0; }
  usage(kind, data={}) {
    this.db.prepare('INSERT INTO usage(guild_id,day,created_at,kind,input,output,latency) VALUES(?,?,?,?,?,?,?)').run(data.guildId ?? this.config().guildId,berlinDay(),new Date().toISOString(),kind,data.input||0,data.output||0,data.latency||0);
  }
  countRequests(kind='request') { return this.db.prepare("SELECT COUNT(*) n FROM usage WHERE day=? AND kind=?").get(berlinDay(),kind).n; }
  addCase(c) {
    const item = { id:randomUUID(), createdAt:new Date().toISOString(), feedback:null, actions:[], ...c };
    const result=this.db.prepare('INSERT OR IGNORE INTO cases VALUES(?,?,?,?,?,?,?,?,?)').run(item.id,item.guildId,item.createdAt,item.messageId||null,item.revision||null,item.policy,item.verdict,null,JSON.stringify(item));
    return result.changes ? item : null;
  }
  hasModerationContext(message) {
    const row=this.db.prepare("SELECT 1 FROM cases WHERE guild_id=? AND message_id=? AND revision=? AND (feedback IS NOT NULL OR verdict IN ('review','violation')) LIMIT 1")
      .get(message.guildId,message.messageId,message.revision);
    return Boolean(row);
  }
  getCase(id) { const row = this.db.prepare('SELECT body FROM cases WHERE id=?').get(id); return row ? JSON.parse(row.body):null; }
  updateCase(c) { this.db.prepare('UPDATE cases SET feedback=?,body=? WHERE id=?').run(c.feedback?.choice||null,JSON.stringify(c),c.id); return c; }
  listCases({guildId=this.config().guildId, query='', filter='all', page=1, limit=30}={}) {
    const params=[guildId]; let where='guild_id=?';
    if (filter==='pending') where+=' AND feedback IS NULL';
    else if (filter==='reviewed') where+=' AND feedback IS NOT NULL';
    else if (['allow','review','violation','error'].includes(filter)) {where+=' AND verdict=?';params.push(filter);}
    if(query) {where+=' AND body LIKE ?';params.push(`%${query.replaceAll('%','').replaceAll('_','')}%`);}
    const total=this.db.prepare(`SELECT COUNT(*) n FROM cases WHERE ${where}`).get(...params).n;
    const rows=this.db.prepare(`SELECT body FROM cases WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params,limit,(page-1)*limit);
    return {items:rows.map(r=>JSON.parse(r.body)),total,page,pages:Math.max(1,Math.ceil(total/limit))};
  }
  recentReviewed(config=this.config()) { return this.db.prepare('SELECT body FROM cases WHERE guild_id=? AND policy=? AND feedback IS NOT NULL ORDER BY created_at DESC LIMIT 200').all(config.guildId,policyVersion(config)).map(x=>JSON.parse(x.body)).filter(c=>c.feedback.choice!=='context' && c.verdict!=='error'); }
  learning(config=this.config()) {
    const cases=this.recentReviewed(config);
    return config.rules.map(rule=>{
      const predicted=cases.filter(c=>c.ruleId===rule.id && c.verdict==='violation');
      const correct=predicted.filter(c=>c.feedback.verdict==='violation' && c.feedback.ruleId===rule.id).length;
      const missed=cases.filter(c=>c.feedback.verdict==='violation' && c.feedback.ruleId===rule.id && (c.verdict!=='violation'||c.ruleId!==rule.id)).length;
      const accuracy=predicted.length ? correct/predicted.length : null;
      return {id:rule.id,name:rule.name,reviewed:predicted.length,correct,missed,accuracy,ready:predicted.length>=20 && accuracy>=0.95 && missed===0};
    });
  }
  stats() {
    const guild=this.config().guildId, day=berlinDay();
    const today=this.db.prepare('SELECT kind,COUNT(*) count,SUM(input) input,SUM(output) output,AVG(latency) latency FROM usage WHERE guild_id=? AND day=? GROUP BY kind').all(guild,day);
    const counts=Object.fromEntries(today.map(x=>[x.kind,x.count]));
    const total=this.db.prepare('SELECT COUNT(*) n FROM cases WHERE guild_id=? AND feedback IS NULL').get(guild).n;
    const hours=this.db.prepare("SELECT substr(created_at,1,13) hour,COUNT(*) n FROM usage WHERE guild_id=? AND kind='analyzed' AND created_at>=? GROUP BY hour").all(guild,new Date(Date.now()-86400000).toISOString());
    const month=this.db.prepare("SELECT SUM(input) input,SUM(output) output FROM usage WHERE guild_id=? AND substr(day,1,7)=?").get(guild,day.slice(0,7));
    return {counts,pending:total,input:month.input||0,output:month.output||0,latency:Math.round(today.find(x=>x.kind==='analyzed')?.latency||0),hours,requests:this.countRequests()};
  }
  prune(days) {
    const cutoff=new Date(Date.now()-days*86400000).toISOString();
    this.db.prepare('DELETE FROM cases WHERE created_at<?').run(cutoff);
    this.db.prepare("DELETE FROM mod_events WHERE json_extract(body,'$.source')='Server-Audit' AND json_extract(body,'$.action') IN ('messageDelete','messageEdit') AND json_extract(body,'$.time')<?").run(Date.parse(cutoff));
    this.db.prepare('DELETE FROM seen WHERE created_at<?').run(cutoff);
    this.db.prepare('DELETE FROM audit WHERE created_at<?').run(cutoff);
    this.db.prepare('DELETE FROM usage WHERE created_at<?').run(new Date(Date.now()-90*86400000).toISOString());
  }
  purgeUser(guild,id) {
    const all=this.db.prepare('SELECT id,body FROM cases WHERE guild_id=?').all(guild);
    const cases=all.filter(r=>JSON.parse(r.body).authorId===id);
    for(const c of cases)this.db.prepare('DELETE FROM cases WHERE id=?').run(c.id);
    for(const row of all){const c=JSON.parse(row.body);if(c.authorId===id)continue;if(c.context?.some(x=>x.author===id)){c.context=c.context.filter(x=>x.author!==id);this.updateCase(c);}}
    return cases.length;
  }
  close(){this.db.close();}
}
