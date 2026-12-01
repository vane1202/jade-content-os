import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {domesticSources,normalizeDomestic,createDomesticFeed} from '../scripts/domestic-feed.mjs';
import {signalConfig} from '../src/news-feed.js';
const config=signalConfig();
test('hot search is a lead, never a video metric or publication date',()=>{
 const rows=normalizeDomestic(domesticSources[3],{list:[{keyword:'翡翠手镯',show_name:'翡翠手镯选购',heat_score:999},{keyword:'游戏',show_name:'游戏热榜'}]},config);
 assert.equal(rows.length,1);assert.equal(rows[0].publishedAt,null);assert.equal(rows[0].views,undefined);assert.equal(rows[0].type,'web');assert.equal(rows[0].sourceGroup,'domestic');
});
test('missing upstream structure is failure rather than zero matches',()=>assert.throws(()=>normalizeDomestic(domesticSources[4],{},config),/结构/));
test('cache survives failure, respects disabled scope and retries are bounded',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jade-domestic-'));let calls=0,fail=false;
 const feed=createDomesticFeed(dir,async url=>{calls++;if(fail)throw Error('offline');return {ok:true,text:async()=>url.includes('news.google')?'<rss></rss>':url.includes('thepaper')?JSON.stringify({data:{hotNews:[{contId:'123',name:'翡翠手镯鉴定'}]}}):url.includes('bilibili')?JSON.stringify({list:[{keyword:'翡翠手镯',show_name:'翡翠手镯选购'}]}):JSON.stringify({data:{word_list:[]}})};});
 try{const a=await feed.feed(config);assert.equal(a.items.length,1);await feed.feed(config);assert.equal(calls,2);fail=true;const b=await feed.feed(config,true);assert.equal(b.items.length,1);assert.match(b.sources[3].status,/保留/);assert.equal(feed.cached(signalConfig({domesticEnabled:false})).length,0);assert.equal((await feed.feed(signalConfig({regions:['TW']}))).items.length,0);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
