import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
function setup(){
 const callbacks=[];
 const ctx={query:'',TODAY:'2026-10-15',view:'inspiration',rows:[],settings:()=>({ignoredSignals:['hidden']}),inspirations(){return ctx.rows.filter(r=>r.kind==='inspiration'&&!r.payload.archived);},toSimple:String,esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),inspirationOrigin:()=>({label:'已收藏'}),safeLink:String,document:{addEventListener(){}},setInterval(){},queueMicrotask:fn=>callbacks.push(fn),reachLoaded:true,socialLoaded:true,reachFeed:{items:[],errors:[]},socialFeed:{items:[],configured:false},reachError:'',socialError:'',socialPlatform:'all',reachMetricObservation:(i,k)=>({value:i.metrics?.[k]??null,approximate:false}),loadReach(){},loadSocial(){},saveItem:async()=>{}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(new URL('../src/video-cover.js',import.meta.url),'utf8').replaceAll('export ',''),ctx);vm.runInContext(fs.readFileSync(new URL('../src/creative-leads.js',import.meta.url),'utf8').replaceAll('export ',''),ctx);vm.runInContext(fs.readFileSync(new URL('../src/signals-ui.js',import.meta.url),'utf8'),ctx);
 vm.runInContext(`signalAttempted=true;signalFeed={items:[],updatedAt:'2026-10-15T06:31:00Z',errors:[],config:{keywords:['翡翠']}}`,ctx);
 return {ctx,run:s=>vm.runInContext(s,ctx)};
}
test('empty categories explain source failure, disabled scope and filter mismatch',()=>{
 const {ctx,run}=setup();run(`signalFeed.sources=[{name:'抖音热搜',group:'domestic',status:'暂不可用，未取得结果',count:0},{name:'定向讨论',group:'discussion',status:'已关闭',count:0}];`);
 assert.match(ctx.intelCollectionStatus('domestic'),/暂不可用/);assert.match(ctx.intelCollectionStatus('discussion'),/已关闭/);
 ctx.query='无匹配';assert.match(ctx.intelCollectionStatus('discussion'),/筛选条件/);ctx.query='';
 run(`signalTab='discussion';`);assert.match(ctx.signalsPage(),/定向讨论/);
 const html=ctx.intelSignalCard({id:'reference',title:'历史翡翠参考',url:'https://example.test',referencePeriod:'日期待核实 · 历史参考'});assert.match(html,/日期待核实 · 历史参考/);
});
test('provider samples are deduplicated and advertisements stay separate from video samples',()=>{
 const {ctx}=setup();ctx.reachFeed.items=[{id:'r1',url:'https://example.test/v',platform:'TikTok',title:'视频'},{id:'r2',url:'https://example.test/ad',platform:'Facebook',title:'广告',adId:'123'}];ctx.socialFeed.items=[{id:'s1',url:'https://example.test/v',title:'同一视频'}];
 const items=ctx.intelMedia();assert.equal(items.length,2);assert.equal(items[0]._provider,'reach');assert.equal(items.filter(ctx.intelIsAd).length,1);ctx.query='广告';assert.equal(ctx.intelMedia().length,1);
});
test('news filtering respects ignored items, region and language without mutating the feed',()=>{
 const {ctx,run}=setup();run(`signalFeed.items=[{id:'hidden',title:'翡翠',type:'news',searchRegions:['TW'],language:'zh-Hant'},{id:'ok',title:'翡翠工艺',type:'news',searchRegions:['TW'],language:'zh-Hant'},{id:'other',title:'翡翠工艺',type:'news',searchRegions:['HK'],language:'en'}];signalRegion='TW';signalLanguage='zh-Hant';`);
 assert.deepEqual(Array.from(ctx.intelSignals('news'),i=>i.id),['ok']);assert.equal(run('signalFeed.items.length'),3);
});
test('overview exposes 5-tab workbench navigation and does not put undated web records into today news',()=>{
 const {ctx,run}=setup();run(`signalFeed.items=[{id:'w',type:'web',title:'网页',url:'https://example.test',date:'2026-10-15'}]`);const html=ctx.signalsPage();
 for(const name of ['精选线索','消费者痛点','视频与广告','我的灵感库','来源与采集'])assert.ok(html.includes(name));
 assert.ok(html.includes('role="tablist"'));assert.ok(html.includes('intel-card-grid'));assert.ok(!html.includes('新闻动态'));assert.ok(!html.includes('今日 1 条新报道'));
});
test('untrusted titles and source URLs are escaped and missing metrics are not rendered as zero',()=>{
 const {ctx}=setup();const html=ctx.intelMediaCard({id:'x',title:'<script>bad</script>',url:'javascript:alert(1)',platform:'YouTube',_provider:'reach'});
 assert.ok(html.includes('&lt;script>'));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('href="javascript:'));assert.ok(html.includes('播放 未返回'));assert.ok(!html.includes('播放 0'));
});
test('collecting an archived source restores the existing record instead of duplicating it',async()=>{
 const {ctx}=setup();ctx.rows.push({id:'source',kind:'inspiration',payload:{title:'人工标题',archived:true}});const restored=await ctx.storeSignal({id:'source',title:'来源标题'});assert.equal(ctx.rows.length,1);assert.equal(restored.payload.archived,false);assert.equal(restored.payload.title,'人工标题');
});
test('overview avoids repeated syndicated headlines without removing records from full lists',()=>{
 const {ctx}=setup();const items=[{id:'a',title:'Jade craft - Forbes',publisher:'Forbes'},{id:'b',title:'Jade craft - Yahoo',publisher:'Yahoo'},{id:'c',title:'Another story',publisher:'Other'}];
 assert.deepEqual(Array.from(ctx.intelPreviewNews(items),i=>i.id),['a','c']);assert.equal(items.length,3);
});

