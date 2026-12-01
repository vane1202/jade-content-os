import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import vm from 'node:vm';
import {migrateRelaxationLane} from '../scripts/migrate-relaxation-lane.mjs';
import {relaxationExperienceMix,relaxationStrategyVersion} from '../scripts/relaxation-topic-strategy.mjs';
import {topicContext,topicPrompt,validateTopics,createTopicService} from '../scripts/codex-topic-service.mjs';
import {scriptPrompt,createScriptService} from '../scripts/codex-script-service.mjs';
import {webPlanPrompt,createWebPlanService} from '../scripts/codex-web-service.mjs';
import {topicSearchPlan,selectTopicSources} from '../scripts/topic-sourcing.mjs';
import {storyFixture} from './story-fixture.mjs';
const candidate={title:'柔光掠过翡翠的天然纹理',channel:'ads',duration:10,angle:'安静欣赏',hook:'柔和反光',visual:'稳定微距，柔光均匀掠过，结尾稳定',reason:'业务目标：放松与重看；重看纹理反光细节；验证指标：完播、重播',referenceIds:[],sourceIds:[],missingMaterials:[],sourceUse:[],production:{mode:'ai_concept',plan:'先定首帧，再生成并验收纹理连续性'},validationMetrics:['完播','重播']};
const settled=async(s,id)=>{for(let n=0;n<100;n++){const j=s.get(id);if(j.status!=='running')return j;await new Promise(r=>setTimeout(r,5));}throw Error('未完成');};
test('lane migration preserves all scripts, metrics and persona while distinguishing old ads from restored relaxation',()=>{
 const original={items:[{id:'settings',kind:'settings',payload:{goals:{factory:5,calm:15,ads:3},personaName:'',voice:''}},{id:'relax',kind:'task',payload:{channel:'calm',contentFormat:'legacy_relaxation',script:'人工稿',stages:[{seconds:10,visual:'原画面'}],referenceIds:['r'],metrics:{views:0,replayRate:30},status:'待素材',webProduction:{prompt:'原提示词'}}},{id:'ad',kind:'task',payload:{channel:'ads',script:'旧投流',cta:'私信',metrics:{qualified:2}}},{id:'story',kind:'task',payload:{channel:'calm',contentFormat:'jade_story',story:storyFixture,script:'故事'}}]};
 const {state,moved,historicalAds}=migrateRelaxationLane(original);assert.equal(moved,1);assert.equal(historicalAds,1);assert.equal(state.items[1].payload.channel,'ads');assert.equal(state.items[2].payload.contentFormat,'legacy_ads');assert.deepEqual(state.items[2].payload.metrics,{qualified:2});
 for(const k of ['script','stages','referenceIds','metrics','status','webProduction'])assert.deepEqual(state.items[1].payload[k],original.items[1].payload[k]);assert.deepEqual(state.items[3],original.items[3]);assert.equal(state.items[0].payload.goals.ads,3);assert.equal(state.items[0].payload.personaName,'');assert.equal(original.items[1].payload.channel,'calm');state.items[0].payload.personaName='后续填写';assert.equal(migrateRelaxationLane(state).changed,false);assert.equal(migrateRelaxationLane(state).state.items[0].payload.personaName,'后续填写');
});
test('relaxation candidates use 6/10/15 seconds, accept AI concepts and keep stories at 45–60 seconds',()=>{
 const context=topicContext({items:[]},[]),input={counts:{factory:0,calm:0,ads:1}};assert.equal(context.relaxationStrategyVersion,relaxationStrategyVersion);
 for(const duration of [6,10,15])assert.doesNotThrow(()=>validateTopics({summary:'解压',limitations:[],topics:[{...candidate,duration}]},input,context));
 for(const duration of [28,30,60])assert.throws(()=>validateTopics({summary:'解压',limitations:[],topics:[{...candidate,duration}]},input,context));
 const prompt=topicPrompt(input,context);assert.ok(prompt.includes('禁止私信购买引导'));assert.ok(prompt.includes('安静欣赏'));assert.ok(!prompt.includes('阿成'));assert.ok(!prompt.includes('ads不超过30秒'));
 assert.throws(()=>validateTopics({summary:'故事',limitations:[],topics:[{...candidate,channel:'calm',story:storyFixture}]},{counts:{factory:0,calm:1,ads:0}},context));
});
test('relaxation sourcing and review context exclude advertising while preserving real zero metrics',()=>{
 assert.deepEqual(topicSearchPlan({ads:1}).map(p=>p.group),['motion','facts']);assert.deepEqual(topicSearchPlan({calm:1}).map(p=>p.group),['story']);
 assert.equal(selectTopicSources([{id:'ad',url:'https://example.com/ad',title:'广告',sourceGroup:'advertising'},{id:'motion',url:'https://example.com/motion',title:'ASMR',sourceGroup:'motion'}],{ads:1})[0].id,'motion');
 const context=topicContext({items:[{id:'old',kind:'task',payload:{channel:'ads',contentFormat:'legacy_ads',metrics:{qualified:2}}},{id:'relax',kind:'task',payload:{channel:'ads',contentFormat:'relaxation',metrics:{views:0,follows:1234,replayRate:0}}}]},[]);assert.equal(context.reviews.length,1);assert.equal(context.reviews[0].taskId,'relax');assert.equal(context.reviews[0].metrics.views,0);assert.equal(context.reviews[0].metrics.follows,1234);
 assert.deepEqual(relaxationExperienceMix(3,0,5),{quiet:3,satisfying:0});assert.deepEqual(relaxationExperienceMix(2,3,5),{quiet:0,satisfying:2});
});
test('new relaxation adoption is a separate draft with no persona, voiceover or sales CTA',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-relax-'));let state={items:[]};try{const svc=createTopicService(dir,()=>structuredClone(state),s=>state=s,()=>[],async()=>({summary:'解压',limitations:[],topics:[candidate]}));const j=svc.start({date:'2026-10-19',engine:'workbuddy',research:false,counts:{factory:0,calm:0,ads:1}});assert.equal((await settled(svc,j.id)).status,'ready');assert.equal(state.items.length,0);const item=svc.accept(j.id,[{index:0}]).items[0];assert.equal(item.payload.channel,'ads');assert.equal(item.payload.contentFormat,'relaxation');assert.equal(item.payload.cta,'无');assert.equal(item.payload.voice,'');assert.equal(item.payload.account,'');}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('script and video generation route restored relaxation without narrative instructions, and block historical ads',async()=>{
 const payload={...candidate,contentFormat:'relaxation',referenceIds:[],stages:[],script:'',notes:'',facts:''};
 const prompt=scriptPrompt({payload},[],{});assert.ok(prompt.includes('无人物'));assert.ok(prompt.includes('script填写画面与声音'));const web=webPlanPrompt({channel:'ads',duration:10,title:candidate.title},{payload},[]);assert.ok(web.includes('稳定微距机位'));assert.ok(web.includes('禁止口播'));assert.ok(!web.includes('每镜写清相对时间线、景别、角色动作'));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-relax-script-'));const state={items:[{id:'relax',kind:'task',updated:1,payload},{id:'ad',kind:'task',updated:1,payload:{...payload,contentFormat:'legacy_ads'}}]};try{
 const plan={script:'画面与声音执行概要',stages:[{name:'柔光',seconds:10,text:'声音：保持安静',visual:'柔光平稳掠过',type:'AI概念',material:'待生成验收'}],facts:'概念视觉',notes:'验收连续性',missingMaterials:[]};const svc=createScriptService(dir,()=>structuredClone(state),()=>{},async()=>plan);assert.throws(()=>svc.start('ad',1),/历史投流/);assert.equal((await settled(svc,svc.start('relax',1).id)).status,'ready');const webSvc=createWebPlanService(dir,()=>state,async()=>({action:'柔光',prompt:'固定微距',rationale:'重看细节',checks:[],missingMaterials:[]}));assert.throws(()=>webSvc.start({title:'测试',taskId:'relax',duration:60,provider:'grok',reference:false}),/6、10或15/);assert.throws(()=>webSvc.start({title:'测试',taskId:'ad',duration:10,provider:'grok',reference:false}),/不存在/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('new-task defaults retain story and relaxation lanes and exclude historical ads from active quotas',()=>{
 const source=fs.readFileSync('src/app.js','utf8'),ctx={settings:()=>({voice:'',goals:{factory:5,calm:15,ads:3}}),uid:()=> 'new',day:'2026-10-19'};vm.createContext(ctx);vm.runInContext(source.split('\n').find(l=>l.startsWith('function defaultTask')),ctx);const relax=ctx.defaultTask('ads','解压',0),story=ctx.defaultTask('calm','故事',0);assert.equal(relax.payload.duration,10);assert.equal(relax.payload.contentFormat,'relaxation');assert.equal(relax.payload.cta,'无');assert.equal(story.payload.duration,60);assert.equal(story.payload.contentFormat,'jade_story');
});
