import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
export function migrateRelaxationLane(state){
 const next=structuredClone(state),settings=next.items.find(r=>r.id==='settings');
 if(settings?.payload.relaxationMigrationVersion===1)return {state:next,changed:false};
 let moved=0,historicalAds=0;
 for(const r of next.items){const p=r.payload;let changed=false;
  if(r.kind==='task'&&p.channel==='ads'&&p.contentFormat!=='relaxation'){p.contentFormat='legacy_ads';historicalAds++;changed=true;}
  if(r.kind==='task'&&p.channel==='calm'&&p.contentFormat!=='jade_story'&&!p.story){p.previousChannel='calm';p.channel='ads';p.contentFormat='relaxation';moved++;changed=true;}
  if(r.kind==='settings'){Object.assign(p,{relaxationMigrationVersion:1,contentStrategyVersion:'2026-10-19-story-and-relaxation'});changed=true;}
  if(changed)r.updated=Math.max(Date.now(),Number(r.updated||0)+1);
 }
 return {state:next,changed:true,moved,historicalAds};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const dir=path.resolve(process.argv[2]||'local-data'),file=path.join(dir,'workspace.json'),result=migrateRelaxationLane(JSON.parse(fs.readFileSync(file,'utf8')));
 if(result.changed){const backup=path.join(dir,'backups','before-relaxation-lane-'+Date.now()+'.json');fs.mkdirSync(path.dirname(backup),{recursive:true});fs.copyFileSync(file,backup);fs.writeFileSync(file+'.tmp',JSON.stringify(result.state,null,2));fs.renameSync(file+'.tmp',file);console.log(JSON.stringify({changed:true,backup,moved:result.moved,historicalAds:result.historicalAds,items:result.state.items.length}));}else console.log(JSON.stringify({changed:false}));
}
