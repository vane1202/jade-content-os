export const regions={CN:['中国大陆','zh-CN','CN','CN:zh-Hans'],TW:['台湾','zh-TW','TW','TW:zh-Hant'],HK:['香港','zh-TW','HK','HK:zh-Hant'],MO:['澳门','zh-TW','HK','HK:zh-Hant'],SG:['新加坡','zh-CN','SG','SG:zh-Hans'],MY:['马来西亚','zh-CN','MY','MY:zh-Hans'],MM:['缅甸','en','US','US:en'],TH:['泰国','en','US','US:en'],ID:['印度尼西亚','en','US','US:en'],VN:['越南','en','US','US:en'],PH:['菲律宾','en','US','US:en'],GLOBAL:['全球中文','zh-CN','US','US:zh-Hans']};
export const defaultSignalConfig={regions:Object.keys(regions),languages:['zh-Hans','zh-Hant','en'],keywords:['翡翠','翡翠定制','翡翠訂製','翡翠客製','feicui','jadeite','缅甸玉','緬甸玉','Burmese jade'],exclude:['翡翠水库','翡翠水庫','翡翠湾','翡翠灣','楼盘','樓盤','游戏','遊戲'],domesticEnabled:true,webEnabled:true};
export function signalConfig(input={}){const list=(v,base)=>Array.isArray(v)?[...new Set(v.map(String).map(s=>s.trim()).filter(Boolean))]:base;const c={regions:list(input.regions,defaultSignalConfig.regions).filter(k=>regions[k]),languages:list(input.languages,defaultSignalConfig.languages).filter(k=>['zh-Hans','zh-Hant','en'].includes(k)),keywords:list(input.keywords,defaultSignalConfig.keywords),exclude:list(input.exclude,defaultSignalConfig.exclude),domesticEnabled:input.domesticEnabled!==false,webEnabled:input.webEnabled!==false};if(!c.regions.length||!c.languages.length||!c.keywords.length||c.keywords.length>30||c.exclude.length>40||[...c.keywords,...c.exclude].some(s=>s.length>80))throw Error('请选择地区、语言，并填写1—30个关键词（每词最多80字）');return c;}
export const isRelevant=(text,c=defaultSignalConfig)=>c.keywords.some(k=>String(text).toLowerCase().includes(k.toLowerCase()))&&/jadeite|feicui|fei\s*cui|burmese jade|珠[宝寶]|玉石|缅甸玉|緬甸玉|原石|手[镯鐲]|吊[坠墜]|首[饰飾]|[订訂][制製]|定制|客製|雕刻|种水|種水|鑑定|鉴定|翡翠.{0,6}(产业|產業|的英文|好物|拍卖|拍賣|戒指|珠串|加工|价格|價格)/i.test(text)&&!c.exclude.some(k=>String(text).toLowerCase().includes(k.toLowerCase()))&&!/翡翠[绿綠].{0,15}(车|車|汽車)|车色|車色|楼盘|樓盤|水庫|水库|饮料|飲料|游戏|遊戲|翡翠台|翡翠[岛島]|翡翠航空|餐[饮飲]|烤[鱼魚]|翡翠西湖|crystal jade.*(outlet|restaurant|receivership|closes)/i.test(text);
export function mergeSignals(items){const map=new Map();for(const item of items){if(!/^https:\/\//.test(item.url||''))continue;const key=String(item.title).toLowerCase().replace(/[\s\p{P}]/gu,'');const previous=map.get(key);if(previous){previous.searchRegions=[...new Set([...(previous.searchRegions||[]),...(item.searchRegions||[])])];previous.relatedSources=[...(previous.relatedSources||[]),{publisher:item.publisher,url:item.url}];}else map.set(key,{...item});}return [...map.values()];}
const decode=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/<[^>]+>/g,'').trim();
const tag=(xml,name)=>decode(xml.match(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i'))?.[1]||'');
export const localDay=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date));
export function parseNews(xml,now=Date.now(),config=defaultSignalConfig){
 const rows=[];
 for(const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)){
  const title=tag(match[1],'title'),url=tag(match[1],'link'),published=Date.parse(tag(match[1],'pubDate'));
  const summary=tag(match[1],'description');if(!isRelevant(title+' '+summary,config)||/水庫|水库|水[壩坝]|翡翠[灣湾]|翡翠[騎骑]士|愛文翡翠|红柚|紅柚|飲料|饮料/.test(title))continue;
  if(!Number.isFinite(published)||published>now+300000||published<now-7*86400000||!url.startsWith('https://'))continue;
  rows.push({title,url,summary:summary.replace(/&nbsp;/g,' '),publisher:tag(match[1],'source')||'新闻来源待核实',publishedAt:new Date(published).toISOString(),date:localDay(published),type:/^出售|求購|求购|二手/.test(title)?'web':'news',region:'未知',regionBasis:'检索地区不代表报道实际地区',language:/[a-z]{4}/i.test(title)&&!/[\u4e00-\u9fff]/.test(title)?'en':/[訂製緬寶鐲種雙財獸龍風擺車體臺國藝飾]/.test(title)?'zh-Hant':'zh-Hans',verification:'搜索聚合标题与摘要；正文待核实'});
 }
 return rows;
}
export function angleFor(title){
 if(/拍[賣卖]|成交/.test(title))return '切入点：拍卖报道中的珠宝，和日常订制需求有哪些区别？不把拍卖价格当作自家商品定价依据。';
 if(/假|騙|骗|鑑|鉴|證|证/.test(title))return '切入点：订制前哪些信息需要问清楚？先核实报道，不借新闻暗示自家产品已获认证。';
 if(/雕|加工|工[藝艺]|設計|设计/.test(title))return '切入点：选一段自有设计加工实拍，解释一个能看见的工序；与新闻案例分开呈现。';
 return '切入点：从报道中的款式或消费者问题出发，用自有看料、加工或成品素材回答一个具体问题。';
}
let cache={items:[],updatedAt:null,errors:[]},flight=null,configKey='';
export const cachedNews=()=>structuredClone(cache);
export async function newsFeed(force=false,input=defaultSignalConfig){return {items:[],updatedAt:null,errors:[],config:signalConfig(input),routineNewsEnabled:false,sources:[{name:'常规新闻采集',status:'已停用，改为定向创作线索',count:0}]};}
