import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { simplifyTopicText } from './topic-language.mjs';
import { validateItem } from '../src/worker.js';

export const characterRoleTypes = {
  story_character: '翡翠故事角色（AI虚构）',
  virtual_persona: '账号虚拟人设（AI视觉）'
};

export const characterTemplates = {
  jade: '翡翠出镜版',
  general: '通用人物版'
};

export const characterProfileKeys = [
  'name', 'gender', 'age', 'region', 'height', 'occupation',
  'interests', 'personality', 'outfitStyle', 'voiceNotes', 'jadeFocus', 'extraRequirements'
];

export const characterProfileSchema = {
  type: 'object',
  additionalProperties: false,
  required: characterProfileKeys,
  properties: Object.fromEntries(characterProfileKeys.map(k => [k, { type: 'string' }]))
};

const mimeToExt = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp'
};

const extToMime = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const CHAR_ID_RE = /^char-[a-zA-Z0-9_-]{1,64}$/;
const FILE_NAME_RE = /^[a-zA-Z0-9._-]{1,80}\.(png|jpe?g|webp)$/i;

export function emptyCharacterProfile(overrides = {}) {
  const base = {
    name: '',
    gender: '',
    age: '',
    region: '台湾台北',
    height: '',
    occupation: '',
    interests: '',
    personality: '',
    outfitStyle: '',
    voiceNotes: '',
    jadeFocus: '',
    extraRequirements: ''
  };
  for (const k of characterProfileKeys) {
    if (overrides[k] !== undefined && overrides[k] !== null) {
      base[k] = String(overrides[k]);
    }
  }
  return base;
}

export function mergeEmptyProfileFields(existingProfile = {}, suggestedProfile = {}) {
  const merged = emptyCharacterProfile(existingProfile);
  const filledKeys = [];
  for (const k of characterProfileKeys) {
    const current = String(merged[k] ?? '').trim();
    const candidate = simplifyTopicText(String(suggestedProfile?.[k] ?? '')).trim();
    if (!current && candidate) {
      merged[k] = candidate;
      filledKeys.push(k);
    }
  }
  return { merged, filledKeys };
}

export function safeMediaPath(baseDir, charId, fileName) {
  if (!CHAR_ID_RE.test(String(charId || '')) || !FILE_NAME_RE.test(String(fileName || ''))) {
    throw Error('角色或图片路径无效');
  }
  const rootResolved = path.resolve(baseDir);
  const fullPath = path.resolve(baseDir, charId, fileName);
  if (!fullPath.startsWith(rootResolved + path.sep)) {
    throw Error('图片路径超出允许目录');
  }
  return fullPath;
}

export function extractThreadIdFromJsonl(stdout) {
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.startsWith('{')) continue;
    try {
      const evt = JSON.parse(line);
      if (evt.type === 'thread.started' && typeof evt.thread_id === 'string' && evt.thread_id) {
        return evt.thread_id;
      }
      if (typeof evt.thread_id === 'string' && evt.thread_id) {
        return evt.thread_id;
      }
    } catch {}
  }
  return '';
}

export function findLatestGeneratedImage(codexHome, threadId) {
  if (!threadId || !/^[a-zA-Z0-9_-]{8,80}$/.test(threadId)) return null;
  const dir = path.join(codexHome, 'generated_images', threadId);
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir)
    .filter(f => /\.(png|jpe?g|webp)$/i.test(f))
    .map(f => {
      const full = path.join(dir, f);
      return { full, stat: fs.statSync(full) };
    })
    .filter(x => x.stat.isFile() && x.stat.size > 0)
    .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
  return files[0]?.full || null;
}

