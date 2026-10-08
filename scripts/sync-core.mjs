const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const normalize=value=>value===null||value===undefined?null:JSON.stringify(canonical(JSON.parse(value)));
export const fingerprint = item => item ? JSON.stringify(canonical({kind:item.kind,day:item.day||'',payload:item.payload})) : null;
export function planSync(local, remote, base={}, makeId=()=>crypto.randomUUID()) {
  const l=new Map(local.map(i=>[i.id,i])), r=new Map(remote.map(i=>[i.id,i]));
  const writes=[], conflicts=[];
  for(const id of new Set([...l.keys(),...r.keys()])) {
    const a=l.get(id), b=r.get(id), af=fingerprint(a), bf=fingerprint(b), before=normalize(base[id]);
    if(af===bf||!a)continue;
    if(!b||bf===before){writes.push({item:a,expectedUpdated:b?.updated??null});continue;}
    if(af===before)continue;
    // Never overwrite either version when both sides changed.
    const copy=structuredClone(a);copy.id='conflict-'+makeId();
    copy.payload.title=(copy.payload.title||'工作台设置')+'（本地冲突副本）';
    copy.payload.syncConflict={originalId:id,source:'local',detectedAt:new Date().toISOString()};
    if(copy.kind==='settings'){copy.kind='inspiration';copy.payload={title:'工作台设置（本地冲突副本）',notes:JSON.stringify(a.payload),syncConflict:copy.payload.syncConflict};}
    writes.push({item:copy,expectedUpdated:null});conflicts.push(id);
  }
  return {writes,conflicts};
}
export function finishSync(current, remote, snapshot) {
  const items=new Map(current.map(i=>[i.id,i])), old=new Map(snapshot.map(i=>[i.id,i])),base={};
  for(const item of remote){base[item.id]=fingerprint(item);if(fingerprint(items.get(item.id))===fingerprint(old.get(item.id)))items.set(item.id,item);}
  return {items:[...items.values()],base};
}
