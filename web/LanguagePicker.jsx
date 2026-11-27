import React from 'react';
import {Languages} from 'lucide-react';
import {languages, uiLocale, changeLanguage} from './language';

export default function LanguagePicker() {
  const label = {en:'Language',de:'Sprache',es:'Idioma'}[uiLocale];
  return <label className="language-picker">
    <Languages size={17} aria-hidden="true"/>
    <span>{label}</span>
    <select value={uiLocale} onChange={event=>changeLanguage(event.target.value)}>
      {Object.entries(languages).map(([code,name])=><option key={code} value={code} lang={code}>{name}</option>)}
    </select>
  </label>;
}