export function findCodexExecutable(local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData/Local')) {
  const dir = path.join(local, 'OpenAI/Codex/bin');
  if (!fs.existsSync(dir)) return null;
  return fs.readdirSync(dir)
    .map(d => path.join(dir, d, 'codex.exe'))
    .filter(f => fs.existsSync(f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;
}

export function findDreaminaExecutable() {
  const candidates = [
    process.env.JADE_DREAMINA_CLI,
    path.join(os.homedir(), 'bin/dreamina.exe')
  ];
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    candidates.push(path.join(dir, 'dreamina.exe'), path.join(dir, 'dreamina'));
  }
  return candidates.find(f => f && fs.existsSync(f) && fs.statSync(f).isFile()) || null;
}

export function buildCharacterCodexPrompt(character) {
  const p = emptyCharacterProfile(character.profile);
  const roleLabel = characterRoleTypes[character.roleType] || characterRoleTypes.story_character;
  return [
    '你是「翠作」角色工坊策划助理。请根据附带的参考图（如有）以及用户填写的第一步外貌提示词与已有信息，补全空白的角色设定字段。',
    '要求：',
    '1. 所有字段统一输出简体中文，不要留英文长段或繁体字。',
    '2. 已经填写（非空）的字段请原样保留（或保持一致），只为当前空白字段提供合理、自然、贴合翡翠短视频故事/虚拟人设的值；尤其姓名若为空，请按目标地区习惯起一个真实自然、不浮夸的名字（禁止使用真实经营者或现有员工姓名，如小雪、文强）。',
    '3. 若是 AI 虚构故事角色，extraRequirements 请简短补充便于跨镜头维持一致性的视觉锚点（发型、服装配色、手腕/颈部佩戴留白、不加品牌Logo）以及“AI虚构角色／情景演绎”提示。',
    `角色定位：${roleLabel}`,
    `第一步外貌与风格提示词：${character.step1Prompt || '（尚未填写，请优先依据参考图观察）'}`,
    `当前已填字段（非空项请尊重并保留）：${JSON.stringify(p)}`,
    '仅返回一个符合 JSON Schema 的完整 JSON 对象。'
  ].join('\n');
}

export function buildCharacterCardPrompt(character) {
  const p = emptyCharacterProfile(character.profile);
  const tpl = character.template === 'general' ? 'general' : 'jade';
  const name = p.name || character.name || '未命名角色';
  const headerMeta = [
    p.age ? `AGE ${p.age}` : '',
    p.region ? `REGION ${p.region}` : '',
    p.height ? `HEIGHT ${p.height}${/cm$/i.test(p.height) ? '' : ' cm'}` : '',
    p.occupation ? `OCCUPATION ${p.occupation}` : '',
    p.interests ? `INTERESTS ${p.interests}` : ''
  ].filter(Boolean).join(' · ') || 'INITIAL CHARACTER CARD';

  const detailsSection = tpl === 'jade'
    ? [
        '4. DETAILS (right-middle panel): 4–6 clean macro inset boxes tailored for jade jewelry storytelling:',
        '   - EYE & NATURAL MAKEUP (clean realistic brow, eye & skin tone)',
        '   - NECK & COLLARBONE (clean unobstructed neckline/collarbone area suitable for wearing jade pendants or peace buckles)',
        '   - HANDS & WRISTS (natural hands and bare/clean wrists ready to wear jade bangles or hold jade pieces cleanly)',
        '   - OUTFIT FRONT & FABRIC TEXTURE (everyday breathable cotton/linen or minimalist studio attire in subtle muted tones matching the profile)',
        '   - SKIN TEXTURE & NATURAL LIGHT RENDER'
      ].join('\n')
    : [
        '4. DETAILS (right-middle panel): clean macro inset boxes showing:',
        '   - EYE, NECK & COLLARBONE, FRONT ATTIRE, SIDE SEAM / FIT, HANDS, FEET / SHOES, SKIN TEXTURE'
      ].join('\n');

  const expressionsList = tpl === 'jade'
    ? 'Calm (平静), Curious (好奇), Hesitant/Concerned (犹豫), Surprised (惊喜), Determined (坚定), Warm/Relaxed (温暖放松)'
    : 'Calm (平静), Curious (好奇), Nervous (紧张), Surprised (惊讶), Determined (坚定), Relaxed (放松)';

  return [
    character.referenceImage
      ? 'Use the attached reference image as the strict facial, hair, and body-proportion identity anchor. Keep the exact same person across every panel.'
      : 'Design a realistic, consistent character sheet from scratch based on the profile below, keeping the exact same person across every panel.',
    `Create a clean, ultra-sharp horizontal 16:9 multi-panel character reference sheet ("CUIZUO CHARACTER LAB · INITIAL CHARACTER CARD") on a warm soft light-beige paper studio backdrop with thin ink-dark borders and crisp editorial typography.`,
    `Top banner: left "CUIZUO CHARACTER LAB", center "${name} / INITIAL CHARACTER CARD", right "${headerMeta}".`,
    'Panels layout:',
    `1. Left tall panel: Full-body standing hero portrait with a subtle vertical height ruler (${p.height || '165'} cm) and neutral studio stance.`,
    '2. Center-top "FULL BODY VIEWS": Three aligned full-body turnaround views (Front, Side Profile, Back) in clean form-fitting or consistent everyday studio attire.',
    `3. Center-bottom "BODY PROPORTIONS": Clean anatomical/proportion line diagram with shoulder/chest/waist/hip/leg guide annotations and outfit silhouette (${p.outfitStyle || '简约日常棉麻素色着装，方便展示翡翠饰品'}).`,
    '4. Top-right "HEAD VIEWS": Three close-up head & shoulder angles (Front, 3/4 Turn, Side Profile) keeping exact hairstyle, ear, jawline and facial proportions.',
    detailsSection,
    `5. Bottom-right "EXPRESSIONS (6)": Six aligned square portrait tiles showing consistent face in 6 emotions with Chinese labels: ${expressionsList}.`,
    'Bottom footer strip: "SAME PERSON / SAME BODY / FICTIONAL AI CHARACTER SHEET".',
    `Character Profile Details: Name=${name}; Gender=${p.gender || '未指定'}; Age=${p.age || '成年'}; Region=${p.region || '亚洲华人市场'}; Occupation=${p.occupation || '待定'}; Personality=${p.personality || '温和真实'}; Outfit=${p.outfitStyle || '素雅日常穿搭'}; Jade Focus=${p.jadeFocus || '日常佩戴翡翠吊坠或手镯'}.`,
    character.step1Prompt ? `Appearance / Style Prompt: ${character.step1Prompt}` : '',
    p.extraRequirements ? `Extra Requirements: ${p.extraRequirements}` : '',
    'Strict constraints: realistic natural photography / studio character sheet look, no brand logos, no watermarks, no deformed hands or extra fingers, sharp readable labels, purely fictional AI character reference.'
  ].filter(Boolean).join('\n');
}

export async function runCodexProfileCompletion(prompt, imagePath, runDir) {
  const exe = findCodexExecutable();
  if (!exe) throw Error('未检测到本地 Codex 程序，请安装并登录后重试');
  fs.mkdirSync(runDir, { recursive: true });
  const schemaFile = path.join(runDir, 'profile-schema.json');
  const answerFile = path.join(runDir, 'profile-answer.json');
  fs.writeFileSync(schemaFile, JSON.stringify(characterProfileSchema));
  const args = [
    'exec',
    '--ignore-user-config',
    '--ephemeral',
    '--skip-git-repo-check',
    '--sandbox', 'read-only',
    '--disable', 'shell_tool',
    '--disable', 'apps',
    '--disable', 'image_generation',
    '-c', 'web_search="disabled"',
    '-c', 'project_doc_max_bytes=0',
    '--output-schema', schemaFile,
    '--output-last-message', answerFile,
    '--color', 'never',
    '--json'
  ];
  if (imagePath && fs.existsSync(imagePath)) {
    args.push('-i', imagePath);
  }
  args.push('-');
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd: runDir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(Error('Codex 补全超时，已保留原字段'));
    }, 180000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', b => { if (stdout.length < 300000) stdout += b; });
    child.stderr.on('data', b => { if (stderr.length < 20000) stderr += b; });
    child.on('error', () => { clearTimeout(timer); reject(Error('无法启动本地 Codex')); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) {
        const combined = stderr + '\n' + stdout;
        if (/login|auth|credential/i.test(combined)) return reject(Error('Codex 登录不可用，请先在 Codex 登录'));
        if (/usage|rate.limit|quota/i.test(combined)) return reject(Error('Codex 额度或请求频率受限，请稍后重试'));
        return reject(Error('Codex 补全未完成，原字段已保留'));
      }
      try {
        if (!fs.existsSync(answerFile)) throw Error();
        resolve(JSON.parse(fs.readFileSync(answerFile, 'utf8')));
      } catch {
        reject(Error('Codex 未返回有效角色字段 JSON'));
      }
    });
    child.stdin.end(prompt);
  });
}

