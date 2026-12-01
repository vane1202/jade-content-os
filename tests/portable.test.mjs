import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {portableData,relocate,exportData,importData} from '../scripts/portable-data.mjs';
const record={id:'ref-test',kind:'reference',day:'',updated:1,payload:{title:'素材',location:'D:/old/video.mp4'}};
test('migration resets credentials, browser bindings and unfinished jobs',()=>{
 assert.deepEqual(portableData('social-private.json',{token:'secret',enabled:true,limit:5}),{enabled:false,limit:5});
 const reach=portableData('agent-reach.json',{settings:{enabled:true,profile:'old'},connection:{profiles:[{id:'old'}],verifiedSearch:true},items:[{id:'sample'}]});
 assert.equal(reach.settings.enabled,false);assert.deepEqual(reach.connection,{profiles:[]});assert.equal(reach.items.length,1);
 assert.equal(portableData('topic-jobs/test.json',{status:'running'}).status,'interrupted');
});
test('asset references relocate across folder moves without changing prose',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'jade-portable-'));const moved=root+' moved';
 try{fs.mkdirSync(path.join(root,'local-data'));fs.mkdirSync(path.join(root,'assets'));fs.writeFileSync(path.join(root,'assets/video.mp4'),'fixture');
 fs.writeFileSync(path.join(root,'portable-manifest.json'),JSON.stringify({assets:[{original:'D:/old/video.mp4',relative:'assets/video.mp4'}]}));
 fs.writeFileSync(path.join(root,'local-data/workspace.json'),JSON.stringify({items:[{...record,payload:{...record.payload,notes:'参考 D:/old/video.mp4 的动作'}}]}));
 relocate(root);let d=JSON.parse(fs.readFileSync(path.join(root,'local-data/workspace.json')));assert.equal(d.items[0].payload.location,path.join(root,'assets/video.mp4').replaceAll('\\','/'));assert.equal(d.items[0].payload.notes,'参考 D:/old/video.mp4 的动作');
 fs.renameSync(root,moved);relocate(moved);d=JSON.parse(fs.readFileSync(path.join(moved,'local-data/workspace.json')));assert.equal(d.items[0].payload.location,path.join(moved,'assets/video.mp4').replaceAll('\\','/'));
 }finally{for(const p of [root,moved])if(fs.existsSync(p))fs.rmSync(p,{recursive:true});}
});
test('data backup round trip validates records and blocks traversal before writes',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'jade-backup-'));
 try{fs.mkdirSync(path.join(root,'local-data'));const p=path.join(root,'local-data/workspace.json');fs.writeFileSync(p,JSON.stringify({items:[record],base:{old:1},lastSync:'old'}));
 const backup=exportData(root);fs.writeFileSync(p,JSON.stringify({items:[]}));const previous=importData(root,backup);assert.ok(fs.existsSync(previous));assert.equal(JSON.parse(fs.readFileSync(p)).items.length,1);assert.deepEqual(JSON.parse(fs.readFileSync(p)).base,{});
 const bad=path.join(root,'bad.json');fs.writeFileSync(bad,JSON.stringify({format:'jade-windows-data-v1',files:{'workspace.json':{items:[]},'../escape.json':{}}}));const before=fs.readFileSync(p,'utf8');assert.throws(()=>importData(root,bad),/未知/);assert.equal(fs.readFileSync(p,'utf8'),before);
 fs.writeFileSync(bad,JSON.stringify({format:'jade-windows-data-v1',files:{'workspace.json':{items:[record,record]}}}));assert.throws(()=>importData(root,bad),/重复/);assert.equal(fs.readFileSync(p,'utf8'),before);
 }finally{fs.rmSync(root,{recursive:true});}
});
