import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {factoryStrategyVersion,factoryStrategyPolicy} from '../src/factory-policy.js';
import {topicPrompt,topicContext} from '../scripts/codex-topic-service.mjs';
import {scriptPrompt,factoryScriptSchema,validateFactoryScriptPlan,createScriptService} from '../scripts/codex-script-service.mjs';
import {shootingScriptHtml} from '../src/shooting-script-print.js';
const brief=Object.fromEntries(['mood','makeup','outfit','location','set','props','actorTips','batchPlan','adCopy','headline'].map(k=>[k,'测试'+k]));
const stage={name:'出门',seconds:5,visual:'小雪整理衣领',text:'我今天想戴它。',dialogueCue:'小雪说（情绪轻松一点）',camera:'固定镜前中景',equipment:'佳能R10＋33mm F1.4',shot:'中景',transition:'自然结束',materialStatus:'待补拍',type:'实拍',material:'同款实物待登记'};
const plan={script:stage.text,stages:[stage],productionBrief:brief,facts:'情景演绎，商品待核实',notes:'小雪一套妆造',missingMaterials:['同款实物']};
test('factory topic and script prompts share the scoped Xiaoxue policy',()=>{
 const ctx=topicContext({items:[]},[]);assert.equal(ctx.factoryStrategyVersion,factoryStrategyVersion);
 const prompt=topicPrompt({counts:{factory:3,calm:0,ads:0}},ctx);
 assert.ok(prompt.includes(factoryStrategyPolicy));assert.ok(!prompt.includes('factory工厂/市场实拍负责'));
 const factory=scriptPrompt({payload:{channel:'factory',title:'日常',duration:30}},[],{});
 assert.ok(factory.includes(factoryStrategyPolicy));assert.ok(factory.includes('"duration":30'));
 for(const lane of ['calm','ads'])assert.ok(!scriptPrompt({payload:{channel:lane,title:'测试'}},[],{}).includes(factoryStrategyVersion));
 for(const phrase of ['第一人称','暂定每天3条','33mm F1.4','50mm F1.8'])assert.ok(factoryStrategyPolicy.includes(phrase));
});
test('factory schema and validation require separate actor, camera, equipment and preparation fields',()=>{
 assert.ok(factoryScriptSchema.required.includes('productionBrief'));
 assert.equal(validateFactoryScriptPlan(plan),plan);
 assert.throws(()=>validateFactoryScriptPlan({...plan,productionBrief:undefined}),/拍摄准备/);
 assert.throws(()=>validateFactoryScriptPlan({...plan,stages:[{...stage,camera:''}]}),/分开注明/);
});
test('all three engines use factory schema and persist the preparation without overwriting before apply',async()=>{
 for(const engine of ['codex','grok','workbuddy']){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-factory-'));let state={items:[{id:'t',kind:'task',updated:1,payload:{channel:'factory',duration:30,title:'测试',referenceIds:[],script:'人工原稿',stages:[],notes:'',productionBrief:{mood:'旧情绪'}}}]};
  try{const runner=async(prompt,runDir,schema,options)=>{assert.equal(options.engine,engine);assert.equal(schema,factoryScriptSchema);assert.ok(prompt.includes(factoryStrategyPolicy));return structuredClone(plan);};
   const service=createScriptService(dir,()=>structuredClone(state),s=>state=s,runner),j=service.start('t',1,engine);
   while(service.get(j.id).status==='running')await new Promise(r=>setTimeout(r,5));
   assert.equal(service.get(j.id).status,'ready');assert.equal(state.items[0].payload.script,'人工原稿');
   const saved=service.apply(j.id,1);assert.deepEqual(saved.payload.productionBrief,brief);assert.equal(saved.payload.scriptHistory[0].productionBrief.mood,'旧情绪');assert.equal(saved.payload.aiScript.factoryStrategyVersion,factoryStrategyVersion);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
});
test('print separates actor and camera and includes preparations, cues and small equipment text',()=>{
 const html=shootingScriptHtml({payload:{channel:'factory',...plan,title:'日常',duration:30}});
 for(const text of ['演员准备页','测试makeup','摄影提示 / 设备','小雪说（情绪轻松一点）','佳能R10＋33mm F1.4','小雪整理衣领','class="actor-line">我今天想戴它。','font-size:9px'])assert.ok(html.includes(text),text);
 assert.ok(html.indexOf('小雪整理衣领')<html.indexOf('固定镜前中景'));
});

test('current business and presenter directions replace the old policy in both prompts',()=>{
 for(const prompt of [topicPrompt({counts:{factory:3,calm:0,ads:0}},topicContext({items:[]},[])),scriptPrompt({payload:{channel:'factory',title:'送妈妈的定制翡翠',factoryPresenter:'xiaoxue',duration:40}},[],{})]){
  for(const text of ['翡翠定制','原石收藏','文强方向','小雪方向','真实业务素材','留言','圈口','南诏工匠','轻微东北口音','同一材料、图稿、加工与成品'])assert.ok(prompt.includes(text),text);
  for(const old of ['小雪生活场景成品广告','小雪成品广告策略','内心直白规则','固定小雪出镜','南诏工匠，把喜欢戴进日常。','南诏工匠，记下值得留下的时刻。','南诏工匠，把心意留在身边。','不口播私信','禁止片尾或口播'])assert.ok(!prompt.includes(old),old);
 }
 for(const channel of ['ads','calm']){const prompt=scriptPrompt({payload:{channel,title:'其他产线'}},[],{});assert.ok(!prompt.includes(factoryStrategyVersion));assert.ok(!prompt.includes('文强方向'));}
});
