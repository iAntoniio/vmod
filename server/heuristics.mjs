// Heuristiken, die entscheiden, ob eine KI-Bewertung ein zweites Mal geprüft wird.
// Sie liegen hier gesammelt, damit sie getestet und angepasst werden können.

// Gedehnte Wörter oder Lachen ("hahaha", "jaaaa") sind normale Schreibweise.
export const isExpressiveText=text=>/(?:ha){2,}|(?:he){2,}|([\p{L}])\1{2,}/iu.test(text||'');

// Die Begründung beschreibt nur eine mögliche Deutung des Tons statt einer konkreten Handlung.
export function isSpeculativeTone(verdict){
  const reason=verdict.reason||'';
  const hedged=verdict.verdict==='review'||/könnte|könnten|möglicherweise|poten[tz]iell|interpretiert|gedeutet|denkbar/iu.test(reason);
  const toneTopic=/respekt|provok|beleidig|anstößig|abwert|spott|unangemessen|negativ|kränkend/iu.test(reason);
  return hedged&&toneTopic;
}

// Regeln, die ausdrücklich den Schreibstil betreffen, dürfen gedehnte Schreibweise bewerten.
export const hasExplicitStyleRule=rules=>rules.some(rule=>/großschreib|grossschreib|capslock|caps.?spam|dauerlachen|lachspam|buchstabenwiederholung|schreibstil|gedehnte (?:wörter|buchstaben)/iu.test(rule.name+' '+rule.description));

// Vereinfacht gedehnte Schreibweise für die Zweitprüfung.
export const smoothExpressive=text=>text.replace(/\ba?(?:ha){2,}h?\b/giu,'haha').replace(/([\p{L}])\1{2,}/giu,'$1');
