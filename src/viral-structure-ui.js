var viralStructuresList=[];
var viralStructuresLoaded=false;
var viralStructuresLoading=false;
var viralStructureArchetype='all';
var viralScopeFilter='all';

const VIRAL_ARCHETYPES_UI=['反常识痛点钩子','前后反差对比','工艺过程沉浸','情绪悬念反转','痛点自证投流','避坑清单干货'];
const VIRAL_SCOPE_META={
 jade:{label:'翡翠垂类',cls:'is-jade'},
 cross_viral:{label:'跨品类爆款',cls:'is-cross-viral'},
 cross_ad:{label:'信息流广告',cls:'is-cross-ad'}
};

function viralMediaScope(item){
 if(!item)return 'cross_viral';
 if(['jade','cross_ad','cross_viral'].includes(item.scope))return item.scope;
 const text=String(item.title||'')+' '+String(item.author||'');
 if(/翡翠|jadeite|feicui|缅甸玉|緬甸玉|玉[镯鐲石雕]/i.test(text))return 'jade';
 if(item.contentType==='ad'||!!item.adId)return 'cross_ad';
 return 'cross_viral';
}

function viralScopeBadgeHtml(item){
 const scope=viralMediaScope(item),m=VIRAL_SCOPE_META[scope]||VIRAL_SCOPE_META.cross_viral;
 return `<span class="viral-scope-badge ${m.cls}">${m.label}</span>`;
}

function findStructureForMedia(item){
 if(!item||!Array.isArray(viralStructuresList))return null;
 const norm=u=>String(u||'').split('#')[0];
 return viralStructuresList.find(s=>(s.sourceId&&s.sourceId===item.id)||(s.sourceUrl&&item.url&&norm(s.sourceUrl)===norm(item.url)))||null;
}

function refreshViralConsumers(){
 if(typeof view==='undefined')return;
 if(view==='inspiration'&&typeof intelSyncSignalsView==='function'){
  intelSyncSignalsView();
 }else if(['creation','editor'].includes(view)&&typeof getTask==='function'&&typeof scriptStructureContent==='function'&&typeof patchSlot==='function'){
  const t=getTask();
  if(t)patchSlot('[data-slot="script-structure"]',scriptStructureContent(t));
 }
}

function loadViralStructures(force=false){
 if(viralStructuresLoading||(viralStructuresLoaded&&!force))return;
 if(typeof api!=='function')return;
 viralStructuresLoading=true;
 queueMicrotask(async()=>{
  try{
   const res=await api('viral-structures');
   if(Array.isArray(res.structures))viralStructuresList=res.structures;
   viralStructuresLoaded=true;
  }catch{
   viralStructuresLoaded=true;
  }finally{
   viralStructuresLoading=false;
   refreshViralConsumers();
  }
 });
}

function viralStructureCardHtml(s){
 const scopeMeta=VIRAL_SCOPE_META[s.sourceScope||'cross_viral']||VIRAL_SCOPE_META.cross_viral;
 const beats=Array.isArray(s.retentionBeats)?s.retentionBeats:[];
 return `<article class="viral-structure-card">
  <div class="viral-structure-head">
   <div class="viral-structure-badges">
    <span class="badge green">${esc(s.archetype)}</span>
    <span class="viral-scope-badge ${scopeMeta.cls}">${scopeMeta.label}</span>
    ${s.sourcePlatform?`<span class="intel-topic-tag">${esc(s.sourcePlatform)}</span>`:''}
   </div>
   <span class="caption mono">${s.engine==='codex'?'Codex 拆解':'手动结构'}</span>
  </div>
  <h3>${esc(s.name)}</h3>
  ${s.sourceTitle?`<p class="viral-structure-src caption">参考源：${esc(s.sourceTitle)}</p>`:''}
  <div class="viral-hook-box"><strong>前 3 秒钩子公式</strong><p>${esc(s.hookFormula)}</p></div>
  ${beats.length?`<div class="viral-beats-strip" aria-label="节奏时间轴">${beats.map(b=>`<div class="viral-beat-chip"><span>${esc(b.segment)}</span>${b.durationHint?`<b class="mono">${esc(b.durationHint)}</b>`:''}<small>${esc(b.goal)}</small></div>`).join('')}</div>`:''}
  <details class="intel-detail">
   <summary>查看留存逻辑与双产线改写建议</summary>
   <div class="intel-detail-body">
    ${s.whyItWorks?`<p><strong>为什么留人 / 转化：</strong>${esc(s.whyItWorks)}</p>`:''}
    <p><strong>可复用骨架：</strong>${esc(s.reusableSkeleton)}</p>
    ${s.ctaPattern?`<p><strong>收尾 / CTA 设计：</strong>${esc(s.ctaPattern)}</p>`:''}
    ${s.factoryAdaptation?`<div class="viral-adapt-box"><strong>真实拍摄适配（小雪 / 文强）：</strong>${esc(s.factoryAdaptation)}</div>`:''}
    ${s.calmAdaptation?`<div class="viral-adapt-box"><strong>翡翠故事适配（45–60s 演绎）：</strong>${esc(s.calmAdaptation)}</div>`:''}
   </div>
  </details>
  <div class="viral-boundary-note"><strong>借结构不借事实：</strong>${esc(s.complianceBoundary||'严禁照搬原商品事实、价格或功效承诺。')}</div>
  <footer class="viral-structure-actions">
   <div class="viral-structure-promote-group">
    <button type="button" class="button-small primary" data-structure-promote="${esc(s.id)}|factory">套用→真实拍摄</button>
    <button type="button" class="button-small" data-structure-promote="${esc(s.id)}|calm">套用→翡翠故事</button>
   </div>
   <div class="viral-structure-meta-actions">
    <button type="button" class="quiet button-small" data-structure-detail="${esc(s.id)}">详情/编辑</button>
    <button type="button" class="danger button-small" data-structure-delete="${esc(s.id)}">删除</button>
   </div>
  </footer>
 </article>`;
}

