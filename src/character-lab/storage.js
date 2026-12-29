import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ASSET_FIELD_DEFS,
  ASSET_TYPES,
  CARD_TEMPLATES,
  blankProfile,
  profileFromTemplate,
} from './prompts.js';
import { expandHome, formatBytes } from './settings.js';

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
export const MAX_REFERENCE_PROMPT = 2000;
export const MAX_REFERENCE_IMAGES = 6;
export const ASSET_TYPE_KEYS = ASSET_TYPES.map(item => item.key);
export const ASSET_TYPE_SET = new Set(ASSET_TYPE_KEYS);

export const IMAGE_FORMATS = [
  { ext: '.png', mime: 'image/png' },
  { ext: '.jpg', mime: 'image/jpeg' },
  { ext: '.webp', mime: 'image/webp' },
];

const ASSET_README = `# Character Asset Library

由翠作 · 角色工坊生成的角色素材库。发型、服装、鞋履、姿势各一份索引，图片按类型存放。

## 目录

~~~
index.json         汇总
hair/index.json    发型索引
hair/images/       发型图
hair/thumbs/       发型缩略图
outfit/index.json  服装索引
outfit/images/     服装图
outfit/thumbs/     服装缩略图
shoe/index.json    鞋履索引
shoe/images/       鞋履图
shoe/thumbs/       鞋履缩略图
pose/index.json    姿势索引
pose/images/       姿势图
pose/thumbs/       姿势缩略图
_sources/          参考图来源（不参与展示）
~~~

- image、thumb 和 source.image / source.images 都相对于本目录
- 其他项目直接读 index.json，按 fields 或 prompt 使用
- 图片是白底素材图：服装为隐形人台，发型为无面人台头，姿势为灰色关节人偶
- 只保留可见特征，不含原图人物身份、背景和文字
`;

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function sniffImage(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return IMAGE_FORMATS[0];
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return IMAGE_FORMATS[1];
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return IMAGE_FORMATS[2];
  return null;
}

export function pngSize(bytes) {
  if (bytes && bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  return { width: 0, height: 0 };
}

export function mimeFor(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

export function extForMime(mime) {
  if (mime === 'image/jpeg') return '.jpg';
  if (mime === 'image/webp') return '.webp';
  return '.png';
}

export function isInside(root, file) {
  const relative = path.relative(path.resolve(root), path.resolve(file));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function resolveInside(root, relative) {
  if (typeof relative !== 'string' || !relative) return null;
  const target = path.resolve(root, relative);
  return isInside(root, target) ? target : null;
}

export async function writeAtomic(target, data) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = target + '.tmp-' + randomUUID();
  await fs.writeFile(temp, data);
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await fs.rename(temp, target);
        return;
      } catch (err) {
        if ((err?.code === 'EPERM' || err?.code === 'EBUSY') && attempt < 3) {
          await new Promise(r => setTimeout(r, 25 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    await fs.unlink(temp).catch(() => {});
    throw err;
  }
}

function text(value, limit = 2000) {
  return typeof value === 'string' ? value.slice(0, limit) : '';
}

export function readString(value, limit = 2000) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

export function readStringArray(value, limit = 24, length = 120) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const result = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const itemText = item.trim().slice(0, length);
    if (!itemText || seen.has(itemText)) continue;
    seen.add(itemText);
    result.push(itemText);
    if (result.length >= limit) break;
  }
  return result;
}

export function normalizeProfile(value) {
  const profile = blankProfile();
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of Object.keys(profile)) profile[key] = text(value[key]).trim();
  }
  return profile;
}

export function newCharacterId() {
  return 'char_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

export function normalizeCharacterCard(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.imageId !== 'string' || !ID_PATTERN.test(raw.imageId)) return null;
  return {
    imageId: raw.imageId,
    prompt: text(raw.prompt, 8000),
    template: CARD_TEMPLATES.some(item => item.key === raw.template) ? raw.template : 'classic',
    width: Number.isFinite(raw.width) ? raw.width : 0,
    height: Number.isFinite(raw.height) ? raw.height : 0,
    createdAt: text(raw.createdAt, 40) || new Date().toISOString(),
  };
}

