import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {validateItem} from '../src/worker.js';
import {planSync,finishSync} from './sync-core.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=path.join(root,'local-data'),file=path.join(dir,'workspace.json'),backups=path.join(dir,'backups');
fs.mkdirSync(backups,{recursive:true});
const read=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{items:[],base:{},lastSync:null};
function write(data){if(fs.existsSync(file)){const name=Date.now()+'-'+randomUUID()+'.json';fs.copyFileSync(file,path.join(backups,name));const files=fs.readdirSync(backups).sort();for(const old of files.slice(0,Math.max(0,files.length-40)))fs.unlinkSync(path.join(backups,old));}const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(data,null,2));fs.renameSync(temp,file);}
const sessions=new Map();const origin='http://127.0.0.1:4318';
const server=http.createServer(async(req,res)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Type','application/json;charset=utf-8');const reply=(v,status=200)=>{res.statusCode=status;res.end(JSON.stringify(v));};
try{
 if(req.headers.host!=='127.0.0.1:4318')return reply({error:'仅允许本机访问'},403);
 if(req.method!=='GET'&&(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json')))return reply({error:'请求来源不匹配'},403);
 const url=new URL(req.url,origin);let state=read();
 if(req.method==='GET'&&url.pathname==='/api/items')return reply({items:state.items});
 if(req.method==='GET'&&url.pathname==='/api/local-status')return reply({lastSync:state.lastSync,count:state.items.length,storage:dir});
 if(req.method==='GET'&&url.pathname==='/api/local-backup'){res.setHeader('Content-Disposition','attachment; filename="jade-workspace-backup.json"');return reply({format:'jade-content-os-v1',items:state.items});}
 if(req.method==='POST'||req.method==='PUT'){
  let body='';for await(const chunk of req){body+=chunk;if(body.length>20_000_000)return reply({error:'数据超过20MB，请拆分'},413);}const data=JSON.parse(body);state=read();
  if(url.pathname==='/api/item'&&req.method==='PUT'){validateItem(data);const item={...data,updated:Date.now()};state.items=state.items.filter(i=>i.id!==item.id);state.items.push(item);write(state);return reply({ok:true,updated:item.updated});}
  if(url.pathname==='/api/batch'&&req.method==='POST'){if(!Array.isArray(data.items)||data.items.length>150)throw Error('每次最多150条');data.items.forEach(validateItem);for(const item of data.items)if(!state.items.some(i=>i.id===item.id))state.items.push({...item,updated:Date.now()});write(state);return reply({ok:true});}
  if(url.pathname==='/api/sync-plan'){if(!Array.isArray(data.items)||data.items.length>10000)throw Error('云端记录不完整');data.items.forEach(validateItem);const id=randomUUID();const plan=planSync(state.items,data.items,state.base,randomUUID);sessions.set(id,{snapshot:state.items,created:Date.now()});return reply({id,...plan});}
  if(url.pathname==='/api/sync-finish'){const session=sessions.get(data.id);if(!session||Date.now()-session.created>600000)throw Error('同步会话已过期，请重新同步');if(!Array.isArray(data.items))throw Error('同步结果不完整');data.items.forEach(validateItem);const result=finishSync(state.items,data.items,session.snapshot);write({...result,lastSync:new Date().toISOString()});sessions.delete(data.id);return reply({ok:true,count:result.items.length});}
 }
 if(req.method==='GET'&&url.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');const readSource=name=>fs.readFileSync(path.join(root,'src',name),'utf8');return res.end(readSource('index.html').replace('/*__APP_CSS__*/',readSource('style.css')).replace('/*__APP_JS__*/',readSource('app.js')+'\n'+readSource('sync-ui.js')));}
 return reply({error:'没有这个操作'},404);
}catch(e){return reply({error:e.message},400);}});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'工作台已启动：'+origin:e.message);process.exitCode=1;});
server.listen(4318,'127.0.0.1',()=>console.log('本地工作台：'+origin+'\n数据目录：'+dir));