function viralStructuresLibraryHtml(){
 if(!viralStructuresLoaded)loadViralStructures();
 const counts=Object.fromEntries(VIRAL_ARCHETYPES_UI.map(a=>[a,viralStructuresList.filter(s=>s.archetype===a).length]));
 const shown=viralStructuresList.filter(s=>{
  if(viralStructureArchetype!=='all'&&s.archetype!==viralStructureArchetype)return false;
  if(typeof query==='string'&&query&&!String(JSON.stringify(s)).toLowerCase().includes(query.toLowerCase()))return false;
  return true;
 });
 return `<div class="intel-summary-strip">
  <div class="intel-subtabs" role="group" aria-label="按结构原型筛选">
   <button type="button" class="intel-pill ${viralStructureArchetype==='all'?'is-active':''}" data-structure-archetype="all">全部原型 <span class="mono">${viralStructuresList.length}</span></button>
   ${VIRAL_ARCHETYPES_UI.map(a=>`<button type="button" class="intel-pill ${viralStructureArchetype===a?'is-active':''}" data-structure-archetype="${esc(a)}">${esc(a)} <span class="mono">${counts[a]||0}</span></button>`).join('')}
  </div>
  <div class="actions">
   <button type="button" class="button-small" data-viral-import>＋ 导入爆款链接</button>
   <button type="button" class="quiet button-small" data-structure-new>＋ 手动建模板</button>
  </div>
 </div>
 ${shown.length?`<div class="viral-structure-grid">${shown.map(viralStructureCardHtml).join('')}</div>`:`<div class="intel-empty"><strong>还没有沉淀的爆款结构</strong><p>点击任意爆款视频/广告卡片上的「⚡ 拆解结构」，或通过「＋ 导入爆款链接」粘贴任意平台的跨品类爆款视频/广告，由本机 Codex 自动拆出钩子与节奏骨架后套用到「真实拍摄」或「翡翠故事」。</p><div class="actions" style="margin-top:12px"><button type="button" class="primary button-small" data-viral-import>＋ 导入爆款链接</button><button type="button" class="button-small" data-structure-new>＋ 手动建结构模板</button></div></div>`}`;
}

