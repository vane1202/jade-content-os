import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {validateItem} from '../src/worker.js';

export const dataFiles=['workspace.json','inspiration-config.json','inspiration-web-cache.json','inspiration-domestic-cache.json','inspiration-targeted-cache.json','agent-reach.json','social-feed.json','social-private.json','publishing-environments.json','google-drive-config.json'];
const jobDirs=['topic-jobs','script-jobs','web-plan-jobs'];
const allowedName=name=>dataFiles.includes(name)||/^(topic-jobs|script-jobs|web-plan-jobs)\/[\w-]+\.json$/.test(name);
export function portableData(name,data){
 const d=structuredClone(data);
 if(name==='workspace.json'){if(!Array.isArray(d.items))throw Error('工作台记录格式错误');const ids=new Set();for(const i of d.items){validateItem(i);if(ids.has(i.id))throw Error('重复的记录编号');ids.add(i.id);}d.base={};d.lastSync=null;}
 if(name==='social-private.json'){delete d.token;d.enabled=false;}
 if(name==='social-feed.json'){d.jobs=[];d.errors=[];}
 if(name==='agent-reach.json'){d.settings={...d.settings,enabled:false,profile:''};d.connection={profiles:[]};d.errors=[];delete d.progress;delete d.facebookSampleVerification;}
 if(name==='publishing-environments.json')for(const v of Object.values(d)){delete v.profileDir;delete v.lastOpenedAt;}
 if(name.includes('/')&&['running','queued'].includes(d.status)){d.status='interrupted';d.error='迁移前任务未完成，请在新电脑重新提交';}
 return d;
}
export function readPortableData(root){const files={};const names=[...dataFiles];for(const dir of jobDirs){const folder=path.join(root,'local-data',dir);if(fs.existsSync(folder))for(const name of fs.readdirSync(folder))if(/^[\w-]+\.json$/.test(name))names.push(dir+'/'+name);}for(const name of names){const file=path.join(root,'local-data',name);if(fs.existsSync(file))files[name]=portableData(name,JSON.parse(fs.readFileSync(file,'utf8')));}return files;}
export function mapValues(value,fn){if(typeof value==='string')return fn(value);if(Array.isArray(value))return value.map(v=>mapValues(v,fn));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,mapValues(v,fn)]));return value;}
export function relocate(root){const file=path.join(root,'portable-manifest.json');if(!fs.existsSync(file))return;const m=JSON.parse(fs.readFileSync(file,'utf8'));const replacements=new Map();for(const asset of m.assets||[]){const target=path.resolve(root,asset.relative);if(!target.startsWith(path.resolve(root)+path.sep))throw Error('非法素材路径');if(!fs.existsSync(target))continue;for(const old of [asset.original,asset.resolved])if(old)replacements.set(old,target.replaceAll('\\','/'));asset.resolved=target.replaceAll('\\','/');}for(const name of dataFiles){const p=path.join(root,'local-data',name);if(!fs.existsSync(p))continue;const data=JSON.parse(fs.readFileSync(p,'utf8'));const next=JSON.stringify(mapValues(data,v=>replacements.get(v)||v),null,2);fs.writeFileSync(p+'.tmp',next);fs.renameSync(p+'.tmp',p);}fs.writeFileSync(file,JSON.stringify(m,null,2));}
export function exportData(root){const backup={format:'jade-windows-data-v1',createdAt:new Date().toISOString(),files:readPortableData(root)};const dir=path.join(root,'migration-backups');fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,'data-'+new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8)+'.json');fs.writeFileSync(file,JSON.stringify(backup,null,2));return file;}
export function importData(root,file){const b=JSON.parse(fs.readFileSync(file,'utf8'));if(b.format!=='jade-windows-data-v1'||!b.files?.['workspace.json'])throw Error('不是 Windows 迁移版数据备份');for(const name of Object.keys(b.files))if(!allowedName(name))throw Error('备份包含未知文件');const validated=Object.fromEntries(Object.entries(b.files).map(([name,d])=>[name,portableData(name,d)]));const previous=exportData(root);for(const [name,d] of Object.entries(validated)){const p=path.join(root,'local-data',name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p+'.tmp',JSON.stringify(d,null,2));fs.renameSync(p+'.tmp',p);}relocate(root);return previous;}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');try{const command=process.argv[2];if(command==='relocate')relocate(root);else if(command==='export')console.log(exportData(root));else if(command==='import')console.log('原数据已备份：'+importData(root,process.argv[3]));else throw Error('未知操作');}catch(e){console.error(e.message);process.exitCode=1;}}
