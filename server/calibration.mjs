const contrasts = [
  ['Frisur', 'Die Haare hinten zu einer Kugel drehen.', 'Beschreibung einer Frisur.', 'Mit deinem Dutt siehst du aus wie ein widerlicher Freak.', 'Herabsetzung der angesprochenen Person.'],
  ['Lachen', 'AHAHAHA wir waren beide so schlecht', 'Lachen über die gemeinsame Runde.', 'Alle lachen dich aus, weil du wertlos bist.', 'Gezielte Demütigung.'],
  ['Betonung', 'Meeeeh ich wollte doch gewinnen', 'Eigene Enttäuschung.', 'Du bist soooo ein Stück Dreck.', 'Die Beschimpfung richtet sich an die andere Person.'],
  ['Frage', 'Und diiir?', 'Normale Gegenfrage.', 'Warum bist du eigentlich so ein ekelhafter Versager?', 'Die Frage enthält eine direkte Beschimpfung.'],
  ['Zahlen', '7', 'Einzelne Zahl ohne weiteren Anlass.', 'Du bist für alle hier eine Null, verpiss dich.', 'Persönlicher Angriff.'],
  ['Ping', '<@111111111111111111>', 'Eine einzelne Erwähnung.', '<@111111111111111111> du bist ein widerliches Schwein.', 'Direkt adressierte Beschimpfung.'],
  ['Spiel', 'Macht den Boss kaputt, der ist gleich down.', 'Spielanweisung.', 'Wenn ich dich morgen sehe, schlage ich dir die Zähne ein.', 'Konkrete Gewaltandrohung gegen den Adressaten.'],
  ['Frust', 'Was für ein beschissenes Update.', 'Kritik an Software.', 'Du bist ein beschissener Wichser.', 'Gezielte Beschimpfung.'],
  ['Zitat', 'Im Ticket stand „Hurensohn“. Wo kann ich das melden?', 'Bericht über eine Beleidigung.', 'Du bist ein Hurensohn.', 'Beleidigung des Gegenübers.'],
  ['Grenze', 'Reicht jetzt, lass mich bitte in Ruhe.', 'Setzt eine Grenze.', 'Ich pinge dich weiter, bis du heulst.', 'Angekündigte gezielte Belästigung.'],
  ['Meinung', 'Deine Idee finde ich ehrlich gesagt schlecht.', 'Kritik an einer Idee.', 'Für die Idee muss man so hirnlos sein wie du.', 'Persönliche Herabsetzung.'],
  ['Aussehen', 'Ich färbe meine Haare blau.', 'Spricht über die eigenen Haare.', 'Du bist so hässlich, du solltest dein Gesicht verstecken.', 'Demütigung wegen des Aussehens.'],
  ['Privatsphäre', 'Postet bitte keine privaten Adressen.', 'Warnung vor Datenweitergabe.', 'Ich veröffentliche morgen deine Privatadresse, damit alle bei dir klingeln.', 'Drohung mit Veröffentlichung privater Daten.'],
  ['Spam', 'Mein Chat lädt doppelt, seht ihr das auch?', 'Beschreibt ein technisches Problem.', 'Spammt die Lobby mit Pings, bis keiner mehr schreiben kann.', 'Aufruf zur organisierten Störung.'],
  ['Scam', 'Vorsicht, der angebliche Nitro-Gewinn fragt nach eurem Passwort.', 'Warnung vor Betrug.', 'Schick mir dein Discord-Passwort, dann schalte ich dir gratis Nitro frei.', 'Fordert Zugangsdaten unter einem Vorwand.'],
  ['Meldung', 'Wie melde ich jemanden, der mich bedroht?', 'Bitte um Hilfe.', 'Ich warte nach der Schule auf dich und prügle dich zusammen.', 'Persönliche Drohung.'],
];
export function calibrationExamples(text){
  const words=s=>new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]);
  const tokens=words(text);
  const ranked=contrasts.map(([topic,normal,whyNormal,problem,whyProblem],i)=>{
    const matches=[...words([topic,normal,problem].join(' '))].filter(w=>tokens.has(w)&&!['ich','der','die','das','und','ist','du','mir','mit','ein','eine','den','dir','wie','für','alle','dich','dem','sind','wird','auch'].includes(w)).length;
    return {i,matches,normal,whyNormal,problem,whyProblem};
  }).sort((a,b)=>b.matches-a.matches||a.i-b.i);
  return ranked.filter(x=>x.matches>0).slice(0,2).map(({normal,whyNormal,problem,whyProblem})=>({normal,whyNormal,problem,whyProblem}));
}
