import {test} from 'node:test';
import assert from 'node:assert/strict';
import {videoCoverUrl} from '../src/video-cover.js';
import {normalizeReach} from '../scripts/agent-reach-collector.mjs';
import {normalizeSocial} from '../src/social-data.js';
test('cached YouTube Shorts obtain a cover only from a validated video URL',()=>{
 const url='https://www.youtube.com/shorts/abcdefghijk';
 assert.equal(videoCoverUrl({platform:'YouTube',url}),'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
 for(const bad of ['https://evil.test/shorts/abcdefghijk','javascript:alert(1)','https://www.youtube.com/shorts/short','https://user@www.youtube.com/shorts/abcdefghijk'])assert.equal(videoCoverUrl({platform:'YouTube',url:bad}),'');
 assert.equal(normalizeReach({url,title:'翡翠加工'},'YouTube','翡翠').thumbnailUrl,'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
});
test('real provider covers preserve signed URLs and reject arbitrary or unsafe image hosts',()=>{
 const thumbnail='https://p16.tiktokcdn.com/cover.jpeg?sign=abc&expires=123';
 assert.equal(videoCoverUrl({videoMeta:{coverUrl:thumbnail}}),thumbnail);
 const row=normalizeSocial({text:'翡翠加工',webVideoUrl:'https://www.tiktok.com/@jade/video/123',videoMeta:{coverUrl:thumbnail}},'TikTok');
 assert.equal(row.thumbnailUrl,thumbnail);
 for(const bad of ['http://p16.tiktokcdn.com/a.jpg','https://tiktokcdn.com.evil.test/a','https://user:pass@i.ytimg.com/a','https://127.0.0.1/a','data:image/svg+xml,test','https://example.test/a'])assert.equal(videoCoverUrl({thumbnailUrl:bad}),'');
 assert.equal(videoCoverUrl({platform:'TikTok',url:'https://www.tiktok.com/@jade/video/123'}),'');
});
