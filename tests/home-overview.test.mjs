import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function setup(){
 const make=(id,status,extra={})=>({id,kind:'task',day:'2026-10-15',payload:{title:id,code:id,channel:'factory',status,referenceIds:[],duration:35,...extra}});
 const handlers={};
 const ctx={TODAY:'2026-10-15',day:'2026-10-15',view:'home',homeStageFilter:'all',homeShowAll:false,filter:'all',query:'',productionGroupFilter:'review',productionStatusFilter:'待发布',rows:[make('draft','待选题'),make('materials','待素材'),make('calm','待制作',{channel:'calm'}),make('review','待审核'),make('queued','待发布'),make('published','已发布'),make('reviewed','已复盘'),{...make('old','待素材'),day:'2026-10-14'},make('removed','待审核',{archived:true})],topicJobs:new Map(),topicCandidateCounts:new Map(),channels:{factory:{short:'真实拍摄',color:'green',tag:'建立信任'},calm:{short:'解压视频',color:'amber',tag:'账号热度'},ads:{short:'投流视频',color:'blue',tag:'有效咨询'}},settings:()=>({goals:{factory:5,calm:15,ads:3}}),tasks:()=>ctx.rows.filter(t=>t.kind==='task'&&!t.payload.archived),listTasks:()=>ctx.tasks().filter(t=>t.day===ctx.day&&(ctx.filter==='all'||t.payload.channel===ctx.filter)&&(!ctx.query||t.payload.title.includes(ctx.query))),esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),toSimple:String,productionNext:()=>({key:'materials',label:'准备素材'}),productionReferenceCount:()=>0,productionStatusSelect:()=>'<select></select>',dateTools:()=>'',filters:()=>'',flush:async()=>{},render(){},toast(e){throw Error(e);},document:{addEventListener(type,fn){(handlers[type]??=[]).push(fn);}}};
 ctx.contentChannel=p=>p.contentFormat==='legacy_ads'?{...ctx.channels?.ads,short:'历史投流',tag:'原投流内容'}:ctx.channels?.[p.channel];ctx.activeLane=p=>p.contentFormat!=='legacy_ads';ctx.rows??=[];vm.createContext(ctx);const source=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');vm.runInContext(source.slice(source.indexOf('// Daily overview:')),ctx);
 const click=async attrs=>{const button={dataset:attrs,hasAttribute:key=>Object.hasOwn(attrs,key.slice(5).replace(/-([a-z])/g,(_,v)=>v.toUpperCase()))};for(const fn of handlers.click||[])await fn({target:{closest:()=>button}});};
 return {ctx,click};
}

test('date totals distinguish queued publication from published and exclude archived or other-day records',()=>{
 const {ctx}=setup(),totals=ctx.homeTotals(ctx.homeDayItems());assert.equal(totals.all,7);assert.equal(totals.prepare,2);assert.equal(totals['待审核'],1);assert.equal(totals['待发布'],1);assert.equal(totals.published,2);
 ctx.filter='calm';ctx.query='calm';assert.equal(ctx.homeVisible().length,1);assert.equal(ctx.homeTotals(ctx.homeDayItems()).all,7);ctx.homeStageFilter='prepare';assert.equal(ctx.homeVisible().length,0);
});
test('missing associations alone do not create material work or block completed content',()=>{
 const {ctx}=setup(),html=ctx.homeDashboard();assert.match(html,/data-home-todo="待素材"[^>]*>.*?<b>1<\/b>/s);assert.ok(!html.includes('没有关联素材'));assert.ok(!html.includes('完成按'));ctx.homeStageFilter='published';assert.deepEqual(Array.from(ctx.homeVisible(),t=>t.id),['published','reviewed']);
});
test('stage and todo shortcuts open the matching day list without inherited hidden filters',async()=>{
 const {ctx,click}=setup();ctx.filter='calm';ctx.query='unmatched';await click({homeStage:'待发布'});assert.equal(ctx.filter,'all');assert.equal(ctx.query,'');assert.deepEqual(Array.from(ctx.homeVisible(),t=>t.id),['queued']);await click({homeProduction:''});assert.equal(ctx.view,'production');assert.equal(ctx.productionStatusFilter,'待发布');
 ctx.homeStageFilter='published';await click({homeProduction:''});assert.equal(ctx.productionGroupFilter,'published');assert.equal(ctx.productionStatusFilter,'all');ctx.filter='calm';ctx.query='x';await click({homeTodo:'待素材'});assert.equal(ctx.productionGroupFilter,'all');assert.equal(ctx.productionStatusFilter,'待素材');assert.equal(ctx.filter,'all');assert.equal(ctx.query,'');assert.equal(ctx.day,'2026-10-15');
});
test('bulk selection only addresses visible rows and table rows do not navigate',()=>{
 const {ctx}=setup();const items=Array.from({length:12},(_,i)=>({...ctx.rows[0],id:'task-'+i}));let html=ctx.homeTaskList(items);assert.equal((html.match(/data-topic-replace-pick=/g)||[]).length,8);assert.ok(html.includes('全选仅选中当前显示项'));assert.ok(!/<tr data-open/.test(html));ctx.homeShowAll=true;html=ctx.homeTaskList(items);assert.equal((html.match(/data-topic-replace-pick=/g)||[]).length,12);
});
test('overview exposes live planning state and distinguishes an empty day from empty search results',()=>{
 const {ctx}=setup();ctx.topicJobs.set(ctx.day,{status:'running'});assert.ok(ctx.homePlanningCard().includes('查看生成进度'));assert.ok(ctx.homePlanningCard().includes('data-topic-generation-elapsed'));ctx.topicJobs.set(ctx.day,{status:'interrupted'});assert.ok(ctx.homePlanningCard().includes('上次策划未完成'));ctx.topicJobs.clear();ctx.topicCandidateCounts.set(ctx.day,4);assert.ok(ctx.homePlanningCard().includes('4 条候选待筛选'));ctx.query='not found';assert.ok(ctx.homeDashboard().includes('没有符合条件的内容'));ctx.day='2026-10-16';assert.ok(ctx.homeDashboard().includes('这一天还没有排产内容'));
});
