import {test} from 'node:test';import assert from 'node:assert/strict';
import {planSync,finishSync,fingerprint} from '../scripts/sync-core.mjs';
const row=(title,updated=1)=>({id:'x',kind:'inspiration',day:'',payload:{title},updated});
test('first import keeps remote and publishes local-only records',()=>{assert.equal(planSync([],[row('cloud')]).writes.length,0);assert.equal(planSync([row('local')],[]).writes.length,1);});
test('only local change uses cloud compare-and-swap revision',()=>{const before=row('base');const p=planSync([row('local')],[before],{x:fingerprint(before)});assert.equal(p.writes[0].expectedUpdated,1);assert.equal(p.conflicts.length,0);});
test('both modified preserve local conflict copy and cloud original',()=>{const p=planSync([row('local')],[row('cloud')],{x:fingerprint(row('base'))},()=> 'unique');assert.equal(p.writes[0].item.id,'conflict-unique');assert.equal(p.conflicts.length,1);assert.equal(p.writes[0].expectedUpdated,null);});
test('edits during sync survive and remain eligible next time',()=>{const result=finishSync([row('new edit')],[row('remote')],[row('old')]);assert.equal(result.items[0].payload.title,'new edit');assert.equal(result.base.x,fingerprint(row('remote')));assert.equal(planSync(result.items,[row('remote')],result.base).writes.length,1);});
test('normal pull then repeated sync is idempotent',()=>{const result=finishSync([row('base')],[row('remote')],[row('base')]);assert.equal(result.items[0].payload.title,'remote');assert.equal(planSync(result.items,[row('remote')],result.base).writes.length,0);});
