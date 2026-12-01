import {storyFixture} from './story-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {selectTopicSources,normalizeTopicSource,parseTopicSearchResult,topicSearchPlan,createTopicResearch} from '../scripts/topic-sourcing.mjs';
import {createTopicService,topicContext,validateTopics} from '../scripts/codex-topic-service.mjs';

const signal=(id,group='story',summary='具体公开摘要')=>({id,url:'https://example.com/'+id,title:'样本 '+id,summary,sourceGroup:group,metrics:{views:0},collectedAt:'2026-10-16T01:00:00Z'});
const input={date:'2026-10-16',counts:{factory:0,calm:1,ads:0},research:true};
const candidate=(title,id)=>({title,channel:'calm',duration:60,story:structuredClone(storyFixture),angle:'清除到完成',hook:'待清除窄带',visual:'单次连续清除',reason:'观察完整清除的反馈',referenceIds:[],sourceIds:id?[id]:[],missingMaterials:[],sourceUse:id?[{sourceId:id,takeaway:'借鉴清除这一主题方向',limitation:'仅有摘要，动作独立设计，未观看视频'}]:[],production:{mode:'ai_concept',plan:'先准备首帧，生成后验收'},validationMetrics:['完播率','分享率']});
const answer=(...topics)=>({summary:'测试批次',limitations:['未观看媒体'],topics});
async function settled(service,id){for(let n=0;n<100;n++){const j=service.get(id);if(j.status!=='running')return j;await new Promise(setImmediate);}throw Error('任务未完成');}