export function readReferenceImageIds(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const ids = [];
  const push = id => {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) return;
    if (ids.includes(id) || ids.length >= MAX_REFERENCE_IMAGES) return;
    ids.push(id);
  };
  if (Array.isArray(raw.referenceImageIds)) {
    for (const id of raw.referenceImageIds) push(id);
  }
  push(raw.referenceImageId);
  return ids;
}

export function normalizeCharacter(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const referenceImageIds = readReferenceImageIds(raw);
  const referenceImageId = referenceImageIds[0] || null;
  const referenceSource = ['upload', 'generated', 'path'].includes(raw.referenceSource)
    ? raw.referenceSource
    : (referenceImageId ? 'upload' : null);
  return {
    schemaVersion: 3,
    id: typeof raw.id === 'string' && ID_PATTERN.test(raw.id) ? raw.id : newCharacterId(),
    profile: normalizeProfile(raw.profile),
    notes: text(raw.notes, 4000).trim(),
    referenceImageId,
    referenceImageIds,
    referenceSource,
    referencePrompt: text(raw.referencePrompt, MAX_REFERENCE_PROMPT).trim(),
    card: normalizeCharacterCard(raw.card),
    createdAt: text(raw.createdAt, 40) || new Date().toISOString(),
    updatedAt: text(raw.updatedAt, 40) || new Date().toISOString(),
  };
}

export function normalizeRender(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.imageId !== 'string' || !ID_PATTERN.test(raw.imageId)) return null;
  return {
    id: typeof raw.id === 'string' && ID_PATTERN.test(raw.id)
      ? raw.id
      : 'render_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
    imageId: raw.imageId,
    origin: raw.origin === 'uploaded' ? 'uploaded' : 'generated',
    title: text(raw.title, 120).trim(),
    originalFileName: text(raw.originalFileName, 200).trim(),
    prompt: text(raw.prompt, 8000),
    characterId: typeof raw.characterId === 'string' && ID_PATTERN.test(raw.characterId) ? raw.characterId : null,
    characterName: text(raw.characterName, 120).trim(),
    sourceType: ['character', 'upload', 'none'].includes(raw.sourceType) ? raw.sourceType : 'none',
    referenceImageId: typeof raw.referenceImageId === 'string' && ID_PATTERN.test(raw.referenceImageId)
      ? raw.referenceImageId
      : null,
    assetIds: readStringArray(raw.assetIds, 10, 100),
    assetLabels: readStringArray(raw.assetLabels, 10, 80),
    notes: text(raw.notes, 2000).trim(),
    width: Number.isFinite(raw.width) ? raw.width : 0,
    height: Number.isFinite(raw.height) ? raw.height : 0,
    createdAt: text(raw.createdAt, 40) || new Date().toISOString(),
  };
}

function blankStoreV2() {
  return {
    schemaVersion: 2,
    draft: { profile: blankProfile(), notes: '', referenceImageId: null },
    cards: [],
  };
}

export function blankStore() {
  return {
    schemaVersion: 3,
    characters: [],
    renders: [],
  };
}

