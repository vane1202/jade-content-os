const base='http://127.0.0.1:4318';
const all=await fetch(base+'/api/items').then(r=>r.json());
const id='gemini-web-pilot-20261009';
if(all.items.some(r=>r.id===id)){console.log('Existing Gemini task retained');process.exit(0);}
const prompt='生成一段竖屏微距视频：一滴清水缓缓滑过浅绿色玉石表面，镜头固定，柔和侧光，自然水声，无音乐、无文字。';
const item={id,kind:'task',day:'2026-10-09',payload:{title:'水滴滑过玉石表面｜Gemini网页联调',channel:'calm',status:'待审核',platform:'TikTok / Facebook',account:'account-acheng',market:'台湾',duration:10.005,language:'无口播',voice:'模型生成环境声；未听审',cta:'无',purpose:'验证Gemini网页制作流程',code:'20261009-CALM-GEMINI-TEST',referenceIds:['ref-gemini-water-pilot-20261009'],stages:[],script:'单一镜头：水滴滑过浅绿色玉石。AI视觉演绎，不对应在售产品。',notes:'第一次Flash长提示返回文字；Pro与简短提示后生成视频，两变量同时改变，不能单独归因。',facts:'实际成片720×1280，10.005秒；额度未核实。',checks:{voice:false,product:false,source:false,subtitle:false,cta:false},metrics:{},webProduction:{provider:'gemini',tool:'Gemini网页',api:false,duration:6,actualDuration:10.005,aspect:'9:16',action:'单滴清水滑过浅绿色玉石表面',reference:false,prompt,state:'已回填待验收',resultUrl:'https://gemini.google.com/app/04de7b01fb9af528',localPath:'D:/Codex/阿成内容工厂/Gemini-水滴玉石-10秒-20261009.mp4',review:'生成、竖屏与下载已验证；完整运动、音频与循环接点待验收。期望时长6秒来自初始测试要求，成功的简短提示没有指定时长。',updatedAt:new Date().toISOString()},created:new Date().toISOString()}};
const r=await fetch(base+'/api/agent-item',{method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({item,expectedUpdated:null})});
if(!r.ok)throw Error('Save failed: '+r.status);console.log('Gemini test task saved');
