import fs from 'node:fs';function edit(f,o,n){const s=fs.readFileSync(f,'utf8');if(!s.includes(o))throw Error('Missing '+o.slice(0,60));fs.writeFileSync(f,s.replace(o,n));}
edit('src/publishing-ui.js',"const key=e.target.dataset.key||d.accountId||d.platform;const existingPlan=next.payload.publishPlans?.[key];", "const oldKey=e.target.dataset.key;const key=d.accountId||oldKey||d.platform;const existingPlan=next.payload.publishPlans?.[oldKey||key];if(!oldKey&&next.payload.publishPlans?.[key])throw Error('该内容已为此账号安排发布，请编辑已有记录');if(oldKey&&key!==oldKey&&next.payload.publishPlans?.[key])throw Error('此账号已有发布任务，请编辑对应记录');");
edit('src/publishing-ui.js',"delete next.payload.publishPlans[key].taskId;", "delete next.payload.publishPlans[key].taskId;if(oldKey&&key!==oldKey)delete next.payload.publishPlans[oldKey];");
edit('src/publishing-ui.js','平台发布 · 三个独立环境','平台发布 · 按账号安排');
edit('src/publishing-ui.js','每个平台独立记录，账号名称可以稍后填写。','主、备用账号分别记录发布任务与结果；账号在矩阵账号中管理。');
edit('src/publishing-ui.js',"const env=publishEnv.environments.find(e=>e.id===id);return", "const main=platformAccounts().find(a=>a.payload.platformId===id&&a.payload.role==='主账号'),baseEnv=publishEnv.environments.find(e=>e.id===id),env=main?{...baseEnv,accountLabel:main.payload.accountLabel||main.payload.title,accountUrl:main.payload.accountUrl}:baseEnv;return");
edit('src/publishing-ui.js','data-pub-open="${id}" ${!publishEnv.local?', 'data-pub-open="${id}" data-pub-account-id="${esc(main?.id||\'\')}" ${!publishEnv.local?');
edit('src/publishing-ui.js',"if(b.dataset.pubEnv){if(!publishEnv.local)", "if(b.dataset.pubEnv){const main=platformAccounts().find(a=>a.payload.platformId===b.dataset.pubEnv&&a.payload.role==='主账号');if(main){matrixAccountForm(main);return;}if(!publishEnv.local)");
// Validate account choice whenever writing any task, including agent/sync/import paths.
edit('scripts/local-server.mjs',"const url=new URL(req.url,origin);let state=read();", "const url=new URL(req.url,origin);let state=read();");
edit('src/matrix-data.js',"const old=items.find", "if(p.contentRole!=null&&typeof p.contentRole!=='string')throw Error('内容定位格式不正确');const old=items.find");
