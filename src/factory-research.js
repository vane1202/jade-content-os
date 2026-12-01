export const factoryResearchOptions={
 regions:{mainland:'中国大陆',taiwan:'台湾',hongkong_macau:'港澳',overseas:'海外'},
 channels:{news:'新闻媒体',wechat:'微信公众号',short_video:'短视频平台',discussion:'公开讨论',professional:'专业机构'},
 directions:{questions:'客户疑问',buying:'选购避坑',design:'设计搭配',craft:'真实工艺',industry:'行业动态'}
};
export const defaultFactoryResearch={regions:['taiwan'],channels:['discussion','short_video','professional'],directions:['questions','craft']};
export function normalizeFactoryResearch(value=defaultFactoryResearch){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('真实拍摄取材范围格式不正确');
 return Object.fromEntries(Object.entries(factoryResearchOptions).map(([key,options])=>{
  const list=value[key];if(!Array.isArray(list)||!list.length||list.length>Object.keys(options).length||list.some(v=>typeof v!=='string'||!Object.hasOwn(options,v)))throw Error('请为真实拍摄选择有效的'+({regions:'地区',channels:'渠道',directions:'取材方向'})[key]);
  return [key,[...new Set(list)]];
 }));
}
export function factoryResearchSummary(value){const s=normalizeFactoryResearch(value);return Object.entries(s).map(([key,values])=>values.map(v=>factoryResearchOptions[key][v]).join('、')).join(' · ');}
