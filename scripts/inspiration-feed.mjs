import {creativeLeadKind,inferSignalChannel} from '../src/creative-leads.js';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {createHash} from 'node:crypto';
import {newsFeed,signalConfig,defaultSignalConfig,isRelevant,mergeSignals,angleFor} from '../src/news-feed.js';
import {createDomesticFeed} from './domestic-feed.mjs';
import {createTargetedIntelligence} from './targeted-intelligence.mjs';
const run=promisify(execFile);
const TRUSTED_INTEL_DOMAINS=['news.cn','people.com.cn','cctv.com','chinanews.com.cn','thepaper.cn','edehong.com','mp.weixin.qq.com','zhihu.com','reddit.com','dcard.tw','ptt.cc','mobile01.com','xiaohongshu.com','bilibili.com','youtube.com','tiktok.com','gia.edu','ngtc.com.cn','example.org','example.test'];
const LOW_VALUE_HOME_TITLE_RE=/翡翠[订訂][制製]\s*[｜|—:\-]|翡翠[订訂]購|官网|官方[网網]站|品牌故事|About\s*[-–|]|工厂店|工廠店|私人订制_|专业定制\|.*定制|度身[镶鑲]嵌|专属[订訂]制|客製化訂做|全手工各類翡翠/i;
const SIGNAL_SPAM_TITLE_RE=/@DOU\+|代运营|代營運|跑粉|直播投流|免费送|免費送|准时开播|準時開播/i;

