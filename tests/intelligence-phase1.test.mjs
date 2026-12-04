import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {creativeLeadKind,inferSignalChannel,signalTopicTag} from '../src/creative-leads.js';
import {signalConfig} from '../src/news-feed.js';
import {parseWebResult} from '../scripts/inspiration-feed.mjs';

function makeSignalsCtx(){
 const clickListeners=[];
 const changeListeners=[];
 const saved=[];
 const ctx={
  query:'',
  TODAY:'2026-12-04',
  day:'2026-12-04',
  view:'inspiration',
  selected:null,
  editorTab:'script',
  rows:[
   {id:'settings',kind:'settings',payload:{ignoredSignals:[]}}
  ],
  channels:{
   factory:{short:'真实拍摄',color:'green'},
   calm:{short:'翡翠故事',color:'amber'},
   ads:{short:'解压视频',color:'blue'}
  },
  settings:()=>ctx.rows.find(r=>r.id==='settings').payload,
  tasks:()=>ctx.rows.filter(r=>r.kind==='task'&&!r.payload?.archived),
  inspirations:()=>ctx.rows.filter(r=>r.kind==='inspiration'&&!r.payload?.archived),
  toSimple:s=>String(s??''),
  esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  inspirationOrigin:p=>({key:p?.origin||'manual',label:p?.origin==='customer'?'客户反馈':'手工记录'}),
  safeLink:s=>String(s||''),
  defaultTask:(channel,title,idx,d)=>({id:'t-'+idx+'-'+Math.random().toString(16).slice(2,6),kind:'task',day:d,payload:{title,code:'T-01',channel,status:'待选题',duration:30,referenceIds:[],stages:[]}}),
  saveItem:async item=>{saved.push(item);},
  patchSlot:()=>true,
  syncNavState(){},
  toast(){},
  render(){},
  document:{
   addEventListener(t,fn){if(t==='click')clickListeners.push(fn);if(t==='change')changeListeners.push(fn);},
   querySelectorAll(){return [];},
   querySelector(){return null;}
  },
  setInterval(){},
  queueMicrotask(){},
  reachLoaded:true,
  socialLoaded:true,
  reachFeed:{items:[],errors:[]},
  socialFeed:{items:[],configured:false},
  reachError:'',
  socialError:'',
  socialPlatform:'all',
  reachMetricObservation:(i,k)=>{
   const v=i.metrics?.[k];
   return typeof v==='number'?{value:v,approximate:false}:{value:null,approximate:false};
  },
  loadReach(){},
  loadSocial(){}
 };
 vm.createContext(ctx);
 vm.runInContext(fs.readFileSync(new URL('../src/video-cover.js',import.meta.url),'utf8').replaceAll('export ',''),ctx);
 vm.runInContext(fs.readFileSync(new URL('../src/creative-leads.js',import.meta.url),'utf8').replaceAll('export ',''),ctx);
 vm.runInContext(fs.readFileSync(new URL('../src/signals-ui.js',import.meta.url),'utf8'),ctx);
 return {ctx,clickListeners,changeListeners,saved,run:s=>vm.runInContext(s,ctx)};
}

test('parseWebResult extracts Exa Published and Highlights fields, filters brand homepages, and tags suggestedChannel',()=>{
 const config=signalConfig();
 const raw={
  content:[{
   type:'text',
   text:[
    'Title: 翡翠訂製｜南詔工匠 楊樹明老師團隊 | Nanzhao Arts',
    'URL: https://nanzhaoarts.com/custom',
    'Highlights:',
    '南诏工匠定制服务官网介绍',
    '',
    'Title: 购买翡翠手镯应该要注意什么？',
    'URL: https://www.zhihu.com/question/485414449',
    'Published: 2021-09-07T16:19:16.000Z',
    'Author: N/A',
    'Highlights:',
    '分辨真假翡翠手镯、预算范围与圈口选择避坑指南。',
    '',
    'Title: 外婆留给妈妈的那只老坑翡翠手镯',
    'URL: https://example.org/story-jade',
    'Published Date: 2026-10-12T00:00:00Z',
    'Text:',
    '家族传承故事与老翡翠手镯记忆'
   ].join('\n')
  }]
 };
 const items=parseWebResult(raw,config);
 assert.equal(items.length,2);
 assert.equal(items.some(i=>i.url.includes('nanzhaoarts.com')),false);
 const qa=items.find(i=>i.url.includes('zhihu.com'));
 assert.equal(qa.type,'discussion');
 assert.equal(qa.suggestedChannel,'factory');
 assert.equal(qa.date,'2021-09-08');
 assert.match(qa.summary,/圈口选择避坑/);
 const story=items.find(i=>i.url.includes('story-jade'));
 assert.equal(story.suggestedChannel,'calm');
 assert.equal(story.date,'2026-10-12');
});

