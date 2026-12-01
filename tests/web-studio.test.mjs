import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code=fs.readFileSync(new URL('../src/grok-web-ui.js',import.meta.url),'utf8');
function setup(){
  const listeners=[];let current,resolveResult;
  const resultPromise=new Promise(resolve=>resolveResult=resolve);
  const fields=Object.fromEntries(Object.entries({title:'填满凹槽',action:'细沙填满',prompt:'原提示词',duration:'10',provider:'grok',frameMode:'auto',review:''}).map(([key,value])=>[key,{value}]));
  const status={innerHTML:'',textContent:''},buttons=[{disabled:false},{disabled:false}];
  const form={dataset:{id:'task-1'},elements:fields,querySelector:()=>status,querySelectorAll:()=>buttons};current=form;
  const ctx={URL,Date,setInterval,clearInterval,setTimeout,console,esc:String,toast:()=>{},document:{addEventListener:(type,fn)=>{if(type==='click')listeners.push(fn);},querySelector:()=>current},FormData:class {constructor(f){this.f=f;}*[Symbol.iterator](){for(const [key,field] of Object.entries(this.f.elements))yield [key,field.value];}},api:async(path)=>path==='web-plan-generate'?{id:'job-12345678'}:resultPromise};
  ctx.contentChannel=p=>p.contentFormat==='legacy_ads'?{...ctx.channels?.ads,short:'历史投流',tag:'原投流内容'}:ctx.channels?.[p.channel];ctx.activeLane=p=>p.contentFormat!=='legacy_ads';ctx.rows??=[];vm.createContext(ctx);vm.runInContext(code,ctx);
  ctx.adopted=0;ctx.presented=0;
  vm.runInContext('adoptWebPlan=()=>adopted++;displayWebPlan=()=>presented++;',ctx);
  const button={closest:()=>form,hasAttribute:name=>name==='data-web-codex'};
  const event={target:{closest:selector=>selector==='[data-web-codex], [data-web-codex-apply], [data-web-feedback]'?button:null}};
  return {ctx,form,buttons,start:()=>Promise.all(listeners.map(fn=>fn(event))),leave:()=>current=null,back:()=>current=form,complete:()=>resolveResult({status:'ready',result:{action:'新动作',prompt:'新提示词'}})};
}

test('a completed generation survives page navigation and is applied once on return',async()=>{
  const app=setup();const pending=app.start();await Promise.resolve();app.leave();app.complete();await pending;
  assert.equal(app.ctx.adopted,0);
  app.back();app.ctx.syncWebStudioRun(app.form);app.ctx.syncWebStudioRun(app.form);
  assert.equal(app.ctx.adopted,1);assert.equal(app.ctx.presented,0);assert.ok(app.buttons.every(b=>!b.disabled));
});

test('edits made during generation are preserved and the new proposal is shown separately',async()=>{
  const app=setup();const pending=app.start();await Promise.resolve();app.form.elements.prompt.value='人工修改保留';app.complete();await pending;
  assert.equal(app.ctx.adopted,0);assert.equal(app.ctx.presented,1);assert.equal(app.form.elements.prompt.value,'人工修改保留');
});
