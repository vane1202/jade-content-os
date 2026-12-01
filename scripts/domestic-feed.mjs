import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {isRelevant,parseNews,angleFor,localDay} from '../src/news-feed.js';

// Endpoint discovery: newsnext/newsnow (MIT). Independent adapters; no hosted API dependency.
export const domesticSources=[
 {id:'media',name:'国内媒体 · 公开新闻索引',kind:'index',sites:['people.com.cn','news.cn','cctv.com','chinanews.com.cn']},
 {id:'wechat',name:'微信公众号 · 公开新闻索引',kind:'index',sites:['mp.weixin.qq.com']},
 {id:'thepaper',name:'澎湃新闻 · 热榜',url:'https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar'},
 {id:'bilibili',name:'哔哩哔哩 · 热搜线索',url:'https://s.search.bilibili.com/main/hotword?limit=30'},
 {id:'douyin',name:'抖音 · 热搜线索',url:'https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383&channel=channel_pc_web&detail_list=1'}
];
export function normalizeDomestic(source,data,c,now=Date.now()){
 let rows;
 if(source.kind==='index') rows=parseNews(data,now,c).map(i=>({...i,type:source.id==='wechat'?'web':'news',verification:'公开新闻索引摘要；不代表全文抓取或公众号订阅，原文待核实'}));
 else {
  const raw=source.id==='thepaper'?data?.data?.hotNews:source.id==='bilibili'?data?.list:data?.data?.word_list;
  if(!Array.isArray(raw))throw Error('来源返回结构异常');
  rows=raw.map(r=>{
   const title=String(r.name||r.show_name||r.word||'');
   const id=String(r.contId||r.sentence_id||'');
   const url=source.id==='thepaper'?(/^\d+$/.test(id)?'https://www.thepaper.cn/newsDetail_forward_'+id:''):source.id==='douyin'?(/^\d+$/.test(id)?'https://www.douyin.com/hot/'+id:''):'https://search.bilibili.com/all?keyword='+encodeURIComponent(r.keyword||title);
   const stamp=source.id==='thepaper'?Number(r.pubTimeLong):NaN;
   const dated=Number.isFinite(stamp)&&stamp>0&&stamp<=now+300000;
   return {title,url,type:'web',publisher:source.name,summary:'',publishedAt:dated?new Date(stamp).toISOString():null,date:dated?localDay(stamp):null,verification:'热榜标题线索；热度不等于播放量，尚未查看正文或视频'};
  });
 }
 return rows.filter(i=>i.url&&isRelevant(i.title+' '+i.summary,c)&&c.languages.includes(i.language||'zh-Hans')).map(i=>({...i,id:'signal-domestic-'+createHash('sha256').update(i.url).digest('hex').slice(0,24),sourceGroup:'domestic',domesticSource:source.id,language:i.language||'zh-Hans',region:'未知',regionBasis:'国内来源不代表事件实际发生地区',searchRegions:['CN'],collectedAt:new Date(now).toISOString(),angle:angleFor(i.title)}));
}
export function createDomesticFeed(dir,fetcher=fetch){
 const file=path.join(dir,'inspiration-domestic-cache.json');let cache={};try{cache=JSON.parse(fs.readFileSync(file,'utf8'));}catch{}
 const selected=c=>c.domesticEnabled!==false&&c.regions.includes('CN');
 return {cached:(c)=>selected(c)?Object.entries(cache).filter(([id])=>['bilibili','douyin'].includes(id)).flatMap(([,s])=>(s.items||[]).filter(i=>isRelevant(i.title+' '+i.summary,c)&&c.languages.includes(i.language))):[],async feed(c,force=false){
  if(!selected(c))return {items:[],sources:[{name:'国内来源',group:'domestic',status:'已关闭或未选择中国大陆',count:0}]};
  const key=JSON.stringify([c.keywords,c.exclude,c.languages]);
  const results=await Promise.all(domesticSources.map(async source=>{
   if(source.kind==='index'||source.id==='thepaper')return {items:[],source:{name:source.name,group:'domestic',status:'常规新闻采集已停用，使用定向网页检索',count:0}};
   let old=cache[source.id];const fresh=old?.key===key&&Date.now()-Date.parse(old.attemptedAt)<3600000;
   if(!fresh||force){try{
    const q='('+c.keywords.slice(0,12).map(k=>'"'+k.replaceAll('"','')+'"').join(' OR ')+') ('+(source.sites||[]).map(s=>'site:'+s).join(' OR ')+') when:7d';
    const url=source.url||'https://news.google.com/rss/search?hl=zh-CN&gl=CN&ceid=CN:zh-Hans&q='+encodeURIComponent(q);
    const response=await fetcher(url,{signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('HTTP '+response.status);
    const text=await response.text();if(text.length>3000000)throw Error('响应过大');
    if(source.kind==='index'&&!/<rss[\s>]/i.test(text))throw Error('未返回RSS');
    const items=normalizeDomestic(source,source.kind==='index'?text:JSON.parse(text),c);
    old={key,items,attemptedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),status:items.length?'已连接':'已连接，本次无翡翠相关结果'};
   }catch{old={...(old?.key===key?old:{}),key,attemptedAt:new Date().toISOString(),status:'暂不可用'+(old?.key===key&&old?.items?.length?'，保留上次结果':'，未取得结果')};}cache[source.id]=old;}
   return {items:old.items||[],source:{name:source.name,group:'domestic',status:old.status,count:old.items?.length||0,updatedAt:old.updatedAt}};
  }));
  fs.writeFileSync(file+'.tmp',JSON.stringify(cache));fs.renameSync(file+'.tmp',file);
  return {items:results.flatMap(r=>r.items),sources:results.map(r=>r.source)};
 }};
}
