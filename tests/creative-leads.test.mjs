import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCreativeLeads,creativeLeadKind} from '../src/creative-leads.js';
import {newsFeed} from '../src/news-feed.js';
test('creative leads prioritize concrete questions and reject generic brand news or ads',()=>{
 const items=[{id:'brand',title:'Designer redefines jadeite for Asprey'},{id:'craft',title:'翡翠雕刻工序'},{id:'question',title:'翡翠为什么有色差？'},{id:'story',title:'外婆留下的翡翠手镯'},{id:'relax',title:'翡翠纹理 ASMR'},{id:'ad',title:'翡翠怎么买？',contentType:'ad'},{id:'promo',title:'翡翠加工 每天准时开播'},{id:'ai',payload:{title:'翡翠怎么选？',origin:'codex'}}];
 const before=JSON.stringify(items);assert.deepEqual(buildCreativeLeads(items).map(i=>i.id),['question','craft','story','relax']);assert.equal(JSON.stringify(items),before);
});
test('manual feedback and public snippets retain explicit verification boundaries',()=>{
 const items=[{id:'customer',payload:{title:'客户反馈：戴着不舒服',origin:'customer'}},{id:'public',title:'翡翠手镯加工',contentType:'video',url:'https://example.com'}];
 const leads=buildCreativeLeads(items);assert.match(leads[0].basis,/手动记录待核实/);assert.match(leads[1].basis,/画面待观看/);assert.ok(leads.every(i=>i.idea&&i.missing));assert.equal(leads[1].url,'https://example.com');
});
test('ignored, archived, future and duplicate records are omitted without changing stored records',()=>{
 const items=[{id:'hidden',title:'翡翠怎么选？'},{id:'archive',payload:{title:'翡翠真假？',archived:true}},{id:'future',title:'翡翠抛光',publishedAt:'2099-01-01'},{id:'a',title:'翡翠雕刻'},{id:'b',title:'翡翠 雕刻'}];const before=JSON.stringify(items);assert.deepEqual(buildCreativeLeads(items,{ignored:['hidden']}).map(i=>i.id),['a']);assert.equal(JSON.stringify(items),before);
});
test('routine news aggregation makes no external request',async()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('unexpected request');};try{const result=await newsFeed(true);assert.equal(result.routineNewsEnabled,false);assert.equal(result.items.length,0);assert.equal(calls,0);}finally{globalThis.fetch=original;}
});
