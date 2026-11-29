import React,{useEffect,useState} from 'react';
import {api} from './api';
import {Languages} from 'lucide-react';
import {languages, uiLocale, changeLanguage} from './language';

export default function LanguagePicker({saved}) {
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    if(saved){changeLanguage(saved);return;}
    api('/language',{language:uiLocale},'PUT').catch(e=>setError(e.message));
  },[saved]);
  async function select(language){
    setBusy(true);setError('');
    try{await api('/language',{language},'PUT');changeLanguage(language);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const label = {en:'Language',de:'Sprache',es:'Idioma'}[uiLocale];
  return <label className="language-picker">
    <Languages size={17} aria-hidden="true"/>
    <span>{label}</span>
    <select value={uiLocale} disabled={busy} onChange={event=>select(event.target.value)}>
      {Object.entries(languages).map(([code,name])=><option key={code} value={code} lang={code}>{name}</option>)}
    </select>{error&&<small role="alert">{error}</small>}
  </label>;
}