export function normalizeStore(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw httpError(400, 'library must be an object');
  if (value.schemaVersion !== 3) throw httpError(400, 'unsupported library schemaVersion');
  if (!Array.isArray(value.characters)) throw httpError(400, 'characters must be an array');
  const characters = [];
  const seen = new Set();
  for (const raw of value.characters) {
    const character = normalizeCharacter(raw);
    if (character && !seen.has(character.id)) {
      seen.add(character.id);
      characters.push(character);
    }
  }
  const renders = [];
  const seenRenders = new Set();
  for (const raw of Array.isArray(value.renders) ? value.renders : []) {
    const render = normalizeRender(raw);
    if (render && !seenRenders.has(render.id)) {
      seenRenders.add(render.id);
      renders.push(render);
    }
  }
  return {
    schemaVersion: 3,
    characters,
    renders,
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeAssetType(type, raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const fields = {};
  for (const def of ASSET_FIELD_DEFS[type] || []) {
    fields[def.key] = def.multi
      ? readStringArray(source.fields?.[def.key], 40, 200)
      : readString(source.fields?.[def.key], 800);
  }
  return {
    name: readString(source.name, 80),
    nameEn: readString(source.nameEn, 120),
    desc: readString(source.desc, 2000),
    prompt: readString(source.prompt, 1200),
    tags: readStringArray(source.tags, 20, 40),
    fields,
  };
}

export function normalizeAssetAnalysis(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw httpError(502, '解析结果格式不正确');
  const result = { summary: readString(raw.summary, 1000) };
  for (const type of ASSET_TYPE_KEYS) {
    const value = raw[type];
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw httpError(502, '解析结果缺少 ' + type);
    result[type] = normalizeAssetType(type, value);
  }
  return result;
}

export function migrateV1(value) {
  const characters = Array.isArray(value.characters) ? value.characters : [];
  const sorted = [...characters].sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  const cards = [];
  const seen = new Set();
  let draft = { profile: blankProfile(), notes: '', referenceImageId: null };
  let picked = false;

  for (const character of sorted) {
    let profile = blankProfile();
    try {
      profile = profileFromTemplate(character?.template);
    } catch {
      // Keep the blank profile when an old template cannot be read.
    }
    for (const asset of Array.isArray(character?.images) ? character.images : []) {
      if (!asset || asset.role !== 'card') continue;
      if (typeof asset.id !== 'string' || !ID_PATTERN.test(asset.id) || seen.has(asset.id)) continue;
      seen.add(asset.id);
      cards.push({
        id: 'card_' + asset.id,
        imageId: asset.id,
        prompt: text(asset.prompt, 8000),
        profile,
        referenceImageId: null,
        width: Number.isFinite(asset.width) ? asset.width : 0,
        height: Number.isFinite(asset.height) ? asset.height : 0,
        createdAt: text(asset.createdAt, 40) || text(character?.createdAt, 40) || new Date().toISOString(),
      });
    }
    if (!picked) {
      draft = {
        profile,
        notes: text(character?.imageRequirements, 4000),
        referenceImageId: null,
      };
      picked = true;
    }
  }

  return { ...blankStoreV2(), draft, cards, migrated: true };
}

export function createCharacterLabStorage(settings) {
  const dir = settings.libraryDir;
  const imagesDir = () => path.join(dir, 'images');
  const libraryFile = () => path.join(dir, 'library.json');
  const imageFile = (id, ext) => path.join(imagesDir(), id + ext);

  const assetsRoot = () => path.join(dir, 'library');
  const assetTypeDir = type => path.join(assetsRoot(), type);
  const assetIndexFile = type => path.join(assetTypeDir(type), 'index.json');
  const assetImagesDir = type => path.join(assetTypeDir(type), 'images');
  const assetThumbsDir = type => path.join(assetTypeDir(type), 'thumbs');
  const assetSourcesDir = () => path.join(assetsRoot(), '_sources');
  const assetSourceFile = (id, ext) => path.join(assetSourcesDir(), id + ext);

  async function ensureLibrary() {
    await fs.mkdir(imagesDir(), { recursive: true });
    return dir;
  }

  async function existingImageFile(id) {
    if (!ID_PATTERN.test(String(id || ''))) return null;
    for (const format of IMAGE_FORMATS) {
      const file = imageFile(id, format.ext);
      try {
        await fs.access(file);
        return { file, mime: format.mime };
      } catch {
        // Try next extension.
      }
    }
    return null;
  }

  async function migrateV2(value) {
    const cards = Array.isArray(value.cards) ? value.cards : [];
    const characters = [];
    for (const card of cards) {
      const normalized = normalizeCharacterCard(card);
      if (!normalized) continue;
      let referenceImageId = null;
      if (typeof card.referenceImageId === 'string' && ID_PATTERN.test(card.referenceImageId)) {
        if (await existingImageFile(card.referenceImageId)) referenceImageId = card.referenceImageId;
      }
      const createdAt = text(card.createdAt, 40) || new Date().toISOString();
      characters.push({
        schemaVersion: 3,
        id: newCharacterId(),
        profile: normalizeProfile(card.profile),
        notes: '',
        referenceImageId,
        referenceImageIds: referenceImageId ? [referenceImageId] : [],
        referenceSource: referenceImageId ? 'upload' : null,
        referencePrompt: '',
        card: normalized,
        createdAt,
        updatedAt: createdAt,
      });
    }

    const draft = value.draft && typeof value.draft === 'object' ? value.draft : null;
    if (draft) {
      const profile = normalizeProfile(draft.profile);
      let referenceImageId = null;
      if (typeof draft.referenceImageId === 'string' && ID_PATTERN.test(draft.referenceImageId)) {
        if (await existingImageFile(draft.referenceImageId)) referenceImageId = draft.referenceImageId;
      }
      const duplicate = profile.name && characters.some(c => c.profile.name === profile.name);
      if ((profile.name || referenceImageId) && !duplicate) {
        const timestamp = new Date().toISOString();
        characters.unshift({
          schemaVersion: 3,
          id: newCharacterId(),
          profile,
          notes: text(draft.notes, 4000),
          referenceImageId,
          referenceImageIds: referenceImageId ? [referenceImageId] : [],
          referenceSource: referenceImageId ? 'upload' : null,
          referencePrompt: '',
          card: null,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
      }
    }

    return { schemaVersion: 3, characters, renders: [], updatedAt: new Date().toISOString(), migrated: true };
  }

  async function readLibrary() {
    await ensureLibrary();
    try {
      const raw = await fs.readFile(libraryFile(), 'utf8');
      const data = JSON.parse(raw);
      let store;
      if (data?.schemaVersion === 1) store = migrateV1(data);
      else if (data?.schemaVersion === 2) store = data;
      else if (data?.schemaVersion === 3) store = normalizeStore(data);
      else throw httpError(500, '不支持的 library schemaVersion');
      if (store.schemaVersion === 2) store = await migrateV2(store);
      return { ...store, exists: true, libraryDir: dir };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return { ...blankStore(), exists: false, libraryDir: dir };
      }
      if (error instanceof SyntaxError) throw httpError(500, 'library.json 不是有效的 JSON');
      throw error;
    }
  }

  async function saveLibrary(value) {
    const data = normalizeStore(value);
    await ensureLibrary();
    await writeAtomic(libraryFile(), JSON.stringify(data, null, 2) + '\n');
    return data;
  }

  async function readImage(id) {
    await ensureLibrary();
    for (const format of IMAGE_FORMATS) {
      try {
        const bytes = await fs.readFile(imageFile(id, format.ext));
        return { bytes, mime: format.mime };
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
    }
    throw httpError(404, '图片不存在');
  }

  async function saveImage(id, bytes) {
    await ensureLibrary();
    if (!ID_PATTERN.test(id)) throw httpError(400, '图片 ID 不合法');
    if (!bytes || !bytes.length) throw httpError(400, '图片内容为空');
    if (bytes.length > settings.maxUploadBytes) throw httpError(413, '图片不能超过 ' + formatBytes(settings.maxUploadBytes));
    const format = sniffImage(bytes);
    if (!format) throw httpError(415, '只支持 PNG、JPG、WebP 图片');
    await writeAtomic(imageFile(id, format.ext), bytes);
    for (const other of IMAGE_FORMATS) {
      if (other.ext === format.ext) continue;
      try { await fs.unlink(imageFile(id, other.ext)); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
    }
    const size = pngSize(bytes);
    return { id, mime: format.mime, width: size.width, height: size.height, file: 'images/' + id + format.ext };
  }

  async function deleteImage(id) {
    await ensureLibrary();
    for (const format of IMAGE_FORMATS) {
      try { await fs.unlink(imageFile(id, format.ext)); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
    }
    return { ok: true, id };
  }

  async function importReferenceImage(rawPath) {
    if (!settings.allowLocalImagePaths) {
      throw httpError(403, '当前配置禁用了本地路径导入');
    }
    let value = text(rawPath, 2000).trim();
    if (!value) throw httpError(400, '请填写图片路径');
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1).trim();
    }
    if (!value) throw httpError(400, '请填写图片路径');
    if (value.startsWith('file://')) {
      try {
        value = fileURLToPath(new URL(value));
      } catch {
        throw httpError(400, '图片路径不合法');
      }
    } else {
      value = expandHome(value);
    }
    if (!path.isAbsolute(value)) throw httpError(400, '请使用绝对路径或 ~/ 开头的路径');
    let stat;
    try {
      stat = await fs.stat(value);
    } catch {
      throw httpError(404, '找不到这个文件');
    }
    if (!stat.isFile()) throw httpError(400, '这个路径不是文件');
    if (stat.size > settings.maxUploadBytes) throw httpError(413, '图片不能超过 ' + formatBytes(settings.maxUploadBytes));
    const bytes = await fs.readFile(value);
    const format = sniffImage(bytes);
    if (!format) throw httpError(415, '只支持 PNG、JPG、WebP 图片');
    const id = 'img_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    await ensureLibrary();
    await writeAtomic(imageFile(id, format.ext), bytes);
    const size = pngSize(bytes);
    return { imageId: id, mime: format.mime, width: size.width, height: size.height, name: path.basename(value) };
  }

  function blankAssetIndex(type) {
    return { schemaVersion: 1, type, updatedAt: new Date().toISOString(), items: [] };
  }

  async function ensureAssetDirs() {
    await fs.mkdir(assetsRoot(), { recursive: true });
    await fs.mkdir(assetSourcesDir(), { recursive: true });
    for (const type of ASSET_TYPE_KEYS) {
      await fs.mkdir(assetImagesDir(type), { recursive: true });
      await fs.mkdir(assetThumbsDir(type), { recursive: true });
    }
  }

  let ensureAssetsPromise = null;
  async function ensureAssets() {
    if (!ensureAssetsPromise) {
      ensureAssetsPromise = (async () => {
        await ensureAssetDirs();
        const readme = path.join(assetsRoot(), 'README.md');
        let current = null;
        try {
          current = await fs.readFile(readme, 'utf8');
        } catch {}
        if (current === null) {
          await writeAtomic(readme, ASSET_README);
        }
        const aggregate = path.join(assetsRoot(), 'index.json');
        try {
          await fs.access(aggregate);
        } catch {
          const types = Object.fromEntries(ASSET_TYPE_KEYS.map(type => [type, { index: type + '/index.json', count: 0 }]));
          await writeAtomic(aggregate, JSON.stringify({ schemaVersion: 1, updatedAt: new Date().toISOString(), types }, null, 2) + '\n');
        }
      })().finally(() => {
        ensureAssetsPromise = null;
      });
    }
    return ensureAssetsPromise;
  }

  async function readAssetIndex(type) {
    await ensureAssets();
    try {
      const raw = await fs.readFile(assetIndexFile(type), 'utf8');
      const data = JSON.parse(raw);
      return {
        ...blankAssetIndex(type),
        ...data,
        schemaVersion: 1,
        type,
        items: Array.isArray(data.items) ? data.items : [],
      };
    } catch (error) {
      if (error?.code === 'ENOENT') return blankAssetIndex(type);
      if (error instanceof SyntaxError) throw httpError(500, type + '/index.json 不是有效的 JSON');
      throw error;
    }
  }

  async function updateAssetLibraryIndex() {
    const types = {};
    for (const type of ASSET_TYPE_KEYS) {
      const index = await readAssetIndex(type);
      types[type] = { index: type + '/index.json', count: index.items.length };
    }
    const data = { schemaVersion: 1, updatedAt: new Date().toISOString(), types };
    await writeAtomic(path.join(assetsRoot(), 'index.json'), JSON.stringify(data, null, 2) + '\n');
  }

  async function writeAssetIndex(type, items) {
    const data = { schemaVersion: 1, type, updatedAt: new Date().toISOString(), items };
    await ensureAssetDirs();
    await writeAtomic(assetIndexFile(type), JSON.stringify(data, null, 2) + '\n');
    await updateAssetLibraryIndex();
    return data;
  }

  async function readAllAssetIndexes() {
    const pairs = await Promise.all(ASSET_TYPE_KEYS.map(async type => [type, await readAssetIndex(type)]));
    return Object.fromEntries(pairs);
  }

  async function existingAssetSource(id) {
    if (!ID_PATTERN.test(String(id || ''))) return null;
    for (const format of IMAGE_FORMATS) {
      const file = assetSourceFile(id, format.ext);
      try {
        await fs.access(file);
        return { file, mime: format.mime };
      } catch {
        // Try next extension.
      }
    }
    return null;
  }

  async function saveAssetSource(id, bytes, format) {
    if (!ID_PATTERN.test(id)) throw httpError(400, '参考图 ID 不合法');
    if (!bytes || !bytes.length) throw httpError(400, '参考图内容为空');
    if (bytes.length > settings.maxUploadBytes) throw httpError(413, '参考图不能超过 ' + formatBytes(settings.maxUploadBytes));
    const resolvedFormat = format || sniffImage(bytes);
    if (!resolvedFormat) throw httpError(415, '只支持 PNG、JPG、WebP 图片');
    await ensureAssetDirs();
    await writeAtomic(assetSourceFile(id, resolvedFormat.ext), bytes);
    for (const other of IMAGE_FORMATS) {
      if (other.ext === resolvedFormat.ext) continue;
      try { await fs.unlink(assetSourceFile(id, other.ext)); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
    }
    return { file: assetSourceFile(id, resolvedFormat.ext), mime: resolvedFormat.mime };
  }

  async function deleteAssetSource(id) {
    await ensureAssetDirs();
    for (const format of IMAGE_FORMATS) {
      try { await fs.unlink(assetSourceFile(id, format.ext)); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
    }
    return { ok: true, id };
  }

  async function fetchRemoteImage(url) {
    if (!settings.allowRemoteImageFetch) {
      throw httpError(403, '当前配置禁用了网络图片抓取');
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw httpError(400, '图片链接不合法');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw httpError(400, '只支持 http/https 图片链接');
    let response;
    try {
      response = await fetch(parsed, {
        redirect: 'follow',
        signal: AbortSignal.timeout(20_000),
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
          accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
      });
    } catch (error) {
      throw httpError(502, '下载参考图失败：' + (error?.message || '网络错误'));
    }
    if (!response.ok) throw httpError(502, '下载参考图失败（HTTP ' + response.status + '）');
    const length = Number(response.headers.get('content-length') || 0);
    if (length > settings.maxUploadBytes) throw httpError(413, '参考图不能超过 ' + formatBytes(settings.maxUploadBytes));
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > settings.maxUploadBytes) throw httpError(413, '参考图不能超过 ' + formatBytes(settings.maxUploadBytes));
    const format = sniffImage(bytes);
    if (!format) throw httpError(415, '链接不是支持的 PNG / JPG / WebP 图片');
    return { bytes, format, finalUrl: response.url || parsed.href };
  }

  async function saveAssetEntry(type, sourceFiles, asset, image, sourceUrl) {
    await ensureAssetDirs();
    const id = type + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    const ext = extForMime(image.mime);
    const imageRel = type + '/images/' + id + ext;
    await writeAtomic(path.join(assetsRoot(), imageRel), image.bytes);
    const size = pngSize(image.bytes);
    const fileList = (Array.isArray(sourceFiles) ? sourceFiles : [sourceFiles])
      .map(item => (typeof item === 'string' ? item : item?.file))
      .filter(Boolean);
    const sourceRels = fileList.map(file => path.relative(assetsRoot(), file).split(path.sep).join('/'));
    const sourceRel = sourceRels[0] || '';
    const timestamp = new Date().toISOString();
    const entry = {
      schemaVersion: 1,
      id,
      type,
      name: asset.name,
      nameEn: asset.nameEn,
      desc: asset.desc,
      prompt: asset.prompt,
      tags: asset.tags,
      fields: asset.fields,
      image: imageRel,
      thumb: '',
      width: size.width,
      height: size.height,
      source: {
        image: sourceRel,
        images: sourceRels,
        url: typeof sourceUrl === 'string' ? sourceUrl.slice(0, 1000) : '',
      },
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const index = await readAssetIndex(type);
    await writeAssetIndex(type, [entry, ...index.items]);
    return entry;
  }

  async function findAssetEntry(type, id) {
    const index = await readAssetIndex(type);
    return index.items.find(item => item.id === id) || null;
  }

  async function deleteAssetEntry(type, id) {
    const index = await readAssetIndex(type);
    const entry = index.items.find(item => item.id === id);
    if (!entry) throw httpError(404, '素材不存在');
    await writeAssetIndex(type, index.items.filter(item => item.id !== id));
    const file = resolveInside(assetsRoot(), entry.image);
    if (file) await fs.unlink(file).catch(() => {});
    const thumb = resolveInside(assetsRoot(), entry.thumb);
    if (thumb) await fs.unlink(thumb).catch(() => {});
    return entry;
  }

  async function saveAssetThumb(type, id, bytes) {
    if (!bytes || !bytes.length) throw httpError(400, '缩略图内容为空');
    if (bytes.length > 2 * 1024 * 1024) throw httpError(413, '缩略图不能超过 2 MB');
    const format = sniffImage(bytes);
    if (!format) throw httpError(415, '只支持 PNG、JPG、WebP 图片');
    const index = await readAssetIndex(type);
    const entry = index.items.find(item => item.id === id);
    if (!entry) throw httpError(404, '素材不存在');
    const rel = type + '/thumbs/' + id + format.ext;
    await writeAtomic(path.join(assetsRoot(), rel), bytes);
    const previous = entry.thumb;
    entry.thumb = rel;
    entry.updatedAt = new Date().toISOString();
    await writeAssetIndex(type, index.items);
    if (previous && previous !== rel) {
      const old = resolveInside(assetsRoot(), previous);
      if (old) await fs.unlink(old).catch(() => {});
    }
    return entry;
  }

  async function readAssetMedia(type, id, kind = 'image') {
    const entry = await findAssetEntry(type, id);
    if (!entry) throw httpError(404, '素材不存在');
    const rel = kind === 'thumb' ? entry.thumb : entry.image;
    const file = resolveInside(assetsRoot(), rel);
    if (!file) throw httpError(404, kind === 'thumb' ? '缩略图不存在' : '素材文件不存在');
    let bytes;
    try {
      bytes = await fs.readFile(file);
    } catch (error) {
      if (error?.code === 'ENOENT') throw httpError(404, kind === 'thumb' ? '缩略图不存在' : '素材文件不存在');
      throw error;
    }
    return { bytes, mime: mimeFor(file) };
  }

  async function resolveRenderAssetRefs(raw) {
    if (!Array.isArray(raw)) return [];
    const selected = [];
    const seen = new Set();
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const type = typeof item.type === 'string' ? item.type : '';
      const id = typeof item.id === 'string' ? item.id : '';
      if (!ASSET_TYPE_SET.has(type) || !ID_PATTERN.test(id) || seen.has(type)) continue;
      seen.add(type);
      const entry = await findAssetEntry(type, id);
      if (!entry || !entry.image) throw httpError(404, '选中的素材不存在：' + type);
      const file = resolveInside(assetsRoot(), entry.image);
      if (!file) throw httpError(404, '选中的素材图片路径不合法：' + type);
      try {
        await fs.access(file);
      } catch {
        throw httpError(404, '选中的素材图片不存在：' + type);
      }
      selected.push({ type, id, file, mime: mimeFor(file) });
    }
    return selected;
  }

  return {
    libraryDir: dir,
    assetsDir: assetsRoot(),
    libraryFile,
    ensureLibrary,
    existingImageFile,
    readLibrary,
    saveLibrary,
    readImage,
    saveImage,
    deleteImage,
    importReferenceImage,
    ensureAssets,
    readAssetIndex,
    readAllAssetIndexes,
    writeAssetIndex,
    findAssetEntry,
    deleteAssetEntry,
    existingAssetSource,
    saveAssetSource,
    deleteAssetSource,
    fetchRemoteImage,
    saveAssetEntry,
    saveAssetThumb,
    readAssetMedia,
    resolveRenderAssetRefs,
  };
}
