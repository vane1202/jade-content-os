import {creativeLeadKind} from '../src/creative-leads.js';
import {loadStyles} from './load-styles.mjs';
import {topicEngines,scriptEngines,findGeminiDesktopExecutable} from './topic-engines.mjs';
import {createDriveBackup} from './drive-backup.mjs';
import {createMatrixEnvironments} from './matrix-environments.mjs';
import {validateMatrixAccount} from '../src/matrix-data.js';
import {createTopicService,planningReviews} from './codex-topic-service.mjs';
import {createTopicResearch} from './topic-sourcing.mjs';
import {createInspirationFeed} from './inspiration-feed.mjs';
import {createSocialCollector} from './social-collector.mjs';
import {createReachCollector} from './agent-reach-collector.mjs';
import {createWebPlanService} from './codex-web-service.mjs';
import {createScriptService} from './codex-script-service.mjs';
import {createPublishingService} from './publishing-service.mjs';
import {createCharacterLabService,findDreaminaExecutable} from './character-lab-service.mjs';
import {createViralStructureService} from './viral-structure-service.mjs';
import http from 'node:http';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {validateItem} from '../src/worker.js';
import {planSync,finishSync,fingerprint} from './sync-core.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=path.join(root,'local-data'),file=path.join(dir,'workspace.json'),backups=path.join(dir,'backups');
fs.mkdirSync(backups,{recursive:true});
const social=createSocialCollector(dir);
const inspirationFeed=createInspirationFeed(dir);
const reachCollector=createReachCollector(dir);
setInterval(()=>social.tick().catch(()=>{}),60000).unref();
setInterval(()=>{try{reachCollector.tick();}catch{}},60000).unref();
const read=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{items:[],base:{},lastSync:null};
function write(data){if(fs.existsSync(file)){const name=Date.now()+'-'+randomUUID()+'.json';fs.copyFileSync(file,path.join(backups,name));const files=fs.readdirSync(backups).sort();for(const old of files.slice(0,Math.max(0,files.length-40)))fs.unlinkSync(path.join(backups,old));}const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(data,null,2));fs.renameSync(temp,file);}
const driveBackup=createDriveBackup(dir,read,write);
const scriptService=createScriptService(dir,read,write);
const webPlanService=createWebPlanService(dir,read);
const publishing=createPublishingService(dir);
const characterLab=createCharacterLabService(dir,read,write);
const viralStructures=createViralStructureService(dir,{onImportItem:item=>reachCollector.addImportedItem(item)});
const matrixEnvironments=createMatrixEnvironments(read);
function topicSignals(){const all=[...inspirationFeed.cached().filter(i=>i.type!=='news'||creativeLeadKind(i))];for(const f of ['agent-reach.json','social-feed.json']){try{const cache=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));all.push(...(cache.items||[]).filter(i=>i.platform!=='Facebook'||i.contentType==='ad'));}catch{}}return all;}
const topicService=createTopicService(dir,read,write,topicSignals,undefined,createTopicResearch());
const publicTopicJob=j=>j?{...j,relaxationStrategyVersion:j.context.relaxationStrategyVersion,sources:[...j.context.signals,...j.context.inspirations,...(j.context.reviews||[]),...(j.candidateSources||j.reviewSources||[]).flat()],context:undefined}:null;

{const state=read(),existing=publishing.status().environments,added=[];for(const [platform,name] of Object.entries({facebook:'Facebook',tiktok:'TikTok',youtube:'YouTube'})){if(state.items.some(a=>a.kind==='account'&&a.payload.accountType==='platform'&&a.payload.platformId===platform&&a.payload.role==='主账号'&&!a.payload.archived))continue;const id='matrix-main-'+platform;if(state.items.some(a=>a.id===id))continue;const env=existing.find(e=>e.id===platform);added.push({id,kind:'account',day:'',updated:Date.now(),payload:{accountType:'platform',platformId:platform,platform:name,role:'主账号',title:name+'主账号',accountLabel:env?.accountLabel||'',accountUrl:env?.accountUrl||'',status:'待配置',market:'台湾',language:'普通话 / 繁体字幕',personaId:'',contentRole:'真实拍摄 / 翡翠故事 / 解压视频',quota:0,owner:'',notes:'实际账号信息与每日发布目标待填写；登录尚未核验。'}});}if(added.length){state.items.push(...added);write(state);}}

