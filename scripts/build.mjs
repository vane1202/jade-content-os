import fs from 'node:fs';
import {loadStyles} from './load-styles.mjs';
fs.mkdirSync('dist/server',{recursive:true});fs.mkdirSync('dist/.openai',{recursive:true});
const html=fs.readFileSync('src/index.html','utf8').replace('/*__APP_CSS__*/',loadStyles()).replace('/*__APP_JS__*/',fs.readFileSync('node_modules/opencc-js/dist/umd/t2cn.js','utf8')+'\n'+fs.readFileSync('src/shooting-script-print.js','utf8').replace("import OpenCC from 'opencc-js/t2cn';",'').replaceAll('export ','')+'\n'+fs.readFileSync('src/factory-policy.js','utf8').replaceAll('export ','')+'\n'+fs.readFileSync('src/video-cover.js','utf8').replaceAll('export ','')+'\n'+fs.readFileSync('src/creative-leads.js','utf8').replaceAll('export ','')+'\n'+fs.readFileSync('src/factory-research.js','utf8').replaceAll('export ','')+'\n'+fs.readFileSync('src/inspiration-origin.js','utf8').replaceAll('export ','')+'\n'+fs.readFileSync('src/grok-prompt.js','utf8').replaceAll('export ','')+'\n'+fs.readFileSync('src/app.js','utf8')+'\n'+fs.readFileSync('src/sync-ui.js','utf8')+'\n'+fs.readFileSync('src/drive-ui.js','utf8')+'\n'+fs.readFileSync('src/signals-ui.js','utf8')+'\n'+fs.readFileSync('src/social-ui.js','utf8')+'\n'+fs.readFileSync('src/reach-ui.js','utf8')+'\n'+fs.readFileSync('src/grok-web-ui.js','utf8')+'\n'+fs.readFileSync('src/codex-script-ui.js','utf8')+'\n'+fs.readFileSync('src/publishing-ui.js','utf8')+'\n'+fs.readFileSync('src/matrix-ui.js','utf8')+'\n'+fs.readFileSync('src/topic-codex-ui.js','utf8')+'\n'+fs.readFileSync('src/character-lab-ui.js','utf8')+'\n'+fs.readFileSync('src/viral-structure-ui.js','utf8'));
fs.writeFileSync('dist/server/index.js',`const HTML=${JSON.stringify(html)};\n`+fs.readFileSync('src/worker.js','utf8'));
fs.writeFileSync('dist/index.html',html);fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
new Function(fs.readFileSync('src/grok-prompt.js','utf8').replaceAll('export ','')+'\n'+fs.readFileSync('src/app.js','utf8'));new Function(fs.readFileSync('src/sync-ui.js','utf8')+'\n'+fs.readFileSync('src/signals-ui.js','utf8'));console.log('Built Jade Content OS');

fs.copyFileSync('src/news-feed.js','dist/server/news-feed.js');
new Function(fs.readFileSync('src/signals-ui.js','utf8'));

new Function(fs.readFileSync('src/social-ui.js','utf8'));

new Function(fs.readFileSync('src/reach-ui.js','utf8'));

new Function(fs.readFileSync('src/grok-web-ui.js','utf8'));

new Function(fs.readFileSync('src/codex-script-ui.js','utf8'));

fs.copyFileSync('src/publishing-data.js','dist/server/publishing-data.js');
new Function(fs.readFileSync('src/publishing-ui.js','utf8'));

fs.copyFileSync('src/matrix-data.js','dist/server/matrix-data.js');new Function(fs.readFileSync('src/matrix-ui.js','utf8'));

new Function(fs.readFileSync('src/topic-codex-ui.js','utf8'));

new Function(fs.readFileSync('src/drive-ui.js','utf8'));
new Function(fs.readFileSync('src/character-lab-ui.js','utf8'));
new Function(fs.readFileSync('src/viral-structure-ui.js','utf8'));
