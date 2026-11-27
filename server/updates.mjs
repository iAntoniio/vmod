import {latest,installedVersion} from '../shared/updates.mjs';
import {notice} from './mod-audit.mjs';

const day = 24*60*60*1000;
export function updateMonitor(store,bot,check=latest,clock=Date.now) {
  store.db.exec('CREATE TABLE IF NOT EXISTS update_notice (guild TEXT PRIMARY KEY, sent INTEGER NOT NULL)');
  let status={installed:installedVersion,available:false},nextCheck=0,busy=false,closed=false;
  async function tick() {
    if (busy || closed) return;
    busy=true;
    try {
      if (clock()>=nextCheck) {
        nextCheck=clock()+15*60*1000;
        const result=await check();
        if (closed) return;
        status={installed:installedVersion,...result};
        nextCheck=clock()+6*60*60*1000;
      }
      const c=store.config();
      if (!status.available || !c.guildId || c.discordUpdateNotices===false || !bot.client?.isReady()) return;
      const last=store.db.prepare('SELECT sent FROM update_notice WHERE guild=?').get(c.guildId);
      if (last && clock()-last.sent<day) return;
      const channel=await bot.logChannel();
      const current=store.config();
      if(closed || current.guildId!==c.guildId || current.discordUpdateNotices===false || current.logChannelId!==channel.id) return;
      // Reserve the slot before sending, including across restarts and ambiguous Discord failures.
      const now=clock();
      const claim=store.db.prepare('INSERT INTO update_notice VALUES(?,?) ON CONFLICT(guild) DO UPDATE SET sent=excluded.sent WHERE update_notice.sent<=?').run(c.guildId,now,now-day);
      if(claim.changes) await channel.send(notice('## V-Mod Update · v'+status.version+'\nInstalliert: v'+installedVersion+' · Zum Aktualisieren **Update-VMod.cmd** starten.'));
    } catch(e) { if(!closed) store.audit('Update check',e.message,'error'); }
    finally {busy=false;}
  }
  return {tick,status:()=>status,close:()=>{closed=true;}};
}