function openViralImportModal(){
 modal(`<form id="viral-import-form">
  <h2>导入跨品类爆款视频 / 广告</h2>
  <p class="caption">支持 YouTube、TikTok、抖音、小红书、Facebook 广告库或公开视频链接；YouTube 等公开链接会通过本机 yt-dlp 自动抓取标题、互动数据与字幕，遇到登录墙时可补充粘贴文案。</p>
  <div class="modal-grid">
   <div class="field span-two"><label for="vi-url">视频或广告链接 *</label><input id="vi-url" name="url" type="url" required placeholder="https://www.youtube.com/shorts/... 或 抖音 / 小红书 / TikTok / FB 广告链接"></div>
   <div class="field"><label for="vi-scope">参考类型</label><select id="vi-scope" name="scope"><option value="auto">自动识别（垂类/跨品类/广告）</option><option value="cross_viral">跨品类爆款视频</option><option value="cross_ad">信息流广告参考</option><option value="jade">翡翠垂类</option></select></div>
   <div class="field"><label for="vi-title">标题（可留空自动提取）</label><input id="vi-title" name="title" maxlength="300" placeholder="如平台需登录验证，请填标题"></div>
   <div class="field span-two"><label for="vi-notes">广告文案 / 口播台词 / 画面节奏笔记（选填）</label><textarea id="vi-notes" name="notes" rows="4" placeholder="粘贴口播原文、广告主正文或前3秒画面笔记，能让 Codex 结构拆解更精准…"></textarea></div>
  </div>
  <div class="modal-footer">
   <button type="button" data-action="close-modal">取消</button>
   <button type="submit">仅导入样本</button>
   <button type="submit" class="primary" data-import-analyze>导入并立即拆解结构</button>
  </div>
 </form>`);
}

let activeViralPollToken='';
function openViralAnalyzeModal(item,autoStart=false){
 const existing=findStructureForMedia(item);
 const defaultCopy=item.copy||item.title||'';
 const defaultTranscript=item.transcript||'';
 const metricText=typeof reachMetricObservation==='function'?`播放 ${(()=>{const m=reachMetricObservation(item,'views');return m.value===null?'未返回':m.value.toLocaleString('zh-CN');})()} · 点赞 ${(()=>{const m=reachMetricObservation(item,'likes');return m.value===null?'未返回':m.value.toLocaleString('zh-CN');})()}`:'';
 modal(`<section class="viral-analyze-modal">
  <h2>⚡ Codex 爆款结构拆解</h2>
  <div class="viral-analyze-source">
   <div class="viral-structure-badges">${viralScopeBadgeHtml(item)}<span class="intel-topic-tag">${esc(item.platform||'样本')}</span>${metricText?`<span class="caption mono">${esc(metricText)}</span>`:''}</div>
   <strong>${esc(toSimple(item.title||''))}</strong>
   ${existing?`<p class="caption">已有拆解版本（${esc(existing.archetype)}），重新拆解将覆盖更新当前结构。</p>`:''}
  </div>
  <form id="viral-analyze-form" data-source-id="${esc(item.id)}" data-source-platform="${esc(item.platform||'')}" data-source-scope="${esc(viralMediaScope(item))}" data-source-url="${esc(item.url||'')}" data-source-title="${esc(item.title||'')}" data-is-ad="${item.contentType==='ad'?'1':'0'}">
   <div class="field"><label for="va-copy">广告文案 / 字幕内容（自动带入，可补充）</label><textarea id="va-copy" name="copy" rows="4">${esc(defaultTranscript||defaultCopy)}</textarea></div>
   <div class="field"><label for="va-notes">补充画面或节奏笔记（选填）</label><textarea id="va-notes" name="notes" rows="2" placeholder="例如：0-2秒特写敲击声、中间切对比、结尾引导评论区选款…"></textarea></div>
   <div data-viral-analyze-status></div>
   <div class="modal-footer">
    <button type="button" data-action="close-modal">关闭</button>
    <button type="submit" class="primary" data-viral-analyze-submit>开始 Codex 拆解（零额外API费用）</button>
   </div>
  </form>
 </section>`);
 if(autoStart){
  const form=document.getElementById('viral-analyze-form');
  if(form)form.requestSubmit();
 }
}

