import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {normalizeFacebookAd} from '../src/facebook-ads.js';
import {normalizeReach,validateReachConfig,REACH_PLATFORMS} from '../scripts/agent-reach-collector.mjs';
import {createViralStructureService,detectViralPlatform} from '../scripts/viral-structure-service.mjs';
import {scriptPrompt} from '../scripts/codex-script-service.mjs';

test('cross-category Facebook ads and 5-platform normalizeReach support non-jade viral content without breaking defaults',()=>{
 // Default mode still rejects non-jade FB ads & videos
 assert.equal(normalizeFacebookAd({adId:'123456789',text:'手工银饰定制限时优惠'},'珠宝'),'null'==='null'?null:null);
 assert.equal(normalizeReach({title:'高客单珠宝避坑口播',url:'https://www.tiktok.com/@brand/video/999'},'TikTok','口播'),null);

 // Cross-category mode accepts non-jade ads and classifies scope accurately
 const crossAd=normalizeFacebookAd({adId:'987654321',text:'纯手工轻奢项链定制，3秒看懂避坑指南',author:'Studio'},'珠宝定制',Date.now(),{crossCategory:true});
 assert.equal(crossAd.scope,'cross_ad');
 assert.match(crossAd.angle,/借.*结构/);

 const jadeAd=normalizeFacebookAd({adId:'111222333',text:'天然缅甸翡翠手镯定制',author:'翠坊'},'翡翠',Date.now(),{crossCategory:true});
 assert.equal(jadeAd.scope,'jade');

 // Douyin & Xiaohongshu cross-category viral videos
 const dy=normalizeReach({desc:'高客单珠宝口播：为什么先讲避坑再报价？',url:'https://www.douyin.com/video/74001',author:'达人A',plays:'12.5万',likes:3200},'Douyin','口播',Date.now(),{crossCategory:true});
 assert.equal(dy.platform,'Douyin');
 assert.equal(dy.scope,'cross_viral');
 assert.equal(dy.metrics.likes,3200);
 assert.equal(dy.metrics.views,null);
 assert.equal(dy.rawMetrics.plays,'12.5万');

 const xhs=normalizeReach({title:'小众首饰定制礼盒开箱流程',url:'https://www.xiaohongshu.com/explore/66abcdef',author:'博主B',likes:890,thumbnail:'https://sns-webpic.xhscdn.com/cover.jpg'},'Xiaohongshu','定制',Date.now(),{crossCategory:true});
 assert.equal(xhs.platform,'Xiaohongshu');
 assert.equal(xhs.scope,'cross_viral');
 assert.equal(xhs.metrics.likes,890);
 assert.equal(xhs.metrics.views,null);
 assert.equal(xhs.thumbnailUrl,'https://sns-webpic.xhscdn.com/cover.jpg');

 // Rejects unsafe URLs across new platforms
 assert.equal(normalizeReach({desc:'抖音测试',url:'https://evil.test/video/1'},'Douyin','test',Date.now(),{crossCategory:true}),null);
 assert.equal(normalizeReach({title:'小红书测试',url:'http://www.xiaohongshu.com/explore/1'},'Xiaohongshu','test',Date.now(),{crossCategory:true}),null);

 // validateReachConfig supports all 5 platforms, crossCategory, viralKeywords, and facebookQueries
 const cfg=validateReachConfig({
  profile:'8ae9ywxk',
  keywords:['翡翠'],
  viralKeywords:['高客单口播','礼赠情绪'],
  facebookQueries:['珠宝翡翠','礼物定制'],
  platforms:[...REACH_PLATFORMS],
  crossCategory:true,
  limit:10,
  intervalHours:6,
  enabled:false
 });
 assert.equal(cfg.platforms.length,5);
 assert.equal(cfg.crossCategory,true);
 assert.equal(cfg.facebookQuery,'珠宝翡翠');
 assert.equal(cfg.viralKeywords.length,2);
});

