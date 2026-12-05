const reachBrowserNames={'5kjhjbpq':'Codex 右侧浏览器','8ae9ywxk':'系统 Chrome'};
const reachPlatformNames={TikTok:'TikTok',Facebook:'Facebook 广告库',YouTube:'YouTube Shorts',Douyin:'抖音',Xiaohongshu:'小红书'};
const reachAllPlatforms=['TikTok','Facebook','YouTube','Douyin','Xiaohongshu'];
const reachProfileLabel=id=>reachBrowserNames[id]?reachBrowserNames[id]+'（'+id+'）':id;
let reachFeed={items:[],settings:{profile:'',keywords:['翡翠','翡翠訂製','翡翠加工'],viralKeywords:['高客单 定制 口播','首饰 礼赠 避坑','手工 工艺 故事'],facebookQuery:'珠宝翡翠',facebookQueries:['珠宝翡翠','珠宝首饰 定制','礼物 定制'],platforms:['TikTok','Facebook','YouTube','Douyin','Xiaohongshu'],crossCategory:true,limit:10,intervalHours:6,enabled:false},connection:{profiles:[]},local:false,busy:false},reachLoaded=false,reachError='',socialProvider='reach';

async function loadReach(){try{reachFeed=await api('reach');reachError='';}catch{reachError='Agent-Reach在本地工作台运行。';}reachLoaded=true;if(view==='inspiration')render();else if(view==='home'&&typeof refreshSignalSurface==='function')refreshSignalSurface();}
function socialPanel(){return `<div class="tabbar" style="margin:16px 0"><button data-social-provider="reach" class="${socialProvider==='reach'?'on':''}">Agent-Reach · 5平台爆款与广告采集</button><button data-social-provider="apify" class="${socialProvider==='apify'?'on':''}">Apify · 备用采集</button></div>`+(socialProvider==='reach'?reachPanel():apifySocialPanel());}

function reachStatusCard(feed){
 const s=feed.settings,c=feed.connection,p=feed.progress,connected=!!s.profile&&c.profiles.some(x=>x.id===s.profile);
 const label=feed.busy?'搜索进行中':feed.checking?'检查连接中':!s.profile?'待选择浏览器':!connected?'浏览器未连接':feed.errors?.length?'上次搜索有失败':'可开始搜索';
 const detail=feed.busy?(p?.platform?`正在搜索 ${reachPlatformNames[p.platform]||p.platform} · ${p.keyword}`:'正在准备搜索…'):reachError||(!connected?'请检查连接并选择可用浏览器。':feed.lastAttempt?'本轮搜索已结束，可查看各平台结果与错误详情。':'点击“搜索 5 平台爆款与广告”开始采集。');
 const activePlatforms=(s.platforms||reachAllPlatforms).map(k=>reachPlatformNames[k]||k).join(' / ');
 return `<section class="reach-status-card"><div class="reach-status-head"><strong>Agent-Reach ${esc(c.version?.replace(/^Agent Reach v?/,'')||'1.5.0')}</strong><span class="reach-status-pill ${feed.busy?'running':connected?'ready':'waiting'}">${feed.busy?'<span class="reach-status-dot"></span>':''}${esc(label)}</span></div><h3>${esc(detail)}</h3><div class="reach-status-meta"><span>浏览器：${esc(s.profile?reachProfileLabel(s.profile):'未选择')}</span><span>覆盖平台：${esc(activePlatforms)}</span><span>跨品类模式：${s.crossCategory!==false?'已开启（不限翡翠）':'仅翡翠垂类'}</span><span>定时搜索：${s.enabled?'每'+s.intervalHours+'小时':'关闭'}</span>${feed.busy&&p?`<span>已完成 ${p.completed}/${p.total} 个检索 · 匹配 ${p.matched} 条</span>`:''}</div><details><summary>5 平台采集范围与数据说明</summary><p>海外：Facebook 广告资料库（投放中，全部地区与媒体，支持跨品类广告词）、TikTok 视频、YouTube Shorts。</p><p>国内：抖音视频搜索、小红书高赞视频搜索（需在已连接的 Chrome 中登录对应平台）。</p><p>仅展示实际返回的数据；跨品类样本只借结构骨架，禁止照搬原商品事实。</p></details></section>`;
}

