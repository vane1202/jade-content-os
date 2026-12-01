import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createDriveBackup} from '../scripts/drive-backup.mjs';
test('Drive exports business records only, validates configuration and protects restore',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-drive-'));let state={items:[{id:'a',kind:'inspiration',payload:{title:'测试'},updated:1}],base:{},secret:'local-secret'};
 try{const service=createDriveBackup(dir,()=>state,s=>{state=s;});
 assert.equal(service.config().clientId,'');assert.throws(()=>service.save({clientId:'invalid'}));
 assert.equal(service.save({clientId:'123-abc.apps.googleusercontent.com'}).clientId,'123-abc.apps.googleusercontent.com');
 const backup=service.snapshot();assert.equal(backup.secret,undefined);assert.equal(backup.scope,'workspace-records-only');
 const revision=service.revision();assert.throws(()=>service.restore({backup,expectedRevision:'stale'}));
 assert.throws(()=>service.restore({backup:{...backup,items:[...backup.items,...backup.items]},expectedRevision:revision}));
 assert.equal(service.restore({backup,expectedRevision:revision}).count,1);assert.equal(state.lastSync,null);assert.ok(state.items[0].updated>1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
