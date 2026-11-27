export function excluded(message,c) {
  return message.bot || message.webhook || message.guildId!==c.guildId || message.channelId===c.logChannelId ||
    c.excludedChannels.some(id=>[message.channelId,message.parentId,message.categoryId].includes(id)) ||
    c.excludedUsers.includes(message.authorId) || message.roles?.some(id=>c.excludedRoles.includes(id));
}
export function selectAction(result,c,learning,{complete=true}={}) {
  if(c.mode!=='active') return {action:'none',reason:c.mode==='shadow'?'Lernphase – keine Maßnahme':'Moderation pausiert'};
  if(!complete) return {action:'review',reason:'Inhalt konnte nicht vollständig geprüft werden'};
  if(result.verdict!=='violation') return {action:result.verdict==='review'?'review':'none',reason:result.reason};
  const rule=c.rules.find(r=>r.id===result.ruleId && r.enabled);
  if(!rule||!rule.automatic) return {action:'review',reason:'Automatik für diese Regel nicht freigegeben'};
  if(!learning.find(r=>r.id===rule.id)?.ready) return {action:'review',reason:'Noch nicht genügend bestätigte Fälle für diese Regel'};
  if(result.confidence<c.confidenceThreshold) return {action:'review',reason:'KI-Einschätzung unter der eingestellten Schwelle'};
  return {action:rule.action,reason:result.reason};
}
const commonWords=new Set('aber als auch auf aus bei bin bis das dass dem den der des die dir doch ein eine einem einen einer er für hat ich ihr ihn ihm ist mit mir nach oder sich sie sind und uns vom von war was wem wen wer wie wir zum zur'.split(' '));
export function chooseExamples(cases,text) {
  const words=new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[])
    .filter(word=>!commonWords.has(word) && !/^(?:a?(?:ha)+h?|(?:he)+|lol+|okay)$/u.test(word)));
  return cases.map(c=>({c,score:[...new Set((c.content||'').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[])].filter(w=>words.has(w)).length}))
    .filter(({c,score})=>score>0 || (text.trim() && c.content.trim().toLowerCase()===text.trim().toLowerCase()))
    .sort((a,b)=>b.score-a.score).slice(0,6).map(({c})=>({text:c.content.slice(0,1200),verdict:c.feedback.verdict,ruleId:c.feedback.ruleId,reason:c.feedback.note||''}));
}