function reachPanel(){
 if(!reachLoaded){reachLoaded=true;queueMicrotask(loadReach);}
 const c=reachFeed.connection,s=reachFeed.settings;
 const date=v=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Taipei',hour12:false}):'尚未取得';
 const metricLabel=(i,k)=>{const v=reachMetricObservation(i,k);return v.value===null?'未返回':(v.approximate?'约':'')+v.value.toLocaleString('zh-CN');};
 const scoped=reachFeed.items.filter(i=>socialPlatform==='all'||i.platform===socialPlatform);
 const sortKeys=['views','likes','comments','shares'].filter(k=>scoped.some(i=>reachMetricObservation(i,k).value!==null));
 if(!sortKeys.includes(socialSort))socialSort=sortKeys[0]||'collectedAt';
 const items=reachFeed.items.filter(i=>(socialPlatform==='all'||i.platform===socialPlatform)&&(!query||JSON.stringify(i).includes(query))).sort((a,b)=>socialSort==='collectedAt'?String(b.collectedAt||'').localeCompare(String(a.collectedAt||'')):(reachMetricObservation(b,socialSort).value??-1)-(reachMetricObservation(a,socialSort).value??-1));
 const resultPairs=[['TikTok',c.tiktokResult],['Facebook 广告库',c.facebookResult],['YouTube Shorts',c.youtubeResult],['抖音',c.douyinResult],['小红书',c.xiaohongshuResult]];
 return `${reachStatusCard(reachFeed)}<div class="actions"><a class="button-small" href="${esc(reachFeed.facebookSourceUrl||'https://www.facebook.com/ads/library/')}" target="_blank" rel="noopener noreferrer">打开Facebook广告资料库</a></div><div class="actions" style="margin:16px 0"><button data-reach-check ${reachFeed.busy?'disabled':''}>检查Agent-Reach连接</button><button data-reach-config>5平台与跨品类设置</button><button data-reach-reload>更新搜索状态</button><button data-reach-run ${!s.profile||!c.profiles.some(p=>p.id===s.profile)||reachFeed.busy?'disabled':''}>搜索 5 平台爆款与广告</button></div><p class="caption">连接检查：${esc(date(c.checkedAt))} · 已连接配置：${c.profiles.map(p=>esc(reachProfileLabel(p.id))).join('、')||(c.checkedAt?'未发现已连接配置':'尚未检查')}<br>选定配置：${esc(s.profile?reachProfileLabel(s.profile):'未选择')} · 最近结果：${esc(date(reachFeed.updatedAt))}<br>${esc(c.message||'请先检查本机安装与浏览器连接。')}<br>最近成功读取：${resultPairs.map(([name,result])=>esc(name+'：'+(result?result.matched+'条匹配 / '+result.returned+'条返回':'未运行'))).join(' · ')}</p>${reachFeed.errors?.length?`<div class="note amber"><strong>上次搜索错误（${esc(date(reachFeed.lastErrorAt||reachFeed.lastAttempt))}；不代表本次连接检查失败）</strong><br>${esc(reachFeed.errors.join('；'))}</div>`:''}<div class="actions" style="margin:16px 0"><label>平台 <select id="social-platform"><option value="all" ${socialPlatform==='all'?'selected':''}>全部</option>${reachAllPlatforms.map(p=>`<option value="${p}" ${socialPlatform===p?'selected':''}>${esc(reachPlatformNames[p]||p)}</option>`).join('')}</select></label><label>视频样本排序 <select id="social-sort"><option value="collectedAt" ${socialSort==='collectedAt'?'selected':''}>采集时间</option>${[['views','播放量'],['likes','点赞'],['comments','评论'],['shares','分享']].map(([k,l])=>`<option value="${k}" ${socialSort===k?'selected':''} ${sortKeys.includes(k)?'':'disabled'}>${l}${sortKeys.includes(k)?'':'（无数据）'}</option>`).join('')}</select></label></div>${reachAllPlatforms.filter(p=>socialPlatform==='all'||socialPlatform===p).map(p=>`<div class="section-head"><h2>${esc(reachPlatformNames[p]||p)} · ${p==='Facebook'?'广告资料库参考':'爆款样本'}</h2></div><div class="grid-two">${items.filter(i=>i.platform===p).map(i=>{const isStaleFb=p==='Facebook'&&typeof intelIsStaleAd==='function'&&intelIsStaleAd(i);const fbFallback=p==='Facebook'&&typeof intelAdFallbackSearchUrl==='function'?intelAdFallbackSearchUrl(i):'';return `<article class="entry-card"><div class="viral-structure-badges">${typeof viralScopeBadgeHtml==='function'?viralScopeBadgeHtml(i):''}<span class="badge blue">${esc(i.provider)} · ${i.contentType==='ad'?'广告参考':i.contentType==='shorts'?'YouTube Shorts':'视频'}</span></div><h3>${esc(i.title)}</h3><p class="caption">${esc(i.author)}</p>${p!=='Facebook'?`<p class="mono">播放 ${metricLabel(i,'views')} · 点赞 ${metricLabel(i,'likes')} · 评论 ${metricLabel(i,'comments')} · 分享 ${metricLabel(i,'shares')}</p>`:`<p class="caption">资料库编号：${esc(i.adId||'未返回')} · ${esc(isStaleFb?'历史快照（可能已停投）':(i.adStatus||'未返回'))}<br>开始投放：${esc(i.startedAt||'未返回')} · ${esc(i.format||'未返回')}</p>`}<p class="caption">采集时间：${esc(date(i.collectedAt))}</p><p class="muted">${esc(i.angle)}</p><div class="actions"><a class="button-small" target="_blank" rel="noopener noreferrer" href="${esc(i.url)}">打开来源</a>${fbFallback?`<a class="button-small quiet" target="_blank" rel="noopener noreferrer" href="${esc(fbFallback)}">搜该广告主</a>`:''}${typeof openViralAnalyzeModal==='function'?`<button type="button" class="button-small" data-viral-analyze="${esc(i.id)}">⚡ 拆解结构</button>`:''}<button data-reach-save="${esc(i.id)}">${rows.some(r=>r.id===i.id)?'已存入灵感':'存为灵感'}</button></div></article>`;}).join('')||'<div class="empty">尚无该平台样本，可点击「搜索 5 平台爆款与广告」或在视频页直接「＋ 导入爆款链接」。</div>'}</div>`).join('')}`;
}

