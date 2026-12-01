import {test} from 'node:test';import assert from 'node:assert/strict';
import {shootingScriptHtml,shootingScriptPrintable,shootingScriptMobileHtml} from '../src/shooting-script-print.js';
const task={id:'print-task',day:'2026-10-19',payload:{channel:'factory',title:'原石观察拍摄',code:'PRINT-01',duration:10,script:'第一句\n第二句',facts:'尺寸待确认',notes:'带上柔光灯',referenceIds:['r'],stages:[{name:'整体',seconds:4.5,shot:'近景 / 固定机位',visual:'展示原石表面',text:'现场声',transition:'硬切',materialStatus:'待补拍',type:'factory',material:'同项目镜头'},{name:'细节',seconds:5.5,visual:'纹理细节'}]}};
test('print document contains accurate accumulated timeline, shooting fields and current manual edits',()=>{const before=JSON.stringify(task),html=shootingScriptHtml(task,[{id:'r',payload:{title:'实物参考',source:'D:/素材/原石.mp4',status:'可用'}}]);for(const text of ['0—4.5秒','4.5—10秒','近景 / 固定机位','硬切','台词 / 现场声','真实拍摄','待补充','第一句\n第二句','尺寸待确认','带上柔光灯','实物参考','A4 landscape','table-header-group'])assert.ok(html.includes(text),text);assert.equal(JSON.stringify(task),before);});
test('user text cannot insert markup, scripts or external resources into exported document',()=>{const t=structuredClone(task);t.payload.title='</title><script>alert(1)</script>';t.payload.stages[0].visual='<img src=https://example.test/x>';const html=shootingScriptHtml(t);assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'));});
test('printing is limited to real shooting and supports legacy script without inventing a storyboard',()=>{assert.equal(shootingScriptPrintable({payload:{channel:'calm',script:'稿件'}}),false);assert.throws(()=>shootingScriptHtml({payload:{channel:'factory',stages:[]}}),/请先/);const t=structuredClone(task);t.payload.stages=[];const html=shootingScriptHtml(t);assert.ok(html.includes('尚未填写分镜'));assert.ok(html.includes('第一句'));assert.ok(!html.includes('<tbody>'));});

test('Xiaoxue export uses actor preparation and four shooting columns without internal agent prompts',()=>{
 const t=structuredClone(task);t.payload.productionBrief={mood:'轻松一点',makeup:'自然淡妆',outfit:'同一衬衫',location:'窗边',set:'清理桌面',props:'电脑',actorTips:'自然微笑',batchPlan:'同一场景集中拍',headline:'纪念今天',adCopy:'我选择它。'};
 t.payload.stages[0]={...t.payload.stages[0],dialogueCue:'（小雪旁白，后期录音，语气轻松）',camera:'固定曝光',equipment:'佳能R10＋50mm F1.8'};
 const before=JSON.stringify(t),html=shootingScriptHtml(t);
 for(const text of ['A4 portrait','演员准备页','现场分镜页','妆容与发型','现场怎么布置','<th>出镜人物怎么做</th>','<th>摄影提示 / 设备</th>','小雪旁白（后期录音，语气轻松）','class="actor-line"','font-size:9px','固定曝光','佳能R10＋50mm F1.8','4.5—10秒'])assert.ok(html.includes(text),text);
 assert.ok(!html.includes('Grok任务'));assert.ok(!html.includes('JSON.stringify'));assert.ok(html.includes('.appendix{display:none}'));
 assert.equal(JSON.stringify(t),before);
 t.payload.productionBrief.makeup='<script>bad()</script>';assert.ok(!shootingScriptHtml(t).includes('<script>'));
});

test('all export layouts simplify Chinese without mutating saved scripts',()=>{const old=structuredClone(task);old.payload.title='辦公室';old.payload.script='這是我的選擇';old.payload.stages[0].text='這是我的選擇';old.payload.stages[0].visual='整理頭髮';old.payload.language='繁體字幕';const before=JSON.stringify(old);for(const modern of [false,true]){const t=structuredClone(old);if(modern)t.payload.productionBrief={mood:'輕鬆',makeup:'頭髮整齊'};for(const render of [shootingScriptHtml,shootingScriptMobileHtml]){const html=render(t);assert.ok(html.includes('这是我的选择'));assert.ok(html.includes('整理头发'));assert.ok(!html.includes('這是我的選擇'));assert.ok(!html.includes('繁體字幕'));}}assert.equal(JSON.stringify(old),before);});


test('saved script agent is included in legacy, modern and phone exports without guessing topic provenance',()=>{
 for(const [engine,name]of [['codex','Codex'],['grok','Grok bot'],['workbuddy','WorkBuddy / CodeBuddy CLI'],['claude-desktop','Claude 桌面协作（手动）']]){
  const t=structuredClone(task);t.payload.aiScript={engine,provider:'历史显示名'};t.payload.aiTopic={provider:'不同的选题来源'};
  for(const modern of [false,true]){if(modern)t.payload.productionBrief={mood:'轻松'};for(const render of [shootingScriptHtml,shootingScriptMobileHtml])assert.ok(render(t).includes('脚本策划 Agent：'+name));}
 }
 const old=structuredClone(task);old.payload.aiTopic={provider:'Grok bot'};assert.ok(shootingScriptHtml(old).includes('脚本策划 Agent：未记录'));
 const custom=structuredClone(task);custom.payload.aiScript={provider:'<script>假来源</script>'};assert.ok(!shootingScriptMobileHtml(custom).includes('<script>'));
});