function openStructureDetailModal(s,isNew=false){
 const beatsText=(s?.retentionBeats||[]).map(b=>[b.segment,b.durationHint,b.goal,b.technique].join(' | ')).join('\n');
 modal(`<form id="viral-structure-edit-form" data-id="${esc(s?.id||'')}">
  <h2>${isNew?'新建爆款结构模板':'爆款结构详情与编辑'}</h2>
  <div class="modal-grid">
   <div class="field"><label for="vse-name">结构名称 *</label><input id="vse-name" name="name" required maxlength="120" value="${esc(s?.name||'')}" placeholder="例如：高客单避坑反常识 30 秒口播"></div>
   <div class="field"><label for="vse-archetype">结构原型</label><select id="vse-archetype" name="archetype">${VIRAL_ARCHETYPES_UI.map(a=>`<option ${s?.archetype===a?'selected':''}>${esc(a)}</option>`).join('')}</select></div>
   <fieldset class="field field-group span-two"><legend class="field-label">适用产线</legend><div class="actions"><label class="check"><input type="checkbox" name="targetLanes" value="factory" ${!s||s.targetLanes?.includes('factory')?'checked':''}>真实拍摄（factory）</label><label class="check"><input type="checkbox" name="targetLanes" value="calm" ${!s||s.targetLanes?.includes('calm')?'checked':''}>翡翠故事（calm）</label></div></fieldset>
   <div class="field span-two"><label for="vse-hook">前 3 秒钩子公式 *</label><textarea id="vse-hook" name="hookFormula" rows="2" required>${esc(s?.hookFormula||'')}</textarea></div>
   <div class="field span-two"><label for="vse-beats">节奏时间轴分段（每行一段：段名 | 时长 | 留存目的 | 拍法技巧）*</label><textarea id="vse-beats" name="beatsText" rows="4" required placeholder="钩子 | 0-3s | 打破误区留人 | 近景+反问">${esc(beatsText)}</textarea></div>
   <div class="field span-two"><label for="vse-skeleton">可复用骨架总述 *</label><textarea id="vse-skeleton" name="reusableSkeleton" rows="2" required>${esc(s?.reusableSkeleton||'')}</textarea></div>
   <div class="field"><label for="vse-cta">结尾 / CTA 模式</label><textarea id="vse-cta" name="ctaPattern" rows="2">${esc(s?.ctaPattern||'')}</textarea></div>
   <div class="field"><label for="vse-why">留存 / 转化原因</label><textarea id="vse-why" name="whyItWorks" rows="2">${esc(s?.whyItWorks||'')}</textarea></div>
   <div class="field"><label for="vse-factory">真实拍摄适配建议</label><textarea id="vse-factory" name="factoryAdaptation" rows="3">${esc(s?.factoryAdaptation||'')}</textarea></div>
   <div class="field"><label for="vse-calm">翡翠故事适配建议</label><textarea id="vse-calm" name="calmAdaptation" rows="3">${esc(s?.calmAdaptation||'')}</textarea></div>
   <div class="field span-two"><label for="vse-boundary">借结构不借事实合规边界</label><textarea id="vse-boundary" name="complianceBoundary" rows="2">${esc(s?.complianceBoundary||'只借鉴钩子公式与叙事节奏，禁止照搬原素材的商品事实、价格或售后承诺。')}</textarea></div>
  </div>
  <div class="modal-footer">
   <button type="button" data-action="close-modal">取消</button>
   ${s?.id?`<button type="button" data-structure-promote="${esc(s.id)}|factory">套用→真实拍摄</button><button type="button" data-structure-promote="${esc(s.id)}|calm">套用→翡翠故事</button>`:''}
   <button type="submit" class="primary">保存结构</button>
  </div>
 </form>`);
}

async function promoteWithStructure(structureId,channel){
 const s=viralStructuresList.find(x=>x.id===structureId);
 if(!s)return toast('未找到该爆款结构');
 const ch=channel==='calm'?'calm':'factory';
 const targetDay=typeof day!=='undefined'?day:(typeof TODAY!=='undefined'?TODAY:'');
 const count=typeof tasks==='function'?tasks().filter(t=>t.day===targetDay).length:0;
 const t=defaultTask(ch,`${s.name}（翡翠${ch==='calm'?'故事':'实拍'}）`,count,targetDay);
 const adapt=ch==='calm'?s.calmAdaptation:s.factoryAdaptation;
 t.payload.structureRefId=s.id;
 t.payload.notes=[
  `参考爆款结构：${s.name}（${s.archetype}）`,
  s.sourceTitle?`原参考：${s.sourceTitle}`:'',
  `前3秒钩子公式：${s.hookFormula}`,
  adapt?`本产线适配思路：${adapt}`:'',
  `合规边界：${s.complianceBoundary}`
 ].filter(Boolean).join('\n');
 if(s.sourceUrl){
  t.payload.inspirationSource={id:s.sourceId||s.id,title:s.sourceTitle||s.name,origin:s.sourceScope||'viral',source:s.sourceUrl};
 }
 rows.unshift(t);
 await saveItem(t);
 if(document.getElementById('modal')?.open)document.getElementById('modal').close();
 selected=t.id;view='editor';editorTab='script';render();
 toast(`已套用「${s.archetype}」创建选题，可在脚本台直接生成`);
}

