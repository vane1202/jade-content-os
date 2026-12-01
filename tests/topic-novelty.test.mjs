import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {topicAvoidanceMemory,duplicateTopicIdea} from '../scripts/topic-novelty.mjs';
import {createTopicService} from '../scripts/codex-topic-service.mjs';
const original={title:'收工前看了眼领口，我想戴上这件翡翠',channel:'factory',angle:'结束一天工作以后，想用喜欢的翡翠给普通衬衫一点变化',hook:'小雪在桌边整理衬衫领口，拿起翡翠吊坠贴近领口，看一眼搭配',visual:'小雪整理衬衫领口，拿起翡翠吊坠贴近领口，看一眼整体搭配效果',duration:30,reason:'待验证选择理由',referenceIds:[],sourceIds:[],missingMaterials:['实物'],sourceUse:[],production:{mode:'needs_shooting',plan:'现有场地拍摄'},validationMetrics:['有效咨询','观看']};
const different={...original,title:'妈妈说先留给她看看，我想听听她的想法',angle:'给母亲挑礼物前先询问她的喜好，放下自己的审美预设',hook:'同一桌边接听母亲语音，听见对方提出不同的选择',visual:'小雪把原先挑选的饰品放下，认真听手机语音，再拿起另一件待确认成品'};
const wrap=t=>({summary:'新方向',limitations:[],topics:[t]});
const request={date:'2026-10-21',counts:{factory:1,calm:0,ads:0},research:false};
async function wait(svc,id){for(let i=0;i<500;i++){const j=svc.get(id);if(j.status!=='running')return j;await new Promise(r=>setTimeout(r,5));}throw Error('test job timeout');}

test('memory distinguishes deleted, regenerated, restored and merely seen topics across all job dates',()=>{
 const j={id:'old',createdAt:'2026-10-01',result:wrap(original),deletedCandidates:[0],rejectedCandidates:[{topic:different,reason:'不适合当前拍法'}]};
 let m=topicAvoidanceMemory({items:[]},[j]);assert.equal(m.find(x=>x.title===original.title).status,'已删除候选');assert.equal(m.find(x=>x.title===different.title).reason,'不适合当前拍法');
 j.deletedCandidates=[];m=topicAvoidanceMemory({items:[]},[j]);assert.equal(m.find(x=>x.title===original.title).status,'已展示候选');
 const state={items:[{id:'archived',kind:'task',payload:{archived:true,title:'归档标题',channel:'factory',aiTopic:{angle:'实际旧角度'}}}]};assert.equal(topicAvoidanceMemory(state,[])[0].angle,'实际旧角度');assert.match(topicAvoidanceMemory(state,[])[0].status,/原因未记录/);
});

test('changing only title cannot bypass matching idea and action; sharing a venue with another need is allowed',()=>{
 assert.equal(duplicateTopicIdea({...original,title:'这件衬衫穿了很多次，今天想配一点不一样的'},[original]),original);
 assert.equal(duplicateTopicIdea(different,[original]),null);
 assert.equal(duplicateTopicIdea({...original,title:'另一产线',channel:'ads'},[original]),null);
});

test('deleted candidates from prior jobs are supplied after restart and duplicate output retries once with the same engine',async()=>{
 for(const engine of ['codex','grok','workbuddy']){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-avoid-'));let writes=0;
  try{let svc=createTopicService(dir,()=>({items:[]}),()=>writes++,()=>[],async()=>wrap(original));let j=svc.start({...request,engine});await wait(svc,j.id);svc.setCandidateDeleted(j.id,0,JSON.stringify(original),true);
   const prompts=[],engines=[];svc=createTopicService(dir,()=>({items:[]}),()=>writes++,()=>[],async(p,d,s,o)=>{prompts.push(p);engines.push(o.engine);return wrap(prompts.length===1?{...original,title:'换个标题依然搭配衬衫'}:different);});
   j=svc.start({...request,engine});const done=await wait(svc,j.id);assert.equal(done.status,'ready',done.error);assert.equal(prompts.length,2);assert.deepEqual(engines,[engine,engine]);assert.ok(prompts[0].includes('已删除候选'));assert.ok(prompts[0].includes(original.visual));assert.ok(prompts[1].includes('前次去重未通过'));assert.equal(writes,0);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
});

test('repeated duplicates fail without partial adoption and regeneration preserves the rejected idea and reason',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-rejected-'));let calls=0,writes=0;
 try{const svc=createTopicService(dir,()=>({items:[]}),()=>writes++,()=>[],async()=>wrap(calls++===0?original:different));const j=svc.start(request);await wait(svc,j.id);svc.regenerate(j.id,0,'总是整理领口，不满意',original.title);const regenerated=await wait(svc,j.id);assert.equal(regenerated.status,'ready');assert.equal(regenerated.rejectedCandidates[0].topic.title,original.title);assert.equal(regenerated.rejectedCandidates[0].reason,'总是整理领口，不满意');
  let repeats=0;const again=createTopicService(dir,()=>({items:[]}),()=>writes++,()=>[],async()=>{repeats++;return wrap({...original,title:'再换标题仍然整理领口'});});const next=again.start(request);const done=await wait(again,next.id);assert.equal(done.status,'failed');assert.equal(repeats,2);assert.equal(done.result,undefined);assert.equal(writes,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
