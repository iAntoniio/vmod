import {PermissionFlagsBits as P,ChannelType} from 'discord.js';

export function staffSettings(db,guild){
  const row=db.prepare('SELECT body FROM mod_team WHERE guild=?').get(guild);
  return {channel:'',roles:[],adminRoles:[],...(row?JSON.parse(row.body):{})};
}
export function isTeam(member,roles){
  return member.permissions.has(P.Administrator) || (roles.length?roles.some(id=>member.roles.cache.has(id)):member.permissions.has(P.ModerateMembers));
}
export async function teamChannel(guild,settings){
  const roles=[...new Set([...settings.roles,...(settings.adminRoles||[])])];
  const ch=await guild.channels.fetch(settings.channel);
  if(!ch || ch.guildId!==guild.id || ch.type!==ChannelType.GuildText)throw Error('Bitte einen Textkanal auf diesem Server wählen.');
  if(ch.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel))throw Error('Der Fallkanal ist für @everyone sichtbar.');
  for(const overwrite of ch.permissionOverwrites.cache.values()){
    if(!overwrite.allow.has(P.ViewChannel))continue;
    if(overwrite.type===1){
      if(overwrite.id===guild.client.user.id)continue;
      const member=await guild.members.fetch(overwrite.id);
      if(!isTeam(member,roles))throw Error('Ein Mitglied außerhalb des Mod-Teams hat Kanalzugriff.');
    }else{
      const role=guild.roles.cache.get(overwrite.id);
      if(role?.tags?.botId===guild.client.user.id)continue;
      if(!role || !role.permissions.has(P.Administrator) && !(roles.length?roles.includes(role.id):role.permissions.has(P.ModerateMembers)))throw Error('Eine Rolle außerhalb des Mod-Teams hat Kanalzugriff.');
    }
  }
  for(const id of roles){
    const role=guild.roles.cache.get(id);
    if(!role || !ch.permissionsFor(role)?.has([P.ViewChannel,P.ReadMessageHistory]))throw Error('Die Mod-Rolle braucht Kanal ansehen und Nachrichtenverlauf anzeigen.');
  }
  if(!ch.permissionsFor(guild.members.me)?.has([P.ViewChannel,P.SendMessages]))throw Error('Dem Bot fehlen Schreibrechte im Fallkanal.');
  return ch;
}