async function pollViralAnalyzeJob(jobId,token){
 const startMs=Date.now();
 while(activeViralPollToken===token){
  const statusEl=document.querySelector('[data-viral-analyze-status]');
  if(!statusEl)return;
  try{
   const job=await api('viral-jobs/'+encodeURIComponent(jobId));
   if(activeViralPollToken!==token)return;
   const sec=Math.max(0,Math.floor((Date.now()-startMs)/1000));
   if(job.status==='running'){
    statusEl.innerHTML=`<div class="viral-modal-progress"><span class="script-job-dot running"></span><span>本机 Codex 正在拆解结构与改写方案… 已等待 <b class="mono">${sec}</b> 秒</span></div>`;
    await new Promise(r=>setTimeout(r,2000));
    continue;
   }
   if(job.status==='ready'&&job.structure){
    const idx=viralStructuresList.findIndex(x=>x.id===job.structure.id);
    if(idx>=0)viralStructuresList[idx]=job.structure;
    else viralStructuresList.unshift(job.structure);
    viralStructuresLoaded=true;
    refreshViralConsumers();
    const s=job.structure;
    statusEl.innerHTML=`<div class="viral-analyze-result">
     <div class="viral-structure-badges"><span class="badge green">✓ 拆解完成</span><span class="badge gray">${esc(s.archetype)}</span></div>
     <h3>${esc(s.name)}</h3>
     <p><strong>前3秒钩子：</strong>${esc(s.hookFormula)}</p>
     <div class="viral-beats-strip">${(s.retentionBeats||[]).map(b=>`<div class="viral-beat-chip"><span>${esc(b.segment)}</span>${b.durationHint?`<b class="mono">${esc(b.durationHint)}</b>`:''}<small>${esc(b.goal)}</small></div>`).join('')}</div>
     ${s.factoryAdaptation?`<p><strong>真实拍摄适配：</strong>${esc(s.factoryAdaptation)}</p>`:''}
     ${s.calmAdaptation?`<p><strong>翡翠故事适配：</strong>${esc(s.calmAdaptation)}</p>`:''}
     <div class="viral-boundary-note">${esc(s.complianceBoundary)}</div>
     <div class="actions" style="margin-top:10px">
      <button type="button" class="primary button-small" data-structure-promote="${esc(s.id)}|factory">套用→真实拍摄选题</button>
      <button type="button" class="button-small" data-structure-promote="${esc(s.id)}|calm">套用→翡翠故事选题</button>
     </div>
    </div>`;
    const btn=document.querySelector('[data-viral-analyze-submit]');
    if(btn){btn.disabled=false;btn.textContent='重新拆解';}
    toast('爆款结构已拆解并存入结构库');
    return;
   }
   statusEl.innerHTML=`<div class="note amber">${esc(job.error||'结构拆解未完成')}</div>`;
   const btn=document.querySelector('[data-viral-analyze-submit]');
   if(btn){btn.disabled=false;btn.textContent='重试 Codex 拆解';}
   return;
  }catch(err){
   statusEl.innerHTML=`<div class="note amber">${esc(err.message)}</div>`;
   const btn=document.querySelector('[data-viral-analyze-submit]');
   if(btn){btn.disabled=false;btn.textContent='重试 Codex 拆解';}
   return;
  }
 }
}

document.addEventListener('click',async e=>{
 const b=e.target.closest('button');
 if(!b)return;
 try{
  if(b.dataset.structureArchetype){viralStructureArchetype=b.dataset.structureArchetype;refreshViralConsumers();return;}
  if(b.dataset.viralScope){viralScopeFilter=b.dataset.viralScope;refreshViralConsumers();return;}
  if(b.hasAttribute('data-viral-import')){openViralImportModal();return;}
  if(b.hasAttribute('data-structure-new')){openStructureDetailModal(null,true);return;}
  if(b.dataset.structureDetail){
   const s=viralStructuresList.find(x=>x.id===b.dataset.structureDetail);
   if(s)openStructureDetailModal(s,false);
   return;
  }
  if(b.dataset.viralAnalyze){
   const item=typeof intelMedia==='function'?intelMedia().find(m=>m.id===b.dataset.viralAnalyze):null;
   if(item)openViralAnalyzeModal(item,false);
   return;
  }
  if(b.dataset.structurePromote){
   const [id,ch]=b.dataset.structurePromote.split('|');
   await promoteWithStructure(id,ch);
   return;
  }
  if(b.dataset.structureDelete){
   const ok=typeof confirmDialog==='function'
    ?await confirmDialog({title:'删除爆款结构？',body:'删除后无法撤销；已关联此结构的选题仍会保留原有结构备注。',confirmLabel:'删除结构'})
    :(typeof confirm==='function'?confirm('确定删除这条爆款结构？已关联此结构的选题会保留原备注。'):true);
   if(!ok)return;
   await api('viral-structures/'+encodeURIComponent(b.dataset.structureDelete),'DELETE');
   viralStructuresList=viralStructuresList.filter(x=>x.id!==b.dataset.structureDelete);
   refreshViralConsumers();
   toast('已删除爆款结构');
   return;
  }
  if(b.hasAttribute('data-open-structures')){
   if(typeof flush==='function')await flush();
   signalTab='structures';view='inspiration';query='';render();
   return;
  }
 }catch(err){toast(err.message);}
});