const sessions=new Map();const origin='http://127.0.0.1:4318';
const server=http.createServer(async(req,res)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Type','application/json;charset=utf-8');const reply=(v,status=200)=>{res.statusCode=status;res.end(JSON.stringify(v));};
try{
 if(req.headers.host!=='127.0.0.1:4318')return reply({error:'仅允许本机访问'},403);
 if(req.method!=='GET'&&(req.headers.origin!==origin||(req.method!=='DELETE'&&!req.headers['content-type']?.startsWith('application/json'))))return reply({error:'请求来源不匹配'},403);
 const url=new URL(req.url,origin);let state=read();
 if(req.method==='GET'&&url.pathname==='/api/characters')return reply({characters:characterLab.list(),engines:characterLab.engines(),local:true});
 const charMediaMatch=req.method==='GET'&&url.pathname.match(/^\/api\/characters\/([^/]+)\/media\/([^/]+)$/);
 if(charMediaMatch){const {buffer,contentType}=characterLab.readMedia(decodeURIComponent(charMediaMatch[1]),decodeURIComponent(charMediaMatch[2]));res.setHeader('Content-Type',contentType);res.setHeader('Cache-Control','private, max-age=300');res.statusCode=200;return res.end(buffer);}
 const charDetailMatch=req.method==='GET'&&url.pathname.match(/^\/api\/characters\/([^/]+)$/);
 if(charDetailMatch)return reply(characterLab.get(decodeURIComponent(charDetailMatch[1])));
 const charJobMatch=req.method==='GET'&&url.pathname.match(/^\/api\/character-jobs\/([^/]+)$/);
 if(charJobMatch)return reply(characterLab.getJob(decodeURIComponent(charJobMatch[1])));
 const charDeleteMatch=req.method==='DELETE'&&url.pathname.match(/^\/api\/characters\/([^/]+)$/);
 if(charDeleteMatch)return reply(characterLab.remove(decodeURIComponent(charDeleteMatch[1])));
 if(req.method==='GET'&&url.pathname==='/api/viral-structures')return reply({structures:viralStructures.list(),local:true});
 const viralJobMatch=req.method==='GET'&&url.pathname.match(/^\/api\/viral-jobs\/([^/]+)$/);
 if(viralJobMatch)return reply(viralStructures.getJob(decodeURIComponent(viralJobMatch[1])));
 const viralDeleteMatch=req.method==='DELETE'&&url.pathname.match(/^\/api\/viral-structures\/([^/]+)$/);
 if(viralDeleteMatch)return reply(viralStructures.remove(decodeURIComponent(viralDeleteMatch[1])));
 if(req.method==='GET'&&url.pathname==='/api/script-engines')return reply({engines:scriptEngines()});
 if(req.method==='GET'&&url.pathname==='/api/topic-engines')return reply({engines:topicEngines()});
 if(req.method==='GET'&&url.pathname==='/api/video-tools/status')return reply({local:true,geminiDesktop:!!findGeminiDesktopExecutable(),dreaminaCli:!!findDreaminaExecutable()});
 if(req.method==='GET'&&url.pathname==='/api/topic-reviews'){const reviews=planningReviews(state.items.filter(i=>i.kind!=='task'||i.payload.contentFormat!=='legacy_ads'&&(i.payload.channel!=='calm'||i.payload.contentFormat==='jade_story'||i.payload.story)));return reply({reviews,total:reviews.length,publication:reviews.filter(r=>r.recordType==='publication').length,summary:reviews.filter(r=>r.recordType==='content_summary').length,limit:15});}
 if(req.method==='GET'&&url.pathname==='/api/topic-jobs')return reply({job:publicTopicJob(topicService.latest(url.searchParams.get('date')))});
 if(req.method==='GET'&&url.pathname.startsWith('/api/topic-jobs/'))return reply(publicTopicJob(topicService.get(url.pathname.slice('/api/topic-jobs/'.length))));
 if(req.method==='GET'&&url.pathname==='/api/matrix/environments')return reply(matrixEnvironments.status());
 if(req.method==='GET'&&url.pathname.startsWith('/api/web-plan-jobs/'))return reply(webPlanService.get(url.pathname.slice('/api/web-plan-jobs/'.length)));
 if(req.method==='GET'&&url.pathname==='/api/publishing/environments')return reply(publishing.status());
 if(req.method==='GET'&&url.pathname==='/api/script-jobs')return reply({job:scriptService.latest(url.searchParams.get('taskId'))});
 if(req.method==='GET'&&url.pathname.startsWith('/api/script-jobs/'))return reply(scriptService.get(url.pathname.slice('/api/script-jobs/'.length)));
 if(req.method==='GET'&&url.pathname==='/api/signals')return reply(await inspirationFeed.feed(url.searchParams.get('refresh')==='1'));
 if(req.method==='GET'&&url.pathname==='/api/social')return reply(social.status());
 if(req.method==='GET'&&url.pathname==='/api/reach')return reply(reachCollector.status());
 if(req.method==='GET'&&url.pathname==='/api/drive/config')return reply(driveBackup.config());
 if(req.method==='GET'&&url.pathname==='/api/drive/snapshot')return reply(driveBackup.snapshot());
 if(req.method==='GET'&&url.pathname==='/api/drive/revision')return reply({revision:driveBackup.revision()});
 if(req.method==='GET'&&url.pathname==='/api/items')return reply({items:state.items});
 if(req.method==='GET'&&url.pathname==='/api/local-status')return reply({lastSync:state.lastSync,count:state.items.length,storage:dir});
 if(req.method==='GET'&&url.pathname==='/api/local-backup'){res.setHeader('Content-Disposition','attachment; filename="jade-workspace-backup.json"');return reply({format:'jade-content-os-v1',items:state.items});}
 if(req.method==='POST'||req.method==='PUT'){
  let body='';for await(const chunk of req){body+=chunk;if(body.length>20_000_000)return reply({error:'数据超过20MB，请拆分'},413);}const data=JSON.parse(body);state=read();
  if(req.method==='POST'&&url.pathname==='/api/characters')return reply({character:characterLab.create(data)});
  const charPutMatch=req.method==='PUT'&&url.pathname.match(/^\/api\/characters\/([^/]+)$/);
  if(charPutMatch)return reply(characterLab.update(decodeURIComponent(charPutMatch[1]),data));
  const charActionMatch=req.method==='POST'&&url.pathname.match(/^\/api\/characters\/([^/]+)\/(reference|codex-complete|generate-card|card-upload|sync-reference)$/);
  if(charActionMatch){
   const cid=decodeURIComponent(charActionMatch[1]),action=charActionMatch[2];
   if(action==='reference')return reply(characterLab.uploadReference(cid,data));
   if(action==='codex-complete')return reply(await characterLab.completeProfile(cid));
   if(action==='generate-card')return reply({job:characterLab.startCardGeneration(cid,data)});
   if(action==='card-upload')return reply(characterLab.uploadCard(cid,data));
   if(action==='sync-reference')return reply(characterLab.syncToWorkspaceReference(cid));
  }
  if(req.method==='POST'&&url.pathname==='/api/viral/import-url')return reply(await viralStructures.importUrl(data));
  if(req.method==='POST'&&url.pathname==='/api/viral/analyze')return reply({job:viralStructures.startAnalyze(data)});
  if(req.method==='POST'&&url.pathname==='/api/viral-structures')return reply({structure:viralStructures.createManual(data)});
  const viralPutMatch=req.method==='PUT'&&url.pathname.match(/^\/api\/viral-structures\/([^/]+)$/);
  if(viralPutMatch)return reply({structure:viralStructures.update(decodeURIComponent(viralPutMatch[1]),data)});
  if(req.method==='POST'&&url.pathname==='/api/drive/config')return reply(driveBackup.save(data));
  if(req.method==='POST'&&url.pathname==='/api/drive/restore')return reply(driveBackup.restore(data));
  if(req.method==='POST'&&url.pathname==='/api/signals/config')return reply({config:inspirationFeed.save(data)});
  if(req.method==='POST'&&url.pathname==='/api/topic-candidate-delete')return reply(publicTopicJob(topicService.setCandidateDeleted(data.jobId,data.index,data.expectedCandidate,data.deleted)));
  if(req.method==='POST'&&url.pathname==='/api/topic-regenerate')return reply(topicService.regenerate(data.jobId,data.index,data.direction||'',data.expectedTitle));
  if(req.method==='POST'&&url.pathname==='/api/topic-generate')return reply(topicService.start(data));
  if(req.method==='POST'&&url.pathname==='/api/topic-accept'){const result=topicService.accept(data.jobId,data.selections);return reply({...result,job:publicTopicJob(topicService.get(result.job.id))});}
  if(req.method==='POST'&&url.pathname==='/api/matrix/open')return reply(matrixEnvironments.open(data.accountId));
  if(req.method==='POST'&&url.pathname==='/api/video-tools/launch-gemini'){const exe=findGeminiDesktopExecutable();if(!exe)return reply({error:'未检测到本机 Gemini 客户端，可点击「Gemini 网页备用」打开'},400);spawn(exe,[],{detached:true,stdio:'ignore',windowsHide:false}).unref();return reply({ok:true,launched:'gemini-desktop'});}
  if(req.method==='POST'&&url.pathname==='/api/web-plan-generate')return reply(webPlanService.start(data));
  if(req.method==='POST'&&url.pathname==='/api/publishing/config')return reply(publishing.save(data.platform,data));
  if(req.method==='POST'&&url.pathname==='/api/publishing/open')return reply(data.accountId?matrixEnvironments.open(data.accountId):publishing.open(data.platform));
  if(req.method==='POST'&&url.pathname==='/api/script-desktop-prepare')return reply(scriptService.prepareDesktop(data.taskId,data.expectedUpdated));
  if(req.method==='POST'&&url.pathname==='/api/script-desktop-import')return reply(scriptService.importDesktop(data.jobId,data.response));
  if(req.method==='POST'&&url.pathname==='/api/script-generate')return reply(scriptService.start(data.taskId,data.expectedUpdated,data.engine||'codex'));
  if(req.method==='POST'&&url.pathname==='/api/script-apply')return reply({item:scriptService.apply(data.jobId,data.expectedUpdated)});
  if(req.method==='POST'&&url.pathname==='/api/reach/check')return reply(await reachCollector.check());
  if(req.method==='POST'&&url.pathname==='/api/reach/config')return reply(reachCollector.save(data));
  if(req.method==='POST'&&url.pathname==='/api/reach/run')return reply(reachCollector.start());
  if(req.method==='POST'&&url.pathname==='/api/reach/prune-stale-ads')return reply(reachCollector.pruneStaleAds(data?.maxDays));
  if(req.method==='POST'&&url.pathname==='/api/social/config')return reply(social.save(data));
  if(req.method==='POST'&&url.pathname==='/api/social/run')return reply(await social.tick(true));
  if(req.method==='POST'&&url.pathname==='/api/social/resolve')return reply(social.resolve());
  if(url.pathname==='/api/agent-item'&&req.method==='PUT'){validateItem(data.item);const existing=state.items.find(i=>i.id===data.item.id);if(data.expectedUpdated===null?!!existing:!existing||existing.updated!==data.expectedUpdated)return reply({error:'记录版本已变化，请重新读取，人工修改已保留'},409);const item={...data.item,updated:Math.max(Date.now(),(existing?.updated||0)+1)};state.items=state.items.filter(i=>i.id!==item.id);state.items.push(item);write(state);return reply({ok:true,id:item.id,updated:item.updated});}
  if(url.pathname==='/api/item'&&req.method==='PUT'){validateItem(data);if(data.kind==='account')validateMatrixAccount(data,state.items);const item={...data,updated:Date.now()};state.items=state.items.filter(i=>i.id!==item.id);state.items.push(item);write(state);return reply({ok:true,updated:item.updated});}
  if(url.pathname==='/api/batch'&&req.method==='POST'){if(!Array.isArray(data.items)||data.items.length>150)throw Error('每次最多150条');data.items.forEach(validateItem);if(!state.items.length&&data.items.length===1&&data.items[0].id==='settings'){state.base.settings=fingerprint(data.items[0]);}for(const item of data.items)if(!state.items.some(i=>i.id===item.id))state.items.push({...item,updated:Date.now()});write(state);return reply({ok:true});}
  if(url.pathname==='/api/sync-plan'){if(!Array.isArray(data.items)||data.items.length>10000)throw Error('云端记录不完整');data.items.forEach(validateItem);const id=randomUUID();const plan=planSync(state.items,data.items,state.base,randomUUID);sessions.set(id,{snapshot:state.items,created:Date.now()});return reply({id,...plan});}
  if(url.pathname==='/api/sync-finish'){const session=sessions.get(data.id);if(!session||Date.now()-session.created>600000)throw Error('同步会话已过期，请重新同步');if(!Array.isArray(data.items))throw Error('同步结果不完整');data.items.forEach(validateItem);const result=finishSync(state.items,data.items,session.snapshot);write({...result,lastSync:new Date().toISOString()});sessions.delete(data.id);return reply({ok:true,count:result.items.length});}
 }
 if(req.method==='GET'&&url.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');const readSource=name=>fs.readFileSync(path.join(root,'src',name),'utf8');return res.end(readSource('index.html').replace('/*__APP_CSS__*/',loadStyles(root)).replace('/*__APP_JS__*/',fs.readFileSync(path.join(root,'node_modules/opencc-js/dist/umd/t2cn.js'),'utf8')+'\n'+readSource('shooting-script-print.js').replace("import OpenCC from 'opencc-js/t2cn';",'').replaceAll('export ','')+'\n'+readSource('factory-policy.js').replaceAll('export ','')+'\n'+readSource('video-cover.js').replaceAll('export ','')+'\n'+readSource('creative-leads.js').replaceAll('export ','')+'\n'+readSource('factory-research.js').replaceAll('export ','')+'\n'+readSource('inspiration-origin.js').replaceAll('export ','')+'\n'+readSource('grok-prompt.js').replaceAll('export ','')+'\n'+readSource('app.js')+'\n'+readSource('sync-ui.js')+'\n'+readSource('drive-ui.js')+'\n'+readSource('signals-ui.js')+'\n'+readSource('social-ui.js')+'\n'+readSource('reach-ui.js')+'\n'+readSource('grok-web-ui.js')+'\n'+readSource('codex-script-ui.js')+'\n'+readSource('publishing-ui.js')+'\n'+readSource('matrix-ui.js')+'\n'+readSource('topic-codex-ui.js')+'\n'+readSource('character-lab-ui.js')+'\n'+readSource('viral-structure-ui.js')));}
 return reply({error:'没有这个操作'},404);
}catch(e){return reply({error:e.message},400);}});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'工作台已启动：'+origin:e.message);process.exitCode=1;});
server.listen(4318,'127.0.0.1',()=>console.log('本地工作台：'+origin+'\n数据目录：'+dir));
