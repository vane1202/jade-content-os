import {test} from 'node:test';import assert from 'node:assert/strict';import {parseNews,localDay} from '../src/news-feed.js';
const now=Date.parse('2026-10-08T14:00:00Z');
const item=(title,date,url='https://news.google.com/rss/articles/x')=>`<item><title>${title}</title><link>${url}</link><pubDate>${date}</pubDate><source>新聞社</source></item>`;
test('dates use user timezone and old or future articles are excluded',()=>{const xml=item('翡翠珠寶展','Thu, 08 Oct 2026 01:00:00 GMT')+item('翡翠珠寶展','Thu, 01 Jan 2026 01:00:00 GMT')+item('翡翠珠寶展','Thu, 08 Oct 2026 23:00:00 GMT');const results=parseNews(xml,now);assert.equal(results.length,1);assert.equal(results[0].date,'2026-10-08');assert.equal(localDay('2026-10-07T20:00:00Z'),'2026-10-08');});
test('irrelevant jade words and unsafe links do not enter news feed',()=>{const date='Thu, 08 Oct 2026 01:00:00 GMT';assert.equal(parseNews(item('翡翠水庫',date)+item('愛文翡翠飲料',date)+item('翡翠珠寶',date,'javascript:alert(1)'),now).length,0);});