document.addEventListener('submit',async e=>{
 const f=e.target;
 if(f.id==='viral-import-form'){
  e.preventDefault();
  const autoAnalyze=!!e.submitter?.hasAttribute?.('data-import-analyze');
  const d=Object.fromEntries(new FormData(f));
  const submitBtns=[...f.querySelectorAll('button[type="submit"]')];
  submitBtns.forEach(x=>x.disabled=true);
  try{
   const res=await api('viral/import-url','POST',{url:d.url,scope:d.scope,title:d.title,notes:d.notes});
   if(typeof reachFeed!=='undefined'&&res.item){
    const idx=(reachFeed.items||[]).findIndex(x=>x.url===res.item.url);
    if(idx>=0)reachFeed.items[idx]=res.item;
    else (reachFeed.items??=[]).unshift(res.item);
   }
   $('#modal').close();
   if(typeof signalTab!=='undefined')signalTab=res.item?.contentType==='ad'?'ads':'video';
   refreshViralConsumers();
   toast(res.extracted?'已自动拉取样本信息并入库':'已收录爆款样本');
   if(autoAnalyze&&res.item)openViralAnalyzeModal(res.item,true);
  }catch(err){toast(err.message);}finally{submitBtns.forEach(x=>x.disabled=false);}
  return;
 }
 if(f.id==='viral-analyze-form'){
  e.preventDefault();
  const d=Object.fromEntries(new FormData(f));
  const btn=f.querySelector('[data-viral-analyze-submit]');
  if(btn){btn.disabled=true;btn.textContent='正在提交 Codex…';}
  try{
   const {job}=await api('viral/analyze','POST',{
    sourceId:f.dataset.sourceId,
    platform:f.dataset.sourcePlatform,
    scope:f.dataset.sourceScope,
    url:f.dataset.sourceUrl,
    title:f.dataset.sourceTitle,
    isAd:f.dataset.isAd==='1',
    copy:d.copy,
    notes:d.notes
   });
   activeViralPollToken=job.id;
   void pollViralAnalyzeJob(job.id,job.id);
  }catch(err){
   toast(err.message);
   if(btn){btn.disabled=false;btn.textContent='开始 Codex 拆解（零额外API费用）';}
  }
  return;
 }
 if(f.id==='viral-structure-edit-form'){
  e.preventDefault();
  const fd=new FormData(f);
  const beats=String(fd.get('beatsText')||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(line=>{
   const [segment='',durationHint='',goal='',technique='']=line.split('|').map(x=>x.trim());
   return {segment,durationHint,goal:goal||segment,technique};
  });
  const payload={
   name:fd.get('name'),
   archetype:fd.get('archetype'),
   targetLanes:fd.getAll('targetLanes'),
   hookFormula:fd.get('hookFormula'),
   retentionBeats:beats,
   reusableSkeleton:fd.get('reusableSkeleton'),
   ctaPattern:fd.get('ctaPattern'),
   whyItWorks:fd.get('whyItWorks'),
   factoryAdaptation:fd.get('factoryAdaptation'),
   calmAdaptation:fd.get('calmAdaptation'),
   complianceBoundary:fd.get('complianceBoundary')
  };
  try{
   const id=f.dataset.id;
   const res=id?await api('viral-structures/'+encodeURIComponent(id),'PUT',payload):await api('viral-structures','POST',payload);
   if(res.structure){
    const idx=viralStructuresList.findIndex(x=>x.id===res.structure.id);
    if(idx>=0)viralStructuresList[idx]=res.structure;
    else viralStructuresList.unshift(res.structure);
   }
   $('#modal').close();
   refreshViralConsumers();
   toast('爆款结构已保存');
  }catch(err){toast(err.message);}
 }
});
