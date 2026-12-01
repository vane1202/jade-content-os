import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createScriptService} from '../scripts/codex-script-service.mjs';

test('three independent scripts run concurrently; duplicates reuse jobs and freed slots accept new work',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-script-concurrency-'));
 let state={items:Array.from({length:4},(_,i)=>({id:'t'+i,kind:'task',updated:1,payload:{channel:'ads',contentFormat:'relaxation',title:'选题'+i,duration:10,referenceIds:[],script:'人工原稿'+i,stages:[],notes:''}}))};
 const pending=[];
 const runner=(prompt,runDir,schema,options)=>new Promise((resolve,reject)=>pending.push({resolve,reject,runDir,engine:options.engine}));
 const result={script:'安静画面',stages:[{name:'画面',seconds:10,text:'安静',visual:'稳定画面',type:'AI概念',material:'待生成'}],facts:'AI概念',notes:'待验收',missingMaterials:[]};
 try{
  const svc=createScriptService(dir,()=>structuredClone(state),s=>state=s,runner);
  const jobs=['codex','grok','workbuddy'].map((engine,i)=>svc.start('t'+i,1,engine));
  assert.equal(pending.length,3);assert.equal(new Set(pending.map(p=>p.runDir)).size,3);
  assert.deepEqual(pending.map(p=>p.engine),['codex','grok','workbuddy']);
  assert.equal(svc.start('t0',1,'codex').id,jobs[0].id);assert.equal(pending.length,3);
  assert.throws(()=>svc.start('t3',1),/已有3条/);
  // Completion and failure arrive out of order; each must free only its own slot.
  pending[1].resolve(result);pending[2].reject(Error('额度受限'));
  while(svc.get(jobs[1].id).status==='running'||svc.get(jobs[2].id).status==='running')await new Promise(r=>setTimeout(r,5));
  assert.equal(svc.get(jobs[0].id).status,'running');assert.equal(svc.get(jobs[2].id).status,'failed');
  const fourth=svc.start('t3',1,'workbuddy');assert.equal(pending.length,4);
  state.items[0].payload.script='生成中人工修改';state.items[0].updated=2;
  pending[0].resolve(result);pending[3].resolve(result);
  while(svc.get(jobs[0].id).status==='running'||svc.get(fourth.id).status==='running')await new Promise(r=>setTimeout(r,5));
  assert.throws(()=>svc.apply(jobs[0].id,1),/草稿已修改/);
  assert.equal(state.items[0].payload.script,'生成中人工修改');
  svc.apply(jobs[1].id,1);svc.apply(fourth.id,1);
  assert.equal(state.items[1].payload.aiScript.engine,'grok');assert.equal(state.items[3].payload.aiScript.engine,'workbuddy');
  assert.equal(state.items[2].payload.script,'人工原稿2');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
