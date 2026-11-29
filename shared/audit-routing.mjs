export const emptyRouting=()=>({main:'',groups:{},profiles:{}});

export function categoryConfig(config,key,actions,routes){
  return config.groups[key]??{
    enabled:true, actions,
    target:routes.some(r=>r.actions.some(a=>actions.includes(a)))?'existing':'main'
  };
}

export function destinations(config,key,actions,routes,action){
  const group=categoryConfig(config,key,actions,routes);
  if(!group.enabled||!group.actions.includes(action))return [];
  const extra=routes.filter(r=>r.actions.includes(action)&&(group.target==='existing'||!r.managed)).map(r=>r.channel);
  const primary=group.target==='main'?config.main:group.target==='existing'?'':group.target;
  return [...new Set([primary,...extra].filter(Boolean))].map(channel=>({channel,fields:config.profiles[channel]??routes.find(r=>r.channel===channel)?.fields??['user','reason']}));
}
