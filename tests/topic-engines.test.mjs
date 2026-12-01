import {storyFixture} from './story-fixture.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {engineId,parseEngineOutput,runTopicEngine} from '../scripts/topic-engines.mjs';
import {createTopicService} from '../scripts/codex-topic-service.mjs';
const topic={title:'白砂落入玉色浅槽',channel:'calm',duration:60,story:structuredClone(storyFixture),angle:'账号热度',hook:'空槽开始填满',visual:'细砂逐渐填满',reason:'连续可见变化',referenceIds:[],sourceIds:[],missingMaterials:[],sourceUse:[],production:{mode:'ai_concept',plan:'AI生成'},validationMetrics:['完播','重播']};
test('WorkBuddy accepts structured results and reports authentication failure explicitly',()=>{
 assert.equal(engineId('workbuddy'),'workbuddy');
 assert.deepEqual(parseEngineOutput('workbuddy',JSON.stringify({type:'result',is_error:false,structured_output:{topics:[]},modelUsage:{'test-model':{}}})),{result:{topics:[]},models:['test-model']});
 assert.deepEqual(parseEngineOutput('workbuddy',JSON.stringify({result:'{"topics":[]}'})).result,{topics:[]});
 assert.deepEqual(parseEngineOutput('workbuddy',JSON.stringify({result:'候选如下：\n```json\n{"topics":[]}\n```\n请审核'})).result,{topics:[]});
 assert.deepEqual(parseEngineOutput('workbuddy',JSON.stringify({result:'以下为候选：\n{"topics":[{"title":"纹理中的 { 光 } 与 \\"引号\\""}]}\n请审核。'})).result.topics[0].title,'纹理中的 { 光 } 与 "引号"');
 for(const result of ['{"topics":[]}\n{"topics":[]}','说明：{"topics":[','{"topics":[]}\n{"unfinished":','```json\n{}\n```\n```json\n{}\n```'])assert.throws(()=>parseEngineOutput('workbuddy',JSON.stringify({result})),/格式不正确/);
 assert.throws(()=>parseEngineOutput('workbuddy',JSON.stringify({result:'```json\n{invalid}\n```'})),/格式不正确/);
 assert.deepEqual(parseEngineOutput('workbuddy',JSON.stringify([{type:'message',role:'assistant',content:'中间消息不作为结果'},{type:'result',subtype:'success',is_error:false,result:'{"topics":[]}'}])).result,{topics:[]});
 assert.throws(()=>parseEngineOutput('workbuddy',JSON.stringify([{type:'message',content:'{"topics":[]}'}])),/最终生成结果/);
 assert.throws(()=>parseEngineOutput('workbuddy',JSON.stringify([{type:'result',is_error:true,result:'failed'}])),/生成错误/);
 assert.throws(()=>parseEngineOutput('workbuddy','Authentication required. Please use /login'),/桌面登录未共享/);
 assert.throws(()=>parseEngineOutput('workbuddy',JSON.stringify({is_error:true,result:'failed'})),/生成错误/);
});
test('WorkBuddy process is restricted to text generation and detects zero-exit login errors',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-wb-test-')),prior=process.env.JADE_WORKBUDDY_CLI,cli=path.join(dir,'fake.mjs');process.env.JADE_WORKBUDDY_CLI=cli;
 try{
  fs.writeFileSync(cli,`import fs from 'node:fs';const a=process.argv.slice(2);if(a[a.indexOf('--tools')+1]!==''||!a.includes('--strict-mcp-config')||a[a.indexOf('--permission-mode')+1]!=='dontAsk')process.exit(2);const prompt=fs.readFileSync(0,'utf8');if(!prompt.includes('test prompt'))process.exit(3);console.log(JSON.stringify([{type:'message',content:'intermediate'},{type:'result',is_error:false,result:JSON.stringify({topics:[]})}]));`);
  assert.deepEqual(await runTopicEngine('test prompt',path.join(dir,'success'),{type:'object'},{engine:'workbuddy'}),{topics:[]});
  const terminal=JSON.parse(fs.readFileSync(path.join(dir,'success/terminal-response.json'),'utf8'));assert.equal(terminal.type,'result');assert.equal(terminal.result,'{"topics":[]}');assert.equal(terminal.providerData,undefined);assert.equal(terminal.session_id,undefined);
  fs.writeFileSync(cli,`process.stderr.write('Authentication required. Please use /login');`);
  await assert.rejects(runTopicEngine('test',path.join(dir,'failed'),{type:'object'},{engine:'workbuddy'}),/桌面登录未共享/);
  assert.equal(fs.existsSync(path.join(dir,'failed/answer.json')),false);
 }finally{if(prior===undefined)delete process.env.JADE_WORKBUDDY_CLI;else process.env.JADE_WORKBUDDY_CLI=prior;fs.rmSync(dir,{recursive:true,force:true});}
});
test('engine identifiers and provider envelopes reject invalid results',()=>{
 assert.equal(engineId(),'codex');assert.throws(()=>engineId('shell'));assert.throws(()=>parseEngineOutput('gemini','not json'));
 assert.deepEqual(parseEngineOutput('grok',JSON.stringify({structuredOutput:{topics:[]},modelUsage:{'grok-test':{}}})),{result:{topics:[]},models:['grok-test']});
 assert.deepEqual(parseEngineOutput('gemini',JSON.stringify({response:'```json\n{"topics":[]}\n```',stats:{models:{'gemini-test':{}}}})),{result:{topics:[]},models:['gemini-test']});
 assert.throws(()=>parseEngineOutput('gemini',JSON.stringify({error:{message:'failed'},response:'{}'})));
});
test('selected engine persists through regeneration and adoption with per-candidate model provenance',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-engine-test-'));let state={items:[]},calls=0;const selected=[],sizes=[];
 const runner=async(p,d,s,options)=>{selected.push(options.engine);sizes.push(options.candidateCount);calls++;options.onMetadata({models:['model-'+calls]});return {summary:'测试',limitations:['无素材'],topics:calls===1?[topic,{...topic,title:'玉珠依次归位'}]:[{...topic,title:'玉色拼片逐个对齐'}]};};
 try{const service=createTopicService(dir,()=>structuredClone(state),d=>state=d,()=>[],runner);const j=service.start({date:'2026-10-17',engine:'gemini',counts:{factory:0,calm:2,ads:0},research:false});while(service.get(j.id).status==='running')await new Promise(r=>setTimeout(r,5));assert.equal(service.get(j.id).engine.id,'gemini');service.regenerate(j.id,0,'更换动作',topic.title);while(service.get(j.id).status==='running')await new Promise(r=>setTimeout(r,5));assert.deepEqual(selected,['gemini','gemini']);assert.deepEqual(sizes,[2,1]);const accepted=service.accept(j.id,[{index:0},{index:1}]);assert.deepEqual(accepted.items[1].payload.aiTopic.models,['model-1']);assert.equal(accepted.items[0].payload.aiTopic.provider,'Gemini CLI');assert.deepEqual(accepted.items[0].payload.aiTopic.models,['model-2']);}finally{fs.rmSync(dir,{recursive:true});}
});

