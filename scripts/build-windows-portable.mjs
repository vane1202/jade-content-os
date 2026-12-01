import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {dataFiles,readPortableData} from './portable-data.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function buildPortable(destination,node=process.execPath){
 const out=path.resolve(destination);if(fs.existsSync(out))throw Error('目标文件夹已存在，请使用新目录');
 if(path.basename(node).toLowerCase()!=='node.exe')throw Error('需要 Windows node.exe');
 fs.mkdirSync(out,{recursive:true});
 for(const dir of ['src','scripts'])fs.cpSync(path.join(root,dir),path.join(out,dir),{recursive:true});
 fs.mkdirSync(path.join(out,'dist'));fs.copyFileSync(path.join(root,'dist/index.html'),path.join(out,'dist/index.html'));
 for(const name of ['package.json','package-lock.json'])fs.copyFileSync(path.join(root,name),path.join(out,name));
 fs.mkdirSync(path.join(out,'runtime'));fs.copyFileSync(node,path.join(out,'runtime/node.exe'));
 const license=path.join(path.dirname(node),'LICENSE');if(fs.existsSync(license))fs.copyFileSync(license,path.join(out,'runtime/NODE-LICENSE.txt'));
 fs.mkdirSync(path.join(out,'node_modules'));fs.cpSync(path.join(root,'node_modules/opencc-js'),path.join(out,'node_modules/opencc-js'),{recursive:true});
 fs.mkdirSync(path.join(out,'local-data'));fs.mkdirSync(path.join(out,'logs'));
 const files=readPortableData(root),assets=[],missing=[];const seen=new Map();
 function scan(value,key=''){if(typeof value==='string'&&['location','localPath','filePath','referencePath','resultPath'].includes(key)&&/^[A-Za-z]:[/\\]/.test(value)){
  if(seen.has(value))return;if(!fs.existsSync(value)||!fs.statSync(value).isFile()){missing.push(value);seen.set(value,null);return;}
  const relative='assets/'+createHash('sha256').update(value).digest('hex').slice(0,12)+'-'+path.basename(value);fs.mkdirSync(path.join(out,'assets'),{recursive:true});fs.copyFileSync(value,path.join(out,relative));assets.push({original:value,relative,bytes:fs.statSync(value).size});seen.set(value,relative);
 }else if(Array.isArray(value))value.forEach(v=>scan(v,key));else if(value&&typeof value==='object')for(const [k,v] of Object.entries(value))scan(v,k);}
 scan(files['workspace.json']);
 for(const [name,data] of Object.entries(files)){const target=path.join(out,'local-data',name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(data,null,2));}
 for(const name of fs.readdirSync(path.join(root,'local-data')))if(/\.(jpg|jpeg|png|webp)$/i.test(name))fs.copyFileSync(path.join(root,'local-data',name),path.join(out,'local-data',name));
 fs.writeFileSync(path.join(out,'portable-manifest.json'),JSON.stringify({format:'jade-windows-portable-v1',createdAt:new Date().toISOString(),nodeVersion:process.version,records:files['workspace.json']?.items.length||0,dataFiles:Object.keys(files),assets,missing,credentialsIncluded:false},null,2));
 fs.copyFileSync(path.join(root,'windows/Workbench.ps1'),path.join(out,'Workbench.ps1'));
 const actions={'Start':'start','Stop':'stop','Check':'check','Backup':'backup','Import':'import'};
 for(const [name,action] of Object.entries(actions))fs.writeFileSync(path.join(out,name+'.cmd'),'@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Workbench.ps1" -Action '+action+'\r\nif errorlevel 1 pause\r\n');
 fs.copyFileSync(path.join(root,'Windows迁移版使用说明.md'),path.join(out,'使用说明.md'));
 fs.writeFileSync(path.join(out,'素材迁移报告.json'),JSON.stringify({copied:assets,missing,notice:'仅复制已登记的本地文件；文本中提及、未登记或不存在的素材需自行补充。'},null,2));
 return {directory:out,records:files['workspace.json']?.items.length||0,assets:assets.length,missing:missing.length};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{execFileSync(process.execPath,['scripts/build.mjs'],{cwd:root,stdio:'inherit'});const target=process.argv[2]||path.join(root,'releases','JadeWorkbench-Windows-'+new Date().toISOString().replaceAll(':','-'));console.log(JSON.stringify(buildPortable(target),null,2));}catch(e){console.error(e.message);process.exitCode=1;}}
