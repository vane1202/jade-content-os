import fs from 'node:fs';
const file='src/grok-web-ui.js';let s=fs.readFileSync(file,'utf8');s=s.replace("action||'微距固定镜头，一滴清水缓慢滑过玉石表面，光线柔和，水滴运动自然。'","action||'请先根据主题设计主要动作'");
s+=`\ndocument.addEventListener('click',e=>{if(!e.target.closest('[data-grok-copy], [data-web-refresh-prompt]'))return;const f=e.target.closest('form');if(!f?.elements.title.value.trim()||!f.elements.action.value.trim()){e.stopImmediatePropagation();toast('请先填写主题，并由Codex生成或手动填写对应动作');}},true);\n`;
fs.writeFileSync(file,s);
