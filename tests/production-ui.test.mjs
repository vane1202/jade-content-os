import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
function setup(){
 const make=(id,status,extra={})=>({id,kind:'task',updated:1,day:'2026-10-15',payload:{title:id,status,channel:'factory',duration:35,referenceIds:[],stages:[],...extra}});
 const ctx={TODAY:'2026-10-15',day:'2026-10-15',query:'',filter:'all',rows:[make('draft','待选题'),make('materials','待素材',{referenceIds:['ready','gone','ready']}),make('make','待制作',{channel:'calm'}),make('publish','待发布'),make('done','已复盘')],statuses:['待选题','脚本中','待素材','待制作','待审核','待发布','已发布','已复盘'],channels:{factory:{short:'真实拍摄',color:'green',tag:'建立信任'},calm:{short:'解压视频',color:'amber',tag:'账号热度'},ads:{short:'投流视频',color:'blue',tag:'有效咨询'}},settings:()=>({goals:{factory:5,calm:15,ads:3}}),refs:()=>[{id:'ready'}],tasks:()=>ctx.rows.filter(t=>t.kind==='task'&&!t.payload.archived),listTasks:()=>ctx.tasks().filter(t=>t.day===ctx.day&&(ctx.filter==='all'||t.payload.channel===ctx.filter)&&(!ctx.query||t.payload.title.includes(ctx.query))),esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),toSimple:String,flush:async()=>{},document:{addEventListener(){}},location:{origin:'http://127.0.0.1:4318'}};
 ctx.contentChannel=p=>p.contentFormat==='legacy_ads'?{...ctx.channels.ads,short:'历史投流'}:ctx.channels[p.channel];ctx.activeLane=p=>p.contentFormat!=='legacy_ads';vm.createContext(ctx);const s=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');vm.runInContext(s.slice(s.indexOf('// Production scheduling:')),ctx);return {ctx,run:s=>vm.runInContext(s,ctx)};
}
test('each production state belongs to one stage and pending publication is not classified as published',()=>{
 const {ctx}=setup();assert.equal(ctx.productionGroup('待发布'),'review');assert.equal(ctx.productionGroup('已发布'),'published');assert.equal(ctx.productionGroup('已复盘'),'published');assert.equal(ctx.productionGroup('待制作'),'make');assert.equal(ctx.productionGroup('自定义状态'),'other');const board=ctx.productionBoard(ctx.rows);for(const t of ctx.rows)assert.equal(board.split('data-production-card="'+t.id+'"').length-1,1);
});
test('scope and stage filters intersect without changing task states',()=>{
 const {ctx,run}=setup();run("productionGroupFilter='prepare'");assert.equal(ctx.productionVisible(ctx.productionScope()).length,2);run("productionStatusFilter='待素材'");assert.deepEqual(Array.from(ctx.productionVisible(ctx.productionScope()),t=>t.id),['materials']);ctx.filter='calm';assert.equal(ctx.productionVisible(ctx.productionScope()).length,0);ctx.day='2026-10-16';assert.equal(ctx.productionScope().length,0);assert.equal(ctx.rows[1].payload.status,'待素材');
});
test('next actions follow the actual state and association counts exclude removed and duplicate references',()=>{
 const {ctx}=setup();assert.equal(ctx.productionNext(ctx.rows[1]).key,'materials');assert.equal(ctx.productionNext(ctx.rows[2]).key,'ai');assert.equal(ctx.productionNext(ctx.rows[4]).key,'feedback');assert.equal(ctx.productionNext({...ctx.rows[2],payload:{...ctx.rows[2].payload,channel:'factory'}}).key,'execution');assert.equal(ctx.productionReferenceCount(ctx.rows[1]),1);
});
test('status saves use the latest revision and retain manual script and publishing data',async()=>{
 const {ctx}=setup();let write;ctx.api=async(path,method,data)=>{if(path==='items')return {items:[{...ctx.rows[0],updated:9,payload:{...ctx.rows[0].payload,title:'人工新标题',script:'手动修改的脚本',publishPlans:{facebook:{state:'待上传'}}}}]};write=data;return {updated:10};};await ctx.productionUpdateStatus('draft','脚本中');assert.equal(write.expectedUpdated,9);assert.equal(write.item.payload.script,'手动修改的脚本');assert.equal(write.item.payload.publishPlans.facebook.state,'待上传');assert.equal(ctx.rows[0].payload.title,'人工新标题');assert.equal(ctx.rows[0].payload.status,'脚本中');
});
test('conflicts and invalid states do not mutate local progress',async()=>{
 const {ctx}=setup();let writes=0;ctx.api=async(path)=>{if(path==='items')return {items:ctx.rows};writes++;throw Error('版本冲突');};await assert.rejects(ctx.productionUpdateStatus('draft','待素材'),/版本冲突/);assert.equal(ctx.rows[0].payload.status,'待选题');await assert.rejects(ctx.productionUpdateStatus('draft','正在发布'),/无效/);assert.equal(writes,1);
});
test('board and list retain all task controls and distinguish empty dates from empty filters',()=>{
 const {ctx,run}=setup();let html=ctx.productionWorkspacePage();assert.ok(html.includes('data-production-status="materials"'));assert.ok(html.includes('data-production-next="make"'));run("productionMode='list'");html=ctx.productionWorkspacePage();assert.ok(html.includes('production-table'));ctx.query='没有匹配';assert.ok(ctx.productionWorkspacePage().includes('没有符合条件的任务'));ctx.day='2026-10-16';assert.ok(ctx.productionWorkspacePage().includes('这一天还没有排产内容'));
});
