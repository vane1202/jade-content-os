var signalInterfaceReady;
var signalFeed={items:[],updatedAt:null,errors:[]},signalTab='overview',signalLoading=false,signalAttempted=false,signalError='',signalRegion='all',signalLanguage='all',signalSort='relevance',signalLane='all';
var signalOnlyUnconverted=false,signalPainTheme='all',signalSavedFilter='all',signalVideoSort='views',signalManageSub='collector',signalFeedLimit=18,signalCreativeKind='all',lastIgnoredSignalId='';
signalInterfaceReady=true;

const signalRegionLabels={CN:'中国大陆',TW:'台湾',HK:'香港',MO:'澳门',SG:'新加坡',MY:'马来西亚',MM:'缅甸',TH:'泰国',ID:'印度尼西亚',VN:'越南',PH:'菲律宾',GLOBAL:'全球中文'};
const signalLanguageLabels={'zh-Hans':'简体中文','zh-Hant':'繁体中文',en:'英文'};
const signalPainThemes=['全部主题','真假与鉴定','选购与避坑','定制与圈口','工艺与选料','情感与故事','行业观察'];

async function loadSignals(force=false){
 if(signalLoading)return;
 signalLoading=true;signalAttempted=true;refreshSignalSurface();
 try{signalFeed=await api('signals'+(force?'?refresh=1':''));signalError='';}
 catch(e){signalError=e.message;}
 finally{signalLoading=false;refreshSignalSurface();}
}

const intelTitles={
 overview:'翡翠情报',
 creative:'精选线索',
 recent:'精选线索',
 today:'精选线索',
 web:'精选线索',
 domestic:'精选线索',
 discussion:'消费者痛点',
 video:'爆款视频与广告',
 ads:'爆款视频与广告',
 structures:'爆款结构库',
 manual:'我的灵感库',
 saved:'我的灵感库',
 manage:'来源与采集管理',
 sources:'来源与采集管理'
};

