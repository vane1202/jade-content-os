import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
export function migrateJadeStories(state){
 const next=structuredClone(state),settings=next.items.find(r=>r.id==='settings');
 if(settings?.payload.storyMigrationVersion===1)return {state:next,changed:false};
 const personaIds=new Set(next.items.filter(r=>r.kind==='account'&&r.payload.accountType!=='platform').map(r=>r.id));
 for(const r of next.items){const p=r.payload;let changed=false;
  if(r.kind==='settings'){Object.assign(p,{voice:'',personaName:'',personaBackground:'',personaAppearance:'',storyMigrationVersion:1,contentStrategyVersion:'2026-10-19-warm-jade-stories'});changed=true;}
  if(r.kind==='account'&&p.accountType!=='platform'){for(const key of ['title','persona','name','background','appearance','voice','notes'])p[key]='';p.quota=0;changed=true;}
  if(r.kind==='account'&&p.accountType==='platform'){if(personaIds.has(p.personaId)){p.personaId='';changed=true;}if(p.owner?.includes('阿成')){p.owner='';changed=true;}if(p.contentRole?.includes('解压')){p.contentRole=p.contentRole.replaceAll('翡翠解压','翡翠故事').replaceAll('解压视频','翡翠故事');changed=true;}}
  if(r.kind==='task'){if(p.channel==='calm'&&!p.contentFormat&&!p.story){p.contentFormat='legacy_relaxation';changed=true;}if(personaIds.has(p.account)){p.account='';p.voice='';changed=true;}if(p.voice?.includes('阿成')){p.voice='';changed=true;}}
  if(changed)r.updated=Math.max(Date.now(),Number(r.updated||0)+1);
 }
 return {state:next,changed:true};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const dir=path.resolve(process.argv[2]||'local-data'),file=path.join(dir,'workspace.json');const current=JSON.parse(fs.readFileSync(file,'utf8')),result=migrateJadeStories(current);
 if(result.changed){const backup=path.join(dir,'backups','before-jade-stories-'+Date.now()+'.json');fs.mkdirSync(path.dirname(backup),{recursive:true});fs.copyFileSync(file,backup);fs.writeFileSync(file+'.tmp',JSON.stringify(result.state,null,2));fs.renameSync(file+'.tmp',file);console.log(JSON.stringify({changed:true,backup,items:result.state.items.length}));}else console.log(JSON.stringify({changed:false}));
}
