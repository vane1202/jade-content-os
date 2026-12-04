import {test} from 'node:test';import assert from 'node:assert/strict';import {facebookAdsUrl,normalizeFacebookAd,facebookAuthorAdsUrl,isFacebookAdStale} from '../src/facebook-ads.js';
test('FB source preserves supplied Ads Library search conditions and ad identity',()=>{const u=new URL(facebookAdsUrl());assert.equal(u.searchParams.get('q'),'珠宝翡翠');assert.equal(u.searchParams.get('active_status'),'active');assert.equal(u.searchParams.get('country'),'ALL');assert.equal(u.searchParams.get('sort_data[mode]'),'total_impressions');const a=normalizeFacebookAd({adId:'123456789',text:'翡翠訂製',author:'商家',startedAt:'2026年7月24日',status:'投放中'},'珠宝翡翠');assert.equal(a.url,'https://www.facebook.com/ads/library/?id=123456789');assert.equal(a.contentType,'ad');assert.equal(a.startedAt,'2026年7月24日');assert.equal(a.metrics.views,null);assert.equal(a.publishedAt,null);});
test('invalid ad IDs and ordinary Facebook searches cannot become ads',()=>{assert.equal(normalizeFacebookAd({text:'翡翠',url:'https://www.facebook.com/shop'},'翡翠'),null);assert.equal(normalizeFacebookAd({adId:'x&redirect=bad',text:'翡翠'},'翡翠'),null);assert.equal(normalizeFacebookAd({adId:'123456789',text:'其他商品'},'翡翠'),null);});
test('isFacebookAdStale and facebookAuthorAdsUrl handle freshness and advertiser fallback URLs cleanly',()=>{
 const now=Date.parse('2026-12-04T00:00:00Z');
 assert.equal(isFacebookAdStale({platform:'Facebook',contentType:'ad',collectedAt:'2026-12-01T00:00:00Z'},now,14),false);
 assert.equal(isFacebookAdStale({platform:'Facebook',contentType:'ad',collectedAt:'2026-11-14T00:00:00Z'},now,14),true);
 assert.equal(isFacebookAdStale({platform:'Facebook',contentType:'ad'},now,14),false);
 assert.equal(isFacebookAdStale({platform:'TikTok',contentType:'video',collectedAt:'2026-10-01T00:00:00Z'},now,14),false);
 assert.equal(facebookAuthorAdsUrl('广告主未返回'),null);
 assert.equal(facebookAuthorAdsUrl(''),null);
 const authorUrl=new URL(facebookAuthorAdsUrl('葉子珠寶'));
 assert.equal(authorUrl.searchParams.get('q'),'葉子珠寶');
 assert.equal(authorUrl.searchParams.get('active_status'),'active');
 assert.equal(authorUrl.searchParams.get('country'),'ALL');
 assert.equal(authorUrl.searchParams.get('sort_data[mode]'),null);
});
