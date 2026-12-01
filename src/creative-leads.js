export const creativeLeadGroups=[{id:'question',label:'观众问题',channel:'factory'},{id:'craft',label:'可拍工艺',channel:'factory'},{id:'story',label:'故事场景',channel:'calm'},{id:'relaxation',label:'解压参考',channel:'ads'}];
export function creativeLeadKind(item){
 const p=item.payload||item,text=[p.title,p.summary,p.notes,p.description].filter(Boolean).join(' ');
 if(p.archived||p.origin==='preset'||p.origin==='codex'||p.contentType==='ad'||p.adId)return null;
 if(item.payload&&p.origin==='customer')return 'question';
 if(!p.source&&p.notes==='待发展为选题')return null;
 if(/私信|私訊|免费送|免費送|领取|領取|包邮到家|准时开播|準時開播|直播中|点击下方咨询|點擊下方諮詢/.test(text))return null;
 if(!/翡翠|jadeite|\bjade\b|缅甸玉|緬甸玉|玉镯|玉鐲|手镯|手鐲|平安扣|玉石|玉雕|原石/i.test(text))return null;
 if(/为什么|為什麼|怎么|怎麼|如何|能不能|可以吗|可以嗎|值不值|避坑|担心|擔心|买贵|買貴|真假|假货|假貨|预算|預算|疑问|疑問|[?？]|question|advice|how to|difference/i.test(text))return 'question';
 if(/雕刻|玉雕|看料|抛光|拋光|切割|质检|質檢|加工|修复|修復|carving|polishing|cutting/i.test(text))return 'craft';
 if(/母亲|母親|父亲|父親|外婆|奶奶|祖母|家人|陪伴|传承|傳承|和解|纪念|紀念|心愿|心願|heirloom|grandmother|family memory/i.test(text))return 'story';
 if(/解压|解壓|一刀切|世界安静|asmr|satisfying|relaxing|calming|纹理|紋理|光影|柔光|归位|歸位|排列|细卷|細卷|匀速|勻速/i.test(text))return 'relaxation';
 return null;
}
export function buildCreativeLeads(items,{ignored=[],now=Date.now()}={}){
 const hidden=new Set(ignored),seen=new Set(),leads=[];
 for(const item of items){const p=item.payload||item;if(hidden.has(item.id)||p.archived)continue;const kind=creativeLeadKind(item);if(!kind)continue;
  const title=String(p.title||'').trim();if(!title)continue;const key=title.toLowerCase().replace(/[\s\p{P}]/gu,'');if(seen.has(key))continue;
  const published=Date.parse(p.publishedAt);if(Number.isFinite(published)&&published>now+300000)continue;seen.add(key);
  const group=creativeLeadGroups.find(g=>g.id===kind),manual=!!item.payload&&!p.signalType,origin=p.origin;
  const basis=manual?(origin==='customer'?'客户反馈 · 手动记录待核实':origin==='onsite'?'现场观察 · 手动记录待核实':origin==='review'?'复盘反馈 · 手动记录待核实':'手动记录 · 来源待确认'):(p.signalType==='video'||p.contentType==='video'||p.platform&&['TikTok','YouTube','Bilibili','抖音'].includes(p.platform)?'视频线索 · 画面待观看':'公开摘要 · 正文待核实');
  const idea={question:'围绕这条疑问策划一次具体回答，先确认它是否适合目标观众。',craft:'从这段工序选一个可观察细节，用同项目镜头讲清。',story:'借鉴人物关系与生活场景，独立创作心愿与温暖转折。',relaxation:'研究纹理、光线或动作节奏，设计舒适变化与完整收尾。'}[kind];
  const missing={question:'问题原文或客户确认；能回答问题的实物／镜头。',craft:'观看原片或核实正文；登记同项目实拍与工序说明。',story:'明确虚构演绎；真实故事需核实来源与使用许可。',relaxation:'观看样本；确定首帧、连续变化、声源及物理可行性。'}[kind];
  leads.push({id:item.id,title,kind,group:group.label,channel:group.channel,basis,idea,missing,url:p.url||p.source||'',publisher:p.publisher||p.platform||(manual?'手动记录':'来源待核实'),publishedAt:p.publishedAt||null,collectedAt:p.collectedAt||null,source:item});
 }
 return leads.sort((a,b)=>creativeLeadGroups.findIndex(g=>g.id===a.kind)-creativeLeadGroups.findIndex(g=>g.id===b.kind)||String(b.publishedAt||b.collectedAt||'').localeCompare(String(a.publishedAt||a.collectedAt||'')));
}
