import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
function setup(){
 const ref=(id,status,type='真实素材',extra={})=>({id,kind:'reference',payload:{title:id,status,type,...extra}});
 const task={id:'task',kind:'task',day:'2026-10-15',updated:1,payload:{title:'原石观察',channel:'factory',status:'待素材',referenceIds:['ready'],stages:[{name:'开场',seconds:2,material:'无'},{name:'观察',seconds:3,material:'对应项目近景',materialStatus:'待补拍'}]}};
 const ctx={TODAY:'2026-10-15',query:'',view:'reference',rows:[ref('ready','可用','产品资料',{location:'D:/material.mp4'}),ref('missing','待补充'),ref('custom','待验收','AI测试视频'),ref('archived','可用','真实素材',{archived:true}),task],channels:{factory:{short:'真实拍摄',color:'green'}},esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),toSimple:String,safeLink:s=>String(s||'待登记'),refs:()=>ctx.rows.filter(r=>r.kind==='reference'&&!r.payload.archived),tasks:()=>ctx.rows.filter(r=>r.kind==='task'&&!r.payload.archived),document:{addEventListener(){}},location:{origin:'http://127.0.0.1:4318'},flush:async()=>{},modal:html=>ctx.modalHtml=html};
 ctx.contentChannel=p=>p.contentFormat==='legacy_ads'?{...ctx.channels?.ads,short:'历史投流',tag:'原投流内容'}:ctx.channels?.[p.channel];ctx.activeLane=p=>p.contentFormat!=='legacy_ads';ctx.rows??=[];vm.createContext(ctx);const s=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');vm.runInContext(s.slice(s.indexOf('// Material library:')),ctx);return {ctx,task,run:s=>vm.runInContext(s,ctx)};
}
test('material status, type and search intersect while archived records stay outside the library',()=>{
 const {ctx,run}=setup();assert.equal(ctx.materialList().length,3);run("materialTypeFilter='产品资料';materialStatusFilter='可用'");assert.deepEqual(Array.from(ctx.materialList(),r=>r.id),['ready']);ctx.query='MISSING';assert.equal(ctx.materialList().length,0);run("materialTypeFilter='all';materialStatusFilter='all'");assert.deepEqual(Array.from(ctx.materialList(),r=>r.id),['missing']);
});
test('script material requirements use cumulative timing and retain explicit preparation status',()=>{
 const {ctx}=setup(),items=ctx.materialDemandItems('2026-10-15');assert.equal(items.length,1);assert.equal(items[0].needs.length,1);assert.equal(items[0].needs[0].start,2);assert.equal(items[0].needs[0].end,5);assert.equal(items[0].needs[0].materialStatus,'待补拍');assert.equal(ctx.materialDemandItems('2026-10-14').length,0);
});
test('custom types and statuses survive the edit form and unrelated archived assets are not revived',()=>{
 const {ctx}=setup();ctx.materialEditForm('custom');assert.ok(ctx.modalHtml.includes('<option selected>AI测试视频</option>'));assert.ok(ctx.modalHtml.includes('<option selected>待验收</option>'));const html=ctx.materialLibraryPage();assert.ok(html.includes('已移除记录'));assert.equal(ctx.refs().length,3);assert.equal(ctx.rows.find(r=>r.id==='archived').payload.archived,true);
});
test('association reads the fresh version and preserves all existing task links and manual data',async()=>{
 const {ctx,task}=setup(),writes=[];ctx.api=async(path,method,data)=>{if(path==='items')return {items:[...ctx.rows.filter(r=>r.kind==='reference'),{...task,updated:7,payload:{...task.payload,title:'人工新标题',referenceIds:['ready','other']}}]};writes.push(data);return {updated:8};};await ctx.materialAssociate('missing','task');assert.equal(writes[0].expectedUpdated,7);assert.deepEqual(Array.from(writes[0].item.payload.referenceIds),['ready','other','missing']);assert.equal(ctx.rows.find(r=>r.id==='task').payload.title,'人工新标题');
});
test('a removed asset or a revision conflict cannot write a guessed association',async()=>{
 const {ctx,task}=setup();let writes=0;ctx.api=async(path)=>{if(path==='items')return {items:[task,ctx.rows.find(r=>r.id==='archived')]};writes++;};await assert.rejects(ctx.materialAssociate('archived','task'));assert.equal(writes,0);
 ctx.api=async(path)=>{if(path==='items')return {items:ctx.rows};throw Error('版本冲突');};await assert.rejects(ctx.materialAssociate('missing','task'),/版本冲突/);assert.deepEqual(Array.from(task.payload.referenceIds),['ready']);
});