test('source selection retains summaries and zeros, balances categories, deduplicates and respects ignored entries',()=>{
 const items=[...Array.from({length:80},(_,i)=>signal('motion-'+i)),signal('question','customer'),signal('fact','facts'),signal('ad','advertising'),signal('hidden','customer')];
 const picked=selectTopicSources(items,{factory:1,calm:1,ads:1},['hidden'],10);
 assert.equal(picked.length,10);for(const id of ['question','fact'])assert.ok(picked.some(s=>s.id===id));assert.ok(!picked.some(s=>s.id==='hidden'));assert.equal(picked[0].metrics.views,0);assert.equal(picked[0].summary,'具体公开摘要');
 assert.equal(selectTopicSources([signal('same'),{...signal('same'),id:'different'}]).length,1);
 assert.equal(normalizeTopicSource({...signal('bad'),url:'javascript:alert(1)'}),null);assert.equal(normalizeTopicSource({...signal('bad'),url:'http://127.0.0.1:4318/'}),null);
});
test('online search preserves provenance but never promotes snippets to watched or verified evidence',()=>{
 const result=parseTopicSearchResult({content:[{type:'text',text:'Title: 示例动作\nURL: https://www.youtube.com/shorts/example\nPublished Date: 2026-10-01\nText: 公开视频摘要'}]},'story','2026-10-16T00:00:00Z');
 assert.equal(result.length,1);assert.equal(result[0].summary,'公开视频摘要');assert.equal(result[0].evidenceLevel,'unverified_text');assert.equal(result[0].publishedAt,'2026-10-01T00:00:00.000Z');assert.match(result[0].verification,/待核实/);
 assert.throws(()=>parseTopicSearchResult("You've hit Exa's free MCP rate limit",'facts'),/额度/);
 assert.deepEqual(topicSearchPlan({factory:0,calm:1,ads:0}).map(p=>p.group),['story']);assert.equal(topicSearchPlan({factory:1,calm:1,ads:1}).length,5);
});
test('research off makes no call; rate-limit failure keeps cached references and reports partial status',async()=>{
 let calls=0;const research=createTopicResearch(async()=>{calls++;throw Error('rate limit');});
 const cached=[signal('old')];const off=await research({...input,research:false},cached);assert.equal(calls,0);assert.equal(off.research.status,'cached_only');
 const failed=await research({...input,counts:{factory:4,calm:5,ads:3}},cached);assert.equal(calls,1);assert.equal(failed.research.status,'partial');assert.equal(failed.research.freshCount,0);assert.equal(failed.signals[0].id,'old');assert.match(failed.research.attempts[0].message,/额度/);
});
test('successful research searches only enabled public routes, parses summaries and never sends private batch directions',async()=>{
 const queries=[],progress=[];const research=createTopicResearch(async query=>{queries.push(query);return {content:[{type:'text',text:'Title: 公开参考\nURL: https://example.com/result-'+queries.length+'\nText: 具体公开摘要'}]};});
 const data=await research({counts:{factory:0,calm:0,ads:3},direction:'私有客户信息不应发送',research:true},[],p=>progress.push(p));assert.equal(queries.length,2);assert.ok(queries.every(q=>!q.includes('私有客户')));assert.equal(data.research.status,'complete');assert.equal(data.research.freshCount,2);assert.deepEqual(new Set(data.signals.map(s=>s.sourceGroup)),new Set(['motion','facts']));assert.equal(data.signals[0].summary,'具体公开摘要');assert.equal(progress.at(-1).total,2);
});
test('delivery validation rejects fabricated references, unexplained citations and false material readiness',()=>{
 const context=topicContext({items:[]},[signal('known')]),good=candidate('可执行动作','known');assert.doesNotThrow(()=>validateTopics(answer(good),input,context));
 assert.throws(()=>validateTopics(answer({...good,sourceUse:[]}),input,context),/来源/);
 assert.throws(()=>validateTopics(answer({...good,sourceUse:[{...good.sourceUse[0],sourceId:'made-up'}]}),input,context),/来源/);
 assert.throws(()=>validateTopics(answer({...good,production:{mode:'ready',plan:'已有素材'}}),input,context),/没有登记素材/);
 assert.throws(()=>validateTopics(answer({...good,validationMetrics:[]}),input,context),/观察指标/);
});
test('research runs before generation and source snapshots survive regeneration, adoption and later cache edits',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-topic-sources-'));try{
  let state={items:[]},version=1,calls=0;const phases=[],research=async(i,c,notify)=>{notify({phase:'researching',message:'查找参考'});return {signals:[signal('shared','story','摘要版本'+version)],research:{status:'complete',label:'公开参考检索完成',freshCount:1,attempts:[]}};};
  const runner=async prompt=>{calls++;const context=JSON.parse(prompt.split('工作台数据：')[1]);assert.equal(context.signals[0].summary,'摘要版本'+version);assert.equal(context.strategyVersion,2);assert.match(prompt,/用户选择的取材地区/);assert.match(prompt,/不能编造“客户经常问”/);return calls===1?answer(candidate('动作一','shared'),candidate('动作二','shared')):answer(candidate('换一个动作','shared'));};
  const service=createTopicService(dir,()=>structuredClone(state),next=>state=next,()=>[],runner,research);
  const job=service.start({...input,counts:{factory:0,calm:2,ads:0}});phases.push(service.get(job.id).progress.phase);const ready=await settled(service,job.id);assert.equal(ready.status,'ready');assert.equal(ready.research.freshCount,1);assert.equal(state.items.length,0);
  version=2;service.regenerate(job.id,0,'换角度','动作一');assert.equal((await settled(service,job.id)).status,'ready');const adopted=service.accept(job.id,[{index:0},{index:1}]);assert.equal(adopted.items[0].payload.aiTopic.sources[0].summary,'摘要版本2');assert.equal(adopted.items[1].payload.aiTopic.sources[0].summary,'摘要版本1');assert.equal(adopted.items[1].payload.aiTopic.sourceUse[0].sourceId,'shared');assert.match(adopted.items[1].payload.notes,/观察指标/);assert.ok(phases.includes('researching'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('failed regeneration keeps original topic and all evidence snapshots',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-topic-fail-'));try{
  let calls=0;const service=createTopicService(dir,()=>({items:[]}),()=>{},()=>[signal('first')],async()=>{if(calls++)throw Error('测试失败');return answer(candidate('原有动作','first'));});const job=service.start(input);const ready=await settled(service,job.id);service.regenerate(job.id,0,'调整','原有动作');const failed=await settled(service,job.id);assert.deepEqual(failed.candidateSources,ready.candidateSources);assert.deepEqual(failed.result,ready.result);assert.match(failed.error,/原候选保留/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
