import {videoCoverUrl} from './video-cover.js';
// Provider observations are samples, never a platform-wide or Taiwan audience ranking.
export const socialDefaults={keywords:['翡翠','翡翠訂製','翡翠加工'],limit:20,intervalHours:6,maxRunUsd:0.25,enabled:false};
export function validateSocialConfig(data,previous={}){
 const keywords=Array.isArray(data.keywords)?data.keywords:[];
 if(!keywords.length||keywords.length>3||keywords.some(k=>typeof k!=='string'||!k.trim()||k.length>50))throw Error('请填写1至3个关键词，每个最多50字');
 const limit=Number(data.limit),intervalHours=Number(data.intervalHours),maxRunUsd=Number(data.maxRunUsd);
 if(!Number.isInteger(limit)||limit<1||limit>50||![6,12,24].includes(intervalHours)||!Number.isFinite(maxRunUsd)||maxRunUsd<0.05||maxRunUsd>5)throw Error('数量或采集限制不正确');
 const token=typeof data.token==='string'&&data.token.trim()?data.token.trim():previous.token||'';
 if(token.length>500||/[\r\n]/.test(token))throw Error('使用凭证格式不正确');
 if(data.enabled&&(!token||data.costAccepted!==true))throw Error('启用前请填写凭证并确认收费调用');
 return {keywords:keywords.map(k=>k.trim()),limit,intervalHours,maxRunUsd,enabled:!!data.enabled,token};
}
const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
export function normalizeSocial(raw,platform,now=Date.now()){
 const title=String(raw.text||raw.caption||raw.title||'').slice(0,1000);
 if(!/翡翠|jadeite/i.test(title)||/翡翠水[庫库]|飲料|饮料|翡翠[骑騎]士/.test(title))return null;
 let url;try{url=new URL(raw.webVideoUrl||raw.url);if(url.protocol!=='https:'||!/(^|\.)(facebook\.com|tiktok\.com)$/.test(url.hostname))return null;}catch{return null;}
 if(platform==='Facebook'&&!/(^|\.)facebook\.com$/.test(url.hostname)||platform==='TikTok'&&!/(^|\.)tiktok\.com$/.test(url.hostname))return null;
 if(platform==='Facebook'&&!/\/(reel|reels|videos)\//.test(url.pathname)&&url.pathname!=='/watch/')return null;
 url.search='';url.hash='';if(raw.url?.includes('/watch/')){const id=new URL(raw.url).searchParams.get('v');if(!id)return null;url.searchParams.set('v',id);}
 const date=platform==='TikTok'?(raw.createTimeISO||Number(raw.createTime)*1000):(raw.time||Number(raw.createdAt??raw.timestamp)*1000);
 const published=typeof date==='number'?date:Date.parse(date);
 if(Number.isFinite(published)&&(published>now+300000||published<now-7*86400000))return null;
 const metrics=platform==='TikTok'?{views:number(raw.playCount),likes:number(raw.diggCount),comments:number(raw.commentCount),shares:number(raw.shareCount)}:{views:number(raw.viewCount),likes:number(raw.reactionLikeCount),reactions:number(raw.reactionCount),comments:number(raw.commentCount),shares:number(raw.shareCount)};
 return {platform,title,thumbnailUrl:videoCoverUrl({...raw,platform}),url:url.href,author:String(raw.authorMeta?.name||raw.authorName||raw.user?.name||(typeof raw.pageName==='string'?raw.pageName:null)||'作者未返回').slice(0,150),publishedAt:Number.isFinite(published)?new Date(published).toISOString():null,collectedAt:new Date(now).toISOString(),metrics,region:'台湾相关性待核验',provider:'Apify',angle:'观察开头、镜头和互动问题，再结合已登记真实素材发展选题；商品事实不可照搬。'};
}
export function mergeSocial(previous,incoming){const map=new Map(previous.map(i=>[i.platform+'|'+i.url,i]));for(const item of incoming)map.set(item.platform+'|'+item.url,item);return [...map.values()].slice(-300);}