test('recent brief uses publication dates, deduplicates titles and excludes undated, stale and future items',()=>{
 const {ctx}=setup();const items=[{id:'old',type:'news',title:'旧报道',publishedAt:'2026-10-01',collectedAt:'2026-10-15'},{id:'undated',type:'news',title:'无发布日期',collectedAt:'2026-10-15'},{id:'web',type:'web',title:'网页',publishedAt:'2026-10-15'},{id:'future',type:'news',title:'未来',publishedAt:'2026-10-16T01:00:00Z'},{id:'a',type:'news',title:'Jade design - Publisher A',publisher:'Publisher A',publishedAt:'2026-10-15T01:00:00Z'},{id:'dup',type:'news',title:'Jade design - Publisher B',publisher:'Publisher B',publishedAt:'2026-10-14T01:00:00Z'},{id:'b',type:'news',title:'Jade auction',publishedAt:'2026-10-13T01:00:00Z'}];const brief=ctx.buildIntelBrief(items,'2026-10-15');assert.deepEqual(Array.from(brief.items,i=>i.id),['a','b']);assert.equal(brief.todayCount,1);assert.equal(brief.topics[0].label,'品牌与设计');assert.equal(items.length,7);assert.equal(ctx.intelBriefDay('2026-10-14T17:00:00Z'),'2026-10-15');
});
test('brief text is escaped, duplicate summaries are removed and no unsupported heat increase is asserted',()=>{
 const {ctx,run}=setup();const item={id:'a',type:'news',title:'Jade design - Source',summary:'Jade design Source',publisher:'Source',publishedAt:'2026-10-15T01:00:00Z'};assert.equal(ctx.intelBriefExcerpt(item),'');run('signalFeed.items='+JSON.stringify([{...item,title:'<script>翡翠雕刻</script>',summary:'<img src=x onerror=bad>',url:'javascript:alert(1)'}]));const html=ctx.intelBriefPanel();assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img src='));assert.ok(!html.includes('href="javascript:'));assert.ok(html.includes('规则建议'));assert.ok(!html.includes('趋势上涨'));assert.ok(html.includes('待补素材'));
});
test('home brief respects ignored records and background updates replace only its own panel',async()=>{
 const {ctx,run}=setup();ctx.view='home';let changed='',renders=0;ctx.render=()=>renders++;ctx.document.querySelector=selector=>{assert.equal(selector,'[data-home-intelligence]');return {set outerHTML(value){changed=value;}};};ctx.api=async()=>({items:[{id:'hidden',type:'news',title:'隐藏消息',publishedAt:'2026-10-15T01:00:00Z'},{id:'visible',type:'news',title:'翡翠为什么有色差？',publishedAt:'2026-10-15T00:00:00Z'}],updatedAt:'2026-10-15T02:00:00Z'});await ctx.loadSignals();assert.ok(changed.includes('翡翠为什么有色差？'));assert.ok(!changed.includes('隐藏消息'));assert.equal(renders,0);assert.equal(run('signalLoading'),false);
});
test('home can render before the later intelligence script initializes',()=>{const ctx={document:{addEventListener(){}},setInterval(){}};vm.createContext(ctx);vm.runInContext('var initialHomeBrief=homeIntelligencePanel();\n'+fs.readFileSync(new URL('../src/signals-ui.js',import.meta.url),'utf8'),ctx);assert.equal(ctx.initialHomeBrief,'');});

