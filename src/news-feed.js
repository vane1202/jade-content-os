const sources=[{name:'翡翠珠宝新闻',q:'翡翠 珠寶 when:7d'},{name:'翡翠原石加工',q:'翡翠 原石 加工 when:7d'}];
const decode=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/<[^>]+>/g,'').trim();
const tag=(xml,name)=>decode(xml.match(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i'))?.[1]||'');
export const localDay=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date));
export function parseNews(xml,now=Date.now()){
 const rows=[];
 for(const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)){
  const title=tag(match[1],'title'),url=tag(match[1],'link'),published=Date.parse(tag(match[1],'pubDate'));
  if(!title.includes('翡翠')||!/珠寶|珠宝|玉石|原石|手[鐲镯]|首[飾饰]|雕|拍[賣卖]|鑑|鉴|翡翠/.test(title)||/水庫|水库|水[壩坝]|翡翠[灣湾]|翡翠[騎骑]士|愛文翡翠|红柚|紅柚|飲料|饮料/.test(title))continue;
  if(!Number.isFinite(published)||published>now+300000||published<now-7*86400000||!url.startsWith('https://'))continue;
  rows.push({title,url,publisher:tag(match[1],'source')||'新闻来源待核实',publishedAt:new Date(published).toISOString(),date:localDay(published),type:'news',verification:'搜索聚合标题；正文待核实'});
 }
 return rows;
}
export function angleFor(title){
 if(/拍[賣卖]|成交/.test(title))return '切入点：拍卖报道中的珠宝，和日常订制需求有哪些区别？不把拍卖价格当作自家商品定价依据。';
 if(/假|騙|骗|鑑|鉴|證|证/.test(title))return '切入点：订制前哪些信息需要问清楚？先核实报道，不借新闻暗示自家产品已获认证。';
 if(/雕|加工|工[藝艺]|設計|设计/.test(title))return '切入点：选一段自有设计加工实拍，解释一个能看见的工序；与新闻案例分开呈现。';
 return '切入点：从报道中的款式或消费者问题出发，用自有看料、加工或成品素材回答一个具体问题。';
}
let cache={items:[],updatedAt:null,errors:[]},flight=null;
export async function newsFeed(force=false){
 if(flight)return flight;
 if(!force&&cache.updatedAt&&Date.now()-Date.parse(cache.updatedAt)<3600000)return cache;
 flight=(async()=>{const results=await Promise.allSettled(sources.map(async source=>{
  const url='https://news.google.com/rss/search?q='+encodeURIComponent(source.q)+'&hl=zh-TW&gl=TW&ceid=TW:zh-Hant';
  const res=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{Accept:'application/rss+xml'}});if(!res.ok)throw Error(source.name+'连接失败');const xml=await res.text();if(xml.length>3000000||!xml.includes('<rss'))throw Error(source.name+'返回格式异常');return parseNews(xml).map(i=>({...i,query:source.name}));
 }));const errors=results.flatMap((r,i)=>r.status==='rejected'?[sources[i].name+'暂时不可用']:[]),ok=results.filter(r=>r.status==='fulfilled');
 if(!ok.length)return {...cache,errors,stale:true};
 const map=new Map();for(const r of ok)for(const item of r.value)map.set(item.url,item);
 const list=[...map.values()].sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)).slice(0,60);
 const items=await Promise.all(list.map(async i=>({...i,id:'signal-'+[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(i.url)))].slice(0,12).map(n=>n.toString(16).padStart(2,'0')).join(''),angle:angleFor(i.title)})));
 cache={items,updatedAt:new Date().toISOString(),errors,stale:!!errors.length};return cache;
 })().finally(()=>flight=null);return flight;
}