document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.socialProvider){socialProvider=b.dataset.socialProvider;render();}
 if(b.hasAttribute('data-reach-reload'))loadReach();
 if(b.hasAttribute('data-reach-check')||b.hasAttribute('data-reach-run')){b.disabled=true;try{reachFeed=await api(b.hasAttribute('data-reach-check')?'reach/check':'reach/run','POST',{});render();toast(b.hasAttribute('data-reach-check')?(reachFeed.connection.profiles.length?'连接已检查，发现'+reachFeed.connection.profiles.length+'个浏览器配置；请选择后再搜索':'后台已检查，尚未发现浏览器扩展连接'):'已启动 5 平台本地搜索');}catch(err){toast(err.message);b.disabled=false;}}
 if(b.hasAttribute('data-reach-prune-stale')){
  const ok=typeof confirmDialog==='function'
   ?await confirmDialog({title:'清理过期广告快照？',body:'将从本地采集缓存中移除超过 14 天的旧 Facebook 广告快照。已收藏到灵感库的记录和已拆解的爆款结构都会保留。',confirmLabel:'清理过期快照'})
   :(typeof confirm==='function'?confirm('确认清理超过 14 天的过期 Facebook 广告快照？'):true);
  if(!ok)return;
  b.disabled=true;
  try{
   const res=await api('reach/prune-stale-ads','POST',{maxDays:14});
   reachFeed=res;
   if(typeof refreshSignalSurface==='function'&&view==='inspiration')refreshSignalSurface();
   else render();
   toast(res.removed?'已清理 '+res.removed+' 条过期广告快照（已收藏灵感和已拆解结构均已保留）':'没有需要清理的过期广告快照');
  }catch(err){b.disabled=false;toast(err.message);}
  return;
 }
 if(b.hasAttribute('data-reach-config')){
  if(!reachFeed.local){toast('请在本地工作台配置');return;}
  const s=reachFeed.settings;
  const activeSet=new Set(s.platforms||reachAllPlatforms);
  modal(`<form id="reach-config-form"><h2>Agent-Reach · 5 平台与跨品类采集设置</h2><p class="caption">支持海外（Facebook 广告库 / TikTok / YouTube）+ 国内（抖音 / 小红书）；开启跨品类后将采集非翡翠行业的高互动爆款与广告结构。</p><div class="field"><label for="reach-profile">浏览器配置</label><select id="reach-profile" name="profile"><option value="">暂不选择</option>${s.profile&&!reachFeed.connection.profiles.some(p=>p.id===s.profile)?`<option value="${esc(s.profile)}" selected>${esc(reachProfileLabel(s.profile))}（暂未连接，保留原设置）</option>`:''}${reachFeed.connection.profiles.map(p=>`<option value="${esc(p.id)}" ${s.profile===p.id?'selected':''}>${esc(reachProfileLabel(p.id))}</option>`).join('')}</select></div><fieldset class="field field-group"><legend class="field-label">采集平台（全覆盖或按需勾选）</legend><div class="actions">${reachAllPlatforms.map(p=>`<label class="check"><input type="checkbox" name="platforms" value="${p}" ${activeSet.has(p)?'checked':''}>${esc(reachPlatformNames[p]||p)}</label>`).join('')}</div></fieldset><label class="check"><input type="checkbox" name="crossCategory" ${s.crossCategory!==false?'checked':''}> 启用跨品类爆款与信息流广告采集（不局限于翡翠关键词）</label><div class="modal-grid" style="margin-top:10px"><div class="field"><label for="reach-keywords">翡翠垂类关键词（每行 1 个，1–3 个）</label><textarea id="reach-keywords" name="keywords" rows="3" required>${esc((s.keywords||[]).join('\n'))}</textarea></div><div class="field"><label for="reach-viral-keywords">跨品类爆款关键词（每行 1 个，最多 6 个）</label><textarea id="reach-viral-keywords" name="viralKeywords" rows="3">${esc((s.viralKeywords||[]).join('\n'))}</textarea></div></div><div class="field"><label for="fb-ad-queries">Facebook 广告资料库关键词（每行 1 个，1–4 个，不限行业）</label><textarea id="fb-ad-queries" name="facebookQueries" rows="2" required>${esc((s.facebookQueries||[s.facebookQuery||'珠宝翡翠']).join('\n'))}</textarea></div><div class="modal-grid"><div class="field"><label for="reach-limit">每平台每关键词最多结果</label><input id="reach-limit" name="limit" type="number" min="1" max="20" value="${s.limit}" required></div><div class="field"><label for="reach-interval">采集间隔</label><select id="reach-interval" name="intervalHours">${[6,12,24].map(h=>`<option value="${h}" ${s.intervalHours===h?'selected':''}>${h}小时</option>`).join('')}</select></div></div><label class="check"><input name="enabled" type="checkbox" ${s.enabled?'checked':''}> 启用定时搜索（本地服务、Chrome和平台登录须可用）</label><div class="modal-footer"><button type="button" data-action="close-modal">取消</button><button class="primary">保存设置</button></div></form>`);
 }
 if(b.dataset.reachSave){const i=reachFeed.items.find(r=>r.id===b.dataset.reachSave);if(!i||rows.some(r=>r.id===i.id))return;const record={id:i.id,kind:'inspiration',day:TODAY,payload:{title:i.title,source:i.url,platform:i.platform,channel:'factory',signalType:'video',contentType:i.contentType,provider:i.provider,collectedAt:i.collectedAt,publishedAt:null,observedMetrics:i.metrics,rawMetrics:i.rawMetrics,adId:i.adId,adStatus:i.adStatus,startedAt:i.startedAt,cta:i.cta,format:i.format,searchUrl:i.searchUrl,notes:i.angle+'\n采集时间：'+i.collectedAt+'；原始指标：'+JSON.stringify(i.rawMetrics)}};try{await saveItem(record);rows.unshift(record);render();toast('已存入灵感，可转为选题');}catch(err){toast(err.message);}}
});

