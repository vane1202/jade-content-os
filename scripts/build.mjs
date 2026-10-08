import fs from 'node:fs';
fs.mkdirSync('dist/server',{recursive:true});fs.mkdirSync('dist/.openai',{recursive:true});
const html=fs.readFileSync('src/index.html','utf8').replace('/*__APP_CSS__*/',fs.readFileSync('src/style.css','utf8')).replace('/*__APP_JS__*/',fs.readFileSync('src/app.js','utf8')+'\n'+fs.readFileSync('src/sync-ui.js','utf8')+'\n'+fs.readFileSync('src/signals-ui.js','utf8')+'\n'+fs.readFileSync('src/social-ui.js','utf8'));
fs.writeFileSync('dist/server/index.js',`const HTML=${JSON.stringify(html)};\n`+fs.readFileSync('src/worker.js','utf8'));
fs.writeFileSync('dist/index.html',html);fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
new Function(fs.readFileSync('src/app.js','utf8'));new Function(fs.readFileSync('src/sync-ui.js','utf8')+'\n'+fs.readFileSync('src/signals-ui.js','utf8'));console.log('Built Jade Content OS');

fs.copyFileSync('src/news-feed.js','dist/server/news-feed.js');
new Function(fs.readFileSync('src/signals-ui.js','utf8'));

new Function(fs.readFileSync('src/social-ui.js','utf8'));
