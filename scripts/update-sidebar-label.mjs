import fs from 'node:fs';
const path='src/app.js';
const before='<div class="avatar">成</div><div>tk/fb营销视频工厂<div class="muted" style="font-size:12px">个人工作台 · 私有</div></div>';
const after='<div class="avatar">翠</div><div class="profile-name">翡翠类短视频<br>内容策划营销</div>';
const source=fs.readFileSync(path,'utf8');
if(!source.includes(before))throw Error('Expected sidebar profile not found');
fs.writeFileSync(path,source.replace(before,after));
fs.appendFileSync('src/style.css','\n.profile-name{font-size:14px;line-height:1.7;white-space:nowrap}\n');
