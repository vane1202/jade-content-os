import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {validateReachConfig,parseReachProfiles,parseReachSearchOutput,normalizeReach,createReachCollector,reachCliError} from '../scripts/agent-reach-collector.mjs';
test('YouTube only accepts confirmed Shorts links and preserves nonnumeric observations',()=>{
 const i=normalizeReach({title:'翡翠珠子排列',url:'https://youtube.com/shorts/abcdefghijk?feature=share',channel:'jade',views:'1.2万次观看',published:'2 days ago'},'YouTube','翡翠');
 assert.equal(i.contentType,'shorts');assert.equal(i.metrics.views,null);assert.equal(i.rawMetrics.views,'1.2万次观看');assert.equal(i.publishedAt,null);assert.equal(i.publishedLabel,'2 days ago');assert.equal(i.url,'https://www.youtube.com/shorts/abcdefghijk');
 assert.equal(normalizeReach({title:'翡翠',url:'https://www.youtube.com/watch?v=abcdefghijk'},'YouTube','翡翠'),null);
 assert.equal(normalizeReach({title:'翡翠',url:'https://evil.com/shorts/abcdefghijk'},'YouTube','翡翠'),null);
});
test('daemon recovery precedes profile discovery and retains saved configuration plus historical errors',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-reach-recover-'));try{fs.writeFileSync(path.join(dir,'agent-reach.json'),JSON.stringify({settings:{profile:'chosen',keywords:['翡翠'],limit:5,intervalHours:6,enabled:false},items:[],errors:['旧搜索错误'],connection:{profiles:[]},updatedAt:'2026-10-08'}));let recovered=false;const calls=[];const c=createReachCollector(dir,async(tool,args)=>{calls.push(args[0]);if(args[0]==='doctor'){recovered=true;return 'ready';}if(args[0]==='profile'){assert.equal(recovered,true);return ' • chosen: connected v1.0\n other — connected v1.0';}return 'help';});await c.check();assert.equal(calls[0],'doctor');assert.equal(c.status().connection.profiles.length,2);assert.equal(c.status().settings.profile,'chosen');assert.equal(c.status().connection.selectedConnected,true);assert.deepEqual(c.status().errors,['旧搜索错误']);}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('safe diagnostics classify disconnection without disclosing raw logs',()=>{assert.match(reachCliError({stderr:'Daemon is not running. secret-token=hidden'}),/后台服务/);assert.match(reachCliError({stderr:'extension disconnected secret-token=hidden'}),/扩展未连接/);assert.equal(reachCliError({stderr:'unknown failure secret-token=hidden'}).includes('hidden'),false);});
test('reach profile selection and bounded configuration are required for automation',()=>{const d={profile:'',keywords:['翡翠'],limit:10,intervalHours:6,enabled:false};assert.equal(validateReachConfig(d).enabled,false);assert.throws(()=>validateReachConfig({...d,enabled:true}));assert.throws(()=>validateReachConfig({...d,profile:'x; arbitrary command'}));assert.throws(()=>validateReachConfig({...d,limit:100}));assert.deepEqual(parseReachProfiles('  abc123 — connected v1.0\n  def456 — not connected'),[{id:'abc123',label:'abc123'}]);});
test('reach normalizer retains unknown dates and abbreviated metrics without inventing exact numbers',()=>{const i=normalizeReach({desc:'翡翠雕刻',url:'https://www.tiktok.com/@jade/video/123?foo=bar',plays:'1.2K',likes:120},'TikTok','翡翠');assert.equal(i.metrics.views,null);assert.equal(i.rawMetrics.plays,'1.2K');assert.equal(i.metrics.likes,120);assert.equal(i.publishedAt,null);assert.equal(i.url,'https://www.tiktok.com/@jade/video/123');assert.equal(normalizeReach({desc:'翡翠',url:'https://evil.com'},'TikTok','翡翠'),null);const fb=normalizeReach({title:'翡翠店',url:'https://www.facebook.com/jade',likes:100},'Facebook','翡翠');assert.equal(fb,null);});
test('connection check discovers profiles but never performs search or chooses a profile',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-reach-'));try{const calls=[];const c=createReachCollector(dir,async(tool,args)=>{calls.push(args);return args[0]==='--version'?'Agent Reach 1.5.0':args[0]==='profile'?'  abc123 — connected v1.0.24':'Search help';});await c.check();assert.equal(c.status().settings.profile,'');assert.equal(c.status().connection.profiles.length,1);assert.equal(c.status().connection.verifiedSearch,false);assert.ok(calls.every(a=>a.includes('--help')||a[0]==='--version'||a[0]==='profile'||a[0]==='doctor'));assert.throws(()=>c.start(),/选择/);assert.equal(c.status().settings.enabled,false);}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('saved settings and observations survive restart without executing CLI',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-reach-'));try{let calls=0;let c=createReachCollector(dir,async()=>{calls++;return '';});c.save({profile:'',keywords:['翡翠訂製'],limit:5,intervalHours:12,enabled:false});c=createReachCollector(dir,async()=>{calls++;return '';});assert.equal(c.status().settings.keywords[0],'翡翠訂製');c.tick();assert.equal(calls,0);assert.equal(c.status().items.length,0);}finally{fs.rmSync(dir,{recursive:true,force:true});}});

