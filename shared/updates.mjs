import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import pkg from '../package.json' with {type:'json'};

export const installedVersion = pkg.version;
export const repository = 'iAntoniio/vmod';
export const releaseFiles = ['package.json','package-lock.json','README.md','index.html','vite.config.js','Start-VMod.cmd','Stop-VMod.cmd','Update-VMod.cmd'];
export const sourceDirs = ['public','scripts','server','shared','tests','web'];
export function installId(root) {
  const path = resolve(root);
  return createHash('sha256').update(process.platform === 'win32' ? path.toLowerCase() : path).digest('hex');
}
export function newer(version, current = installedVersion) {
  const stable = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
  if (!stable.test(version) || !stable.test(current)) throw Error('Invalid stable version.');
  const a = version.split('.').map(Number), b = current.split('.').map(Number);
  for (let i=0;i<3;i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
export async function github(url, fetcher = fetch) {
  const res = await fetcher(url,{headers:{'User-Agent':'V-Mod-updater'},signal:AbortSignal.timeout(30000)});
  if (!res.ok) throw Error('GitHub HTTP '+res.status);
  return res;
}
export async function latest(fetcher = fetch) {
  const commit = await (await github('https://api.github.com/repos/'+repository+'/commits/main',fetcher)).json();
  if (!/^[0-9a-f]{40}$/.test(commit.sha)) throw Error('Invalid GitHub commit.');
  const manifest = await (await github('https://raw.githubusercontent.com/'+repository+'/'+commit.sha+'/package.json',fetcher)).json();
  if (manifest.name !== pkg.name) throw Error('Unexpected GitHub project.');
  return {version:manifest.version,sha:commit.sha,available:newer(manifest.version)};
}