test('video reading list has one ordered reading column, preserves filters and keeps advertisements separate',()=>{const {ctx,run}=setup();ctx.reachFeed.items=[{id:'v',title:'翡翠工序参考',url:'https://example.test/video',platform:'YouTube',collectedAt:'2026-10-20T01:00:00Z'},{id:'a',title:'广告标题',url:'https://example.test/ad',platform:'Facebook',contentType:'ad'}];run("signalTab='video'");const html=ctx.signalsPage();assert.ok(html.includes('class="intel-video-list"'));assert.ok(html.includes('列表序号 1'));assert.ok(html.includes('data-reach-save="v"'));assert.ok(!html.includes('广告标题'));assert.ok(!html.includes('原始样本</span>'));assert.ok(html.includes('social-platform'));run("signalTab='ads'");const ads=ctx.signalsPage();assert.ok(ads.includes('广告标题'));assert.ok(!ads.includes('intel-video-row'));});
test('video reading rows escape untrusted text, block unsafe URLs and retain zero and missing metrics distinctly',()=>{const {ctx}=setup();const html=ctx.intelVideoRow({id:'safe',title:'<img src=x onerror=bad> 翡翠',url:'javascript:alert(1)',author:'<script>bad</script>',_provider:'reach',platform:'YouTube',metrics:{views:0}},0);assert.ok(!html.includes('<img'));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('href="javascript:'));assert.ok(html.includes('播放 0'));assert.ok(html.includes('点赞 未返回'));assert.ok(html.includes('data-reach-save="safe"'));assert.ok(html.includes('<details'));});

test('stale Facebook ads show history notice, advertiser fallback search and prune banner while fresh ads stay normal',()=>{
 const {ctx,run}=setup();
 const staleDate=new Date(Date.now()-40*86400000).toISOString();
 const freshDate=new Date().toISOString();
 ctx.reachFeed.local=true;
 ctx.reachFeed.items=[{id:'fb-stale',platform:'Facebook',contentType:'ad',adId:'111',title:'旧广告文案',author:'葉子珠寶',adStatus:'投放中',collectedAt:staleDate,url:'https://www.facebook.com/ads/library/?id=111',_provider:'reach'}];
 run("signalTab='ads'");
 const stalePage=ctx.signalsPage();
 assert.ok(stalePage.includes('intel-ad-stale-banner'));
 assert.ok(stalePage.includes('历史快照'));
 assert.ok(stalePage.includes('搜该广告主'));
 assert.ok(stalePage.includes('原广告链'));
 assert.ok(stalePage.includes('清理这 1 条过期快照'));

 ctx.reachFeed.items=[{id:'fb-fresh',platform:'Facebook',contentType:'ad',adId:'222',title:'新广告文案',author:'新商家',adStatus:'投放中',collectedAt:freshDate,url:'https://www.facebook.com/ads/library/?id=222',_provider:'reach'}];
 const freshPage=ctx.signalsPage();
 assert.equal(freshPage.includes('intel-ad-stale-banner'),false);
 assert.ok(freshPage.includes('投放中'));
 assert.ok(freshPage.includes('查看广告'));
 assert.equal(freshPage.includes('历史快照'),false);
});