test('parseReachProfiles reads OpenCLI 2.x JSON output and still accepts legacy text',()=>{
 const json=JSON.stringify({ok:true,data:{daemonRunning:true,daemonStale:false,profiles:[{contextId:'8ae9ywxk',default:false,connected:true,extensionVersion:'1.0.27'},{contextId:'5kjhjbpq',alias:'codex',default:false,connected:true},{contextId:'gone1234',connected:false},{contextId:'bad id;rm',connected:true}]}})+'\n';
 assert.deepEqual(parseReachProfiles(json).map(p=>p.id),['8ae9ywxk','5kjhjbpq']);
 assert.equal(parseReachProfiles(json)[1].label,'codex');
 assert.deepEqual(parseReachProfiles('{"ok":true,"data":{"daemonRunning":false,"profiles":[]}}'),[]);
 assert.deepEqual(parseReachProfiles('  abc123 — connected v1.0\n  def456 — not connected'),[{id:'abc123',label:'abc123'}]);
 assert.deepEqual(parseReachProfiles(''),[]);
});

test('safe diagnostics distinguish navigation refusal from absent Facebook cards',()=>{assert.match(reachCliError({stderr:'Navigation rejected. token=hidden'}),/拒绝OpenCLI导航/);assert.match(reachCliError({stderr:'No visible ad cards extracted; token=hidden'}),/可见广告卡片/);assert.equal(reachCliError({stderr:'Navigation rejected. token=hidden'}).includes('hidden'),false);});