test('inferSignalChannel and signalTopicTag classify lanes accurately and reject @DOU+ spam',()=>{
 assert.equal(creativeLeadKind({title:'高冰龙牌喜欢的扣1 @DOU+ #dou上热门 #翡翠'}),null);
 assert.equal(creativeLeadKind({title:'品牌故事 - XX翡翠官方网站'}),null);
 assert.equal(creativeLeadKind({title:'【翡翠手镯】沉浸式体验冰晴绿加工过程！见证翡翠如何诞生'}),'relaxation');
 assert.equal(inferSignalChannel({title:'外婆留下的老翡翠手镯礼物心愿'}),'calm');
 assert.equal(inferSignalChannel({title:'一刀切开翡翠原石 ASMR 光影纹理'}),'ads');
 assert.equal(inferSignalChannel({title:'淘宝翡翠手镯怎么避坑？'}),'factory');
 assert.equal(signalTopicTag({title:'买到注胶B货翡翠如何去机构鉴定证书'}),'真假与鉴定');
 assert.equal(signalTopicTag({title:'Dcard 翡翠手镯圈口怎么量不踩雷'}),'定制与圈口');
});

test('5-tab workbench deduplicates cross-source articles, filters media by lane, exposes direct promote and supports undo ignore',async()=>{
 const {ctx,clickListeners,saved,run}=makeSignalsCtx();
 run("signalAttempted=true;");
 ctx.signalFeed={
  updatedAt:'2026-12-04T08:00:00Z',
  errors:[],
  config:{keywords:['翡翠']},
  sources:[
   {name:'消费者讨论',group:'discussion',status:'已连接',count:1},
   {name:'哔哩哔哩热搜',group:'domestic',status:'已连接，本次无匹配结果',count:0}
  ],
  items:[
   {id:'s-story',type:'web',sourceGroup:'domestic',title:'外婆传下来的翡翠手镯心愿故事',url:'https://example.org/story-1',publisher:'example.org',summary:'家族传承故事摘要'},
   {id:'s-dup',type:'web',title:'外婆传下来的翡翠手镯心愿故事',url:'https://example.org/story-2',publisher:'mirror.org',summary:'重复标题'},
   {id:'s-pain',type:'discussion',title:'Dcard 买翡翠手镯踩雷避坑怎么退换？',url:'https://www.dcard.tw/f/jade/p/1',publisher:'dcard.tw',summary:'直播间下单担心货不对板'}
  ]
 };
 ctx.reachFeed.items=[
  {id:'v-relax',platform:'YouTube',title:'一刀切开翡翠原石世界安静 ASMR #jadeite',url:'https://www.youtube.com/shorts/abcdefghijk',contentType:'shorts',metrics:{views:120000,likes:3400,comments:88},collectedAt:'2026-12-04T07:00:00Z'},
  {id:'v-craft',platform:'TikTok',title:'老师傅手镯抛光工艺全过程',url:'https://www.tiktok.com/@a/video/123',contentType:'video',metrics:{views:5000,likes:200,comments:10},collectedAt:'2026-12-04T06:00:00Z'}
 ];

 const overview=ctx.signalsPage();
 assert.ok(overview.includes('精选线索'));
 assert.ok(overview.includes('消费者痛点'));
 assert.ok(overview.includes('视频与广告'));
 assert.ok(overview.includes('我的灵感库'));
 assert.ok(overview.includes('来源与采集'));
 assert.ok(overview.includes('data-signal-topic="s-story"'));
 assert.ok(overview.includes('data-signal-ignore="s-story"'));
 // Deduplicated headline should appear only once as a rendered card in overview
 assert.equal(overview.split('class="intel-card-title">外婆传下来的翡翠手镯心愿故事').length-1,1);

 // Filter video tab by ads (解压视频) lane and check exposed metrics + promote
 run("signalTab='video'; signalLane='ads';");
 const videoHtml=ctx.signalsPage();
 assert.ok(videoHtml.includes('一刀切开翡翠原石世界安静'));
 assert.ok(!videoHtml.includes('老师傅手镯抛光工艺全过程'));
 assert.ok(videoHtml.includes('播放 120,000'));
 assert.ok(videoHtml.includes('data-media-promote="v-relax"'));

 // Trigger ignore then undo ignore
 const ignoreBtn={dataset:{signalIgnore:'v-relax'},hasAttribute:()=>false,closest:()=>null};
 await Promise.all(clickListeners.map(fn=>fn({target:{closest:sel=>sel==='button'?ignoreBtn:null}})));
 assert.ok(ctx.settings().ignoredSignals.includes('v-relax'));
 assert.ok(ctx.signalsPage().includes('data-signal-undo-ignore'));

 const undoBtn={dataset:{},hasAttribute:a=>a==='data-signal-undo-ignore',closest:()=>null};
 await Promise.all(clickListeners.map(fn=>fn({target:{closest:sel=>sel==='button'?undoBtn:null}})));
 assert.equal(ctx.settings().ignoredSignals.includes('v-relax'),false);

 // Trigger media promote inline
 const promBtn={dataset:{mediaPromote:'v-relax'},hasAttribute:()=>false,closest:()=>null};
 await Promise.all(clickListeners.map(fn=>fn({target:{closest:sel=>sel==='button'?promBtn:null}})));
 assert.equal(saved.some(r=>r.kind==='task'&&r.payload.channel==='ads'&&r.payload.inspirationSource?.id==='v-relax'),true);
});
