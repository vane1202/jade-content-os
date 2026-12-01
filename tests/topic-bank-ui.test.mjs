import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
function setup(){
 const base={duration:10,angle:'目标',hook:'开场看点',visual:'连续动作',reason:'验证指标',referenceIds:[],sourceIds:[],missingMaterials:[]};
 const job={id:'batch-test',status:'ready',input:{date:'2026-10-15'},accepted:[],result:{topics:[{...base,title:'细沙填满凹槽',channel:'calm'},{...base,title:'真实工序观察',channel:'factory'}]}};
 const ctx={job,day:'2026-10-15',filter:'all',query:'',rows:[],toSimple:String,esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),channels:{calm:{short:'解压视频',color:'amber',tag:'账号热度'},factory:{short:'真实拍摄',color:'green',tag:'建立信任'}},location:{origin:'test'},document:{getElementById:()=>null,addEventListener(){}},MutationObserver:class{observe(){}},setInterval(){},queueMicrotask(){}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(new URL('../src/topic-codex-ui.js',import.meta.url),'utf8'),ctx);vm.runInContext('topicJobs.set(day,job);topicLoaded.add(day);',ctx);return ctx;
}
test('filtering retains selected candidates and their edited titles for submission',()=>{
 const c=setup(),drafts=c.candidateDrafts(c.job);drafts.get(0).picked=true;drafts.get(0).title='保留人工标题';c.filter='factory';
 const html=c.topicCodexPanel();assert.ok(html.includes('data-candidate-title="1"'));assert.ok(!html.includes('data-candidate-title="0"'));assert.ok(html.includes('type="hidden" name="pick" value="0"'));assert.ok(html.includes('name="title-0" value="保留人工标题"'));c.filter='all';assert.ok(c.topicCodexPanel().includes('data-candidate-title="0">保留人工标题'));assert.equal(drafts.get(0).picked,true);
});
test('accepted topics leave the candidates, and regeneration resets only the replaced draft',()=>{
 const c=setup(),drafts=c.candidateDrafts(c.job);drafts.get(0).picked=true;drafts.get(1).title='另一条人工修改';drafts.get(1).picked=true;
 c.job.result.topics[0].title='重新生成后的选题';c.candidateDrafts(c.job);assert.equal(drafts.get(0).picked,false);assert.equal(drafts.get(0).title,'重新生成后的选题');assert.equal(drafts.get(1).title,'另一条人工修改');
 c.job.accepted=[0];const html=c.topicCodexPanel();assert.ok(!html.includes('data-candidate-title="0"'));assert.ok(!drafts.has(0));assert.equal(drafts.get(1).picked,true);
});
test('search matches edited titles and empty filter states keep the selected footer',()=>{
 const c=setup(),drafts=c.candidateDrafts(c.job);drafts.get(0).title='自定义关键词';drafts.get(0).picked=true;c.query='自定义';assert.ok(c.topicCodexPanel().includes('data-candidate-title="0"'));c.query='没有匹配';const html=c.topicCodexPanel();assert.ok(html.includes('没有符合筛选条件的候选'));assert.ok(html.includes('已勾选 1 条'));assert.ok(html.includes('type="hidden" name="pick" value="0"'));
});

test('source details prefer candidate snapshots, preserve URLs, escape untrusted text and show production conditions',()=>{
 const c=setup();c.URL=URL;const t=c.job.result.topics[0];t.sourceIds=['source'];t.sourceUse=[{sourceId:'source',takeaway:'<img src=x onerror=alert(1)>',limitation:'未观看视频'}];t.production={mode:'ai_concept',plan:'准备首帧并验收'};t.validationMetrics=['完播率','分享率'];c.job.candidateSources=[[{id:'source',title:'生成时的来源',url:'https://example.com/原文'}],[]];c.job.sources=[{id:'source',title:'后来改变的来源'}];
 const html=c.topicCodexPanel();assert.ok(html.includes('生成时的来源'));assert.ok(!html.includes('后来改变的来源'));assert.ok(html.includes('https://example.com/%E5%8E%9F%E6%96%87'));assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<img src=x'));assert.ok(html.includes('准备首帧并验收'));assert.ok(html.includes('完播率；分享率'));
 c.job.candidateSources[0][0].url='javascript:alert(1)';assert.ok(!c.topicCodexPanel().includes('href="javascript:'));
});

test('research failure and active retrieval stages are visible without invented progress percentages',()=>{
 const c=setup();c.job.research={status:'partial',label:'公开搜索额度受限，使用已取得资料',freshCount:0,attempts:[{group:'motion',status:'unavailable',message:'公开搜索额度受限'}]};assert.ok(c.topicCodexPanel().includes('公开搜索额度受限'));delete c.job.result;c.job.status='running';c.job.input.counts={factory:4,calm:5,ads:3};c.job.progress={phase:'researching',message:'正在查找客户问题'};const html=c.topicCodexPanel();assert.ok(html.includes('正在查找客户问题'));assert.ok(html.includes('12条候选'));assert.ok(!html.includes('100%'));
});

test('deleted candidates leave selection, counters, hidden submissions and regeneration controls',()=>{const c=setup(),drafts=c.candidateDrafts(c.job);drafts.get(0).picked=true;drafts.get(1).picked=true;drafts.get(1).title='保留另一条修改';c.job.deletedCandidates=[0];const html=c.topicCodexPanel();assert.equal(c.pendingCandidateCount(c.job),1);assert.equal(drafts.has(0),false);assert.equal(drafts.get(1).picked,true);assert.equal(drafts.get(1).title,'保留另一条修改');assert.ok(!html.includes('data-candidate-title="0"'));assert.ok(!html.includes('data-candidate-regenerate="0"'));assert.ok(!html.includes('name="pick" value="0"'));assert.ok(html.includes('data-candidate-delete="1"'));assert.ok(html.includes('已删除候选（1）'));assert.ok(html.includes('data-candidate-restore="0"'));c.job.deletedCandidates=[];c.candidateDrafts(c.job);assert.equal(drafts.get(0).picked,false);assert.equal(c.pendingCandidateCount(c.job),2);});
test('all deleted candidates show a truthful empty state and remain restorable',()=>{const c=setup();c.job.deletedCandidates=[0,1];const html=c.topicCodexPanel();assert.ok(html.includes('本批候选已全部处理'));assert.ok(!html.includes('本批候选已全部采纳'));assert.ok(!html.includes('加入选题池'));assert.ok(html.includes('已删除候选（2）'));assert.equal(c.pendingCandidateCount(c.job),0);c.job.status='running';const busy=c.topicCodexPanel();assert.ok(busy.includes('data-candidate-restore="0" data-candidate-job="batch-test" disabled'));});
