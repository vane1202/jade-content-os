export function buildStoryGrokPrompt(payload){
 const stages=(payload.stages||[]).filter(s=>String(s.visual||'').trim());
 const duration=Number(payload.duration),total=stages.reduce((n,s)=>n+Number(s.seconds),0);
 if(!stages.length||!Number.isFinite(total)||total<=0||total>duration||duration<45||duration>60||stages.some(s=>!Number.isFinite(Number(s.seconds))||Number(s.seconds)<=0))throw Error('请先定稿45—60秒故事分镜并核对时长');
 let elapsed=0;
 return [`策划一条${duration}秒、9:16竖屏翡翠暖心故事。主题：${payload.title}。`,
 '本单为分镜生成与剪辑计划，按工具实际容量拆成短镜头，不承诺一次生成完整影片。',
 '人设与配音者待配置；不得指定经营者姓名、从业年限、外貌、服装或本人声音。故事角色保持各镜头一致。',
 payload.story?.origin==='verified_real'?'仅使用已核实并获准的真实故事资料，不增加客户事实。':'创作故事，成片标注“虚构故事／情景演绎”，不冒充真实客户经历。',
 ...stages.map(s=>{const start=elapsed;elapsed+=Number(s.seconds);return `${start}—${elapsed}秒：${s.shot||'景别待确认'}；画面：${s.visual}；旁白／对白／声音：${s.text||'配音待定'}；转场：${s.transition||'待确认'}；素材与生成准备：${s.material||'待补充'}`;}),
 '可使用人物、对白、旁白、字幕和轻音乐。以人物心愿、翡翠作用和温暖转折推动叙事，不套清除或循环解压动作。',
 'AI画面仅作故事演绎；真实商品品质、价格、证书与工序须有实物依据。保持角色、翡翠外观及空间连续，无Logo，不虚构经营者或客户事实。结尾不强制私信购买。'].join('\n');
}
export function buildCalmGrokPrompt(payload){
 const stages=(payload.stages||[]).filter(s=>String(s.visual||'').trim());
 if(!stages.length)throw Error('请先定稿画面分段，再复制Grok生成提示词');
 const duration=Number(payload.duration),total=stages.reduce((sum,s)=>sum+Number(s.seconds),0);
 if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(total)||total>duration+0.01||stages.some(s=>Number(s.seconds)<=0))throw Error('请先核对分段时长，再复制Grok生成提示词');
 const clean=s=>String(s||'').trim().replace(/(?:AI概念视觉|AI概念視覺)[，,:：]?\s*/g,'');
 let elapsed=0;
 const timeline=stages.map(s=>{const start=elapsed;elapsed+=Number(s.seconds);return `${start}—${elapsed}秒：${clean(s.visual)}`;});
 const sounds=stages.flatMap(s=>{const matches=String(s.text||'').matchAll(/(?:音效|声音|聲音)\s*[:：]\s*([^\n]+)/g);return [...matches].map(m=>clean(m[1]));});
 return [`生成一条${duration}秒、9:16竖屏翡翠解压视频。写实微距质感，硬质石材、自然纹理，光线稳定。`,
 '镜头：固定机位，一镜到底，不切镜、不变焦。',
 '动作时间轴：',...timeline,
 `声音：${[...new Set(sounds)].join('；')||'仅在画面有声源时保留同步的轻柔声音；无声源时保持安静。'}`,
 '限制：无人物、无手、无口播、无字幕、无文字、无Logo、无背景音乐。主体数量、颜色、形态和纹理保持连续；不凭空增减、不穿透、不熔化、不弹性变形。安静欣赏类以稳定舒适的画面收束或自然延续；过程满足类结尾保持完成状态，不倒放、不重新弄乱。仅在选题明确需要且运动合理时安排自然循环，不强制循环。'].join('\n');
}
