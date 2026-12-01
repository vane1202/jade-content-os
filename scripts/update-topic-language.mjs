import fs from 'node:fs';function edit(f,o,n){const s=fs.readFileSync(f,'utf8');if(!s.includes(o))throw Error('Missing '+f);fs.writeFileSync(f,s.replace(o,n));}
edit('scripts/codex-topic-service.mjs',"import fs from 'node:fs';", "import {simplifyTopicText,simplifyTopicResult} from './topic-language.mjs';\nimport fs from 'node:fs';");
edit('scripts/codex-topic-service.mjs',"s.normalize('NFKC')", "simplifyTopicText(s).normalize('NFKC')");
edit('scripts/codex-topic-service.mjs','按指定日期和数量输出候选选题JSON，','内部工作台策划输出全部使用简体中文，包括摘要、限制、候选标题、问题、开头方向、画面、理由和缺失素材；不生成正式口播脚本，正式口播和字幕仍按台湾市场繁体要求。按指定日期和数量输出候选选题JSON，');
edit('scripts/codex-topic-service.mjs','return result;}','return simplifyTopicResult(result);');
edit('scripts/codex-topic-service.mjs',"return j;};", "if(j.result)j.result=simplifyTopicResult(j.result);return j;};");
// Render existing Traditional titles without rewriting scripts or reference source text.
edit('src/app.js',"const $=s=>document.querySelector(s),esc=", "const toSimple=OpenCC.Converter({from:'tw',to:'cn'});\nconst $=s=>document.querySelector(s),esc=");
edit('src/app.js',"JSON.stringify(t.payload).toLowerCase().includes(query.toLowerCase())", "toSimple(JSON.stringify(t.payload)).toLowerCase().includes(toSimple(query).toLowerCase())");
edit('src/app.js','${esc(t.payload.title)}<small>${esc(t.payload.code)}', "${esc(view==='topics'?toSimple(t.payload.title):t.payload.title)}<small>${esc(t.payload.code)}");
let ui=fs.readFileSync('src/topic-codex-ui.js','utf8');ui="const topicEsc=s=>esc(toSimple(String(s??'')));\n"+ui.replace(/\besc\(/g,'topicEsc(');fs.writeFileSync('src/topic-codex-ui.js',ui);
edit('scripts/build.mjs',"fs.readFileSync('src/app.js','utf8')+", "fs.readFileSync('node_modules/opencc-js/dist/umd/t2cn.js','utf8')+'\\n'+fs.readFileSync('src/app.js','utf8')+");
edit('scripts/local-server.mjs',"readSource('app.js')+", "fs.readFileSync(path.join(root,'node_modules/opencc-js/dist/umd/t2cn.js'),'utf8')+'\\n'+readSource('app.js')+");
