export async function requestLocalModel(fetcher, config, body, timeout) {
  const {ollamaUrl, model} = config;
  if (!['http://127.0.0.1:11434', 'http://localhost:11434'].includes(ollamaUrl)) {
    throw Error('Bitte eine lokale Ollama-Adresse verwenden.');
  }
  const inventory = await fetcher(ollamaUrl + '/api/tags', {redirect:'error', signal:AbortSignal.timeout(10000)});
  if (!inventory.ok) throw Error('Lokale Ollama-Modelle konnten nicht gelesen werden.');
  const {models} = await inventory.json();
  const entry = models?.find(item => item.name === model || item.name === model + ':latest');
  if (!entry || entry.remote_model || entry.remote_host || /(?:^|[:-])cloud(?:$|[:-])/i.test(model)) {
    throw Error('Bitte ein lokal installiertes Ollama-Modell auswählen.');
  }
  return fetcher(ollamaUrl + '/api/chat', {
    method:'POST', redirect:'error', headers:{'content-type':'application/json'},
    body:JSON.stringify(body), signal:AbortSignal.timeout(timeout)
  });
}
