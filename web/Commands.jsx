import {uiText} from './language';
import React, {useEffect, useState} from 'react';
import {api} from './api';

const examples = {
  id: '123456789012345678', user: uiText("@Mitglied"), alt: uiText("@Zweitkonto"),
  reason: uiText("Wiederholter Spam"), time: '30m', anzahl: '10', grund: uiText("Spam entfernen")
};

function example(command) {
  if (command.type === 3) return uiText("Nachrichtenmenü → Apps →")+" " + command.name;
  const options = command.name === 'modfall'
    ? command.options.filter(option => option.name === 'user')
    : (command.options || []).filter(option => option.required);
  const values = {...examples};
  if (command.name === 'unban') values.user = values.id;
  if (command.name === 'fall') values.id = uiText("<Fall-ID>");
  return ['/' + command.name, ...options.map(option => option.name + ':' + (values[option.name] ?? uiText("<Wert>")))].join(' ');
}

export default function Commands() {
  const [commands, setCommands] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    api('/commands').then(data => {if (active) setCommands(data);})
      .catch(e => {if (active) setError(e.message);});
    return () => {active = false;};
  }, [attempt]);
  const needle = query.trim().toLowerCase();
  const entries = (commands || []).map(command => ({
    command,
    title: command.type === 3 ? command.name : '/' + command.name,
    description: uiText(command.description) || uiText("Öffnet ein Meldeformular für die ausgewählte Nachricht.")
  })).filter(({title, description, command}) =>
    [title, description, ...(command.options || []).map(o => o.name + ' ' + uiText(o.description))]
      .some(value => value.toLowerCase().includes(needle))
  );
  return <>
    <div className="page-heading"><div><h1>{uiText("Commands")}</h1><p>{uiText("Alle Discord-Befehle von V-Mod. Öffne einen Eintrag für Parameter und ein Beispiel.")}</p></div></div>
    <section className="panel command-list">
      <label className="field"><span>{uiText("Befehle durchsuchen")}</span><input type="search" placeholder={uiText("Name, Aktion oder Parameter")} value={query} onChange={e => setQuery(e.target.value)}/></label>
      {error ? <p role="alert">{error} <button className="btn" onClick={() => setAttempt(a => a + 1)}>{uiText("Erneut laden")}</button></p> : !commands ? <p role="status">{uiText("Befehle werden geladen …")}</p> : !entries.length ? <p role="status">{uiText("Keine passenden Befehle gefunden.")}</p> : entries.map(({command, title, description}) =>
        <details key={command.name}>
          <summary><strong>{title}</strong><span>{description}</span></summary>
          <div className="command-help">
            {command.name === 'modfall' && <p>{uiText("Wähle ein Mitglied oder gib dessen Discord-ID ein. Mit „seite“ blätterst du durch den Verlauf.")}</p>}
            {command.options?.length > 0 && <dl>{command.options.map(option =>
              <div key={option.name}><dt><code>{option.name}</code> <small>{option.required ? uiText("Pflicht") : uiText("Optional")}</small></dt><dd>{uiText(option.description)}</dd></div>
            )}</dl>}
            <small>{command.type === 3 ? uiText("In Discord öffnen") : uiText("Beispiel")}</small><code className="command-example">{example(command)}</code>
          </div>
        </details>
      )}
    </section>
  </>;
}
