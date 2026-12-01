import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {normalizeFactoryResearch,factoryResearchSummary} from '../src/factory-research.js';
import {factorySourceMatches,topicSearchPlan,createTopicResearch} from '../scripts/topic-sourcing.mjs';
import {createTopicService} from '../scripts/codex-topic-service.mjs';
const scope={regions:['mainland'],channels:['wechat'],directions:['craft']};
const candidate={title:'一道雕刻细节的真实观察',channel:'factory',duration:35,angle:'看清工序',hook:'纹理近景',visual:'同项目真实工艺镜头',reason:'建立信任，需补拍',referenceIds:[],sourceIds:[],missingMaterials:['同项目镜头'],sourceUse:[],production:{mode:'needs_shooting',plan:'补拍真实镜头'},validationMetrics:['客户信任反馈','完播']};
const input={engine:'codex',date:'2026-10-19',counts:{factory:1,calm:0,ads:0},factoryResearch:scope,research:false};
const settle=async(s,id)=>{for(let n=0;n<100;n++){const j=s.get(id);if(j.status!=='running')return j;await new Promise(r=>setImmediate(r));}throw Error('未完成');};
test('factory scope validates multiple selections, rejects unknown and empty options and generates only selected domains',()=>{
 assert.deepEqual(normalizeFactoryResearch(scope),scope);assert.ok(factoryResearchSummary(scope).includes('微信公众号'));
 for(const bad of [null,{...scope,regions:[]},{...scope,channels:['shell']},{...scope,directions:'craft'}])assert.throws(()=>normalizeFactoryResearch(bad));
 const plan=topicSearchPlan({factory:1},scope);assert.equal(plan.length,1);assert.ok(plan[0].query.includes('site:mp.weixin.qq.com'));assert.ok(plan[0].query.includes('中国大陆'));assert.ok(!plan[0].query.includes('dcard.tw'));assert.ok(!plan[0].query.includes('gia.edu'));
 assert.deepEqual(topicSearchPlan({calm:1,ads:1},scope).map(p=>p.group),['story','motion','facts']);
});
test('new search scope is metadata, not a claim about actual publication region; old caches require a matching channel and known region',async()=>{
 const queries=[];const research=createTopicResearch(async q=>{queries.push(q);return 'Title: 工艺观察\nURL: https://mp.weixin.qq.com/s/example\nText: 雕刻细节';});
 const r=await research({...input,research:true,direction:'秘密客户资料'},[]);assert.equal(queries.length,1);assert.ok(!queries[0].includes('秘密客户'));assert.deepEqual(r.signals[0].factoryResearch,scope);assert.equal(r.signals[0].region,'未知');assert.equal(factorySourceMatches(r.signals[0],scope),true);
 assert.equal(factorySourceMatches({url:'https://dcard.tw/a',region:'台湾'},scope),false);assert.equal(factorySourceMatches({url:'https://mp.weixin.qq.com/s/a',region:'未知'},scope),false);assert.equal(factorySourceMatches({url:'https://mp.weixin.qq.com/s/a',region:'中国大陆'},scope),true);
});
test('per-run factory choices reach prompt and regeneration without changing the saved defaults or audience',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-factory-scope-'));let writes=0,calls=0;const state={items:[{id:'settings',kind:'settings',updated:1,payload:{market:'台湾',voice:'',goals:{factory:5,calm:15,ads:3}}}]},prompts=[];
 try{const svc=createTopicService(dir,()=>structuredClone(state),()=>writes++,()=>[],async prompt=>{prompts.push(prompt);return {summary:'工艺',limitations:[],topics:[{...candidate,title:'工艺观察'+(++calls)}]};});const j=svc.start(input);assert.equal((await settle(svc,j.id)).status,'ready');assert.equal(writes,0);assert.ok(prompts[0].includes('中国大陆 · 微信公众号 · 真实工艺'));assert.ok(prompts[0].includes('"market":"台湾"'));svc.regenerate(j.id,0,'换一个工序','工艺观察1');assert.equal((await settle(svc,j.id)).status,'ready');assert.ok(prompts[1].includes('中国大陆 · 微信公众号 · 真实工艺'));assert.equal(state.items[0].payload.factoryResearch,undefined);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('saving defaults preserves other settings, future requests inherit them, and stale settings never overwrite',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-factory-defaults-'));let state={items:[{id:'settings',kind:'settings',updated:7,payload:{market:'台湾',voice:'',personaName:'',custom:'人工备注',goals:{factory:5,calm:15,ads:3}}}]};
 try{const svc=createTopicService(dir,()=>structuredClone(state),s=>state=s,()=>[],async()=>({summary:'工艺',limitations:[],topics:[candidate]}));const j=svc.start({...input,saveFactoryResearch:true,factoryDefaultsExpectedUpdated:7});await settle(svc,j.id);assert.deepEqual(state.items[0].payload.factoryResearch,scope);assert.equal(state.items[0].payload.custom,'人工备注');assert.equal(state.items[0].payload.personaName,'');assert.equal(j.factoryDefaultsUpdated,state.items[0].updated);assert.throws(()=>svc.start({...input,saveFactoryResearch:true,factoryDefaultsExpectedUpdated:7}),/设置已变化/);const inherited=svc.start({...input,factoryResearch:undefined});assert.deepEqual(inherited.input.factoryResearch,scope);await settle(svc,inherited.id);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('out-of-scope cached intelligence cannot be cited for factory topics even when still available to other lanes',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-factory-cached-'));const source={id:'wrong',title:'台湾客户讨论',url:'https://dcard.tw/a',region:'台湾',sourceGroup:'customer'};
 try{const svc=createTopicService(dir,()=>({items:[]}),()=>{},()=>[source],async()=>({summary:'测试',limitations:[],topics:[{...candidate,sourceIds:['wrong'],sourceUse:[{sourceId:'wrong',takeaway:'讨论',limitation:'公开摘要'}]}]}));const j=svc.start(input),done=await settle(svc,j.id);assert.equal(done.status,'failed');assert.match(done.error,/所选范围外/);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
