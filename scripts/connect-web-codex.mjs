import fs from 'node:fs';
function edit(file,old,next){let s=fs.readFileSync(file,'utf8');if(!s.includes(old))throw Error('Missing anchor '+file);fs.writeFileSync(file,s.replace(old,next));}
edit('scripts/codex-script-service.mjs','runCodexScript(prompt,runDir){','runCodexScript(prompt,runDir,outputSchema=schema){');
edit('scripts/codex-script-service.mjs','JSON.stringify(schema));return new Promise','JSON.stringify(outputSchema));return new Promise');
edit('scripts/local-server.mjs',"import {createScriptService}","import {createWebPlanService} from './codex-web-service.mjs';\nimport {createScriptService}");
edit('scripts/local-server.mjs','const scriptService=createScriptService(dir,read,write);','const scriptService=createScriptService(dir,read,write);\nconst webPlanService=createWebPlanService(dir,read);');
edit('scripts/local-server.mjs'," if(req.method==='GET'&&url.pathname==='/api/publishing/environments')", " if(req.method==='GET'&&url.pathname.startsWith('/api/web-plan-jobs/'))return reply(webPlanService.get(url.pathname.slice('/api/web-plan-jobs/'.length)));\n if(req.method==='GET'&&url.pathname==='/api/publishing/environments')");
edit('scripts/local-server.mjs',"  if(req.method==='POST'&&url.pathname==='/api/publishing/config')", "  if(req.method==='POST'&&url.pathname==='/api/web-plan-generate')return reply(webPlanService.start(data));\n  if(req.method==='POST'&&url.pathname==='/api/publishing/config')");
edit('src/grok-web-ui.js',"g.action||'微距固定镜头，一滴清水缓慢滑过玉石表面，光线柔和，水滴运动自然。'","g.action||''");
edit('src/grok-web-ui.js','提示词（可修改，留空按上述内容生成）','提示词（Codex生成后可修改）');
edit('src/grok-web-ui.js','<button type="button" data-web-refresh-prompt>按所选工具重建提示词</button>','<button type="button" data-web-codex>Codex生成动作与提示词</button><button type="button" data-web-refresh-prompt>用当前动作套用工具格式</button>');
edit('src/grok-web-ui.js','</div><div class="field"><label for="grok-state">','</div><div id="web-codex-status" class="note">动作与提示词由本地Codex设计，使用Codex账号额度；生成后可手动修改。</div><div class="field"><label for="grok-state">');
edit('src/grok-web-ui.js',"prompt:d.prompt.trim()||grokPrompt(d.title,Number(d.duration),d.action,d.reference==='on')", "prompt:d.prompt.trim()||webVideoPrompt(d.provider,d.title,Number(d.duration),d.action,d.reference==='on'),aiPlan:e.target._codexPlan||webJob(t).aiPlan||null");