test('CLI execution records batch budget and diagnostics for success and malformed output',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-engine-process-')),prior=process.env.JADE_GROK_CLI;const cli=path.join(dir,'fake.mjs');process.env.JADE_GROK_CLI=cli;
 try{fs.writeFileSync(cli,'process.stdout.write(JSON.stringify({structuredOutput:{topics:[]},modelUsage:{test:{}}}));');const metadata=[];await runTopicEngine('test',path.join(dir,'success'),{type:'object'},{engine:'grok',candidateCount:12,onMetadata:m=>metadata.push(m)});const d=JSON.parse(fs.readFileSync(path.join(dir,'success/diagnostics.json')));assert.equal(d.timeoutMs,720000);assert.equal(d.status,'complete');assert.ok(d.stdoutBytes>0);assert.equal(metadata[0].timeoutMs,720000);fs.writeFileSync(cli,'process.stdout.write("invalid");');await assert.rejects(runTopicEngine('test',path.join(dir,'failed'),{type:'object'},{engine:'grok',candidateCount:1}),/JSON/);const failure=JSON.parse(fs.readFileSync(path.join(dir,'failed/diagnostics.json')));assert.equal(failure.status,'failed');assert.equal(failure.timeoutMs,240000);assert.equal(fs.existsSync(path.join(dir,'failed/answer.json')),false);}finally{if(prior===undefined)delete process.env.JADE_GROK_CLI;else process.env.JADE_GROK_CLI=prior;fs.rmSync(dir,{recursive:true});}
});

