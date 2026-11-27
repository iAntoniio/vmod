const base='http://127.0.0.1:4317';
try {
 const health=await fetch(base+'/api/health',{signal:AbortSignal.timeout(3000)});
 if(!health.ok||(await health.json()).app!=='void-guard')throw new Error('V-Mod is not running on port 4317.');
 const {token}=await(await fetch(base+'/api/session')).json();
 const result=await fetch(base+'/api/shutdown',{method:'POST',headers:{'content-type':'application/json','x-void-session':token},body:'{}'});
 if(!result.ok)throw new Error('Could not stop the server.');
 console.log('V-Mod stopped.');
}catch(e){console.log('V-Mod is unreachable or already stopped.');process.exitCode=1;}
