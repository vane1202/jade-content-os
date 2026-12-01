import fs from 'node:fs';const f='src/publishing-ui.js';let s=fs.readFileSync(f,'utf8').replace('状态为手动记录。三个环境分别登录；','状态为手动记录。各账号环境分别登录；');fs.writeFileSync(f,s);
