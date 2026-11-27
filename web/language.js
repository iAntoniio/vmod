import translations from './translations.json' with {type:'json'};

export const languages = {en:'English',de:'Deutsch',es:'Español'};
const preference = 'vmod.dashboard.language';
function readPreference() {
  try {
    const saved = localStorage.getItem(preference);
    return Object.hasOwn(languages, saved) ? saved : 'en';
  } catch { return 'en'; }
}
export const uiLocale = readPreference();
document.documentElement.lang = uiLocale;

export function uiText(source) {
  return uiLocale === 'de' ? source : translations[source]?.[uiLocale] ?? source;
}

export function changeLanguage(language) {
  if (Object.hasOwn(languages, language) && language !== uiLocale) {
    localStorage.setItem(preference, language);
    window.location.reload();
  }
}
