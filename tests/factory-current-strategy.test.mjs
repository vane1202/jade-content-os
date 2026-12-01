import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {factoryPresenterId,factoryPresenterName,factoryStrategyDetails,factoryStrategyVersion} from '../src/factory-policy.js';
import {scriptPrompt,createScriptService} from '../scripts/codex-script-service.mjs';
import {createTopicService} from '../scripts/codex-topic-service.mjs';
import {shootingScriptHtml,shootingScriptMobileHtml} from '../src/shooting-script-print.js';
import {validateItem} from '../src/worker.js';

test('explicit presenter overrides ambiguous historic notes; absent identities are not invented',()=>{
 assert.equal(factoryPresenterId({factoryPresenter:'wenqiang',title:'小雪旧标题'}),'wenqiang');
 assert.equal(factoryPresenterName({title:'文强｜预算与圈口'}),'文强');
 assert.equal(factoryPresenterId({title:'小雪｜送妈妈的定制'}),'xiaoxue');
 assert.equal(factoryPresenterId({title:'小雪和文强对谈'}),'');
 assert.equal(factoryPresenterName({title:'未分配'}),'出镜人物');
 const item={id:'task',kind:'task',payload:{title:'定制',channel:'factory',stages:[],referenceIds:[],checks:{},metrics:{},factoryPresenter:'unknown'}};
 assert.throws(()=>validateItem(item),/出镜人物/);
});

const brief=Object.fromEntries(['mood','makeup','outfit','location','set','props','actorTips','batchPlan','adCopy','headline'].map(k=>[k,'文强现场准备']));
const plan={script:'在南诏工匠，按你的圈口先看看方案。',facts:'待核对材料',notes:'同项目记录',missingMaterials:['同项目实物'],productionBrief:brief,stages:[{name:'开头',seconds:5,visual:'文强拿起材料看镜头',text:'在南诏工匠，按你的圈口先看看方案。',camera:'固定桌边中景',equipment:'佳能R10＋33mm F1.4',dialogueCue:'文强说（像跟朋友聊天）',shot:'中景',transition:'接材料细节',materialStatus:'待补拍',type:'实拍',material:'同项目实物'}]};
const task={id:'task',kind:'task',updated:1,day:'2026-10-22',payload:{title:'定制',channel:'factory',factoryPresenter:'wenqiang',duration:35,script:'人工原稿',stages:[],referenceIds:[],checks:{},metrics:{}}};
async function settle(service,id){for(let i=0;i<300;i++){const job=service.get(id);if(job.status!=='running')return job;await new Promise(r=>setTimeout(r,5));}throw Error('job did not settle');}

for(const engine of ['codex','grok','workbuddy'])test(engine+' carries presenter and new strategy through generation and apply',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-presenter-'));let state={items:[structuredClone(task)]};
 try{
  const service=createScriptService(dir,()=>structuredClone(state),s=>state=s,async(prompt,runDir,schema,options)=>{assert.equal(options.engine,engine);assert.ok(prompt.includes('"factoryPresenter":"文强"'));assert.ok(prompt.includes('文强方向'));assert.ok(!prompt.includes('固定小雪出镜'));return structuredClone(plan);});
  const started=service.start('task',1,engine);assert.equal((await settle(service,started.id)).status,'ready');
  assert.equal(state.items[0].payload.script,'人工原稿');
  const applied=service.apply(started.id,1);assert.equal(applied.payload.factoryPresenter,'wenqiang');assert.equal(applied.payload.aiScript.factoryStrategyVersion,factoryStrategyVersion);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Claude manual task carries the same presenter and new business policy',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-presenter-manual-'));
 try{const service=createScriptService(dir,()=>({items:[structuredClone(task)]}),()=>{throw Error('must not write')});const j=service.prepareDesktop('task',1);assert.ok(j.desktopPrompt.includes('"factoryPresenter":"文强"'));assert.ok(j.desktopPrompt.includes('真实业务素材'));assert.equal(j.desktopStrategyVersion,factoryStrategyVersion);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});

const topic=(second=false)=>({title:second?'文强｜收藏原石先看已有开窗':'文强｜按圈口讨论取镯位置',channel:'factory',duration:35,angle:second?'收藏前观察原石已知部位':'圈口与用料范围',hook:second?'打灯之外看整块料':'预算与圈口怎么安排',visual:second?'文强在原石柜展示整体和已有开窗':'文强拿设计图说明取镯位置',reason:'业务目标：定制咨询；验证指标：有效需求',referenceIds:[],sourceIds:[],sourceUse:[],missingMaterials:['真实材料'],production:{mode:'needs_shooting',plan:'按实际项目补拍'},validationMetrics:['有效咨询','前段观看'],story:null});
test('topic presenter choice survives regeneration and is saved on adoption',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-topic-presenter-'));let state={items:[]},calls=0;
 try{
  const service=createTopicService(dir,()=>structuredClone(state),s=>state=s,()=>[],async prompt=>{assert.ok(prompt.includes('"factoryPresenter":"wenqiang"'));return {summary:'文强定制',limitations:[],topics:[topic(++calls>1)]};});
  assert.throws(()=>service.start({factoryPresenter:'unknown'}),/出镜人物/);
  const j=service.start({date:'2026-10-22',counts:{factory:1,calm:0,ads:0},factoryPresenter:'wenqiang',research:false});
  {const ready=await settle(service,j.id);assert.equal(ready.status,'ready',ready.error);}
  service.regenerate(j.id,0,'改成原石收藏信息展示',topic().title);{const ready=await settle(service,j.id);assert.equal(ready.status,'ready',ready.error);}
  const adopted=service.accept(j.id,[{index:0}]).items[0];assert.equal(adopted.payload.factoryPresenter,'wenqiang');assert.equal(adopted.payload.language,'简体中文');assert.equal(adopted.payload.cta,'私信');assert.equal(adopted.payload.aiTopic.factoryStrategyVersion,factoryStrategyVersion);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('rules display and both exports are suitable for either presenter',()=>{
 const details=factoryStrategyDetails();for(const phrase of ['小雪 / 文强','翡翠定制','原石收藏','预算','送礼','留言或咨询'])assert.ok(details.includes(phrase),phrase);
 for(const old of ['奖励自己','内心直白','品牌语三选一','不口播私信'])assert.ok(!details.includes(old));
 for(const html of [shootingScriptHtml({payload:{...task.payload,...plan}}),shootingScriptMobileHtml({payload:{...task.payload,...plan}})]){assert.ok(html.includes('文强说'));assert.ok(html.includes('出镜人物怎么做'));assert.ok(!html.includes('小雪怎么做'));assert.ok(!html.includes('小雪成品广告'));}
 assert.ok(scriptPrompt(task,[],{}).includes('"factoryPresenter":"文强"'));
});
