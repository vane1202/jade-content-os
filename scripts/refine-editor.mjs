import fs from 'node:fs';
let app=fs.readFileSync('src/app.js','utf8');
app=app.replace('</textarea><div class="section-head"><h2>分段与素材</h2>','</textarea><button data-action="sync-script" class="button-small">将口播逐行同步到分段</button><div class="section-head"><h2>分段与素材</h2>');
app=app.replace("render();initialize();",`document.addEventListener('click',async e=>{if(!e.target.closest('[data-action="sync-script"]'))return;const t=getTask();const lines=t.payload.script.split('\\n').map(s=>s.trim()).filter(Boolean);if(lines.length!==t.payload.stages.length){toast('口播行数与分段数量不一致，请逐段调整后再同步');return;}t.payload.stages.forEach((s,i)=>s.text=lines[i]);await saveItem(t);render();toast('口播已同步到每个分段');});
document.addEventListener('input',e=>{if(e.target.dataset.stageKey!=='text')return;const t=getTask();t.payload.script=t.payload.stages.map(s=>s.text).join('\\n');const text=document.querySelector('[data-prop="script"]');if(text)text.value=t.payload.script;scheduleSave(t);});
render();initialize();`);
fs.writeFileSync('src/app.js',app);
fs.appendFileSync('src/style.css','\nbody{font-size:16px}.field label,th{font-size:14px}.field input,.field select,.field textarea,button{font-size:14px}.statusselect{font-size:14px}.nav button{font-size:14px}@media(max-width:760px){.nav button,.search input{font-size:14px}}\n');