document.addEventListener('submit',async e=>{
 if(e.target.id!=='reach-config-form')return;
 e.preventDefault();
 const f=new FormData(e.target),d=Object.fromEntries(f);
 const split=name=>String(d[name]||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const facebookQueries=split('facebookQueries');
 try{
  reachFeed=await api('reach/config','POST',{
   profile:d.profile||'',
   keywords:split('keywords'),
   viralKeywords:split('viralKeywords'),
   facebookQueries,
   facebookQuery:facebookQueries[0]||'珠宝翡翠',
   platforms:f.getAll('platforms'),
   crossCategory:f.has('crossCategory'),
   limit:d.limit,
   intervalHours:d.intervalHours,
   enabled:d.enabled==='on'
  });
  $('#modal').close();render();toast('已保存 5 平台采集设置');
 }catch(err){toast(err.message);}
});

setInterval(()=>{if(view==='inspiration'&&['manage'].includes(signalTab)&&socialProvider==='reach')loadReach();},4000);

function reachMetricObservation(item,key){
 const raw=item.rawMetrics?.[key==='views'&&['TikTok','Douyin'].includes(item.platform)?'plays':key];
 const exact=item.metrics?.[key];
 if(typeof exact==='number'&&Number.isFinite(exact)&&exact>=0)return {value:exact,approximate:false};
 if(raw===null||raw===undefined)return {value:null,approximate:false};
 const text=String(raw).trim().replaceAll(',','');
 const match=text.match(/^(\d+(?:\.\d+)?)\s*(万|萬|亿|億|[KMB])?\s*(?:次观看|次觀看|次播放|观看次数|觀看次數|views?|likes?|次|播放|赞|讚)?$/i);
 if(!match)return {value:null,approximate:false};
 const unit=(match[2]||'').toUpperCase(),factor={'万':1e4,'萬':1e4,'亿':1e8,'億':1e8,K:1e3,M:1e6,B:1e9}[unit]||1;
 return {value:Number(match[1])*factor,approximate:!!unit};
}
