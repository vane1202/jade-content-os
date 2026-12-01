// Drive authorization stays in browser memory; only JSON business records are uploaded.
(()=>{
if(location.origin!=='http://127.0.0.1:4318')return;
let token='',expires=0,clientId='',busy=false;
const scope='https://www.googleapis.com/auth/drive.file';
async function local(path,data){const r=await fetch('/api/drive/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});const j=await r.json();if(!r.ok)throw Error(j.error||'操作失败');return j;}
async function drive(path,options={}){if(!token||Date.now()>=expires)throw Error('请先连接 Google 云盘；授权过期时需重新连接');const r=await fetch('https://www.googleapis.com/'+path,{...options,headers:{...options.headers,Authorization:'Bearer '+token}});if(!r.ok){if(r.status===401){token='';expires=0;}throw Error('Google 云盘请求失败（'+r.status+'），请检查授权、Drive API 和网络');}return r;}
function controls(){const area=document.getElementById('sync-controls');if(!area||document.getElementById('drive-open'))return;const b=document.createElement('button');b.id='drive-open';b.className='backup-control';b.textContent='Google云盘备份';b.onclick=open;area.append(b);}
new MutationObserver(controls).observe(document.getElementById('app'),{childList:true,subtree:true});controls();
async function open(){
 if(document.getElementById('drive-panel'))return;
 const panel=document.createElement('dialog');panel.id='drive-panel';panel.style.cssText='width:min(680px,90vw);border:1px solid #dbe4de;border-radius:18px;padding:24px';
 panel.innerHTML='<h2>Google云盘 · 工作台数据备份</h2><p>仅备份选题、脚本、素材登记信息、排期、账号资料和复盘等文字记录。视频素材、成片、浏览器配置和本地密钥不会上传。</p><label>Google OAuth 客户端 ID<input id="drive-client" placeholder="…apps.googleusercontent.com" style="width:100%"></label><p class="muted">首次配置：启用 Google Drive API，创建网页应用 OAuth 客户端，将 http://127.0.0.1:4318 加入获授权 JavaScript 来源；测试模式加入自己的 Google 账号。</p><div class="actions"><button id="drive-save">保存配置</button><button id="drive-auth">连接Google云盘</button><button id="drive-upload">备份当前数据</button><button id="drive-list">查看云盘备份</button><button id="drive-disconnect">断开本次连接</button><button id="drive-close">关闭</button></div><p id="drive-note"></p><div id="drive-files"></div>';
 document.body.append(panel);panel.showModal();panel.onclose=()=>panel.remove();
 const note=t=>panel.querySelector('#drive-note').textContent=t;
 const run=fn=>async()=>{if(busy)return;busy=true;try{await fn();}catch(e){note(e.message);}finally{busy=false;}};
 panel.querySelector('#drive-close').onclick=()=>panel.close();
 try{clientId=(await local('config')).clientId||'';panel.querySelector('#drive-client').value=clientId;note(token&&Date.now()<expires?'本次会话已连接':'待连接：填写客户端 ID 后授权');}catch(e){note(e.message);}
 panel.querySelector('#drive-save').onclick=run(async()=>{clientId=(await local('config',{clientId:panel.querySelector('#drive-client').value})).clientId;token='';note('配置已保存，请连接 Google 云盘');});
 const loadGIS=()=>new Promise((resolve,reject)=>{if(window.google?.accounts?.oauth2)return resolve();let s=document.getElementById('drive-gis');if(!s){s=document.createElement('script');s.id='drive-gis';s.src='https://accounts.google.com/gsi/client';document.head.append(s);}s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('Google 授权组件加载失败，请检查网络后重试'));};});
 // Load before authorization click, so popup is triggered directly by a user gesture.
 loadGIS().catch(e=>note(e.message));
 panel.querySelector('#drive-auth').onclick=()=>{
  if(!clientId)return note('请先保存 Google OAuth 客户端 ID');if(!window.google?.accounts?.oauth2)return note('授权组件尚未加载，请稍后重试');
  window.google.accounts.oauth2.initTokenClient({client_id:clientId,scope,include_granted_scopes:false,callback:r=>{if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope))return note('授权未完成');token=r.access_token;expires=Date.now()+Math.max(0,Number(r.expires_in)-60)*1000;note('已连接，可手动备份或查看备份；不自动上传');},error_callback:()=>note('授权窗口关闭或无法打开，请重试')}).requestAccessToken({prompt:'select_account'});
 };
 panel.querySelector('#drive-disconnect').onclick=()=>{token='';expires=0;panel.querySelector('#drive-files').replaceChildren();note('本次连接已断开；云盘已有备份保留');};
 panel.querySelector('#drive-upload').onclick=run(async()=>{
  await flush();const backup=await local('snapshot');const boundary='jade-'+crypto.randomUUID(),name='翡翠工作台-'+new Date().toISOString().replaceAll(':','-')+'.json';
  const metadata={name,mimeType:'application/json',appProperties:{jadeBackup:'workspace-v1'}};
  const body='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(backup)+'\r\n--'+boundary+'--';
  const r=await drive('upload/drive/v3/files?uploadType=multipart&fields=id,name',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});await r.json();note('备份完成：'+backup.items.length+' 条文字记录。视频文件未上传。');
 });
 panel.querySelector('#drive-list').onclick=run(async()=>{
  const q="trashed = false and appProperties has { key='jadeBackup' and value='workspace-v1' }";
  const r=await drive('drive/v3/files?q='+encodeURIComponent(q)+'&orderBy=createdTime desc&pageSize=100&fields=files(id,name,createdTime,size),nextPageToken');const result=await r.json(),box=panel.querySelector('#drive-files');box.replaceChildren();
  for(const file of result.files||[]){const row=document.createElement('p'),label=document.createElement('span'),b=document.createElement('button');label.textContent=file.name+' · '+Math.ceil(Number(file.size||0)/1024)+' KB ';b.textContent='恢复';row.append(label,b);box.append(row);
   b.onclick=run(async()=>{await flush();const revision=(await local('revision')).revision;const response=await drive('drive/v3/files/'+encodeURIComponent(file.id)+'?alt=media');const text=await response.text();if(text.length>20_000_000)throw Error('备份超过20MB');const backup=JSON.parse(text);if(backup.format!=='jade-content-os-v1'||!Array.isArray(backup.items))throw Error('备份格式不正确');if(!confirm('将用此备份的 '+backup.items.length+' 条记录替换当前工作台数据。当前数据会先自动保存为本地备份，是否恢复？'))return;const restored=await local('restore',{backup,expectedRevision:revision});await initialize();note('恢复完成：'+restored.count+' 条记录；原数据已保留在本地备份中');});
  }
  note('显示最近 '+(result.files||[]).length+' 个本应用备份'+(result.nextPageToken?'（仅显示最新100个）':''));
 });
}
})();
