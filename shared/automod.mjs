export const filters={
  emoji:{name:'Emoji-Spam',unit:'Emojis pro Nachricht',initial:12,min:2,max:100,warning:'Bitte schick nicht so viele Emojis auf einmal.'},
  ping:{name:'Ping-Spam',unit:'Erwähnungen in 10 Sekunden',initial:5,min:2,max:50,warning:'Bitte ping Mitglieder und Rollen nicht so oft hintereinander an.'},
  repeat:{name:'Wiederholungen',unit:'Gleiche Nachrichten in 15 Sekunden',initial:4,min:2,max:25,warning:'Bitte poste dieselbe Nachricht nicht mehrmals hintereinander.'},
  flood:{name:'Nachrichtenflut',unit:'Nachrichten in 10 Sekunden',initial:8,min:3,max:50,warning:'Bitte lass etwas Zeit zwischen deinen Nachrichten.'},
  mass:{name:'Massenmentions',optional:true,warning:'Bitte verwende @everyone und @here nur für wichtige Serverankündigungen.'},
  invite:{name:'Discord-Einladungen',optional:true,warning:'Bitte teile hier keine Discord-Einladungen.'},
  domains:{name:'Gesperrte Domains',optional:true,warning:'Bitte teile keine Links zu dieser Website.'},
  caps:{name:'Capslock',optional:true,unit:'Prozent Großbuchstaben (ab 15 Buchstaben)',initial:85,min:50,max:100,warning:'Bitte schreib längere Nachrichten nicht komplett in Großbuchstaben.'},
  spoiler:{name:'Spoiler-Spam',optional:true,unit:'Spoiler-Blöcke pro Nachricht',initial:8,min:2,max:50,warning:'Bitte fasse deine Spoiler in weniger Blöcken zusammen.'},
  blocked:{name:'Blockierte Wörter',warning:'Bitte lass diesen Ausdruck hier im Chat weg.'},
};
export const defaultAutoMod={
  enabled:false,words:[],blockedDomains:[],allowedDomains:[],allowedInvites:[],
  ...Object.fromEntries(Object.entries(filters).map(([key,r])=>[key,{enabled:!r.optional,...(r.initial?{limit:r.initial}:{})}])),
};
