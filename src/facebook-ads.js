export function facebookAdsUrl(query='珠宝翡翠'){
 const u=new URL('https://www.facebook.com/ads/library/');for(const [k,v] of Object.entries({active_status:'active',ad_type:'all',country:'ALL',is_targeted_country:'false',media_type:'all',q:query,search_type:'keyword_unordered','sort_data[mode]':'total_impressions','sort_data[direction]':'desc'}))u.searchParams.set(k,v);return u.href;
}
// Reads only rendered DOM. No private endpoints, cookies, hidden data or challenge handling.
export function readAdsDocument(limit=10){
 const clean=s=>String(s||'').replace(/[\u200b-\u200f\ufeff]/g,'').trim();
 const idPattern=/(?:资料库编号|資料庫編號|Library ID)\s*[:：]\s*(\d+)/i;
 if(/\/login|\/checkpoint/.test(location.pathname))return {status:'auth',rows:[]};
 const seen=new Set(),rows=[];
 for(const leaf of document.querySelectorAll('span,div')){
  if(leaf.children.length)continue;const id=clean(leaf.textContent).match(idPattern)?.[1];if(!id||seen.has(id))continue;
  let card=leaf;
  for(let n=0;n<14&&card;n++,card=card.parentElement){
   const text=clean(card.innerText);const ids=[...text.matchAll(new RegExp(idPattern.source,'gi'))];if(ids.length>1)break;
   if(ids.length!==1||!/赞助内容|贊助內容|Sponsored/i.test(text))continue;
   const links=[...card.querySelectorAll('a[href]')];const authorLink=links.find(a=>{try{const u=new URL(a.href);return /(^|\.)facebook\.com$/.test(u.hostname)&&!u.pathname.startsWith('/ads/')&&clean(a.innerText);}catch{return false;}});
   const buttons=[...card.querySelectorAll('button,[role="button"]')].map(e=>clean(e.innerText)).filter(Boolean);
   const copy=buttons.filter(t=>!/^查看|^See |^播放|^Play|^打开|^Open|^设置|^Settings|^进入|^取消|^发消息|^发送|^Send|^Business|^0:00/i.test(t)).sort((a,b)=>b.length-a.length)[0]||'';
   const status=text.match(/(?:^|\n)(投放中|正在投放|Active|使用中)(?:\n|$)/i)?.[1]||null;
   const started=text.match(/(\d{4}年\d{1,2}月\d{1,2}日)(?:开始投放|開始刊登|開始投放)/)?.[1]||text.match(/Started running on ([^\n]+)/i)?.[1]||null;
   const cta=buttons.find(t=>/^(发消息|發送訊息|发送 WhatsApp 消息|Send message|Send WhatsApp message|详细了解|瞭解詳情|Learn more)$/i.test(t))||null;
   rows.push({adId:id,text:copy.slice(0,2000)||text.slice(0,2000),author:clean(authorLink?.innerText)||null,status,startedAt:started,cta,format:card.querySelector('video,[aria-label="Video player"]')?'视频':'类型未确认',url:'https://www.facebook.com/ads/library/?id='+id,searchUrl:location.href});seen.add(id);break;
  }
  if(rows.length>=limit)break;
 }
 return {status:rows.length?'ok':'no_rows',rows};
}
export function normalizeFacebookAd(r,query,now=Date.now()){
 const id=String(r.adId||'');if(!/^\d{5,30}$/.test(id))return null;
 const text=String(r.text||'').slice(0,2000);if(!/翡翠|jadeite/i.test(text+' '+String(r.author||'')))return null;
 return {id:'fb-ad-'+id,platform:'Facebook',title:text,author:String(r.author||'广告主未返回').slice(0,150),url:'https://www.facebook.com/ads/library/?id='+id,searchUrl:facebookAdsUrl(query),adId:id,adStatus:typeof r.status==='string'?r.status:null,startedAt:typeof r.startedAt==='string'?r.startedAt:null,cta:typeof r.cta==='string'?r.cta:null,format:r.format==='视频'?'视频':'类型未确认',publishedAt:null,collectedAt:new Date(now).toISOString(),metrics:{views:null,likes:null,comments:null,shares:null},rawMetrics:{},contentType:'ad',query,provider:'Facebook广告资料库 / Agent-Reach',region:'ALL全部地区；台湾相关性待核验',angle:'广告参考：拆解开头、产品展示与咨询引导；广告主的货源、价格和售后承诺不可照搬。投放中不代表广告效果好。'};
}