test('createViralStructureService imports URL, executes async Codex structure breakdown, persists and injects into scriptPrompt for factory & calm',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-viral-'));
 const importedItems=[];
 let receivedPrompt='';
 try{
  const svc=createViralStructureService(dir,{
   onImportItem:item=>importedItems.push(item),
   extractor:async url=>({
    platform:detectViralPlatform(url).platform,
    url,
    extracted:true,
    title:'Why bespoke jewelry takes 14 days (artisan walkthrough)',
    author:'Workshop',
    views:245000,
    likes:9100,
    comments:180,
    duration:42,
    thumbnailUrl:'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg',
    description:'3-second hook showing raw stone vs finished piece',
    transcript:'Most people think custom jewelry is overpriced until they see step two.'
   }),
   runner:async prompt=>{
    receivedPrompt=prompt;
    return {
     name:'14天定制反差流程结构',
     archetype:'反常识痛点钩子',
     targetLanes:['factory','calm'],
     hookFormula:'前2秒抛出「为什么定制要等半个月」的反常识疑问，同时展示原石到起货对比。',
     retentionBeats:[
      {segment:'0-3秒钩子',durationHint:'3s',goal:'反常识提问留人',technique:'近景原石对比成品'},
      {segment:'中段拆解',durationHint:'18s',goal:'展现专业选料细节',technique:'分步实拍+第一人称解说'},
      {segment:'自然收尾',durationHint:'9s',goal:'引导真实定制咨询',technique:'说明适合人群并给出提问引导'}
     ],
     ctaPattern:'温和询问观众更在意预算还是款式，评论或私信看同料实拍',
     whyItWorks:'用制作周期质疑制造信息差悬念，再以透明工序建立高客单信任。',
     reusableSkeleton:'反问钩子 → 3步关键工艺实拍 → 适用边界与轻量咨询',
     factoryAdaptation:'文强或小雪手持客户同款毛料，对比加工前后质感，讲清选料与周期依据。',
     calmAdaptation:'写一名年轻人为母亲提前两周悄悄定制礼物的心愿故事（须标注虚构情景演绎）。',
     complianceBoundary:'只借用悬念节奏与对比结构，禁止照搬原视频天数承诺或价格数字。'
    };
   }
  });

  // 1. URL import integrates into reach collector
  const imp=await svc.importUrl({url:'https://www.youtube.com/shorts/abcdefghijk',scope:'cross_viral'});
  assert.equal(imp.extracted,true);
  assert.equal(imp.hasTranscript,true);
  assert.equal(imp.item.scope,'cross_viral');
  assert.equal(importedItems.length,1);

  // 2. Async Codex analyze completes & persists structure
  const job=svc.startAnalyze({
   sourceId:imp.item.id,
   platform:imp.item.platform,
   scope:imp.item.scope,
   url:imp.item.url,
   title:imp.item.title,
   copy:imp.item.transcript
  });
  assert.equal(job.status,'running');
  await new Promise(r=>setTimeout(r,40));
  const done=svc.getJob(job.id);
  assert.equal(done.status,'ready');
  assert.equal(done.structure.archetype,'反常识痛点钩子');
  assert.match(receivedPrompt,/借结构不借事实/);

  // 3. Survives reload & injects into scriptPrompt ONLY for factory and calm
  const svc2=createViralStructureService(dir);
  assert.equal(svc2.list().length,1);
  const st=svc2.list()[0];

  const factoryTask={id:'tf',kind:'task',payload:{channel:'factory',title:'文强讲定制周期',duration:30,structureRefId:st.id,referenceIds:[]}};
  const calmTask={id:'tc',kind:'task',payload:{channel:'calm',title:'母亲节礼物的等待',duration:60,contentFormat:'jade_story',structureRefId:st.id,referenceIds:[]}};
  const adsTask={id:'ta',kind:'task',payload:{channel:'ads',title:'水滴翡翠纹理',duration:10,structureRefId:st.id,referenceIds:[]}};

  const fp=scriptPrompt(factoryTask,[],{market:'台湾'},[],st);
  const cp=scriptPrompt(calmTask,[],{market:'台湾'},[],st);
  const ap=scriptPrompt(adsTask,[],{market:'台湾'},[],st);
  assert.ok(fp.includes('referenceStructure'));
  assert.ok(fp.includes('14天定制反差流程结构'));
  assert.ok(cp.includes('referenceStructure'));
  assert.equal(ap.includes('referenceStructure'),false);

  // Manual CRUD
  const manual=svc2.createManual({
   name:'手动避坑结构',
   archetype:'避坑清单干货',
   targetLanes:['factory'],
   hookFormula:'别买这三种料子',
   retentionBeats:[{segment:'开头',durationHint:'3s',goal:'点出误区',technique:'近景对比'}],
   reusableSkeleton:'误区→实拍→结论'
  });
  assert.equal(svc2.list().length,2);
  svc2.remove(manual.id);
  assert.equal(svc2.list().length,1);
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('frontend signals-ui and viral-structure-ui render scope badges, analyze action, and structure library sub-tab',()=>{
 const ctx={
  query:'',
  TODAY:'2026-12-04',
  day:'2026-12-04',
  view:'inspiration',
  selected:'t1',
  editorTab:'script',
  rows:[
   {id:'settings',kind:'settings',payload:{ignoredSignals:[]}},
   {id:'t1',kind:'task',day:'2026-12-04',payload:{title:'测试实拍',code:'F-01',channel:'factory',status:'待选题',duration:30,structureRefId:'vs-1',referenceIds:[]}}
  ],
  channels:{factory:{short:'真实拍摄',color:'green'},calm:{short:'翡翠故事',color:'amber'},ads:{short:'解压视频',color:'blue'}},
  settings:()=>ctx.rows.find(r=>r.id==='settings').payload,
  tasks:()=>ctx.rows.filter(r=>r.kind==='task'),
  inspirations:()=>[],
  toSimple:s=>String(s??''),
  esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  inspirationOrigin:()=>({key:'manual',label:'手工'}),
  safeLink:s=>String(s||''),
  document:{addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],getElementById:()=>null},
  MutationObserver:class{observe(){}},
  setInterval(){},
  queueMicrotask(){},
  reachLoaded:true,
  socialLoaded:true,
  reachFeed:{items:[
   {id:'v-cross',platform:'Douyin',title:'高客单礼赠口播：为什么先问场景再报价',url:'https://www.douyin.com/video/1',scope:'cross_viral',contentType:'video',metrics:{views:null,likes:9900,comments:120},rawMetrics:{plays:'52万',likes:'9900'},collectedAt:'2026-12-04T08:00:00Z'}
  ],errors:[]},
  socialFeed:{items:[],configured:false},
  reachError:'',
  socialError:'',
  socialPlatform:'all',
  reachMetricObservation:(i,k)=>({value:i.metrics?.[k]??(k==='views'&&i.rawMetrics?.plays==='52万'?520000:null),approximate:k==='views'}),
  loadReach(){},
  loadSocial(){}
 };
 vm.createContext(ctx);
 vm.runInContext(fs.readFileSync(new URL('../src/video-cover.js',import.meta.url),'utf8').replaceAll('export ',''),ctx);
 vm.runInContext(fs.readFileSync(new URL('../src/creative-leads.js',import.meta.url),'utf8').replaceAll('export ',''),ctx);
 vm.runInContext(fs.readFileSync(new URL('../src/signals-ui.js',import.meta.url),'utf8'),ctx);
 vm.runInContext(fs.readFileSync(new URL('../src/viral-structure-ui.js',import.meta.url),'utf8'),ctx);
 vm.runInContext(fs.readFileSync(new URL('../src/codex-script-ui.js',import.meta.url),'utf8'),ctx);
 vm.runInContext(`
  signalAttempted=true;
  viralStructuresLoaded=true;
  viralStructuresList=[{
   id:'vs-1',name:'痛点自证结构',archetype:'痛点自证投流',targetLanes:['factory','calm'],
   hookFormula:'开篇3秒直击选品顾虑',retentionBeats:[{segment:'钩子',durationHint:'3s',goal:'拉停留',technique:'特写'}],
   reusableSkeleton:'痛点→证据→轻引导',factoryAdaptation:'小雪演示选料',calmAdaptation:'妈妈礼物故事',complianceBoundary:'借结构不借事实',
   sourcePlatform:'Douyin',sourceScope:'cross_viral'
  }];
 `,ctx);

 // Overview includes cross-category viral video with scope badge & analyze action
 const overview=ctx.signalsPage();
 assert.ok(overview.includes('跨品类爆款'));
 assert.ok(overview.includes('data-viral-analyze="v-cross"'));

 // Video tab exposes 爆款结构库 sub-tab & scope filter pills
 vm.runInContext("signalTab='video';",ctx);
 const videoHtml=ctx.signalsPage();
 assert.ok(videoHtml.includes('⚡ 爆款结构库'));
 assert.ok(videoHtml.includes('data-viral-scope="cross"'));
 assert.ok(videoHtml.includes('data-viral-import'));

 // Structures sub-tab renders library card with both lane promote buttons
 vm.runInContext("signalTab='structures';",ctx);
 const structHtml=ctx.signalsPage();
 assert.ok(structHtml.includes('痛点自证结构'));
 assert.ok(structHtml.includes('data-structure-promote="vs-1|factory"'));
 assert.ok(structHtml.includes('data-structure-promote="vs-1|calm"'));

 // Script desk right panel renders structure mount for factory task
 const scriptCtxHtml=ctx.scriptStructureContent(ctx.rows[1]);
 assert.ok(scriptCtxHtml.includes('data-quick-structure'));
 assert.ok(scriptCtxHtml.includes('开篇3秒直击选品顾虑'));
});
