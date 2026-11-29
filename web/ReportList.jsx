import {reportText,measureNames,measureStatus} from '../shared/report-language.mjs';
import {uiText, uiLocale} from './language';
import React from 'react';

export default function ReportList({data}){
  return <div className="audit-history">{data.items.map(r=><details className="audit-event" key={r.id}>
    <summary><span><strong>{r.source.name}</strong><small>{r.id} · {r.entries.length}{" "+uiText("Meldung(en)")}</small></span><span className="audit-state">{reportText(uiLocale,r.status)}</span></summary>
    <dl><dt>{uiText("Nachricht")}</dt><dd>{r.source.text||uiText("[Ohne Text]")}</dd><dt>{uiText("Original")}</dt><dd><a href={'https://discord.com/channels/'+data.guild+'/'+r.source.channel+'/'+r.source.id} target="_blank" rel="noreferrer">{uiText("In Discord öffnen")}</a></dd>
    {r.source.attachments.length>0&&<><dt>{uiText("Anhänge")}</dt><dd>{r.source.attachments.map((a,i)=><div key={i}><a href={a.url} target="_blank" rel="noreferrer">{a.name}</a></div>)}</dd></>}
    {r.parent&&<><dt>{uiText("Antwort auf")+" "}{r.parent.name}</dt><dd>{r.parent.text||uiText("[Ohne Text]")}</dd></>}
    <dt>{uiText("Meldungen")}</dt><dd>{r.entries.map(e=><div key={e.user}>{new Date(e.at).toLocaleString(uiLocale)} · {e.user} · {e.reason}</div>)}</dd>
    {r.owner&&<><dt>{uiText("Zuständig")}</dt><dd>{r.owner}</dd></>}
    {r.notes.length>0&&<><dt>{uiText("Interne Notizen und Belege")}</dt><dd>{r.notes.map((n,i)=><div key={i}>{new Date(n.at).toLocaleString(uiLocale)} · {n.user} · {n.text}</div>)}</dd></>}
    {r.measures?.length>0&&<><dt>{uiText("Maßnahmen und Appeals")}</dt><dd>{r.measures.map(e=><div key={e.key}>{reportText(uiLocale,measureNames[e.action]||e.action)} · {measureStatus(uiLocale,e.status)} · {e.key}{e.appeal?" "+uiText("· Appeal")+" "+reportText(uiLocale,e.appeal.status):''}</div>)}</dd></>}
    {r.decision&&<><dt>{uiText("Entscheidung")}</dt><dd>{r.decision}</dd></>}</dl></details>)}</div>;
}
