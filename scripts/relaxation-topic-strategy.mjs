export const relaxationStrategyVersion='2026-10-19-relaxation-restored';
export const relaxationStrategyPolicy=`解压视频策略：内部代码ads现代表解压视频，不再代表投流。目标：给看过翡翠干货的观众提供放松，让新观众独立欣赏，形成具体重看欲望并承接相关流量，不假设推荐顺序。
三类体验：安静欣赏（柔和光线、稳定构图、颜色与天然纹理）；过程满足（清楚的小目标、均匀动作与完整完成）；感官沉浸（简单连续运动、光影或轻柔声音）。默认先测前两类，近似均分，单数多出一条安静欣赏；用户指定优先，感官沉浸按需补充。配比仅为试验安排。
每条6、10或15秒。angle写体验类型与感受，hook说明第一眼吸引力，visual写具体光线、变化、速度、声源和收尾，reason写业务目标、具体重看理由与待观察指标。不能只写治愈、丝滑、解压。重看可来自节奏、声音或新的纹理反光细节，不靠故意不给结果、惊吓或倒放；自然循环可选。
少主体、稳定机位、简单连续变化，翡翠保持硬质，不像果冻或肥皂；覆盖物与硬质底板明确分开，不把AI概念当真实商品或加工证据。默认无人物、无手、无口播、无字幕、无文字、无Logo、无背景音乐；有声源才保留同步轻柔声音，也可安静。无售价、知识讲解或私信CTA。
过程满足结尾完整，安静欣赏稳定收束；验收数量、形态、颜色、纹理、空间、动作与音画连续，不凭空增减、穿透、熔化。参考图按需保持首中尾一致。观察观看时长、完播、重播、分享、关注与主页访问，平台不提供的指标留空，播放不等于热度或销量，不用咨询成本评判解压。`;
export function relaxationExperienceMix(count,offset=0,total=count){const quiet=Math.ceil(total/2);return {quiet:Math.max(0,Math.min(offset+count,quiet)-offset),satisfying:count-Math.max(0,Math.min(offset+count,quiet)-offset)};}
export function relaxationTopicBrief(input){const count=Number(input.counts?.ads)||0;return count?`${relaxationStrategyPolicy}\n本批解压${count}条，体验配比：${JSON.stringify(input.relaxationExperienceMix||relaxationExperienceMix(count))}，quiet为安静欣赏，satisfying为过程满足。用户明确体验方向时优先。`:'';}
