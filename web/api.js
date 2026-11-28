import {uiText} from './language';
let token='';
export async function api(path,body,method='POST') {
  if(!token){const r=await fetch('/api/session');if(!r.ok)throw new Error(uiText('Dashboard nicht erreichbar.'));token=(await r.json()).token;}
  const r=await fetch('/api'+path,body===undefined?{cache:'no-store'}:{method,headers:{'Content-Type':'application/json','X-Void-Session':token},body:JSON.stringify(body)});
  const value=await r.json().catch(()=>({}));if(!r.ok){if(r.status===403)token='';throw new Error(uiText(value.error||'Anfrage fehlgeschlagen.'));}return value;
}
