// 角色卡、参考图、素材库与角色图提示词（浏览器与本机 Node 共用，不引入 Node 依赖）。

export const PROFILE_FIELDS = [
  { key: 'name', label: '姓名', placeholder: '例如 宋栖' },
  { key: 'gender', label: '性别', placeholder: '例如 女' },
  { key: 'age', label: '年龄', placeholder: '例如 24' },
  { key: 'region', label: '地区', placeholder: '例如 成都' },
  { key: 'height', label: '身高', placeholder: '例如 168 cm' },
  { key: 'occupation', label: '职业', placeholder: '例如 插画师' },
  { key: 'hobbies', label: '爱好', placeholder: '例如 摄影、夜跑' },
  { key: 'personality', label: '性格', placeholder: '例如 安静、观察力强' },
];

export function blankProfile() {
  return Object.fromEntries(PROFILE_FIELDS.map(field => [field.key, '']));
}

function sclFieldValue(template, label) {
  const match = new RegExp('^[ \\t]*' + label + '[ \\t]*[：:][ \\t]*(.*)$', 'm').exec(template || '');
  if (!match) return '';
  return match[1].trim().split(/[\n【]/)[0].trim();
}

// 旧版角色模板只用于把已有资料迁移成结构化字段。
export function profileFromTemplate(template) {
  const profile = blankProfile();
  if (typeof template !== 'string') return profile;
  profile.name = sclFieldValue(template, '名字');
  profile.gender = sclFieldValue(template, '性别');
  profile.age = sclFieldValue(template, '年龄');
  profile.region = sclFieldValue(template, '地域');
  profile.height = sclFieldValue(template, '身高');
  profile.occupation = sclFieldValue(template, '职业');
  profile.hobbies = sclFieldValue(template, '爱好');
  profile.personality = sclFieldValue(template, '性格');
  return profile;
}

function sclText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function sclDash(value) {
  return sclText(value) || '—';
}

function sclCastingParagraph(gender) {
  const value = sclText(gender).toLowerCase();
  if (/女|female|woman|^f$/.test(value)) {
    return '女性选角：以日系影视女主角的清透、柔美为默认审美，但参考图的脸型、眼型、肤色和发型优先，在参考图已有的轮廓内协调比例。正面让眉眼舒展，虹膜上下有自然眼睑包覆，唇线柔和；脸颊保留柔软体积，下颌转角往颏尖缓缓收拢。侧面让眉心至鼻梁的起伏细腻、鼻尖有清晰转折，唇峰与下巴衔接自然。';
  }
  if (/男|male|man|^m$/.test(value)) {
    return '男性选角：以参考图的骨相、五官比例和年龄感为准，保持眉骨、鼻梁、下颌线与颏部的清晰结构，正面、四分之三侧面和侧面都必须是同一张脸。皮肤保留真实毛孔与细微色差，不做塑料磨皮。侧面让眉心至鼻梁的起伏、鼻尖转折和下颌线清楚可读。';
  }
  return '选角：以参考图为唯一外貌依据，保持其脸型、五官比例、肤色、发型、体型和年龄感，不改变人物的性别特征；未指定的细节按参考图自然补足，不套用固定的性别审美模板。';
}

const SCL_CARD_BASE_OUTFIT = '素色运动内衣和平角运动短裤，赤足';

export const CARD_TEMPLATES = [
  { key: 'classic', label: '经典设定表', hint: '4:3 · 档案栏 + 三视图 + 细节' },
  { key: 'studio', label: '灰棚四格', hint: '3:2 · 大特写 + 三视图' },
  { key: 'lineup', label: '白底六格', hint: '16:9 · 三视图 + 三个头部角度' },
];

function sclCardProfileContext(profile) {
  const values = { ...blankProfile() };
  for (const field of PROFILE_FIELDS) {
    values[field.key] = sclText(profile?.[field.key]);
  }
  const infoLines = PROFILE_FIELDS
    .filter(field => values[field.key])
    .map(field => field.label + '：' + values[field.key]);
  return { values, infoLines };
}

