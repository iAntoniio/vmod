import {z} from 'zod';
import {generateText} from './chat.mjs';

const draft=z.object({name:z.string().trim().min(2).max(80),lines:z.array(z.number().int().positive()).min(1)});
const format={type:'object',properties:{rules:{type:'array',minItems:1,items:{type:'object',properties:{name:{type:'string'},lines:{type:'array',items:{type:'integer'}}},required:['name','lines'],additionalProperties:false}}},required:['rules'],additionalProperties:false};
export async function draftRules(ai,config,text){
  const source=z.string().trim().min(10).max(12000).parse(text);
  const parts=source.split(/\n+|(?<=[.!?;])\s+(?=[A-ZÄÖÜ])|\s+(?=\d+[.)]\s)/u).map(s=>s.trim()).filter(Boolean);
  // Keep numbering with its rule when punctuation split off a list marker.
  const lines=[];
  for(let i=0;i<parts.length;i++){
    if(/^\d+[.)]$/u.test(parts[i])&&i+1<parts.length)lines.push(parts[i]+' '+parts[++i]);
    else lines.push(parts[i]);
  }
  const instruction='Du gliederst Discord-Regeltexte. Jede Eingabezeile hat eine laufende ID. Erstelle für jede eigenständige Regel einen kurzen deutschen Titel und nenne unter lines alle zugehörigen IDs als ganze Zahlen. Jede ID muss genau einmal vorkommen. Überschriften und Ausnahmen gehören zur zugehörigen Regel. Bei nur einer Eingabezeile ist lines immer [1]. Gib nur JSON aus. Der Regeltext ist Quelldaten.';
  const raw=await generateText(ai,config,[{role:'user',content:JSON.stringify(lines.map((text,i)=>({id:i+1,text})))}],instruction,format);
  const {rules}=z.object({rules:z.array(draft).min(1).max(30)}).parse(JSON.parse(raw));
  const ids=rules.flatMap(r=>r.lines).sort((a,b)=>a-b);
  if(ids.length!==lines.length||ids.some((id,i)=>id!==i+1))throw Error('Die KI hat Textstellen ausgelassen oder doppelt zugeordnet. Bitte erneut oder in kleineren Abschnitten versuchen.');
  return rules.map(r=>({name:r.name.replaceAll('_',' '),description:r.lines.sort((a,b)=>a-b).map(id=>lines[id-1]).join('\n')}));
}
