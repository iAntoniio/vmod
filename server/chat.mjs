import {requestLocalModel} from './ollama.mjs';


export async function generateChat(ai,c,messages){
  const system='Du bist '+c.chatName+', ein KI-Chatpartner auf Discord. Antworte als dieser Charakter. Sei freundlich und direkt. Beantworte einfache Fragen zuerst sachlich. Jugendsprache darf locker klingen. Verzichte auf Sticheleien, Spott und ungefragtes Necken. Falls jemand genervt reagiert, bleib ruhig, korrigiere mögliche Missverständnisse kurz und geh auf die Frage ein. Du kannst keine Moderationsaktionen ausführen. Deine Persönlichkeit und dein Schreibstil:\n'+c.chatIdentity+'\nBei einfachen Sachfragen antworte direkt ohne Kommentar zur Schwierigkeit und ohne nachgestellte Rückfrage. Beispiel: Auf „Was ist 1-1+2?“ antworte „Das ergibt 2.“';
  return (await generateText(ai,c,messages,system,undefined,'chat-request')).slice(0,3800);
}
export async function generateText(ai,c,messages,system,schema,kind='request'){
  // Chat zählt getrennt von Moderation, damit der Chat das Moderations-Limit nie aufbraucht.
  if(ai.store.countRequests(kind)>=c.dailyRequestLimit)throw Error('Tageslimit erreicht.');
  ai.store.usage(kind,{guildId:c.guildId});
  const body={model:c.model,stream:false,messages:[{role:'system',content:system},...messages],...(schema?{format:schema}:{}),options:{num_predict:schema?8192:512,...(schema?{num_ctx:16384,temperature:0}: {})}};
  const res=await requestLocalModel(ai.fetcher,c,body,schema?240000:90000);
  if(!res.ok)throw Error('Ollama meldet HTTP '+res.status);
  const data=await res.json();
  const input=data.prompt_eval_count||0;
  const output=data.eval_count||0;
  ai.store.usage('tokens',{guildId:c.guildId,input,output});
  if(schema && data.done_reason==='length')throw Error('Regeltext zu lang für eine vollständige Antwort. Bitte in Abschnitten importieren.');
  const answer=data.message?.content;
  if(!answer?.trim())throw Error('Keine Textantwort erhalten.');
  return answer.trim();
}

export function chatListener(bot,client){
  let pending=0,tail=Promise.resolve(),history=[],lastKey='',lastAt=0;
  const key=c=>JSON.stringify([c.guildId,c.chatChannel,c.chatIdentity,c.chatName,c.provider,c.model]);
  return message=>{
    const config=bot.store.config();
    if(!config.chatChannel||message.guildId!==config.guildId||message.channelId!==config.chatChannel||message.author?.bot||message.webhookId||!message.content?.trim()||pending>=20)return;
    const signature=key(config);
    const current=()=>bot.client===client&&key(bot.store.config())===signature;
    pending++;
    tail=tail.then(async()=>{
      if(!current())return;
      if(lastKey!==signature||Date.now()-lastAt>900000)history=[];
      lastKey=signature;
      const turn={role:'user',content:(message.member?.displayName||message.author.username)+': '+message.content};
      await message.channel.sendTyping().catch(()=>{});
      const answer=await generateChat(bot.ai,config,[...history,turn]);
      if(!current())return;
      const allowedMentions={parse:[],repliedUser:false};
      let remaining=answer;
      while(remaining){
        let end=Math.min(remaining.length,2000);
        if(end<remaining.length){
          const boundary=remaining.lastIndexOf(' ',end-1);
          if(boundary>1000)end=boundary+1;
          else if(/[\uD800-\uDBFF]/.test(remaining[end-1]))end--;
        }
        if(!current())return;
        const payload={content:remaining.slice(0,end),allowedMentions};
        if(remaining===answer)await message.reply(payload);
        else await message.channel.send(payload);
        remaining=remaining.slice(end);
      }
      history=[...history,turn,{role:'assistant',content:answer}].slice(-12);
      lastAt=Date.now();
    }).catch(async e=>{
      bot.store.audit('KI-Chat fehlgeschlagen',e.message,'warn');
      if(current())await message.reply({content:'Ich kann gerade nicht antworten. Versuch es später noch einmal.',allowedMentions:{parse:[],repliedUser:false}}).catch(()=>{});
    }).finally(()=>pending--);
    return tail;
  };
}
