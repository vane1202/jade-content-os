import {storyPolicy,storyStrategyVersion} from '../src/story-policy.js';
export {storyStrategyVersion};
export const storyStrategyPolicy=storyPolicy;
export function storyTopicBrief(input){
 const count=Number(input.counts?.calm)||0;if(!count)return '';
 return `${storyPolicy}\n本次翡翠故事候选${count}条，内部分类代码calm仅作兼容，不再代表解压栏目。每条45—60秒，story字段必须完整；各题人物关系、心愿或情感转折有实质区别。默认创作故事，无依据不得生成verified_real。使用现有候选结构及story字段，不生成正式口播稿。`;
}
