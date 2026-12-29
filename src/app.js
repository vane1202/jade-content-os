const toSimple=OpenCC.Converter({from:'tw',to:'cn'});
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TODAY=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const channels={factory:{name:'真实拍摄',short:'真实拍摄',goal:3,color:'green',tag:'南诏工匠定制与原石'},calm:{name:'翡翠故事',short:'翡翠故事',goal:15,color:'amber',tag:'情感连接'},ads:{name:'解压视频',short:'解压视频',goal:3,color:'blue',tag:'放松与重看'}};
function contentChannel(p){return p.contentFormat==='legacy_ads'?{...channels.ads,name:'历史投流',short:'历史投流',tag:'原投流内容'}:channels[p.channel];}
const activeLane=p=>p.contentFormat!=='legacy_ads';
const statuses=['待选题','脚本中','待素材','待制作','待审核','待发布','已发布','已复盘'];
const pools={factory:['项目忙完，我想给自己留份奖励','普通的一天，我也想戴上它','毕业之后，我想留下这份纪念','新住处里，我熟悉的小东西','和妈妈，多一个共同话题'],calm:['妈妈留下的旧玉镯，终于等到她愿意戴上的一天','一枚平安扣，替不善表达的父亲说了句话','旧盒子里的翡翠，把两代人的心愿连在一起','礼物不必最贵，只要记得她喜欢什么','一次耐心的设计沟通，留住一份特别的纪念'],ads:['柔光慢慢掠过翡翠的天然纹理','最后一片归位，翡翠拼片恰好齐平','细卷成排，露出完整平整的翠色']};
const topicCandidateCounts=new Map();
let homeStageFilter='all',homeShowAll=false;
let rows=[],view='home',day=TODAY,filter='all',query='',selected=null,editorTab='script',saveTimer=null,saveQueue=Promise.resolve(),pending=new Map(),savedState='正在载入',errorMessage='';
let shellMounted=false,sidebarCollapsed=false,applyingHash=false,mobileNavOpen=false,toastTimer=null,lastModalTrigger=null,lastDrawerTrigger=null,lastRenderedView='';
try{sidebarCollapsed=localStorage.getItem('jade-sidebar-collapsed')==='1';}catch{}
const viewLabels={home:'今日总览',inspiration:'翡翠情报',topics:'选题池',creation:'脚本策划',editor:'脚本策划',reference:'素材准备',characters:'角色工坊',production:'制作排期',grok:'AI视频制作',adStudio:'海外广告',publishing:'平台发布',review:'复盘反馈',accounts:'矩阵账号',settings:'工作台设置'};
const searchPlaceholders={home:'搜索今日排产…',inspiration:'搜索情报标题、痛点、来源…',topics:'搜索候选与已入池选题…',creation:'搜索当前日期脚本选题…',reference:'搜索素材名称、编号、需求…',characters:'搜索角色名称、特征…',production:'搜索当前排期任务…',adStudio:'搜索广告名称、编号、地区、模板…',publishing:'搜索发布任务、账号、编号…',review:'搜索复盘记录、账号、结论…',accounts:'搜索平台账号、负责人…'};
const validViews=new Set(['home','inspiration','topics','creation','reference','characters','production','grok','adStudio','publishing','review','accounts','settings']);
const icons={home:'M3 10l9-7 9 7v11H3z M9 21v-7h6v7',inspiration:'M9 18h6 M10 21h4 M8 14c-6-7 2-14 7-9 4 4 1 7-1 9v3H9v-3',reference:'M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3z M12 6v16',characters:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M5 21a7 7 0 0 1 14 0',topics:'M4 5h16M4 12h16M4 19h16',creation:'M5 3h10l4 4v14H5z M9 12h7M9 16h5',production:'M4 5h4v14H4z M10 5h4v9h-4z M16 5h4v16h-4z',adStudio:'M3 6h18v12H3z M7 6v12 M17 6v12 M3 12h4 M17 12h4 M10.5 9.5l4 2.5-4 2.5z',review:'M3 18l6-7 4 3 8-10 M16 4h5v5',accounts:'M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M2 21v-2a6 6 0 0 1 12 0v2 M16 5a4 4 0 0 1 0 8 M18 16a5 5 0 0 1 4 5',settings:'M4 7h16M4 16h16M8 4v6M16 13v6'};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]||icons.topics}"/></svg>`;
const tasks=()=>rows.filter(r=>r.kind==='task'&&!r.payload.archived),refs=()=>rows.filter(r=>r.kind==='reference'&&!r.payload.archived),accounts=()=>rows.filter(r=>r.kind==='account'&&!r.payload.archived),inspirations=()=>rows.filter(r=>r.kind==='inspiration'&&!r.payload.archived);
const settings=()=>rows.find(r=>r.id==='settings')?.payload||{goals:{factory:3,calm:15,ads:3},voice:'',personaName:'',personaBackground:'',personaAppearance:'',market:'台湾',language:'普通话 / 繁体字幕'};
const getTask=()=>rows.find(r=>r.id===selected);
const isDone=t=>['待发布','已发布','已复盘'].includes(t.payload.status);
const listTasks=()=>tasks().filter(t=>t.day===day&&(filter==='all'||t.payload.channel===filter&&(filter!=='ads'||activeLane(t.payload)))&&(!query||toSimple(JSON.stringify(t.payload)).toLowerCase().includes(toSimple(query).toLowerCase())));
const uid=prefix=>prefix+'-'+crypto.randomUUID();
function dismissToast(){clearTimeout(toastTimer);toastTimer=null;const el=$('#toast');if(!el)return;el.classList?.remove('show','is-error');el.setAttribute?.('role','status');el.setAttribute?.('aria-live','polite');}
function toast(text,opts={}){const el=$('#toast');if(!el)return;clearTimeout(toastTimer);toastTimer=null;const msg=String(text??'');const isError=opts.type==='error'||(opts.type!=='info'&&/失败|错误|无效|不能|未完成|不存在|不足|请先|超出|异常|冲突|拒绝/.test(msg));el.setAttribute?.('role',isError?'alert':'status');el.setAttribute?.('aria-live',isError?'assertive':'polite');if(isError){el.classList?.add('is-error');el.innerHTML=`<span>${esc(msg)}</span><button type="button" class="toast-dismiss" data-toast-dismiss aria-label="关闭错误提示">×</button>`;el.classList?.add('show');}else{el.classList?.remove('is-error');el.textContent=msg;el.classList?.add('show');toastTimer=setTimeout(()=>dismissToast(),3200);}}
async function api(path,method='GET',data){const r=await fetch('/api/'+path,{method,headers:method==='GET'?{}:{'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});let value=await r.json();if(!r.ok)throw Error(value.error||'请求未完成');return value;}
function writeState(msg){savedState=msg;const n=$('#save-state');if(n)n.textContent=msg;const s=document.querySelector('[data-script-save-state]');if(s)s.textContent=msg;}
async function saveItem(item){writeState('正在保存…');let snapshot=JSON.parse(JSON.stringify(item));if(!pending.has(snapshot.id))pending.set(snapshot.id,snapshot);saveQueue=saveQueue.catch(()=>{}).then(async()=>{try{await api('item','PUT',snapshot);if(JSON.stringify(pending.get(snapshot.id))===JSON.stringify(snapshot))pending.delete(snapshot.id);writeState(pending.size?'有未保存的修改':'已保存');}catch(e){if(!pending.has(snapshot.id))pending.set(snapshot.id,snapshot);writeState('保存失败 · 点击重试');toast(e.message);throw e;}});return saveQueue;}
function scheduleSave(item){pending.set(item.id,JSON.parse(JSON.stringify(item)));writeState('有未保存的修改');clearTimeout(saveTimer);saveTimer=setTimeout(()=>flush().catch(()=>{}),700);}
async function flush(){clearTimeout(saveTimer);const list=[...pending.values()];for(const item of list)await saveItem(item);return saveQueue;}
async function batch(items){await api('batch','POST',{items});rows=(await api('items')).items;writeState('已保存');}
function defaultTask(channel,title,index,date=day){return {id:uid('content'),kind:'task',day:date,payload:{title,channel,status:'待选题',platform:channel==='factory'?'Facebook':channel==='ads'?'Facebook / TikTok':'TikTok / Facebook',account:'',market:'台湾',duration:channel==='calm'?60:channel==='ads'?10:30,language:'普通话 / 繁体字幕',voice:channel==='ads'?'':settings().voice||'',contentFormat:channel==='calm'?'jade_story':channel==='ads'?'relaxation':undefined,cta:channel==='factory'?'私信':'无',purpose:channel==='ads'?'放松 / 重看 / 相关流量':channel==='calm'?'情感连接 / 暖心故事':'南诏工匠 / 翡翠定制 / 原石收藏 / Facebook广告',code:`${date.replaceAll('-','')}-${channel.toUpperCase()}-${String(index+1).padStart(2,'0')}`,referenceIds:[],stages:[],script:'',notes:'',facts:'待确认对应实物、工序与素材来源；不填写未知尺寸或价格。',checks:{voice:false,product:false,source:false,subtitle:false,cta:false},metrics:{},created:new Date().toISOString()}};}
function dayPlan(date=day){return Object.entries(channels).flatMap(([key,c])=>{let existing=tasks().filter(t=>t.day===date&&t.payload.channel===key&&activeLane(t.payload)&&(key!=='calm'||t.payload.contentFormat==='jade_story'||t.payload.story)).length;return Array.from({length:Math.max(0,Number(settings().goals[key])-existing)},(_,i)=>defaultTask(key,pools[key][(existing+i)%pools[key].length],existing+i,date));});}
function parseHash(hash=location.hash){
 if(!hash||hash.startsWith('#local-sync='))return null;
 const raw=hash.replace(/^#\/?/,'');if(!raw)return null;
 const [pathPart,queryPart='']=raw.split('?');
 if(pathPart.startsWith('editor/')){
  const id=decodeURIComponent(pathPart.slice('editor/'.length));
  const params=new URLSearchParams(queryPart);
  const tab=params.get('tab');
  return id?{view:'editor',selected:id,editorTab:['script','execution','feedback'].includes(tab)?tab:'script'}:null;
 }
 if(pathPart.startsWith('characters/')){
  const characterId=decodeURIComponent(pathPart.slice('characters/'.length));
  return characterId?{view:'characters',characterId}:{view:'characters'};
 }
 if(pathPart.startsWith('adStudio/')){
  const campaignId=decodeURIComponent(pathPart.slice('adStudio/'.length));
  const params=new URLSearchParams(queryPart);
  const tab=params.get('tab');
  return campaignId?{view:'adStudio',campaignId,tab:tab||'overview'}:{view:'adStudio',campaignId:'',tab:'overview'};
 }
 if(pathPart==='adStudio'){
  const params=new URLSearchParams(queryPart);
  return {view:'adStudio',campaignId:'',tab:params.get('tab')||'overview'};
 }
 const name=pathPart.split('/')[0];
 return validViews.has(name)?{view:name}:null;
}
function buildHash(){
 if(view==='editor'&&selected)return '#/editor/'+encodeURIComponent(selected)+'?tab='+encodeURIComponent(editorTab||'script');
 if(view==='characters'&&typeof characterLabSelectedId!=='undefined'&&characterLabSelectedId)return '#/characters/'+encodeURIComponent(characterLabSelectedId);
 if(view==='adStudio'&&typeof adStudioSelectedId!=='undefined'&&adStudioSelectedId){const tab=(typeof adStudioActiveTab!=='undefined'&&adStudioActiveTab&&adStudioActiveTab!=='overview')?'?tab='+encodeURIComponent(adStudioActiveTab):'';return '#/adStudio/'+encodeURIComponent(adStudioSelectedId)+tab;}
 return '#/'+(validViews.has(view)?view:'home');
}
function syncHashFromState(replace=false){
 if(applyingHash||(location.hash||'').startsWith('#local-sync='))return;
 const target=buildHash();
 if(location.hash!==target)history[replace||!location.hash?'replaceState':'pushState'](null,'',target);
}
window.addEventListener('hashchange',()=>{
 const parsed=parseHash(location.hash);if(!parsed)return;
 flush().catch(()=>{});
 applyingHash=true;
 view=parsed.view;query='';
 if(parsed.view==='editor'){selected=parsed.selected;editorTab=parsed.editorTab;const task=getTask();if(task)day=task.day;}
 if(parsed.view==='characters'&&typeof characterLabSelectedId!=='undefined'){characterLabSelectedId=parsed.characterId||'';}
 if(parsed.view==='adStudio'){if(typeof adStudioSelectedId!=='undefined')adStudioSelectedId=parsed.campaignId||'';if(typeof adStudioActiveTab!=='undefined')adStudioActiveTab=parsed.tab||'overview';}
 renderShell();syncNavState();renderView();
 applyingHash=false;
});
async function initialize(){
 const initial=parseHash(location.hash);
 if(initial){view=initial.view;if(initial.view==='editor'){selected=initial.selected;editorTab=initial.editorTab;}if(initial.view==='characters'&&typeof characterLabSelectedId!=='undefined'){characterLabSelectedId=initial.characterId||'';}if(initial.view==='adStudio'){if(typeof adStudioSelectedId!=='undefined')adStudioSelectedId=initial.campaignId||'';if(typeof adStudioActiveTab!=='undefined')adStudioActiveTab=initial.tab||'overview';}}
 try{rows=(await api('items')).items;if(!rows.some(r=>r.id==='settings')){const record={id:'settings',kind:'settings',day:'',payload:settings()};await batch([record]);}if(view==='editor'&&selected){const t=getTask();if(t)day=t.day;}writeState('已保存');render();}catch(e){errorMessage=e.message;savedState='载入失败';render();}
}
const navGroups=[['home','今日总览',''],['inspiration','翡翠情报','策划'],['topics','选题池',''],['creation','脚本策划','制作'],['reference','素材准备',''],['characters','角色工坊',''],['production','制作排期',''],['grok','AI视频制作',''],['adStudio','海外广告',''],['publishing','平台发布','运营'],['review','复盘反馈',''],['accounts','矩阵账号','系统'],['settings','工作台设置','']];
function hasLocalCharacterLab(){return typeof characterLabPage==='function'&&typeof location!=='undefined'&&/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(location.origin||'');}
function hasLocalAdStudio(){return typeof adStudioPage==='function'&&typeof location!=='undefined'&&/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(location.origin||'');}
function navBadges(){
 const promoted=new Set(tasks().map(t=>t.payload.inspirationSource?.id).filter(Boolean));
 const dayDrafts=tasks().filter(t=>t.day===day&&['待选题','脚本中'].includes(t.payload.status)).length;
 const pendingScripts=dayDrafts||tasks().filter(t=>t.payload.status==='脚本中').length;
 const pendingGrok=tasks().filter(t=>['calm','ads'].includes(t.payload.channel)&&activeLane(t.payload)&&((t.payload.webProduction||t.payload.grokWeb)?(t.payload.webProduction||t.payload.grokWeb).state!=='已验收':t.payload.status==='待制作')).length;
 return {
  inspiration:inspirations().filter(i=>!promoted.has(i.id)).length,
  topics:topicCandidateCounts.has(day)?topicCandidateCounts.get(day):tasks().filter(t=>t.day===day&&t.payload.status==='待选题').length,
  creation:pendingScripts,
  reference:refs().length,
  characters:typeof characterLabList!=='undefined'?characterLabList.length:0,
  grok:pendingGrok,
  adStudio:typeof adStudioCampaignList!=='undefined'?adStudioCampaignList.length:0
 };
}
function nav(){
 const counts=navBadges();
 return navGroups.filter(([key])=>(key!=='characters'||hasLocalCharacterLab())&&(key!=='adStudio'||hasLocalAdStudio())).map(([key,label,group])=>`${group?`<div class="studio-nav-label">${group}</div>`:''}<button data-nav="${key}" title="${label}" ${view===key||view==='editor'&&key==='creation'?'aria-current="page"':''} class="${view===key||view==='editor'&&key==='creation'?'active':''}">${icon(key)}<span class="nav-label">${label}</span><span class="count mono" ${counts[key]?'':'hidden'}>${counts[key]||''}</span></button>`).join('');
}
function renderShell(){
 if(shellMounted&&$('#viewStage'))return;
 $('#app').innerHTML=`<a class="skip-link" href="#main-content">跳到主要内容</a><header class="header"><div class="workbench-brand"><span class="brand-symbol" aria-hidden="true">翠</span><div><div class="brand">翠作<span>短视频营销工厂</span></div><div class="brand-subtitle">JADE CONTENT OS</div></div></div><div class="header-note">选题策划 <span>／</span> 视频制作 <span>／</span> 发布复盘</div></header><div id="workbenchShell" class="shell workbench-shell ${sidebarCollapsed?'is-collapsed':''} ${mobileNavOpen?'is-mobile-nav-open':''}"><div class="mobile-nav-backdrop" data-mobile-nav-close aria-hidden="true"></div><aside class="sidebar" id="mainSidebar"><div class="sidebar-title"><div class="eyebrow">WORKSPACE</div><h2>工作空间</h2><button type="button" class="quiet sidebar-collapse-btn" data-sidebar-collapse aria-label="${sidebarCollapsed?'展开侧边栏':'收起侧边栏'}" aria-expanded="${!sidebarCollapsed}" title="${sidebarCollapsed?'展开侧边栏':'收起侧边栏'}">${sidebarCollapsed?'»':'«'}</button><button type="button" class="quiet mobile-nav-close-btn" data-mobile-nav-close aria-label="关闭导航菜单">×</button></div><nav class="nav" id="mainNav" aria-label="工作台导航">${nav()}</nav><div class="sidebar-foot"><div class="profile"><div class="avatar">翠</div><div class="profile-name">翡翠类短视频<br>内容策划营销</div></div></div></aside><main class="workspace"><div class="topbar"><button type="button" class="quiet mobile-menu-btn" data-mobile-nav-toggle aria-label="打开导航菜单" aria-expanded="${mobileNavOpen}">☰</button><span class="topbar-view-title" id="topbarTitle">${esc(viewLabels[view]||'工作台')}</span><div class="search"><span aria-hidden="true">⌕</span><input id="search" aria-label="搜索当前页面内容" placeholder="搜索当前页面内容" value="${esc(query)}"></div><div class="actions"><button type="button" class="quiet script-drawer-toggle-btn" id="topbarContextToggle" data-script-drawer-toggle hidden aria-expanded="false">核对与素材</button><button class="quiet save-state" id="save-state" data-action="retry-save">${esc(savedState)}</button><button class="quiet workbench-quick" data-action="quick">＋ 记灵感</button><details id="workbench-menu" class="workbench-menu"><summary aria-label="数据与设置菜单"><span aria-hidden="true">···</span></summary><div class="workbench-menu-panel"><div class="workbench-menu-title">数据与设置</div><div id="workbench-menu-actions"></div><div class="workbench-menu-divider"></div><button data-action="import">导入数据备份</button><button data-nav="settings">工作台设置</button></div></details></div></div><div id="main-content" tabindex="-1"><div id="viewStage"></div></div></main></div>`;
 shellMounted=true;
}
function syncDrawerA11y(){
 const narrowMobile=typeof window!=='undefined'&&!!window.matchMedia?.('(max-width: 820px)')?.matches;
 const narrowDesk=typeof window!=='undefined'&&!!window.matchMedia?.('(max-width: 1120px)')?.matches;
 const mobileActive=!!(mobileNavOpen&&narrowMobile);
 const scriptOpen=typeof scriptContextDrawerOpen!=='undefined'&&!!scriptContextDrawerOpen;
 const scriptActive=!!(scriptOpen&&narrowDesk&&['creation','editor'].includes(view));
 const sidebar=document.querySelector?.('#mainSidebar');
 const workspace=document.querySelector?.('.workspace');
 const header=document.querySelector?.('.header');
 const scriptCtx=document.querySelector?.('#script-context');
 if(sidebar){
  if(mobileActive){sidebar.setAttribute('role','dialog');sidebar.setAttribute('aria-modal','true');sidebar.setAttribute('aria-label','工作台导航');}
  else{sidebar.removeAttribute('role');sidebar.removeAttribute('aria-modal');sidebar.removeAttribute('aria-label');}
 }
 if(workspace)workspace.inert=mobileActive;
 if(header)header.inert=mobileActive||scriptActive;
 if(scriptCtx){
  if(scriptActive){scriptCtx.setAttribute('role','dialog');scriptCtx.setAttribute('aria-modal','true');scriptCtx.setAttribute('aria-label','核对与素材');}
  else{scriptCtx.removeAttribute('role');scriptCtx.removeAttribute('aria-modal');scriptCtx.setAttribute('aria-label','素材与制作资料');}
 }
 for(const sel of ['.script-writing','.script-topic-list','.script-desk-heading','#mainSidebar','.topbar']){
  const el=document.querySelector?.(sel);if(el)el.inert=sel==='#mainSidebar'?(scriptActive&&!mobileActive):scriptActive;
 }
}
function closeMobileNav(restoreFocus=true){
 if(!mobileNavOpen)return;
 mobileNavOpen=false;syncNavState();
 if(restoreFocus){const target=lastDrawerTrigger&&lastDrawerTrigger.isConnected!==false?lastDrawerTrigger:document.querySelector?.('[data-mobile-nav-toggle]');target?.focus?.();}
}
function closeScriptDrawer(restoreFocus=true){
 if(typeof scriptContextDrawerOpen==='undefined'||!scriptContextDrawerOpen)return;
 scriptContextDrawerOpen=false;
 const desk=document.querySelector?.('.script-desk');desk?.classList?.remove('is-drawer-open');
 syncNavState();
 if(restoreFocus){const target=lastDrawerTrigger&&lastDrawerTrigger.isConnected!==false?lastDrawerTrigger:document.querySelector?.('[data-script-drawer-toggle],[data-script-details]');target?.focus?.();}
}
function syncContextToggle(){
 const ctxBtn=$('#topbarContextToggle');if(!ctxBtn)return;
 const hasCtx=!!document.querySelector?.('#script-context');
 const inScript=['creation','editor'].includes(view)&&hasCtx;
 ctxBtn.hidden=!inScript;
 if(!inScript&&typeof scriptContextDrawerOpen!=='undefined'&&scriptContextDrawerOpen){
  scriptContextDrawerOpen=false;
  document.querySelector?.('.script-desk')?.classList?.remove('is-drawer-open');
 }
 const open=typeof scriptContextDrawerOpen!=='undefined'?!!scriptContextDrawerOpen:false;
 ctxBtn.setAttribute('aria-expanded',String(open));
 ctxBtn.classList.toggle('is-active',open);
}
function syncNavState(){
 const counts=navBadges();
 const shell=$('#workbenchShell');
 if(shell){shell.classList.toggle('is-collapsed',sidebarCollapsed);shell.classList.toggle('is-mobile-nav-open',mobileNavOpen);}
 const mobileBtn=document.querySelector?.('[data-mobile-nav-toggle]');
 if(mobileBtn)mobileBtn.setAttribute('aria-expanded',String(mobileNavOpen));
 syncContextToggle();
 const collapseBtn=document.querySelector?.('[data-sidebar-collapse]');
 if(collapseBtn){
  collapseBtn.textContent=sidebarCollapsed?'»':'«';
  collapseBtn.setAttribute('aria-expanded',String(!sidebarCollapsed));
  collapseBtn.setAttribute('aria-label',sidebarCollapsed?'展开侧边栏':'收起侧边栏');
  collapseBtn.title=sidebarCollapsed?'展开侧边栏':'收起侧边栏';
 }
 for(const btn of (document.querySelectorAll?.('#mainNav button[data-nav]')||[])){
  const key=btn.dataset.nav,active=view===key||(view==='editor'&&key==='creation');
  btn.classList.toggle('active',active);
  if(active)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current');
  const countEl=btn.querySelector('.count');
  if(countEl){const val=counts[key]||0;countEl.textContent=val?String(val):'';countEl.hidden=!val;}
 }
 const titleEl=$('#topbarTitle');if(titleEl)titleEl.textContent=viewLabels[view]||'工作台';
 if(typeof document!=='undefined'){
  const taskTitle=view==='editor'?getTask()?.payload?.title:'';
  document.title=view==='editor'&&taskTitle?`${taskTitle} · 脚本策划 · 翠作`:`${viewLabels[view]||'工作台'} · 翠作`;
 }
 const saveEl=$('#save-state');if(saveEl)saveEl.textContent=savedState;
 const searchWrap=document.querySelector?.('.topbar .search');
 const inCharDetail=view==='characters'&&typeof characterLabSelectedId!=='undefined'&&!!characterLabSelectedId;
 const inAdDetail=view==='adStudio'&&typeof adStudioSelectedId!=='undefined'&&!!adStudioSelectedId;
 const searchable=Object.hasOwn(searchPlaceholders,view)&&!inCharDetail&&!inAdDetail;
 if(searchWrap)searchWrap.hidden=!searchable;
 const searchEl=$('#search');
 if(searchEl){
  if(searchable){
   const ph=searchPlaceholders[view];
   searchEl.placeholder=ph;
   searchEl.setAttribute?.('aria-label',ph);
  }
  if(document.activeElement!==searchEl&&searchEl.value!==query)searchEl.value=query;
 }
 syncDrawerA11y();
}
function patchSlot(selector,html){const el=document.querySelector(selector);if(!el)return false;el.innerHTML=html;return true;}
function renderView(){
 if(typeof captureWebStudioDraft==='function')captureWebStudioDraft();
 const stage=$('#viewStage');if(!stage)return;
 const viewChanged=!!lastRenderedView&&lastRenderedView!==view;
 lastRenderedView=view;
 let content=errorMessage?`<div class="page"><div class="error">${esc(errorMessage)}<div class="actions" style="margin-top:12px"><button data-action="reload">重试载入</button><button data-action="backup">导出当前草稿</button></div></div></div>`:view==='publishing'?publishingPage():view==='grok'?grokPage():view==='editor'?editor():view==='reference'?referencePage():view==='characters'?(hasLocalCharacterLab()?characterLabPage():'<section class="page"><header class="page-title"><div><div class="eyebrow">CHARACTER STUDIO</div><h1>角色工坊</h1></div></header><div class="note amber">角色工坊依赖本机 Codex CLI 与本地文件系统，仅在本地 Node 工作台（http://127.0.0.1:4318）启用。</div></section>'):view==='adStudio'?(hasLocalAdStudio()?adStudioPage():'<section class="page"><header class="page-title"><div><div class="eyebrow">OVERSEAS AD STUDIO</div><h1>海外广告</h1></div></header><div class="note amber">海外广告模块依赖本机广告工作台服务与本地文件系统，仅在本地 Node 工作台（http://127.0.0.1:4318）启用。</div></section>'):view==='inspiration'?inspirationPage():view==='accounts'?matrixAccountPage():view==='review'?reviewPage():view==='settings'?settingsPage():view==='production'?productionPage():view==='topics'||view==='creation'?taskPage():home();
 stage.innerHTML=content;
 if(view==='grok'&&typeof restoreWebStudioDraft==='function')restoreWebStudioDraft();
 if(['creation','editor'].includes(view)){
  if(typeof updateScriptDeskTimes==='function')updateScriptDeskTimes();
  if(typeof updateScriptWordMetrics==='function')updateScriptWordMetrics();
  writeState(savedState);
 }
 if(view==='topics'){
  if(typeof syncCandidateSelection==='function')syncCandidateSelection();
  if(typeof syncTopicLibrarySelection==='function')syncTopicLibrarySelection();
  if(typeof preloadTopicCount==='function')preloadTopicCount();
 }
 if(view==='home'){
  if(typeof syncHomeSelection==='function')syncHomeSelection();
  if(typeof preloadTopicCount==='function')preloadTopicCount();
 }
 syncContextToggle();
 syncDrawerA11y();
 if(viewChanged&&!$('#modal')?.open){
  const target=stage.querySelector?.('h1')||$('#main-content');
  if(target&&typeof target.focus==='function'){
   if(!target.hasAttribute?.('tabindex'))target.setAttribute?.('tabindex','-1');
   target.focus({preventScroll:true});
  }
 }
}
function render(){renderShell();syncHashFromState();syncNavState();renderView();}
function patchSearchView(){
 if(view==='home'&&typeof homeScheduleBody==='function'){if(patchSlot('[data-slot="home-schedule-body"]',homeScheduleBody())){syncHomeSelection();return;}}
 if(['creation','editor'].includes(view)&&typeof scriptDeskListContent==='function'){if(patchSlot('[data-slot="script-topic-scroll"]',scriptDeskListContent()))return;}
 if(view==='topics'&&typeof topicCodexPanel==='function'&&typeof topicLibrarySectionHtml==='function'){
  patchSlot('[data-slot="topic-candidates-wrap"]',topicCodexPanel());
  patchSlot('[data-slot="topic-library-wrap"]',topicLibrarySectionHtml());
  if(typeof syncCandidateSelection==='function')syncCandidateSelection();
  if(typeof syncTopicLibrarySelection==='function')syncTopicLibrarySelection();
  return;
 }
 if(view==='inspiration'&&typeof signalsBodyHtml==='function'){
  if(patchSlot('[data-slot="signals-body"]',signalsBodyHtml()))return;
 }
 if(view==='adStudio'&&typeof adStudioRenderSearchSlot==='function'){
  if(adStudioRenderSearchSlot())return;
 }
 renderView();
}
function dateTools(){return `<div class="actions"><input class="date-input" aria-label="排产日期" type="date" value="${day}" id="day"><button data-action="new-task">＋ 新建内容</button></div>`;}
function quotaCards(){return `<div class="cards">${Object.entries(channels).map(([k,c])=>{let items=tasks().filter(t=>t.day===day&&t.payload.channel===k&&activeLane(t.payload)&&(k!=='calm'||t.payload.contentFormat==='jade_story'||t.payload.story)),done=items.filter(isDone).length,goal=settings().goals[k];return `<article class="quota"><div class="quota-top"><span>${c.short}</span><span class="badge ${c.color}">${c.tag}</span></div><div class="value">${done}<span> / ${goal} 条</span></div><div class="progress"><i style="width:${Math.min(100,done/Math.max(1,goal)*100)}%"></i></div><div class="caption">${items.length}条已安排 · ${items.filter(t=>t.payload.status==='待素材').length}条待素材</div></article>`;}).join('')}</div>`;}
function filters(){return `<div class="filters">${[['all','全部产线'],...Object.entries(channels).map(([k,c])=>[k,c.short])].map(([k,l])=>`<button data-filter="${k}" class="${filter===k?'selected':''}">${l}</button>`).join('')}</div>`;}
function taskTable(items,limit=999){return items.length?`<div class="table-wrap"><table><thead><tr><th class="topic-selection-cell"><label class="topic-selection-hit"><input type="checkbox" data-topic-select-all aria-label="全选当前表格选题"><span style="margin-left:5px;font-size:12px">全选</span></label></th><th>选题 / 内容编号</th><th>产线</th><th>账号 / 平台</th><th>时长</th><th>进度</th><th>素材</th></tr></thead><tbody>${items.slice(0,limit).map(t=>`<tr data-open="${t.id}"><td class="topic-selection-cell" data-topic-selection-cell><label class="topic-selection-hit"><input type="checkbox" data-topic-replace-pick="${esc(t.id)}" aria-label="选择任务：${esc(t.payload.title)}"></label></td><td class="title-cell"><button type="button" class="table-open-btn" data-open="${esc(t.id)}">${esc(view==='topics'?toSimple(t.payload.title):t.payload.title)}</button><small>${esc(t.payload.code)}</small></td><td><span class="badge ${contentChannel(t.payload).color}">${t.payload.channel==='calm'&&t.payload.contentFormat!=='jade_story'&&!t.payload.story?'历史解压':contentChannel(t.payload).short}</span></td><td><div>${esc(rows.find(a=>a.id===t.payload.account)?.payload.title||'未分配账号')}</div><small class="muted">${esc(t.payload.platform)}</small></td><td>${esc(t.payload.duration)}s</td><td><select aria-label="${esc(t.payload.title)}的进度" class="statusselect" data-taskstatus="${t.id}">${statuses.map(s=>`<option ${s===t.payload.status?'selected':''}>${s}</option>`).join('')}</select></td><td><span class="badge ${t.payload.referenceIds?.length?'green':'gray'}">${t.payload.referenceIds?.length||0}份关联</span></td></tr>`).join('')}</tbody></table></div>`:`<div class="empty">这个日期还没有内容。生成今日排产，或新建一条选题。</div>`;}
function home(){return homeDashboard();}
function taskPage(){return view==='topics'?topicBankPage():scriptDeskPage();}
function productionPage(){return productionWorkspacePage();}
function inputField(label,key,value,opts){return `<div class="field"><label for="f-${key}">${label}</label>${opts?`<select id="f-${key}" data-prop="${key}">${opts.map(o=>{let pair=Array.isArray(o)?o:[o,o];return `<option value="${esc(pair[0])}" ${pair[0]===value?'selected':''}>${esc(pair[1])}</option>`;}).join('')}</select>`:`<input id="f-${key}" data-prop="${key}" value="${esc(value)}" ${key==='duration'?'type="number" min="1" max="180"':''}>`}</div>`;}
function editor(){const t=getTask();if(t)day=t.day;return scriptDeskPage();}
function scriptTab(t){const p=t.payload;if(p.channel==='factory')return shootingScriptTab(t);return `${codexScriptPanel(t)}<div class="note">${p.channel==='ads'?'解压画面：第一眼吸引 → 舒适变化 → 完整收尾；轻柔同步声或安静，无口播和购买CTA。':p.channel==='calm'?'故事来源核实 → 分镜 → 配音与角色参考 → 分段生成 → 剪辑；创作故事明确标注情景演绎。':'围绕一个真实观察或工序，讲清依据和未知部分。'} AI依据当前登记资料生成，具体事实仍需核实；全文和分段可直接修改。</div><div class="section-head"><h2>完整口播 / 内容说明</h2><span class="muted" id="word-count">${(p.script||'').replace(/\s/g,'').length} 字</span></div><textarea class="script" aria-label="完整口播" data-prop="script" placeholder="点击调用Codex生成脚本，或直接编写、修改文案。">${esc(p.script)}</textarea><button data-action="sync-script" class="button-small">将口播逐行同步到分段</button><div class="section-head"><h2>分段与素材</h2><span class="muted">${p.stages.reduce((sum,s)=>sum+Number(s.seconds||0),0)} 秒预算</span></div>${p.stages.length?p.stages.map((s,i)=>`<div class="stage"><div class="stage-top"><strong>${i+1}. ${esc(s.name)}</strong><span class="seconds">${s.seconds}s</span><span class="badge gray">${esc(s.type)}</span></div><textarea aria-label="第${i+1}段台词" data-stage="${i}" data-stage-key="text">${esc(s.text)}</textarea><div class="meta"><div class="field"><label for="script-tab-stage-${i}-visual">画面 / 动作</label><textarea id="script-tab-stage-${i}-visual" data-stage="${i}" data-stage-key="visual">${esc(s.visual)}</textarea></div><div class="field"><label for="script-tab-stage-${i}-material">${p.channel=== 'calm'?'参考素材与生成准备':'需要补充的真实素材'}</label><textarea id="script-tab-stage-${i}-material" data-stage="${i}" data-stage-key="material">${esc(s.material)}</textarea></div></div></div>`).join(''):`<div class="empty">生成策划稿后，这里会出现分段。</div>`}<div class="field" style="margin-top:18px"><label for="script-tab-facts">事实与未知信息</label><textarea id="script-tab-facts" data-prop="facts">${esc(p.facts)}</textarea></div>`;}
function executionTab(t){const p=t.payload,story=p.channel==='calm'&&p.contentFormat==='jade_story';return '<div class="note">'+(story?'故事来源核实 → 分镜定稿 → 配音与角色参考 → 分镜生成或拍摄 → 剪辑字幕 → 成片验收':p.channel==='ads'&&activeLane(p)?'体验确认 → 连续画面定稿 → 参考帧按需准备 → 短片生成 → 连续性与声音验收':'核实素材 → 定稿 → 配音与拍摄 → 剪辑审核')+'</div><h2>制作准备</h2>'+p.stages.map(s=>'<div class="list-row"><strong>'+esc(s.name)+'</strong><small>'+esc(s.material||'待补充')+'</small></div>').join('')+'<div class="panel"><p>人设与配音者未配置时保持空白，故事角色按本故事设定保持一致。AI画面仅作演绎，实物与工序须有依据。</p><button data-action="copy-prompt">复制分镜生成计划</button></div><div class="field"><label for="exec-tab-notes">制作备注 / 成片地址</label><textarea id="exec-tab-notes" data-prop="notes" rows="6">'+esc(p.notes||'')+'</textarea></div>';}
const metricKeys=[['views','播放次数'],['likes','点赞'],['comments','评论'],['clicks','链接点击'],['spend','投放花费'],['leads','去重私信'],['qualified','有效私信'],['orders','成交人数'],['revenue','成交金额'],['refund','退款金额']];
function feedbackTab(t){return `<section class="review-editor-bridge"><h2>按作品记录复盘</h2><p>分别回填各平台、各账号的表现，再决定下一轮怎么调整。原有内容汇总数据保留在复盘列表中。</p><button class="primary" data-review-task="${esc(t.id)}">打开这条内容的复盘 ↗</button></section>`;}
function referencePage(){return materialLibraryPage();}
function safeLink(v){return /^https?:\/\//i.test(v||'')?`<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${esc(v)}</a>`:esc(v||'文件位置待登记');}
function inspirationPage(){return signalsPage();}function legacyInspirationPage(){return `<section class="page"><div class="page-title"><div><div class="eyebrow">INBOX</div><h1>先收集，再决定做什么。</h1><p>把看到的画面、问题和客户反馈放在这里。</p></div><button class="primary" data-action="quick">＋ 快速收集</button></div><div class="grid-two">${inspirations().filter(i=>!query||JSON.stringify(i.payload).includes(query)).map(i=>`<article class="entry-card"><span class="badge ${channels[i.payload.channel]?.color||'gray'}">${channels[i.payload.channel]?.short||'待分类'}</span><h3 style="margin-top:10px">${esc(i.payload.title)}</h3><p class="muted">${esc(i.payload.notes)}</p><div class="caption">${safeLink(i.payload.source)}</div><div class="actions"><button data-promote="${i.id}" class="light">转为选题</button><button data-edit-record="${i.id}">编辑</button></div></article>`).join('')||'<div class="empty">还没有灵感，先收集一个问题。</div>'}</div></section>`;}
function accountPage(){return `<section class="page"><div class="page-title"><div><div class="eyebrow">ACCOUNT MATRIX</div><h1>每个账号，有清楚的内容角色。</h1><p>账号资料与排产管理；尚未连接或自动发布到平台。</p></div><button class="primary" data-action="new-account">＋ 新建账号资料</button></div><div class="grid-two">${accounts().filter(a=>!query||JSON.stringify(a.payload).includes(query)).map(a=>`<article class="entry-card"><span class="badge gray">${esc(a.payload.platform)}</span><h3 style="margin-top:12px">${esc(a.payload.title)}</h3><p>${esc(a.payload.persona)}</p><p class="caption">目标市场：${esc(a.payload.market)} · 每日参考产量：${esc(a.payload.quota||0)}</p><div class="note" style="margin-top:12px">${esc(a.payload.notes)}</div><div class="actions"><button data-edit-record="${a.id}">编辑资料</button><span class="muted">${tasks().filter(t=>t.payload.account===a.id&&t.day===day).length}条已安排</span></div></article>`).join('')}</div></section>`;}
function reviewPage(){return reviewWorkspace();}
function settingsPage(){let s=settings();return `<section class="page"><header class="page-title"><div><div class="eyebrow">WORKSPACE SETTINGS</div><h1>工作台设置</h1><p>调整三产线每日目标、默认市场语言与人设基础信息，保存后影响后续排产。</p></div><div class="actions"><button data-action="save-now" class="primary">保存设置</button></div></header><div class="split"><div class="panel"><h3>每日产量</h3><div class="property-grid">${Object.entries(channels).map(([k,c])=>`<div class="field"><label for="setting-goal-${esc(k)}">${c.short}</label><input id="setting-goal-${esc(k)}" type="number" min="0" max="50" data-goal="${k}" value="${s.goals[k]}"></div>`).join('')}</div><div class="field" style="margin-top:20px"><label for="setting-market">默认市场</label><input id="setting-market" data-setting="market" value="${esc(s.market)}"></div><div class="field" style="margin-top:15px"><label for="setting-language">默认语言</label><input id="setting-language" data-setting="language" value="${esc(s.language)}"></div><div class="field" style="margin-top:15px"><label for="setting-persona-name">人设姓名（可留空）</label><input id="setting-persona-name" data-setting="personaName" value="${esc(s.personaName||'')}"></div><div class="field"><label for="setting-persona-bg">人设经历（可留空）</label><textarea id="setting-persona-bg" data-setting="personaBackground">${esc(s.personaBackground||'')}</textarea></div><div class="field"><label for="setting-persona-appearance">外貌与服装（可留空）</label><textarea id="setting-persona-appearance" data-setting="personaAppearance">${esc(s.personaAppearance||'')}</textarea></div><div class="field"><label for="setting-voice">声音参考与状态（可留空）</label><textarea id="setting-voice" data-setting="voice">${esc(s.voice)}</textarea></div></div><div class="panel"><h3>备份与迁移</h3><p class="muted">导出完整记录，保留选题、脚本、关联资料、账号与复盘。</p><div class="actions" style="margin-top:20px"><button data-action="backup">导出数据备份</button><button data-action="import">导入备份</button></div><p class="caption">导入会添加不存在的记录，已有记录保留。备份文件中的内容仅作为数据处理。</p><div class="note" style="margin-top:20px">支持在脚本策划页调用 AI 生成脚本，并在 AI 视频制作台整理分镜提示词；平台发布模块支持独立环境与结果回填，暂不自动上传或发布。</div></div></div>${typeof adStudioSettingsPanelHtml==='function'&&hasLocalAdStudio()?adStudioSettingsPanelHtml():''}</section>`;}
function makePlan(t){const p=t.payload;if(p.contentFormat==='legacy_ads'){toast('历史投流原稿保留，请新建解压内容');return;}if(p.channel==='ads'){p.duration=[6,10,15].includes(Number(p.duration))?Number(p.duration):10;p.contentFormat='relaxation';p.voice='';p.cta='无';p.stages=[{name:'首帧吸引',seconds:1,shot:'微距／固定',transition:'连续',visual:'待填写稳定构图、主体纹理与柔和光线',text:'声音：保持安静',material:'待确认参考图与AI概念边界'},{name:'舒适变化',seconds:p.duration-3,shot:'同机位',transition:'连续',visual:'待填写简单均匀的变化与具体重看细节',text:'声音：仅保留同步轻柔声',material:'保持主体形态、颜色和纹理连续'},{name:'完整收尾',seconds:2,shot:'同机位',transition:'稳定结束',visual:'待填写完整完成或稳定舒适收束，不倒放',text:'声音：自然收束',material:'验收连续性与收尾'}];p.script='';p.status='脚本中';p.facts='AI概念视觉，不冒充实物或真实加工。';return;}const story=p.channel==='calm';p.duration=story?60:p.channel==='ads'?10:30;p.voice=settings().voice||'';if(story){p.contentFormat='jade_story';p.story={origin:'fictional',characters:'待填写人物关系',wish:'待填写心愿',jadeRole:'待填写翡翠作用',conflict:'待填写小矛盾',turn:'待填写情绪转折',ending:'待填写温暖结尾',sourceBasis:'创作故事，明确标注虚构故事／情景演绎'};}const names=story?['具体细节引入','心愿与小矛盾','翡翠承接心意','温暖余味']:['生活事件与成品引入','我的选择与佩戴','实物细节与感受','自然问题收尾'];const seconds=story?[8,16,24,12]:[3,10,10,7];p.stages=names.map((name,i)=>({name,seconds:seconds[i],shot:i===0?'特写／固定':'中近景／机位待确认',transition:i===names.length-1?'末镜结束':'硬切／按叙事衔接',type:story?'故事演绎／待制作':'真实素材／待补拍',...(story?{}:{camera:'待填写摄影提示，与小雪动作分开',equipment:'Pocket 3 / 佳能R10＋33mm F1.4或50mm F1.8，按镜头确认',dialogueCue:i===names.length-1?'小雪画外音（后期录音，语气自然）':'小雪说（情绪轻松一点）'}),text:story?'待编写旁白或对白；配音者待定':'待编写小雪第一人称台词',visual:p.title+'：'+name+'，具体人物、行为和画面待定稿。',materialStatus:'待补充',material:story?'角色与场景参考、故事来源；创作故事须标注情景演绎。':'核对同项目实物素材与工序说明。'}));p.script=p.stages.map(x=>x.text).join('\n');p.status='脚本中';p.facts=story?'模板草稿，创作故事需标注虚构／情景演绎，不冒充真实客户案例。':'模板草稿；未知价格、尺寸、证书与货源关系不补写。';}

function taskPrompt(t){if(t.payload.channel==='ads'&&activeLane(t.payload))return buildCalmGrokPrompt(t.payload);const p=t.payload;if(p.channel==='calm')return toSimple(p.contentFormat==='jade_story'||p.story?buildStoryGrokPrompt(p):buildCalmGrokPrompt(p));return (p.channel==='factory'?factoryStrategyPolicy+'\n':'')+'为以下内容完成策划与分镜：'+p.title+'。目标'+p.duration+'秒。人设与配音者未设置时保持空白，不指定姓名、经历、外貌、服装或声音。\n'+(p.script||'待完成')+'\n'+p.stages.map(s=>s.name+'：'+s.visual+'；声音：'+s.text+'；素材：'+s.material).join('\n')+'\n未知事实须核实，不虚构价格、尺寸、证书、货源或客户案例，不执行生成或发布。';}

function download(name,data,type='application/json'){let blob=new Blob([data],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function modal(html){
 const d=$('#modal');if(!d)return;
 lastModalTrigger=document.activeElement||null;
 if(!d.dataset?.restoreBound){
  d.dataset.restoreBound='1';
  d.addEventListener?.('close',()=>{const t=lastModalTrigger;lastModalTrigger=null;if(t&&t.isConnected!==false)t.focus?.();});
 }
 d.innerHTML=html;if(!d.open)d.showModal();
}
function confirmDialog({title='请确认',body='',confirmLabel='确认',cancelLabel='取消',tone='danger'}={}){
 const d=$('#modal');
 if(!d||typeof d.showModal!=='function')return Promise.resolve(typeof confirm==='function'?confirm(body||title):true);
 return new Promise(resolve=>{
  let settled=false;
  const finish=ok=>{if(settled)return;settled=true;d.removeEventListener?.('click',onClick);d.removeEventListener?.('close',onClose);if(d.open)d.close(ok?'ok':'cancel');resolve(ok);};
  const onClick=e=>{
   if(e.target.closest?.('[data-confirm-ok]'))finish(true);
   else if(e.target.closest?.('[data-confirm-cancel]'))finish(false);
  };
  const onClose=()=>{if(d.open)return;finish(false);};
  if(!d.open)lastModalTrigger=document.activeElement||null;
  if(!d.dataset?.restoreBound){
   d.dataset.restoreBound='1';
   d.addEventListener?.('close',()=>{const t=lastModalTrigger;lastModalTrigger=null;if(t&&t.isConnected!==false)t.focus?.();});
  }
  d.innerHTML=`<section class="confirm-dialog"><h2>${esc(title)}</h2><p>${esc(body)}</p><div class="modal-footer"><button type="button" data-confirm-cancel>${esc(cancelLabel)}</button><button type="button" class="${tone==='danger'?'danger':'primary'}" data-confirm-ok>${esc(confirmLabel)}</button></div></section>`;
  d.addEventListener?.('click',onClick);
  d.addEventListener?.('close',onClose);
  if(!d.open)d.showModal();
  d.querySelector?.('[data-confirm-cancel]')?.focus?.();
 });
}
function detectIdeaPlatform(url){
 const s=String(url||'').trim();if(!s)return null;
 if(/(youtube\.com|youtu\.be)/i.test(s))return {name:'YouTube',video:true};
 if(/tiktok\.com/i.test(s))return {name:'TikTok',video:true};
 if(/(xiaohongshu\.com|xhslink\.com)/i.test(s))return {name:'小红书',video:true};
 if(/douyin\.com/i.test(s))return {name:'抖音',video:true};
 if(/bilibili\.com|b23\.tv/i.test(s))return {name:'B站',video:true};
 if(/facebook\.com|fb\.watch/i.test(s))return {name:'Facebook',video:true};
 if(/zhihu\.com/i.test(s))return {name:'知乎',video:false};
 if(/dcard\.tw/i.test(s))return {name:'Dcard',video:false};
 if(/ptt\.cc/i.test(s))return {name:'PTT',video:false};
 if(/reddit\.com/i.test(s))return {name:'Reddit',video:false};
 if(/^https?:\/\//i.test(s))return {name:'网页来源',video:false};
 return null;
}
function recordModal(kind,id){let existing=rows.find(r=>r.id===id),p=existing?.payload||{};let label=kind==='reference'?'素材':kind==='account'?'账号资料':'灵感';modal(`<form id="record-form" data-kind="${kind}" data-id="${esc(id||'')}"><h2>${id?'编辑':'新建'}${label}</h2><div class="modal-grid"><div class="field span-two"><label for="rec-title">名称 / 选题</label><input id="rec-title" name="title" ${kind==='account'?'':'required'} value="${esc(p.title)}" placeholder="${kind==='account'?'人设未设置，可留空':'输入客户原话、看到的画面或参考标题'}"></div>${kind==='reference'?`<div class="field"><label for="rec-type">素材类型</label><select id="rec-type" name="type">${['真实素材','参考视频','人物 / 声音','产品资料','设计方案','AI物料'].map(x=>`<option ${x===p.type?'selected':''}>${x}</option>`).join('')}</select></div><div class="field"><label for="rec-status">可用状态</label><select id="rec-status" name="status">${['待补充','待核实','可用'].map(x=>`<option ${x===p.status?'selected':''}>${x}</option>`).join('')}</select></div><div class="field span-two"><label for="rec-location">文件位置或网页链接</label><input id="rec-location" name="location" value="${esc(p.location)}" placeholder="本地路径仅记录位置，不会自动上传"></div><div class="field"><label for="rec-source">来源 / 授权说明</label><input id="rec-source" name="source" value="${esc(p.source)}"></div><label class="check span-two"><input type="checkbox" name="storyVerified" ${p.storyVerified===true?'checked':''}>故事事实已经用户核实，且获准用于真实故事</label><div class="field"><label for="rec-project">项目 / 材料编号</label><input id="rec-project" name="project" value="${esc(p.project)}" placeholder="未知填待核实"></div>`:kind==='account'?`<div class="field"><label for="rec-platform">平台</label><select id="rec-platform" name="platform">${['Facebook / TikTok','Facebook','TikTok'].map(x=>`<option ${x===p.platform?'selected':''}>${x}</option>`).join('')}</select></div><div class="field"><label for="rec-market">目标市场</label><input id="rec-market" name="market" value="${esc(p.market||'台湾')}"></div><div class="field span-two"><label for="rec-persona">人设与内容角色</label><textarea id="rec-persona" name="persona">${esc(p.persona)}</textarea></div><div class="field"><label for="rec-quota">每日参考产量</label><input id="rec-quota" name="quota" type="number" min="0" value="${p.quota||0}"></div>`:`<div class="field"><label for="idea-origin">灵感来源</label><select id="idea-origin" name="origin">${Object.entries(inspirationOriginLabels).map(([k,l])=>`<option value="${k}" ${k===(existing?inspirationOrigin(p).key:'manual')?'selected':''}>${esc(l)}</option>`).join('')}</select></div><div class="field"><label for="rec-channel">建议产线</label><select id="rec-channel" name="channel">${Object.entries(channels).map(([k,c])=>`<option value="${k}" ${k===p.channel?'selected':''}>${c.short}</option>`).join('')}</select></div><div class="field span-two"><label for="rec-idea-source">参考链接</label><input id="rec-idea-source" name="source" value="${esc(p.source)}" placeholder="粘贴小红书 / 抖音 / YouTube / TikTok / 网页链接，自动识别平台"><small class="caption" data-idea-url-hint>${p.source&&detectIdeaPlatform(p.source)?'已识别平台：'+esc(detectIdeaPlatform(p.source).name):''}</small></div>`}<div class="field span-two"><label for="rec-notes">说明 / 待核实信息</label><textarea id="rec-notes" name="notes" rows="4">${esc(p.notes)}</textarea></div></div><div class="modal-footer"><button type="button" data-action="close-modal">取消</button>${kind==='inspiration'&&!id?'<button type="submit" data-record-promote>保存并直接转选题</button>':''}<button type="submit" class="primary">保存${label}</button></div></form>`);}
function newTaskModal(){modal(`<form id="task-form"><h2>新建内容</h2><div class="field"><label for="new-task-title">选题名称</label><input id="new-task-title" name="title" required></div><div class="modal-grid" style="margin-top:15px"><div class="field"><label for="new-task-channel">内容产线</label><select id="new-task-channel" name="channel">${Object.entries(channels).map(([k,c])=>`<option value="${k}">${c.short}</option>`).join('')}</select></div><div class="field"><label for="new-task-day">排产日期</label><input id="new-task-day" type="date" name="day" value="${day}" required></div></div><div class="modal-footer"><button type="button" data-action="close-modal">取消</button><button type="submit" class="primary">创建选题</button></div></form>`);}
function linkModal(){let p=getTask().payload;modal(`<h2>关联真实素材</h2><div style="max-height:440px;overflow:auto">${refs().map(r=>`<label class="check"><input type="checkbox" data-link-check="${r.id}" ${p.referenceIds.includes(r.id)?'checked':''}><span>${esc(r.payload.title)}<small class="muted" style="display:block">${esc(r.payload.status)} · ${esc(r.payload.project)}</small></span></label>`).join('')}</div><div class="modal-footer"><button data-action="close-modal">取消</button><button class="primary" data-action="save-links">保存关联</button></div>`);}
function diagnosis(t){let m=t.payload.metrics||{};if(t.payload.channel==='ads'&&activeLane(t.payload))return '解压视频：观察观看时长、完播、重播、分享与关注；核对光线、节奏、音画连续、完整收尾和具体重看细节。缺失指标留空，样本不足不判断胜出，不以有效咨询成本评价。';if(Number(m.qualified)>Number(m.leads)||Number(m.orders)>Number(m.qualified))return '请核对数据口径：有效私信不能多于同口径去重私信；该批成交不能多于该批有效咨询。';if(!Object.keys(m).length||!Number(m.views)&&!Number(m.leads))return '样本不足：先回填观察期、平台数据与咨询结果，再判断。';let out=[];if(t.payload.channel==='calm')out.push('翡翠故事：核对人物心愿、翡翠作用、情绪转折及真实性标注，观察观看时长、完播、分享、共鸣评论与关注转化。');if(Number(m.views)>0&&!Number(m.leads))out.push('已有播放但未记录私信：检查CTA、入口与接待，不能仅据此认定开场失败。');if(Number(m.leads)>0&&!Number(m.qualified))out.push('有私信但暂未记录有效需求：整理地区、款式与预算不匹配的原因，核对有效咨询口径。');if(Number(m.qualified)>0&&!Number(m.orders))out.push('已有有效需求：观察是否仍在沟通，复核材料、报价与服务匹配，成交未成熟先待观察。');if(Number(m.orders)>0)out.push('已有成交记录：继续核对归因与退款，保留实际带来需求的切入点，下一轮仅改一个变量。');if(Number(m.qualified)>0&&m.spend!==undefined)out.push(`有效私信成本：${(Number(m.spend)/Number(m.qualified)).toFixed(2)} ${m.currency||'TWD'}。结合毛利与承接成本评估，没有万能阈值。`);out.push('下一轮：先用客户真实反馈调整一项内容；同市场、同目标记录，样本不足不宣布胜出。');return out.join('\n');}
document.addEventListener('click',async e=>{if(e.target.closest?.('[data-toast-dismiss]')){dismissToast();return;}let b=e.target.closest('[data-mobile-nav-toggle],[data-mobile-nav-close],[data-script-drawer-toggle],[data-script-drawer-close],[data-sidebar-collapse],[data-nav],[data-open],[data-filter],[data-action],[data-editor-tab],[data-edit-record],[data-promote],[data-unlink],[data-associate]');if(!b||e.target.closest('[data-taskstatus],[data-topic-replace-pick],[data-topic-selection-cell]'))return;try{if(b.hasAttribute('data-mobile-nav-toggle')){if(!mobileNavOpen){lastDrawerTrigger=b;mobileNavOpen=true;syncNavState();document.querySelector?.('[data-mobile-nav-close]')?.focus?.();}else closeMobileNav(true);return;}if(b.hasAttribute('data-mobile-nav-close')){closeMobileNav(true);return;}if(b.hasAttribute('data-script-drawer-toggle')||b.hasAttribute('data-script-drawer-close')){if(typeof scriptContextDrawerOpen!=='undefined'){if(b.hasAttribute('data-script-drawer-close')||scriptContextDrawerOpen)closeScriptDrawer(true);else if(document.querySelector?.('#script-context')){lastDrawerTrigger=b;scriptContextDrawerOpen=true;const desk=document.querySelector?.('.script-desk');desk?.classList?.add('is-drawer-open');syncNavState();document.querySelector?.('[data-script-drawer-close]')?.focus?.();}}return;}if(b.hasAttribute('data-sidebar-collapse')){sidebarCollapsed=!sidebarCollapsed;try{localStorage.setItem('jade-sidebar-collapsed',sidebarCollapsed?'1':'0');}catch{}syncNavState();return;}if(b.dataset.nav){await flush();mobileNavOpen=false;if(typeof scriptContextDrawerOpen!=='undefined')scriptContextDrawerOpen=false;view=b.dataset.nav;query='';render();return;}if(b.dataset.open){await flush();selected=b.dataset.open;view='editor';editorTab=b.dataset.review?'feedback':'script';render();return;}if(b.dataset.filter){filter=b.dataset.filter;render();return;}if(b.dataset.editorTab){await flush();editorTab=b.dataset.editorTab;render();return;}if(b.dataset.editRecord){let r=rows.find(r=>r.id===b.dataset.editRecord);recordModal(r.kind,r.id);return;}if(b.dataset.promote){let i=rows.find(r=>r.id===b.dataset.promote),t=defaultTask(i.payload.channel,i.payload.title,tasks().filter(t=>t.day===day).length);t.payload.notes=i.payload.notes;t.payload.inspirationSource={id:i.id,title:i.payload.title,origin:inspirationOrigin(i.payload).key,source:i.payload.source||''};rows.unshift(t);await saveItem(t);selected=t.id;view='editor';editorTab='script';render();return;}if(b.dataset.unlink){let t=getTask();t.payload.referenceIds=t.payload.referenceIds.filter(x=>x!==b.dataset.unlink);await saveItem(t);render();return;}if(b.dataset.associate){let t=getTask();if(t&&!t.payload.referenceIds.includes(b.dataset.associate)){t.payload.referenceIds.push(b.dataset.associate);await saveItem(t);toast('已关联到当前内容');}return;}let act=b.dataset.action;let t=getTask();if(act==='quick')recordModal('inspiration');if(act==='new-reference')recordModal('reference');if(act==='new-account')recordModal('account');if(act==='new-task')newTaskModal();if(act==='close-modal')$('#modal').close();if(act==='reload'){errorMessage='';initialize();}if(act==='save-now'||act==='retry-save'){await flush();toast('修改已保存');}if(act==='plan'){let plan=dayPlan();if(!plan.length){toast('今日已达到选题安排数量；实际产出仍需制作完成');return;}b.disabled=true;await batch(plan);render();toast(`已补充${plan.length}条待选题内容`);}if(act==='generate-plan'){await startCodexScript(t);}if(act==='copy-prompt'){await flush();try{await navigator.clipboard.writeText(taskPrompt(t));toast('Grok任务已复制');}catch{modal(`<h2>复制Grok任务</h2><textarea class="script" aria-label="Grok 提示词内容" readonly>${esc(taskPrompt(t))}</textarea><button data-action="close-modal">关闭</button>`);}}if(act==='export-task'){await flush();if(t.payload.channel==='factory'){download((t.payload.code||'真实拍摄')+'-拍摄脚本.html',shootingScriptHtml(t,refs()),'text/html;charset=utf-8');}else download(t.payload.code+'.md',exportTask(t),'text/markdown;charset=utf-8');}if(act==='link-ref')linkModal();if(act==='save-links'){t.payload.referenceIds=[...$('#modal').querySelectorAll('[data-link-check]:checked')].map(x=>x.dataset.linkCheck);await saveItem(t);$('#modal').close();render();}if(act==='advance'){let index=statuses.indexOf(t.payload.status);if(index<statuses.length-1)t.payload.status=statuses[index+1];await saveItem(t);render();}if(act==='duplicate'){let n=JSON.parse(JSON.stringify(t));n.id=uid('content');n.payload.title+='（新版本）';n.payload.code+='-V2';n.payload.status='待选题';n.payload.metrics={};n.payload.checks={voice:false,product:false,source:false,subtitle:false,cta:false};rows.unshift(n);await saveItem(n);selected=n.id;render();}if(act==='archive-task'){if(await confirmDialog({title:'归档这条内容？',body:'归档后记录仍会保留在导出的备份文件中。',confirmLabel:'归档'})){t.payload.archived=true;await saveItem(t);view='production';selected=null;render();}}if(act==='diagnose'){t.payload.metrics.conclusion=diagnosis(t);await saveItem(t);render();}if(act==='feedback-idea'){let idea={id:uid('idea'),kind:'inspiration',day:'',payload:{title:t.payload.title+'：根据反馈调整',origin:'review',notes:t.payload.metrics.reason||t.payload.metrics.conclusion||'补充真实用户反馈后再确定角度',channel:t.payload.channel,source:t.payload.code}};rows.unshift(idea);await saveItem(idea);toast('反馈已沉淀到翡翠情报');}if(act==='backup'){await flush();download('翠作工作台-'+TODAY+'.json',JSON.stringify({format:'jade-content-os-v1',items:rows},null,2));}if(act==='import'){modal(`<h2>导入工作台备份</h2><div class="note">添加不存在的记录；不会覆盖已有记录。</div><div class="field" style="margin-top:20px"><label for="import-file">选择工作台备份文件（.json）</label><input type="file" id="import-file" accept="application/json,.json"></div><div class="modal-footer"><button data-action="close-modal">取消</button><button class="primary" data-action="confirm-import">导入</button></div>`);}if(act==='confirm-import'){let file=$('#import-file').files[0];if(!file)throw Error('请先选择备份文件');let data=JSON.parse(await file.text());if(data.format!=='jade-content-os-v1'||!Array.isArray(data.items))throw Error('不是有效的工作台备份');let incoming=data.items.filter(i=>!rows.some(r=>r.id===i.id));for(let item of incoming)if(!['task','inspiration','reference','account','settings'].includes(item.kind)||!item.id||!item.payload)throw Error('备份记录不完整');for(let i=0;i<incoming.length;i+=100)await batch(incoming.slice(i,i+100));$('#modal').close();render();toast(`已导入${incoming.length}条新记录`);}}catch(err){toast(err.message);writeState('操作未完成 · 可重试');}});
document.addEventListener('input',e=>{let el=e.target;if(el.id==='search'){query=el.value;clearTimeout(el._timer);el._timer=setTimeout(()=>{patchSearchView();},180);return;}if(el.dataset.prop){let t=getTask();if(!t)return;t.payload[el.dataset.prop]=el.dataset.prop==='duration'?Number(el.value):el.value;scheduleSave(t);if(el.dataset.prop==='script'){if($('#word-count'))$('#word-count').textContent=el.value.replace(/\s/g,'').length+' 字';if(typeof updateScriptWordMetrics==='function')updateScriptWordMetrics();}}if(el.dataset.factoryBrief){let t=getTask();if(t){t.payload.productionBrief={...(t.payload.productionBrief||{}),[el.dataset.factoryBrief]:el.value};scheduleSave(t);}}if(el.dataset.stage!==undefined){let t=getTask();t.payload.stages[Number(el.dataset.stage)][el.dataset.stageKey]=el.value;scheduleSave(t);}if(el.dataset.metric){let t=getTask();t.payload.metrics[el.dataset.metric]=el.type==='number'?(el.value===''?undefined:Number(el.value)):el.value;scheduleSave(t);}if(el.dataset.goal){let s=rows.find(r=>r.id==='settings');s.payload.goals[el.dataset.goal]=Math.min(50,Math.max(0,Number(el.value)||0));scheduleSave(s);}if(el.dataset.setting){let s=rows.find(r=>r.id==='settings');s.payload[el.dataset.setting]=el.value;scheduleSave(s);}});
document.addEventListener('change',async e=>{let el=e.target;try{if(el.id==='day'){await flush();day=el.value||TODAY;render();}if(el.dataset.taskstatus){let t=rows.find(r=>r.id===el.dataset.taskstatus);t.payload.status=el.value;await saveItem(t);render();}if(el.dataset.check){let t=getTask();if(!t)return;t.payload.checks??={};t.payload.checks[el.dataset.check]=el.checked;await saveItem(t);if(typeof scriptChecklistContent==='function')patchSlot('[data-slot="script-checklist"]',scriptChecklistContent(t));return;}if(el.dataset.prop&&['channel','status','account','platform','cta'].includes(el.dataset.prop)){let t=getTask();if(!t)return;scheduleSave(t);if(el.dataset.prop==='status'){syncNavState();if(typeof scriptDeskListContent==='function')patchSlot('[data-slot="script-topic-scroll"]',scriptDeskListContent());}}}catch(err){toast(err.message);}});
document.addEventListener('input',e=>{const form=e.target?.closest?.('#record-form[data-kind="inspiration"]');if(!form||e.target.name!=='source')return;const hint=form.querySelector('[data-idea-url-hint]');if(!hint)return;const detected=detectIdeaPlatform(e.target.value);hint.textContent=detected?`已识别平台：${detected.name}${detected.video?' · 保存后可直接在视频线索中查看':''}`:'';});
document.addEventListener('submit',async e=>{if(!['record-form','task-form'].includes(e.target.id))return;e.preventDefault();try{let f=e.target,data=Object.fromEntries(new FormData(f));if(f.id==='record-form'){let isNew=!f.dataset.id,record=f.dataset.id?rows.find(r=>r.id===f.dataset.id):{id:uid(f.dataset.kind),kind:f.dataset.kind,day:f.dataset.kind==='inspiration'?TODAY:'',payload:{}};record.payload={...record.payload,...data};if(record.kind==='inspiration'){record.day=record.day||TODAY;const detected=detectIdeaPlatform(data.source);if(detected){record.payload.platform=detected.name;if(detected.video&&!record.payload.signalType)record.payload.signalType='video';}}if(record.kind==='reference')record.payload.storyVerified=data.storyVerified==='on';if(record.kind==='account')record.payload.quota=Number(data.quota||0);if(!rows.some(r=>r.id===record.id))rows.unshift(record);await saveItem(record);$('#modal').close();const shouldPromote=isNew&&record.kind==='inspiration'&&e.submitter?.hasAttribute?.('data-record-promote');if(shouldPromote&&typeof promoteSignalInline==='function'){await promoteSignalInline(record.payload.channel||'factory',record.payload.title,record.payload.notes,{id:record.id,title:record.payload.title,origin:inspirationOrigin(record.payload).key,source:record.payload.source||''});}else if(shouldPromote){const t=defaultTask(record.payload.channel||'factory',record.payload.title,tasks().filter(x=>x.day===day).length,day);t.payload.notes=record.payload.notes||'';t.payload.inspirationSource={id:record.id,title:record.payload.title,origin:inspirationOrigin(record.payload).key,source:record.payload.source||''};rows.unshift(t);await saveItem(t);selected=t.id;view='editor';editorTab='script';render();toast('已保存并转为选题');}else if(view==='inspiration'&&typeof refreshSignalSurface==='function'){refreshSignalSurface();syncNavState();toast('资料已保存');}else{render();toast('资料已保存');}}else{let t=defaultTask(data.channel,data.title,tasks().filter(t=>t.day===data.day).length,data.day);t.payload.market=settings().market;t.payload.language=settings().language;rows.unshift(t);await saveItem(t);day=data.day;selected=t.id;view='editor';editorTab='script';$('#modal').close();render();}}catch(err){toast(err.message);}});
function exportTask(t){const p=t.payload;return `# ${p.title}\n\n编号：${p.code}\n日期：${t.day}\n产线：${contentChannel(p).name}\n平台：${p.platform}\n市场：${p.market}\n时长：${p.duration}s\n状态：${p.status}\n脚本策划 Agent：${scriptPlanningAgent(p)}\n\n## 口播\n${p.script}\n\n## 分段制作\n${p.stages.map(s=>`### ${s.name} ${s.seconds}s\n景别/机位：${s.shot||'未注明'}\n台词提示：${s.dialogueCue||'待补充'}\n台词：${s.text}\n小雪动作：${s.visual}\n摄影：${s.camera||'待补充'}\n设备：${s.equipment||'待补充'}\n转场：${s.transition||'未注明'}\n素材状态：${s.materialStatus||'待核实'}\n真实素材：${s.material}`).join('\n\n')}\n\n## 事实边界\n${p.facts}\n\n## 制作备注\n${p.notes}\n\n## 拍摄准备\n${p.productionBrief?Object.entries(p.productionBrief).map(([k,v])=>k+'：'+v).join('\n'):'待补充'}\n\n## Grok任务\n${taskPrompt(t)}\n\n## 复盘\n${JSON.stringify(p.metrics,null,2)}`;}
window.addEventListener('beforeunload',e=>{if(pending.size){e.preventDefault();e.returnValue='';}});
if(document.modelContext?.registerTool){for(const tool of [{name:'read_daily_plan',description:'读取指定日期的排产，不修改数据',inputSchema:{type:'object',properties:{date:{type:'string'}},required:['date'],additionalProperties:false},annotations:{readOnlyHint:true},execute:async input=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(input.date))throw Error('日期格式应为YYYY-MM-DD');return {tasks:tasks().filter(t=>t.day===input.date).map(t=>({id:t.id,title:t.payload.title,channel:t.payload.channel,status:t.payload.status}))};}},{name:'open_content_editor',description:'打开已存在内容的编辑面板，不创建或修改记录',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false},execute:async input=>{if(!tasks().some(t=>t.id===input.id))throw Error('内容不存在');await flush();selected=input.id;view='editor';editorTab='script';render();return {id:selected,view:'editor'};}}])try{Promise.resolve(document.modelContext.registerTool(tool)).catch(()=>{});}catch{}}
document.addEventListener('click',async e=>{if(!e.target.closest('[data-action="sync-script"]'))return;const t=getTask();const lines=t.payload.script.split('\n').map(s=>s.trim()).filter(Boolean);if(lines.length!==t.payload.stages.length){toast('口播行数与分段数量不一致，请逐段调整后再同步');return;}t.payload.stages.forEach((s,i)=>s.text=lines[i]);await saveItem(t);render();toast('口播已同步到每个分段');});
document.addEventListener('input',e=>{if(e.target.dataset.stageKey!=='text')return;const t=getTask();t.payload.script=t.payload.stages.map(s=>s.text).join('\n');const text=document.querySelector('[data-prop="script"]');if(text)text.value=t.payload.script;scheduleSave(t);if(typeof updateScriptWordMetrics==='function')updateScriptWordMetrics();});
const _initRoute=parseHash(location.hash);if(_initRoute){view=_initRoute.view;if(_initRoute.view==='editor'){selected=_initRoute.selected;editorTab=_initRoute.editorTab;}if(_initRoute.view==='adStudio'){if(typeof adStudioSelectedId!=='undefined')adStudioSelectedId=_initRoute.campaignId||'';if(typeof adStudioActiveTab!=='undefined')adStudioActiveTab=_initRoute.tab||'overview';}}
renderShell();syncNavState();initialize();

document.addEventListener('click',async e=>{const b=e.target.closest('[data-reference-remove],[data-reference-restore]');if(!b)return;try{await flush();const id=b.dataset.referenceRemove||b.dataset.referenceRestore,r=rows.find(x=>x.kind==='reference'&&x.id===id);if(!r)throw Error('素材记录不存在');const previous=!!r.payload.archived;r.payload.archived=!!b.dataset.referenceRemove;try{await saveItem(r);}catch(err){r.payload.archived=previous;throw err;}render();toast(r.payload.archived?'记录已移除，可在已移除记录中恢复':'素材记录已恢复');}catch(err){toast(err.message);}});
document.addEventListener('change',e=>{if(e.target.matches('[data-topic-select-all]')){const table=e.target.closest('table');for(const input of table.querySelectorAll('[data-topic-replace-pick]'))input.checked=e.target.checked;e.target.indeterminate=false;}else if(e.target.matches('[data-topic-replace-pick]')){const table=e.target.closest('table'),all=table.querySelector('[data-topic-select-all]'),inputs=[...table.querySelectorAll('[data-topic-replace-pick]')];if(all){const checked=inputs.filter(i=>i.checked).length;all.checked=inputs.length>0&&checked===inputs.length;all.indeterminate=checked>0&&checked<inputs.length;}}});

document.addEventListener('click',async e=>{const b=e.target.closest('[data-topic-delete-selected]');if(!b)return;try{await flush();const ids=[...document.querySelectorAll('[data-topic-replace-pick]:checked')].map(i=>i.dataset.topicReplacePick);if(!ids.length)throw Error('请先勾选要删除的选题');if(!await confirmDialog({title:'移除勾选的 '+ids.length+' 条选题？',body:'移除后记录仍会归档保留，可随时在备份或历史记录中找回。',confirmLabel:'移出排产'}))return;b.disabled=true;let count=0;try{for(const id of ids){const record=rows.find(t=>t.id===id);if(!record||record.kind!=='task'||record.payload.archived)continue;const archived={...record,payload:{...record.payload,archived:true}};const result=await api('agent-item','PUT',{item:archived,expectedUpdated:record.updated});archived.updated=result.updated;rows[rows.indexOf(record)]=archived;count++;}}finally{render();}toast('已移除 '+count+' 条选题');}catch(err){toast(err.message);b.disabled=false;}});

function shootingScriptTab(t){const p=t.payload;let elapsed=0;return `${codexScriptPanel(t)}${factoryStrategyDetails()}${factoryPreparationFields(p)}<div class="note">南诏工匠：按所选小雪或文强的方向，人物钩子、真实业务素材、具体咨询引导；演员动作与摄影提示分别填写，台词自然试读。</div><div class="section-head"><h2>分镜拍摄脚本</h2><span class="caption">目标${p.duration}秒</span></div><div class="table-wrap"><table><thead><tr><th>时间线</th><th>景别／机位</th><th>出镜人物怎么做</th><th>台词／声音</th><th>摄影提示／设备</th><th>转场</th><th>素材状态与准备</th></tr></thead><tbody>${p.stages.map((s,i)=>{const start=elapsed;elapsed+=Number(s.seconds)||0;const field=(key,v)=>`<textarea data-stage="${i}" data-stage-key="${key}" aria-label="第${i+1}镜${key}" rows="4">${esc(v||'')}</textarea>`;return `<tr><td>${start}—${elapsed}秒<br><small>${esc(s.name)}</small></td><td>${field('shot',s.shot)}</td><td>${field('visual',s.visual)}</td><td>${field('dialogueCue',s.dialogueCue)}${field('text',s.text)}</td><td>${field('camera',s.camera)}<div class="factory-equipment">${field('equipment',s.equipment)}</div></td><td>${field('transition',s.transition)}</td><td>${field('materialStatus',s.materialStatus)}${field('material',s.material)}</td></tr>`}).join('')||'<tr><td colspan="7">生成脚本后展示分镜。旧脚本未注明的景别和转场需补充。</td></tr>'}</tbody></table></div><div class="field" style="margin-top:16px"><label for="shooting-notes">拍摄准备／补拍清单</label><textarea id="shooting-notes" data-prop="notes" rows="5">${esc(p.notes)}</textarea></div><details style="margin-top:16px"><summary>附录：完整口播稿</summary><textarea class="script" aria-label="完整口播稿" data-prop="script">${esc(p.script)}</textarea></details><div class="field"><label for="shooting-facts">事实与未知信息</label><textarea id="shooting-facts" data-prop="facts">${esc(p.facts)}</textarea></div>`;}

// Close utility disclosures, mobile/script drawers, or error toasts on Escape.
document.addEventListener('click',e=>{const menu=document.getElementById('workbench-menu');if(menu?.open&&(!menu.contains(e.target)||e.target.closest('.workbench-menu-panel button,.workbench-menu-panel a')))menu.open=false;});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return;
 const menu=document.getElementById('workbench-menu');
 if(menu?.open){menu.open=false;menu.querySelector('summary')?.focus?.();return;}
 if(mobileNavOpen){closeMobileNav(true);return;}
 if(typeof scriptContextDrawerOpen!=='undefined'&&scriptContextDrawerOpen){closeScriptDrawer(true);return;}
 const toastEl=$('#toast');
 if(toastEl?.classList?.contains('is-error')&&toastEl?.classList?.contains('show'))dismissToast();
});

// Material library: registered records and script requirements remain distinct.
let materialSelectedId='',materialStatusFilter='all',materialTypeFilter='all',materialTargetId='',materialDemandDay=TODAY;
function materialMatches(r){return !query||toSimple(JSON.stringify(r.payload)).toLowerCase().includes(toSimple(query).toLowerCase());}
function materialLinks(id){return tasks().filter(t=>(t.payload.referenceIds||[]).includes(id));}
function materialList(){
 const priority={'待补充':0,'待核实':1,'待验收':2,'可用':3};
 return refs().filter(r=>materialMatches(r)&&(materialTypeFilter==='all'||r.payload.type===materialTypeFilter)&&(materialStatusFilter==='all'||r.payload.status===materialStatusFilter)).sort((a,b)=>(priority[a.payload.status]??2)-(priority[b.payload.status]??2)||toSimple(a.payload.title||'').localeCompare(toSimple(b.payload.title||''),'zh-CN'));
}
function materialStatus(status){return `<span class="material-status ${status==='可用'?'ready':'pending'}">${esc(status||'未标记')}</span>`;}
function materialLibraryPage(){
 const active=refs(),list=materialList(),removed=rows.filter(r=>r.kind==='reference'&&r.payload.archived),current=list.find(r=>r.id===materialSelectedId)||list[0];if(current)materialSelectedId=current.id;
 const types=[...new Set(active.map(r=>r.payload.type).filter(Boolean))],base=active.filter(r=>materialMatches(r)&&(materialTypeFilter==='all'||r.payload.type===materialTypeFilter)),statuses=['可用','待核实','待补充',...new Set(active.map(r=>r.payload.status).filter(s=>s&&!['可用','待核实','待补充'].includes(s)))];
 return `<section class="page materials-page"><header class="page-title materials-heading"><div><div class="eyebrow">MATERIAL LIBRARY</div><h1>素材准备</h1><p>整理可用素材，核实来源，再补齐脚本需要的镜头。</p></div><button class="primary" data-material-new>＋ 登记素材</button></header><div class="material-status-filters" aria-label="素材状态筛选">${[['all','全部素材'],...statuses.map(s=>[s,s])].map(([key,label])=>`<button data-material-status="${esc(key)}" aria-pressed="${materialStatusFilter===key}"><span>${esc(label)}</span><strong>${key==='all'?base.length:base.filter(r=>r.payload.status===key).length}</strong></button>`).join('')}</div><div class="materials-library-head"><div><h2>素材库 <span>${list.length}</span></h2><p>状态由人工标记，文件位置仅作为登记信息。</p></div><label>类型 <select aria-label="素材类型筛选" data-material-type><option value="all">全部类型</option>${types.map(type=>`<option value="${esc(type)}" ${materialTypeFilter===type?'selected':''}>${esc(type)}</option>`).join('')}</select></label></div><div class="materials-layout"><section class="materials-list" aria-label="素材清单">${list.length?`<div class="material-list-columns"><span>素材 / 项目</span><span>状态</span><span>关联内容</span></div>${list.map(r=>{const links=materialLinks(r.id);return `<article class="material-row ${r.id===current?.id?'selected':''}"><div class="material-name"><span class="material-file-icon" aria-hidden="true">▤</span><div><button data-material-select="${esc(r.id)}" ${r.id===current?.id?'aria-current="true"':''}>${esc(toSimple(r.payload.title))}</button><p>${esc(r.payload.type||'未分类')} · ${esc(toSimple(r.payload.project||'项目待登记'))}</p><small>${r.payload.location?'已登记文件位置':'文件位置待补充'}</small></div></div>${materialStatus(r.payload.status)}<span class="material-link-count">${links.length} 条</span></article>`;}).join('')}`:`<div class="materials-empty"><span aria-hidden="true">▤</span><h3>${active.length?'没有符合条件的素材':'先登记一份素材'}</h3><p>${active.length?'调整状态、类型或搜索词，查看其他素材。':'保存素材名称、来源与文件位置，再关联到需要它的选题。'}</p><button ${active.length?'data-material-reset':'data-material-new'}>${active.length?'清除筛选':'＋ 登记素材'}</button>${!active.length&&removed.length?`<small>另有 ${removed.length} 条已移除记录，可在下方查看与恢复。</small>`:''}</div>`}</section><aside class="material-detail" aria-label="素材详情">${current?materialDetail(current):'<div class="material-detail-empty"><h2>素材详情</h2><p>选择一条素材，查看来源、备注及关联内容。</p></div>'}</aside></div>${materialDemands()}<details class="material-removed"><summary>已移除记录 <span>${removed.length}</span></summary><p>移除仅隐藏登记记录，本地文件保留。恢复后可继续编辑和关联。</p>${removed.filter(materialMatches).map(r=>`<article class="material-removed-row"><div><strong>${esc(toSimple(r.payload.title))}</strong><small>${esc(r.payload.type||'未分类')} · ${esc(r.payload.status||'未标记')}</small></div><button data-reference-restore="${esc(r.id)}">恢复记录</button></article>`).join('')||'<div class="material-detail-empty">没有符合条件的已移除记录。</div>'}</details></section>`;
}
function materialLocationHtml(v){
 const raw=String(v||'').trim();
 if(!raw)return '文件位置待登记';
 if(/^\/api\/character-lab\/(image|assets\/(hair|outfit|shoe|pose)\/image)\//.test(raw))return '角色工坊生成图（已预览）';
 if(/^[a-zA-Z]:[\\/]|^\\\\|^\/(?!api\/)/.test(raw))return `<span>本机文件 / 目录（已登记）</span><details class="path-disclosure"><summary>查看本地路径</summary><code class="mono">${esc(raw)}</code></details>`;
 return safeLink(raw);
}
function materialDetail(r){
 const p=r.payload,links=materialLinks(r.id),target=tasks().find(t=>t.id===materialTargetId),targets=tasks().slice().sort((a,b)=>String(b.day||'').localeCompare(String(a.day||'')));
 const isCharCard=/^\/api\/character-lab\/(image|assets\/(hair|outfit|shoe|pose)\/image)\//.test(p.location||'');
 return `<header><div><span class="material-detail-kicker">素材详情</span><h2>${esc(toSimple(p.title))}</h2></div><button data-material-edit="${esc(r.id)}">编辑资料</button></header><div class="material-detail-body">${materialStatus(p.status)}${isCharCard?`<img class="material-card-preview" src="${esc(p.location)}" alt="${esc(toSimple(p.title))}" loading="lazy">`:''}<dl><dt>素材类型</dt><dd>${esc(p.type||'未分类')}</dd><dt>项目 / 材料编号</dt><dd>${esc(toSimple(p.project||'待登记'))}</dd><dt>来源 / 授权说明</dt><dd>${esc(toSimple(p.source||'待补充'))}</dd><dt>文件位置或网页</dt><dd class="material-location">${materialLocationHtml(p.location)}</dd></dl><details class="material-notes" ${p.notes?'open':''}><summary>说明 / 待核实信息</summary><p>${esc(toSimple(p.notes||'尚未填写说明。'))}</p></details><section class="material-linker"><h3>关联到选题</h3><label class="material-sr-only" for="material-target-task">选择关联选题</label><select id="material-target-task" data-material-target><option value="">请选择一条选题</option>${targets.map(t=>`<option value="${esc(t.id)}" ${t.id===materialTargetId?'selected':''}>${esc(t.day)} · ${esc(t.payload.title)}</option>`).join('')}</select><button class="wide" data-material-associate="${esc(r.id)}" ${!target||links.some(t=>t.id===target.id)?'disabled':''}>${target&&links.some(t=>t.id===target.id)?'已关联到该选题':'关联选题'}</button></section><section class="material-related"><h3>已关联内容 <span>${links.length}</span></h3>${links.map(t=>`<button data-open="${esc(t.id)}"><strong>${esc(toSimple(t.payload.title))}</strong><small>${esc(t.day)} · ${contentChannel(t.payload).short} · ${esc(t.payload.status)}</small></button>`).join('')||'<p>还没有关联内容。</p>'}</section><details class="material-management"><summary>记录管理</summary><p>移除后可在已移除记录中恢复。</p><button class="danger" data-reference-remove="${esc(r.id)}">移除记录</button></details></div>`;
}
function materialDemandItems(date){return tasks().filter(t=>t.day===date&&materialMatches(t)).map(t=>{let elapsed=0;return {task:t,needs:(t.payload.stages||[]).flatMap((s,i)=>{const start=elapsed;elapsed+=Number(s.seconds)||0;return s.material&&s.material.trim()&&s.material.trim()!=='无'?[{...s,index:i,start,end:elapsed}]:[]})};}).filter(t=>t.needs.length);}
function materialDemandText(text){const value=toSimple(text);return value.length>70?`<details class="material-demand-description"><summary><span>${esc(value)}</span><small>展开 ⌄</small></summary><p>${esc(value)}</p></details>`:`<p>${esc(value)}</p>`;}
function materialDemands(){
 const items=materialDemandItems(materialDemandDay),recent=[...new Set(tasks().filter(t=>(t.payload.stages||[]).some(s=>s.material?.trim()&&s.material.trim()!=='无')).map(t=>t.day))].filter(d=>d&&d!==materialDemandDay).sort().reverse()[0];
 return `<section class="material-demands" aria-label="脚本素材需求"><header><div><h2>脚本素材需求 <span>${items.length} 条内容</span></h2><p>按分镜原文列出；已关联素材不自动代表需求已满足。</p></div><label>排产日期 <input type="date" aria-label="素材需求日期" data-material-demand-date value="${esc(materialDemandDay)}"></label></header>${items.map(({task:t,needs})=>`<article class="material-demand-card"><div class="material-demand-title"><div><span class="badge ${contentChannel(t.payload).color}">${contentChannel(t.payload).short}</span><h3>${esc(toSimple(t.payload.title))}</h3></div><button data-open="${esc(t.id)}">打开脚本 ↗</button></div>${needs.map(s=>`<div class="material-demand-row"><div><strong>${s.index+1}. ${esc(s.name||'未命名分镜')}</strong><small>${Number(s.start.toFixed(1))}—${Number(s.end.toFixed(1))} 秒 · ${esc(s.materialStatus||'准备状态未标记')}</small></div>${materialDemandText(s.material)}</div>`).join('')}</article>`).join('')||`<div class="material-demand-empty"><strong>${query?'没有符合搜索条件的脚本素材需求':'该日期暂无已填写的分镜素材需求'}</strong><p>在脚本策划中完善分镜的素材依据与准备要求后，这里会同步显示。</p>${recent?`<button data-material-demand-day="${esc(recent)}">查看 ${esc(recent)} 的需求 →</button>`:'<button data-nav="creation">前往脚本策划</button>'}</div>`}</section>`;
}
function materialEditForm(id){
 const r=refs().find(r=>r.id===id),p=r?.payload||{},types=[...new Set([p.type,'真实素材','参考视频','人物 / 声音','产品资料','设计方案','AI物料'].filter(Boolean))],states=[...new Set([p.status,'待补充','待核实','可用'].filter(Boolean))];
 modal(`<form id="record-form" data-kind="reference" data-id="${esc(id||'')}"><h2>${r?'编辑素材资料':'登记素材'}</h2><p class="caption">保存文件位置、来源和准备状态，便于后续核实与关联。</p><div class="modal-grid"><div class="field span-two"><label for="material-form-title">素材名称</label><input id="material-form-title" name="title" value="${esc(p.title||'')}" required maxlength="200"></div><div class="field"><label for="material-form-type">素材类型</label><select id="material-form-type" name="type">${types.map(v=>`<option ${p.type===v?'selected':''}>${esc(v)}</option>`).join('')}</select></div><label class="check span-two"><input type="checkbox" name="storyVerified" ${p.storyVerified===true?'checked':''}>故事事实已经用户核实，且获准用于真实故事</label><div class="field"><label for="material-form-status">准备状态</label><select id="material-form-status" name="status">${states.map(v=>`<option ${p.status===v?'selected':''}>${esc(v)}</option>`).join('')}</select></div><div class="field span-two"><label for="material-form-location">文件位置或网页链接</label><input id="material-form-location" name="location" value="${esc(p.location||'')}" placeholder="本地路径仅记录位置，不会上传文件"></div><div class="field"><label for="material-form-source">来源 / 授权说明</label><input id="material-form-source" name="source" value="${esc(p.source||'')}"></div><div class="field"><label for="material-form-project">项目 / 材料编号</label><input id="material-form-project" name="project" value="${esc(p.project||'')}"></div><div class="field span-two"><label for="material-form-notes">说明 / 待核实信息</label><textarea id="material-form-notes" name="notes" rows="4">${esc(p.notes||'')}</textarea></div></div><div class="modal-footer"><button type="button" data-action="close-modal">取消</button><button class="primary">保存素材</button></div></form>`);
}
async function materialAssociate(referenceId,taskId){
 await flush();const fresh=(await api('items')).items,r=fresh.find(x=>x.id===referenceId&&x.kind==='reference'&&!x.payload.archived),t=fresh.find(x=>x.id===taskId&&x.kind==='task'&&!x.payload.archived);
 if(!r||!t)throw Error('素材或选题已发生变化，请重新选择');if((t.payload.referenceIds||[]).includes(referenceId)){const index=rows.findIndex(x=>x.id===t.id);if(index>=0)rows[index]=t;return;}
 const item={...t,payload:{...t.payload,referenceIds:[...(t.payload.referenceIds||[]),referenceId]}},result=await api(location.origin==='http://127.0.0.1:4318'?'agent-item':'sync-item','PUT',{item,expectedUpdated:t.updated});item.updated=result.updated??t.updated;const index=rows.findIndex(x=>x.id===t.id);if(index>=0)rows[index]=item;
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-material-new],[data-material-edit],[data-material-select],[data-material-status],[data-material-reset],[data-material-associate],[data-material-demand-day]');if(!b)return;
 if(b.hasAttribute('data-material-new')){materialEditForm();return;}if(b.dataset.materialEdit){materialEditForm(b.dataset.materialEdit);return;}
 if(b.dataset.materialSelect)materialSelectedId=b.dataset.materialSelect;
 if(b.dataset.materialStatus)materialStatusFilter=b.dataset.materialStatus;
 if(b.hasAttribute('data-material-reset')){materialStatusFilter='all';materialTypeFilter='all';query='';}
 if(b.dataset.materialDemandDay)materialDemandDay=b.dataset.materialDemandDay;
 if(b.dataset.materialAssociate){b.disabled=true;try{await materialAssociate(b.dataset.materialAssociate,materialTargetId);toast('素材已关联到所选选题');}catch(err){toast(err.message);b.disabled=false;return;}}
 render();
});
document.addEventListener('change',e=>{if(e.target.hasAttribute('data-material-type'))materialTypeFilter=e.target.value;else if(e.target.hasAttribute('data-material-target'))materialTargetId=e.target.value;else if(e.target.hasAttribute('data-material-demand-date'))materialDemandDay=e.target.value||TODAY;else return;render();});
document.addEventListener('submit',e=>{const f=e.target;if(f.id==='record-form'&&f.dataset.kind==='reference'&&view==='reference'){materialStatusFilter='all';materialTypeFilter='all';query='';materialSelectedId=f.dataset.id||rows.find(r=>r.kind==='reference')?.id||'';}});

// Production scheduling: group existing workflow states without inferring completion.
let productionMode='board',productionGroupFilter='all',productionStatusFilter='all';
const productionGroups=[{id:'prepare',title:'前期准备',note:'选题、脚本与素材',states:['待选题','脚本中','待素材']},{id:'make',title:'待制作',note:'拍摄、生成与剪辑准备',states:['待制作']},{id:'review',title:'审核与发布',note:'核对成片，准备发布',states:['待审核','待发布']},{id:'published',title:'已发布',note:'已标记发布或复盘',states:['已发布','已复盘']}];
function productionGroup(status){return productionGroups.find(g=>g.states.includes(status))?.id||'other';}
function productionScope(){return listTasks();}
function productionVisible(items){return items.filter(t=>(productionGroupFilter==='all'||productionGroup(t.payload.status)===productionGroupFilter)&&(productionStatusFilter==='all'||t.payload.status===productionStatusFilter));}
function productionReferenceCount(t){const active=new Set(refs().map(r=>r.id));return [...new Set(t.payload.referenceIds||[])].filter(id=>active.has(id)).length;}
function productionNext(t){const s=t.payload.status;if(s==='待素材')return {key:'materials',label:'准备素材'};if(['待选题','脚本中'].includes(s))return {key:'script',label:'编写脚本'};if(s==='待制作'&&['calm','ads'].includes(t.payload.channel)&&activeLane(t.payload))return {key:'ai',label:'AI视频制作'};if(['已发布','已复盘'].includes(s))return {key:'feedback',label:'查看复盘'};return {key:'execution',label:s==='待制作'?'打开制作单':'核对交付'};}
function productionStatusSelect(t){return `<select data-production-status="${esc(t.id)}" aria-label="${esc(t.payload.title)}的制作进度">${statuses.includes(t.payload.status)?'':`<option selected disabled>${esc(t.payload.status||'状态未标记')}</option>`}${statuses.map(s=>`<option ${s===t.payload.status?'selected':''}>${s}</option>`).join('')}</select>`;}
function productionCard(t){
 const p=t.payload,c=contentChannel(p),next=productionNext(t),count=productionReferenceCount(t),owner=rows.find(r=>r.id===p.account&&!r.payload.archived)?.payload.title||'未分配账号';
 return `<article class="production-card" data-production-card="${esc(t.id)}"><div class="production-card-meta"><span class="badge ${c.color}">${p.channel==='calm'&&p.contentFormat!=='jade_story'&&!p.story?'历史解压':c.short}</span><span>${Number(p.duration)||0} 秒</span></div><button class="production-card-title" data-open="${esc(t.id)}">${esc(toSimple(p.title))}</button><p class="production-card-code">${esc(p.code)}</p><p class="production-card-owner">${esc(owner)}</p><div class="production-card-facts"><span>${p.stages?.length||0} 个分镜</span><span>${count} 份素材关联</span></div><details class="production-card-detail"><summary>制作要点</summary><p>平台：${esc(p.platform||'待登记')}<br>目标：${c.tag}<br>素材准备请按分镜逐项核实。</p>${p.notes?`<p>${esc(toSimple(p.notes))}</p>`:''}</details><footer>${productionStatusSelect(t)}<button data-production-next="${esc(t.id)}" data-production-route="${next.key}">${next.label} →</button></footer><p class="production-card-feedback" role="status" data-production-feedback="${esc(t.id)}"></p></article>`;
}
function productionBoard(items){
 const groups=[...productionGroups,...(items.some(t=>productionGroup(t.payload.status)==='other')?[{id:'other',title:'待确认进度',note:'保留原始状态',states:[]}]:[])],visible=groups.filter(g=>(productionGroupFilter==='all'||g.id===productionGroupFilter)&&(productionStatusFilter==='all'||g.states.includes(productionStatusFilter)||g.id==='other'));
 return `<div class="production-board ${visible.length===1?'single-stage':''}">${visible.map((g,index)=>{const jobs=items.filter(t=>productionGroup(t.payload.status)===g.id);return `<section class="production-column" aria-label="${g.title}"><header><div><span class="production-column-index">${String(productionGroups.findIndex(v=>v.id===g.id)+1||index+1).padStart(2,'0')}</span><h2>${g.title}</h2><strong>${jobs.length}</strong></div><p>${g.note}</p></header><div class="production-column-tasks">${jobs.map(productionCard).join('')||'<div class="production-column-empty">暂无该阶段任务</div>'}</div></section>`;}).join('')}</div>`;
}
function productionList(items){return `<div class="production-table-wrap"><table class="production-table"><thead><tr><th>选题 / 内容编号</th><th>产线</th><th>素材关联</th><th>时长</th><th>进度</th><th>下一步</th></tr></thead><tbody>${items.map(t=>{const p=t.payload,next=productionNext(t);return `<tr data-production-card="${esc(t.id)}"><td><button class="production-list-title" data-open="${esc(t.id)}">${esc(toSimple(p.title))}</button><small>${esc(p.code)}</small><span class="production-card-feedback" role="status" data-production-feedback="${esc(t.id)}"></span></td><td><span class="badge ${contentChannel(p).color}">${contentChannel(p).short}</span></td><td>${productionReferenceCount(t)} 份</td><td>${Number(p.duration)||0}s</td><td>${productionStatusSelect(t)}</td><td><button data-production-next="${esc(t.id)}" data-production-route="${next.key}">${next.label} →</button></td></tr>`;}).join('')}</tbody></table></div>`;}
function productionWorkspacePage(){
 const scope=productionScope(),items=productionVisible(scope),all=tasks().filter(t=>t.day===day),latest=[...new Set(tasks().map(t=>t.day))].filter(d=>d&&d!==day).sort().reverse()[0];
 return `<section class="page production-page"><header class="page-title production-heading"><div><div class="eyebrow">PRODUCTION BOARD</div><h1>制作排期</h1><p>按日期与制作阶段，安排每条内容的下一步。</p></div><div class="actions"><label class="production-date-label">排产日期 <input id="day" type="date" aria-label="排产日期" value="${esc(day)}"></label><button class="quiet" data-production-today>今天</button><button data-action="new-task">＋ 新建内容</button></div></header><div class="production-overview" aria-label="制作阶段筛选">${[{id:'all',title:'已安排'},...productionGroups].map(g=>`<button data-production-group="${g.id}" aria-pressed="${productionGroupFilter===g.id}"><span>${g.title}</span><strong>${g.id==='all'?scope.length:scope.filter(t=>productionGroup(t.payload.status)===g.id).length}</strong></button>`).join('')}</div><div class="production-filters"><div class="production-channel-filters">${[['all','全部产线'],...Object.entries(channels).map(([k,c])=>[k,c.short])].map(([k,v])=>`<button data-filter="${k}" aria-pressed="${filter===k}">${v}<span>${k==='all'?all.length:all.filter(t=>t.payload.channel===k).length}</span></button>`).join('')}</div><div class="actions"><select aria-label="筛选制作进度" data-production-progress><option value="all">全部进度</option>${statuses.map(s=>`<option ${productionStatusFilter===s?'selected':''}>${s}</option>`).join('')}</select><div class="production-mode" aria-label="排期展示方式"><button data-production-mode="board" aria-pressed="${productionMode==='board'}">阶段看板</button><button data-production-mode="list" aria-pressed="${productionMode==='list'}">紧凑清单</button></div></div></div><div class="production-scope-note"><span>显示 ${items.length} / ${scope.length} 条 · 阶段数量按当前日期、产线与搜索词统计</span><button class="quiet" data-production-materials>素材准备 ↗</button></div>${!scope.length?`<div class="production-empty"><span aria-hidden="true">▦</span><h2>${all.length?'没有符合条件的任务':'这一天还没有排产内容'}</h2><p>${all.length?'调整产线或搜索词，查看其他任务。':'先从选题池采纳内容，或手动新建一条选题。'}</p><div class="actions">${all.length?'<button data-production-reset>清除筛选</button>':'<button data-nav="topics">前往选题池</button>'}${!all.length&&latest?`<button class="quiet" data-production-day="${esc(latest)}">查看 ${esc(latest)} 的排期 →</button>`:''}</div></div>`:!items.length?'<div class="production-empty"><h2>当前阶段没有匹配任务</h2><p>调整阶段或具体进度，查看其他任务。</p><button data-production-reset>显示全部阶段</button></div>':productionMode==='board'?productionBoard(items):productionList(items)}<footer class="production-page-foot"><span>参考日产量：${Object.entries(channels).map(([k,c])=>`${c.short} ${Number(settings().goals?.[k])||0} 条`).join(' · ')}</span><span>制作进度以人工更新为准。</span></footer></section>`;
}
async function productionUpdateStatus(id,status){
 if(!statuses.includes(status))throw Error('制作进度无效');await flush();const fresh=(await api('items')).items.find(t=>t.id===id&&t.kind==='task'&&!t.payload.archived);if(!fresh)throw Error('这条内容已被移除，请刷新排期');if(fresh.payload.status===status){const index=rows.findIndex(t=>t.id===id);if(index>=0)rows[index]=fresh;return;}
 const item={...fresh,payload:{...fresh.payload,status}},result=await api(location.origin==='http://127.0.0.1:4318'?'agent-item':'sync-item','PUT',{item,expectedUpdated:fresh.updated});item.updated=result.updated??fresh.updated;const index=rows.findIndex(t=>t.id===id);if(index>=0)rows[index]=item;
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-production-group],[data-production-mode],[data-production-reset],[data-production-today],[data-production-day],[data-production-next],[data-production-materials]');if(!b)return;try{
  await flush();if(b.dataset.productionGroup){productionGroupFilter=b.dataset.productionGroup;productionStatusFilter='all';}
  if(b.dataset.productionMode)productionMode=b.dataset.productionMode;
  if(b.hasAttribute('data-production-reset')){productionGroupFilter='all';productionStatusFilter='all';filter='all';query='';}
  if(b.hasAttribute('data-production-today'))day=TODAY;if(b.dataset.productionDay)day=b.dataset.productionDay;
  if(b.hasAttribute('data-production-materials')){materialDemandDay=day;view='reference';query='';}
  if(b.dataset.productionNext){const t=tasks().find(t=>t.id===b.dataset.productionNext);if(!t)throw Error('内容不存在');selected=t.id;const route=b.dataset.productionRoute;if(route==='materials'){materialDemandDay=t.day;view='reference';query='';}else if(route==='ai'){webStudioTaskId=t.id;view='grok';query='';}else{view='editor';editorTab=route==='feedback'?'feedback':route==='execution'?'execution':'script';}}
  render();
 }catch(err){toast(err.message);}
});
document.addEventListener('change',async e=>{
 const el=e.target;if(el.hasAttribute('data-production-progress')){productionStatusFilter=el.value;productionGroupFilter='all';render();return;}if(!el.hasAttribute('data-production-status'))return;
 const id=el.dataset.productionStatus,status=el.value,old=rows.find(t=>t.id===id)?.payload.status,message=document.querySelector('[data-production-feedback="'+id+'"]');el.disabled=true;if(message)message.textContent='正在保存进度…';
 try{await productionUpdateStatus(id,status);if(view==='production'||view==='home')render();toast('制作进度已更新为“'+status+'”');}catch(err){el.value=old||'';el.disabled=false;if(message)message.textContent='保存未完成，原进度保留。';toast(err.message);}
});

// Daily overview: date totals stay separate from the filtered task list.
function homeStages(){return [{id:'all',title:'已安排',note:'当日入池内容'},{id:'prepare',title:'前期准备',note:'选题 / 脚本 / 素材'},{id:'待制作',title:'待制作',note:'拍摄 / 生成 / 剪辑'},{id:'待审核',title:'待审核',note:'核对成片与事实'},{id:'待发布',title:'待发布',note:'准备平台发布'},{id:'published',title:'已发布',note:'含已复盘内容'}];}
function homeMatchesStage(t,stage){const s=t.payload.status;return stage==='all'||(stage==='prepare'?['待选题','脚本中','待素材'].includes(s):stage==='published'?['已发布','已复盘'].includes(s):s===stage);}
function homeDayItems(){return tasks().filter(t=>t.day===day);}
function homeVisible(){return listTasks().filter(t=>homeMatchesStage(t,homeStageFilter));}
function homeTotals(items){return Object.fromEntries(homeStages().map(g=>[g.id,items.filter(t=>homeMatchesStage(t,g.id)).length]));}
function homePlanningCard(){
 // The first app render runs before the optional topic integration is initialized.
 const j=rows.length?topicJobs.get(day):null,count=topicCandidateCounts.get(day)||0,running=j?.status==='running';
 return `<section class="home-side-card home-planning"><div class="home-side-label">选题策划</div><h2>${running?'AI 正在策划选题':count?`${count} 条候选待筛选`:'准备下一批选题'}</h2><p>${running?'任务已提交，候选返回后会在选题池中显示。':count?'筛选满意的选题，再加入当日排产。':'按三类内容的业务目标，生成候选供你筛选。'}</p>${running?'<span class="home-job-state" role="status"><i aria-hidden="true"></i>正在生成 · <span data-topic-generation-elapsed>等待模型返回</span></span>':''}${['failed','interrupted'].includes(j?.status)||j?.error?'<p class="home-job-error" role="status">上次策划未完成，可进入选题池查看并重试。</p>':''}<button data-nav="topics">${running?'查看生成进度':count?'去筛选候选':'进入选题池'} <span aria-hidden="true">↗</span></button></section>`;
}
function homeQuotaCardsHtml(all){
 return Object.entries(channels).map(([k,c])=>{
  const group=all.filter(t=>t.payload.channel===k&&activeLane(t.payload)&&(k!=='calm'||t.payload.contentFormat==='jade_story'||t.payload.story));
  const done=group.filter(t=>['待发布','已发布','已复盘'].includes(t.payload.status)).length;
  const goal=Number(settings().goals?.[k])||0;
  const pct=goal>0?Math.min(100,Math.round(group.length/goal*100)):100;
  const met=goal===0||group.length>=goal,gap=Math.max(0,goal-group.length);
  return `<button class="home-quota-card ${met?'is-met':'is-warn'}" data-home-channel="${k}" aria-pressed="${filter===k}"><div class="home-quota-top"><span class="home-line-dot ${k}"></span><strong>${c.short}</strong><span class="home-quota-badge ${met?'is-met':'is-warn'} mono">${met?'已达标':'缺口 '+gap+' 条'}</span></div><div class="home-quota-metric"><b class="mono">${group.length}</b><span class="mono"> / ${goal} 条</span></div><div class="progress ${met?'':'is-warn'}"><i style="width:${pct}%"></i></div><p class="home-quota-foot"><span>${c.tag}</span><span class="mono">待发布后 ${done} 条</span></p></button>`;
 }).join('');
}
function homeBlockersHtml(all){
 const shortcuts=[{status:'待素材',title:'准备素材',hint:'按脚本核对与补充'},{status:'待审核',title:'审核成片',hint:'核对画面、声音与事实'},{status:'待发布',title:'安排发布',hint:'核对成片与平台信息'}].map(v=>{const n=all.filter(t=>t.payload.status===v.status).length;return `<button data-home-todo="${v.status}" ${!n?'disabled':''}><div><strong>${v.title}</strong><small>${v.hint}</small></div><b>${n}</b><span aria-hidden="true">↗</span></button>`;}).join('');
 const blocked=all.filter(t=>!['已发布','已复盘'].includes(t.payload.status)).slice(0,6);
 const queue=blocked.length?`<ul class="home-blocker-list">${blocked.map(t=>{const p=t.payload,toGrok=p.status==='待制作'&&['calm','ads'].includes(p.channel)&&activeLane(p);return `<li><div class="home-blocker-copy"><span class="badge ${p.status==='待素材'?'amber':p.status==='待审核'?'blue':'gray'}">${esc(p.status)}</span><strong>${esc(toSimple(p.title))}</strong><small class="mono">${esc(p.code||'')}</small></div>${toGrok?`<button class="button-small" data-home-open-grok="${esc(t.id)}">直达 AI制作台 ↗</button>`:`<button class="button-small" data-open="${esc(t.id)}">直达脚本台 ↗</button>`}</li>`;}).join('')}</ul>`:`<p class="home-dual-empty">${all.length?'当日排产均已推进至发布阶段。':'当日尚未排产，可点击上方「AI策划今日选题」或前往选题池。'}</p>`;
 return `<div class="home-todo">${shortcuts}</div><div class="home-blocker-head"><span>阻塞项直达队列</span><span class="mono">${blocked.length} 条</span></div>${queue}`;
}
function homeUnconvertedLeadsHtml(){
 const activeIdeas=typeof inspirations==='function'?inspirations():rows.filter(r=>r.kind==='inspiration'&&!r.payload?.archived);
 const promoted=new Set(tasks().map(t=>t.payload.inspirationSource?.id).filter(Boolean));
 const fresh=activeIdeas.filter(i=>!promoted.has(i.id)).slice(0,5);
 if(!fresh.length)return '<p class="home-dual-empty">当前没有待转化的灵感或情报，可点击顶部「＋ 记灵感」或前往翡翠情报筛选。</p>';
 return `<ul class="home-leads-list">${fresh.map(i=>{const ch=channels[i.payload?.channel];return `<li><div class="home-lead-copy"><div class="home-lead-meta"><span class="badge ${ch?.color||'gray'}">${ch?.short||'待分类'}</span><small>${esc(i.payload?.publisher||i.payload?.origin||'灵感线索')}</small></div><strong>${esc(toSimple(i.payload?.title||'未命名线索'))}</strong>${i.payload?.notes?`<p>${esc(toSimple(i.payload.notes))}</p>`:''}</div><button class="light button-small" data-home-promote="${esc(i.id)}">转入选题</button></li>`;}).join('')}</ul>`;
}
function homeTaskList(items){
 const shown=homeShowAll?items:items.slice(0,8);
 return `<div class="home-table-wrap"><table class="home-table"><thead><tr><th class="topic-selection-cell"><label class="topic-selection-hit"><input type="checkbox" data-topic-select-all aria-label="全选当前显示的排产"><span>全选</span></label></th><th>选题 / 内容编号</th><th>产线</th><th>进度</th><th>下一步</th></tr></thead><tbody>${shown.map(t=>{const p=t.payload,c=contentChannel(p),next=productionNext(t);return `<tr><td class="topic-selection-cell" data-topic-selection-cell><label class="topic-selection-hit"><input type="checkbox" data-topic-replace-pick="${esc(t.id)}" aria-label="选择任务：${esc(p.title)}"></label></td><td><button class="home-task-title" data-open="${esc(t.id)}">${esc(toSimple(p.title))}</button><small class="mono">${esc(p.code)}</small><span class="home-task-meta">${Number(p.duration)||0} 秒 · ${productionReferenceCount(t)} 份素材关联</span><span class="production-card-feedback" role="status" data-production-feedback="${esc(t.id)}"></span></td><td><span class="badge ${c.color}">${p.channel==='calm'&&p.contentFormat!=='jade_story'&&!p.story?'历史解压':c.short}</span></td><td>${productionStatusSelect(t)}</td><td><button class="home-next" data-production-next="${esc(t.id)}" data-production-route="${next.key}">${next.label} <span aria-hidden="true">→</span></button></td></tr>`;}).join('')}</tbody></table></div><div class="home-list-foot"><span>显示 ${shown.length} / ${items.length} 条 · 全选仅选中当前显示项</span>${items.length>8?`<button class="quiet" data-home-expand>${homeShowAll?'收起清单':'展开全部 '+items.length+' 条'}</button>`:''}</div>`;
}
function homeScheduleBody(){
 const all=homeDayItems(),items=homeVisible(),eligible=items.filter(t=>t.payload.status==='待选题').length,active=homeStageFilter!=='all'||filter!=='all'||query;
 return `<header class="home-area-heading"><div><h2 id="home-schedule-title">${day===TODAY?'今日':'当日'}排产 <span class="mono">${items.length}</span></h2><p>按当前日期、产线与搜索条件显示</p></div><button class="quiet" data-home-production>制作看板 ↗</button></header><div class="home-list-filters">${filters()}${homeStageFilter!=='all'?`<button class="home-filter-chip" data-home-stage="all">${homeStages().find(g=>g.id===homeStageFilter)?.title||esc(homeStageFilter)} ×</button>`:''}${active?'<button class="quiet" data-home-reset>清除筛选</button>':''}</div>
 ${items.length?`<div class="home-batch-bar"><span data-home-picked>勾选后可批量管理</span><div class="actions"><button data-topic-replace="selected" disabled>更换勾选项</button><button class="danger" data-topic-delete-selected disabled>删除勾选项</button><details class="home-more"><summary>更多 ···</summary><div><button data-topic-replace="all" ${!eligible?'disabled':''}>更换筛选结果（${eligible}）</button><p>仅更换“待选题”内容；新候选采纳后才替换。</p></div></details></div></div>${homeTaskList(items)}`:`<div class="home-empty"><span aria-hidden="true">${all.length?'⌕':'▦'}</span><h3>${all.length?'没有符合条件的内容':'这一天还没有排产内容'}</h3><p>${all.length?'调整产线、进度或搜索词，查看其他内容。':'从选题池采纳候选，或新建一条内容开始制作。'}</p><button ${all.length?'data-home-reset':'data-nav="topics"'}>${all.length?'清除筛选':'前往选题池'}</button></div>`}`;
}
function homeDashboard(){
 const all=homeDayItems(),totals=homeTotals(all);
 return `<section class="page home-page"><header class="page-title home-heading"><div><div class="eyebrow">DAILY OVERVIEW</div><h1>今日总览</h1><p>${day===TODAY?'今天':esc(day)}的内容进展与下一步，从这里开始。</p></div><div class="home-heading-tools">${dateTools()}<button class="primary" data-topic-generate>AI策划${day===TODAY?'今日':'当日'}选题</button></div></header>
 <div class="home-section-label"><span>${day===TODAY?'今天':esc(day)} · 三产线目标与进度</span><span>达标为墨翠绿，缺口为琥珀金</span></div>
 <div class="home-lines home-quota-grid" data-slot="home-quota-cards" aria-label="三类内容目标">${homeQuotaCardsHtml(all)}</div>
 <div class="home-dual-grid"><section class="home-side-card home-blockers-card" aria-label="今日阻塞项直达队列"><div class="home-side-label">BLOCKERS · 阻塞队列</div><h2>今日阻塞项直达队列</h2>${homeBlockersHtml(all)}</section><section class="home-side-card home-leads-card" aria-label="最新未转化情报"><div class="home-side-label">LEADS · 情报转化</div><div class="home-leads-head"><h2>最新未转化情报</h2><button class="quiet" data-nav="inspiration">全部情报 ↗</button></div><div data-slot="home-unconverted-leads">${homeUnconvertedLeadsHtml()}</div></section></div>
 ${typeof homeIntelligencePanel==='function'?homeIntelligencePanel():''}
 <div class="home-section-label"><span>${day===TODAY?'今天':esc(day)} · 全部产线</span><span>按已登记的制作进度统计</span></div><div class="home-stats" aria-label="当日制作进度">${homeStages().map(g=>`<button data-home-stage="${g.id}" aria-pressed="${homeStageFilter===g.id}"><span>${g.title}</span><strong class="mono">${totals[g.id]}</strong><small>${g.note}</small></button>`).join('')}</div>
 <div class="home-layout"><section class="home-schedule" data-slot="home-schedule-body" aria-labelledby="home-schedule-title">${homeScheduleBody()}</section>
 <aside class="home-aside">${homePlanningCard()}</aside></div>
 <details class="home-guidance"><summary>内容定位与制作约定</summary><div><p><strong>真实拍摄 · 建立信任</strong> 说明我们做什么、有哪些优势，用真实场景与工序建立客户信任。</p><p><strong>翡翠故事 · 情感连接</strong> 以翡翠承接人物心愿与温暖转折，建立情感连接；观察完播、分享、共鸣评论与关注。</p><p><strong>解压视频 · 放松与重看</strong> 安静欣赏、过程满足与感官沉浸；6/10/15秒，轻柔同步声或安静，无口播、字幕与购买引导。</p></div></details></section>`;
}
function syncHomeSelection(){
 const box=document.querySelector('.home-schedule');if(!box)return;const picks=[...box.querySelectorAll('[data-topic-replace-pick]:checked')],eligible=picks.filter(p=>tasks().find(t=>t.id===p.dataset.topicReplacePick)?.payload.status==='待选题').length;
 const picked=box.querySelector('[data-home-picked]');if(picked)picked.textContent=picks.length?`已勾选 ${picks.length} 条 · ${eligible} 条可更换`:'勾选后可批量管理';
 const rep=box.querySelector('[data-topic-replace="selected"]');if(rep)rep.disabled=!eligible;
 const del=box.querySelector('[data-topic-delete-selected]');if(del)del.disabled=!picks.length;
}
document.addEventListener('change',e=>{if(e.target.matches('[data-topic-select-all],[data-topic-replace-pick]'))syncHomeSelection();});
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-home-stage],[data-home-channel],[data-home-reset],[data-home-expand],[data-home-production],[data-home-todo],[data-home-open-grok],[data-home-promote]');if(!b)return;try{
 await flush();
 if(b.dataset.homeOpenGrok){webStudioTaskId=b.dataset.homeOpenGrok;view='grok';query='';render();return;}
 if(b.dataset.homePromote){
  const idea=rows.find(r=>r.id===b.dataset.homePromote);if(!idea)throw Error('该条线索已不存在');
  const t=defaultTask(idea.payload.channel||'factory',idea.payload.title,tasks().filter(x=>x.day===day).length,day);
  t.payload.notes=idea.payload.notes||'';t.payload.inspirationSource={id:idea.id,title:idea.payload.title,origin:typeof inspirationOrigin==='function'?inspirationOrigin(idea.payload).key:(idea.payload.origin||'manual'),source:idea.payload.source||''};
  rows.unshift(t);if(typeof saveItem==='function')await saveItem(t);
  if(typeof patchSlot==='function'){patchSlot('[data-slot="home-unconverted-leads"]',homeUnconvertedLeadsHtml());patchSlot('[data-slot="home-schedule-body"]',homeScheduleBody());patchSlot('[data-slot="home-quota-cards"]',homeQuotaCardsHtml(homeDayItems()));}
  if(typeof syncHomeSelection==='function')syncHomeSelection();
  if(typeof syncNavState==='function')syncNavState();
  toast('已转为今日选题');return;
 }
 if(b.dataset.homeStage){homeStageFilter=b.dataset.homeStage;filter='all';query='';homeShowAll=false;}
 if(b.dataset.homeChannel){filter=b.dataset.homeChannel;homeStageFilter='all';homeShowAll=false;}
 if(b.hasAttribute('data-home-reset')){filter='all';query='';homeStageFilter='all';homeShowAll=false;}
 if(b.hasAttribute('data-home-expand'))homeShowAll=!homeShowAll;
 if(b.hasAttribute('data-home-production')||b.dataset.homeTodo){productionGroupFilter=['prepare','published'].includes(homeStageFilter)?homeStageFilter:'all';productionStatusFilter=productionGroupFilter==='all'?homeStageFilter:'all';if(b.dataset.homeTodo){productionGroupFilter='all';productionStatusFilter=b.dataset.homeTodo;filter='all';query='';}view='production';}
 render();}catch(err){toast(err.message);}
});