function sclBuildStudioCardPrompt(profile, notes = '') {
  const { values, infoLines } = sclCardProfileContext(profile);
  const lines = [
    '创作一张横版 3:2 的成年角色参考图，不是游戏卡面；画面不出现任何文字、标题、页眉、页脚、身高尺或边框。',
    '浅灰无缝摄影棚背景，柔和均匀的棚拍光；四个竖幅画面并排，左侧一个加宽，右侧三个等宽，幅与幅之间留极细的浅灰缝，不要黑色分割线。',
    '参考图规则：附件是同一角色的多张参考图，可能包含不同角度、光线、半身或全身。综合所有图确认同一张脸、同一骨相、同一肤色、同一发型与发色、同一身高和体型；如果图之间有差异，以最清晰、最一致的特征为准，不要当成多个人，也不要平均成陌生人。所有视图都必须是同一个人，不换脸、不换族裔、不出现第二个人。参考图的背景、姿势、服装、文字和排版不复制。',
    infoLines.length
      ? '角色资料（只作为设定依据，不印在画面）：\n' + infoLines.join('\n')
      : '角色资料：未提供，按参考图补足。',
    sclCastingParagraph(values.gender),
    '造型：三套模板统一使用经典角色卡服装——' + SCL_CARD_BASE_OUTFIT + '；不穿睡袍、蕾丝、背心或其他外衣；首饰只保留参考图已有的耳饰和项链，不新增品牌。保持成年、非裸露、非性化。',
    '妆发：依参考图，保持发际线、发量、发色和发型；干净自然妆，眉眼清晰，皮肤保留真实纹理；不要新增参考图没有的浓妆或饰品。',
    '四个竖幅从左到右：',
    '1) 大特写：占左侧加宽竖幅，头部到胸口，正面看镜头，完整发际线、五官、颈肩和锁骨；柔和眼神光，同一张脸。',
    '2) 正面全身：完整发顶到足底，双脚落地，双臂自然下垂或微离身，站姿平静；人物居中。',
    '3) 侧面全身：身体侧向画面左，脸可微转向镜头或保持侧看；完整全身，与正面同一人。',
    '4) 背面全身：完整后脑、背部、腿和足底；不要转身看镜头。',
    '各幅人物比例一致，四格高度对齐；背景连续浅灰；不要文字、水印、logo、品牌标志、签名、边框、标题或装饰。',
    '不要出现第二个人、重复人物、错误手指或多余肢体。',
  ];

  if (sclText(notes)) {
    lines.push('', '【补充生图要求】', '在固定模板内执行以下要求，要求本身不印在画面。', sclText(notes));
  }

  return lines.join('\n');
}

function sclBuildLineupCardPrompt(profile, notes = '') {
  const { values, infoLines } = sclCardProfileContext(profile);
  const lines = [
    '创作一张横版 16:9 的成年角色参考图，不是游戏卡面；画面不出现任何文字、标题、页眉、页脚、身高尺或边框。',
    '纯白无缝摄影棚背景，明亮均匀的棚拍光；六个竖幅画面等距排列，左侧三格全身，右侧三格头部和肩部；幅与幅之间留细窄白缝，不要黑色边框。',
    '参考图规则：附件是同一角色的多张参考图，可能包含不同角度、光线、半身或全身。综合所有图确认同一张脸、同一骨相、同一肤色、同一发型与发色、同一身高和体型；如果图之间有差异，以最清晰、最一致的特征为准，不要当成多个人，也不要平均成陌生人。所有视图都必须是同一个人，不换脸、不换族裔、不出现第二个人。参考图的背景、姿势、服装、文字和排版不复制。',
    infoLines.length
      ? '角色资料（只作为设定依据，不印在画面）：\n' + infoLines.join('\n')
      : '角色资料：未提供，按参考图补足。',
    sclCastingParagraph(values.gender),
    '造型：三套模板统一使用经典角色卡服装——' + SCL_CARD_BASE_OUTFIT + '；不穿背心、外衣、泳装或额外饰品；首饰只保留参考图已有的耳饰和项链。保持成年、非裸露、非性化。',
    '妆发：依参考图，保持发际线、发量、发色和发型；干净自然妆，眉眼清晰，皮肤保留真实纹理；不要新增参考图没有的浓妆或饰品。',
    '六个竖幅从左到右：',
    '1) 正面全身：完整发顶到足底，双脚落地，双臂自然下垂或微离身。',
    '2) 侧面全身：身体朝画面左，完整全身，与正面同一人。',
    '3) 背面全身：完整后脑、背部、腿和足底；不要转身看镜头。',
    '4) 正面头部和肩部特写：完整发际线、五官、颈肩和锁骨，正面看镜头。',
    '5) 四分之三侧面头部和肩部特写：同一张脸，清楚展示鼻梁、颧骨和下颌线。',
    '6) 背面头部、后脑和肩部：完整后脑、发缝和发尾，不要转身看镜头。',
    '左三格等宽等高；右三格略宽、等高；所有画面同一个人、同一服装、同一发型、同一肤色；不要文字、水印、logo、品牌标志、签名、边框、标题或装饰。',
    '不要出现第二个人、重复人物、错误手指或多余肢体。',
  ];

  if (sclText(notes)) {
    lines.push('', '【补充生图要求】', '在固定模板内执行以下要求，要求本身不印在画面。', sclText(notes));
  }

  return lines.join('\n');
}

