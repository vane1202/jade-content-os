import {simplifyTopicText} from './topic-language.mjs';
const clean=s=>simplifyTopicText(String(s||'')).normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase();
const short=(s,n=450)=>String(s||'').slice(0,n);
export function topicIdeaSnapshot(topic){return {title:short(topic.title,200),channel:topic.channel,angle:short(topic.angle),hook:short(topic.hook),visual:short(topic.visual)};}
// Persistent job records are the source of rejected candidates; restoring a deletion removes its rejection status.
export function topicAvoidanceMemory(state,jobs){
 const rejected=[],recent=[];
 for(const j of [...jobs].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')))){
  for(const r of j.rejectedCandidates||[])if(r.topic?.title)rejected.push({...topicIdeaSnapshot(r.topic),status:'重新生成前已否决',reason:short(r.reason),jobId:j.id});
  (j.result?.topics||[]).forEach((t,index)=>{const removed=(j.deletedCandidates||[]).includes(index);(removed?rejected:recent).push({...topicIdeaSnapshot(t),status:removed?'已删除候选':(j.accepted||[]).includes(index)?'已采纳候选':'已展示候选',jobId:j.id});});
 }
 for(const t of state.items.filter(t=>t.kind==='task').sort((a,b)=>(b.updated||0)-(a.updated||0)))recent.push({...topicIdeaSnapshot({...t.payload.aiTopic,title:t.payload.title,channel:t.payload.channel,angle:t.payload.aiTopic?.angle||t.payload.purpose}),status:t.payload.archived?'已归档内容（原因未记录）':'正式选题'});
 const seen=new Set(),counts={};return [...rejected,...recent].filter(t=>{const key=t.channel+':'+clean(t.title);if(!t.title||seen.has(key)||(counts[t.channel]||0)>=80)return false;seen.add(key);counts[t.channel]=(counts[t.channel]||0)+1;return true;});
}
function overlap(a,b){a=clean(a);b=clean(b);if(Math.min(a.length,b.length)<12)return 0;const grams=s=>new Set(Array.from({length:s.length-2},(_,i)=>s.slice(i,i+3))),x=grams(a),y=grams(b);let same=0;for(const g of x)if(y.has(g))same++;return 2*same/(x.size+y.size);}
// Conservative text-overlap check. Semantic variety is also required by the generation prompt.
export function duplicateTopicIdea(topic,prior){
 for(const old of prior){if(old.channel&&old.channel!==topic.channel)continue;
  if(clean(topic.title)===clean(old.title))return old;
  if(topic.channel!=='factory')continue;
  const scores=['angle','hook','visual'].map(k=>overlap(topic[k],old[k])).sort((a,b)=>b-a);
  if(scores[0]>=0.72&&scores[1]>=0.55)return old;
 }
 return null;
}
