import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {targetedSources,normalizeTargeted,createTargetedIntelligence} from '../scripts/targeted-intelligence.mjs';
import {signalConfig} from '../src/news-feed.js';
test('targeted sources enforce domains, time boundaries and reference labels',()=>{
 const now=Date.parse('2026-10-18T00:00:00Z'),source=targetedSources[0];
 const rows=normalizeTargeted([{url:'https://www.news.cn/a',publishedAt:'2026-10-05'},{url:'https://news.cn/old',publishedAt:'2026-08-01'},{url:'https://news.cn/future',publishedAt:'2027-01-01'},{url:'https://news.cn.evil.test/a'},{url:'https://mp.weixin.qq.com/a'},{url:'https://edehong.com/unknown'}],source,now);
 assert.equal(rows.length,2);assert.ok(rows.every(r=>r.type==='web'&&r.sourceGroup==='domestic'));assert.match(rows[0].referencePeriod,/30日/);assert.equal(rows[1].publishedAt,undefined);
 const discussions=normalizeTargeted([{url:'https://www.zhihu.com/question/1',searchRegions:['TW']}],targetedSources[2],now);assert.equal(discussions[0].type,'discussion');assert.match(discussions[0].verification,/不代表普遍趋势/);
});
test('targeted collection caches empty results, preserves matching cache on errors and respects scope',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-targeted-'));let calls=0,fail=false;const queries=[];
 const feed=createTargetedIntelligence(dir,x=>x,async q=>{calls++;queries.push(q);if(fail)throw Error('quota exceeded');return [{url:q.includes('mp.weixin')?'https://mp.weixin.qq.com/s/a':q.includes('zhihu')?'https://www.zhihu.com/question/1':'https://news.cn/a',title:'翡翠手镯鉴定'}];});const c=signalConfig();
 try{const a=await feed.feed(c);assert.equal(a.items.length,3);assert.ok(queries.some(q=>q.includes('纠纷')));await feed.feed(c);assert.equal(calls,3);fail=true;const b=await feed.feed(c,true);assert.equal(b.items.length,3);assert.ok(b.sources.every(s=>/额度受限.*保留/.test(s.status)));const off=await feed.feed(signalConfig({webEnabled:false}));assert.equal(off.items.length,0);assert.equal(calls,6);assert.equal(feed.cached(signalConfig({keywords:['玉石']})).length,0);const changed=await feed.feed(signalConfig({keywords:['玉石']}));assert.equal(changed.items.length,0);assert.ok(changed.sources.every(s=>/未取得/.test(s.status)));}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