export async function runCodexCardImage(prompt, imagePath, runDir) {
  const exe = findCodexExecutable();
  if (!exe) throw Error('未检测到本地 Codex 程序，请安装并登录后重试');
  fs.mkdirSync(runDir, { recursive: true });
  const answerFile = path.join(runDir, 'card-last-message.txt');
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const args = [
    'exec',
    '--ignore-user-config',
    '--ephemeral',
    '--skip-git-repo-check',
    '--sandbox', 'read-only',
    '--disable', 'shell_tool',
    '--disable', 'apps',
    '--enable', 'image_generation',
    '-c', 'web_search="disabled"',
    '-c', 'project_doc_max_bytes=0',
    '--color', 'never',
    '--json',
    '-o', answerFile
  ];
  if (imagePath && fs.existsSync(imagePath)) {
    args.push('-i', imagePath);
  }
  args.push('-');
  const fullPrompt = `$imagegen Use image_generation to generate and return the character sheet image following every specification below:\n\n${prompt}`;
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd: runDir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(Error('Codex 角色卡生成超时（超过 5 分钟），原有角色卡已保留'));
    }, 300000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', b => { if (stdout.length < 500000) stdout += b; });
    child.stderr.on('data', b => { if (stderr.length < 20000) stderr += b; });
    child.on('error', () => { clearTimeout(timer); reject(Error('无法启动本地 Codex')); });
    child.on('close', code => {
      clearTimeout(timer);
      const combined = stderr + '\n' + stdout;
      if (code !== 0) {
        if (/login|auth|credential/i.test(combined)) return reject(Error('Codex 登录不可用，请先重新登录 ChatGPT'));
        if (/usage|rate.limit|quota|limit/i.test(combined)) return reject(Error('Codex 生图额度或频率受限，可稍后重试或切换即梦 CLI / 手动回填'));
        return reject(Error('Codex 生成角色卡失败，原内容保留'));
      }
      const threadId = extractThreadIdFromJsonl(stdout);
      const imgPath = findLatestGeneratedImage(codexHome, threadId);
      if (!imgPath) {
        return reject(Error('Codex 已结束但未找到生成的图片文件，请改用即梦 CLI 或手动回填'));
      }
      resolve({ imagePath: imgPath, threadId, message: fs.existsSync(answerFile) ? fs.readFileSync(answerFile, 'utf8') : '' });
    });
    child.stdin.end(fullPrompt);
  });
}