export function cleanExcerpt(raw,max=600){
 if(!raw)return '';
 const cleaned=String(raw).replace(/\s*\.\.\.\s*/g,' ').replace(/\s+/g,' ').trim();
 return cleaned.length>max?cleaned.slice(0,max-1)+'…':cleaned;
}
export function isLowValueHomepage(title,url,summary=''){
 if(SIGNAL_SPAM_TITLE_RE.test(title))return true;
 let u;try{u=new URL(url);}catch{return false;}
 const host=u.hostname.toLowerCase();
 if(TRUSTED_INTEL_DOMAINS.some(d=>host===d||host.endsWith('.'+d)))return false;
 const p=u.pathname.replace(/\/+$/,'')||'/';
 const shallowPath=['/','/about','/about-us','/brand','/brand-story','/contact','/custom','/index.html'].includes(p.toLowerCase())||p.split('/').filter(Boolean).length<=1;
 if(LOW_VALUE_HOME_TITLE_RE.test(title)&&shallowPath)return true;
 if(p==='/'&&!summary.trim()&&/定制|訂製|珠[宝寶]|翡翠/.test(title)&&title.length<=45)return true;
 return false;
}
function enrichSignal(item){
 if(!item)return item;
 const summary=cleanExcerpt(item.summary||'',600);
 return {...item,summary,suggestedChannel:inferSignalChannel({...item,summary})};
}
export function parseWebResult(result,config){
 if(result?._meta?.['ai.exa/rateLimited'])throw Error('Exa免费搜索额度受限；请等待额度恢复或配置自己的搜索服务');
 const text=(result.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n');
 if(/rate limit|quota exceeded/i.test(text))throw Error('Exa搜索额度受限');
 const items=[];
 for(const part of text.split(/(?=^Title:)/m)){
  const title=part.match(/^Title:\s*(.+)/m)?.[1]?.trim(),url=part.match(/^URL:\s*(https:\/\/\S+)/m)?.[1]?.trim();
  if(!title||!url||!isRelevant(part,config))continue;
  const raw=part.match(/^Published(?: Date)?:\s*(.+)/m)?.[1]?.trim(),date=raw&&Date.parse(raw);
  const rawBody=part.match(/^(?:Highlights|Text|Snippet):\s*([\s\S]*)/m)?.[1]||'';
  const summary=cleanExcerpt(rawBody,600);
  if(isLowValueHomepage(title,url,summary))continue;
  const type=/forum|zhihu|reddit|dcard|ptt|quora/.test(url)?'discussion':'web';
  const suggestedChannel=inferSignalChannel({title,summary,url,type});
  items.push({id:'signal-web-'+createHash('sha256').update(url).digest('hex').slice(0,24),title,url,summary,publisher:new URL(url).hostname,type,suggestedChannel,region:'未知',regionBasis:'网页搜索范围不代表实际地区',searchRegions:config.regions,language:/[訂製緬寶鐲]/.test(title)?'zh-Hant':/[\u4e00-\u9fff]/.test(title)?'zh-Hans':'en',publishedAt:Number.isFinite(date)?new Date(date).toISOString():null,date:Number.isFinite(date)?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date(date)):null,collectedAt:new Date().toISOString(),angle:angleFor(title),verification:'搜索摘要；原文与事实待核实'});
 }
 return items.filter(i=>config.languages.includes(i.language));
}
export function createInspirationFeed(dir){
 const domestic=createDomesticFeed(dir),targeted=createTargetedIntelligence(dir,parseWebResult);
 const configFile=path.join(dir,'inspiration-config.json'),webFile=path.join(dir,'inspiration-web-cache.json');
 let web={items:[],updatedAt:null,status:'尚未检索',parserVersion:2},flight;
 try{web=JSON.parse(fs.readFileSync(webFile,'utf8'));}catch{}
 const config=()=>{try{return signalConfig(JSON.parse(fs.readFileSync(configFile,'utf8')));}catch{return structuredClone(defaultSignalConfig);}};
 const save=data=>{const c=signalConfig(data);fs.writeFileSync(configFile+'.tmp',JSON.stringify(c,null,2));fs.renameSync(configFile+'.tmp',configFile);return c;};
 async function search(c,force){
  if(!c.webEnabled)return {...web,status:'已关闭'};
  if(!force&&web.parserVersion===2&&web.updatedAt&&web.configKey===JSON.stringify(c)&&Date.now()-Date.parse(web.updatedAt)<3600000)return web;
  try{
   const entry=path.join(os.homedir(),'.agent-reach','tools','npm','node_modules','mcporter','dist','cli.js');
   if(!fs.existsSync(entry))throw Error('未找到Agent-Reach网页搜索后端');
   const query='翡翠 玉石 选购避坑 玉雕工艺 佩戴体验 故事分享 '+c.keywords.slice(0,8).join(' ');
   const objective='优先返回翡翠消费者真实经验、选购避坑、玉雕工艺细节、翡翠故事与行业观察文章；排除翡翠商家官网首页、品牌介绍页、电商商品列表页与招商代运营广告';
   const {stdout}=await run(process.execPath,[entry,'call','exa.web_search_exa','query='+query,'objective='+objective,'numResults=12','--output','json'],{timeout:45000,maxBuffer:1500000,windowsHide:true});
   const items=parseWebResult(JSON.parse(stdout),c);
   web={items,updatedAt:new Date().toISOString(),status:'已连接',configKey:JSON.stringify(c),parserVersion:2};
   fs.writeFileSync(webFile,JSON.stringify(web));
  }catch(e){
   web={...web,status:/额度/.test(e.message)?e.message:'网页搜索暂不可用；已有结果保留',lastAttemptAt:new Date().toISOString()};
  }
  return web;
 }
 const cleanWebList=list=>(list||[]).filter(i=>!isLowValueHomepage(i.title||'',i.url||'',i.summary||'')).map(enrichSignal);
 return {
  config,
  save,
  cached:()=>mergeSignals([...cleanWebList(web.items),...domestic.cached(config()),...targeted.cached(config())].map(enrichSignal)),
  async feed(force=false){
   if(flight)return flight;
   flight=(async()=>{
    const c=config();
    const [news,w,d,t]=await Promise.all([newsFeed(force,c),search(c,force),domestic.feed(c,force),targeted.feed(c,force)]);
    const validWeb=cleanWebList(w.items).filter(i=>isRelevant(i.title+' '+i.summary,c));
    return {...news,config:c,updatedAt:new Date().toISOString(),items:mergeSignals([...d.items,...t.items,...validWeb].filter(i=>i.type!=='news'||creativeLeadKind(i)).map(i=>i.type==='news'?{...i,type:'web',verification:'历史新闻摘要转为创作线索；正文与画面仍待核实'}:i).map(enrichSignal)),sources:[...(news.sources||[]),{name:'Agent-Reach · Exa网页搜索',status:w.status,count:validWeb.length},...d.sources,...t.sources],webUpdatedAt:w.updatedAt};
   })().finally(()=>flight=null);
   return flight;
  }
 };
}
