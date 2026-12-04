export const creativeLeadGroups=[{id:'question',label:'观众问题',channel:'factory'},{id:'craft',label:'可拍工艺',channel:'factory'},{id:'story',label:'故事场景',channel:'calm'},{id:'relaxation',label:'解压参考',channel:'ads'}];
const creativeSpamRe=/私信|私訊|免费送|免費送|领取|領取|包邮到家|准时开播|準時開播|直播中|点击下方咨询|點擊下方諮詢|@DOU\+|#dou上热门|代运营|代營運|跑粉|直播投流|源头工厂定制.*只要|有喜欢的告诉我|喜欢吗[？?]|关注我|不定时有优惠|点击.*咨询|漏了[？?]/i;
const creativeBrandHomeRe=/^品牌故事\s*[-–|]|^About\s*[-–|]|官方[网網]站/i;
const creativeStoryRe=/母亲|母親|父亲|父親|外婆|奶奶|祖母|家人|陪伴|传承|傳承|和解|纪念|紀念|心愿|心願|礼物|禮物|嫁妆|嫁妝|传家|傳家|手艺人|手藝人|匠心|温情|溫情|heirloom|grandmother|family memory/i;
const creativeRelaxRe=/解压|解壓|一刀切|世界安静|沉浸式|asmr|satisfying|relaxing|calming|纹理|紋理|光影|柔光|归位|歸位|排列|细卷|細卷|匀速|勻速|透光|打灯|打燈|开窗|開窗/i;
const creativeQuestionCoreRe=/[?？]|为什么|為什麼|怎么|怎麼|避坑|踩雷|投诉|投訴|维权|維權|真假|假货|假貨|注胶|注膠|危料|买贵|買貴|预算|預算|疑问|疑問|守则|守則|review|experience/i;
const creativeQuestionRe=/为什么|為什麼|怎么|怎麼|如何|能不能|可以吗|可以嗎|值不值|避坑|踩雷|投诉|投訴|维权|維權|担心|擔心|买贵|買貴|真假|假货|假貨|注胶|注膠|危料|预算|預算|疑问|疑問|守则|守則|[?？]|question|advice|how to|difference|review|experience/i;
const creativeCraftRe=/雕刻|玉雕|看料|抛光|拋光|切割|质检|質檢|加工|修复|修復|carving|polishing|cutting/i;

export function creativeLeadKind(item){
 const p=item.payload||item,title=String(p.title||'').trim(),text=[p.title,p.summary,p.notes,p.description].filter(Boolean).join(' ');
 if(p.archived||p.origin==='preset'||p.origin==='codex'||p.contentType==='ad'||p.adId)return null;
 if(item.payload&&p.origin==='customer')return 'question';
 if(!p.source&&p.notes==='待发展为选题')return null;
 if(creativeSpamRe.test(text)||creativeBrandHomeRe.test(title))return null;
 if(!/翡翠|jadeite|\bjade\b|缅甸玉|緬甸玉|玉镯|玉鐲|手镯|手鐲|平安扣|玉石|玉雕|原石/i.test(text))return null;
 if(creativeRelaxRe.test(text)&&!creativeQuestionCoreRe.test(text))return 'relaxation';
 if(creativeQuestionRe.test(text))return 'question';
 if(creativeCraftRe.test(text))return 'craft';
 if(creativeStoryRe.test(text))return 'story';
 if(creativeRelaxRe.test(text))return 'relaxation';
 return null;
}

export function inferSignalChannel(item){
 const p=item?.payload||item||{};
 if(item?.payload&&!p.signalType&&['factory','calm','ads'].includes(p.channel))return p.channel;
 const kind=creativeLeadKind(item);
 if(kind==='story')return 'calm';
 if(kind==='relaxation')return 'ads';
 if(kind==='question'||kind==='craft')return 'factory';
 const text=[p.title,p.summary,p.notes,p.description].filter(Boolean).join(' ');
 if(creativeStoryRe.test(text))return 'calm';
 if(creativeRelaxRe.test(text))return 'ads';
 return ['factory','calm','ads'].includes(p.suggestedChannel)?p.suggestedChannel:'factory';
}