async function execCliJson(exe, args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(Error('即梦 CLI 执行超时')); }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', b => { if (stdout.length < 300000) stdout += b; });
    child.stderr.on('data', b => { if (stderr.length < 20000) stderr += b; });
    child.on('error', () => { clearTimeout(timer); reject(Error('无法启动 dreamina CLI')); });
    child.on('close', code => {
      clearTimeout(timer);
      const text = (stdout || stderr).trim();
      if (code !== 0) {
        if (/login|auth|unauthorized/i.test(text)) return reject(Error('即梦 CLI 未登录，请先在终端运行 dreamina login'));
        if (/credit|balance|quota/i.test(text)) return reject(Error('即梦账号积分不足，请检查积分余额'));
        return reject(Error('即梦 CLI 执行失败：' + text.slice(0, 180)));
      }
      resolve({ stdout, stderr });
    });
  });
}

export async function runDreaminaCardImage(prompt, imagePath, runDir) {
  const exe = findDreaminaExecutable();
  if (!exe) throw Error('未检测到本机 dreamina.exe');
  fs.mkdirSync(runDir, { recursive: true });
  const args = imagePath && fs.existsSync(imagePath)
    ? ['image2image', '--images', imagePath, '--prompt', prompt.slice(0, 2000), '--ratio=16:9', '--resolution_type=2k', '--poll=60']
    : ['text2image', '--prompt', prompt.slice(0, 2000), '--ratio=16:9', '--resolution_type=2k', '--poll=60'];
  const { stdout } = await execCliJson(exe, args, 180000);
  const submitMatch = stdout.match(/"?submit_id"?\s*[:=]\s*"?([a-zA-Z0-9_-]{8,80})"?/i)
    || stdout.match(/\b([0-9a-f]{8}-[0-9a-f-]{12,})\b/i);
  const submitId = submitMatch?.[1];
  const dlDir = path.join(runDir, 'dreamina-out');
  fs.mkdirSync(dlDir, { recursive: true });
  if (submitId) {
    for (let i = 0; i < 40; i++) {
      await execCliJson(exe, ['query_result', '--submit_id=' + submitId, '--download_dir', dlDir], 60000);
      const downloaded = fs.readdirSync(dlDir).filter(f => /\.(png|jpe?g|webp)$/i.test(f));
      if (downloaded.length) {
        return { imagePath: path.join(dlDir, downloaded[0]), message: '即梦生成完成' };
      }
      await new Promise(r => setTimeout(r, 3000));
    }
    throw Error('即梦任务等待超时，请稍后使用即梦查看并手动上传');
  }
  throw Error('即梦 CLI 未返回有效任务 ID，请先确认已登录即梦 CLI');
}

