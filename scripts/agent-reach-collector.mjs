import {videoCoverUrl} from '../src/video-cover.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {mergeSocial} from '../src/social-data.js';
import {normalizeFacebookAd,facebookAdsUrl,isFacebookAdStale} from '../src/facebook-ads.js';

const exec=promisify(execFile);
const user=os.homedir();
const reach=path.join(user,'.agent-reach-venv','Scripts','agent-reach.exe');
const opencli=path.join(user,'.agent-reach','tools','npm','node_modules','@jackwener','opencli','dist','src','main.js');

export const REACH_PLATFORMS=['TikTok','Facebook','YouTube','Douyin','Xiaohongshu'];

const defaults={
 profile:'',
 keywords:['翡翠','翡翠訂製','翡翠加工'],
 viralKeywords:['高客单 定制 口播','首饰 礼赠 避坑','手工 工艺 故事'],
 facebookQuery:'珠宝翡翠',
 facebookQueries:['珠宝翡翠','珠宝首饰 定制','礼物 定制'],
 platforms:['TikTok','Facebook','YouTube','Douyin','Xiaohongshu'],
 crossCategory:true,
 limit:10,
 intervalHours:6,
 enabled:false
};

export function validateReachConfig(d){
 const profile=String(d.profile||'');if(profile&&!/^[\w-]{1,80}$/.test(profile))throw Error('浏览器配置格式不正确');
 if(!Array.isArray(d.keywords)||!d.keywords.length||d.keywords.length>3||d.keywords.some(k=>typeof k!=='string'||!k.trim()||k.length>50))throw Error('请填写1至3个翡翠关键词，每个最多50字');
 const limit=Number(d.limit),intervalHours=Number(d.intervalHours);
 if(!Number.isInteger(limit)||limit<1||limit>20||![6,12,24].includes(intervalHours))throw Error('采集数量或间隔不正确');
 if(d.enabled&&!profile)throw Error('选择浏览器配置后才能启用定时采集');
 const rawFbList=Array.isArray(d.facebookQueries)?d.facebookQueries:[String(d.facebookQuery||'珠宝翡翠').trim()];
 const facebookQueries=rawFbList.map(k=>String(k||'').trim()).filter(Boolean);
 if(!facebookQueries.length||facebookQueries.length>4||facebookQueries.some(k=>k.length>50))throw Error('请填写1至4个广告资料库关键词，每个最多50字');
 const facebookQuery=String(d.facebookQuery||facebookQueries[0]||'珠宝翡翠').trim();
 if(!facebookQuery||facebookQuery.length>50)throw Error('广告资料库关键词最多50字');
 const viralKeywords=d.viralKeywords===undefined?[...defaults.viralKeywords]:(Array.isArray(d.viralKeywords)?d.viralKeywords:[]).map(k=>String(k||'').trim()).filter(Boolean);
 if(viralKeywords.length>6||viralKeywords.some(k=>k.length>50))throw Error('跨品类爆款关键词最多6个，每个最多50字');
 const platforms=d.platforms===undefined?[...defaults.platforms]:(Array.isArray(d.platforms)?d.platforms:[]).filter(p=>REACH_PLATFORMS.includes(p));
 if(!platforms.length)throw Error('请至少选择一个采集平台');
 const crossCategory=d.crossCategory===undefined?defaults.crossCategory:(d.crossCategory===true||d.crossCategory==='on'||d.crossCategory==='true');
 return {profile,keywords:d.keywords.map(k=>k.trim()),viralKeywords,facebookQuery,facebookQueries:[...new Set(facebookQueries)],platforms:[...new Set(platforms)],crossCategory,limit,intervalHours,enabled:!!d.enabled};
}

