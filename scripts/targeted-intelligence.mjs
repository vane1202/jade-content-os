import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
export const targetedSources=[
 {id:'domestic-media',group:'domestic',name:'国内媒体 · 定向网页检索',sites:['news.cn','people.com.cn','cctv.com','chinanews.com.cn','thepaper.cn','edehong.com'],intent:'翡翠 玉石 雕刻 加工 工序 选购 鉴别'},
 {id:'domestic-wechat',group:'domestic',name:'微信公众号 · 定向公开索引',sites:['mp.weixin.qq.com'],intent:'翡翠 手镯 定制 鉴别'},
 {id:'consumer-discussion',group:'discussion',name:'消费者讨论 · 定向公开检索',sites:['zhihu.com','reddit.com','dcard.tw','ptt.cc'],intent:'翡翠 jadeite 手镯 购买 顾虑 定制 纠纷 鉴别 售后 experience question'}
];
export async function searchTargetedWeb(query){
 const entry=path.join(os.homedir(),'.agent-reach','tools','npm','node_modules','mcporter','dist','cli.js');
 if(!fs.existsSync(entry))throw Error('未配置公开搜索后端');
 const {stdout}=await run(process.execPath,[entry,'call','exa.web_search_exa','query='+query,'numResults=8','--output','json'],{timeout:45000,maxBuffer:1500000,windowsHide:true});
 return JSON.parse(stdout);
}
export function normalizeTargeted(items,source,now=Date.now()){
 return items.filter(i=>{const host=new URL(i.url).hostname;const stamp=Date.parse(i.publishedAt);return source.sites.some(s=>host===s||host.endsWith('.'+s))&&(!Number.isFinite(stamp)||stamp<=now+300000)&&(source.group!=='domestic'||!Number.isFinite(stamp)||stamp>=now-30*86400000);}).map(i=>({...i,type:source.group==='discussion'?'discussion':'web',sourceGroup:source.group,targetedSource:source.id,searchRegions:source.group==='domestic'?['CN']:i.searchRegions,referencePeriod:source.group==='domestic'?(Number.isFinite(Date.parse(i.publishedAt))?'近30日参考':'日期待核实 · 历史参考'):'讨论参考（非近期热榜）',verification:(source.id==='domestic-wechat'?'公众号公开索引，非订阅或全文采集。':'公开搜索摘要，未读取完整正文或评论。')+' '+(source.group==='discussion'?'用户陈述未经核实，不代表普遍趋势。':'作为参考，不计入近期新闻。')}));
}
export function createTargetedIntelligence(dir,parse,search=searchTargetedWeb){
 const file=path.join(dir,'inspiration-targeted-cache.json');let cache={};try{cache=JSON.parse(fs.readFileSync(file,'utf8'));}catch{}
 const enabled=(s,c)=>c.webEnabled&&(s.group!=='domestic'||c.domesticEnabled!==false&&c.regions.includes('CN'));
 const key=c=>JSON.stringify([c.keywords,c.exclude,c.languages,c.regions]);
 const cached=c=>targetedSources.filter(s=>enabled(s,c)&&cache[s.id]?.key===key(c)).flatMap(s=>cache[s.id].items||[]);
 return {cached,async feed(c,force=false){const results=[];
  for(const source of targetedSources){
   if(!enabled(source,c)){results.push({items:[],source:{name:source.name,group:source.group,status:'已关闭或未选择对应检索范围',count:0}});continue;}
   let old=cache[source.id];
   if(force||old?.key!==key(c)||Date.now()-Date.parse(old.attemptedAt||0)>=3600000){
    const prior=old?.key===key(c)?old.items||[]:[];
    try{const words=c.keywords.slice(0,12).map(k=>'"'+k.replaceAll('"','')+'"').join(' OR ');const query='('+words+') ('+source.sites.map(s=>'site:'+s).join(' OR ')+') '+source.intent+(source.group==='domestic'?' 最近30天':'');const items=normalizeTargeted(parse(await search(query),c),source);old={key:key(c),items,attemptedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),status:items.length?'已连接':'已连接，本次无匹配结果'};}
    catch(e){old={key:key(c),items:prior,attemptedAt:new Date().toISOString(),updatedAt:old?.key===key(c)?old.updatedAt:null,status:(/额度|quota|rate.limit/i.test(e.message)?'搜索额度受限':'定向搜索暂不可用')+(prior.length?'，保留上次结果':'，未取得结果')};}
    cache[source.id]=old;
   }
   const items=normalizeTargeted(old.items||[],source);results.push({items,source:{name:source.name,group:source.group,status:old.status,count:items.length,updatedAt:old.updatedAt}});
  }
  fs.writeFileSync(file+'.tmp',JSON.stringify(cache));fs.renameSync(file+'.tmp',file);return {items:results.flatMap(r=>r.items),sources:results.map(r=>r.source)};
 }};
}
