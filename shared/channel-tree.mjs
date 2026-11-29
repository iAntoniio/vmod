// Discord orders equal positions by snowflake. Keep IDs as strings throughout.
const byId=(a,b)=>a.id.length-b.id.length||(a.id<b.id?-1:a.id>b.id?1:0);
const byPosition=(a,b)=>(a.rawPosition??0)-(b.rawPosition??0)||byId(a,b);
const bucket=ch=>ch.type===4?2:[2,13].includes(ch.type)?1:0;
export function channelTree(rows){
  const children=new Map(),result=[];
  const known=new Set(rows.map(r=>r.id));
  for(const ch of rows){
    const parent=known.has(ch.parentId)?ch.parentId:null;
    if(!children.has(parent))children.set(parent,[]);
    children.get(parent).push(ch);
  }
  function visit(parent,category){
    const items=children.get(parent)||[];
    items.sort((a,b)=>bucket(a)-bucket(b)||byPosition(a,b));
    for(const ch of items){
      const group=ch.type===4?ch:category;
      result.push({...ch,categoryId:group?.id??null,categoryName:group?.name??''});
      visit(ch.id,group);
    }
  }
  visit(null,null);
  return result;
}

export function channelGroups(channels,query=''){
  const term=query.trim().replace(/^#/,'').toLowerCase();
  const groups=new Map();
  for(const ch of channels){
    if(![ch.name,ch.id,ch.categoryName,ch.categoryId].some(v=>v?.toLowerCase().includes(term)))continue;
    const key=ch.categoryId??(ch.type==null?'options':'uncategorized');
    if(!groups.has(key))groups.set(key,{key,name:ch.categoryName||'',channels:[],category:null});
    const group=groups.get(key);
    if(ch.type===4)group.category=ch;
    else group.channels.push(ch);
  }
  return [...groups.values()];
}
