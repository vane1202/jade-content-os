import test from 'node:test';
import assert from 'node:assert/strict';
import {reachMetricObservation as metric} from '../src/reach-metrics.js';
test('localized playback observations are sortable with explicit approximation',()=>{
 const item=views=>({platform:'YouTube',metrics:{},rawMetrics:{views}});
 assert.deepEqual(metric(item('133万次观看'),'views'),{value:1330000,approximate:true});
 assert.deepEqual(metric(item('5531次观看'),'views'),{value:5531,approximate:false});
 assert.deepEqual(metric(item('1.2K views'),'views'),{value:1200,approximate:true});
 assert.equal(metric(item('未返回'),'views').value,null);
 assert.equal(metric(item('no views'),'views').value,null);
 assert.equal(metric(item('133万次观看'),'likes').value,null);
 assert.equal(metric({metrics:{views:0}},'views').value,0);
});