export function signalTopicTag(item){
 const p=item?.payload||item||{};
 const text=[p.title,p.summary,p.notes,p.description].filter(Boolean).join(' ');
 if(/真假|假货|假貨|鉴定|鑑定|证书|證書|注胶|注膠|处理|處理|危料|A货|A貨|造假|李逵|fake|treatment|certificate/i.test(text))return '真假与鉴定';
 if(/定制|訂製|客製|圈口|条粗|改款|镶嵌|鑲嵌|来料|尺寸|佩戴|舒适|直寄/i.test(text))return '定制与圈口';
 if(/避坑|踩雷|套路|投诉|投訴|维权|維權|骗|騙|退货|退款|售后|售後|剧本|劇本|赌石|賭石|买贵|買貴|预算|預算|守则|守則|review|experience/i.test(text))return '选购与避坑';
 if(/雕刻|玉雕|看料|抛光|拋光|切割|工序|工艺|工藝|种水|種水|原石|巧雕|起货|起貨|carv|craft|polish/i.test(text))return '工艺与选料';
 if(/母亲|母親|父亲|父親|外婆|奶奶|祖母|家人|陪伴|传承|傳承|礼物|禮物|纪念|紀念|心愿|心願|故事|手艺人|匠心|heirloom|family/i.test(text))return '情感与故事';
 return '行业观察';
}

function creativeLeadExcerpt(p,title){
 const raw=String(p.summary||p.description||'').replace(/\s*\.\.\.\s*/g,' · ').replace(/\s+/g,' ').trim();
 if(!raw)return '';
 const norm=s=>s.toLowerCase().replace(/[\s\p{P}]/gu,'');
 if(norm(raw)===norm(title))return '';
 return raw.length>160?raw.slice(0,159)+'…':raw;
}

function creativeLeadIdea(kind,tag){
 const byCombo={
  'question:真假与鉴定':'拆解这条真假/处理争议，用实物打灯或证书核对镜头讲清辨别依据。',
  'question:选购与避坑':'回应观众踩坑顾虑，列出购买前必须核对的参数、退换规则与口径边界。',
  'question:定制与圈口':'针对圈口、来料定制或跨区寄送疑问，拍一段透明流程或量尺实测演示。',
  'craft:工艺与选料':'从这段工序挑 1 个肉眼可见的变化细节，用同项目毛料到起货实拍讲透。',
  'story:情感与故事':'借鉴人物关系与心愿寄托，独立创作有温度的虚构故事（标注情景演绎）。',
  'relaxation:工艺与选料':'提取切割、打磨或透光纹理节奏，设计 6–10 秒连续无口播解压画面。'
 };
 return byCombo[kind+':'+tag]||{question:'围绕这条疑问策划一次具体回答，先确认它是否适合目标观众。',craft:'从这段工序选一个可观察细节，用同项目镜头讲清。',story:'借鉴人物关系与生活场景，独立创作心愿与温暖转折。',relaxation:'研究纹理、光线或动作节奏，设计舒适变化与完整收尾。'}[kind];
}

export function buildCreativeLeads(items,{ignored=[],now=Date.now()}={}){
 const hidden=new Set(ignored),seen=new Set(),leads=[];
 for(const item of items){const p=item.payload||item;if(hidden.has(item.id)||p.archived)continue;const kind=creativeLeadKind(item);if(!kind)continue;
  const title=String(p.title||'').trim();if(!title)continue;const key=title.toLowerCase().replace(/[\s\p{P}]/gu,'');if(seen.has(key))continue;
  const published=Date.parse(p.publishedAt);if(Number.isFinite(published)&&published>now+300000)continue;seen.add(key);
  const group=creativeLeadGroups.find(g=>g.id===kind),manual=!!item.payload&&!p.signalType,origin=p.origin,topicTag=signalTopicTag(item);
  const basis=manual?(origin==='customer'?'客户反馈 · 手动记录待核实':origin==='onsite'?'现场观察 · 手动记录待核实':origin==='review'?'复盘反馈 · 手动记录待核实':'手动记录 · 来源待确认'):(p.signalType==='video'||p.contentType==='video'||p.platform&&['TikTok','YouTube','Bilibili','抖音'].includes(p.platform)?'视频线索 · 画面待观看':'公开摘要 · 正文待核实');
  const idea=creativeLeadIdea(kind,topicTag);
  const missing={question:'问题原文或客户确认；能回答问题的实物／镜头。',craft:'观看原片或核实正文；登记同项目实拍与工序说明。',story:'明确虚构演绎；真实故事需核实来源与使用许可。',relaxation:'观看样本；确定首帧、连续变化、声源及物理可行性。'}[kind];
  leads.push({id:item.id,title,kind,group:group.label,channel:group.channel,topicTag,summary:creativeLeadExcerpt(p,title),metrics:p.metrics||null,rawMetrics:p.rawMetrics||null,basis,idea,missing,url:p.url||p.source||'',publisher:p.publisher||p.platform||(manual?'手动记录':'来源待核实'),publishedAt:p.publishedAt||null,collectedAt:p.collectedAt||null,source:item});
 }
 return leads.sort((a,b)=>creativeLeadGroups.findIndex(g=>g.id===a.kind)-creativeLeadGroups.findIndex(g=>g.id===b.kind)||String(b.publishedAt||b.collectedAt||'').localeCompare(String(a.publishedAt||a.collectedAt||'')));
}