function intelDate(value){return value?new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Taipei',hour12:false}):'尚未取得';}
function intelShortDate(value){
 if(!value)return '';
 const d=new Date(value);
 return Number.isFinite(d.getTime())?d.toLocaleDateString('zh-CN',{timeZone:'Asia/Taipei'}):'';
}
function intelMatches(value){return !query||toSimple(JSON.stringify(value)).toLowerCase().includes(toSimple(query).toLowerCase());}
function intelResolveChannel(item){
 if(typeof inferSignalChannel==='function')return inferSignalChannel(item);
 const p=item?.payload||item||{};
 return p.suggestedChannel||p.channel||'factory';
}
function intelResolveTopicTag(item){
 if(typeof signalTopicTag==='function')return signalTopicTag(item);
 return '行业观察';
}
function intelChannelMeta(ch){
 const fallback={factory:{short:'真实拍摄',color:'green'},calm:{short:'翡翠故事',color:'amber'},ads:{short:'解压视频',color:'blue'}};
 if(typeof channels!=='undefined'&&channels&&channels[ch])return channels[ch];
 return fallback[ch]||fallback.factory;
}
function intelLaneMatch(itemOrChannel){
 if(signalLane==='all')return true;
 if(itemOrChannel&&typeof itemOrChannel==='object'&&typeof findStructureForMedia==='function'){
  const st=findStructureForMedia(itemOrChannel);
  if(st?.targetLanes?.includes(signalLane))return true;
 }
 const ch=typeof itemOrChannel==='string'?itemOrChannel:intelResolveChannel(itemOrChannel);
 return (ch||'factory')===signalLane;
}
function intelScopeMatches(item){
 const f=typeof viralScopeFilter!=='undefined'?viralScopeFilter:'all';
 if(f==='all')return true;
 const scope=typeof viralMediaScope==='function'?viralMediaScope(item):'jade';
 return f==='jade'?scope==='jade':scope!=='jade';
}
function intelTasksList(){
 if(typeof tasks==='function')return tasks();
 return typeof rows!=='undefined'?rows.filter(r=>r.kind==='task'&&!r.payload?.archived):[];
}
function intelPromotedTask(sourceId){
 return intelTasksList().find(r=>r.payload?.inspirationSource?.id===sourceId);
}
function intelActiveFeedGroup(){
 if(['video','ads','structures'].includes(signalTab))return 'video';
 if(['saved','manual'].includes(signalTab))return 'saved';
 if(['manage','sources'].includes(signalTab))return 'manage';
 if(signalTab==='discussion')return 'discussion';
 return 'overview';
}

function intelSignals(type){
 const hidden=settings().ignoredSignals||[],words=signalFeed.config?.keywords||['翡翠','jadeite'];
 const score=i=>words.reduce((n,k)=>n+(String(i.title).toLowerCase().includes(k.toLowerCase())?2:0),0);
 return signalFeed.items.filter(i=>(!type||i.type===type)&&!hidden.includes(i.id)&&intelMatches(i)&&intelLaneMatch(i)&&(signalRegion==='all'||i.searchRegions?.includes(signalRegion))&&(signalLanguage==='all'||i.language===signalLanguage)).sort((a,b)=>(signalSort==='relevance'?score(b)-score(a):0)||String(b.publishedAt||'').localeCompare(String(a.publishedAt||'')));
}

function intelPreviewNews(items){
 const seen=new Set();
 return items.filter(i=>{
  let title=String(i.title);
  if(i.publisher&&title.endsWith(' - '+i.publisher))title=title.slice(0,-i.publisher.length-3);
  const key=toSimple(title).toLowerCase().replace(/[\s\p{P}]/gu,'');
  if(seen.has(key))return false;seen.add(key);return true;
 }).slice(0,2);
}

function intelMedia(){
 const seen=new Set(),hidden=new Set(settings().ignoredSignals||[]);
 return [...reachFeed.items.map(i=>({...i,_provider:'reach'})),...socialFeed.items.map(i=>({...i,_provider:'social'}))].filter(i=>{
  if(hidden.has(i.id))return false;
  const key=i.url||i.id;if(seen.has(key))return false;seen.add(key);
  return intelMatches(i);
 }).sort((a,b)=>String(b.collectedAt||'').localeCompare(String(a.collectedAt||'')));
}

function intelIsAd(i){return i.contentType==='ad'||!!i.adId;}
function intelAdAgeDays(i){
 if(!i?.collectedAt)return null;
 const ts=Date.parse(i.collectedAt);
 return Number.isFinite(ts)?Math.max(0,Math.floor((Date.now()-ts)/86400000)):null;
}
function intelIsStaleAd(i,maxDays=14){
 if(!intelIsAd(i)||i?.platform!=='Facebook')return false;
 const days=intelAdAgeDays(i);
 return days!==null&&days>=maxDays;
}
function intelAdFallbackSearchUrl(i){
 const author=String(i?.author||'').trim();
 if(author&&!['广告主未返回','作者未返回','未返回'].includes(author)){
  return 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&is_targeted_country=false&media_type=all&q='+encodeURIComponent(author)+'&search_type=keyword_unordered';
 }
 return /^https:\/\/www\.facebook\.com\/ads\/library\//i.test(i?.searchUrl||'')?i.searchUrl:'';
}

function intelPreviewVideos(items){
 const readable=items.filter(i=>toSimple(i.title||'').replace(/#[^\s#]+/gu,'').trim().length>=8),pool=readable.length?readable:items,first=pool[0];
 if(!first)return [];
 const next=pool.find(i=>i.platform!==first.platform)||pool[1];
 return next?[first,next]:[first];
}

function intelLink(url,label){return /^https?:\/\//i.test(url||'')?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`:'<span class="caption">来源链接未返回</span>';}
function intelEmpty(text,loading=false){return loading?'<div class="intel-skeleton" role="status" aria-label="正在读取线索"><span></span><span></span><span></span></div>':`<div class="intel-empty">${esc(text)}</div>`;}

function intelCollectionStatus(group,hasItems=false){
 if(!hasItems&&(query||signalRegion!=='all'||signalLanguage!=='all'))return intelEmpty('没有符合当前筛选条件的线索，请调整搜索、产线或语言。');
 const sources=(signalFeed.sources||[]).filter(s=>s.group===group);
 if(!sources.length)return hasItems?'':intelEmpty(signalLoading?'正在检索来源…':'定向采集尚未运行，刷新信息后查看结果。');
 return '<div class="intel-collection-status" role="status">'+sources.map(s=>'<p><strong>'+esc(s.name)+'</strong><br><span>'+esc(s.status)+' · '+(Number(s.count)||0)+' 条</span></p>').join('')+'<button class="quiet" data-signal-tab="sources">查看来源详情 ↗</button></div>';
}

function intelCleanExcerpt(raw,title){
 const s=toSimple(String(raw||'')).replace(/\s*\.\.\.\s*/g,' · ').replace(/\s+/g,' ').trim();
 if(!s)return '';
 const norm=v=>v.toLowerCase().replace(/[\s\p{P}]/gu,'');
 if(norm(s)===norm(toSimple(String(title||''))))return '';
 return s.length>150?s.slice(0,149)+'…':s;
}

function intelSignalCard(i){
 const saved=rows.some(r=>r.id===i.id&&!r.payload?.archived),promoted=intelPromotedTask(i.id);
 const ch=intelResolveChannel(i),cm=intelChannelMeta(ch),tag=intelResolveTopicTag(i);
 const excerpt=intelCleanExcerpt(i.summary||'',i.title);
 const dateStr=intelShortDate(i.publishedAt)||(i.referencePeriod?toSimple(i.referencePeriod):'日期待核实');
 const subMeta=`${i.referencePeriod?esc(i.referencePeriod)+' · ':''}${esc(i.verification||'正文待核实')}${i.relatedSources?.length?' · 合并重复来源 '+i.relatedSources.length+' 条':''}`;
 return `<article class="intel-card intel-item ${saved?'is-saved':''} ${promoted?'is-promoted':''}" data-intel-saved="${saved}">
  <div class="intel-card-head">
   <div class="intel-card-badges">
    <span class="badge ${cm.color}">${esc(cm.short)}</span>
    <span class="intel-topic-tag">${esc(tag)}</span>
   </div>
   <div class="intel-card-source"><span>${esc(i.publisher||'来源待核实')}</span><span class="mono">${esc(dateStr)}</span></div>
  </div>
  <h3 class="intel-card-title">${esc(toSimple(i.title))}</h3>
  ${excerpt?`<p class="intel-excerpt">${esc(excerpt)}</p>`:''}
  <details class="intel-detail">
   <summary>查看切入点与来源核实</summary>
   <div class="intel-detail-body">
    ${i.angle?`<p>${esc(toSimple(i.angle))}</p>`:''}
    <p>发布：${esc(intelDate(i.publishedAt))} · 采集：${esc(intelDate(i.collectedAt||signalFeed.updatedAt))}</p>
    <p>语言：${esc(signalLanguageLabels[i.language]||'未知')} · ${esc(i.regionBasis||'地区待核实')}</p>
    <p>${subMeta}</p>
   </div>
  </details>
  <footer class="intel-item-footer intel-card-footer">
   <div class="intel-card-primary-actions">
    ${promoted?`<span class="badge green">✓ 已转选题</span><button type="button" class="quiet button-small" data-open="${esc(promoted.id)}">查看脚本 ↗</button>`:`<button type="button" class="button-small" data-signal-topic="${esc(i.id)}">＋ 一键转选题</button>`}
   </div>
   <div class="intel-card-secondary-actions">
    <button type="button" class="intel-save ${saved?'is-saved':''}" data-signal-save="${esc(i.id)}" aria-label="${saved?'已收藏':'收藏'}：${esc(i.title)}" ${saved?'disabled':''}>${saved?'已收藏':'收藏'}</button>
    ${intelLink(i.url,'原文')}
    <button type="button" class="quiet button-small" data-signal-ignore="${esc(i.id)}">忽略</button>
   </div>
  </footer>
 </article>`;
}

function intelMediaMetricsPills(i){
 const metric=k=>{const m=reachMetricObservation(i,k);return m.value===null?'未返回':(m.approximate?'约':'')+m.value.toLocaleString('zh-CN');};
 if(intelIsAd(i)){
  if(intelIsStaleAd(i)){
   const age=intelAdAgeDays(i);
   return `<div class="intel-metrics-bar"><span class="intel-metric-pill is-stale" title="Meta 广告库对已停投的普通商业广告会自动下架，原链接可能提示「广告不在广告库中」；本地文案仍可拆解结构，也可点「搜该广告主」看最新在投广告。">历史快照 · ${age}天前采集（可能已停投）</span>${i.startedAt?`<span class="intel-metric-pill mono">始于 ${esc(i.startedAt)}</span>`:''}${i.format?`<span class="intel-metric-pill">${esc(i.format)}</span>`:''}</div>`;
  }
  const cDate=i.collectedAt?intelShortDate(i.collectedAt):'';
  return `<div class="intel-metrics-bar"><span class="intel-metric-pill">${esc(i.adStatus||'投放中')}</span>${cDate?`<span class="intel-metric-pill mono">采集于 ${esc(cDate)}</span>`:''}${i.startedAt?`<span class="intel-metric-pill mono">始于 ${esc(i.startedAt)}</span>`:''}${i.format?`<span class="intel-metric-pill">${esc(i.format)}</span>`:''}</div>`;
 }
 return `<div class="intel-metrics-bar"><span class="intel-metric-pill mono">播放 ${esc(metric('views'))}</span><span class="intel-metric-pill mono">点赞 ${esc(metric('likes'))}</span><span class="intel-metric-pill mono">评论 ${esc(metric('comments'))}</span></div>`;
}

function intelMediaCard(i){
 const rawTitle=toSimple(i.title||'未返回标题'),shortTitle=rawTitle.replace(/#[^\s#]+/gu,'').trim()||rawTitle,ad=intelIsAd(i),saved=rows.some(r=>r.id===i.id&&!r.payload?.archived),promoted=intelPromotedTask(i.id);
 const staleAd=ad&&intelIsStaleAd(i),adFallback=ad?intelAdFallbackSearchUrl(i):'';
 const ch=intelResolveChannel(i),cm=intelChannelMeta(ch);
 const scopeBadge=typeof viralScopeBadgeHtml==='function'?viralScopeBadgeHtml(i):'';
 const existingStruct=typeof findStructureForMedia==='function'?findStructureForMedia(i):null;
 const structBtn=existingStruct?`<button type="button" class="quiet button-small" data-structure-detail="${esc(existingStruct.id)}">✓ 查看结构</button>`:(typeof openViralAnalyzeModal==='function'?`<button type="button" class="quiet button-small" data-viral-analyze="${esc(i.id)}">⚡ 拆解结构</button>`:'');
 const metric=k=>{const m=reachMetricObservation(i,k);return m.value===null?'未返回':(m.approximate?'约':'')+m.value.toLocaleString('zh-CN');};
 const adLinks=staleAd?`${adFallback?intelLink(adFallback,'搜该广告主'):''}${intelLink(i.url,'原广告链')}`:`${intelLink(i.url,'查看广告')}${adFallback?intelLink(adFallback,'同主在投'):''}`;
 return `<article class="intel-card intel-item intel-media-item ${ad?'intel-ad':''} ${saved?'is-saved':''} ${promoted?'is-promoted':''}" data-intel-saved="${saved}">
  <div class="intel-card-head">
   <div class="intel-card-badges">
    <span class="badge ${cm.color}">${esc(cm.short)}</span>
    ${scopeBadge}
    <span class="intel-topic-tag">${esc(i.platform==='YouTube'?'YouTube Shorts':i.platform==='Douyin'?'抖音':i.platform==='Xiaohongshu'?'小红书':i.platform||'样本')} · ${ad?'广告资料库':'视频样本'}</span>
   </div>
   <div class="intel-card-source"><span>${esc(i.author&&i.author!=='作者未返回'?toSimple(i.author):'作者待核实')}</span></div>
  </div>
  <h3 class="intel-card-title">${esc(shortTitle)}</h3>
  ${intelMediaMetricsPills(i)}
  <details class="intel-detail">
   <summary>查看原始指标与说明</summary>
   <div class="intel-detail-body">
    <p>原始标题：${esc(rawTitle)}</p>
    <p>来源：${esc(i.provider||i._provider)}<br>作者 / 广告主：${esc(i.author||'未返回')}</p>
    ${ad?`<p>资料库编号：${esc(i.adId||'未返回')}<br>采集时状态：${esc(i.adStatus||'未返回')}${staleAd?'（该快照采集于 '+intelAdAgeDays(i)+' 天前，Meta 对已停投非欧盟广告会自动下架）':''}<br>开始投放：${esc(i.startedAt||'未返回')}<br>形式：${esc(i.format||'未返回')} · CTA：${esc(i.cta||'未返回')}</p>`:`<p>播放 ${metric('views')} · 点赞 ${metric('likes')}<br>评论 ${metric('comments')} · 分享 ${metric('shares')}</p><p>原始指标：${esc(JSON.stringify(i.rawMetrics||{}))}</p>`}
    <p>发布时间：${esc(i.publishedAt?intelDate(i.publishedAt):'未返回')} · 采集时间：${esc(intelDate(i.collectedAt))}</p>
    <p>${esc(i.angle||'内容与实际效果待核实。')}</p>
   </div>
  </details>
  <footer class="intel-item-footer intel-card-footer">
   <div class="intel-card-primary-actions">
    ${promoted?`<span class="badge green">✓ 已转选题</span><button type="button" class="quiet button-small" data-open="${esc(promoted.id)}">查看脚本 ↗</button>`:`<button type="button" class="button-small" data-media-promote="${esc(i.id)}">＋ 一键转选题</button>`}
    ${structBtn}
   </div>
   <div class="intel-card-secondary-actions">
    <button class="intel-save ${saved?'is-saved':''}" data-${i._provider}-save="${esc(i.id)}" aria-label="${saved?'已收藏':'收藏'}：${esc(i.title)}" ${saved?'disabled':''}>${saved?'已收藏':'收藏'}</button>
    ${ad?adLinks:intelLink(i.url,'查看视频')}
    <button type="button" class="quiet button-small" data-signal-ignore="${esc(i.id)}">忽略</button>
   </div>
  </footer>
 </article>`;
}

function intelVideoCover(i){
 const cover=videoCoverUrl(i);
 return '<div class="intel-video-cover"><span class="intel-video-cover-placeholder">'+(cover?'封面加载中':'暂无封面')+'</span>'+(cover?'<img src="'+esc(cover)+'" alt="'+esc(toSimple(i.title||'视频')+'的封面')+'" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="128" height="96" data-video-cover>':'')+'</div>';
}
document.addEventListener('load',e=>{if(e.target?.hasAttribute?.('data-video-cover'))e.target.parentElement.querySelector('.intel-video-cover-placeholder').hidden=true;},true);
document.addEventListener('error',e=>{if(!e.target?.hasAttribute?.('data-video-cover'))return;const image=e.target;image.parentElement.querySelector('.intel-video-cover-placeholder').textContent='封面暂不可用';image.remove();},true);

function intelVideoRow(i,index){
 const rawTitle=toSimple(i.title||'未返回标题'),title=rawTitle.replace(/#[^\s#]+/gu,'').trim()||rawTitle,saved=rows.some(r=>r.id===i.id&&!r.payload.archived),platform=i.platform==='YouTube'?'YouTube Shorts':i.platform==='Douyin'?'抖音':i.platform==='Xiaohongshu'?'小红书':i.platform||'平台待核实';
 const author=i.author&&!['作者未返回','未返回','未知'].includes(i.author)?toSimple(i.author):'';
 const promoted=intelPromotedTask(i.id),ch=intelResolveChannel(i),cm=intelChannelMeta(ch);
 const scopeBadge=typeof viralScopeBadgeHtml==='function'?viralScopeBadgeHtml(i):'';
 const existingStruct=typeof findStructureForMedia==='function'?findStructureForMedia(i):null;
 const structBtn=existingStruct?'<button type="button" class="quiet button-small" data-structure-detail="'+esc(existingStruct.id)+'">✓ 查看结构</button>':(typeof openViralAnalyzeModal==='function'?'<button type="button" class="quiet button-small" data-viral-analyze="'+esc(i.id)+'">⚡ 拆解结构</button>':'');
 const metric=k=>{const m=reachMetricObservation(i,k);return m.value===null?'未返回':(m.approximate?'约':'')+m.value.toLocaleString('zh-CN');};
 return '<article class="intel-video-row '+(saved?'is-saved':'')+(promoted?' is-promoted':'')+'" data-intel-saved="'+saved+'"><span class="intel-video-number mono" aria-label="列表序号 '+(index+1)+'">'+String(index+1).padStart(2,'0')+'</span>'+intelVideoCover(i)+'<div class="intel-video-copy"><div class="intel-video-source"><span class="badge '+cm.color+'">'+esc(cm.short)+'</span>'+scopeBadge+'<span>'+esc(platform)+'</span>'+(author?'<span class="intel-video-author">'+esc(author)+'</span>':'')+'</div><div class="intel-video-metrics"><span class="intel-metric-pill mono">播放 '+esc(metric('views'))+'</span><span class="intel-metric-pill mono">点赞 '+esc(metric('likes'))+'</span><span class="intel-metric-pill mono">评论 '+esc(metric('comments'))+'</span></div><details class="intel-video-detail"><summary><h3>'+esc(title)+'</h3><span class="intel-video-detail-toggle">详情 <span aria-hidden="true">⌄</span></span></summary><div class="intel-video-detail-body"><p><strong>原始标题</strong><br>'+esc(rawTitle)+'</p><p>来源：'+esc(i.provider||i._provider||'来源待核实')+'<br>作者：'+esc(i.author||'未返回')+'</p><p>播放 '+metric('views')+' · 点赞 '+metric('likes')+'<br>评论 '+metric('comments')+' · 分享 '+metric('shares')+'</p><p>发布时间：'+esc(i.publishedAt?intelDate(i.publishedAt):'未返回')+'<br>采集时间：'+esc(intelDate(i.collectedAt))+'</p><p>原始指标：'+esc(JSON.stringify(i.rawMetrics||{}))+'</p><p>'+esc(i.angle||'原始样本；画面与实际效果待核实。')+'</p></div></details></div><div class="intel-video-actions">'+(promoted?'<span class="badge green">✓ 已转选题</span><button type="button" class="quiet button-small" data-open="'+esc(promoted.id)+'">查看脚本 ↗</button>':'<button type="button" class="button-small" data-media-promote="'+esc(i.id)+'">＋ 一键转选题</button>')+structBtn+intelLink(i.url,'查看视频')+'<div class="intel-video-subactions"><button class="intel-save '+(saved?'is-saved':'')+'" data-'+i._provider+'-save="'+esc(i.id)+'" aria-label="'+(saved?'已收藏':'收藏')+'：'+esc(i.title)+'" '+(saved?'disabled':'')+'>'+(saved?'已收藏':'收藏')+'</button><button type="button" class="quiet button-small" data-signal-ignore="'+esc(i.id)+'">忽略</button></div></div></article>';
}

function intelSavedCard(i){
 const saved=!!i.payload?.signalType,promoted=intelPromotedTask(i.id);
 const ch=intelResolveChannel(i),cm=intelChannelMeta(ch),tag=intelResolveTopicTag(i);
 const excerpt=intelCleanExcerpt(i.payload?.notes||'',i.payload?.title);
 return `<article class="intel-card intel-item ${saved?'is-saved':''} ${promoted?'is-promoted':''}" data-intel-saved="${saved}">
  <div class="intel-card-head">
   <div class="intel-card-badges">
    <span class="badge ${cm.color}">${esc(cm.short)}</span>
    <span class="intel-topic-tag">${saved?'已收藏线索':'我的灵感'} · ${esc(tag)}</span>
   </div>
   <div class="intel-card-source"><span>${esc(inspirationOrigin(i.payload).label)}</span><span class="mono">${esc(i.day||'')}</span></div>
  </div>
  <h3 class="intel-card-title">${esc(toSimple(i.payload?.title||''))}</h3>
  ${excerpt?`<p class="intel-excerpt">${esc(excerpt)}</p>`:''}
  <details class="intel-detail"><summary>查看完整记录与来源</summary><div class="intel-detail-body"><p>${esc(toSimple(i.payload?.notes||''))}</p>${safeLink(i.payload?.source)}</div></details>
  <footer class="intel-item-footer intel-card-footer">
   <div class="intel-card-primary-actions">
    ${promoted?`<span class="badge green">✓ 已转选题</span><button type="button" class="quiet button-small" data-open="${esc(promoted.id)}">查看脚本 ↗</button>`:`<button type="button" class="button-small" data-signal-promote="${esc(i.id)}">＋ 一键转选题</button>`}
   </div>
   <div class="intel-card-secondary-actions">
    <button type="button" class="quiet button-small" data-edit-record="${esc(i.id)}">编辑</button>
    ${saved?`<button type="button" class="quiet button-small" data-signal-unsave="${esc(i.id)}">取消收藏</button>`:''}
   </div>
  </footer>
 </article>`;
}

// Recent intelligence brief helpers retained for Home overview compatibility.
function intelBriefDay(value){const time=Date.parse(value);return Number.isFinite(time)?new Date(time+8*3600000).toISOString().slice(0,10):null;}
function intelHeadlineKey(item){let title=toSimple(String(item.title||''));if(item.publisher&&title.endsWith(' - '+toSimple(item.publisher)))title=title.slice(0,-toSimple(item.publisher).length-3);return title.toLowerCase().replace(/[\s\p{P}]/gu,'');}
function intelTopicLabel(item){const title=toSimple(String(item.title||''));return [
 ['品牌与设计',/asprey|furmanovich|design|designer|品牌|设计|聯名|联名/i],
 ['市场与价格',/auction|price|market|拍卖|成交|价格|行情|市場/i],
 ['产地与贸易',/myanmar|burma|trade|mining|缅甸|緬甸|关税|贸易|矿区|進口|进口/i],
 ['工艺与审美',/carv|craft|polish|雕刻|工艺|加工|抛光|纹理/i],
 ['消费与鉴别',/consumer|treatment|certificate|fake|鉴别|鉴定|证书|假货|消费|维权/i]
 ].find(([,pattern])=>pattern.test(title))?.[0]||'其他报道';}
function buildIntelBrief(items,today){
 const end=Date.parse(today+'T23:59:59.999+08:00'),start=Date.parse(today+'T00:00:00+08:00')-6*86400000,seen=new Set();
 const recent=items.filter(i=>i.type==='news'&&i.publishedAt&&Number.isFinite(Date.parse(i.publishedAt))&&Date.parse(i.publishedAt)>=start&&Date.parse(i.publishedAt)<=end).slice().sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).filter(i=>{const key=intelHeadlineKey(i);if(!key||seen.has(key))return false;seen.add(key);return true;});
 const buckets=new Map();for(const item of recent){const label=intelTopicLabel(item);buckets.set(label,(buckets.get(label)||0)+1);}
 return {items:recent,lead:recent[0]||null,todayCount:recent.filter(i=>intelBriefDay(i.publishedAt)===today).length,topics:[...buckets].map(([label,count])=>({label,count})).sort((a,b)=>b.count-a.count).slice(0,4)};
}
function intelBriefExcerpt(item){let text=toSimple(String(item.summary||'')).trim(),publisher=toSimple(String(item.publisher||''));if(publisher&&text.endsWith(publisher))text=text.slice(0,-publisher.length).trim();return intelHeadlineKey({title:text})===intelHeadlineKey(item)?'':text;}
function intelCreativeLeads(compact=false){
 const raw=compact?signalFeed.items:[...intelSignals('web'),...intelSignals('news'),...intelSignals('discussion')];
 const media=compact?[...reachFeed.items,...socialFeed.items]:intelMedia();
 const list=buildCreativeLeads([...inspirations().filter(i=>compact||(intelMatches(i.payload)&&intelLaneMatch(i))),...raw,...media],{ignored:settings().ignoredSignals||[]});
 return compact?list:list.filter(l=>intelLaneMatch(l.channel));
}
function intelCreativeCard(lead){
 const saved=rows.some(r=>r.id===lead.id&&!r.payload.archived),promoted=intelPromotedTask(lead.id);
 return '<article class="creative-lead creative-lead-'+lead.kind+'"><div class="creative-lead-meta"><span>'+esc(lead.group)+'</span><small>'+esc(lead.publisher)+' · '+esc(lead.publishedAt?intelBriefDay(lead.publishedAt):'日期待核实')+'</small></div><h3>'+esc(toSimple(lead.title))+'</h3><dl><div><dt>依据</dt><dd>'+esc(lead.basis)+'</dd></div><div><dt>选题方向</dt><dd>'+esc(lead.idea)+'</dd></div><div><dt>待补素材</dt><dd>'+esc(lead.missing)+'</dd></div></dl><footer>'+intelLink(lead.url,'核实来源')+'<div class="actions">'+(promoted?'<span class="badge green">已转选题</span>':'<button type="button" class="quiet button-small" data-creative-promote="'+esc(lead.id)+'">一键转选题</button>')+(saved?'<span class="intel-tag">已收录</span>':'<button data-creative-save="'+esc(lead.id)+'">收藏线索</button>')+'</div></footer></article>';
}
function intelBriefPanel(compact=false){
 const leads=intelCreativeLeads(compact),limit=compact?3:4,firsts=creativeLeadGroups.map(g=>leads.find(l=>l.kind===g.id)).filter(Boolean),shown=[...firsts,...leads.filter(l=>!firsts.includes(l))].slice(0,limit);
 return '<section class="intel-brief creative-focus '+(compact?'intel-brief-compact':'')+'" '+(compact?'data-home-intelligence ':'')+'aria-label="创作线索重点"><header class="intel-brief-heading"><div><span class="intel-brief-kicker">翡翠情报 · 创作优先</span><h2>值得做的创作线索<span>先看问题、画面与制作条件</span></h2></div><button class="quiet" data-intel-open="creative">查看全部线索 ↗</button></header><div class="creative-group-tags">'+creativeLeadGroups.map(g=>'<span>'+g.label+' <b>'+leads.filter(l=>l.kind===g.id).length+'</b></span>').join('')+'</div>'+(shown.length?'<div class="creative-lead-grid">'+shown.map(intelCreativeCard).join('')+'</div>':'<div class="intel-brief-empty"><strong>'+(signalLoading?'正在读取创作线索…':'暂无匹配的创作线索')+'</strong><p>补充客户问题、现场观察或已看过的视频参考，核实后再策划。</p><button data-action="quick">＋ 记录灵感</button></div>')+'<div class="intel-brief-note"><span>按观众问题、可拍工艺、故事场景、解压参考排序</span><span>规则建议 · 正文与画面待核实</span></div></section>';
}
function homeIntelligencePanel(){if(!signalInterfaceReady)return '';if(!signalAttempted)queueMicrotask(()=>loadSignals());if(!reachLoaded){reachLoaded=true;queueMicrotask(loadReach);}if(!socialLoaded){socialLoaded=true;queueMicrotask(loadSocial);}return intelBriefPanel(true);}

function refreshSignalSurface(){
 if(view==='inspiration'){
  if(typeof patchSlot==='function'){
   patchSlot('[data-slot="signals-tabs"]',intelTabBarHtml());
   if(patchSlot('[data-slot="signals-body"]',signalsBodyHtml()))return;
  }
  render();
 }else if(view==='home'){
  const panel=document.querySelector('[data-home-intelligence]');
  if(panel)panel.outerHTML=homeIntelligencePanel();
 }
}

function intelLaneOptions(){
 if(typeof channels!=='undefined'&&channels)return [['all','全部产线'],...Object.entries(channels).map(([k,c])=>[k,c.short])];
 return [['all','全部产线'],['factory','真实拍摄'],['calm','翡翠故事'],['ads','解压视频']];
}

function intelUnifiedFeed(){
 const seenKeys=new Set(),seenUrls=new Set(),savedList=[],signalList=[],mediaList=[];
 const normTitle=t=>toSimple(String(t||'')).toLowerCase().replace(/[\s\p{P}]/gu,'');
 const take=(bucket,renderKind,item,rawId,rawTitle,rawUrl,ch,dateVal,kind)=>{
  const tk=normTitle(rawTitle),uk=rawUrl?String(rawUrl).split('#')[0]:'';
  if((uk&&seenUrls.has(uk))||(tk&&seenKeys.has(tk)))return;
  if(signalOnlyUnconverted&&intelPromotedTask(rawId))return;
  if(signalCreativeKind!=='all'&&kind!==signalCreativeKind)return;
  if(uk)seenUrls.add(uk);if(tk)seenKeys.add(tk);
  bucket.push({renderKind,item,id:rawId,title:rawTitle,channel:ch,kind:kind||'other',dateVal:dateVal||''});
 };
 for(const r of inspirations().filter(i=>!i.payload?.signalType&&intelMatches(i.payload)&&intelLaneMatch(i))){
  take(savedList,'saved',r,r.id,r.payload?.title,r.payload?.source,intelResolveChannel(r),r.day||'',typeof creativeLeadKind==='function'?creativeLeadKind(r):null);
 }
 for(const s of intelSignals(null)){
  take(signalList,'signal',s,s.id,s.title,s.url,intelResolveChannel(s),s.publishedAt||s.collectedAt||'',typeof creativeLeadKind==='function'?creativeLeadKind(s):null);
 }
 const rawMedia=intelMedia().filter(i=>intelLaneMatch(i)).slice().sort((a,b)=>{
  const score=m=>(reachMetricObservation(m,'views').value??0)+(reachMetricObservation(m,'likes').value??0)*20+(intelIsAd(m)?500:0)-(intelIsStaleAd(m)?100000:0);
  return score(b)-score(a);
 });
 for(const m of rawMedia){
  const kind=(typeof creativeLeadKind==='function'?creativeLeadKind(m):null)||(intelIsAd(m)?'ad':'viral');
  take(mediaList,'media',m,m.id,m.title,m.url,intelResolveChannel(m),m.publishedAt||m.collectedAt||'',kind);
 }
 if(signalSort==='latest'){
  return [...savedList,...signalList,...mediaList].sort((a,b)=>String(b.dateVal||'').localeCompare(String(a.dateVal||'')));
 }
 signalList.sort((a,b)=>(b.kind!=='other'?1:0)-(a.kind!=='other'?1:0)||String(b.dateVal||'').localeCompare(String(a.dateVal||'')));
 const interleaved=[];
 const maxLen=Math.max(signalList.length,mediaList.length);
 for(let idx=0;idx<maxLen;idx++){
  if(idx<mediaList.length)interleaved.push(mediaList[idx]);
  if(idx<signalList.length)interleaved.push(signalList[idx]);
 }
 return [...savedList,...interleaved];
}

function intelPainItems(){
 const hidden=new Set(settings().ignoredSignals||[]),seen=new Set(),out=[];
 const add=(renderKind,item,id,title,url,dateVal)=>{
  const k=toSimple(String(title||'')).toLowerCase().replace(/[\s\p{P}]/gu,'');
  if(!k||seen.has(k))return;
  if(signalOnlyUnconverted&&intelPromotedTask(id))return;
  const tag=intelResolveTopicTag(item);
  if(signalPainTheme!=='all'&&tag!==signalPainTheme)return;
  seen.add(k);out.push({renderKind,item,id,tag,dateVal:dateVal||''});
 };
 for(const r of inspirations().filter(i=>!i.payload?.archived&&!hidden.has(i.id)&&(i.payload?.origin==='customer'||intelResolveTopicTag(i)==='真假与鉴定'||intelResolveTopicTag(i)==='选购与避坑')&&intelMatches(i.payload)&&intelLaneMatch(i))){
  add('saved',r,r.id,r.payload?.title,r.payload?.source,r.day||'');
 }
 for(const s of intelSignals('discussion')){
  add('signal',s,s.id,s.title,s.url,s.publishedAt||s.collectedAt||'');
 }
 for(const s of intelSignals('web').filter(i=>['真假与鉴定','选购与避坑','定制与圈口'].includes(intelResolveTopicTag(i))||/[?？]|投诉|维权|避坑|真假/.test(toSimple(i.title||'')))){
  add('signal',s,s.id,s.title,s.url,s.publishedAt||s.collectedAt||'');
 }
 return out;
}

function intelHealthSummary(){
 const errs=[signalError,...(signalFeed.errors||[])].filter(Boolean);
 const srcCount=(signalFeed.sources||[]).filter(s=>(Number(s.count)||0)>0).length;
 const mediaCount=intelMedia().length;
 if(signalLoading)return {tone:'amber',label:'正在更新情报源…'};
 if(errs.length)return {tone:'amber',label:`部分来源待检查 (${errs.length})`};
 return {tone:'green',label:`${srcCount} 个文字源 · ${mediaCount} 条样本`};
}

function intelTabBarHtml(){
 const grp=intelActiveFeedGroup();
 const overviewCount=intelUnifiedFeed().length;
 const painCount=intelPainItems().length;
 const mediaCount=intelMedia().filter(i=>intelLaneMatch(i)&&(!signalOnlyUnconverted||!intelPromotedTask(i.id))).length;
 const savedCount=inspirations().filter(i=>intelMatches(i.payload)&&intelLaneMatch(i)&&(!signalOnlyUnconverted||!intelPromotedTask(i.id))).length;
 const health=intelHealthSummary();
 const tab=(id,label,count,active)=>`<button type="button" id="intel-tab-${id}" role="tab" aria-selected="${active}" aria-controls="intel-tabpanel" tabindex="${active?'0':'-1'}" class="intel-tab ${active?'is-active':''}" data-signal-tab="${id}"><span>${label}</span>${count!==null?`<span class="intel-tab-count mono">${count}</span>`:''}</button>`;
 return `<div class="intel-tabs" role="tablist" aria-label="翡翠情报分类导航">
  ${tab('overview','精选线索',overviewCount,grp==='overview')}
  ${tab('discussion','消费者痛点',painCount,grp==='discussion')}
  ${tab('video','视频与广告',mediaCount,grp==='video')}
  ${tab('saved','我的灵感库',savedCount,grp==='saved')}
  <button type="button" id="intel-tab-manage" role="tab" aria-selected="${grp==='manage'}" aria-controls="intel-tabpanel" tabindex="${grp==='manage'?'0':'-1'}" class="intel-tab intel-tab-manage ${grp==='manage'?'is-active':''}" data-signal-tab="manage">
   <span class="intel-health-dot is-${health.tone}" aria-hidden="true"></span>
   <span>来源与采集</span>
  </button>
 </div>`;
}

function intelFilters(){
 const grp=intelActiveFeedGroup();
 return `<div class="intel-filters intel-filterbar">
  <div class="filters intel-lane-pills" role="group" aria-label="情报产线筛选">${intelLaneOptions().map(([k,l])=>`<button type="button" data-signal-lane="${k}" class="${signalLane===k?'selected':''}" aria-pressed="${signalLane===k}">${l}</button>`).join('')}</div>
  <div class="intel-local-search"><span aria-hidden="true">⌕</span><input type="search" data-local-search="signals" aria-label="局部搜索情报" placeholder="搜索标题、痛点、来源…" value="${esc(query)}"></div>
  <div class="actions intel-filter-selects">
   <button type="button" class="intel-toggle-pill ${signalOnlyUnconverted?'is-active':''}" data-signal-unconverted aria-pressed="${signalOnlyUnconverted}">仅看未转化</button>
   ${grp!=='video'?`<label><span class="sr-only">语言</span><select aria-label="语言" class="${signalLanguage!=='all'?'intel-filter-active':''}" data-signal-language><option value="all">全部语言</option>${Object.entries(signalLanguageLabels).map(([k,v])=>`<option value="${k}" ${signalLanguage===k?'selected':''}>${v}</option>`).join('')}</select></label>
   <select aria-label="线索排序" class="${signalSort!=='relevance'?'intel-filter-active':''}" data-signal-sort><option value="relevance" ${signalSort==='relevance'?'selected':''}>综合优先</option><option value="latest" ${signalSort==='latest'?'selected':''}>最新发布</option></select>`:''}
  </div>
 </div>`;
}

function intelSources(){
 const allSources=signalFeed.sources||[];
 const primarySources=allSources.filter(s=>(Number(s.count)||0)>0||/已连接/.test(s.status||''));
 const quietSources=allSources.filter(s=>!primarySources.includes(s));
 const ignoredCount=(settings().ignoredSignals||[]).length;
 return `<div class="intel-source-detail">
  <div class="intel-source-head">
   <div>
    <h2>来源状态与检索词</h2>
    <p class="caption">关键词：${esc((signalFeed.config?.keywords||[]).join('、'))} · 覆盖语言：${esc((signalFeed.config?.languages||[]).map(l=>signalLanguageLabels[l]||l).join('、')||'全部')}</p>
   </div>
   <div class="actions">
    <button type="button" data-signals-config>检索设置</button>
    ${ignoredCount?`<button type="button" class="quiet" data-signal-reset-ignore>恢复已忽略线索 (${ignoredCount})</button>`:''}
   </div>
  </div>
  <div class="intel-source-list">${primarySources.map(s=>`<div class="list-row"><strong>${esc(s.name)}</strong><small class="mono">${esc(s.status)} · ${Number(s.count)||0} 条</small></div>`).join('')||'<p class="caption">暂无活跃检索源记录。</p>'}</div>
  ${quietSources.length?`<details class="intel-quiet-sources"><summary>低频 / 已停用来源（${quietSources.length}）</summary><div class="intel-source-list">${quietSources.map(s=>`<div class="list-row"><strong>${esc(s.name)}</strong><small>${esc(s.status)} · ${Number(s.count)||0} 条</small></div>`).join('')}</div></details>`:''}
  <p class="caption" style="margin-top:14px">公开检索仅用于创作参考；使用前请核实原文与适用地区。</p>
 </div>`;
}

function intelRenderUnifiedEntry(e){
 if(e.renderKind==='saved')return intelSavedCard(e.item);
 if(e.renderKind==='media')return intelMediaCard(e.item);
 return intelSignalCard(e.item);
}

function signalsBodyHtml(){
 const grp=intelActiveFeedGroup();
 const loading=signalLoading&&!signalFeed.updatedAt;
 const empty=()=>intelEmpty(query||signalRegion!=='all'||signalLanguage!=='all'||signalLane!=='all'||signalOnlyUnconverted?'没有符合当前筛选条件的线索，可清空筛选或切换产线查看。':'暂未取得线索，请点击右上角「刷新信息」或前往「来源与采集」检查配置。',loading);
 const health=intelHealthSummary();
 const undoBanner=lastIgnoredSignalId?`<button type="button" class="quiet button-small" data-signal-undo-ignore>↺ 撤销刚才的忽略</button>`:'';

 if(grp==='overview'){
  const baseItems=(()=>{
   const prevKind=signalCreativeKind;
   signalCreativeKind='all';
   const all=intelUnifiedFeed();
   signalCreativeKind=prevKind;
   return all;
  })();
  const entries=intelUnifiedFeed();
  const shown=entries.slice(0,signalFeedLimit);
  const remain=Math.max(0,entries.length-shown.length);
  const kindCounts=Object.fromEntries(creativeLeadGroups.map(g=>[g.id,baseItems.filter(e=>e.kind===g.id).length]));
  const strip=`<div class="intel-summary-strip">
   <div class="intel-subtabs" role="group" aria-label="按内容类型快速筛选">
    <button type="button" class="intel-pill ${signalCreativeKind==='all'?'is-active':''}" data-creative-kind="all">全部精选 <span class="mono">${baseItems.length}</span></button>
    ${creativeLeadGroups.map(g=>`<button type="button" class="intel-pill ${signalCreativeKind===g.id?'is-active':''}" data-creative-kind="${g.id}">${esc(g.label)} <span class="mono">${kindCounts[g.id]||0}</span></button>`).join('')}
   </div>
   <div class="actions">
    ${undoBanner}
    <button type="button" class="intel-health-pill is-${health.tone}" data-signal-tab="sources" title="查看来源与采集状态"><span class="intel-health-dot is-${health.tone}" aria-hidden="true"></span><span>${esc(health.label)}</span></button>
   </div>
  </div>`;
  const grid=shown.length?`<div class="intel-card-grid">${shown.map(intelRenderUnifiedEntry).join('')}</div>`:empty();
  const more=remain?`<div class="intel-more-wrap"><button type="button" class="quiet" data-signal-more>展开更多线索（剩余 <span class="mono">${remain}</span> 条）</button></div>`:'';
  return `${strip}${grid}${more}<p class="intel-compliance-foot">提示：公开摘要与视频样本仅作选题启发，使用前请打开原文核实细节；不以搜索热度代表全平台排名。</p>`;
 }

 if(grp==='discussion'){
  const items=intelPainItems();
  const prevTheme=signalPainTheme;
  signalPainTheme='all';
  const allPain=intelPainItems();
  signalPainTheme=prevTheme;
  const themeBar=`<div class="intel-summary-strip">
   <div class="intel-subtabs" role="group" aria-label="按痛点主题筛选">
    <button type="button" class="intel-pill ${signalPainTheme==='all'?'is-active':''}" data-pain-theme="all">全部主题 <span class="mono">${allPain.length}</span></button>
    ${signalPainThemes.slice(1).map(t=>{
     const cnt=allPain.filter(x=>x.tag===t).length;
     return `<button type="button" class="intel-pill ${signalPainTheme===t?'is-active':''}" data-pain-theme="${esc(t)}">${esc(t)} <span class="mono">${cnt}</span></button>`;
    }).join('')}
   </div>
   <div class="actions">${undoBanner}<button type="button" class="quiet button-small" data-action="quick">＋ 记一条客户疑问</button></div>
  </div>`;
  const listHtml=items.length?`<div class="intel-card-grid">${items.map(x=>x.renderKind==='saved'?intelSavedCard(x.item):intelSignalCard(x.item)).join('')}</div>`:(signalPainTheme==='all'?intelCollectionStatus('discussion'):empty());
  return `${themeBar}${listHtml}<p class="intel-compliance-foot">消费者讨论反映个案体验，核实后作为「真实拍摄」或「翡翠故事」问题切入点。</p>`;
 }

 if(grp==='video'){
  const isAd=signalTab==='ads',isStruct=signalTab==='structures';
  const mediaAll=intelMedia().filter(i=>intelLaneMatch(i)&&(!signalOnlyUnconverted||!intelPromotedTask(i.id)));
  const videos=mediaAll.filter(i=>!intelIsAd(i)),ads=mediaAll.filter(intelIsAd);
  const structCount=typeof viralStructuresList!=='undefined'?viralStructuresList.length:0;
  const scopeVal=typeof viralScopeFilter!=='undefined'?viralScopeFilter:'all';
  const list=(isAd?ads:videos).filter(intelScopeMatches);
  const platforms=[...new Set(list.map(i=>i.platform).filter(Boolean))];
  const filtered=list.filter(i=>socialPlatform==='all'||i.platform===socialPlatform);
  const shown=isAd?filtered.slice().sort((a,b)=>String(b.collectedAt||'').localeCompare(String(a.collectedAt||''))):filtered.slice().sort((a,b)=>{
   if(signalVideoSort==='collectedAt')return String(b.collectedAt||'').localeCompare(String(a.collectedAt||''));
   return (reachMetricObservation(b,signalVideoSort).value??-1)-(reachMetricObservation(a,signalVideoSort).value??-1);
  });
  const staleAds=isAd?shown.filter(i=>intelIsStaleAd(i)):[];
  const fbSource=(typeof reachFeed!=='undefined'&&reachFeed?.facebookSourceUrl)||'https://www.facebook.com/ads/library/';
  const staleBanner=staleAds.length?`<div class="intel-ad-stale-banner" role="status"><div><strong>当前有 ${staleAds.length} 条为 14 天前采集的旧广告快照</strong><p class="caption">Meta 广告库对已停投的非欧盟商业广告会自动下架，点原链接会提示「广告不在广告库中」；本地保存的广告文案仍可用「⚡ 拆解结构」，或点每条卡片的「搜该广告主」看其最新在投广告。</p></div><div class="actions">${typeof reachFeed!=='undefined'&&reachFeed?.local?`<button type="button" class="danger button-small" data-reach-prune-stale>清理这 ${staleAds.length} 条过期快照</button>`:''}<a class="quiet button-small" href="${esc(fbSource)}" target="_blank" rel="noopener noreferrer">打开 FB 实时广告库 ↗</a><button type="button" class="quiet button-small" data-signal-tab="manage">去重新采集最新广告 →</button></div></div>`:'';
  const manualVideos=inspirations().filter(i=>i.payload?.signalType==='video'&&!i.payload?.provider&&intelMatches(i.payload)&&intelLaneMatch(i)&&(!signalOnlyUnconverted||!intelPromotedTask(i.id)));
  const toolbar=`<div class="intel-detail-toolbar">
   <div class="intel-subtabs" role="group" aria-label="样本类型切换">
    <button type="button" class="intel-pill ${!isAd&&!isStruct?'is-active':''}" data-signal-tab="video">爆款视频 <span class="mono">${videos.length}</span></button>
    <button type="button" class="intel-pill ${isAd?'is-active':''}" data-signal-tab="ads">信息流广告 <span class="mono">${ads.length}</span></button>
    <button type="button" class="intel-pill ${isStruct?'is-active':''}" data-signal-tab="structures">⚡ 爆款结构库 <span class="mono">${structCount}</span></button>
   </div>
   <div class="actions">
    ${!isStruct?`<label>平台 <select id="social-platform" class="${socialPlatform!=='all'?'intel-filter-active':''}"><option value="all" ${socialPlatform==='all'?'selected':''}>全部平台</option>${platforms.map(p=>`<option ${socialPlatform===p?'selected':''}>${esc(p)}</option>`).join('')}</select></label>`:''}
    ${!isAd&&!isStruct?`<label>排序 <select data-video-sort class="${signalVideoSort!=='collectedAt'?'intel-filter-active':''}"><option value="views" ${signalVideoSort==='views'?'selected':''}>播放量从高到低</option><option value="likes" ${signalVideoSort==='likes'?'selected':''}>点赞从高到低</option><option value="collectedAt" ${signalVideoSort==='collectedAt'?'selected':''}>最新采集</option></select></label>`:''}
    ${undoBanner}
    ${typeof openViralImportModal==='function'?'<button type="button" class="button-small" data-viral-import>＋ 导入爆款链接</button>':''}
    <button type="button" class="quiet button-small" data-video-signal>登记视频</button>
    <button type="button" class="quiet button-small" data-signal-tab="manage">采集管理 ↗</button>
   </div>
  </div>`;
  if(isStruct){
   return `${toolbar}${typeof viralStructuresLibraryHtml==='function'?viralStructuresLibraryHtml():'<div class="intel-empty">爆款结构库正在加载…</div>'}`;
  }
  const scopeBar=`<div class="intel-summary-strip"><div class="intel-subtabs" role="group" aria-label="行业范围筛选">
   <button type="button" class="intel-pill ${scopeVal==='all'?'is-active':''}" data-viral-scope="all">全部范围</button>
   <button type="button" class="intel-pill ${scopeVal==='cross'?'is-active':''}" data-viral-scope="cross">跨品类爆款 & 广告</button>
   <button type="button" class="intel-pill ${scopeVal==='jade'?'is-active':''}" data-viral-scope="jade">仅翡翠垂类</button>
  </div></div>`;
  return `${toolbar}${scopeBar}${staleBanner}
  <div class="${isAd?'intel-card-grid intel-full-list':'intel-video-list'}">${(isAd?shown.map(intelMediaCard):shown.map(intelVideoRow)).join('')||intelEmpty(reachError||socialError||'没有符合条件的样本，点击右上角「＋ 导入爆款链接」或前往「采集管理」更新。')}</div>
  ${!isAd&&manualVideos.length?`<h2 class="intel-subheading">手动登记的视频线索</h2><div class="intel-card-grid intel-full-list">${manualVideos.map(intelSavedCard).join('')}</div>`:''}
  <p class="intel-compliance-foot">${isAd?'广告样本仅拆解钩子、痛点与咨询结构（借结构不借事实），切勿照搬原商品承诺。':'指标仅展示平台实际返回的数值（缺失显示“未返回”），点击「⚡ 拆解结构」可用本机 Codex 沉淀复用骨架。'}</p>`;
 }

 if(grp==='saved'){
  const allSaved=inspirations().filter(i=>intelMatches(i.payload)&&intelLaneMatch(i));
  const manualOnly=allSaved.filter(i=>!i.payload?.signalType);
  const webSaved=allSaved.filter(i=>!!i.payload?.signalType);
  const unconverted=allSaved.filter(i=>!intelPromotedTask(i.id));
  const converted=allSaved.filter(i=>!!intelPromotedTask(i.id));
  let list=allSaved;
  if(signalSavedFilter==='manual')list=manualOnly;
  else if(signalSavedFilter==='web')list=webSaved;
  else if(signalSavedFilter==='unconverted')list=unconverted;
  else if(signalSavedFilter==='converted')list=converted;
  if(signalOnlyUnconverted)list=list.filter(i=>!intelPromotedTask(i.id));
  return `<div class="intel-summary-strip">
   <div class="intel-subtabs" role="group" aria-label="灵感库状态筛选">
    <button type="button" class="intel-pill ${signalSavedFilter==='all'?'is-active':''}" data-saved-filter="all">全部 <span class="mono">${allSaved.length}</span></button>
    <button type="button" class="intel-pill ${signalSavedFilter==='manual'?'is-active':''}" data-saved-filter="manual">手动记录 <span class="mono">${manualOnly.length}</span></button>
    <button type="button" class="intel-pill ${signalSavedFilter==='web'?'is-active':''}" data-saved-filter="web">已收藏线索 <span class="mono">${webSaved.length}</span></button>
    <button type="button" class="intel-pill ${signalSavedFilter==='unconverted'?'is-active':''}" data-saved-filter="unconverted">待转化 <span class="mono">${unconverted.length}</span></button>
    <button type="button" class="intel-pill ${signalSavedFilter==='converted'?'is-active':''}" data-saved-filter="converted">已转选题 <span class="mono">${converted.length}</span></button>
   </div>
   <div class="actions"><button type="button" class="primary button-small" data-action="quick">＋ 快速记灵感</button></div>
  </div>
  ${list.length?`<div class="intel-card-grid intel-full-list">${list.map(intelSavedCard).join('')}</div>`:'<div class="intel-empty"><strong>还没有匹配的灵感记录</strong><p>把客户问题、现场看到的料子、或收藏的高参考价值视频存到这里，随时一键转入选题池。</p><button type="button" data-action="quick">＋ 快速记灵感</button></div>'}`;
 }

 // Manage & Sources tab
 const sub=signalTab==='sources'?'sources':signalManageSub;
 const errors=[signalError,...(signalFeed.errors||[])].filter(Boolean);
 return `<div class="intel-detail-toolbar">
  <div class="intel-subtabs" role="group" aria-label="采集管理子面板">
   <button type="button" class="intel-pill ${sub==='collector'?'is-active':''}" data-manage-sub="collector">采集工具（Agent-Reach / Apify）</button>
   <button type="button" class="intel-pill ${sub==='sources'?'is-active':''}" data-manage-sub="sources">来源状态与检索词</button>
  </div>
  <div class="actions"><button type="button" class="quiet" data-signals-config>检索设置</button><button type="button" data-signals-refresh ${signalLoading?'disabled':''}>${signalLoading?'正在更新…':'立即刷新文字源'}</button></div>
 </div>
 ${errors.length?`<div class="intel-error" role="status">部分来源未更新（已保留上次缓存）：${esc(errors.join('；'))}</div>`:''}
 ${sub==='sources'?intelSources():(typeof socialPanel==='function'?socialPanel():'<div class="intel-empty">采集面板尚未加载。</div>')}`;
}

function signalsPage(){
 if(['recent','today','creative','web','domestic'].includes(signalTab))signalTab='overview';
 if(signalTab==='manual'){signalTab='saved';signalSavedFilter='manual';}
 if(signalTab==='sources'){signalTab='manage';signalManageSub='sources';}
 if(!signalAttempted)queueMicrotask(()=>loadSignals());
 if(!reachLoaded){reachLoaded=true;queueMicrotask(loadReach);}
 if(!socialLoaded){socialLoaded=true;queueMicrotask(loadSocial);}
 if(typeof viralStructuresLoaded!=='undefined'&&!viralStructuresLoaded&&typeof loadViralStructures==='function')queueMicrotask(()=>loadViralStructures());
 const grp=intelActiveFeedGroup();
 const head=`<div class="page-title intel-page-title"><div><h1>${intelTitles[signalTab]||'翡翠情报'}</h1><p>先按产线筛选高价值线索，核实后一步送入选题池。</p></div><div class="actions"><button class="quiet" data-signals-config>检索设置</button><button data-signals-refresh ${signalLoading?'disabled':''}>${signalLoading?'正在更新…':'刷新信息'}</button><button class="primary" data-action="quick">＋ 记灵感</button></div></div>`;
 return `<section class="page intelligence-page"><div data-slot="signals-tabs">${intelTabBarHtml()}</div>${head}${grp!=='manage'?intelFilters():''}<div data-slot="signals-body" id="intel-tabpanel" role="tabpanel" aria-labelledby="intel-tab-${grp}">${signalsBodyHtml()}</div></section>`;
}

function intelSyncSignalsView(){
 if(typeof patchSlot==='function'){
  patchSlot('[data-slot="signals-tabs"]',intelTabBarHtml());
  const panel=typeof document!=='undefined'?document.getElementById?.('intel-tabpanel'):null;
  if(panel)panel.setAttribute?.('aria-labelledby','intel-tab-'+intelActiveFeedGroup());
  if(patchSlot('[data-slot="signals-body"]',signalsBodyHtml())){
   if(typeof syncNavState==='function')syncNavState();
   return true;
  }
 }
 if(typeof render==='function')render();
 return false;
}

function intelSwitchTab(next,focusTab=false){
 if(next==='sources'){signalTab='manage';signalManageSub='sources';}
 else{signalTab=next;if(next==='manage'&&focusTab)signalManageSub='collector';}
 if(['ads','video','manage'].includes(signalTab))socialPlatform='all';
 const grp=intelActiveFeedGroup();
 const tabsWrap=typeof document!=='undefined'?document.querySelector?.('[data-slot="signals-tabs"]'):null;
 const bodyEl=typeof document!=='undefined'?document.querySelector?.('[data-slot="signals-body"]'):null;
 const pageEl=typeof document!=='undefined'?document.querySelector?.('.intelligence-page'):null;
 if(tabsWrap&&bodyEl&&pageEl){
  for(const el of (tabsWrap.querySelectorAll?.('[role="tab"]')||[])){
   const active=el.dataset?.signalTab===grp;
   el.classList?.toggle('is-active',active);
   el.setAttribute?.('aria-selected',String(active));
   el.setAttribute?.('tabindex',active?'0':'-1');
  }
  const h1=pageEl.querySelector?.('.intel-page-title h1');
  if(h1)h1.textContent=intelTitles[signalTab]||'翡翠情报';
  const existingFilter=pageEl.querySelector?.('.intel-filterbar');
  if(grp==='manage'&&existingFilter)existingFilter.remove?.();
  else if(grp!=='manage'&&existingFilter)existingFilter.outerHTML=intelFilters();
  else if(grp!=='manage'&&!existingFilter)bodyEl.insertAdjacentHTML?.('beforebegin',intelFilters());
  bodyEl.setAttribute?.('aria-labelledby','intel-tab-'+grp);
  bodyEl.innerHTML=signalsBodyHtml();
  if(typeof syncNavState==='function')syncNavState();
 }else if(typeof render==='function'){
  render();
 }
 if(focusTab&&typeof document!=='undefined')document.getElementById?.('intel-tab-'+grp)?.focus?.();
}

document.addEventListener('keydown',e=>{
 const tab=e.target?.closest?.('.intel-tabs [role="tab"]');if(!tab)return;
 if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;
 const tabs=['overview','discussion','video','saved','manage'];
 const idx=tabs.indexOf(tab.dataset?.signalTab);if(idx<0)return;
 e.preventDefault?.();
 const nextIdx=e.key==='Home'?0:e.key==='End'?tabs.length-1:e.key==='ArrowRight'?(idx+1)%tabs.length:(idx-1+tabs.length)%tabs.length;
 intelSwitchTab(tabs[nextIdx],true);
});

document.addEventListener('click',async e=>{
 const button=e.target.closest('button');
 if(!button)return;
 if(button.dataset.signalLane){
  signalLane=button.dataset.signalLane;
  signalFeedLimit=18;
  document.querySelectorAll('[data-signal-lane]').forEach(el=>{
   const on=el.dataset.signalLane===signalLane;
   el.classList.toggle('selected',on);
   el.setAttribute('aria-pressed',String(on));
  });
  intelSyncSignalsView();
  return;
 }
 if(button.hasAttribute('data-signal-unconverted')){
  signalOnlyUnconverted=!signalOnlyUnconverted;
  button.classList.toggle('is-active',signalOnlyUnconverted);
  button.setAttribute('aria-pressed',String(signalOnlyUnconverted));
  intelSyncSignalsView();
  return;
 }
 if(button.dataset.creativeKind){signalCreativeKind=button.dataset.creativeKind;signalFeedLimit=18;intelSyncSignalsView();return;}
 if(button.dataset.painTheme){signalPainTheme=button.dataset.painTheme;intelSyncSignalsView();return;}
 if(button.dataset.savedFilter){signalSavedFilter=button.dataset.savedFilter;intelSyncSignalsView();return;}
 if(button.dataset.manageSub){signalManageSub=button.dataset.manageSub;signalTab='manage';intelSyncSignalsView();return;}
 if(button.hasAttribute('data-signal-more')){signalFeedLimit+=18;intelSyncSignalsView();return;}
 if(button.dataset.signalTab){
  intelSwitchTab(button.dataset.signalTab,!!button.closest?.('.intel-tabs'));
  return;
 }
 if(button.hasAttribute('data-signals-refresh')){loadSignals(true);loadReach();loadSocial();return;}
 if(button.dataset.signalSave){
  const signal=signalFeed.items.find(i=>i.id===button.dataset.signalSave);
  if(!signal)return;
  button.disabled=true;
  try{await storeSignal(signal);intelSyncSignalsView();toast('已收藏线索，可随时转为选题');}
  catch(err){toast(err.message);button.disabled=false;}
  return;
 }
 if(button.hasAttribute('data-video-signal')){
  modal(`<form id="video-signal-form"><h2>登记短视频线索</h2><div class="field"><label for="vsig-title">标题 / 看到的内容</label><input id="vsig-title" name="title" required maxlength="200"></div><div class="modal-grid"><div class="field"><label for="vsig-platform">平台</label><select id="vsig-platform" name="platform"><option>小红书</option><option>抖音</option><option>Facebook</option><option>TikTok</option><option>YouTube</option></select></div><div class="field"><label for="vsig-channel">建议产线</label><select id="vsig-channel" name="channel"><option value="factory">真实拍摄</option><option value="calm">翡翠故事</option><option value="ads">解压视频</option></select></div></div><div class="field"><label for="vsig-source">视频链接</label><input id="vsig-source" name="source" type="url" required placeholder="https://..."></div><div class="field"><label for="vsig-notes">实际看到的指标与采集日期</label><textarea id="vsig-notes" name="notes" placeholder="例如：点赞 320，评论 18，2026-12-04 观察；不要填写推测数据。" required></textarea></div><div class="modal-footer"><button type="button" data-action="close-modal">取消</button><button class="primary">保存线索</button></div></form>`);
 }
});

document.addEventListener('input',e=>{
 if(e.target.dataset.localSearch!=='signals')return;
 query=e.target.value;
 const top=document.querySelector('#search');
 if(top&&top.value!==query)top.value=query;
 clearTimeout(e.target._localTimer);
 e.target._localTimer=setTimeout(()=>{intelSyncSignalsView();},160);
});

document.addEventListener('submit',async e=>{
 if(e.target.id!=='video-signal-form')return;
 e.preventDefault();
 const data=Object.fromEntries(new FormData(e.target));
 try{
  const url=new URL(data.source);
  if(!/^https?:$/i.test(url.protocol))throw Error('请填写有效的 HTTP/HTTPS 视频链接');
  const record={id:uid('video-signal'),kind:'inspiration',day:TODAY,payload:{...data,channel:data.channel||'factory',signalType:'video',collectedAt:new Date().toISOString()}};
  await saveItem(record);rows.unshift(record);$('#modal').close();signalTab='video';render();toast('已登记视频线索');
 }catch(err){toast(err.message);}
});

setInterval(()=>{if(['home','inspiration'].includes(view)&&!signalLoading)loadSignals();},300000);

async function storeSignal(signal){
 let existing=rows.find(r=>r.id===signal.id);
 if(existing){
  if(existing.payload.archived){
   const restored={...existing,payload:{...existing.payload,archived:false}};
   await saveItem(restored);rows[rows.indexOf(existing)]=restored;return restored;
  }
  return existing;
 }
 const record={
  id:signal.id,
  kind:'inspiration',
  day:signal.date||TODAY,
  payload:{
   title:toSimple(signal.title),
   notes:(signal.summary?toSimple(signal.summary)+'\n':'')+(signal.angle?toSimple(signal.angle)+'\n':'')+'搜索摘要与原文待核实。',
   source:signal.url||'',
   channel:signal.suggestedChannel||intelResolveChannel(signal),
   signalType:signal.type||'web',
   publisher:signal.publisher||signal.platform||'',
   publishedAt:signal.publishedAt||null,
   collectedAt:signal.collectedAt||signalFeed.updatedAt||new Date().toISOString()
  }
 };
 await saveItem(record);rows.unshift(record);return record;
}

async function promoteSignalInline(channel,title,notes,inspirationSource){
 const count=intelTasksList().filter(t=>t.day===day).length;
 const t=defaultTask(channel||'factory',toSimple(title),count,day);
 t.payload.notes=notes||'';
 t.payload.inspirationSource=inspirationSource;
 rows.unshift(t);
 await saveItem(t);
 if(view==='inspiration'&&intelSyncSignalsView()){
  toast('已一键转为选题 · 已加入选题池');
  return t;
 }
 if(view==='home'&&typeof patchSlot==='function'){
  patchSlot('[data-slot="home-unconverted-leads"]',typeof homeUnconvertedLeadsHtml==='function'?homeUnconvertedLeadsHtml():'');
  patchSlot('[data-slot="home-schedule-body"]',typeof homeScheduleBody==='function'?homeScheduleBody():'');
  if(typeof homeQuotaCardsHtml==='function'&&typeof homeDayItems==='function')patchSlot('[data-slot="home-quota-cards"]',homeQuotaCardsHtml(homeDayItems()));
  if(typeof syncNavState==='function')syncNavState();
  toast('已一键转为今日选题');
  return t;
 }
 selected=t.id;view='editor';editorTab='script';render();
 toast('已转为选题');
 return t;
}

document.addEventListener('click',async e=>{
 const b=e.target.closest('button');
 if(!b)return;
 try{
  if(b.hasAttribute('data-signals-config')){
   if(!signalFeed.config)throw Error('请等待当前来源配置载入完成');
   const c=signalFeed.config;
   modal(`<form id="signal-config-form"><h2>翡翠情报 · 检索设置</h2><p class="caption">公开索引与定向检索；地区是搜索范围，实际地区需核实。</p><h3>检索地区</h3><div class="grid-two">${Object.entries(signalRegionLabels).map(([k,l])=>`<label class="check"><input type="checkbox" name="regions" value="${k}" ${c.regions.includes(k)?'checked':''}>${l}</label>`).join('')}</div><h3>语言</h3>${Object.entries(signalLanguageLabels).map(([k,l])=>`<label class="check"><input type="checkbox" name="languages" value="${k}" ${c.languages.includes(k)?'checked':''}>${l}</label>`).join('')}<div class="field"><label for="sigcfg-keywords">关键词（每行一个，最多30个）</label><textarea id="sigcfg-keywords" name="keywords" rows="6">${esc(c.keywords.join('\n'))}</textarea></div><div class="field"><label for="sigcfg-exclude">排除词（每行一个）</label><textarea id="sigcfg-exclude" name="exclude" rows="3">${esc(c.exclude.join('\n'))}</textarea></div><label class="check"><input name="domesticEnabled" type="checkbox" ${c.domesticEnabled!==false?'checked':''}>启用国内平台线索：抖音与B站热搜（需选中国大陆）</label><label class="check"><input name="webEnabled" type="checkbox" ${c.webEnabled?'checked':''}>启用 Agent-Reach / Exa 定向网页检索：媒体、公众号、消费者讨论</label><div class="modal-footer"><button type="button" data-action="close-modal">取消</button><button class="primary">保存并刷新</button></div></form>`);
  }
  if(b.dataset.signalIgnore){
   const record=rows.find(r=>r.id==='settings');if(!record)throw Error('工作台设置尚未载入');
   const targetId=b.dataset.signalIgnore;
   record.payload.ignoredSignals=[...new Set([...(record.payload.ignoredSignals||[]),targetId])];
   lastIgnoredSignalId=targetId;
   await saveItem(record);
   intelSyncSignalsView();
   toast('已忽略该线索（可在上方撤销）');
  }
  if(b.hasAttribute('data-signal-undo-ignore')){
   const record=rows.find(r=>r.id==='settings');if(!record)throw Error('工作台设置尚未载入');
   record.payload.ignoredSignals=(record.payload.ignoredSignals||[]).filter(id=>id!==lastIgnoredSignalId);
   lastIgnoredSignalId='';
   await saveItem(record);
   intelSyncSignalsView();
   toast('已恢复刚才忽略的线索');
  }
  if(b.hasAttribute('data-signal-reset-ignore')){
   const record=rows.find(r=>r.id==='settings');if(!record)throw Error('工作台设置尚未载入');
   record.payload.ignoredSignals=[];lastIgnoredSignalId='';
   await saveItem(record);
   intelSyncSignalsView();
   toast('已重新显示全部忽略线索');
  }
  if(b.dataset.signalTopic){
   const signal=signalFeed.items.find(i=>i.id===b.dataset.signalTopic);if(!signal)return;
   const ch=signal.suggestedChannel||intelResolveChannel(signal);
   const i=await storeSignal({...signal,suggestedChannel:ch});
   await promoteSignalInline(ch,i.payload.title,i.payload.notes,{id:i.id,title:i.payload.title,origin:signal.type||'web',source:signal.url});
  }
  if(b.dataset.mediaPromote){
   const m=intelMedia().find(x=>x.id===b.dataset.mediaPromote);if(!m)return;
   const ch=intelResolveChannel(m);
   const i=await storeSignal({id:m.id,title:m.title,url:m.url,type:intelIsAd(m)?'ad':'video',publisher:m.platform,platform:m.platform,publishedAt:m.publishedAt,collectedAt:m.collectedAt,suggestedChannel:ch,summary:m.rawMetrics?`平台样本指标：${JSON.stringify(m.rawMetrics)}`:'',angle:m.angle||'视频/广告样本参考；画面与效果待核实。'});
   await promoteSignalInline(ch,i.payload.title,i.payload.notes,{id:i.id,title:i.payload.title,origin:intelIsAd(m)?'ad':'video',source:m.url||''});
  }
  if(b.dataset.signalPromote){
   const i=rows.find(r=>r.id===b.dataset.signalPromote);if(!i)return;
   const ch=intelResolveChannel(i);
   const origin=typeof inspirationOrigin==='function'?inspirationOrigin(i.payload).key:(i.payload.origin||'manual');
   await promoteSignalInline(ch,i.payload.title,i.payload.notes,{id:i.id,title:i.payload.title,origin,source:i.payload.source||''});
  }
  if(b.dataset.creativePromote){
   const lead=intelCreativeLeads(view==='home').find(l=>l.id===b.dataset.creativePromote);if(!lead)return;
   const i=await storeSignal({id:lead.id,title:lead.title,url:lead.url,type:lead.source?.contentType==='video'||lead.source?.platform?'video':'web',publisher:lead.publisher,publishedAt:lead.publishedAt,collectedAt:lead.collectedAt,suggestedChannel:lead.channel,summary:lead.summary||'',angle:lead.basis+'\n选题方向（规则建议）：'+lead.idea+'\n待补素材：'+lead.missing});
   await promoteSignalInline(lead.channel||'factory',i.payload.title,i.payload.notes,{id:i.id,title:i.payload.title,origin:i.payload.signalType||'web',source:lead.url||''});
  }
 }catch(err){toast(err.message);}
});

document.addEventListener('change',e=>{
 if(e.target.hasAttribute('data-signal-region'))signalRegion=e.target.value;
 else if(e.target.hasAttribute('data-signal-language'))signalLanguage=e.target.value;
 else if(e.target.hasAttribute('data-signal-sort'))signalSort=e.target.value;
 else if(e.target.hasAttribute('data-video-sort'))signalVideoSort=e.target.value;
 else return;
 intelSyncSignalsView();
});

document.addEventListener('submit',async e=>{
 if(e.target.id!=='signal-config-form')return;
 e.preventDefault();
 const f=new FormData(e.target);
 try{
  const split=name=>String(f.get(name)||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const config={regions:f.getAll('regions'),languages:f.getAll('languages'),keywords:split('keywords'),exclude:split('exclude'),domesticEnabled:f.has('domesticEnabled'),webEnabled:f.has('webEnabled')};
  signalFeed.config=(await api('signals/config','POST',config)).config;
  $('#modal').close();signalRegion='all';signalLanguage='all';
  await loadSignals(true);toast('检索设置已保存并已重新检索');
 }catch(err){toast(err.message);}
});

document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-signal-unsave]');if(!b)return;
 b.disabled=true;
 try{
  await flush();
  const item=rows.find(r=>r.id===b.dataset.signalUnsave);if(!item||item.kind!=='inspiration')return;
  const archived={...item,payload:{...item.payload,archived:true}};
  await saveItem(archived);rows[rows.indexOf(item)]=archived;
  intelSyncSignalsView();toast('已取消收藏');
 }catch(err){toast(err.message);}finally{b.disabled=false;}
});

document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-intel-open]');if(!b)return;
 await flush();
 const target=b.dataset.intelOpen;
 signalTab=['creative','recent','today'].includes(target)?'overview':target;
 view='inspiration';query='';render();
});

document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-creative-save]');if(!b)return;
 const lead=intelCreativeLeads(true).find(l=>l.id===b.dataset.creativeSave);if(!lead)return;
 b.disabled=true;
 try{
  await storeSignal({id:lead.id,title:lead.title,url:lead.url,type:lead.source?.contentType==='video'||lead.source?.platform?'video':'web',publisher:lead.publisher,publishedAt:lead.publishedAt,collectedAt:lead.collectedAt,suggestedChannel:lead.channel,summary:lead.summary||'',angle:lead.basis+'\n选题方向（规则建议）：'+lead.idea+'\n待补素材：'+lead.missing});
  intelSyncSignalsView();toast('已收藏，核实来源后可转为选题');
 }catch(err){toast(err.message);b.disabled=false;}
});
