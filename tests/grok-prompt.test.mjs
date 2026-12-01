import {test} from 'node:test';import assert from 'node:assert/strict';
import {buildCalmGrokPrompt} from '../src/grok-prompt.js';
test('generation copy excludes workflow and material metadata and keeps edited visuals plus audio',()=>{
 const p={duration:6,notes:'核实参考素材；首帧待制作；阿成',facts:'尚未观看素材',script:'全程角落字幕：AI視覺演繹',stages:[{seconds:1,visual:'四颗珠就位，第五个位置空着。',text:'无口播。字幕：AI视觉演绎。',material:'需补参考图'},{seconds:4,visual:'只移动第五颗珠到空位，镜头固定。',text:'音效：轻微滑动声，入位时轻触。',material:'需补路径'},{seconds:1,visual:'五颗珠等距排列，保持不动。',text:'无口播。'}]};
 const result=buildCalmGrokPrompt(p);assert.match(result,/1—5秒：只移动第五颗/);assert.match(result,/轻微滑动声/);assert.match(result,/9:16/);assert.doesNotMatch(result,/阿成|核实参考|需补|尚未观看|AI視覺演繹|制作方案|只策划/);assert.match(result,/无字幕/);
});
test('missing or invalid visual timing cannot silently yield a generic prompt',()=>{
 assert.throws(()=>buildCalmGrokPrompt({duration:6,stages:[]}),/先定稿/);
 assert.throws(()=>buildCalmGrokPrompt({duration:6,stages:[{seconds:10,visual:'移动'}]}),/时长/);
});
