import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

function dpapi(text,unprotect=false) {
  const script = unprotect
    ? 'Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))'
    : 'Add-Type -AssemblyName System.Security; $b=[Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))';
  try { return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{input:text,encoding:'utf8',windowsHide:true,timeout:15000,stdio:['pipe','pipe','pipe']}).trim(); }
  catch { throw new Error('Lokale Schlüssel konnten unter diesem Windows-Benutzer nicht entschlüsselt/gespeichert werden.'); }
}
export class Secrets {
  constructor(dir){this.path=join(dir,'secrets.json');this.value={};if(existsSync(this.path)){const data=JSON.parse(readFileSync(this.path,'utf8'));this.value=data.encrypted?JSON.parse(dpapi(data.data,true)):data.data;if(Object.hasOwn(this.value,'geminiKey')){delete this.value.geminiKey;this.set({});}}}
  get(name){return this.value[name]||'';}
  set(values){this.value={...this.value,...values}; const payload=process.platform==='win32'?{encrypted:true,data:dpapi(JSON.stringify(this.value))}:{encrypted:false,data:this.value};writeFileSync(this.path+'.tmp',JSON.stringify(payload),{mode:0o600});renameSync(this.path+'.tmp',this.path);}
  status(){return {discord:!!this.get('discordToken'),encrypted:process.platform==='win32'};}
}