test('pruneStaleAds removes only old non-manual Facebook ads and successful FB collection replaces stale/same-query ads',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-reach-prune-'));
 try{
  const oldDate=new Date(Date.now()-40*86400000).toISOString();
  const freshDate=new Date(Date.now()-2*86400000).toISOString();
  fs.writeFileSync(path.join(dir,'agent-reach.json'),JSON.stringify({
   settings:{profile:'p1',keywords:['翡翠'],viralKeywords:[],facebookQuery:'珠宝翡翠',facebookQueries:['珠宝翡翠'],platforms:['Facebook'],crossCategory:true,limit:5,intervalHours:6,enabled:false},
   items:[
    {id:'fb-ad-1',platform:'Facebook',contentType:'ad',adId:'1',title:'旧翡翠广告',url:'https://www.facebook.com/ads/library/?id=1',query:'珠宝翡翠',collectedAt:oldDate,provider:'Facebook广告资料库 / Agent-Reach'},
    {id:'fb-ad-2',platform:'Facebook',contentType:'ad',adId:'2',title:'同词近期广告',url:'https://www.facebook.com/ads/library/?id=2',query:'珠宝翡翠',collectedAt:freshDate,provider:'Facebook广告资料库 / Agent-Reach'},
    {id:'fb-ad-manual',platform:'Facebook',contentType:'ad',adId:'3',title:'手动导入广告',url:'https://www.facebook.com/ads/library/?id=3',query:'手工',collectedAt:oldDate,provider:'手动导入链接'},
    {id:'tk-1',platform:'TikTok',contentType:'video',title:'抖音旧视频',url:'https://www.tiktok.com/@a/video/1',collectedAt:oldDate,provider:'Agent-Reach / OpenCLI'}
   ],
   connection:{profiles:[{id:'p1',label:'p1'}]},
   errors:[],
   lastAttempt:null,
   updatedAt:oldDate
  }));
  const failRunner=async()=>{throw Error('boom');};
  const cFail=createReachCollector(dir,failRunner);
  assert.equal(cFail.status().staleAdCount,1);
  cFail.start();
  await new Promise(r=>setTimeout(r,30));
  assert.equal(cFail.status().items.length,4);

  const pruned=cFail.pruneStaleAds(14);
  assert.equal(pruned.removed,1);
  assert.equal(pruned.staleAdCount,0);
  assert.deepEqual(pruned.items.map(i=>i.id).sort(),['fb-ad-2','fb-ad-manual','tk-1']);

  fs.writeFileSync(path.join(dir,'agent-reach.json'),JSON.stringify({
   ...JSON.parse(fs.readFileSync(path.join(dir,'agent-reach.json'),'utf8')),
   lastAttempt:null,
   items:[
    {id:'fb-ad-1',platform:'Facebook',contentType:'ad',adId:'1',title:'旧翡翠广告',url:'https://www.facebook.com/ads/library/?id=1',query:'另一词',collectedAt:oldDate,provider:'Facebook广告资料库 / Agent-Reach'},
    {id:'fb-ad-2',platform:'Facebook',contentType:'ad',adId:'2',title:'同词近期广告',url:'https://www.facebook.com/ads/library/?id=2',query:'珠宝翡翠',collectedAt:freshDate,provider:'Facebook广告资料库 / Agent-Reach'},
    {id:'fb-ad-manual',platform:'Facebook',contentType:'ad',adId:'3',title:'手动导入广告',url:'https://www.facebook.com/ads/library/?id=3',query:'手工',collectedAt:oldDate,provider:'手动导入链接'},
    {id:'tk-1',platform:'TikTok',contentType:'video',title:'TikTok视频',url:'https://www.tiktok.com/@a/video/1',collectedAt:oldDate,provider:'Agent-Reach / OpenCLI'}
   ]
  }));
  const okCollector=createReachCollector(dir,async()=>JSON.stringify([{adId:'999999',text:'全新投流广告翡翠手镯',author:'新商家',status:'投放中',startedAt:'2026年12月2日',format:'视频'}]));
  okCollector.start();
  await new Promise(r=>setTimeout(r,50));
  const ids=okCollector.status().items.map(i=>i.id);
  assert.ok(ids.includes('fb-ad-999999'));
  assert.ok(ids.includes('fb-ad-manual'));
  assert.ok(ids.includes('tk-1'));
  assert.equal(ids.includes('fb-ad-1'),false);
  assert.equal(ids.includes('fb-ad-2'),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('parseReachSearchOutput unwraps OpenCLI 2.x envelopes, handles errors/noise, and preserves raw arrays',async()=>{
 assert.deepEqual(parseReachSearchOutput('{"ok":true,"data":[{"title":"翡翠吊坠"}]}'),[{title:'翡翠吊坠'}]);
 assert.deepEqual(parseReachSearchOutput('{"ok":true,"data":null}'),[]);
 assert.deepEqual(parseReachSearchOutput('[{"title":"原始数组"}]'),[{title:'原始数组'}]);
 assert.deepEqual(parseReachSearchOutput('notice banner\n{"ok":true,"data":[{"id":1}]}\nUpdate available'),[{id:1}]);
 assert.throws(()=>parseReachSearchOutput('{"ok":false,"error":{"message":"login required"}}'),/平台登录不可用/);
 assert.throws(()=>parseReachSearchOutput('{"ok":true,"data":{"not":"array"}}'),/搜索返回格式与当前适配器不匹配/);
 assert.throws(()=>parseReachSearchOutput('not json at all'),/搜索返回格式与当前适配器不匹配/);

 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-reach-envelope-'));
 try{
  fs.writeFileSync(path.join(dir,'agent-reach.json'),JSON.stringify({
   settings:{profile:'p1',keywords:['翡翠'],viralKeywords:[],facebookQuery:'珠宝翡翠',facebookQueries:['珠宝翡翠'],platforms:['YouTube'],crossCategory:true,limit:5,intervalHours:6,enabled:false},
   items:[],
   connection:{profiles:[{id:'p1',label:'p1'}]},
   errors:[],
   lastAttempt:null,
   updatedAt:null
  }));
  const collector=createReachCollector(dir,async()=>JSON.stringify({
   ok:true,
   data:[{title:'天然冰种翡翠手镯展示',url:'https://www.youtube.com/shorts/abcdefghijk',channel:'翠作测试',views:'1200'}]
  }));
  collector.start();
  await new Promise(r=>setTimeout(r,50));
  const st=collector.status();
  assert.equal(st.errors.length,0);
  assert.equal(st.items.length,1);
  assert.equal(st.items[0].platform,'YouTube');
  assert.equal(st.connection.youtubeResult.returned,1);
  assert.equal(st.connection.youtubeResult.matched,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