export function createCharacterLabService(dir, readWorkspace, writeWorkspace, deps = {}) {
  const rootDir = path.join(dir, 'characters');
  const indexFile = path.join(rootDir, 'index.json');
  const jobDir = path.join(rootDir, 'jobs');
  fs.mkdirSync(jobDir, { recursive: true });

  const codexCompleter = deps.codexCompleter || runCodexProfileCompletion;
  const cardGenerators = {
    codex: deps.codexCardRunner || runCodexCardImage,
    dreamina: deps.dreaminaCardRunner || runDreaminaCardImage
  };
  const activeJobs = new Map();

  function readIndex() {
    if (!fs.existsSync(indexFile)) return { characters: [] };
    try {
      const parsed = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
      return { characters: Array.isArray(parsed.characters) ? parsed.characters : [] };
    } catch {
      return { characters: [] };
    }
  }

  function writeIndex(data) {
    fs.mkdirSync(rootDir, { recursive: true });
    const tmp = indexFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ characters: data.characters }, null, 2));
    fs.renameSync(tmp, indexFile);
  }

  function saveJob(job) {
    fs.mkdirSync(jobDir, { recursive: true });
    const target = path.join(jobDir, job.id + '.json');
    const tmp = target + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(job, null, 2));
    fs.renameSync(tmp, target);
  }

  function readJob(jobId) {
    if (!/^[\w-]+$/.test(String(jobId || ''))) throw Error('角色卡任务编号无效');
    const target = path.join(jobDir, jobId + '.json');
    if (!fs.existsSync(target)) throw Error('生成任务不存在');
    const job = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (job.status === 'running' && !activeJobs.has(job.characterId)) {
      job.status = 'interrupted';
      job.error = '服务重启，本次生成任务已中断；已有资料与历史版本已保留';
      saveJob(job);
    }
    return job;
  }

  function findCharacter(id) {
    if (!CHAR_ID_RE.test(String(id || ''))) throw Error('角色编号无效');
    const index = readIndex();
    const character = index.characters.find(c => c.id === id);
    if (!character) throw Error('角色不存在');
    return { index, character };
  }

  function normalizeImageInput({ filename, mimeType, dataBase64 }) {
    const cleanMime = String(mimeType || '').toLowerCase().split(';')[0].trim();
    const ext = mimeToExt[cleanMime];
    if (!ext) throw Error('仅支持 PNG、JPG、WebP 图片格式');
    const b64 = String(dataBase64 || '').replace(/^data:[^;]+;base64,/i, '').trim();
    if (!b64) throw Error('图片内容为空');
    const buffer = Buffer.from(b64, 'base64');
    if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) {
      throw Error('图片大小需在 1B 至 12MB 之间');
    }
    return { buffer, ext, mimeType: cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime, originalName: String(filename || ('image.' + ext)) };
  }

  function engines() {
    const codexAvailable = typeof deps.codexAvailable === 'boolean' ? deps.codexAvailable : !!findCodexExecutable();
    const dreaminaAvailable = typeof deps.dreaminaAvailable === 'boolean' ? deps.dreaminaAvailable : !!findDreaminaExecutable();
    return [
      { id: 'codex', label: '本地 Codex（免费订阅生图）', available: codexAvailable, status: codexAvailable ? '已安装 · 复用现有 ChatGPT 登录，零额外 API 费' : '未检测到本地 codex.exe' },
      { id: 'dreamina', label: '本机即梦 CLI（dreamina）', available: dreaminaAvailable, status: dreaminaAvailable ? '已安装 · 调用本机即梦 CLI（消耗即梦积分）' : '未检测到 dreamina.exe' },
      { id: 'manual', label: '网页手动生成与回填', available: true, status: '复制角色卡提示词至网页生成，再上传高清图入库' }
    ];
  }

  return {
    engines,
    list() {
      return readIndex().characters.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    },
    get(id) {
      const { character } = findCharacter(id);
      const jobs = fs.readdirSync(jobDir)
        .filter(f => f.endsWith('.json'))
        .map(f => readJob(f.slice(0, -5)))
        .filter(j => j.characterId === id)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      return {
        character,
        latestJob: jobs[0] || null,
        cardPrompt: buildCharacterCardPrompt(character)
      };
    },
    create(input = {}) {
      const now = new Date().toISOString();
      const id = 'char-' + randomUUID();
      const profile = emptyCharacterProfile(input.profile || {});
      const roleType = Object.hasOwn(characterRoleTypes, input.roleType) ? input.roleType : 'story_character';
      const template = Object.hasOwn(characterTemplates, input.template) ? input.template : 'jade';
      const name = simplifyTopicText(String(input.name || profile.name || '未命名角色')).trim() || '未命名角色';
      if (!profile.name && input.name) profile.name = name;
      const character = {
        id,
        name,
        roleType,
        template,
        step1Prompt: simplifyTopicText(String(input.step1Prompt || '')),
        profile,
        referenceImage: null,
        cards: [],
        activeCardId: '',
        linkedReferenceId: '',
        createdAt: now,
        updatedAt: now
      };
      const index = readIndex();
      index.characters.unshift(character);
      writeIndex(index);
      fs.mkdirSync(path.join(rootDir, id), { recursive: true });
      return character;
    },
    update(id, patch = {}) {
      const { index, character } = findCharacter(id);
      if (Object.hasOwn(characterRoleTypes, patch.roleType)) character.roleType = patch.roleType;
      if (Object.hasOwn(characterTemplates, patch.template)) character.template = patch.template;
      if (patch.step1Prompt !== undefined) character.step1Prompt = simplifyTopicText(String(patch.step1Prompt));
      if (patch.profile && typeof patch.profile === 'object') {
        const nextProfile = emptyCharacterProfile(character.profile);
        for (const k of characterProfileKeys) {
          if (patch.profile[k] !== undefined) nextProfile[k] = simplifyTopicText(String(patch.profile[k]));
        }
        character.profile = nextProfile;
      }
      if (patch.name !== undefined) {
        character.name = simplifyTopicText(String(patch.name)).trim() || character.profile.name || '未命名角色';
      } else if (character.profile.name) {
        character.name = character.profile.name;
      }
      if (patch.activeCardId && character.cards.some(c => c.id === patch.activeCardId)) {
        character.activeCardId = patch.activeCardId;
      }
      character.updatedAt = new Date().toISOString();
      writeIndex(index);
      return { character, cardPrompt: buildCharacterCardPrompt(character) };
    },
    remove(id) {
      const { index } = findCharacter(id);
      index.characters = index.characters.filter(c => c.id !== id);
      writeIndex(index);
      const charDir = path.resolve(rootDir, id);
      if (charDir.startsWith(path.resolve(rootDir) + path.sep) && fs.existsSync(charDir)) {
        fs.rmSync(charDir, { recursive: true, force: true });
      }
      return { ok: true, id };
    },
    uploadReference(id, payload) {
      const { index, character } = findCharacter(id);
      const { buffer, ext, mimeType } = normalizeImageInput(payload);
      const fileName = `ref-${Date.now()}.${ext}`;
      const target = safeMediaPath(rootDir, id, fileName);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buffer);
      if (character.referenceImage?.file && character.referenceImage.file !== fileName) {
        try {
          const oldPath = safeMediaPath(rootDir, id, character.referenceImage.file);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch {}
      }
      character.referenceImage = { file: fileName, mimeType, source: 'upload', updatedAt: new Date().toISOString() };
      character.updatedAt = new Date().toISOString();
      writeIndex(index);
      return { character, cardPrompt: buildCharacterCardPrompt(character) };
    },
    uploadCard(id, payload = {}) {
      const { index, character } = findCharacter(id);
      const { buffer, ext } = normalizeImageInput(payload);
      const version = (character.cards.reduce((m, c) => Math.max(m, Number(c.version) || 0), 0)) + 1;
      const fileName = `card-v${version}.${ext}`;
      const target = safeMediaPath(rootDir, id, fileName);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buffer);
      const card = {
        id: 'card-' + randomUUID(),
        version,
        file: fileName,
        engine: payload.engine || 'manual',
        template: Object.hasOwn(characterTemplates, payload.template) ? payload.template : character.template,
        prompt: buildCharacterCardPrompt(character),
        createdAt: new Date().toISOString()
      };
      character.cards.unshift(card);
      character.activeCardId = card.id;
      character.updatedAt = card.createdAt;
      writeIndex(index);
      return { character, card };
    },
    async completeProfile(id) {
      const { character } = findCharacter(id);
      const refPath = character.referenceImage?.file ? safeMediaPath(rootDir, id, character.referenceImage.file) : null;
      const runDir = path.join(jobDir, 'codex-profile-' + randomUUID());
      const suggestion = await codexCompleter(buildCharacterCodexPrompt(character), refPath, runDir);
      const fresh = findCharacter(id);
      const { merged, filledKeys } = mergeEmptyProfileFields(fresh.character.profile, suggestion);
      fresh.character.profile = merged;
      if (merged.name) fresh.character.name = merged.name;
      fresh.character.updatedAt = new Date().toISOString();
      writeIndex(fresh.index);
      return { character: fresh.character, filledKeys, cardPrompt: buildCharacterCardPrompt(fresh.character) };
    },
    startCardGeneration(id, options = {}) {
      if (activeJobs.has(id)) return readJob(activeJobs.get(id));
      const { index, character } = findCharacter(id);
      const engine = ['codex', 'dreamina'].includes(options.engine) ? options.engine : 'codex';
      if (Object.hasOwn(characterTemplates, options.template)) {
        character.template = options.template;
        character.updatedAt = new Date().toISOString();
        writeIndex(index);
      }
      const prompt = buildCharacterCardPrompt(character);
      const refPath = character.referenceImage?.file ? safeMediaPath(rootDir, id, character.referenceImage.file) : null;
      const job = {
        id: 'cjob-' + randomUUID(),
        characterId: id,
        engine,
        template: character.template,
        status: 'running',
        prompt,
        createdAt: new Date().toISOString(),
        error: null,
        cardId: null
      };
      activeJobs.set(id, job.id);
      saveJob(job);
      const runner = cardGenerators[engine];
      const runDir = path.join(jobDir, job.id + '-run');
      void (async () => {
        try {
          const result = await runner(prompt, refPath, runDir);
          if (!result?.imagePath || !fs.existsSync(result.imagePath)) {
            throw Error('生图完成但未返回有效图片路径');
          }
          const ext = (path.extname(result.imagePath).slice(1) || 'png').toLowerCase().replace('jpeg', 'jpg');
          const fresh = findCharacter(id);
          const version = (fresh.character.cards.reduce((m, c) => Math.max(m, Number(c.version) || 0), 0)) + 1;
          const fileName = `card-v${version}.${ext}`;
          const destPath = safeMediaPath(rootDir, id, fileName);
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.copyFileSync(result.imagePath, destPath);
          const card = {
            id: 'card-' + randomUUID(),
            version,
            file: fileName,
            engine,
            template: job.template,
            prompt,
            threadId: result.threadId || null,
            createdAt: new Date().toISOString()
          };
          fresh.character.cards.unshift(card);
          fresh.character.activeCardId = card.id;
          fresh.character.updatedAt = card.createdAt;
          writeIndex(fresh.index);
          job.status = 'ready';
          job.cardId = card.id;
          job.completedAt = card.createdAt;
        } catch (err) {
          job.status = 'failed';
          job.error = err.message || '角色卡生成未完成';
        } finally {
          activeJobs.delete(id);
          saveJob(job);
        }
      })();
      return job;
    },
    getJob(jobId) {
      return readJob(jobId);
    },
    syncToWorkspaceReference(id) {
      const { index, character } = findCharacter(id);
      const activeCard = character.cards.find(c => c.id === character.activeCardId) || character.cards[0];
      if (!activeCard) throw Error('请先生成或上传至少一张角色卡后再入库素材');
      const state = readWorkspace();
      const mediaUrl = `/api/characters/${character.id}/media/${activeCard.file}`;
      const diskPath = safeMediaPath(rootDir, character.id, activeCard.file);
      const p = character.profile;
      const summaryLines = [
        `定位：${characterRoleTypes[character.roleType] || characterRoleTypes.story_character}（虚构故事／情景演绎）`,
        [p.gender, p.age ? p.age + '岁' : '', p.region, p.height ? p.height + 'cm' : '', p.occupation].filter(Boolean).join(' · '),
        p.personality ? `性格：${p.personality}` : '',
        p.outfitStyle ? `日常着装：${p.outfitStyle}` : '',
        p.jadeFocus ? `翡翠搭配：${p.jadeFocus}` : '',
        p.voiceNotes ? `声音备注：${p.voiceNotes}` : '',
        p.extraRequirements ? `一致性要点：${p.extraRequirements}` : '',
        `本地角色卡原图：${diskPath}`
      ].filter(Boolean).join('\n');

      const now = Date.now();
      let refItem = character.linkedReferenceId ? state.items.find(r => r.id === character.linkedReferenceId && r.kind === 'reference') : null;
      if (refItem) {
        refItem.payload = {
          ...refItem.payload,
          title: `角色卡：${character.name}`,
          type: '人物 / 声音',
          status: '可用',
          location: mediaUrl,
          source: '角色工坊（AI虚构故事角色／情景演绎）',
          project: '角色工坊 · ' + (characterTemplates[activeCard.template] || '翡翠出镜版'),
          storyVerified: false,
          notes: summaryLines,
          archived: false
        };
        refItem.updated = Math.max(now, (refItem.updated || 0) + 1);
      } else {
        refItem = {
          id: 'ref-char-' + character.id.slice(5),
          kind: 'reference',
          day: '',
          updated: now,
          payload: {
            title: `角色卡：${character.name}`,
            type: '人物 / 声音',
            status: '可用',
            location: mediaUrl,
            source: '角色工坊（AI虚构故事角色／情景演绎）',
            project: '角色工坊 · ' + (characterTemplates[activeCard.template] || '翡翠出镜版'),
            storyVerified: false,
            notes: summaryLines
          }
        };
        state.items.push(refItem);
      }
      validateItem(refItem);
      writeWorkspace(state);
      character.linkedReferenceId = refItem.id;
      character.updatedAt = new Date().toISOString();
      writeIndex(index);
      return { character, reference: refItem };
    },
    readMedia(id, fileName) {
      const fullPath = safeMediaPath(rootDir, id, fileName);
      if (!fs.existsSync(fullPath)) throw Error('图片不存在');
      const ext = path.extname(fullPath).toLowerCase();
      return {
        buffer: fs.readFileSync(fullPath),
        contentType: extToMime[ext] || 'application/octet-stream'
      };
    },
    characterPromptFacts(ids = []) {
      const set = new Set(Array.isArray(ids) ? ids : []);
      if (!set.size) return [];
      return readIndex().characters
        .filter(c => set.has(c.id))
        .map(c => ({
          id: c.id,
          name: c.name,
          roleType: c.roleType,
          template: c.template,
          fictionalOnly: true,
          profile: c.profile,
          hasCardImage: c.cards.length > 0
        }));
    }
  };
}