export function parseReachProfiles(output){
 const text=String(output||'');
 // OpenCLI 2.x prints a JSON envelope: {"ok":true,"data":{"profiles":[{"contextId","alias","connected"}]}}
 const jsonStart=text.indexOf('{');
 if(jsonStart>=0){
  try{
   const parsed=JSON.parse(text.slice(jsonStart,text.lastIndexOf('}')+1));
   const list=parsed?.data?.profiles??parsed?.profiles;
   if(Array.isArray(list)){
    return list.filter(p=>p&&p.connected!==false&&typeof p.contextId==='string'&&/^[\w-]{1,80}$/.test(p.contextId))
     .map(p=>({id:p.contextId,label:typeof p.alias==='string'&&p.alias?p.alias:p.contextId,extensionVersion:typeof p.extensionVersion==='string'?p.extensionVersion:undefined}));
   }
  }catch{}
 }
 // Legacy 1.x text format: "  abc123 — connected v1.0".
 return [...text.matchAll(/^\s*(?:[•·]\s*)?([\w-]+)\s*(?:—|:)\s*connected\b/gm)].map(m=>({id:m[1],label:m[1]}));
}

export function parseReachSearchOutput(output){
 const text=String(output||'').trim();
 if(!text)throw Error('搜索返回格式与当前适配器不匹配');
 let parsed;
 try{
  parsed=JSON.parse(text);
 }catch{
  const objIdx=text.indexOf('{'),arrIdx=text.indexOf('[');
  const start=objIdx===-1?arrIdx:arrIdx===-1?objIdx:Math.min(objIdx,arrIdx);
  const end=start===objIdx?text.lastIndexOf('}'):text.lastIndexOf(']');
  if(start<0||end<start)throw Error('搜索返回格式与当前适配器不匹配');
  try{parsed=JSON.parse(text.slice(start,end+1));}catch{throw Error('搜索返回格式与当前适配器不匹配');}
 }
 if(Array.isArray(parsed))return parsed;
 if(parsed&&typeof parsed==='object'){
  if(parsed.ok===false)throw Error(reachCliError({message:String(parsed.error?.message||''),stderr:JSON.stringify(parsed.error||{})}));
  if(parsed.ok===true){
   if(Array.isArray(parsed.data))return parsed.data;
   if(parsed.data===null||parsed.data===undefined)return [];
  }
 }
 throw Error('搜索返回格式与当前适配器不匹配');
}
const metric=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&/^\d[\d,]*$/.test(v.trim())?Number(v.replaceAll(',','')):null;

