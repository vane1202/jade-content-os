// A browser-authenticated bridge: no cloud credentials are stored locally.
(()=>{
const localOrigin='http://127.0.0.1:4318',cloudOrigin='https://jade-content-os.ifeicui999.chatgpt.site';
const local=location.origin===localOrigin,nonce=new URLSearchParams(location.hash.slice(1)).get('local-sync');
let popup=null,activeNonce=null,busy=false;
const status=text=>{const el=document.getElementById('sync-status');if(el)el.textContent=text;};
function controls(){if(document.getElementById('sync-controls'))return;const bar=document.querySelector('.topbar');if(!bar)return;const area=document.createElement('div');area.id='sync-controls';area.className='actions';area.innerHTML=local?'<span id="sync-status" class="muted">本地保存</span><button id="sync-start">与云端同步</button><a class="button-small" href="/api/local-backup">备份</a>':'<span class="muted">云端工作台</span>';bar.append(area);if(local)document.getElementById('sync-start').onclick=start;}
new MutationObserver(controls).observe(document.getElementById('app'),{childList:true});controls();
async function start(){if(busy)return;activeNonce=crypto.randomUUID();popup=window.open(cloudOrigin+'/#local-sync='+activeNonce,'jade-cloud-sync');if(!popup){status('请允许弹出云端同步窗口');return;}await flush();status('请在云端窗口登录并确认同步');}
async function request(path,data){const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await res.json();if(!res.ok)throw Error(result.error||'同步失败');return result;}
window.addEventListener('message',async event=>{
 if(!local||event.origin!==cloudOrigin||event.source!==popup||event.data?.nonce!==activeNonce)return;
 const msg=event.data;
 try{if(msg.type==='snapshot'){busy=true;await flush();const plan=await request('sync-plan',{items:msg.items});popup.postMessage({type:'plan',nonce:activeNonce,...plan},cloudOrigin);status('正在同步；冲突会保留副本');}
 if(msg.type==='complete'){await flush();const result=await request('sync-finish',{id:msg.id,items:msg.items});busy=false;await initialize();status('同步完成 · '+result.count+'条记录 · '+msg.conflicts+'条冲突副本');}
 if(msg.type==='error'){busy=false;status('同步未完成：'+msg.error+'；本地数据保留');}}catch(e){busy=false;status('同步未完成：'+e.message);}
});
if(!local&&nonce&&window.opener){
const panel=document.createElement('div');panel.style.cssText='position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:1000;background:white;border:1px solid #bbc9c2;padding:20px;border-radius:18px;box-shadow:0 8px 40px #0002;max-width:90vw';panel.innerHTML='<strong>本地与云端同步</strong><p>合并选题、脚本、素材信息及复盘记录。两端同时修改时保留冲突副本。视频文件不传输。</p><button id="cloud-sync-confirm" class="primary">确认开始同步</button><p id="cloud-sync-message"></p>';document.body.append(panel);
const note=t=>panel.querySelector('#cloud-sync-message').textContent=t;
panel.querySelector('button').onclick=async()=>{try{await flush();const snapshot=await api('items');panel.querySelector('button').disabled=true;note('同步中，请保持两个窗口打开');window.opener.postMessage({type:'snapshot',nonce,items:snapshot.items},localOrigin);}catch(e){note(e.message);}};
window.addEventListener('message',async event=>{
 if(event.origin!==localOrigin||event.source!==window.opener||event.data?.nonce!==nonce||event.data.type!=='plan')return;
 const plan=event.data;
 try{for(const w of plan.writes){const res=await fetch('/api/sync-item',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(w)});const result=await res.json();if(!res.ok)throw Error(result.error||'云端保存失败');}
 const result=await api('items');await initialize();window.opener.postMessage({type:'complete',nonce,id:plan.id,items:result.items,conflicts:plan.conflicts.length},localOrigin);note('同步完成，可返回本地工作台。');}
 catch(e){note('同步未完成：'+e.message+'。请重新开始，已保存的数据会保留。');window.opener.postMessage({type:'error',nonce,error:e.message},localOrigin);panel.querySelector('button').disabled=false;}
});
}
})();