test('Grok splits 12 candidates into bounded batches, preserves counts and per-batch models',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-grok-batches-'));let state={items:[]},calls=0;const counts=[];
 const runner=async(prompt,runDir,schema,options)=>{const input=JSON.parse(prompt.split('请求：')[1].split('\n工作台数据：')[0]);counts.push(input.counts);calls++;assert.ok(options.candidateCount<=3);options.onMetadata({models:['batch-'+calls]});return {summary:'批次'+calls,limitations:['无登记素材'],topics:Object.entries(input.counts).flatMap(([channel,n])=>Array.from({length:n},(_,i)=>({...topic,title:'主题'+calls+'号'+i,channel,duration:channel==='calm'?60:channel==='ads'?10:35,production:{mode:channel==='calm'?'ai_concept':'needs_shooting',plan:'需补素材'}})))};};
 try{const service=createTopicService(dir,()=>structuredClone(state),d=>state=d,()=>[],runner),j=service.start({date:'2026-10-18',engine:'grok',counts:{factory:4,calm:5,ads:3},research:false});while(service.get(j.id).status==='running')await new Promise(r=>setTimeout(r,5));const ready=service.get(j.id);assert.equal(ready.status,'ready',ready.error);assert.equal(calls,5);assert.equal(ready.result.topics.length,12);assert.equal(ready.generation.completed,12);assert.equal(state.items.length,0);assert.deepEqual(ready.candidateEngines[0].models,['batch-1']);assert.deepEqual(ready.candidateEngines[11].models,['batch-5']);assert.deepEqual(counts.reduce((sum,c)=>Object.fromEntries(Object.keys(sum).map(k=>[k,sum[k]+c[k]])),{factory:0,calm:0,ads:0}),{factory:4,calm:5,ads:3});}finally{fs.rmSync(dir,{recursive:true});}
});
test('Grok batch failure never exposes an incomplete set as ready or writes tasks',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-grok-batch-failure-'));let writes=0,calls=0;const runner=async()=>{calls++;if(calls===2)throw Error('测试超时');return {summary:'批次',limitations:[],topics:Array.from({length:3},(_,i)=>({...topic,title:'第一批主题'+i}))};};
 try{const service=createTopicService(dir,()=>({items:[]}),()=>writes++,()=>[],runner),j=service.start({date:'2026-10-18',engine:'grok',counts:{factory:0,calm:5,ads:0},research:false});while(service.get(j.id).status==='running')await new Promise(r=>setTimeout(r,5));const failed=service.get(j.id);assert.equal(failed.status,'failed');assert.equal(failed.result,undefined);assert.equal(failed.generation.completed,3);assert.equal(writes,0);}finally{fs.rmSync(dir,{recursive:true});}
});
test('WorkBuddy generates one candidate per call and keeps the whole request pending until all three validate',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-wb-single-'));let calls=0,writes=0;const batches=[];
 const runner=async(prompt,runDir,schema,options)=>{const input=JSON.parse(prompt.split('请求：')[1].split('\n工作台数据：')[0]);batches.push(input.counts);assert.equal(options.candidateCount,1);calls++;options.onMetadata({models:['single-'+calls]});return {summary:'单条故事',limitations:[],topics:[{...topic,title:'故事主题'+calls}]};};
 try{const service=createTopicService(dir,()=>({items:[]}),()=>writes++,()=>[],runner),j=service.start({date:'2026-10-19',engine:'workbuddy',counts:{factory:0,calm:3,ads:0},research:false});while(service.get(j.id).status==='running')await new Promise(r=>setTimeout(r,5));const ready=service.get(j.id);assert.equal(ready.status,'ready',ready.error);assert.equal(calls,3);assert.ok(batches.every(c=>c.calm===1&&c.ads===0&&c.factory===0));assert.equal(ready.result.topics.length,3);assert.equal(ready.generation.completed,3);assert.equal(writes,0);assert.deepEqual(ready.candidateEngines[2].models,['single-3']);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('WorkBuddy duplicate retry is bounded, includes explicit exclusions and never adopts partial output',async()=>{
 for(const recover of [true,false]){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-wb-dedupe-'));let calls=0,writes=0;const prompts=[];
  const runner=async(prompt)=>{prompts.push(prompt);calls++;return {summary:'单条',limitations:[],topics:[{...topic,title:calls===1?'已经生成的故事':calls===2||!recover?'已经生成的故事':'全新主题与心愿'}]};};
  try{const svc=createTopicService(dir,()=>({items:[]}),()=>writes++,()=>[],runner),j=svc.start({engine:'workbuddy',date:'2026-10-19',counts:{factory:0,calm:2,ads:0},research:false});while(svc.get(j.id).status==='running')await new Promise(r=>setTimeout(r,5));const done=svc.get(j.id);assert.equal(calls,3);assert.equal(writes,0);assert.ok(prompts[1].includes('以下主题已经生成'));assert.ok(prompts[2].includes('前次去重未通过'));assert.equal(done.status,recover?'ready':'failed');if(!recover)assert.equal(done.result,undefined);else assert.equal(done.result.topics.length,2);}finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
});