export function normalizeReach(r,platform,query,now=Date.now(),options={}){
 const allowCross=!!options.crossCategory;
 const isJade=s=>/翡翠|jadeite|feicui|缅甸玉|緬甸玉|玉[镯鐲石雕]/i.test(s);
 const isNoise=s=>/翡翠水[庫库]|翡翠[骑騎]士|飲料|饮料/.test(s);

 if(platform==='Facebook')return normalizeFacebookAd(r,query,now,{crossCategory:allowCross});

 if(platform==='YouTube'){
  const title=String(r.title||'').slice(0,1000);
  if(isNoise(title))return null;
  if(!allowCross&&!isJade(title))return null;
  if(allowCross&&title.trim().length<3)return null;
  let url,isWatch=false;
  try{
   url=new URL(r.url);
   if(url.protocol!=='https:'||!['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname))return null;
   if(/^\/shorts\/[\w-]{11}\/?$/.test(url.pathname)){url.hostname='www.youtube.com';url.search='';url.hash='';}
   else if(allowCross&&options.allowWatch&&url.pathname==='/watch'&&/^[\w-]{11}$/.test(url.searchParams.get('v')||'')){isWatch=true;const vid=url.searchParams.get('v');url.hostname='www.youtube.com';url.search='?v='+vid;url.hash='';}
   else return null;
  }catch{return null;}
  const scope=isJade(title)?'jade':'cross_viral';
  return {id:'reach-'+createHash('sha256').update(platform+'|'+url.href).digest('hex').slice(0,24),platform,title,thumbnailUrl:videoCoverUrl({...r,platform,url:url.href,contentType:isWatch?'video':'shorts'}),url:url.href,author:String(r.channel||r.author||'作者未返回').slice(0,150),publishedAt:null,collectedAt:new Date(now).toISOString(),metrics:{views:metric(r.views),likes:metric(r.likes),comments:metric(r.comments),shares:null},rawMetrics:{views:String(r.views??'未返回').slice(0,80)},publishedLabel:String(r.published||'').slice(0,80),contentType:isWatch?'video':'shorts',scope,query,provider:'Agent-Reach / OpenCLI',region:'实际地区待核验',angle:scope==='jade'?'YouTube Shorts搜索样本；先打开来源核实镜头与动作，不作为全平台热门排名。发布时间原文仅供参考，不推算发布日期。':'跨品类爆款视频参考：重点拆解前3秒钩子、节奏与留存设计；不照搬原视频商品事实。'};
 }

 if(platform==='Douyin'){
  const title=String(r.desc||r.title||r.text||'').slice(0,1000);
  if(isNoise(title)||title.trim().length<2)return null;
  if(!allowCross&&!isJade(title))return null;
  let url;
  try{
   url=new URL(r.url);
   if(url.protocol!=='https:'||!(url.hostname==='douyin.com'||url.hostname.endsWith('.douyin.com')))return null;
   url.hash='';
  }catch{return null;}
  const scope=isJade(title)?'jade':'cross_viral';
  const metrics={views:metric(r.plays??r.views),likes:metric(r.likes),comments:metric(r.comments),shares:metric(r.shares)};
  const rawMetrics=Object.fromEntries(['plays','likes','comments','shares'].map(k=>[k,String(r[k]??'未返回').slice(0,40)]));
  return {id:'reach-'+createHash('sha256').update(platform+'|'+url.href).digest('hex').slice(0,24),platform,title,thumbnailUrl:videoCoverUrl({...r,platform}),url:url.href,author:String(r.author||'作者未返回').slice(0,150),publishedAt:null,collectedAt:new Date(now).toISOString(),metrics,rawMetrics,contentType:'video',scope,query,provider:'Agent-Reach / OpenCLI',region:'中国大陆样本；跨市场表达需改写',angle:scope==='jade'?'抖音视频样本：可拆解钩子、景别节奏与问题切入；台湾/海外表达需按目标受众改写。':'跨品类爆款视频参考：拆解口播开场、情绪节奏与互动设计；严禁照搬原行业承诺。'};
 }

 if(platform==='Xiaohongshu'){
  const title=String(r.title||r.desc||r.text||'').slice(0,1000);
  if(isNoise(title)||title.trim().length<2)return null;
  if(!allowCross&&!isJade(title))return null;
  let url;
  try{
   url=new URL(r.url);
   const host=url.hostname;
   if(url.protocol!=='https:'||!(host==='xiaohongshu.com'||host.endsWith('.xiaohongshu.com')||host==='xhslink.com'||host.endsWith('.xhslink.com')))return null;
   url.hash='';
  }catch{return null;}
  const scope=isJade(title)?'jade':'cross_viral';
  const metrics={views:null,likes:metric(r.likes),comments:metric(r.comments),shares:metric(r.shares)};
  const rawMetrics={likes:String(r.likes??'未返回').slice(0,40),...(r.published_at?{published_at:String(r.published_at).slice(0,60)}:{})};
  return {id:'reach-'+createHash('sha256').update(platform+'|'+url.href).digest('hex').slice(0,24),platform,title,thumbnailUrl:videoCoverUrl({...r,platform}),url:url.href,author:String(r.author||'作者未返回').slice(0,150),publishedAt:null,collectedAt:new Date(now).toISOString(),metrics,rawMetrics,publishedLabel:String(r.published_at||'').slice(0,60),contentType:'video',scope,query,provider:'Agent-Reach / OpenCLI',region:'小红书高赞样本；跨市场表达需改写',angle:scope==='jade'?'小红书高赞视频样本：重点观察封面标题痛点与口播信任结构。':'跨品类小红书高赞样本：借鉴标题钩子、痛点拆解与真实感表达；严禁照搬原商品信息。'};
 }

 // TikTok or legacy fallback
 const title=String(r.desc||r.text||r.title||'').slice(0,1000);
 if(isNoise(title))return null;
 if(!allowCross&&!/翡翠|jadeite/i.test(title))return null;
 if(allowCross&&title.trim().length<3)return null;
 let url;try{url=new URL(r.url);const domain=platform==='TikTok'?'tiktok.com':'facebook.com';if(url.protocol!=='https:'||!(url.hostname===domain||url.hostname.endsWith('.'+domain)))return null;}catch{return null;}
 if(platform==='TikTok'&&!/\/@[^/]+\/video\/\d+/.test(url.pathname))return null;
 const video=platform==='TikTok'||/\/(reel|reels|videos)\//.test(url.pathname)||url.pathname==='/watch/';
 const v=url.searchParams.get('v');url.search='';url.hash='';if(url.pathname==='/watch/'&&v)url.searchParams.set('v',v);
 const metrics={views:platform==='TikTok'?metric(r.plays):null,likes:platform==='TikTok'?metric(r.likes):null,comments:platform==='TikTok'?metric(r.comments):null,shares:platform==='TikTok'?metric(r.shares):null};
 const scope=isJade(title)?'jade':'cross_viral';
 return {id:'reach-'+createHash('sha256').update(platform+'|'+url.href).digest('hex').slice(0,24),platform,title,thumbnailUrl:videoCoverUrl({...r,platform}),url:url.href,author:String(r.author||'作者未返回').slice(0,150),publishedAt:null,collectedAt:new Date(now).toISOString(),metrics,rawMetrics:platform==='TikTok'?Object.fromEntries(['plays','likes','comments','shares'].map(k=>[k,String(r[k]??'未返回').slice(0,40)])):{},contentType:video?'video':'search',scope,query,provider:'Agent-Reach / OpenCLI',region:'台湾相关性待核验',angle:scope==='jade'?'搜索线索：先打开来源核验内容，再结合已登记的看料、加工或成品实拍策划。发布时间未返回，不能归入今日热门。':'跨品类爆款视频参考：借鉴前3秒吸引力、视觉节奏与叙事转折，再替换为翠作真实内容。'};
}

export function reachCliError(e){const diagnostic=String(e.stderr||'')+'\n'+String(e.stdout||'')+'\n'+String(e.message||'');if(/Unexpected end of JSON input|Failed to execute 'json' on 'Response'/i.test(diagnostic))return '平台返回空白或不完整的数据，搜索适配器无法解析；请核对选定浏览器的平台登录和验证提示，已有样本保留';if(/Creating browser windows from extensions is not supported/i.test(diagnostic))return '所选浏览器不支持OpenCLI创建搜索窗口；请在设置中选择已连接的系统Chrome后重试';if(/Navigation rejected/i.test(diagnostic))return '所选浏览器拒绝OpenCLI导航；可改用已连接的系统Chrome后重试，本次未读取到新结果';if(/No visible ad cards extracted/i.test(diagnostic))return 'Facebook广告资料库未提取到可见广告卡片，请在选定浏览器打开资料库确认页面已加载；可能为加载延迟或页面结构不匹配';if(/Open Facebook Ads Library in the selected browser first/i.test(diagnostic))return 'Facebook广告资料库显示登录或验证页面，请在选定浏览器手动确认';if(e.code==='ENOENT')return 'Agent-Reach或OpenCLI未找到，请检查本机安装';if(/daemon.*not running|daemon.*unreachable|ECONNREFUSED/i.test(diagnostic))return 'OpenCLI后台服务未连接，请点击检查Agent-Reach连接恢复';if(/extension.*(not connected|disconnected)|no.*connected.*profile|profile.*not connected|browser bridge.*not connected/i.test(diagnostic))return '浏览器扩展未连接，请打开已安装OpenCLI扩展的Chrome并检查连接';if(/captcha|challenge|verification required/i.test(diagnostic))return '平台显示验证提示，请在选定浏览器中手动处理后重试';if(/login required|not logged in|unauthorized|sign in/i.test(diagnostic))return '选定浏览器中的平台登录不可用，请打开平台核对登录';return e.killed?'读取超时，已停止本次搜索':'命令未完成，请检查浏览器扩展连接、平台登录状态或验证提示';}

export async function runReachCli(tool,args){
 const executable=tool==='reach'?reach:process.execPath;
 const argv=tool==='reach'?args:[opencli,...args];
 try{const r=await exec(executable,argv,{windowsHide:true,timeout:90000,maxBuffer:3*1024*1024,encoding:'utf8'});return r.stdout;}catch(e){
  throw Error(reachCliError(e));
 }
}

export function createReachCollector(dir,runner=runReachCli){
 const file=path.join(dir,'agent-reach.json');
 const initial=()=>({settings:{...defaults},items:[],connection:{profiles:[],checkedAt:null,installed:null,version:null},errors:[],lastAttempt:null,updatedAt:null});
 const read=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):initial();
 const write=s=>{fs.writeFileSync(file+'.tmp',JSON.stringify(s,null,2));fs.renameSync(file+'.tmp',file);};
 let busy=false,checking=false,progress=null;
 const mergedSettings=raw=>({...defaults,...(raw||{}),platforms:Array.isArray(raw?.platforms)&&raw.platforms.length?raw.platforms:[...defaults.platforms],viralKeywords:Array.isArray(raw?.viralKeywords)?raw.viralKeywords:[...defaults.viralKeywords],facebookQueries:Array.isArray(raw?.facebookQueries)&&raw.facebookQueries.length?raw.facebookQueries:[raw?.facebookQuery||defaults.facebookQuery]});
 const isManualImport=i=>i?.provider==='手动导入链接';
 const isFbAd=i=>i?.platform==='Facebook'&&(i?.contentType==='ad'||!!i?.adId);
 const status=()=>{const s=read(),cfg=mergedSettings(s.settings),visibleItems=(s.items||[]).filter(i=>i.platform!=='Facebook'||i.contentType==='ad');return {...s,settings:cfg,facebookSourceUrl:facebookAdsUrl(cfg.facebookQuery||'珠宝翡翠'),items:visibleItems,staleAdCount:visibleItems.filter(i=>isFbAd(i)&&!isManualImport(i)&&isFacebookAdStale(i)).length,local:true,busy,checking,progress,configured:!!cfg.profile,nextRunAt:cfg.enabled&&s.lastAttempt?new Date(Date.parse(s.lastAttempt)+cfg.intervalHours*3600000).toISOString():null};};

 async function check(){
  if(busy)throw Error('采集进行中，请结束后检查连接');
  if(checking)return status();
  checking=true;
  try{
   let recoveryError='';try{await runner('cli',['doctor']);}catch(e){recoveryError=e.message;}
   const results=await Promise.allSettled([
    runner('reach',['--version']),
    runner('cli',['profile','list']),
    runner('cli',['tiktok','search','--help']),
    runner('cli',['jade-facebook','ads-library','--help']),
    runner('cli',['youtube','search','--help']),
    runner('cli',['douyin','search','--help']),
    runner('cli',['xiaohongshu','search','--help'])
   ]);
   const s=read(),[version,profiles,tk,fb,yt,dy,xhs]=results;
   s.connection={
    ...(s.connection||{}),
    checkedAt:new Date().toISOString(),
    installed:version.status==='fulfilled',
    version:version.status==='fulfilled'?version.value.trim().slice(0,80):null,
    profiles:profiles.status==='fulfilled'?parseReachProfiles(profiles.value):[],
    tiktokAdapter:tk.status==='fulfilled',
    facebookAdapter:fb.status==='fulfilled',
    youtubeAdapter:yt.status==='fulfilled',
    douyinAdapter:dy.status==='fulfilled',
    xiaohongshuAdapter:xhs.status==='fulfilled',
    verifiedSearch:false
   };
   s.connection.message=s.connection.profiles.length?'已发现浏览器连接；平台登录和实际搜索尚待验证':recoveryError||'后台检查完成，但扩展尚未连接。请打开已安装OpenCLI扩展的Chrome，再检查连接';
   s.connection.selectedConnected=!!s.settings.profile&&s.connection.profiles.some(p=>p.id===s.settings.profile);
   write(s);
   return status();
  }finally{checking=false;}
 }

 async function collect(){
  if(busy)throw Error('本轮正在搜索，请稍后更新状态');
  const s=read(),c=mergedSettings(s.settings);
  if(!c.profile)throw Error('请先选择浏览器配置');
  if(!s.connection.profiles.some(p=>p.id===c.profile))throw Error('选定浏览器配置未连接，请先检查连接');
  if(s.lastAttempt&&Date.now()-Date.parse(s.lastAttempt)<60000)throw Error('请至少间隔一分钟再采集');
  const videoQueries=[...new Set([...c.keywords,...(c.crossCategory?c.viralKeywords:[])])];
  const fbQueries=c.crossCategory?c.facebookQueries:[c.facebookQuery];
  const plan=c.platforms.map(platform=>[platform,platform==='Facebook'?fbQueries:videoQueries]);
  const total=plan.reduce((sum,[,qs])=>sum+qs.length,0);
  busy=true;s.lastAttempt=new Date().toISOString();s.errors=[];progress={platform:null,keyword:null,completed:0,total,matched:0,startedAt:s.lastAttempt};write(s);
  try{
   for(const [platform,queries] of plan)for(const keyword of queries){
    progress.platform=platform;progress.keyword=keyword;
    try{
     const cmd=platform==='Facebook'?['jade-facebook','ads-library',keyword]:platform==='YouTube'?['youtube','search',keyword,'--type','shorts']:platform==='Douyin'?['douyin','search',keyword]:platform==='Xiaohongshu'?['xiaohongshu','search',keyword,'--sort','most-liked','--note-type','video']:['tiktok','search',keyword];
     const output=await runner('cli',['--profile',c.profile,...cmd,'--limit',String(c.limit),'-f','json','--window','background']);
     const data=parseReachSearchOutput(output);
     const items=data.map(r=>normalizeReach(r,platform,keyword,Date.now(),{crossCategory:c.crossCategory})).filter(Boolean);
     if(platform==='Facebook'&&items.length>0){
      const nowMs=Date.now();
      s.items=(s.items||[]).filter(old=>!(isFbAd(old)&&!isManualImport(old)&&(old.query===keyword||isFacebookAdStale(old,nowMs,14))));
     }
     s.items=mergeSocial(s.items,items);s.updatedAt=new Date().toISOString();
     progress.completed++;progress.matched+=items.length;
     if(items.length)s.connection.verifiedSearch=true;
     const resKey=platform==='TikTok'?'tiktokResult':platform==='YouTube'?'youtubeResult':platform==='Douyin'?'douyinResult':platform==='Xiaohongshu'?'xiaohongshuResult':'facebookResult';
     s.connection[resKey]={returned:data.length,matched:items.length,checkedAt:s.updatedAt};
     write(s);
    }catch(e){s.errors.push(platform+' / '+keyword+'：'+e.message);s.lastErrorAt=new Date().toISOString();write(s);break;}
    await new Promise(resolve=>setTimeout(resolve,2000));
   }
  }finally{busy=false;}
 }

 function start(){
  if(busy)throw Error('正在采集，请稍后');
  const s=read();
  if(!s.settings.profile)throw Error('请先选择浏览器配置');
  if(!s.connection.profiles.some(p=>p.id===s.settings.profile))throw Error('请先检查浏览器连接');
  if(s.lastAttempt&&Date.now()-Date.parse(s.lastAttempt)<60000)throw Error('请至少间隔一分钟再采集');
  void collect().catch(e=>{const cur=read();cur.errors=[e.message];write(cur);});
  return status();
 }

 function addImportedItem(item){
  if(!item||!item.url||!item.platform)throw Error('导入样本缺少必要字段');
  const s=read();
  s.items=mergeSocial(s.items||[],[item]);
  s.updatedAt=new Date().toISOString();
  write(s);
  return item;
 }

 function pruneStaleAds(maxDays=14){
  const days=Math.max(1,Math.min(365,Number(maxDays)||14));
  const s=read(),before=(s.items||[]).length,nowMs=Date.now();
  s.items=(s.items||[]).filter(i=>!(isFbAd(i)&&!isManualImport(i)&&isFacebookAdStale(i,nowMs,days)));
  const removed=before-s.items.length;
  if(removed>0)write(s);
  return {...status(),removed};
 }

 return {
  status,
  check,
  start,
  addImportedItem,
  pruneStaleAds,
  save(d){
   if(busy)throw Error('采集进行中，请结束后更改设置');
   const s=read(),c=validateReachConfig(d);
   if(c.profile&&!s.connection.profiles.some(p=>p.id===c.profile)&&(c.profile!==s.settings.profile||c.enabled))throw Error('请先检查连接，并选择发现的浏览器配置');
   s.settings=c;write(s);return status();
  },
  tick(){
   const s=read();
   if(s.settings.enabled&&!busy&&(!s.lastAttempt||Date.now()-Date.parse(s.lastAttempt)>=s.settings.intervalHours*3600000))start();
  }
 };
}
