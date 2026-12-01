import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function setup(){
 const make=(id,plans={},extra={})=>({id,kind:'task',updated:1,day:'2026-10-15',payload:{title:id,code:id,channel:'factory',status:'待发布',publishPlans:plans,notes:'原备注',...extra}});
 const plan=(state,platform='facebook',extra={})=>({state,platform,title:state,accountLabel:'主账号',...extra});
 const ctx={day:'2026-10-15',view:'publishing',query:'',rows:[make('first',{facebook:plan('待上传','facebook',{plannedAt:'2026-10-15T18:00'}),youtube:plan('已上传待平台确认','youtube')}),make('second',{facebook:plan('失败待处理','facebook',{accountId:'backup',accountLabel:'备用账号',feedback:'上传失败'}),tiktok:plan('已发布（手动回填）','tiktok',{publishedUrl:'https://www.tiktok.com/@jade/video/123'})}),make('empty'),{...make('yesterday',{facebook:plan('草稿')}),day:'2026-10-14'},make('archived',{facebook:plan('待上传')},{archived:true})],channels:{factory:{short:'真实拍摄'}},tasks:()=>ctx.rows.filter(t=>t.kind==='task'&&!t.payload.archived),platformAccounts:()=>[{id:'backup',kind:'account',payload:{accountType:'platform',platformId:'facebook',title:'备用账号',status:'使用中'}}],esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),toSimple:String,document:{addEventListener(){}},queueMicrotask(){},URL,location:{origin:'http://127.0.0.1:4318'},flush:async()=>{}};
 ctx.contentChannel=p=>p.contentFormat==='legacy_ads'?{...ctx.channels?.ads,short:'历史投流',tag:'原投流内容'}:ctx.channels?.[p.channel];ctx.activeLane=p=>p.contentFormat!=='legacy_ads';ctx.rows??=[];vm.createContext(ctx);vm.runInContext(fs.readFileSync(new URL('../src/publishing-ui.js',import.meta.url),'utf8'),ctx);const run=s=>vm.runInContext(s,ctx);run('publishEnvLoaded=true');return {ctx,run};
}
test('published counts require the explicit recorded state; each account remains an independent job',()=>{
 const {ctx}=setup();const all=ctx.pubAllJobs();assert.equal(all.length,5);assert.equal(all.filter(j=>ctx.pubStageOf(j.p.state)==='published').length,1);assert.equal(all.filter(j=>ctx.pubStageOf(j.p.state)==='confirm').length,1);assert.equal(ctx.pubReadyUnplanned().length,1);assert.ok(!ctx.publishingPage().includes('data-open="archived"'));
});
test('date, account, platform, state and search filters intersect and retain priority sorting',()=>{
 const {ctx,run}=setup();assert.equal(ctx.pubVisible(ctx.pubScope())[0].p.state,'失败待处理');run("publishDateScope='day';publishPlatform='facebook';publishAccount='backup';publishStage='failed'");assert.deepEqual(Array.from(ctx.pubVisible(ctx.pubScope()),j=>j.t.id),['second']);ctx.query='no match';assert.equal(ctx.pubVisible(ctx.pubScope()).length,0);ctx.query='';ctx.day='2026-10-14';assert.equal(ctx.pubScope().length,0);
});
test('a planned time is a record, uploads stay pending, and captions and paths are progressively disclosed',()=>{
 const {ctx,run}=setup();run('publishEnv.local=true');const job=ctx.pubAllJobs().find(j=>j.platform==='youtube'),html=ctx.pubJobCard(job);assert.ok(html.includes('回填发布结果'));assert.ok(html.includes('class="publish-job-detail"'));assert.ok(html.includes('计划时间为北京时间，仅作登记'));assert.ok(!html.includes('href="undefined"'));const empty=ctx.pubAllJobs().find(j=>j.platform==='tiktok');assert.ok(ctx.pubJobCard(empty).includes('查看作品 ↗'));empty.p.publishedUrl='javascript:alert(1)';assert.ok(!ctx.pubJobCard(empty).includes('href="javascript:'));
});
test('environments are secondary, unavailable browsers are disabled, and failed reads offer retry',()=>{
 const {ctx,run}=setup();let html=ctx.publishingPage();assert.ok(html.indexOf('发布队列')<html.indexOf('账号与发布环境'));assert.match(html,/data-pub-open="facebook"[^>]*disabled/);run("publishEnvError='读取失败';publishEnvironmentsOpen=true");html=ctx.pubEnvironmentPanel();assert.ok(html.includes('data-publish-env-retry'));assert.ok(html.includes('class="publish-environments" open'));ctx.rows=[];assert.ok(ctx.publishingWorkspace().includes('从一条审核通过的成片开始'));
});
test('saving a plan uses a fresh revision and preserves scripts, notes and other platform plans',async()=>{
 const {ctx}=setup(),original=ctx.rows[0],fresh={...original,updated:8,payload:{...original.payload,notes:'另一处的人工修改',script:'新脚本',publishPlans:{...original.payload.publishPlans,tiktok:{title:'新增加的另一个平台',state:'草稿',platform:'tiktok'}}}};let write;
 ctx.api=async(path,method,data)=>{if(path==='items')return {items:[fresh]};write=data;assert.equal(path,'agent-item');return {updated:9};};await ctx.pubStorePlan(original,'facebook','facebook',{...original.payload.publishPlans.facebook,title:'调整后的平台标题'});assert.equal(write.expectedUpdated,8);assert.equal(write.item.payload.notes,'另一处的人工修改');assert.equal(write.item.payload.script,'新脚本');assert.equal(write.item.payload.publishPlans.tiktok.title,'新增加的另一个平台');assert.equal(ctx.rows[0].updated,9);assert.equal(ctx.rows[0].payload.status,'待发布');
});
test('concurrent edits to the same plan or a write conflict leave local data unchanged',async()=>{
 const {ctx}=setup(),original=ctx.rows[0];let writes=0;ctx.api=async(path)=>{if(path==='items')return {items:[{...original,payload:{...original.payload,publishPlans:{...original.payload.publishPlans,facebook:{...original.payload.publishPlans.facebook,title:'人工已改标题'}}}}]};writes++;};await assert.rejects(ctx.pubStorePlan(original,'facebook','facebook',{title:'旧表单'}),/发布记录已更新/);assert.equal(writes,0);ctx.api=async(path)=>{if(path==='items')return {items:[original]};throw Error('版本冲突');};await assert.rejects(ctx.pubStorePlan(original,'facebook','facebook',{title:'新标题'}),/版本冲突/);assert.equal(ctx.rows[0].payload.publishPlans.facebook.title,'待上传');
});
