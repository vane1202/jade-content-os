import fs from 'node:fs';
import path from 'node:path';
import {fingerprint} from './sync-core.mjs';
import {validateItem} from '../src/worker.js';
export function createDriveBackup(dir,read,write){
 const configFile=path.join(dir,'google-drive-config.json');
 const config=()=>{try{return JSON.parse(fs.readFileSync(configFile,'utf8'));}catch{return {clientId:''};}};
 const revision=()=>fingerprint({items:read().items});
 return {
  config,
  save(data){const clientId=String(data.clientId||'').trim();if(clientId&&!/^[a-zA-Z0-9.-]+\.apps\.googleusercontent\.com$/.test(clientId))throw Error('请输入有效的 Google OAuth 客户端 ID');fs.writeFileSync(configFile,JSON.stringify({clientId},null,2));return {clientId};},
  snapshot(){return {format:'jade-content-os-v1',createdAt:new Date().toISOString(),scope:'workspace-records-only',items:read().items};},
  revision,
  restore(data){
   if(data.expectedRevision!==revision())throw Error('本地记录已变化，请重新查看备份后恢复');
   const backup=data.backup;if(backup?.format!=='jade-content-os-v1'||!Array.isArray(backup.items)||backup.items.length>10000)throw Error('不是有效的工作台备份');
   const ids=new Set();for(const item of backup.items){validateItem(item);if(ids.has(item.id))throw Error('备份存在重复记录');ids.add(item.id);}
   const state=read(),now=Date.now();write({...state,items:backup.items.map(i=>({...i,updated:Math.max(now,(Number(i.updated)||0)+1)})),base:{},lastSync:null});
   return {count:backup.items.length};
  }
 };
}
