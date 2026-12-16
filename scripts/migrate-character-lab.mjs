import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blankProfile } from '../src/character-lab/prompts.js';
import { resolveSettings } from '../src/character-lab/settings.js';
import {
  extForMime,
  normalizeStore,
  pngSize,
  sniffImage,
  writeAtomic,
} from '../src/character-lab/storage.js';

function cleanId(raw, prefix = 'img') {
  const safe = String(raw || '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
  return safe || (prefix + '_' + Date.now().toString(36));
}

function normalizeHeight(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  return /cm$/i.test(s) ? s : s + ' cm';
}

function buildLegacyNotes(legacy) {
  const p = legacy?.profile || {};
  const lines = [];
  if (legacy?.step1Prompt) lines.push('外貌提示：' + String(legacy.step1Prompt).trim());
  if (p.outfitStyle) lines.push('日常穿搭：' + String(p.outfitStyle).trim());
  if (p.jadeFocus) lines.push('翡翠搭配：' + String(p.jadeFocus).trim());
  if (p.voiceNotes) lines.push('声音备注：' + String(p.voiceNotes).trim());
  if (p.extraRequirements) lines.push('补充要求：' + String(p.extraRequirements).trim());
  if (legacy?.roleType) lines.push('原定位：' + String(legacy.roleType).trim());
  if (legacy?.template) lines.push('原模板：' + String(legacy.template).trim());
  return lines.join('\n').slice(0, 4000);
}

async function copyLegacyImage(srcFile, destImagesDir, imageId) {
  const bytes = await fs.readFile(srcFile);
  const format = sniffImage(bytes);
  if (!format) throw new Error('不支持的图片格式：' + srcFile);
  const ext = extForMime(format.mime);
  const target = path.join(destImagesDir, imageId + ext);
  await writeAtomic(target, bytes);
  const size = pngSize(bytes);
  return { imageId, width: size.width, height: size.height };
}

/**
 * 一次性把旧版 local-data/characters 迁移到 character-lab v3 结构；保留原目录作为只读备份。
 */
export async function migrateLegacyCharacterLab({ fromDir, toDir } = {}) {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const sourceDir = path.resolve(fromDir || path.join(projectRoot, 'local-data', 'characters'));
  const targetDir = path.resolve(toDir || resolveSettings().libraryDir);
  const sourceIndexFile = path.join(sourceDir, 'index.json');
  const targetLibraryFile = path.join(targetDir, 'library.json');
  const targetImagesDir = path.join(targetDir, 'images');

  let legacyData;
  try {
    legacyData = JSON.parse(await fs.readFile(sourceIndexFile, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { migrated: 0, skipped: 0, total: 0, sourceDir, targetDir, message: '未找到旧版 characters/index.json，无需迁移' };
    }
    throw error;
  }

  const legacyList = Array.isArray(legacyData?.characters) ? legacyData.characters : [];
  let store = { schemaVersion: 3, characters: [], renders: [] };
  try {
    const existing = JSON.parse(await fs.readFile(targetLibraryFile, 'utf8'));
    if (existing?.schemaVersion === 3 && Array.isArray(existing.characters)) {
      store = existing;
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  await fs.mkdir(targetImagesDir, { recursive: true });
  const existingIds = new Set(store.characters.map(c => c.id));
  let migrated = 0;
  let skipped = 0;

  for (const legacy of legacyList) {
    if (!legacy?.id) continue;
    const id = cleanId(legacy.id, 'char');
    if (existingIds.has(id)) {
      skipped++;
      continue;
    }

    const lp = legacy.profile || {};
    const profile = {
      ...blankProfile(),
      name: String(lp.name || legacy.name || '').trim(),
      gender: String(lp.gender || '').trim(),
      age: String(lp.age || '').trim(),
      region: String(lp.region || '').trim(),
      height: normalizeHeight(lp.height),
      occupation: String(lp.occupation || '').trim(),
      hobbies: String(lp.interests || lp.hobbies || '').trim(),
      personality: String(lp.personality || '').trim(),
    };

    let referenceImageId = null;
    if (legacy.referenceImage?.file) {
      const srcRef = path.resolve(sourceDir, legacy.id, legacy.referenceImage.file);
      try {
        await fs.access(srcRef);
        const copied = await copyLegacyImage(srcRef, targetImagesDir, cleanId('mig_ref_' + id));
        referenceImageId = copied.imageId;
      } catch {}
    }

    let card = null;
    const activeCard = (Array.isArray(legacy.cards) ? legacy.cards : []).find(c => c.id === legacy.activeCardId) || legacy.cards?.[0] || null;
    if (activeCard?.file) {
      const srcCard = path.resolve(sourceDir, legacy.id, activeCard.file);
      try {
        await fs.access(srcCard);
        const copied = await copyLegacyImage(srcCard, targetImagesDir, cleanId('mig_card_' + id));
        card = {
          imageId: copied.imageId,
          prompt: String(activeCard.prompt || '').slice(0, 8000),
          width: copied.width,
          height: copied.height,
          createdAt: String(activeCard.createdAt || legacy.updatedAt || new Date().toISOString()),
        };
      } catch {}
    }

    store.characters.push({
      schemaVersion: 3,
      id,
      profile,
      notes: buildLegacyNotes(legacy),
      referenceImageId,
      referenceImageIds: referenceImageId ? [referenceImageId] : [],
      referenceSource: referenceImageId ? 'upload' : null,
      referencePrompt: String(legacy.step1Prompt || '').slice(0, 2000),
      card,
      createdAt: String(legacy.createdAt || new Date().toISOString()),
      updatedAt: String(legacy.updatedAt || new Date().toISOString()),
    });
    existingIds.add(id);
    migrated++;
  }

  const normalized = normalizeStore(store);
  await writeAtomic(targetLibraryFile, JSON.stringify(normalized, null, 2) + '\n');
  return {
    migrated,
    skipped,
    total: normalized.characters.length,
    sourceDir,
    targetDir,
    message: `迁移完成：新增 ${migrated} 条，跳过已存在 ${skipped} 条，目标库共 ${normalized.characters.length} 位角色`,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let fromDir;
  let toDir;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--from') fromDir = args[++i];
    else if (args[i] === '--to') toDir = args[++i];
  }
  migrateLegacyCharacterLab({ fromDir, toDir })
    .then(result => {
      console.log(JSON.stringify(result, null, 2));
    })
    .catch(error => {
      console.error('迁移失败：', error.message);
      process.exitCode = 1;
    });
}