export function buildCardPrompt(profile = {}, notes = '', template = 'classic') {
  const selected = CARD_TEMPLATES.some(item => item.key === template) ? template : 'classic';
  if (selected === 'studio') return sclBuildStudioCardPrompt(profile, notes);
  if (selected === 'lineup') return sclBuildLineupCardPrompt(profile, notes);

  const { values, infoLines } = sclCardProfileContext(profile);
  const name = values.name || 'UNNAMED CHARACTER';

  const lines = [
    '创作一张横版 4:3 游戏初始角色卡，目标 4K。把一位原创成年角色拍成可供后续换装复用的选角档案。人物的脸、发型、肤色、体型和年龄感以附件中的同一角色多张参考图为准；下面的文字资料只用来补足参考图没有说明的部分。',
    '',
    infoLines.length
      ? '角色资料（设定依据，卡面只取年龄、地域、身高、职业和爱好）：\n' + infoLines.join('\n')
      : '角色资料：未提供，按参考图补足。',
    '',
    '参考图规则：附件是同一角色的多张参考图，可能包含不同角度、光线、半身或全身。综合所有图确认同一张脸、同一骨相、同一肤色、同一发型与发色、同一身高和体型；如果图之间有差异，以最清晰、最一致的特征为准，不要当成多个人，也不要平均成陌生人。所有视图都必须是同一个人，不换脸、不换族裔、不出现第二个人。参考图的背景、姿势、服装、文字和排版不复制；卡内统一穿' + SCL_CARD_BASE_OUTFIT + '。痣、疤痕、耳饰、发缝等标志性细节保持在人物自身的同一侧。',
    '',
    sclCastingParagraph(values.gender),
    '妆发与神情：依参考图造型，不改变发际线、发量和发色。缺省时保持干净素妆，不额外添加参考图没有的浓妆或饰品；眉色接近发色而略浅，睫毛在眼尾细细散开，眼线藏在睫毛根部，低饱和玫瑰唇保留自然唇纹。鬓发勾出面颊弧度，两眼清晰可见。目光安静专注，嘴唇自然放松，表情以角色性格为准。柔光均匀照亮眼周，留下鼻翼与下唇的细薄阴影，让五官本身读得清楚。',
    '造型：全卡同一套无标识、哑光、不透的素色运动内衣和平角运动短裤，赤足。款色依参考图配色，缺省用石墨灰。发缝、发长、身体比例、衣物下缘及腰线高度在每幅都可对照。所有角色均为成年人，画面不出现裸露、性化或色情内容；运动内衣按中性的服装设计图处理。',
    '',
    '严格执行固定的横版4:3角色设定表。按全页高度分配：页眉8%、主体88%、页脚4%。主体三栏宽23%、30%、47%。暖白纸底、墨黑衬线字、极细暖灰分隔线，紧凑窄栏沟。中右栏模块用细圆角边框，左上角嵌浅米色英文标签。',
    '页眉左上 CHARACTER STUDIO / 角色工坊；中间上行大号角色名「' + name + '」，下行小号疏排 INITIAL CHARACTER CARD；右侧以细竖线隔开，两行档案文字，上行 AGE、REGION、HEIGHT，下行 OCCUPATION、INTERESTS，依次取年龄 ' + sclDash(values.age) + '、地域 ' + sclDash(values.region) + '、身高 ' + sclDash(values.height) + '、职业 ' + sclDash(values.occupation) + '、爱好 ' + sclDash(values.hobbies) + '；缺项用短横，过长时用简短关键词。页眉下方通栏细线。',
    '左栏贯穿主体全高：同一角色正面全身自然A姿，双臂稍离身，赤足双脚落地，完整发顶与足底。左缘竖直身高尺、虚线刻度和头身比；尺寸依角色设定。',
    '中栏上下两块各约一半。上块 FULL BODY VIEWS，正面、左侧面、背面三个全身，由左至右等高并列。下块 BODY PROPORTIONS，中央是同套运动装的正面及侧面浅色人体比例线稿，两侧用细引线标身高、肩、胸、腰、胯和腿长。有数字的身体数据须标明“原创设定值”，无资料的部位只标名称。',
    '右栏从上到下严格三块，高度约31%、47%、22%。HEAD VIEWS 一行三幅等大头肩照：正面、四分之三侧面、严格侧面，后两幅均面朝画面左。DETAILS 共三行，首行三幅：眼部、颈肩锁骨、运动内衣正面；次行三幅：上衣侧缝、腰线与裤腰、短裤后侧剪裁；末行四幅：手、双脚、脚后跟、肤纹。窄白缝分隔，细节为中性设定资料。',
    'EXPRESSIONS (6) 横排六幅等宽脸部照片，相同机位、相同裁幅，下方依次印：平静、好奇、紧张、惊讶、坚定、放松。页脚顶边细线，左 SAME PERSON，中 SAME BODY，右 INITIAL CHARACTER CARD。所有视图服装、发型、骨相、身材与肤色统一。',
    '照明：大型柔光箱靠近镜头轴线、略偏左上，脸下方白板补亮眼窝与下颌；双眼有明亮高光，颧面柔亮，远侧脸颊留浅影，深色头发边缘与背景分明。中长焦透视，背景与肤色分离，织物保留细针纹。所有视图白平衡统一。',
    '卡面不出现水印、logo、签名或与设定无关的装饰文字；没有资料的数值不要编造。',
  ];

  if (sclText(notes)) {
    lines.push('', '【补充生图要求】', '在固定版式内执行以下要求，要求本身不印在卡面。', sclText(notes));
  }

  return lines.join('\n');
}

export function buildCodexImagePrompt(prompt) {
  return [
    'You are an image generation worker.',
    'Use the image generation tool exactly once to produce one image.',
    'Do not use shell commands, file editing, browser tools, or any other tool.',
    'Do not ask questions. Do not explain.',
    'After generating the image, reply with only the absolute path of the generated image.',
    'The attached images are multiple references of the same character. Preserve the same person: face, bone structure, hair, skin tone, body shape and proportions. Use all images to confirm identity; do not treat them as different people. Do not copy their backgrounds, poses, clothing, text, or layouts.',
    '',
    'Image prompt:',
    prompt,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// 素材库：发型 / 服装 / 鞋履 / 姿势
// ---------------------------------------------------------------------------

export const ASSET_TYPES = [
  { key: 'hair', label: '发型', hint: '长度、分缝、刘海、发色、质感与造型' },
  { key: 'outfit', label: '服装', hint: '廓形、单品、层次、面料、细节与配色' },
  { key: 'shoe', label: '鞋履', hint: '鞋型、鞋头、鞋跟、材质、颜色与细节' },
  { key: 'pose', label: '姿势', hint: '姿势、机位、构图与情绪' },
];

export const ASSET_FIELD_DEFS = {
  hair: [
    { key: 'length', label: '长度' },
    { key: 'bangs', label: '刘海' },
    { key: 'texture', label: '质感' },
    { key: 'color', label: '发色' },
    { key: 'styling', label: '造型' },
  ],
  outfit: [
    { key: 'silhouette', label: '廓形' },
    { key: 'pieces', label: '单品', multi: true },
    { key: 'layers', label: '层次', multi: true },
    { key: 'fabrics', label: '面料', multi: true },
    { key: 'details', label: '细节', multi: true },
    { key: 'palette', label: '配色', multi: true },
  ],
  shoe: [
    { key: 'style', label: '鞋型' },
    { key: 'toe', label: '鞋头' },
    { key: 'heel', label: '鞋跟' },
    { key: 'material', label: '材质' },
    { key: 'color', label: '颜色' },
    { key: 'details', label: '细节', multi: true },
  ],
  pose: [
    { key: 'pose', label: '姿势' },
    { key: 'camera', label: '机位' },
    { key: 'framing', label: '构图' },
    { key: 'mood', label: '情绪' },
  ],
};

export function buildAssetAnalysisPrompt() {
  return [
    '分析附件里的成年人物参考图（可能是同一角色的多张图），提取发型、服装、鞋履、姿势四类素材，供角色设计库复用。',
    '忽略图上的身高尺、文字、边框、水印和其他排版，只看人物本身；如果有多人，只分析画面主体那一个人。',
    '只描述画面里能确认的内容，不编造品牌、材质、版型或看不见的细节；不要复制品牌标志、文字或徽章。',
    '忽略人物身上的工牌、挂绳、工作牌、平板、书、手机、杯子、包和手持道具；不要把它们的名称写进发型、服装、鞋履或姿势字段，也不要把它们当作服装的一部分。',
    '服装和鞋履在参考图里通常是一体的：服装的 desc、prompt 和 fields 可以描述整套造型里的鞋履，因为服装素材图会和鞋一起展示；鞋履另外单独提取一份，用于角色图里替换。',
    '鞋履这一类只描述鞋子本身（鞋型、鞋头、鞋跟、材质、颜色、结构、细节、袜饰）；如果参考图没有露出鞋子，鞋履写“未露出鞋履”，不要编造具体款式。',
    '第一张附件是主参考：姿势、机位和构图以第一张为准；其他附件只用于交叉确认同一角色的脸、发型、服装和鞋履细节，不要用其他图替换主参考的姿势。',
    '姿势只描述身体姿态，不描述手里拿着什么。',
    '参考图可能是角色卡或拼图；只提取其中一套最完整的发型、服装、鞋履和姿势。',
    '每类给出：中文短名 name、英文短名 nameEn、整理后的中文描述 desc、可直接复用的英文 prompt 片段、标签 tags，以及 fields 里的结构化字段。',
    '英文 prompt 用逗号分隔的短语，只描述该类；发型、服装和鞋履不要带入人物身份、背景和画质词；姿势可以保留机位词。',
    '内容保持中性、非性化；不描述裸露、性行为或未成年人的身体。',
  ].join('\n');
}

function sclFieldLine(def, value) {
  const display = Array.isArray(value)
    ? value.map(item => String(item || '').trim()).filter(Boolean).join('、')
    : String(value || '').trim();
  return display ? def.label + '：' + display : '';
}

export function buildAssetImagePrompt(type, asset) {
  const defs = ASSET_FIELD_DEFS[type] || [];
  const lines = defs.map(def => sclFieldLine(def, asset?.fields?.[def.key])).filter(Boolean);
  const tailLabel = ({ hair: '发型资料：', outfit: '服装资料：', shoe: '鞋履资料：', pose: '姿势资料：' })[type] || '素材资料：';
  const tail = [
    tailLabel + (asset?.desc || ''),
    '英文 prompt：' + (asset?.prompt || ''),
    ...lines,
  ].filter(line => !line.endsWith('：'));
  const finalCheck = '最终检查：不出现工牌、挂绳、工作牌、平板、书、手机、杯子、包或任何手持道具；即使参考图或资料提到，也不要画出来。';

  if (type === 'hair') {
    return [
      '生成一张 3:4 竖版、暖白背景的发型素材库展示图。',
      '综合附件中同一角色的多张参考图，把其中的发型复刻到一具光滑、无五官的米白色人台头和肩颈上。',
      '四分之三正面视角，完整展示长度、分缝、刘海、层次、发色和发质。',
      '只参考发型；不同参考图之间的差异以最清晰、最一致的发型为准；不要复制参考图的人物脸、皮肤、服装、姿势、背景、文字、排版、身高尺或边框。',
      '人台没有眼睛、鼻子、嘴、皮肤纹理，也没有身体；不要出现真人。',
      '人台没有手，不要出现工牌、挂绳、工作牌、平板、书、手机、杯子、包或任何手持道具。',
      '暖白无缝背景，柔和均匀的棚拍光，头发结构和发丝清晰，主体居中。',
      '不要文字、水印、logo、品牌标志、签名或额外道具。',
      ...tail,
      finalCheck,
    ].join('\n');
  }

  if (type === 'outfit') {
    return [
      '生成一张 3:4 竖版、暖白背景的服装素材库展示图。',
      '综合附件中同一角色的多张参考图，把其中的整套服装穿在隐形人台（ghost mannequin）上，正面全身，完整呈现廓形、层次、面料、配色、结构和细节。',
      '如果资料包含鞋履或属于服装的配饰（腰带、饰物），一起展示；没有资料的部位不要添加。',
      '只展示服装、鞋履和属于服装的配饰；不要出现工牌、挂绳、工作牌、平板、书、手机、杯子、包或任何手持道具。',
      '只参考服装；不同参考图之间的差异以最清晰、最完整的一套为准；不要复制参考图的人物脸、皮肤、头发、姿势、背景、文字、排版、身高尺或边框。',
      '不出现人体、脸、头发或皮肤；服装保持自然穿着形态。',
      '暖白无缝背景，柔和均匀的棚拍光，结构和材质清晰，主体居中。',
      '不要文字、水印、logo、品牌标志、签名或额外道具。',
      ...tail,
      finalCheck,
    ].join('\n');
  }

  if (type === 'shoe') {
    return [
      '生成一张 3:4 竖版、暖白背景的鞋履素材库展示图。',
      '综合附件中同一角色的多张参考图，把其中的鞋子复刻成一对独立的鞋履产品图：两只鞋并排或前后错落，四分之三侧面或侧面，完整展示鞋型、鞋头、鞋跟、鞋口、内里、材质、颜色、结构和细节。',
      '如果参考图是靴子，保留靴筒高度和靴型；如果是运动鞋，保留鞋底、鞋带和鞋面结构；如果是高跟鞋，保留跟型和鞋头。',
      '只展示鞋子本身；不要出现真人的腿、脚、皮肤、袜子、服装、人物、头发、脸、姿势、背景、文字、排版、身高尺或边框。',
      '鞋内保持干净，不要出现脚趾或身体；不要添加参考图没有的装饰、logo 或品牌标志。',
      '暖白无缝背景，柔和均匀的棚拍光，材质和结构清晰，主体居中。',
      '不要文字、水印、logo、品牌标志、签名或额外道具。',
      ...tail,
      finalCheck,
    ].join('\n');
  }

  return [
    '生成一张 3:4 竖版、暖白背景的姿势素材库展示图。',
    '以附件第一张（主参考）的姿势、机位和构图为唯一姿势依据；其他参考图只用于确认同一个人。用一具中性、哑光灰、无五官的关节人偶复刻主参考的姿势，全身入画。',
    '清楚展示重心、四肢角度、手部位置、身体朝向和镜头视角；按资料的机位和构图。',
    '人偶没有头发、脸、服装身份或皮肤；不强调性别和解剖细节，肩、胸、腰、胯保持简洁平滑。',
    '人偶手里不要拿任何东西；不出现工牌、挂绳、工作牌、平板、书、手机、杯子、包或任何道具。',
    '只参考姿势；不同参考图之间的差异以最清晰、最完整的一张为准；不要复制参考图的人物、服装、背景、文字、排版、身高尺或边框。',
    '暖白无缝背景，柔和均匀的棚拍光，轮廓清晰，主体居中。',
    '不要文字、水印、logo、品牌标志、签名或额外道具。',
    ...tail,
    finalCheck,
  ].join('\n');
}

export function buildAssetCodexInstruction(type, prompt) {
  const label = ({ hair: 'hairstyle', outfit: 'outfit', shoe: 'footwear', pose: 'pose' })[type] || 'asset';
  return [
    'You are an image generation worker.',
    'Use the image generation tool exactly once to produce one image.',
    'Do not use shell commands, file editing, browser tools, or any other tool.',
    'Do not ask questions. Do not explain.',
    'After generating the image, reply with only the absolute path of the generated image.',
    'The attached images are references for the ' + label + ', all of the same character. Use them only for the ' + label + '; do not preserve the person, face, skin, background, text, or layout. Do not copy any logo, brand mark, or watermark.',
    label === 'pose' ? 'For pose assets, the first attached image is the pose reference; use the others only to confirm the same person.' : 'Use all attached images to confirm the same character and the requested details.',
    'Do not include badges, lanyards, work passes, tablets, books, phones, bags, cups, or any hand-held props. Do not copy objects the reference person is holding or wearing for work.',
    '',
    'Image prompt:',
    prompt,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// 角色创建：参考图生成 + 基本信息补全
// ---------------------------------------------------------------------------

export function buildReferencePrompt(userPrompt) {
  const brief = sclText(userPrompt);
  return [
    '生成一张用于角色卡的身份参考图，3:4 竖版，目标 1086×1448 或更高。',
    '画面只有一位原创成年角色；正面全身，自然站姿，双臂自然下垂，双脚落地；脸、发型和体型清晰。',
    '简洁的浅灰或米白无缝背景，柔和均匀的棚拍光，真实摄影质感；服装简洁、非暴露、非性化。',
    '不要文字、水印、logo、边框、拼图、多视图、角色卡排版或夸张姿势；不要出现第二个人。',
    brief ? '角色设定：' + brief : '未指定设定时，默认为成年东亚角色，安静的日常气质。',
    '所有角色均为成年人；不要生成未成年人、裸露或性化内容。',
  ].join('\n');
}

export function buildReferenceCodexInstruction(prompt) {
  return [
    'You are an image generation worker.',
    'Use the image generation tool exactly once to produce one image.',
    'Do not use shell commands, file editing, browser tools, or any other tool.',
    'Do not ask questions. Do not explain.',
    'After generating the image, reply with only the absolute path of the generated image.',
    'No reference image is attached. Generate the character reference image from the prompt only.',
    '',
    'Image prompt:',
    prompt,
  ].join('\n');
}

export function buildProfileCompletePrompt(profile = {}, referencePrompt = '', options = {}) {
  const lines = PROFILE_FIELDS.map(field => {
    const value = sclText(profile?.[field.key]);
    return field.label + '：' + (value || '（未填写）');
  });
  const brief = sclText(referencePrompt);
  const seed = sclText(options?.seed);
  const existingNames = Array.isArray(options?.existingNames)
    ? options.existingNames.map(name => sclText(name)).filter(Boolean)
    : [];
  const retryNote = sclText(options?.retryNote);
  return [
    '你是角色设定助手。根据下面已经填写的信息，补全其余字段，输出 JSON。',
    brief
      ? '第一步的参考图提示词（背景知识，用来保持角色设定一致）：\n' + brief
      : '第一步没有参考图提示词。',
    '如果本次附带了多张参考图，它们属于同一角色；只用来判断性别、年龄感、气质和造型线索；不要识别或复述真实人物身份，也不要照抄图上的文字。',
    '规则：',
    '- 不要修改已有非空字段；只补空字段。',
    '- name 必须与 region 的文化背景匹配：region 是日本 → 日式姓名（汉字或假名）；成都/中国 → 中文姓名；巴黎/法国 → 法文名；纽约/美国 → 英文名；地域不明确时，用与已有线索一致的姓名。',
    '- 命名要有变化：不要反复使用同一地区最常见的姓名或同一套姓氏+名字组合；每次生成都应换一个不同的名字。',
    '- age 必须是成年人（18–60 岁），写成数字或“24 岁”。',
    '- gender 与姓名、已有描述一致；没有线索时用“女”。',
    '- height 与性别、年龄、地区协调，写成“168 cm”这样的形式。',
    '- occupation、hobbies、personality 具体、简洁，与整体设定一致；personality 控制在 60 字以内。',
    '- 所有字段都要有值；输出 JSON，不要解释，不要 markdown 代码块。',
    seed ? '本次命名种子：' + seed + '（只用于打散命名，不要输出种子）' : '',
    existingNames.length ? '已有角色姓名（name 不能与这些重复）：' + existingNames.slice(0, 30).join('、') : '',
    retryNote ? '上一轮结果：' + retryNote : '',
    '',
    '已有信息：',
    ...lines,
  ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== '')).join('\n');
}

// ---------------------------------------------------------------------------
// 角色图：角色参考 + 素材组合 + 其他信息
// ---------------------------------------------------------------------------

export function buildRenderPrompt({ hasReference = false, hasAssetReferences = false, character = null, assets = {}, notes = '' } = {}) {
  const lines = [
    '生成一张新的角色图，不是角色卡。不要卡面排版、九宫格、多视图、文字标签、身高尺或边框。',
    '3:4 竖版，目标 4K；单人，全身或七分身，主体清晰。',
  ];
  if (hasReference) {
    lines.push('附件第一张是角色身份参考（角色卡或用户上传的图）：保持同一张脸、同一骨相、同一肤色、同一身高和体型；可以沿用参考图的基础发型。不要复制参考图的排版、文字、背景、服装或多视图。');
    if (hasAssetReferences) {
      lines.push('附件后面的图是本次选中的素材参考（发型 / 服装 / 鞋履 / 姿势）：只提取对应素材的轮廓、结构、颜色、材质和设计细节，用来忠实还原素材；不要复制素材图里的人台、人物、脸、背景、文字、姿势或排版，也不要把素材图当成第二个角色。身份和脸始终以第一张身份参考为准。');
    }
  } else if (hasAssetReferences) {
    lines.push('没有角色身份参考；附件是本次选中的素材参考（发型 / 服装 / 鞋履 / 姿势）：只提取对应素材的轮廓、结构、颜色、材质和设计细节，用来忠实还原素材；不要复制素材图里的人台、人物、脸、背景、文字、姿势或排版，也不要把素材图当成角色身份。角色的脸、肤色、身高和体型按下面的文字资料统一。');
  } else {
    lines.push('没有身份参考：根据下面的素材和文字，生成一位原创成年角色；自行统一脸、发型、肤色、身高和体型。');
  }
  lines.push('所有角色均为成年人；服装完整、非暴露、非性化；不要内衣、泳装、裸露或性化姿势。');
  if (character) {
    const profile = [character.name, character.age, character.region, character.height, character.occupation, character.personality]
      .map(value => sclText(value))
      .filter(Boolean);
    if (profile.length) lines.push('角色资料：' + profile.join('；'));
  }
  if (assets.hair) lines.push('发型：' + [assets.hair.desc, assets.hair.prompt].filter(Boolean).join('；'));
  if (assets.outfit) lines.push('服装（含鞋履）：' + [assets.outfit.desc, assets.outfit.prompt].filter(Boolean).join('；'));
  else lines.push('服装：如果没有指定服装，给角色穿一套简洁、日常、非暴露的服装（例如米色针织衫、长裤和便鞋），不要保持运动内衣。');
  if (assets.shoe) lines.push('鞋履替换：用这双鞋替换服装自带的鞋——' + [assets.shoe.desc, assets.shoe.prompt].filter(Boolean).join('；') + '；服装本身保持不变，不要改变服装的款式、颜色和细节。');
  else lines.push('鞋履：如果服装资料自带鞋履，保留它；如果没有服装或鞋履资料，搭配与服装协调的简洁日常鞋；不要赤足，不要只画袜子。');
  if (assets.pose) lines.push('姿势与机位：' + [assets.pose.desc, assets.pose.prompt].filter(Boolean).join('；'));
  else lines.push('姿势与机位：自然站姿或放松的三分之四站姿，全身或七分身可见。');
  if (sclText(notes)) lines.push('其他信息：' + sclText(notes));
  lines.push('场景与光线：默认简洁自然环境、柔和自然光、真实摄影质感；其他信息指定场景或风格时以其为准。');
  lines.push('不要文字、水印、logo、品牌标志、签名、第二个人、重复人物、错误手指或多余肢体。');
  return lines.join('\n');
}

export function buildRenderCodexInstruction(prompt, options = {}) {
  const hasReference = Boolean(options?.hasReference);
  const assetTypes = Array.isArray(options?.assetTypes)
    ? options.assetTypes.filter(type => ['hair', 'outfit', 'shoe', 'pose'].includes(type))
    : [];
  const lines = [
    'You are an image generation worker.',
    'Use the image generation tool exactly once to produce one image.',
    'Do not use shell commands, file editing, browser tools, or any other tool.',
    'Do not ask questions. Do not explain.',
    'After generating the image, reply with only the absolute path of the generated image.',
  ];
  if (hasReference) {
    lines.push('The first attached image is the character identity reference. Preserve the same person: face, bone structure, hair base, skin tone, body shape, and proportions. Do not copy its layout, text, background, clothing, or multiple views.');
  }
  if (assetTypes.length) {
    lines.push('The ' + (hasReference ? 'following' : 'attached') + ' image(s) are selected asset references for: ' + assetTypes.join(', ') + '. Use each asset image only for that asset: silhouette, structure, colors, materials, and design details. Do not copy the mannequin, person, face, background, text, pose, or layout from an asset reference; do not treat any asset reference as a character identity or an additional person.');
  }
  if (!hasReference && !assetTypes.length) {
    lines.push('No reference image is attached. Create an original adult character and unify face, hair, skin tone, height, and body shape from the prompt.');
  }
  lines.push(
    'The character must be an adult, fully clothed, and non-sexualized.',
    '',
    'Image prompt:',
    prompt,
  );
  return lines.join('\n');
}
