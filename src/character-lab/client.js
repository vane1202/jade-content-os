// 角色工坊浏览器客户端（纯原生 JS + Ink Jade 风格，仅在本机 Node 工作台启用）。
var characterLabList = [];
var characterLabSelectedId = '';

const CHAR_LAB_API = '/api/character-lab';
const CHAR_MAX_REFERENCE_IMAGES = 6;
const charLabDefaultSettings = {
  version: '3.1.0',
  libraryDir: '',
  maxUploadBytes: 20 * 1024 * 1024,
  maxPromptChars: 8_000,
  imageTimeoutMs: 240_000,
  analysisTimeoutMs: 180_000,
  profileTimeoutMs: 120_000,
  maxRecentRenders: 8,
  thumbnailMaxSide: 460,
  allowRemoteImageFetch: true,
  allowLocalImagePaths: true,
};

let charLabSettings = { ...charLabDefaultSettings };
let charLabLoaded = false;
let charLabLoading = false;
let charLabLoadError = '';
let charLabSaveState = '已保存';
let charLabSaveTimer = null;
let charLabTab = 'card'; // 'card' | 'assets' | 'render'
let charLabStep = 1; // 1 | 2
let charLabCardTemplate = 'classic'; // 'classic' | 'studio' | 'lineup'
let charLabListFilter = 'all'; // 'all' | 'ready' | 'draft'
let charLabListCompact = false;
let charLabRefMode = 'upload'; // 'upload' | 'generate' | 'path'
let charLabRefPrompt = '';
let charLabPathInput = '';
let charLabRenders = [];
let charLabBusy = {
  uploading: false,
  generating: false,
  generatingRef: false,
  completing: false,
  importing: false,
};

// 素材库状态
let charAssetData = null;
let charAssetLoaded = false;
let charAssetLoading = false;
let charAssetLoadError = '';
let charAssetLibraryDir = '';
let charAssetSubTab = 'ingest'; // 'ingest' | 'library'
let charAssetRefIds = [];
let charAssetRefUrl = '';
let charAssetUrlInput = '';
let charAssetFetching = false;
let charAssetUploading = false;
let charAssetAnalyzing = false;
let charAssetAnalysis = null;
let charAssetDrafts = null;
let charAssetSelectedTypes = { hair: true, outfit: true, shoe: true, pose: true };
let charAssetGenStatus = {};
let charAssetGenErrors = {};
let charAssetGeneratingAll = false;
let charAssetFilter = 'all';

// 角色图生成与成品图资产状态
let charRenderPanelMode = 'generate'; // 'generate' | 'upload'
let charRenderSourceMode = 'character'; // 'character' | 'upload'
let charRenderCharacterId = '';
let charRenderUploadId = '';
let charRenderAssetTab = 'hair'; // 'hair' | 'outfit' | 'shoe' | 'pose'
let charRenderSelected = { hair: '', outfit: '', shoe: '', pose: '' };
let charRenderNotes = '';
let charRenderGenerating = false;
let charRenderUploading = false;
let charRenderDirectUploading = false;
let charRenderDirectCharId = '';
let charRenderDirectTitle = '';
let charRenderDirectNotes = '';
let charRenderFilterOrigin = 'all'; // 'all' | 'uploaded' | 'generated'
let charRenderFilterCharId = '';
let charRenderActiveId = '';

function charEsc(value) {
  return typeof esc === 'function'
    ? esc(value)
    : String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function charIsLocalOrigin() {
  return typeof location !== 'undefined' && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(location.origin || '');
}

function charUid(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

function charNow() {
  return new Date().toISOString();
}

function charFormatBytes(bytes) {
  const mb = Number(bytes || charLabDefaultSettings.maxUploadBytes) / (1024 * 1024);
  return (Number.isInteger(mb) ? String(mb) : mb.toFixed(1)) + ' MB';
}

function charFormatTime(iso) {
  if (!iso) return '刚刚';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return String(iso);
  return String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0') + ' '
    + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function charParseList(value) {
  return String(value || '').split(/[,，、\n]/).map(item => item.trim()).filter(Boolean);
}

function charFileArray(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input.filter(Boolean);
  if (typeof File !== 'undefined' && input instanceof File) return [input];
  if (typeof input.length === 'number') return Array.from(input).filter(Boolean);
  return [input];
}

function charReadReferenceIds(raw) {
  const ids = [];
  const push = id => {
    if (typeof id !== 'string' || !id || ids.includes(id) || ids.length >= CHAR_MAX_REFERENCE_IMAGES) return;
    ids.push(id);
  };
  if (Array.isArray(raw?.referenceImageIds)) {
    for (const id of raw.referenceImageIds) push(id);
  }
  push(raw?.referenceImageId);
  return ids;
}

function charReferenceIds(character) {
  return charReadReferenceIds(character);
}

function charResetAssetAnalysis() {
  charAssetAnalysis = null;
  charAssetDrafts = null;
  charAssetGenStatus = {};
  charAssetGenErrors = {};
}

function charImageUrl(imageId) {
  return imageId ? `${CHAR_LAB_API}/image/${encodeURIComponent(imageId)}` : '';
}

function charAssetRefImageUrl(refId) {
  return refId ? `${CHAR_LAB_API}/assets/reference/${encodeURIComponent(refId)}` : '';
}

function charAssetMediaUrl(type, item, preferThumb = false) {
  if (!item?.id) return '';
  if (preferThumb && item.thumb) {
    return `${CHAR_LAB_API}/assets/${encodeURIComponent(type)}/thumb/${encodeURIComponent(item.id)}`;
  }
  return `${CHAR_LAB_API}/assets/${encodeURIComponent(type)}/image/${encodeURIComponent(item.id)}`;
}

function charToast(message, isError = false) {
  if (typeof toast === 'function') {
    toast(message, { type: isError ? 'error' : 'info' });
  }
}

function charRenderCurrentView() {
  if (typeof syncNavState === 'function') syncNavState();
  if (typeof view !== 'undefined' && view === 'characters' && typeof renderView === 'function') {
    renderView();
  }
}

async function charReadError(response, fallback) {
  let msg = fallback || `请求失败（HTTP ${response.status}）`;
  try {
    const data = await response.json();
    if (data?.error?.message) msg = data.error.message;
    else if (typeof data?.error === 'string') msg = data.error;
    if (data?.error?.detail) msg += '：' + String(data.error.detail).slice(-360);
  } catch {}
  return msg;
}

function charNormalizeStore(raw) {
  const templates = typeof CARD_TEMPLATES !== 'undefined' ? CARD_TEMPLATES : [{ key: 'classic' }];
  const chars = Array.isArray(raw?.characters) ? raw.characters : [];
  const characters = chars.map(item => {
    const profile = { ...(typeof blankProfile === 'function' ? blankProfile() : {}) };
    if (item?.profile && typeof item.profile === 'object') {
      for (const k of Object.keys(profile)) {
        if (typeof item.profile[k] === 'string') profile[k] = item.profile[k];
      }
    }
    const referenceImageIds = charReadReferenceIds(item);
    const refId = referenceImageIds[0] || null;
    const card = item?.card && typeof item.card === 'object' && typeof item.card.imageId === 'string'
      ? {
          imageId: item.card.imageId,
          prompt: typeof item.card.prompt === 'string' ? item.card.prompt : '',
          template: templates.some(t => t.key === item.card.template) ? item.card.template : 'classic',
          width: Number.isFinite(item.card.width) ? item.card.width : 0,
          height: Number.isFinite(item.card.height) ? item.card.height : 0,
          createdAt: typeof item.card.createdAt === 'string' ? item.card.createdAt : charNow(),
        }
      : null;
    return {
      schemaVersion: 3,
      id: typeof item?.id === 'string' && item.id ? item.id : charUid('char'),
      profile,
      notes: typeof item?.notes === 'string' ? item.notes : '',
      referenceImageId: refId,
      referenceImageIds,
      referenceSource: ['upload', 'generated', 'path'].includes(item?.referenceSource) ? item.referenceSource : (refId ? 'upload' : null),
      referencePrompt: typeof item?.referencePrompt === 'string' ? item.referencePrompt : '',
      card,
      createdAt: typeof item?.createdAt === 'string' ? item.createdAt : charNow(),
      updatedAt: typeof item?.updatedAt === 'string' ? item.updatedAt : charNow(),
    };
  });
  const renders = Array.isArray(raw?.renders)
    ? raw.renders
        .filter(r => r && typeof r.imageId === 'string')
        .map(r => ({
          ...r,
          origin: r.origin === 'uploaded' ? 'uploaded' : 'generated',
          title: typeof r.title === 'string' ? r.title : '',
          originalFileName: typeof r.originalFileName === 'string' ? r.originalFileName : '',
        }))
    : [];
  return { characters, renders };
}

function charBlankCharacter() {
  return {
    schemaVersion: 3,
    id: charUid('char'),
    profile: typeof blankProfile === 'function' ? blankProfile() : { name: '', gender: '', age: '', region: '', height: '', occupation: '', hobbies: '', personality: '' },
    notes: '',
    referenceImageId: null,
    referenceImageIds: [],
    referenceSource: null,
    referencePrompt: '',
    card: null,
    createdAt: charNow(),
    updatedAt: charNow(),
  };
}

function charScheduleSaveLibrary(immediate = false) {
  charLabSaveState = '保存中…';
  const indicator = document.querySelector('[data-char-save-indicator]');
  if (indicator) indicator.textContent = charLabSaveState;
  clearTimeout(charLabSaveTimer);
  const run = async () => {
    try {
      const response = await fetch(`${CHAR_LAB_API}/library`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          schemaVersion: 3,
          characters: characterLabList,
          renders: charLabRenders,
        }),
      });
      if (!response.ok) throw new Error(await charReadError(response, '本地库保存失败'));
      charLabSaveState = '已保存';
      const ind2 = document.querySelector('[data-char-save-indicator]');
      if (ind2) ind2.textContent = '已保存';
    } catch (err) {
      charLabSaveState = '保存失败';
      const ind2 = document.querySelector('[data-char-save-indicator]');
      if (ind2) ind2.textContent = '保存失败';
      charToast(err.message || '本地库保存失败', true);
    }
  };
  if (immediate) return run();
  charLabSaveTimer = setTimeout(run, 500);
}

async function charLoadLibrary(force = false) {
  if (!charIsLocalOrigin() || charLabLoading) return;
  if (charLabLoaded && !force) return;
  charLabLoading = true;
  charLabLoadError = '';
  try {
    const [libRes, cfgRes] = await Promise.all([
      fetch(`${CHAR_LAB_API}/library`, { credentials: 'same-origin', headers: { accept: 'application/json' } }),
      fetch(`${CHAR_LAB_API}/config`, { credentials: 'same-origin', headers: { accept: 'application/json' } }),
    ]);
    if (!libRes.ok) throw new Error(await charReadError(libRes, '无法读取角色库'));
    const libData = await libRes.json();
    const cfgData = cfgRes.ok ? await cfgRes.json() : {};
    charLabSettings = { ...charLabDefaultSettings, ...(cfgData && typeof cfgData === 'object' ? cfgData : {}) };
    if (libData?.libraryDir) charLabSettings.libraryDir = libData.libraryDir;
    const normalized = charNormalizeStore(libData);
    characterLabList = normalized.characters;
    charLabRenders = normalized.renders;
    if (!charLabSettings.allowLocalImagePaths && charLabRefMode === 'path') charLabRefMode = 'upload';
    charLabLoaded = true;
    charLoadAssets(true);
  } catch (err) {
    charLabLoadError = err.message || '无法读取本地库';
    charLabLoaded = true;
  } finally {
    charLabLoading = false;
    charRenderCurrentView();
  }
}

async function charLoadAssets(force = false) {
  if (!charIsLocalOrigin() || charAssetLoading) return;
  if (charAssetLoaded && !force) return;
  charAssetLoading = true;
  charAssetLoadError = '';
  try {
    const response = await fetch(`${CHAR_LAB_API}/assets`, { credentials: 'same-origin', headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(await charReadError(response, '无法读取素材库'));
    const payload = await response.json();
    charAssetData = payload.types || {};
    charAssetLibraryDir = payload.libraryDir || '';
    charAssetLoaded = true;
  } catch (err) {
    charAssetLoadError = err.message || '无法读取素材库';
    charAssetLoaded = true;
  } finally {
    charAssetLoading = false;
    charRenderCurrentView();
  }
}

function charAssetTotalCount() {
  if (!charAssetData || typeof ASSET_TYPES === 'undefined') return 0;
  return ASSET_TYPES.reduce((sum, type) => sum + ((charAssetData[type.key]?.items || []).length), 0);
}

function charAssetTypeLabel(type) {
  if (typeof ASSET_TYPES === 'undefined') return type;
  return ASSET_TYPES.find(item => item.key === type)?.label || type;
}

function charIsCardBusy() {
  return charLabBusy.uploading || charLabBusy.generating || charLabBusy.generatingRef || charLabBusy.completing || charLabBusy.importing;
}

function charIsAssetBusy() {
  const anyGen = typeof ASSET_TYPES !== 'undefined' && ASSET_TYPES.some(t => charAssetGenStatus[t.key] === 'generating');
  return charAssetAnalyzing || charAssetGeneratingAll || charAssetFetching || charAssetUploading || anyGen;
}

function charIsImageUsedElsewhere(imageId, excludeCharId = '', excludeRenderId = '') {
  if (!imageId) return false;
  const inChars = characterLabList.some(c =>
    c.id !== excludeCharId && (charReferenceIds(c).includes(imageId) || c.card?.imageId === imageId)
  );
  if (inChars) return true;
  return charLabRenders.some(r => r.id !== excludeRenderId && r.imageId === imageId);
}

async function charDeleteImageQuiet(imageId) {
  if (!imageId) return;
  try {
    await fetch(charImageUrl(imageId), { method: 'DELETE', credentials: 'same-origin' });
  } catch {}
}

async function charFetchClipboardPng(src) {
  const response = await fetch(src, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('无法读取图片');
  const blob = await response.blob();
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  try {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(png => (png ? resolve(png) : reject(new Error('无法转换为 PNG'))), 'image/png');
  });
}

async function charCopyImage(src) {
  if (!src) return charToast('暂无可复制的图片', true);
  if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
    try {
      const pngPromise = charFetchClipboardPng(src);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })]);
      charToast('已复制图片');
      return;
    } catch {}
  }
  charToast('当前浏览器环境不支持直接复制图片，请使用下载', true);
}

async function charCopyText(value, msg = '已复制') {
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    charToast(msg);
  } catch {
    charToast('复制失败，请手动选中复制', true);
  }
}

async function charMakeThumbnail(src, maxSide = 460) {
  const response = await fetch(src, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('无法读取图片');
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  try {
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(thumb => (thumb ? resolve(thumb) : reject(new Error('缩略图生成失败'))), 'image/webp', 0.86);
  });
}

function charCardTemplateInfo(key) {
  const list = typeof CARD_TEMPLATES !== 'undefined' && Array.isArray(CARD_TEMPLATES)
    ? CARD_TEMPLATES
    : [
        { key: 'classic', label: '经典设定表', hint: '4:3 · 档案栏 + 三视图 + 细节' },
        { key: 'studio', label: '灰棚四格', hint: '3:2 · 大特写 + 三视图' },
        { key: 'lineup', label: '白底六格', hint: '16:9 · 三视图 + 三个头部角度' },
      ];
  return list.find(item => item.key === key) || list[0];
}

function charCardTemplateBadge(key) {
  if (key === 'studio') return '3:2 灰棚';
  if (key === 'lineup') return '16:9 白底';
  return '4:3 经典表';
}

function charTemplateDiagramSvg(template) {
  if (template === 'studio') {
    return `<svg class="char-template-art" viewBox="0 0 180 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <rect x="0" y="0" width="180" height="120" fill="var(--line)"></rect>
      <rect x="2" y="0" width="42" height="120" fill="var(--surface)"></rect>
      <rect x="47" y="0" width="42" height="120" fill="var(--sidebar)"></rect>
      <rect x="92" y="0" width="42" height="120" fill="var(--sidebar)"></rect>
      <rect x="137" y="0" width="43" height="120" fill="var(--sidebar)"></rect>
      <circle cx="23" cy="46" r="17" fill="var(--jade-line)"></circle>
      <path d="M2 120c2-30 9-44 21-44s19 14 21 44Z" fill="var(--paper-line)"></path>
      <circle cx="68" cy="28" r="6" fill="var(--line-control)"></circle>
      <rect x="60" y="35" width="16" height="39" rx="6" fill="var(--jade-line)"></rect>
      <rect x="63" y="74" width="4" height="28" fill="var(--line-control)"></rect>
      <rect x="69" y="74" width="4" height="28" fill="var(--line-control)"></rect>
      <circle cx="113" cy="28" r="6" fill="var(--line-control)"></circle>
      <rect x="108" y="35" width="11" height="39" rx="5" fill="var(--jade-line)"></rect>
      <rect x="109" y="74" width="4" height="28" fill="var(--line-control)"></rect>
      <rect x="115" y="74" width="4" height="28" fill="var(--line-control)"></rect>
      <circle cx="158" cy="28" r="6" fill="var(--line-control)"></circle>
      <rect x="150" y="35" width="16" height="39" rx="6" fill="var(--jade-line)"></rect>
      <rect x="153" y="74" width="4" height="28" fill="var(--line-control)"></rect>
      <rect x="159" y="74" width="4" height="28" fill="var(--line-control)"></rect>
      <rect x="44" y="0" width="1" height="120" fill="var(--line-hover)"></rect>
      <rect x="89" y="0" width="1" height="120" fill="var(--line-hover)"></rect>
      <rect x="134" y="0" width="1" height="120" fill="var(--line-hover)"></rect>
    </svg>`;
  }
  if (template === 'lineup') {
    return `<svg class="char-template-art" viewBox="0 0 210 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <rect x="0" y="0" width="210" height="120" fill="var(--surface)"></rect>
      <rect x="1" y="0" width="31" height="120" fill="var(--jade-tint)"></rect>
      <rect x="36" y="0" width="31" height="120" fill="var(--jade-tint)"></rect>
      <rect x="71" y="0" width="31" height="120" fill="var(--jade-tint)"></rect>
      <rect x="106" y="0" width="31" height="120" fill="var(--surface)"></rect>
      <rect x="141" y="0" width="31" height="120" fill="var(--surface)"></rect>
      <rect x="176" y="0" width="33" height="120" fill="var(--surface)"></rect>
      <circle cx="16" cy="28" r="5" fill="var(--line-control)"></circle>
      <rect x="10" y="34" width="12" height="40" rx="5" fill="var(--jade-line)"></rect>
      <rect x="12" y="74" width="3" height="28" fill="var(--line-control)"></rect>
      <rect x="17" y="74" width="3" height="28" fill="var(--line-control)"></rect>
      <circle cx="51" cy="28" r="5" fill="var(--line-control)"></circle>
      <rect x="47" y="34" width="8" height="40" rx="4" fill="var(--jade-line)"></rect>
      <rect x="47" y="74" width="3" height="28" fill="var(--line-control)"></rect>
      <rect x="52" y="74" width="3" height="28" fill="var(--line-control)"></rect>
      <circle cx="86" cy="28" r="5" fill="var(--line-control)"></circle>
      <rect x="80" y="34" width="12" height="40" rx="5" fill="var(--jade-line)"></rect>
      <rect x="82" y="74" width="3" height="28" fill="var(--line-control)"></rect>
      <rect x="87" y="74" width="3" height="28" fill="var(--line-control)"></rect>
      <circle cx="121" cy="43" r="10" fill="var(--jade-line)"></circle>
      <path d="M107 120c1-23 6-34 14-34s13 11 14 34Z" fill="var(--paper-line-soft)"></path>
      <path d="M120 34c-8 4-10 14-7 23l7-5 7 5c3-9 1-19-7-23Z" fill="var(--line-control)"></path>
      <circle cx="156" cy="43" r="10" fill="var(--jade-line)"></circle>
      <path d="M142 120c1-23 6-34 14-34s13 11 14 34Z" fill="var(--paper-line-soft)"></path>
      <path d="M155 34c-7 4-9 14-6 23l7-5 7 5c3-9 1-19-8-23Z" fill="var(--line-control)"></path>
      <circle cx="191" cy="43" r="10" fill="var(--jade-line)"></circle>
      <path d="M177 120c1-23 6-34 14-34s13 11 14 34Z" fill="var(--paper-line-soft)"></path>
      <path d="M190 34c-7 4-9 14-6 23l7-5 7 5c3-9 1-19-8-23Z" fill="var(--line-control)"></path>
      <rect x="34" y="0" width="1" height="120" fill="var(--line-soft)"></rect>
      <rect x="69" y="0" width="1" height="120" fill="var(--line-soft)"></rect>
      <rect x="104" y="0" width="1" height="120" fill="var(--line-soft)"></rect>
      <rect x="139" y="0" width="1" height="120" fill="var(--line-soft)"></rect>
      <rect x="174" y="0" width="1" height="120" fill="var(--line-soft)"></rect>
    </svg>`;
  }
  return `<svg class="char-template-art" viewBox="0 0 160 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <rect x="0" y="0" width="160" height="120" rx="4" fill="var(--paper-warm)" stroke="var(--paper-line)"></rect>
    <rect x="7" y="7" width="146" height="15" fill="var(--paper-line-soft)"></rect>
    <rect x="9" y="10" width="25" height="4" fill="var(--line-control)"></rect>
    <rect x="38" y="10" width="54" height="4" fill="var(--line-control)"></rect>
    <rect x="134" y="10" width="16" height="4" fill="var(--line-control)"></rect>
    <rect x="7" y="27" width="34" height="76" fill="var(--surface)"></rect>
    <rect x="45" y="27" width="58" height="76" fill="var(--sidebar)"></rect>
    <rect x="107" y="27" width="46" height="20" fill="var(--surface)"></rect>
    <rect x="107" y="51" width="46" height="20" fill="var(--surface)"></rect>
    <rect x="107" y="75" width="46" height="28" fill="var(--surface)"></rect>
    <circle cx="74" cy="42" r="6" fill="var(--jade-line)"></circle>
    <rect x="67" y="49" width="14" height="26" rx="5" fill="var(--paper-line)"></rect>
    <rect x="69" y="75" width="4" height="19" fill="var(--jade-line)"></rect>
    <rect x="75" y="75" width="4" height="19" fill="var(--jade-line)"></rect>
    <rect x="57" y="43" width="7" height="18" rx="3" fill="var(--paper-line)"></rect>
    <rect x="84" y="43" width="7" height="18" rx="3" fill="var(--paper-line)"></rect>
    <rect x="11" y="33" width="22" height="3" fill="var(--line-hover)"></rect>
    <rect x="11" y="40" width="16" height="3" fill="var(--line-hover)"></rect>
    <rect x="11" y="53" width="24" height="3" fill="var(--line-hover)"></rect>
    <rect x="11" y="60" width="19" height="3" fill="var(--line-hover)"></rect>
    <rect x="110" y="33" width="30" height="3" fill="var(--line-hover)"></rect>
    <rect x="110" y="57" width="24" height="3" fill="var(--line-hover)"></rect>
    <rect x="110" y="81" width="32" height="3" fill="var(--line-hover)"></rect>
    <rect x="7" y="108" width="146" height="3" fill="var(--paper-line)"></rect>
  </svg>`;
}

function charOpenImageZoom(src, alt, downloadName = 'character-image.png') {
  if (typeof modal !== 'function' || !src) return;
  const dialog = document.querySelector('#modal');
  if (dialog?.classList) {
    dialog.classList.add('is-char-zoom');
    if (!dialog.dataset?.charZoomBound) {
      if (dialog.dataset) dialog.dataset.charZoomBound = '1';
      dialog.addEventListener?.('close', () => dialog.classList.remove('is-char-zoom'));
    }
  }
  modal(
    `<h2>${charEsc(alt || '高清预览')}</h2>`
    + `<div class="char-zoom-wrap" data-char-zoom-wrap><button type="button" class="char-zoom-stage-btn" data-char-zoom-toggle aria-pressed="false" title="点击切换原图 / 适应窗口"><img src="${charEsc(src)}" alt="${charEsc(alt || '大图预览')}"></button></div>`
    + `<div class="modal-footer">`
    + `<button type="button" data-char-zoom-toggle-btn aria-pressed="false">查看原图</button>`
    + `<button type="button" data-char-copy-img="${charEsc(src)}">复制图片</button>`
    + `<a class="button-link" href="${charEsc(src)}" download="${charEsc(downloadName)}">下载图片</a>`
    + `<button type="button" data-action="close-modal">关闭</button>`
    + `</div>`
  );
}

// 兼容对外渲染函数与可访问性测试约定
function characterLabCardItemHtml(character) {
  const p = character?.profile || {};
  const name = p.name || '未命名角色';
  const imageId = character?.card?.imageId || charReferenceIds(character)[0] || '';
  const thumb = charImageUrl(imageId);
  const meta = [p.age, p.region, p.occupation].filter(Boolean).join(' · ') || '待补全基本信息';
  const formatBadge = character?.card ? charCardTemplateBadge(character.card.template) : '未生卡';
  return `<article class="char-grid-card" data-char-open="${charEsc(character.id)}">
    <div class="char-grid-thumb ${thumb ? '' : 'is-empty'}">
      ${thumb ? `<img src="${charEsc(thumb)}" alt="${charEsc(name)}" loading="lazy">` : '<span aria-hidden="true">◈</span>'}
      <span class="badge ${character?.card ? 'green' : 'amber'}">${character?.card ? '已生成卡' : '草稿'}</span>
    </div>
    <div class="char-grid-body">
      <div class="char-grid-head">
        <h3><button type="button" class="char-card-open-btn" data-char-open="${charEsc(character.id)}">${charEsc(name)}</button></h3>
        <span class="badge gray">${charEsc(formatBadge)}</span>
      </div>
      <p class="char-grid-meta">${charEsc(meta)}</p>
      <div class="char-grid-foot">
        <span class="mono">${character?.card ? '已生成 · ' + charFormatTime(character.card.createdAt) : '草稿 · ' + charFormatTime(character.updatedAt)}</span>
        <div class="char-grid-actions">
          ${thumb ? `<button type="button" class="quiet button-small" data-char-zoom="${charEsc(thumb)}" data-char-zoom-title="${charEsc(name)}" aria-label="大图预览 ${charEsc(name)}">大图</button>` : ''}
          <button type="button" class="danger quiet button-small" data-char-delete="${charEsc(character.id)}" aria-label="删除 ${charEsc(name)}">删除</button>
        </div>
      </div>
    </div>
  </article>`;
}

function characterLabStageHtml(character, card, cardUrl, generating = false, templateKey = card?.template || 'classic') {
  const name = character?.profile?.name || '未命名角色';
  const tpl = charCardTemplateInfo(templateKey);
  if (generating) {
    return `<div class="char-sheet-generating" role="status"><div class="char-spinner" aria-hidden="true"></div><strong>Codex 正在生成「${charEsc(tpl.label)}」角色卡…</strong><p class="caption">通常需要 30–90 秒，请保持页面开启。</p></div>`;
  }
  if (cardUrl) {
    return `<div class="char-sheet-image-wrap"><button type="button" class="char-zoom-trigger" data-char-zoom="${charEsc(cardUrl)}" data-char-zoom-title="${charEsc(name)} · 初始角色卡" aria-label="放大查看 ${charEsc(name)} 角色设定卡" title="点击放大查看"><img src="${charEsc(cardUrl)}" alt="${charEsc(name)} 角色设定卡"></button></div>`;
  }
  const hasRefHint = charReferenceIds(character).length
    ? `点击「生成角色卡」调用本机 Codex CLI 生成「${charEsc(tpl.label)}」角色卡。`
    : '请先在第一步设置参考图，再补全资料并生成角色卡。';
  if (tpl.key === 'studio') {
    return `<div class="char-blueprint-preview">
      <div class="char-bp-banner"><span>CHARACTER STUDIO</span><strong>${charEsc(name || '灰棚四格角色卡')}</strong><span class="mono">${charEsc(tpl.hint)}</span></div>
      <div class="char-blueprint-diagram">${charTemplateDiagramSvg('studio')}</div>
      <p class="caption" style="margin-top:12px">左栏大特写（头部至胸口）+ 右侧正面 / 侧面 / 背面全身三视图，浅灰无缝棚拍，无文字与边框。${hasRefHint}</p>
    </div>`;
  }
  if (tpl.key === 'lineup') {
    return `<div class="char-blueprint-preview">
      <div class="char-bp-banner"><span>CHARACTER STUDIO</span><strong>${charEsc(name || '白底六格角色卡')}</strong><span class="mono">${charEsc(tpl.hint)}</span></div>
      <div class="char-blueprint-diagram">${charTemplateDiagramSvg('lineup')}</div>
      <p class="caption" style="margin-top:12px">左三格正面 / 侧面 / 背面全身 + 右三格正面 / 四分之三侧面 / 背面头肩特写，纯白无缝棚拍，无文字与边框。${hasRefHint}</p>
    </div>`;
  }
  return `<div class="char-blueprint-preview">
    <div class="char-bp-banner"><span>CHARACTER STUDIO</span><strong>${charEsc(name || 'INITIAL CHARACTER CARD')}</strong><span class="mono">4:3 选角档案卡</span></div>
    <div class="char-bp-grid">
      <div class="char-bp-cell char-bp-tall"><b>FULL BODY HERO</b><small>全身正面站姿 + 身高尺 (${charEsc(character?.profile?.height || '168 cm')})</small></div>
      <div class="char-bp-cell"><b>FULL BODY VIEWS</b><small>正 / 侧 / 背 三视图</small></div>
      <div class="char-bp-cell"><b>HEAD VIEWS</b><small>正面 / 45° / 严格侧面</small></div>
      <div class="char-bp-cell"><b>BODY PROPORTIONS</b><small>比例线稿与素色运动装</small></div>
      <div class="char-bp-cell"><b>DETAILS</b><small>眼部 · 颈肩 · 侧缝 · 手脚 · 肤纹</small></div>
      <div class="char-bp-cell char-bp-wide"><b>EXPRESSIONS (6)</b><small>平静 · 好奇 · 紧张 · 惊讶 · 坚定 · 放松</small></div>
    </div>
    <p class="caption" style="margin-top:12px">${hasRefHint}</p>
  </div>`;
}

function characterLabPage() {
  if (!charIsLocalOrigin()) {
    return `<section class="page char-lab-page"><header class="page-title"><div><div class="eyebrow">CHARACTER STUDIO</div><h1>角色工坊</h1><p>基于本机 Codex CLI 与本地库的 4:3 角色卡、白底素材库与 3:4 角色图工作台。</p></div></header><div class="note amber">角色工坊依赖本机 Codex CLI 与本地文件系统，仅在本地桌面工作台（http://127.0.0.1:4318）启用。</div></section>`;
  }
  if (!charLabLoaded && !charLabLoading) {
    queueMicrotask(() => charLoadLibrary());
  }
  if (!charLabLoaded) {
    return `<section class="page char-lab-page"><header class="page-title"><div><div class="eyebrow">CHARACTER STUDIO</div><h1>角色工坊</h1></div></header><div class="loading">正在读取本地角色库…</div></section>`;
  }
  if (charLabLoadError) {
    return `<section class="page char-lab-page"><header class="page-title"><div><div class="eyebrow">CHARACTER STUDIO</div><h1>角色工坊</h1></div></header><div class="empty char-empty"><strong>本地库读取失败</strong><p>${charEsc(charLabLoadError)}</p><button type="button" class="primary" data-char-reload>重试</button></div></section>`;
  }

  const assetTotal = charAssetTotalCount();
  const isEditor = charLabTab === 'card' && Boolean(characterLabSelectedId) && characterLabList.some(c => c.id === characterLabSelectedId);
  const headingTitle = charLabTab === 'assets' ? '素材库' : charLabTab === 'render' ? '角色图' : isEditor ? '角色卡' : '角色';
  const headingDesc = charLabTab === 'assets'
    ? '从参考图解析发型、服装、鞋履和姿势，生成白底素材图入库；服装自带鞋履，鞋履可单独生成替换。'
    : charLabTab === 'render'
      ? '支持 AI 生成 3:4 单人角色图，或直接上传本地成品图作为角色图资产入库。'
      : isEditor
        ? `第 ${charLabStep} 步 · ${charLabStep === 1 ? '设置参考图' : '基本信息与生成'}`
        : '管理角色列表与 4:3 初始角色卡。';

  return `<section class="page char-lab-page">
    <header class="page-title char-studio-head">
      <div>
        <div class="eyebrow">CHARACTER STUDIO · CODEX LOCAL</div>
        <h1>${headingTitle}</h1>
        <p>${charEsc(headingDesc)}</p>
      </div>
      <div class="char-head-tools">
        <span class="caption mono" data-char-save-indicator>${charLabTab === 'assets' ? assetTotal + ' 项素材' : charEsc(charLabSaveState) + ' · ' + characterLabList.length + ' 角色 / ' + charLabRenders.length + ' 角色图'}</span>
        <nav class="char-tabs" role="tablist" aria-label="角色工坊模块">
          <button type="button" role="tab" aria-selected="${charLabTab === 'card'}" tabindex="${charLabTab === 'card' ? '0' : '-1'}" class="char-tab ${charLabTab === 'card' ? 'is-active' : ''}" data-char-tab="card">角色卡 <span class="mono">${characterLabList.length}</span></button>
          <button type="button" role="tab" aria-selected="${charLabTab === 'assets'}" tabindex="${charLabTab === 'assets' ? '0' : '-1'}" class="char-tab ${charLabTab === 'assets' ? 'is-active' : ''}" data-char-tab="assets">素材库 <span class="mono">${assetTotal}</span></button>
          <button type="button" role="tab" aria-selected="${charLabTab === 'render'}" tabindex="${charLabTab === 'render' ? '0' : '-1'}" class="char-tab ${charLabTab === 'render' ? 'is-active' : ''}" data-char-tab="render">角色图 <span class="mono">${charLabRenders.length}</span></button>
        </nav>
      </div>
    </header>
    ${charLabTab === 'card'
      ? (isEditor ? charEditorHtml() : charListHtml())
      : charLabTab === 'assets'
        ? charAssetsPanelHtml()
        : charRenderPanelHtml()}
  </section>`;
}

function charSortedList() {
  return [...characterLabList].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

function charListHtml() {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  const all = charSortedList();
  const readyCount = all.filter(c => Boolean(c.card)).length;
  const draftCount = all.length - readyCount;
  const matching = q
    ? all.filter(c => [c.profile?.name, c.profile?.region, c.profile?.occupation, c.profile?.hobbies, c.profile?.personality].join(' ').toLowerCase().includes(q))
    : all;
  const filtered = charLabListFilter === 'all'
    ? matching
    : matching.filter(c => Boolean(c.card) === (charLabListFilter === 'ready'));
  return `<div>
    <div class="char-list-toolbar">
      <div class="char-list-meta">
        <div class="filters" role="group" aria-label="角色状态筛选">
          <button type="button" class="${charLabListFilter === 'all' ? 'selected' : ''}" data-char-list-filter="all" aria-pressed="${charLabListFilter === 'all'}">全部 ${all.length}</button>
          <button type="button" class="${charLabListFilter === 'ready' ? 'selected' : ''}" data-char-list-filter="ready" aria-pressed="${charLabListFilter === 'ready'}">已出卡 ${readyCount}</button>
          <button type="button" class="${charLabListFilter === 'draft' ? 'selected' : ''}" data-char-list-filter="draft" aria-pressed="${charLabListFilter === 'draft'}">草稿 ${draftCount}</button>
        </div>
        <span class="caption mono">显示 ${filtered.length} / ${all.length}</span>
        ${charLabSettings.libraryDir ? `<details class="path-disclosure"><summary>本地目录</summary><div class="char-path-row"><code class="mono">${charEsc(charLabSettings.libraryDir)}</code><button type="button" class="quiet button-small" data-char-copy-text="${charEsc(charLabSettings.libraryDir)}" data-char-copy-msg="已复制本地库目录">复制</button></div></details>` : ''}
      </div>
      <div class="actions">
        <div class="char-view-toggle" role="group" aria-label="角色列表视图">
          <button type="button" class="button-small ${!charLabListCompact ? 'is-active' : ''}" data-char-list-view="grid" aria-pressed="${!charLabListCompact}">网格</button>
          <button type="button" class="button-small ${charLabListCompact ? 'is-active' : ''}" data-char-list-view="compact" aria-pressed="${charLabListCompact}">列表</button>
        </div>
        <button type="button" class="primary" data-char-create>＋ 新建角色</button>
      </div>
    </div>
    ${all.length
      ? (filtered.length
          ? `<div class="char-card-grid ${charLabListCompact ? 'is-compact' : ''}">${filtered.map(characterLabCardItemHtml).join('')}</div>`
          : `<div class="empty char-empty"><strong>没有匹配的角色</strong><p>${charLabListFilter !== 'all' ? '当前筛选条件或搜索词下暂无角色。' : '顶部搜索词无匹配姓名、地区或职业。'}</p>${charLabListFilter !== 'all' ? '<button type="button" data-char-list-clear-filter>清除筛选</button>' : ''}</div>`)
      : `<div class="empty char-empty"><strong>还没有角色</strong><p>新建角色，上传、粘贴或用 Codex 生成一张参考图，再补全资料生成角色卡。</p><button type="button" class="primary" data-char-create>＋ 新建角色</button></div>`}
  </div>`;
}

function charSelectedCharacter() {
  return characterLabList.find(c => c.id === characterLabSelectedId) || null;
}

function charEditorHtml() {
  const c = charSelectedCharacter();
  if (!c) return charListHtml();
  const name = c.profile?.name || '未命名角色';
  const referenceIds = charReferenceIds(c);
  const hasReferences = referenceIds.length > 0;
  const card = c.card || null;
  const busy = charIsCardBusy();
  const sourceLabel = c.referenceSource === 'generated' ? 'Codex 生成' : c.referenceSource === 'path' ? '本地路径' : c.referenceSource === 'upload' ? '本地上传' : '未设置';
  const refCountLabel = referenceIds.length > 1 ? referenceIds.length + ' 张参考图' : sourceLabel;

  const activeTpl = charCardTemplateInfo(charLabCardTemplate);
  return `<div class="char-lab-detail">
    <div class="char-topbar-back">
      <button type="button" class="quiet" data-char-back>← 角色列表</button>
      <div class="actions">
        <button type="button" class="danger quiet" data-char-delete="${charEsc(c.id)}" ${busy ? 'disabled' : ''}>删除角色</button>
      </div>
    </div>
    <header class="char-detail-heading">
      <h2 data-char-title-display>${charEsc(name)}</h2>
      <p class="char-detail-sub">
        <span class="mono">${card ? charEsc(charCardTemplateBadge(card.template)) + ' · ' + charFormatTime(card.createdAt) : '草稿 · 尚未生成角色卡'}</span>
        <span class="badge ${hasReferences ? 'green' : 'gray'}">参考图：${charEsc(refCountLabel)}</span>
      </p>
    </header>
    <div class="char-steps-bar">
      <button type="button" class="char-step-pill ${charLabStep === 1 ? 'is-active' : ''}" data-char-step="1" ${busy ? 'disabled' : ''}><b class="mono">01</b> 参考图</button>
      <span class="char-step-line" aria-hidden="true"></span>
      <button type="button" class="char-step-pill ${charLabStep === 2 ? 'is-active' : ''}" data-char-step="2" ${busy || (!hasReferences && !card) ? 'disabled' : ''}><b class="mono">02</b> 基本信息与生成</button>
    </div>
    <div class="char-action-strip">
      <span class="char-strip-status" role="status">${charLabStep === 1 ? (hasReferences ? charEsc(refCountLabel) + ' · 已设置，可进入下一步' : '第 1 步：参考图必填（可多选，支持拖入或 Ctrl+V 粘贴）') : (hasReferences ? `确认 8 项资料并选择模板（当前：${charEsc(activeTpl.label)}），点击生成角色卡` : '设置参考图后才能重新生成')}</span>
      <div class="actions">
        ${charLabStep === 1
          ? `<button type="button" class="quiet" data-char-back>← 返回列表</button><button type="button" class="primary" data-char-step="2" ${busy || !hasReferences ? 'disabled' : ''}>下一步：基本信息 →</button>`
          : `<button type="button" class="quiet" data-char-step="1" ${busy ? 'disabled' : ''}>← 上一步：参考图</button><button type="button" class="primary" data-char-generate ${busy || !hasReferences ? 'disabled' : ''}>${charLabBusy.generating ? '生成中…' : '生成角色卡 →'}</button>`}
      </div>
    </div>
    ${charLabStep === 1 ? charStep1Html(c, sourceLabel, busy) : charStep2Html(c, sourceLabel, busy)}
  </div>`;
}

function charStep1Html(c, sourceLabel, busy) {
  const referenceIds = charReferenceIds(c);
  const hasReferences = referenceIds.length > 0;
  const refCountLabel = referenceIds.length > 1 ? referenceIds.length + ' 张参考图' : sourceLabel;
  return `<div class="char-workspace-grid">
    <div class="char-left-col">
      <section class="panel char-ref-card is-focused-step">
        <div class="char-card-head">
          <div>
            <h3>参考图来源 <span class="badge amber">必填</span></h3>
            <p>${charLabSettings.allowLocalImagePaths ? '同一角色可添加多张参考图：上传、Codex 生成或本地导入。' : '同一角色可添加多张参考图：本地上传或用 Codex 生成。'}</p>
          </div>
        </div>
        <div class="char-mode-tabs" role="group" aria-label="参考图来源方式">
          <button type="button" class="char-mode-tab ${charLabRefMode === 'upload' ? 'is-active' : ''}" data-char-ref-mode="upload" ${busy ? 'disabled' : ''}>上传</button>
          <button type="button" class="char-mode-tab ${charLabRefMode === 'generate' ? 'is-active' : ''}" data-char-ref-mode="generate" ${busy ? 'disabled' : ''}>Codex 生成</button>
          ${charLabSettings.allowLocalImagePaths ? `<button type="button" class="char-mode-tab ${charLabRefMode === 'path' ? 'is-active' : ''}" data-char-ref-mode="path" ${busy ? 'disabled' : ''}>本地路径</button>` : ''}
        </div>
        ${charLabRefMode === 'upload'
          ? `<button type="button" class="char-drop-zone" data-char-upload-ref data-char-drop="card-ref" ${busy ? 'disabled' : ''}>
              <strong>${charLabBusy.uploading ? '参考图上传中…' : (hasReferences ? '添加参考图' : '上传参考图')}</strong>
              <span>拖入、Ctrl+V 粘贴图片，或点击选择（可多选）</span>
              <small class="mono">PNG / JPG / WebP · 每张 ${charFormatBytes(charLabSettings.maxUploadBytes)} 内 · 最多 ${CHAR_MAX_REFERENCE_IMAGES} 张</small>
            </button>`
          : charLabRefMode === 'generate'
            ? `<div class="char-ref-gen-box">
                <div class="field">
                  <label for="char-ref-gen-prompt">角色提示词</label>
                  <textarea id="char-ref-gen-prompt" rows="4" data-char-ref-prompt placeholder="例如：日本女性，27 岁，短发，摄影师，米色背景，全身正面参考图。" ${busy ? 'disabled' : ''}>${charEsc(charLabRefPrompt)}</textarea>
                </div>
                <button type="button" class="primary wide" data-char-generate-ref ${busy || !charLabRefPrompt.trim() ? 'disabled' : ''}>${charLabBusy.generatingRef ? 'Codex 生成中…' : '生成参考图'}</button>
                <p class="caption">Codex 将生成 3:4 干净全身身份参考图，通常需 30–90 秒。</p>
              </div>`
            : `<div class="char-path-import-box">
                <div class="field">
                  <label for="char-ref-path-input">本机图片路径</label>
                  <input id="char-ref-path-input" type="text" data-char-ref-path value="${charEsc(charLabPathInput)}" placeholder="D:\\Pictures\\ref.png 或 ~/Pictures/ref.png" ${busy ? 'disabled' : ''}>
                </div>
                <button type="button" class="primary wide" data-char-import-ref ${busy || !charLabPathInput.trim() ? 'disabled' : ''}>${charLabBusy.importing ? '导入中…' : '导入本地图片'}</button>
                <p class="caption">由本机服务读取并复制进本地角色库，支持引号路径与 file://。</p>
              </div>`}
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple data-char-ref-input hidden>
        <p class="caption char-ref-copyright">仅支持成年角色；请使用你有权使用的参考图。</p>
      </section>
    </div>
    <section class="panel char-sheet-panel" aria-label="参考图预览">
      <div class="char-sheet-head">
        <div>
          <h3>参考图</h3>
          <p class="caption">${hasReferences ? charEsc(refCountLabel) + ' · 已设置' : '上传、生成或导入后显示于此'}</p>
        </div>
        ${hasReferences ? `<div class="actions"><span class="badge green">${referenceIds.length} 张</span><button type="button" class="danger quiet button-small" data-char-remove-ref ${busy ? 'disabled' : ''}>移除全部</button></div>` : ''}
      </div>
      <div class="char-ref-stage ${hasReferences ? '' : 'is-empty'}">
        ${hasReferences
          ? `<div class="char-ref-grid">${referenceIds.map((id, idx) => {
              const url = charImageUrl(id);
              return `<div class="char-ref-tile">
                <button type="button" class="char-zoom-trigger" data-char-zoom="${charEsc(url)}" data-char-zoom-title="角色参考图 ${idx + 1}" aria-label="放大查看角色参考图 ${idx + 1}"><img src="${charEsc(url)}" alt="角色参考图 ${idx + 1}"></button>
                <button type="button" class="char-ref-remove" data-char-remove-ref-one="${charEsc(id)}" ${busy ? 'disabled' : ''} aria-label="移除角色参考图 ${idx + 1}">移除</button>
              </div>`;
            }).join('')}</div>`
          : `<div class="char-blueprint-preview"><strong class="mono">REFERENCE</strong><p class="caption">同一角色的多张图，角度、光线和细节越全，生成越准。</p></div>`}
      </div>
    </section>
  </div>`;
}

function charStep2Html(c, sourceLabel, busy) {
  const referenceIds = charReferenceIds(c);
  const hasReferences = referenceIds.length > 0;
  const refCountLabel = referenceIds.length > 1 ? referenceIds.length + ' 张参考图' : sourceLabel;
  const card = c.card || null;
  const cardUrl = card ? charImageUrl(card.imageId) : '';
  const p = c.profile || {};
  const fields = typeof PROFILE_FIELDS !== 'undefined' ? PROFILE_FIELDS : [];
  const templates = typeof CARD_TEMPLATES !== 'undefined' ? CARD_TEMPLATES : [charCardTemplateInfo('classic')];
  const activeTpl = charCardTemplateInfo(charLabCardTemplate);
  const promptPreview = typeof buildCardPrompt === 'function' ? buildCardPrompt(p, c.notes, activeTpl.key) : '';

  return `<div class="char-workspace-grid">
    <div class="char-left-col">
      <section class="panel char-ref-card">
        <div class="char-card-head">
          <div>
            <h3>参考图</h3>
            <p>${hasReferences ? charEsc(refCountLabel) + '；更换后影响下次生成。' : '当前未设置参考图'}</p>
          </div>
          <button type="button" class="quiet button-small" data-char-step="1" ${busy ? 'disabled' : ''}>${hasReferences ? '更换' : '去设置'}</button>
        </div>
        <div class="char-ref-preview ${hasReferences ? 'char-ref-mini-multi' : ''}">
          ${hasReferences
            ? `<div class="char-ref-mini-grid">${referenceIds.map((id, idx) => {
                const url = charImageUrl(id);
                return `<div class="char-ref-tile"><button type="button" class="char-mini-thumb-btn" data-char-zoom="${charEsc(url)}" data-char-zoom-title="角色参考图 ${idx + 1}" aria-label="查看参考图 ${idx + 1} 大图"><img src="${charEsc(url)}" alt="角色参考图 ${idx + 1}"></button></div>`;
              }).join('')}</div><div><strong>${referenceIds.length} 张参考图</strong><small>${referenceIds.length > 1 ? '会一起用于下一次生成' : charEsc(sourceLabel)}</small></div>`
            : `<div class="char-ref-placeholder">未设置</div><div><strong>现有角色卡仍可查看</strong><small>设置参考图后可重新生成</small></div>`}
        </div>
        ${c.referencePrompt ? `<p class="caption" style="margin-top:8px">参考图提示词：${charEsc(c.referencePrompt)}</p>` : ''}
      </section>

      <section class="panel char-profile-card is-focused-step">
        <div class="char-card-head">
          <div>
            <h3>基本信息</h3>
            <p>Codex 参考参考图与提示词补全空字段，姓名按地区生成并避开已有角色。</p>
          </div>
          <button type="button" data-char-codex-complete ${busy ? 'disabled' : ''}>${charLabBusy.completing ? '补全中…' : 'Codex 补全'}</button>
        </div>
        <div class="char-profile-grid">
          ${fields.map(field => `<div class="field"><label for="char-f-${charEsc(field.key)}">${charEsc(field.label)}</label><input id="char-f-${charEsc(field.key)}" data-char-field="${charEsc(field.key)}" value="${charEsc(p[field.key] || '')}" placeholder="${charEsc(field.placeholder || '')}" ${charLabBusy.generating || charLabBusy.completing ? 'disabled' : ''}></div>`).join('')}
        </div>
        <div class="field" style="margin-top:12px">
          <label for="char-f-notes">补充要求</label>
          <textarea id="char-f-notes" rows="3" data-char-notes placeholder="例如：保留参考图的短发；职业感更强；不要戴多余饰品。" ${charLabBusy.generating || charLabBusy.completing ? 'disabled' : ''}>${charEsc(c.notes || '')}</textarea>
        </div>
        <p class="caption" style="margin-top:8px">补全只填空字段，不会覆盖已填内容。</p>
      </section>
    </div>

    <section class="panel char-sheet-panel" aria-label="角色卡模板与预览">
      <div class="char-sheet-head">
        <div>
          <h3>${charEsc(activeTpl.label)} · 角色卡</h3>
          <p class="caption mono">${card ? charEsc(p.name || '未命名角色') + ' · ' + charEsc(charCardTemplateBadge(card.template)) + ' · ' + charFormatTime(card.createdAt) : '选择卡面模板并生成，支持放大、复制或下载'}</p>
        </div>
        <div class="actions char-sheet-actions">
          <button type="button" class="primary button-small" data-char-generate ${busy || !hasReferences ? 'disabled' : ''}>${charLabBusy.generating ? '生成中…' : '生成角色卡'}</button>
          ${cardUrl ? `<button type="button" class="button-small" data-char-copy-img="${charEsc(cardUrl)}">复制图片</button><a class="button-link button-small" href="${charEsc(cardUrl)}" download="${charEsc((p.name || 'character') + '-card.png')}">下载 PNG</a>` : ''}
        </div>
      </div>
      <div class="char-card-templates-wrap" data-char-templates-wrap>
        <div class="char-card-templates" role="group" aria-label="角色卡模板">
          ${templates.map(item => `<button type="button" class="char-card-template ${activeTpl.key === item.key ? 'is-active' : ''}" data-char-card-template="${charEsc(item.key)}" aria-pressed="${activeTpl.key === item.key}" ${busy ? 'disabled' : ''}>
            <div class="char-card-template-visual">${charTemplateDiagramSvg(item.key)}</div>
            <strong>${charEsc(item.label)}</strong>
            <span class="char-card-template-hint">${charEsc(item.hint)}</span>
          </button>`).join('')}
        </div>
        <div class="char-template-popover" data-char-template-popover hidden></div>
        <p class="caption char-template-note">悬停或聚焦模板查看版式示意；三套模板统一使用经典素色运动装，生成前可随时切换。</p>
      </div>
      <div class="char-sheet-stage">${characterLabStageHtml(c, card, cardUrl, charLabBusy.generating, activeTpl.key)}</div>
      <details class="char-prompt-details">
        <summary>查看角色卡生成提示词</summary>
        <pre class="char-prompt-pre">${charEsc(promptPreview)}</pre>
      </details>
    </section>
  </div>`;
}

function charAssetsPanelHtml() {
  const total = charAssetTotalCount();
  const types = typeof ASSET_TYPES !== 'undefined' ? ASSET_TYPES : [];
  const busy = charIsAssetBusy();
  const hasRefs = charAssetRefIds.length > 0;
  const pendingCount = types.filter(t => charAssetSelectedTypes[t.key] && charAssetDrafts?.[t.key] && charAssetGenStatus[t.key] !== 'saved').length;
  const selectedTypes = types.filter(t => charAssetSelectedTypes[t.key]);

  if (!charAssetLoaded) {
    return `<div class="loading">正在读取素材库…</div>`;
  }
  if (charAssetLoadError) {
    return `<div class="empty char-empty"><strong>素材库读取失败</strong><p>${charEsc(charAssetLoadError)}</p><button type="button" class="primary" data-char-assets-reload>重试</button></div>`;
  }

  return `<div class="char-assets-wrap">
    <div class="char-subtabs">
      <button type="button" class="char-subtab ${charAssetSubTab === 'ingest' ? 'is-active' : ''}" data-char-asset-subtab="ingest">入库解析</button>
      <button type="button" class="char-subtab ${charAssetSubTab === 'library' ? 'is-active' : ''}" data-char-asset-subtab="library">素材库 <span class="mono">${total}</span></button>
    </div>
    ${charAssetSubTab === 'ingest' ? `<div class="char-workspace-grid">
      <div class="char-left-col">
        <section class="panel">
          <div class="char-card-head">
            <div>
              <h3>参考图 <span class="badge amber">必填</span></h3>
              <p>同一角色的多张图一起解析；第一张是主参考，姿势以它为准，其他图辅助确认细节。</p>
            </div>
          </div>
          ${hasRefs
            ? `<div class="char-ref-grid">
                ${charAssetRefIds.map((id, idx) => {
                  const refUrl = charAssetRefImageUrl(id);
                  return `<div class="char-ref-tile">
                    <button type="button" class="char-zoom-trigger" data-char-zoom="${charEsc(refUrl)}" data-char-zoom-title="素材参考图 ${idx + 1}" aria-label="放大查看素材参考图 ${idx + 1}"><img src="${charEsc(refUrl)}" alt="素材参考图 ${idx + 1}"></button>
                    ${idx === 0
                      ? `<span class="char-ref-primary is-current">主参考</span>`
                      : `<button type="button" class="char-ref-primary" data-char-asset-set-primary="${charEsc(id)}" ${busy ? 'disabled' : ''}>设为主参考</button>`}
                    <button type="button" class="char-ref-remove" data-char-asset-remove-ref-one="${charEsc(id)}" ${busy ? 'disabled' : ''} aria-label="移除素材参考图 ${idx + 1}">移除</button>
                  </div>`;
                }).join('')}
              </div>
              <div class="char-ref-summary-bar">
                <span class="caption mono">${charAssetRefIds.length} 张参考图</span>
                <button type="button" class="danger quiet button-small" data-char-asset-remove-ref ${busy ? 'disabled' : ''}>移除全部</button>
              </div>`
            : ''}
          <button type="button" class="char-drop-zone" data-char-asset-upload data-char-drop="asset-ref" ${busy ? 'disabled' : ''}>
            <strong>${charAssetUploading ? '参考图上传中…' : (hasRefs ? '添加参考图' : '上传参考图')}</strong>
            <span>拖入、Ctrl+V 粘贴图片，或点击选择（可多选）</span>
            <small class="mono">PNG / JPG / WebP · 每张 ${charFormatBytes(charLabSettings.maxUploadBytes)} 内 · 最多 ${CHAR_MAX_REFERENCE_IMAGES} 张</small>
          </button>
          <input type="file" accept="image/png,image/jpeg,image/webp" multiple data-char-asset-file hidden>
          ${charLabSettings.allowRemoteImageFetch ? `<div class="char-url-fetch-row">
            <label class="sr-only" for="char-asset-url">粘贴图片 URL</label>
            <input id="char-asset-url" type="url" data-char-asset-url value="${charEsc(charAssetUrlInput)}" placeholder="或粘贴 http/https 图片链接" ${busy ? 'disabled' : ''}>
            <button type="button" data-char-asset-fetch ${busy || !charAssetUrlInput.trim() ? 'disabled' : ''}>${charAssetFetching ? '抓取中…' : '抓取'}</button>
          </div>` : ''}
          <p class="caption char-ref-copyright">仅支持 PNG / JPG / WebP，每张 ${charFormatBytes(charLabSettings.maxUploadBytes)} 内，最多 ${CHAR_MAX_REFERENCE_IMAGES} 张；请使用你有权使用的参考图。</p>
        </section>

        <section class="panel">
          <div class="char-card-head">
            <div>
              <h3>入库类型</h3>
              <p>服装包含整套鞋履，鞋履另拆一份用于替换。</p>
            </div>
          </div>
          <div class="char-check-list">
            ${types.map(t => `<label class="char-check-card ${charAssetSelectedTypes[t.key] ? 'is-checked' : ''}">
              <input type="checkbox" data-char-asset-type="${charEsc(t.key)}" ${charAssetSelectedTypes[t.key] ? 'checked' : ''} ${busy ? 'disabled' : ''}>
              <span><strong>${charEsc(t.label)}</strong><small>${charEsc(t.hint)}</small></span>
            </label>`).join('')}
          </div>
          <button type="button" class="primary wide" style="margin-top:12px" data-char-asset-analyze ${!hasRefs || busy ? 'disabled' : ''}>${charAssetAnalyzing ? 'Codex 解析中…' : '解析参考图'}</button>
          <p class="caption" style="margin-top:8px">${!hasRefs ? '先上传或抓取一张参考图；可以一次放多张。' : charAssetAnalyzing ? 'Codex 正在结构化解析，通常需 20–40 秒。' : '解析约 20–40 秒；同一角色的多张图会一起解析；解析后可逐项修改描述和 prompt。'}</p>
        </section>
      </div>

      <section class="panel">
        <div class="char-sheet-head">
          <div>
            <h3>解析结果与白底生图</h3>
            <p class="caption">${charEsc(charAssetAnalysis?.summary || '解析后在此校对字段并生成 3:4 白底素材图入库。')}</p>
          </div>
          ${charAssetAnalysis && pendingCount > 0 ? `<button type="button" class="primary button-small" data-char-asset-gen-all ${busy ? 'disabled' : ''}>${charAssetGeneratingAll ? '批量生成中…' : '生成选中 ' + pendingCount + ' 项'}</button>` : ''}
        </div>
        ${!charAssetAnalysis
          ? `<div class="char-blueprint-preview"><strong class="mono">ASSET ANALYSIS</strong><p class="caption">${hasRefs ? '点击左侧「解析参考图」提取发型、服装、鞋履与姿势。' : '先在左侧上传或抓取参考图（可多张）。'}</p></div>`
          : selectedTypes.length
            ? `<div class="char-analyze-grid">${selectedTypes.map(t => charAssetDraftCardHtml(t.key)).join('')}</div>`
            : `<p class="caption">至少勾选一类需要入库的素材。</p>`}
      </section>
    </div>` : charAssetsLibraryHtml()}
  </div>`;
}

function charAssetDraftCardHtml(type) {
  const draft = charAssetDrafts?.[type];
  if (!draft) return '';
  const state = charAssetGenStatus[type] || 'idle';
  const entry = state === 'saved' ? (charAssetData?.[type]?.items || [])[0] : null;
  const defs = (typeof ASSET_FIELD_DEFS !== 'undefined' ? ASSET_FIELD_DEFS[type] : []) || [];
  const busy = charIsAssetBusy();
  const label = charAssetTypeLabel(type);

  if (entry) {
    const imgSrc = charAssetMediaUrl(type, entry, false);
    return `<article class="char-analyze-card">
      <div class="char-analyze-head"><strong>${charEsc(label)} · 已入库</strong><button type="button" class="quiet button-small" data-char-asset-detail="${charEsc(type)}:${charEsc(entry.id)}">查看详情</button></div>
      <div class="char-analyze-saved">
        <button type="button" class="char-zoom-trigger" data-char-asset-detail="${charEsc(type)}:${charEsc(entry.id)}" aria-label="查看 ${charEsc(entry.name || label)}"><img src="${charEsc(imgSrc)}" alt="${charEsc(entry.name || label)}"></button>
        <strong>${charEsc(entry.name || '未命名')}</strong>
        <p class="caption">${charEsc(entry.desc || '')}</p>
        <div class="char-tag-row">${(entry.tags || []).map(tag => `<span class="badge gray">${charEsc(tag)}</span>`).join('')}</div>
      </div>
    </article>`;
  }

  return `<article class="char-analyze-card">
    <div class="char-analyze-head"><strong>${charEsc(label)}</strong><span class="badge ${state === 'error' ? 'red' : state === 'generating' ? 'amber' : 'gray'}">${state === 'generating' ? '生成中…' : state === 'error' ? '生成失败' : '待生成'}</span></div>
    <div class="char-analyze-fields">
      <div class="field"><label for="char-ad-${type}-name">中文名</label><input id="char-ad-${type}-name" data-char-draft-type="${type}" data-char-draft-key="name" value="${charEsc(draft.name || '')}" ${busy ? 'disabled' : ''}></div>
      <div class="field"><label for="char-ad-${type}-nameEn">英文名</label><input id="char-ad-${type}-nameEn" data-char-draft-type="${type}" data-char-draft-key="nameEn" value="${charEsc(draft.nameEn || '')}" ${busy ? 'disabled' : ''}></div>
      <div class="field span-two"><label for="char-ad-${type}-desc">描述</label><textarea id="char-ad-${type}-desc" rows="2" data-char-draft-type="${type}" data-char-draft-key="desc" ${busy ? 'disabled' : ''}>${charEsc(draft.desc || '')}</textarea></div>
      <div class="field span-two"><label for="char-ad-${type}-prompt">Prompt</label><textarea id="char-ad-${type}-prompt" rows="2" data-char-draft-type="${type}" data-char-draft-key="prompt" ${busy ? 'disabled' : ''}>${charEsc(draft.prompt || '')}</textarea></div>
      <div class="field span-two"><label for="char-ad-${type}-tags">标签（顿号/逗号分隔）</label><input id="char-ad-${type}-tags" data-char-draft-type="${type}" data-char-draft-key="tags" value="${charEsc((draft.tags || []).join('、'))}" ${busy ? 'disabled' : ''}></div>
      ${defs.map(def => {
        const val = draft.fields?.[def.key];
        const display = def.multi ? (Array.isArray(val) ? val.join('、') : '') : (val || '');
        return `<div class="field ${def.multi ? 'span-two' : ''}"><label for="char-ad-${type}-f-${def.key}">${charEsc(def.label)}</label><input id="char-ad-${type}-f-${def.key}" data-char-draft-type="${type}" data-char-draft-field="${charEsc(def.key)}" data-char-draft-multi="${def.multi ? '1' : '0'}" value="${charEsc(display)}" ${busy ? 'disabled' : ''}></div>`;
      }).join('')}
    </div>
    <button type="button" class="primary wide" style="margin-top:10px" data-char-asset-gen-one="${type}" ${busy || !charAssetRefIds.length || state === 'generating' ? 'disabled' : ''}>${state === 'generating' ? '生成中…' : state === 'error' ? '重试生成' : '生成白底素材图'}</button>
    ${charAssetGenErrors[type] ? `<p class="char-inline-error">${charEsc(charAssetGenErrors[type])}</p>` : ''}
  </article>`;
}

function charAssetsLibraryHtml() {
  const types = typeof ASSET_TYPES !== 'undefined' ? ASSET_TYPES : [];
  const total = charAssetTotalCount();
  const items = [];
  for (const t of types) {
    for (const item of charAssetData?.[t.key]?.items || []) {
      items.push({ ...item, type: t.key });
    }
  }
  items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  const filtered = items.filter(item => {
    if (charAssetFilter !== 'all' && item.type !== charAssetFilter) return false;
    if (!q) return true;
    return [item.name, item.nameEn, item.desc, item.prompt, (item.tags || []).join(' ')].join(' ').toLowerCase().includes(q);
  });

  return `<div>
    <div class="char-list-toolbar">
      <div class="filters" role="group" aria-label="素材类别筛选">
        <button type="button" class="${charAssetFilter === 'all' ? 'selected' : ''}" data-char-asset-filter="all">全部 ${total}</button>
        ${types.map(t => `<button type="button" class="${charAssetFilter === t.key ? 'selected' : ''}" data-char-asset-filter="${t.key}">${charEsc(t.label)} ${(charAssetData?.[t.key]?.items || []).length}</button>`).join('')}
      </div>
      ${charAssetLibraryDir ? `<details class="path-disclosure"><summary>素材库目录</summary><div class="char-path-row"><code class="mono">${charEsc(charAssetLibraryDir)}</code><button type="button" class="quiet button-small" data-char-copy-text="${charEsc(charAssetLibraryDir)}" data-char-copy-msg="已复制素材库目录">复制</button></div></details>` : ''}
    </div>
    ${filtered.length
      ? `<div class="char-asset-grid">${filtered.map(item => {
          const thumbSrc = charAssetMediaUrl(item.type, item, Boolean(item.thumb));
          return `<article class="char-asset-card">
            <button type="button" class="char-asset-card-btn" data-char-asset-detail="${charEsc(item.type)}:${charEsc(item.id)}">
              <div class="char-asset-cover"><img src="${charEsc(thumbSrc)}" alt="${charEsc(item.name || '素材')}" loading="lazy"></div>
              <div class="char-asset-body">
                <div class="char-asset-title"><strong>${charEsc(item.name || '未命名')}</strong><span class="badge gray">${charEsc(charAssetTypeLabel(item.type))}</span></div>
                <div class="char-tag-row">${(item.tags || []).slice(0, 4).map(tag => `<span class="badge gray">${charEsc(tag)}</span>`).join('')}</div>
              </div>
            </button>
          </article>`;
        }).join('')}</div>`
      : `<div class="empty char-empty"><strong>${total ? '没有匹配的素材' : '素材库还是空的'}</strong><p>${total ? '切换类别或清除顶部搜索词试试。' : '切换到「入库解析」上传一张参考图，即可拆分并生成第一批白底素材。'}</p>${total ? '' : '<button type="button" class="primary" data-char-asset-subtab="ingest">前往入库解析</button>'}</div>`}
  </div>`;
}

function charFindAssetItem(type, id) {
  return (charAssetData?.[type]?.items || []).find(item => item.id === id) || null;
}

function charOpenAssetDetailModal(type, id) {
  const item = charFindAssetItem(type, id);
  if (!item || typeof modal !== 'function') return;
  const imgSrc = charAssetMediaUrl(type, item, false);
  const defs = (typeof ASSET_FIELD_DEFS !== 'undefined' ? ASSET_FIELD_DEFS[type] : []) || [];
  const fieldRows = defs.map(def => {
    const val = item.fields?.[def.key];
    const display = Array.isArray(val) ? val.filter(Boolean).join('、') : (val || '');
    return display ? `<div class="char-detail-kv"><span>${charEsc(def.label)}</span><strong>${charEsc(display)}</strong></div>` : '';
  }).filter(Boolean).join('');

  modal(
    `<div class="char-asset-modal-layout">`
    + `<div class="char-asset-modal-media"><img src="${charEsc(imgSrc)}" alt="${charEsc(item.name || '素材')}"></div>`
    + `<div class="char-asset-modal-info">`
    + `<div class="eyebrow">${charEsc(charAssetTypeLabel(type))}</div>`
    + `<h2>${charEsc(item.name || '未命名')}</h2>`
    + (item.nameEn ? `<p class="caption mono">${charEsc(item.nameEn)}</p>` : '')
    + (item.desc ? `<p style="margin-top:10px">${charEsc(item.desc)}</p>` : '')
    + (item.tags?.length ? `<div class="char-tag-row" style="margin-top:8px">${item.tags.map(t => `<span class="badge gray">${charEsc(t)}</span>`).join('')}</div>` : '')
    + (fieldRows ? `<div class="char-detail-kv-list">${fieldRows}</div>` : '')
    + (item.prompt ? `<details class="char-prompt-details" open><summary>英文 Prompt 片段</summary><pre class="char-prompt-pre">${charEsc(item.prompt)}</pre></details>` : '')
    + (item.source?.images?.length > 1 ? `<p class="caption" style="margin-top:8px">参考图来源：共 ${item.source.images.length} 张同角色参考图</p>` : '')
    + (item.source?.url ? `<p class="caption" style="margin-top:8px">来源：${charEsc(item.source.url)}</p>` : '')
    + `<p class="caption" style="margin-top:6px">入库于 ${charFormatTime(item.createdAt)}</p>`
    + `</div></div>`
    + `<div class="modal-footer">`
    + `<button type="button" data-char-copy-img="${charEsc(imgSrc)}">复制图片</button>`
    + (item.prompt ? `<button type="button" data-char-copy-text="${charEsc(item.prompt)}" data-char-copy-msg="已复制 Prompt">复制 Prompt</button>` : '')
    + `<button type="button" class="danger" data-char-asset-delete="${charEsc(type)}:${charEsc(item.id)}">删除素材</button>`
    + `<button type="button" data-action="close-modal">关闭</button>`
    + `</div>`
  );
}

function charStripImageExt(name) {
  return String(name || '').trim().replace(/\.(png|jpe?g|webp)$/i, '').trim();
}

function charRenderOrigin(r) {
  return r?.origin === 'uploaded' ? 'uploaded' : 'generated';
}

function charRenderOriginLabel(r) {
  return charRenderOrigin(r) === 'uploaded' ? '本地上传' : 'AI生成';
}

function charRenderDisplayName(r) {
  if (!r) return '';
  return (r.title || '').trim()
    || (r.characterName || '').trim()
    || charStripImageExt(r.originalFileName)
    || (charRenderOrigin(r) === 'uploaded' ? '本地成品图' : '原创角色');
}

function charRenderDimsText(r) {
  return r && Number(r.width) > 0 && Number(r.height) > 0 ? `${r.width}×${r.height}` : '';
}

function charRenderCaptionText(r) {
  if (!r) return '';
  const parts = [charRenderDisplayName(r)];
  if (r.characterName && r.title && r.characterName !== r.title) parts.push('角色：' + r.characterName);
  const dims = charRenderDimsText(r);
  if (dims) parts.push(dims);
  if (r.createdAt) parts.push(charFormatTime(r.createdAt));
  return parts.join(' · ');
}

async function charReadImageDimensions(fileOrBlob) {
  let width = 0;
  let height = 0;
  try {
    const bmp = await createImageBitmap(fileOrBlob);
    width = bmp.width;
    height = bmp.height;
    bmp.close();
  } catch {}
  return { width, height };
}

function charOpenRenderEditModal(renderId) {
  const target = charLabRenders.find(r => r.id === renderId);
  if (!target || typeof modal !== 'function') return;
  const sortedChars = charSortedList();
  const originLabel = charRenderOriginLabel(target);
  const dims = charRenderDimsText(target);
  modal(
    `<div class="modal-head"><h3>编辑角色图资产</h3></div>`
    + `<div class="char-render-edit-body">`
    + `<div class="char-render-edit-preview"><img src="${charEsc(charImageUrl(target.imageId))}" alt="${charEsc(charRenderDisplayName(target))}"><div class="caption">${charEsc(originLabel)}${dims ? ' · ' + charEsc(dims) : ''}${target.originalFileName ? ' · ' + charEsc(target.originalFileName) : ''}</div></div>`
    + `<div class="char-render-edit-form">`
    + `<div class="field"><label for="char-render-edit-title">名称 / 标签</label><input id="char-render-edit-title" type="text" maxlength="120" value="${charEsc(target.title || '')}" placeholder="${charEsc(target.characterName || charStripImageExt(target.originalFileName) || '输入名称或标签')}"></div>`
    + `<div class="field"><label for="char-render-edit-char">关联角色（可选）</label><select id="char-render-edit-char"><option value="">不关联角色（独立资产）</option>${sortedChars.map(c => `<option value="${charEsc(c.id)}" ${target.characterId === c.id ? 'selected' : ''}>${charEsc(c.profile?.name || '未命名角色')}</option>`).join('')}</select></div>`
    + `<div class="field"><label for="char-render-edit-notes">备注说明</label><textarea id="char-render-edit-notes" rows="3" placeholder="记录用途、服装、场景或授权信息">${charEsc(target.notes || '')}</textarea></div>`
    + `</div></div>`
    + `<div class="modal-footer">`
    + `<button type="button" class="primary" data-char-render-edit-save="${charEsc(target.id)}">保存修改</button>`
    + `<button type="button" data-action="close-modal">取消</button>`
    + `</div>`
  );
}

function charRenderPanelHtml() {
  const sortedChars = charSortedList();
  const charsWithImg = sortedChars.filter(c => c.card?.imageId || charReferenceIds(c).length > 0);
  const chosenChar = charsWithImg.find(c => c.id === charRenderCharacterId) || null;
  const referenceId = chosenChar ? (chosenChar.card?.imageId || charReferenceIds(chosenChar)[0] || '') : charRenderUploadId;
  const refLabel = chosenChar ? ('角色卡 · ' + (chosenChar.profile?.name || '未命名')) : charRenderUploadId ? '上传参考图' : '未选择（自由生成）';
  const directChar = sortedChars.find(c => c.id === charRenderDirectCharId) || null;
  const types = typeof ASSET_TYPES !== 'undefined' ? ASSET_TYPES : [];
  const selectedEntries = Object.fromEntries(types.map(t => [t.key, charFindAssetItem(t.key, charRenderSelected[t.key])]));
  const selectedCount = Object.values(selectedEntries).filter(Boolean).length;
  const uploadedCount = charLabRenders.filter(r => charRenderOrigin(r) === 'uploaded').length;
  const generatedCount = charLabRenders.length - uploadedCount;
  const filteredRenders = charLabRenders.filter(r => {
    if (charRenderFilterOrigin !== 'all' && charRenderOrigin(r) !== charRenderFilterOrigin) return false;
    if (charRenderFilterCharId === '__none__') return !r.characterId;
    if (charRenderFilterCharId && r.characterId !== charRenderFilterCharId) return false;
    return true;
  });
  const activeRender = charLabRenders.find(r => r.id === charRenderActiveId) || filteredRenders[0] || charLabRenders[0] || null;
  const activeUrl = activeRender ? charImageUrl(activeRender.imageId) : '';
  const activeOrigin = activeRender ? charRenderOrigin(activeRender) : '';
  const busy = charRenderGenerating || charRenderUploading || charRenderDirectUploading;

  return `<div class="char-workspace-grid">
    <div class="char-left-col">
      <section class="panel char-render-mode-panel">
        <div class="char-mode-tabs" role="group" aria-label="角色图入库方式">
          <button type="button" class="char-mode-tab ${charRenderPanelMode === 'generate' ? 'is-active' : ''}" data-char-render-panel-mode="generate" ${charRenderGenerating ? 'disabled' : ''}>AI 生成角色图</button>
          <button type="button" class="char-mode-tab ${charRenderPanelMode === 'upload' ? 'is-active' : ''}" data-char-render-panel-mode="upload" ${charRenderGenerating ? 'disabled' : ''}>上传成品图（直接入库）</button>
        </div>
      </section>

      ${charRenderPanelMode === 'upload'
        ? `<section class="panel">
            <div class="char-card-head">
              <div>
                <h3>直接上传成品图 <span class="badge jade">免生成</span></h3>
                <p>本地已做好的角色图无需再次生成，支持单张或批量上传，任意比例直接作为角色图资产入库。</p>
              </div>
            </div>
            <button type="button" class="char-drop-zone" data-char-render-direct-upload data-char-drop="render-direct" ${busy ? 'disabled' : ''}>
              <strong>${charRenderDirectUploading ? '正在上传入库…' : '选择或拖入本地成品图'}</strong>
              <span>支持多选批量拖入、Ctrl+V 粘贴或点击选择</span>
              <small class="mono">PNG / JPG / WebP · 单张 ${charFormatBytes(charLabSettings.maxUploadBytes)} 内 · 任意比例</small>
            </button>
            <input type="file" multiple accept="image/png,image/jpeg,image/webp" data-char-render-direct-file hidden>
          </section>

          <section class="panel">
            <div class="char-card-head">
              <div>
                <h3>资产归属与信息 <span class="badge gray">可选</span></h3>
                <p>可先选定归属角色或填写备注，随后批量上传的成品图都会自动带上这些信息。</p>
              </div>
            </div>
            ${sortedChars.length
              ? `<div class="char-source-chars">${sortedChars.map(c => {
                  const imgId = c.card?.imageId || charReferenceIds(c)[0] || '';
                  const img = imgId ? charImageUrl(imgId) : '';
                  const nm = c.profile?.name || '未命名';
                  return `<button type="button" class="char-source-char ${charRenderDirectCharId === c.id ? 'is-active' : ''}" data-char-render-direct-char="${charEsc(c.id)}" ${busy ? 'disabled' : ''}>${img ? `<img src="${charEsc(img)}" alt="${charEsc(nm)}" loading="lazy">` : `<span class="char-source-char-blank" aria-hidden="true">${charEsc(nm.slice(0, 1))}</span>`}<span>${charEsc(nm)}</span></button>`;
                }).join('')}</div>`
              : `<p class="caption">暂无角色卡，可直接作为独立角色图资产上传，后续随时可编辑归属。</p>`}
            <div class="char-render-current-ref">
              <span class="caption">归属角色：<strong>${charEsc(directChar ? (directChar.profile?.name || '未命名') : '不关联（独立角色图）')}</strong></span>
              ${directChar ? `<button type="button" class="quiet button-small" data-char-render-direct-clear-char ${busy ? 'disabled' : ''}>清除归属</button>` : ''}
            </div>
            <div class="field" style="margin-top:12px">
              <label for="char-render-direct-title">名称 / 标签（选填）</label>
              <input id="char-render-direct-title" type="text" maxlength="120" data-char-render-direct-title value="${charEsc(charRenderDirectTitle)}" placeholder="留空默认使用文件名（批量上传时自动编号）" ${busy ? 'disabled' : ''}>
            </div>
            <div class="field" style="margin-top:10px">
              <label for="char-render-direct-notes">备注说明（选填）</label>
              <textarea id="char-render-direct-notes" rows="3" data-char-render-direct-notes placeholder="例如：商业定妆成片、茶室光线版、可直接供海外广告参考使用。" ${busy ? 'disabled' : ''}>${charEsc(charRenderDirectNotes)}</textarea>
            </div>
          </section>`
        : `<section class="panel">
            <div class="char-card-head">
              <div>
                <h3>角色参考 <span class="badge gray">可选</span></h3>
                <p>选角色卡或上传参考图用于 AI 生成；不选也可以直接生成原创角色。</p>
              </div>
            </div>
            <div class="char-mode-tabs" role="group" aria-label="角色参考来源">
              <button type="button" class="char-mode-tab ${charRenderSourceMode === 'character' ? 'is-active' : ''}" data-char-render-mode="character" ${charRenderGenerating ? 'disabled' : ''}>选择角色卡</button>
              <button type="button" class="char-mode-tab ${charRenderSourceMode === 'upload' ? 'is-active' : ''}" data-char-render-mode="upload" ${charRenderGenerating ? 'disabled' : ''}>上传参考图</button>
            </div>
            ${charRenderSourceMode === 'character'
              ? (charsWithImg.length
                  ? `<div class="char-source-chars">${charsWithImg.map(c => {
                      const img = charImageUrl(c.card?.imageId || charReferenceIds(c)[0]);
                      const nm = c.profile?.name || '未命名';
                      return `<button type="button" class="char-source-char ${charRenderCharacterId === c.id ? 'is-active' : ''}" data-char-render-pick-char="${charEsc(c.id)}" ${charRenderGenerating ? 'disabled' : ''}><img src="${charEsc(img)}" alt="${charEsc(nm)}" loading="lazy"><span>${charEsc(nm)}</span></button>`;
                    }).join('')}</div>`
                  : `<p class="caption">角色库还没有可用图片，可切换「上传参考图」或只填写下方的素材与场景。</p>`)
              : (charRenderUploadId
                  ? `<div class="char-asset-ref-preview">
                      <button type="button" class="char-zoom-trigger" data-char-zoom="${charEsc(charImageUrl(charRenderUploadId))}" data-char-zoom-title="角色图参考"><img src="${charEsc(charImageUrl(charRenderUploadId))}" alt="上传参考"></button>
                      <div class="char-asset-ref-bar">
                        <button type="button" class="quiet button-small" data-char-render-upload ${busy ? 'disabled' : ''}>更换</button>
                        <button type="button" class="danger quiet button-small" data-char-render-clear-ref ${busy ? 'disabled' : ''}>移除</button>
                      </div>
                    </div>`
                  : `<button type="button" class="char-drop-zone" data-char-render-upload data-char-drop="render-ref" ${busy ? 'disabled' : ''}>
                      <strong>${charRenderUploading ? '上传中…' : '上传参考图片（用于生成）'}</strong>
                      <span>拖入、Ctrl+V 粘贴或点击选择</span>
                      <small class="mono">PNG / JPG / WebP · ${charFormatBytes(charLabSettings.maxUploadBytes)} 内</small>
                    </button>`)}
            <input type="file" accept="image/png,image/jpeg,image/webp" data-char-render-file hidden>
            <div class="char-render-current-ref">
              <span class="caption">当前参考：<strong>${charEsc(refLabel)}</strong></span>
              ${(referenceId || charRenderUploadId) ? `<button type="button" class="quiet button-small" data-char-render-clear-ref ${charRenderGenerating ? 'disabled' : ''}>清除参考</button>` : ''}
            </div>
          </section>

          <section class="panel">
            <div class="char-card-head">
              <div>
                <h3>素材搭配 <span class="badge gray">${selectedCount ? '已选 ' + selectedCount : '可选'}</span></h3>
                <p>发型 / 服装 / 鞋履 / 姿势各选一个，选中的素材图会随角色参考图一起作为图片附件发送；服装自带鞋履，默认不选鞋。</p>
              </div>
            </div>
            ${selectedCount ? `<div class="char-render-selected-chips" aria-label="已选素材">
              ${types.map(t => {
                const picked = selectedEntries[t.key];
                if (!picked) return '';
                return `<button type="button" class="char-render-chip" data-char-render-clear-asset="${t.key}" ${charRenderGenerating ? 'disabled' : ''} title="点击取消选中">${charEsc(t.label)}：${charEsc(picked.name || t.label)} <span aria-hidden="true">×</span></button>`;
              }).join('')}
            </div>` : ''}
            <div class="char-mode-tabs" role="group" aria-label="素材类别切换">
              ${types.map(t => {
                const count = (charAssetData?.[t.key]?.items || []).length;
                const hasPicked = Boolean(selectedEntries[t.key]);
                const isActive = charRenderAssetTab === t.key;
                return `<button type="button" class="char-mode-tab ${isActive ? 'is-active' : ''}" data-char-render-asset-tab="${t.key}" aria-pressed="${isActive}" ${charRenderGenerating ? 'disabled' : ''}>${hasPicked ? '<span class="char-render-tab-dot" aria-hidden="true"></span>' : ''}${charEsc(t.label)} <span class="mono">${count}</span></button>`;
              }).join('')}
            </div>
            ${(() => {
              const activeType = types.find(t => t.key === charRenderAssetTab) || types[0];
              if (!activeType) return '';
              const list = charAssetData?.[activeType.key]?.items || [];
              const picked = selectedEntries[activeType.key];
              return `<div class="char-asset-pick-group">
                <div class="char-asset-pick-head">
                  <strong>${charEsc(activeType.label)}（${list.length}）</strong>
                  ${picked ? `<button type="button" class="quiet button-small" data-char-render-clear-asset="${activeType.key}" ${charRenderGenerating ? 'disabled' : ''}>清除（${charEsc(picked.name || activeType.label)}）</button>` : '<span class="caption">每类最多显示两行，更多可滚动</span>'}
                </div>
                ${list.length
                  ? `<div class="char-asset-strip">${list.map(item => `<button type="button" class="char-pick-item ${charRenderSelected[activeType.key] === item.id ? 'is-active' : ''}" data-char-render-pick-asset="${activeType.key}:${charEsc(item.id)}" ${charRenderGenerating ? 'disabled' : ''} title="${charEsc(item.name || activeType.label)}"><img src="${charEsc(charAssetMediaUrl(activeType.key, item, Boolean(item.thumb)))}" alt="${charEsc(item.name || activeType.label)}" loading="lazy"><span>${charEsc(item.name || '未命名')}</span></button>`).join('')}</div>`
                  : `<p class="caption">暂无${charEsc(activeType.label)}素材，可先前往「素材库」解析入库。</p>`}
              </div>`;
            })()}
          </section>

          <section class="panel">
            <div class="field">
              <label for="char-render-notes">场景、光线与补充说明（选填）</label>
              <textarea id="char-render-notes" rows="3" data-char-render-notes placeholder="例如：傍晚茶室窗边自然光，手持素色茶杯，表情温和放松。" ${charRenderGenerating ? 'disabled' : ''}>${charEsc(charRenderNotes)}</textarea>
            </div>
            <button type="button" class="primary wide" style="margin-top:12px" data-char-render-generate ${busy ? 'disabled' : ''}>${charRenderGenerating ? 'Codex 正在生成角色图…' : '生成 3:4 角色图'}</button>
          </section>`}
    </div>

    <div class="char-left-col">
      <section class="panel char-sheet-panel">
        <div class="char-sheet-head">
          <div>
            <div class="char-render-title-row">
              <h3>角色图</h3>
              ${activeRender ? `<span class="badge ${activeOrigin === 'uploaded' ? 'jade' : 'gray'}">${charRenderOriginLabel(activeRender)}</span>` : ''}
            </div>
            <p class="caption">${activeRender ? charEsc(charRenderCaptionText(activeRender)) : '可从左侧生成 3:4 角色图，或直接上传本地成品图入库'}</p>
          </div>
          <div class="actions">
            <button type="button" class="${charRenderPanelMode === 'upload' ? 'primary ' : ''}button-small" data-char-render-quick-upload ${busy ? 'disabled' : ''}>${charRenderDirectUploading ? '上传中…' : '上传成品图'}</button>
            ${charRenderPanelMode === 'generate' ? `<button type="button" class="primary button-small" data-char-render-generate ${busy ? 'disabled' : ''}>${charRenderGenerating ? '生成中…' : '生成角色图'}</button>` : ''}
            ${activeRender ? `<button type="button" class="button-small" data-char-render-edit="${charEsc(activeRender.id)}">编辑信息</button>` : ''}
            ${activeUrl ? `<button type="button" class="button-small" data-char-copy-img="${charEsc(activeUrl)}">复制图片</button><a class="button-link button-small" href="${charEsc(activeUrl)}" download="${charEsc((charRenderDisplayName(activeRender) || 'character') + '-render.png')}">下载图片</a>` : ''}
          </div>
          <input type="file" multiple accept="image/png,image/jpeg,image/webp" data-char-render-quick-file hidden>
        </div>
        <div class="char-render-stage" ${!charRenderGenerating ? 'data-char-drop="render-direct"' : ''}>
          ${charRenderGenerating
            ? `<div class="char-sheet-generating" role="status"><div class="char-spinner" aria-hidden="true"></div><strong>Codex 正在生成 3:4 角色图…</strong><p class="caption">通常需要 30–90 秒，请保持页面开启。</p></div>`
            : charRenderDirectUploading
              ? `<div class="char-sheet-generating" role="status"><div class="char-spinner" aria-hidden="true"></div><strong>正在上传成品图并写入本地库…</strong><p class="caption">免生成，完成后立即作为角色图资产展示。</p></div>`
              : activeRender
                ? `<button type="button" class="char-zoom-trigger" data-char-zoom="${charEsc(activeUrl)}" data-char-zoom-title="${charEsc(charRenderDisplayName(activeRender))}" aria-label="放大查看角色图"><img src="${charEsc(activeUrl)}" alt="${charEsc(charRenderDisplayName(activeRender))}"></button>`
                : `<div class="char-blueprint-preview"><strong class="mono">CHARACTER IMAGE ASSET</strong><p class="caption">支持 AI 生成 3:4 单人角色图，也支持直接将本地成品图拖入此处或点击下方按钮入库。</p><button type="button" class="button-small" style="margin-top:10px" data-char-render-quick-upload ${busy ? 'disabled' : ''}>上传本地成品图</button></div>`}
        </div>
        ${activeRender && (activeRender.notes || activeRender.assetLabels?.length || activeRender.originalFileName)
          ? `<div class="char-render-stage-meta">
              ${activeRender.notes ? `<p class="caption">备注：${charEsc(activeRender.notes)}</p>` : ''}
              ${activeRender.assetLabels?.length ? `<p class="caption">搭配素材：${charEsc(activeRender.assetLabels.join('、'))}</p>` : ''}
              ${activeRender.originalFileName ? `<p class="caption mono">原文件：${charEsc(activeRender.originalFileName)}</p>` : ''}
            </div>`
          : ''}
      </section>

      ${charLabRenders.length ? `<section class="panel">
        <div class="char-card-head char-render-library-head">
          <div>
            <h3>角色图资产 <span class="mono">(${filteredRenders.length}${filteredRenders.length !== charLabRenders.length ? ' / ' + charLabRenders.length : ''})</span></h3>
            <p>全部保存在本地库，不限数量；支持按来源与关联角色筛选。</p>
          </div>
        </div>
        <div class="char-render-filter-bar">
          <div class="char-mode-tabs char-render-filter-tabs" role="group" aria-label="按来源筛选角色图">
            <button type="button" class="char-mode-tab ${charRenderFilterOrigin === 'all' ? 'is-active' : ''}" data-char-render-filter-origin="all">全部 <span class="mono">${charLabRenders.length}</span></button>
            <button type="button" class="char-mode-tab ${charRenderFilterOrigin === 'uploaded' ? 'is-active' : ''}" data-char-render-filter-origin="uploaded">本地上传 <span class="mono">${uploadedCount}</span></button>
            <button type="button" class="char-mode-tab ${charRenderFilterOrigin === 'generated' ? 'is-active' : ''}" data-char-render-filter-origin="generated">AI 生成 <span class="mono">${generatedCount}</span></button>
          </div>
          ${sortedChars.length
            ? `<div class="char-render-filter-char">
                <label class="sr-only" for="char-render-filter-char-select">按关联角色筛选</label>
                <select id="char-render-filter-char-select" data-char-render-filter-char>
                  <option value="">全部角色</option>
                  <option value="__none__" ${charRenderFilterCharId === '__none__' ? 'selected' : ''}>未关联角色</option>
                  ${sortedChars.map(c => `<option value="${charEsc(c.id)}" ${charRenderFilterCharId === c.id ? 'selected' : ''}>${charEsc(c.profile?.name || '未命名')}</option>`).join('')}
                </select>
              </div>`
            : ''}
        </div>
        ${filteredRenders.length
          ? `<div class="char-render-history-grid">
              ${filteredRenders.map(r => {
                const origin = charRenderOrigin(r);
                const label = charRenderDisplayName(r);
                const dims = charRenderDimsText(r);
                return `<article class="char-render-hist-item ${activeRender?.id === r.id ? 'is-active' : ''}">
                  <button type="button" class="char-render-hist-thumb" data-char-render-select="${charEsc(r.id)}" aria-label="查看角色图 ${charEsc(label)}">
                    <img src="${charEsc(charImageUrl(r.imageId))}" alt="${charEsc(label)}" loading="lazy">
                    <span class="char-render-origin-pill ${origin === 'uploaded' ? 'is-uploaded' : 'is-generated'}">${charRenderOriginLabel(r)}</span>
                  </button>
                  <div class="char-render-hist-meta">
                    <strong title="${charEsc(label)}">${charEsc(label)}</strong>
                    ${dims ? `<span class="caption mono">${charEsc(dims)}</span>` : ''}
                  </div>
                  <div class="char-render-hist-actions">
                    <button type="button" class="quiet button-small" data-char-render-edit="${charEsc(r.id)}">编辑</button>
                    <button type="button" class="danger quiet button-small" data-char-render-delete="${charEsc(r.id)}">删除</button>
                  </div>
                </article>`;
              }).join('')}
            </div>`
          : `<p class="caption" style="margin-top:8px">当前筛选条件下暂无角色图资产。</p>`}
      </section>` : ''}
    </div>
  </div>`;
}

function charAppendCardReferences(c, imageIds, source, prompt = '') {
  const current = charReferenceIds(c);
  const next = [...current];
  for (const id of imageIds) {
    if (!id || next.includes(id)) continue;
    if (next.length >= CHAR_MAX_REFERENCE_IMAGES) {
      charToast(`最多 ${CHAR_MAX_REFERENCE_IMAGES} 张参考图`, true);
      break;
    }
    next.push(id);
  }
  if (next.length === current.length) return false;
  c.referenceImageIds = next;
  c.referenceImageId = next[0] || null;
  c.referenceSource = source;
  if (prompt) c.referencePrompt = prompt;
  c.updatedAt = charNow();
  return true;
}

function charAppendAssetReferences(ids, url = '') {
  const current = charAssetRefIds;
  const next = [...current];
  for (const id of ids) {
    if (!id || next.includes(id)) continue;
    if (next.length >= CHAR_MAX_REFERENCE_IMAGES) {
      charToast(`最多 ${CHAR_MAX_REFERENCE_IMAGES} 张参考图`, true);
      break;
    }
    next.push(id);
  }
  if (next.length === current.length) return false;
  charAssetRefIds = next;
  if (url) charAssetRefUrl = url;
  charResetAssetAnalysis();
  return true;
}

async function charUploadImageToLibrary(input, targetType) {
  const files = charFileArray(input);
  if (!files.length) return;

  if (targetType === 'card-ref') {
    const c = charSelectedCharacter();
    if (!c || charIsCardBusy()) return;
    const remaining = CHAR_MAX_REFERENCE_IMAGES - charReferenceIds(c).length;
    if (remaining <= 0) return charToast(`最多 ${CHAR_MAX_REFERENCE_IMAGES} 张参考图`, true);
    const accepted = [];
    for (const file of files.slice(0, remaining)) {
      const looksLikeImage = /^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name || '');
      if (!looksLikeImage) {
        charToast('请选择 PNG、JPG 或 WebP 图片', true);
        continue;
      }
      if (file.size > charLabSettings.maxUploadBytes) {
        charToast('图片不能超过 ' + charFormatBytes(charLabSettings.maxUploadBytes), true);
        continue;
      }
      accepted.push(file);
    }
    if (!accepted.length) return;
    charLabBusy.uploading = true;
    charRenderCurrentView();
    try {
      const imageIds = [];
      for (const file of accepted) {
        const imageId = charUid('img');
        const res = await fetch(charImageUrl(imageId), {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'content-type': file.type || 'image/png' },
          body: file,
        });
        if (!res.ok) throw new Error(await charReadError(res, '参考图上传失败'));
        imageIds.push(imageId);
      }
      if (charAppendCardReferences(c, imageIds, 'upload')) {
        await charScheduleSaveLibrary(true);
        charToast(imageIds.length > 1 ? `已添加 ${imageIds.length} 张参考图` : '参考图已上传');
      }
    } catch (err) {
      charToast(err.message || '参考图上传失败', true);
    } finally {
      charLabBusy.uploading = false;
      charRenderCurrentView();
    }
    return;
  }

  if (targetType === 'asset-ref') {
    if (charIsAssetBusy()) return;
    const remaining = CHAR_MAX_REFERENCE_IMAGES - charAssetRefIds.length;
    if (remaining <= 0) return charToast(`最多 ${CHAR_MAX_REFERENCE_IMAGES} 张参考图`, true);
    const accepted = [];
    for (const file of files.slice(0, remaining)) {
      const looksLikeImage = /^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name || '');
      if (!looksLikeImage) {
        charToast('请选择 PNG、JPG 或 WebP 图片', true);
        continue;
      }
      if (file.size > charLabSettings.maxUploadBytes) {
        charToast('图片不能超过 ' + charFormatBytes(charLabSettings.maxUploadBytes), true);
        continue;
      }
      accepted.push(file);
    }
    if (!accepted.length) return;
    charAssetUploading = true;
    charRenderCurrentView();
    try {
      const refIds = [];
      for (const file of accepted) {
        const refId = charUid('ref');
        const res = await fetch(charAssetRefImageUrl(refId), {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'content-type': file.type || 'image/png' },
          body: file,
        });
        if (!res.ok) throw new Error(await charReadError(res, '参考图上传失败'));
        refIds.push(refId);
      }
      if (charAppendAssetReferences(refIds, '')) {
        charToast(refIds.length > 1 ? `已添加 ${refIds.length} 张参考图` : '素材参考图已上传');
      }
    } catch (err) {
      charToast(err.message || '参考图上传失败', true);
    } finally {
      charAssetUploading = false;
      charRenderCurrentView();
    }
    return;
  }

  if (targetType === 'render-ref') {
    if (charRenderGenerating || charRenderUploading || charRenderDirectUploading) return;
    const file = files[0];
    const looksLikeImage = /^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name || '');
    if (!looksLikeImage) return charToast('请选择 PNG、JPG 或 WebP 图片', true);
    if (file.size > charLabSettings.maxUploadBytes) {
      return charToast('图片不能超过 ' + charFormatBytes(charLabSettings.maxUploadBytes), true);
    }
    charRenderUploading = true;
    charRenderCurrentView();
    try {
      const imageId = charUid('img');
      const res = await fetch(charImageUrl(imageId), {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': file.type || 'image/png' },
        body: file,
      });
      if (!res.ok) throw new Error(await charReadError(res, '图片上传失败'));
      if (charRenderUploadId && !charIsImageUsedElsewhere(charRenderUploadId)) {
        await charDeleteImageQuiet(charRenderUploadId);
      }
      charRenderUploadId = imageId;
      charRenderCharacterId = '';
      charRenderSourceMode = 'upload';
      charToast('角色参考图已上传');
    } catch (err) {
      charToast(err.message || '图片上传失败', true);
    } finally {
      charRenderUploading = false;
      charRenderCurrentView();
    }
    return;
  }

  if (targetType === 'render-direct') {
    if (charRenderGenerating || charRenderUploading || charRenderDirectUploading) return;
    const accepted = [];
    for (const file of files) {
      const looksLikeImage = /^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name || '');
      if (!looksLikeImage) {
        charToast('请选择 PNG、JPG 或 WebP 图片', true);
        continue;
      }
      if (file.size > charLabSettings.maxUploadBytes) {
        charToast('图片不能超过 ' + charFormatBytes(charLabSettings.maxUploadBytes), true);
        continue;
      }
      accepted.push(file);
    }
    if (!accepted.length) return;
    const linkedCharId = charRenderPanelMode === 'upload'
      ? charRenderDirectCharId
      : (charRenderDirectCharId || charRenderCharacterId || '');
    const linkedChar = characterLabList.find(item => item.id === linkedCharId) || null;
    const customTitle = charRenderDirectTitle.trim();
    const customNotes = charRenderDirectNotes.trim();
    charRenderDirectUploading = true;
    charRenderCurrentView();
    try {
      const created = [];
      for (let i = 0; i < accepted.length; i++) {
        const file = accepted[i];
        const dims = await charReadImageDimensions(file);
        const imageId = charUid('img');
        const res = await fetch(charImageUrl(imageId), {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'content-type': file.type || 'image/png' },
          body: file,
        });
        if (!res.ok) throw new Error(await charReadError(res, '成品图上传失败'));
        const originalFileName = String(file.name || '').trim().slice(0, 200);
        const fallbackTitle = charStripImageExt(originalFileName) || linkedChar?.profile?.name || '本地成品图';
        const title = customTitle
          ? (accepted.length > 1 ? `${customTitle} ${i + 1}` : customTitle)
          : fallbackTitle;
        created.push({
          id: charUid('render'),
          imageId,
          origin: 'uploaded',
          title,
          originalFileName,
          prompt: '',
          characterId: linkedChar?.id || null,
          characterName: linkedChar?.profile?.name || '',
          sourceType: linkedChar ? 'character' : 'upload',
          referenceImageId: null,
          assetIds: [],
          assetLabels: [],
          notes: customNotes,
          width: dims.width,
          height: dims.height,
          createdAt: charNow(),
        });
      }
      if (created.length) {
        charLabRenders = [...created, ...charLabRenders];
        charRenderActiveId = created[0].id;
        if (charRenderFilterOrigin === 'generated') charRenderFilterOrigin = 'all';
        if (charRenderFilterCharId && charRenderFilterCharId !== (linkedChar?.id || '__none__')) {
          charRenderFilterCharId = '';
        }
        charRenderDirectTitle = '';
        await charScheduleSaveLibrary(true);
        if (typeof adStudioState !== 'undefined' && adStudioState) {
          adStudioState.charactersLoaded = false;
        }
        charToast(created.length > 1 ? `已直接入库 ${created.length} 张角色图资产` : '角色图成品已直接入库');
      }
    } catch (err) {
      charToast(err.message || '成品图上传失败', true);
    } finally {
      charRenderDirectUploading = false;
      charRenderCurrentView();
    }
  }
}

async function charGenerateAssetSingle(type) {
  const draft = charAssetDrafts?.[type];
  if (!draft || !charAssetRefIds.length) return null;
  charAssetGenStatus[type] = 'generating';
  charAssetGenErrors[type] = '';
  charRenderCurrentView();
  try {
    const res = await fetch(`${CHAR_LAB_API}/assets/generate`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type,
        referenceImageIds: charAssetRefIds,
        asset: draft,
        sourceUrl: charAssetRefUrl,
      }),
    });
    if (!res.ok) throw new Error(await charReadError(res, '素材生成失败'));
    const payload = await res.json();
    let entry = payload.entry;
    try {
      const thumbBlob = await charMakeThumbnail(charAssetMediaUrl(type, entry, false), charLabSettings.thumbnailMaxSide);
      const thumbRes = await fetch(`${CHAR_LAB_API}/assets/${encodeURIComponent(type)}/thumb/${encodeURIComponent(entry.id)}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'image/webp' },
        body: thumbBlob,
      });
      if (thumbRes.ok) {
        const thumbPayload = await thumbRes.json();
        if (thumbPayload?.entry) entry = thumbPayload.entry;
      }
    } catch {}
    charAssetData ??= {};
    const cur = charAssetData[type] || { schemaVersion: 1, type, items: [] };
    charAssetData[type] = { ...cur, items: [entry, ...(cur.items || [])] };
    charAssetGenStatus[type] = 'saved';
    charToast(charAssetTypeLabel(type) + '素材已入库');
    charRenderCurrentView();
    return entry;
  } catch (err) {
    charAssetGenStatus[type] = 'error';
    charAssetGenErrors[type] = err.message || '生成失败';
    charToast(charAssetTypeLabel(type) + '生成失败：' + (err.message || '未知错误'), true);
    charRenderCurrentView();
    return null;
  }
}

document.addEventListener('click', async e => {
  const copyImgBtn = e.target.closest('[data-char-copy-img]');
  if (copyImgBtn?.dataset?.charCopyImg) {
    await charCopyImage(copyImgBtn.dataset.charCopyImg);
    return;
  }
  const copyTxtBtn = e.target.closest('[data-char-copy-text]');
  if (copyTxtBtn?.dataset?.charCopyText) {
    await charCopyText(copyTxtBtn.dataset.charCopyText, copyTxtBtn.dataset.charCopyMsg || '已复制');
    return;
  }

  const zoomToggle = e.target.closest('[data-char-zoom-toggle],[data-char-zoom-toggle-btn]');
  if (zoomToggle) {
    const dialog = document.querySelector('#modal');
    const wrap = dialog?.querySelector?.('[data-char-zoom-wrap]');
    if (wrap) {
      const nextZoom = !wrap.classList.contains('is-zoomed');
      wrap.classList.toggle('is-zoomed', nextZoom);
      const stageBtn = dialog.querySelector('[data-char-zoom-toggle]');
      const footerBtn = dialog.querySelector('[data-char-zoom-toggle-btn]');
      if (stageBtn) stageBtn.setAttribute('aria-pressed', String(nextZoom));
      if (footerBtn) {
        footerBtn.setAttribute('aria-pressed', String(nextZoom));
        footerBtn.textContent = nextZoom ? '适应窗口' : '查看原图';
      }
    }
    return;
  }

  const b = e.target.closest('[data-char-tab],[data-char-reload],[data-char-list-filter],[data-char-list-view],[data-char-list-clear-filter],[data-char-create],[data-char-open],[data-char-back],[data-char-step],[data-char-card-template],[data-char-ref-mode],[data-char-upload-ref],[data-char-remove-ref],[data-char-remove-ref-one],[data-char-generate-ref],[data-char-import-ref],[data-char-codex-complete],[data-char-generate],[data-char-delete],[data-char-zoom],[data-char-assets-reload],[data-char-asset-subtab],[data-char-asset-upload],[data-char-asset-remove-ref],[data-char-asset-remove-ref-one],[data-char-asset-set-primary],[data-char-asset-fetch],[data-char-asset-analyze],[data-char-asset-gen-one],[data-char-asset-gen-all],[data-char-asset-filter],[data-char-asset-detail],[data-char-asset-delete],[data-char-render-panel-mode],[data-char-render-direct-upload],[data-char-render-quick-upload],[data-char-render-direct-char],[data-char-render-direct-clear-char],[data-char-render-filter-origin],[data-char-render-edit],[data-char-render-edit-save],[data-char-render-mode],[data-char-render-pick-char],[data-char-render-upload],[data-char-render-clear-ref],[data-char-render-asset-tab],[data-char-render-clear-asset],[data-char-render-pick-asset],[data-char-render-generate],[data-char-render-select],[data-char-render-delete]');
  if (!b) return;

  try {
    if (b.dataset.charTab) {
      charLabTab = b.dataset.charTab;
      if (charLabTab === 'assets' || charLabTab === 'render') charLoadAssets();
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charListFilter) {
      charLabListFilter = b.dataset.charListFilter;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charListView) {
      charLabListCompact = b.dataset.charListView === 'compact';
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-list-clear-filter')) {
      charLabListFilter = 'all';
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-reload')) {
      charLoadLibrary(true);
      return;
    }
    if (b.hasAttribute('data-char-assets-reload')) {
      charLoadAssets(true);
      return;
    }
    if (b.hasAttribute('data-char-create')) {
      const created = charBlankCharacter();
      characterLabList.unshift(created);
      characterLabSelectedId = created.id;
      charLabTab = 'card';
      charLabStep = 1;
      charLabCardTemplate = 'classic';
      charLabRefMode = 'upload';
      charLabRefPrompt = '';
      charLabPathInput = '';
      charScheduleSaveLibrary(true);
      if (typeof syncHashFromState === 'function') syncHashFromState();
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charOpen) {
      const found = characterLabList.find(c => c.id === b.dataset.charOpen);
      if (!found) return;
      characterLabSelectedId = found.id;
      charLabTab = 'card';
      charLabStep = charReferenceIds(found).length || found.card ? 2 : 1;
      charLabCardTemplate = found.card?.template || 'classic';
      charLabRefMode = found.referenceSource === 'generated' ? 'generate' : found.referenceSource === 'path' ? 'path' : 'upload';
      charLabRefPrompt = found.referencePrompt || '';
      charLabPathInput = '';
      if (typeof syncHashFromState === 'function') syncHashFromState();
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-back')) {
      characterLabSelectedId = '';
      if (typeof syncHashFromState === 'function') syncHashFromState();
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charStep) {
      charLabStep = Number(b.dataset.charStep) === 2 ? 2 : 1;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charCardTemplate) {
      charLabCardTemplate = b.dataset.charCardTemplate;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRefMode) {
      charLabRefMode = b.dataset.charRefMode;
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-upload-ref')) {
      document.querySelector('[data-char-ref-input]')?.click();
      return;
    }
    if (b.dataset.charZoom) {
      charOpenImageZoom(b.dataset.charZoom, b.dataset.charZoomTitle || '高清预览');
      return;
    }
    if (b.dataset.charDelete) {
      const target = characterLabList.find(c => c.id === b.dataset.charDelete);
      if (!target) return;
      const ok = typeof confirmDialog === 'function'
        ? await confirmDialog({ title: '删除角色？', body: `确认删除「${target.profile?.name || '未命名角色'}」及其未复用的参考图、角色卡图？`, confirmLabel: '删除角色' })
        : (typeof confirm === 'function' ? confirm(`删除「${target.profile?.name || '未命名角色'}」？`) : true);
      if (!ok) return;
      const candidateImages = [...charReferenceIds(target), target.card?.imageId].filter(Boolean);
      characterLabList = characterLabList.filter(c => c.id !== target.id);
      if (characterLabSelectedId === target.id) {
        characterLabSelectedId = '';
        charLabStep = 1;
      }
      for (const imgId of candidateImages) {
        if (!charIsImageUsedElsewhere(imgId)) await charDeleteImageQuiet(imgId);
      }
      await charScheduleSaveLibrary(true);
      if (typeof syncHashFromState === 'function') syncHashFromState();
      charToast('角色已删除');
      charRenderCurrentView();
      return;
    }

    const c = charSelectedCharacter();
    if (b.dataset.charRemoveRefOne && c) {
      const targetImg = b.dataset.charRemoveRefOne;
      const next = charReferenceIds(c).filter(id => id !== targetImg);
      c.referenceImageIds = next;
      c.referenceImageId = next[0] || null;
      if (!next.length) {
        c.referenceSource = null;
        c.referencePrompt = '';
      }
      c.updatedAt = charNow();
      if (!charIsImageUsedElsewhere(targetImg) && c.card?.imageId !== targetImg) {
        await charDeleteImageQuiet(targetImg);
      }
      await charScheduleSaveLibrary(true);
      charToast('已移除参考图');
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-remove-ref') && c) {
      const prevIds = charReferenceIds(c);
      c.referenceImageIds = [];
      c.referenceImageId = null;
      c.referenceSource = null;
      c.referencePrompt = '';
      c.updatedAt = charNow();
      for (const prev of prevIds) {
        if (!charIsImageUsedElsewhere(prev, c.id) && c.card?.imageId !== prev) await charDeleteImageQuiet(prev);
      }
      charLabStep = 1;
      await charScheduleSaveLibrary(true);
      charToast('参考图已移除');
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-generate-ref') && c) {
      if (charReferenceIds(c).length >= CHAR_MAX_REFERENCE_IMAGES) {
        return charToast(`最多 ${CHAR_MAX_REFERENCE_IMAGES} 张参考图`, true);
      }
      const promptText = charLabRefPrompt.trim();
      if (!promptText) return charToast('先填写角色提示词', true);
      charLabBusy.generatingRef = true;
      charRenderCurrentView();
      charToast('Codex 正在生成参考图…');
      try {
        const res = await fetch(`${CHAR_LAB_API}/reference/generate`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt: promptText }),
        });
        if (!res.ok) throw new Error(await charReadError(res, '参考图生成失败'));
        const payload = await res.json();
        if (charAppendCardReferences(c, [payload.imageId], 'generated', promptText)) {
          await charScheduleSaveLibrary(true);
          charToast('参考图已生成，可继续添加或下一步');
        }
      } catch (err) {
        charToast(err.message || '参考图生成失败', true);
      } finally {
        charLabBusy.generatingRef = false;
        charRenderCurrentView();
      }
      return;
    }
    if (b.hasAttribute('data-char-import-ref') && c) {
      if (charReferenceIds(c).length >= CHAR_MAX_REFERENCE_IMAGES) {
        return charToast(`最多 ${CHAR_MAX_REFERENCE_IMAGES} 张参考图`, true);
      }
      const p = charLabPathInput.trim();
      if (!p) return charToast('先填写本地图片路径', true);
      charLabBusy.importing = true;
      charRenderCurrentView();
      try {
        const res = await fetch(`${CHAR_LAB_API}/reference/import`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: p }),
        });
        if (!res.ok) throw new Error(await charReadError(res, '参考图导入失败'));
        const payload = await res.json();
        charLabPathInput = '';
        if (charAppendCardReferences(c, [payload.imageId], 'path')) {
          await charScheduleSaveLibrary(true);
          charToast('参考图已导入' + (payload.name ? '：' + payload.name : ''));
        }
      } catch (err) {
        charToast(err.message || '参考图导入失败', true);
      } finally {
        charLabBusy.importing = false;
        charRenderCurrentView();
      }
      return;
    }
    if (b.hasAttribute('data-char-codex-complete') && c) {
      charLabBusy.completing = true;
      charRenderCurrentView();
      try {
        const res = await fetch(`${CHAR_LAB_API}/profile/complete`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            profile: c.profile,
            referencePrompt: c.referencePrompt || '',
            referenceImageIds: charReferenceIds(c),
          }),
        });
        if (!res.ok) throw new Error(await charReadError(res, '基本信息补全失败'));
        const payload = await res.json();
        c.profile = payload.profile || c.profile;
        c.updatedAt = charNow();
        charScheduleSaveLibrary(true);
        const labels = (payload.filled || []).map(k => (typeof PROFILE_FIELDS !== 'undefined' && PROFILE_FIELDS.find(f => f.key === k)?.label) || k);
        charToast(labels.length ? '已补全：' + labels.join('、') : '没有需要补全的字段');
      } catch (err) {
        charToast(err.message || '补全失败', true);
      } finally {
        charLabBusy.completing = false;
        charRenderCurrentView();
      }
      return;
    }
    if (b.hasAttribute('data-char-generate') && c) {
      const referenceIds = charReferenceIds(c);
      if (!referenceIds.length) return charToast('请先设置参考图', true);
      const ageMatch = /(\d+)/.exec(c.profile?.age || '');
      if (ageMatch && Number(ageMatch[1]) < 18) return charToast('仅支持生成成年角色（18 岁及以上）', true);
      const activeTpl = charCardTemplateInfo(charLabCardTemplate);
      const prompt = typeof buildCardPrompt === 'function' ? buildCardPrompt(c.profile, c.notes, activeTpl.key) : '';
      charLabBusy.generating = true;
      charRenderCurrentView();
      charToast(`Codex 正在生成「${activeTpl.label}」角色卡…`);
      try {
        const res = await fetch(`${CHAR_LAB_API}/generate`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', accept: 'image/png, image/jpeg, image/webp, application/json' },
          body: JSON.stringify({ prompt, referenceImageIds: referenceIds }),
        });
        if (!res.ok) throw new Error(await charReadError(res, '角色卡生成失败'));
        const blob = await res.blob();
        let width = 0;
        let height = 0;
        try {
          const bmp = await createImageBitmap(blob);
          width = bmp.width;
          height = bmp.height;
          bmp.close();
        } catch {}
        const imageId = charUid('img');
        const putRes = await fetch(charImageUrl(imageId), {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'content-type': blob.type || 'image/png' },
          body: blob,
        });
        if (!putRes.ok) throw new Error(await charReadError(putRes, '角色卡保存失败'));
        const oldCardImg = c.card?.imageId;
        c.card = { imageId, prompt, template: activeTpl.key, width, height, createdAt: charNow() };
        c.updatedAt = charNow();
        if (oldCardImg && oldCardImg !== imageId && !charIsImageUsedElsewhere(oldCardImg, c.id)) {
          await charDeleteImageQuiet(oldCardImg);
        }
        await charScheduleSaveLibrary(true);
        charToast(`「${activeTpl.label}」角色卡已生成`);
      } catch (err) {
        charToast(err.message || '角色卡生成失败', true);
      } finally {
        charLabBusy.generating = false;
        charRenderCurrentView();
      }
      return;
    }

    // 素材库交互
    if (b.dataset.charAssetSubtab) {
      charAssetSubTab = b.dataset.charAssetSubtab;
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-asset-upload')) {
      document.querySelector('[data-char-asset-file]')?.click();
      return;
    }
    if (b.dataset.charAssetSetPrimary) {
      const targetId = b.dataset.charAssetSetPrimary;
      if (charIsAssetBusy() || charAssetRefIds[0] === targetId) return;
      charAssetRefIds = [targetId, ...charAssetRefIds.filter(id => id !== targetId)];
      charResetAssetAnalysis();
      charToast('已设为姿势主参考');
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charAssetRemoveRefOne) {
      const targetId = b.dataset.charAssetRemoveRefOne;
      if (charIsAssetBusy()) return;
      charAssetRefIds = charAssetRefIds.filter(id => id !== targetId);
      if (!charAssetRefIds.length) charAssetRefUrl = '';
      charResetAssetAnalysis();
      charToast('已移除参考图');
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-asset-remove-ref')) {
      charAssetRefIds = [];
      charAssetRefUrl = '';
      charResetAssetAnalysis();
      charToast('已移除素材参考图');
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-asset-fetch')) {
      if (charAssetRefIds.length >= CHAR_MAX_REFERENCE_IMAGES) {
        return charToast(`最多 ${CHAR_MAX_REFERENCE_IMAGES} 张参考图`, true);
      }
      const url = charAssetUrlInput.trim();
      if (!url) return charToast('先粘贴图片链接', true);
      charAssetFetching = true;
      charRenderCurrentView();
      try {
        const res = await fetch(`${CHAR_LAB_API}/assets/fetch`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url }),
        });
        if (!res.ok) throw new Error(await charReadError(res, '抓取参考图失败'));
        const payload = await res.json();
        if (charAppendAssetReferences([payload.id], payload.url || url)) {
          charToast('参考图已抓取，可以继续添加');
        }
      } catch (err) {
        charToast(err.message || '抓取参考图失败', true);
      } finally {
        charAssetFetching = false;
        charRenderCurrentView();
      }
      return;
    }
    if (b.hasAttribute('data-char-asset-analyze')) {
      if (!charAssetRefIds.length) return charToast('请先上传或抓取参考图', true);
      charAssetAnalyzing = true;
      charRenderCurrentView();
      charToast('Codex 正在解析四类素材…');
      try {
        const res = await fetch(`${CHAR_LAB_API}/assets/analyze`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ referenceImageIds: charAssetRefIds }),
        });
        if (!res.ok) throw new Error(await charReadError(res, '解析失败'));
        const payload = await res.json();
        charAssetAnalysis = payload.analysis;
        charAssetDrafts = {};
        for (const t of (typeof ASSET_TYPES !== 'undefined' ? ASSET_TYPES : [])) {
          charAssetDrafts[t.key] = JSON.parse(JSON.stringify(payload.analysis[t.key]));
        }
        charAssetGenStatus = {};
        charAssetGenErrors = {};
        charToast('解析完成，可校对描述后生成白底素材图');
      } catch (err) {
        charToast(err.message || '解析失败', true);
      } finally {
        charAssetAnalyzing = false;
        charRenderCurrentView();
      }
      return;
    }
    if (b.dataset.charAssetGenOne) {
      await charGenerateAssetSingle(b.dataset.charAssetGenOne);
      return;
    }
    if (b.hasAttribute('data-char-asset-gen-all')) {
      const pending = (typeof ASSET_TYPES !== 'undefined' ? ASSET_TYPES : [])
        .filter(t => charAssetSelectedTypes[t.key] && charAssetDrafts?.[t.key] && charAssetGenStatus[t.key] !== 'saved');
      if (!pending.length) return charToast('没有待生成的素材');
      charAssetGeneratingAll = true;
      charRenderCurrentView();
      for (const t of pending) {
        await charGenerateAssetSingle(t.key);
      }
      charAssetGeneratingAll = false;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charAssetFilter) {
      charAssetFilter = b.dataset.charAssetFilter;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charAssetDetail) {
      const [type, id] = b.dataset.charAssetDetail.split(':');
      charOpenAssetDetailModal(type, id);
      return;
    }
    if (b.dataset.charAssetDelete) {
      const [type, id] = b.dataset.charAssetDelete.split(':');
      const item = charFindAssetItem(type, id);
      if (!item) return;
      const ok = typeof confirmDialog === 'function'
        ? await confirmDialog({ title: '删除素材？', body: `删除「${item.name || '未命名'}」及其本地素材图？`, confirmLabel: '删除' })
        : (typeof confirm === 'function' ? confirm(`删除「${item.name || '未命名'}」？`) : true);
      if (!ok) return;
      const res = await fetch(`${CHAR_LAB_API}/assets/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (!res.ok) throw new Error(await charReadError(res, '删除失败'));
      if (charAssetData?.[type]?.items) {
        charAssetData[type].items = charAssetData[type].items.filter(entry => entry.id !== id);
      }
      if (charAssetGenStatus[type] === 'saved') charAssetGenStatus[type] = 'idle';
      if (charRenderSelected[type] === id) charRenderSelected[type] = '';
      document.querySelector('#modal')?.close?.();
      charToast('素材已删除');
      charRenderCurrentView();
      return;
    }

    // 角色图交互
    if (b.dataset.charRenderPanelMode) {
      charRenderPanelMode = b.dataset.charRenderPanelMode === 'upload' ? 'upload' : 'generate';
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-render-direct-upload')) {
      document.querySelector('[data-char-render-direct-file]')?.click();
      return;
    }
    if (b.hasAttribute('data-char-render-quick-upload')) {
      document.querySelector('[data-char-render-quick-file]')?.click();
      return;
    }
    if (b.dataset.charRenderDirectChar) {
      const cid = b.dataset.charRenderDirectChar;
      charRenderDirectCharId = charRenderDirectCharId === cid ? '' : cid;
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-render-direct-clear-char')) {
      charRenderDirectCharId = '';
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderFilterOrigin) {
      charRenderFilterOrigin = b.dataset.charRenderFilterOrigin;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderEdit) {
      charOpenRenderEditModal(b.dataset.charRenderEdit);
      return;
    }
    if (b.dataset.charRenderEditSave) {
      const target = charLabRenders.find(r => r.id === b.dataset.charRenderEditSave);
      if (!target) return;
      const titleInput = document.querySelector('#char-render-edit-title');
      const charSelect = document.querySelector('#char-render-edit-char');
      const notesInput = document.querySelector('#char-render-edit-notes');
      const nextCharId = String(charSelect?.value || '').trim();
      const linkedChar = characterLabList.find(c => c.id === nextCharId) || null;
      target.title = String(titleInput?.value || '').trim().slice(0, 120);
      target.characterId = linkedChar?.id || null;
      target.characterName = linkedChar?.profile?.name || '';
      if (charRenderOrigin(target) === 'uploaded') {
        target.sourceType = linkedChar ? 'character' : 'upload';
      }
      target.notes = String(notesInput?.value || '').trim().slice(0, 2000);
      await charScheduleSaveLibrary(true);
      if (typeof adStudioState !== 'undefined' && adStudioState) {
        adStudioState.charactersLoaded = false;
      }
      document.querySelector('#modal')?.close?.();
      charToast('角色图信息已更新');
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderMode) {
      charRenderSourceMode = b.dataset.charRenderMode;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderPickChar) {
      const cid = b.dataset.charRenderPickChar;
      if (charRenderCharacterId === cid) {
        charRenderCharacterId = '';
      } else {
        if (charRenderUploadId && !charIsImageUsedElsewhere(charRenderUploadId)) {
          await charDeleteImageQuiet(charRenderUploadId);
        }
        charRenderUploadId = '';
        charRenderCharacterId = cid;
        charRenderSourceMode = 'character';
      }
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-render-upload')) {
      document.querySelector('[data-char-render-file]')?.click();
      return;
    }
    if (b.hasAttribute('data-char-render-clear-ref')) {
      if (charRenderUploadId && !charIsImageUsedElsewhere(charRenderUploadId)) {
        await charDeleteImageQuiet(charRenderUploadId);
      }
      charRenderUploadId = '';
      charRenderCharacterId = '';
      charToast('已清除参考');
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderAssetTab) {
      charRenderAssetTab = b.dataset.charRenderAssetTab;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderClearAsset) {
      charRenderSelected[b.dataset.charRenderClearAsset] = '';
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderPickAsset) {
      const [type, id] = b.dataset.charRenderPickAsset.split(':');
      charRenderSelected[type] = charRenderSelected[type] === id ? '' : id;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderSelect) {
      charRenderActiveId = b.dataset.charRenderSelect;
      charRenderCurrentView();
      return;
    }
    if (b.dataset.charRenderDelete) {
      const rid = b.dataset.charRenderDelete;
      const target = charLabRenders.find(r => r.id === rid);
      if (!target) return;
      const ok = typeof confirmDialog === 'function'
        ? await confirmDialog({ title: '删除这张角色图？', body: `确认删除「${charRenderDisplayName(target)}」及其本地文件？`, confirmLabel: '删除' })
        : (typeof confirm === 'function' ? confirm('删除这张角色图？') : true);
      if (!ok) return;
      charLabRenders = charLabRenders.filter(r => r.id !== rid);
      if (charRenderActiveId === rid) charRenderActiveId = charLabRenders[0]?.id || '';
      if (!charIsImageUsedElsewhere(target.imageId, '', rid)) {
        await charDeleteImageQuiet(target.imageId);
      }
      await charScheduleSaveLibrary(true);
      if (typeof adStudioState !== 'undefined' && adStudioState) {
        adStudioState.charactersLoaded = false;
      }
      charToast('角色图已删除');
      charRenderCurrentView();
      return;
    }
    if (b.hasAttribute('data-char-render-generate')) {
      if (charRenderGenerating || charRenderUploading) return;
      const chosenChar = characterLabList.find(item => item.id === charRenderCharacterId && (item.card?.imageId || charReferenceIds(item).length > 0)) || null;
      const referenceId = chosenChar ? (chosenChar.card?.imageId || charReferenceIds(chosenChar)[0] || '') : charRenderUploadId;
      const assets = {
        hair: charFindAssetItem('hair', charRenderSelected.hair),
        outfit: charFindAssetItem('outfit', charRenderSelected.outfit),
        shoe: charFindAssetItem('shoe', charRenderSelected.shoe),
        pose: charFindAssetItem('pose', charRenderSelected.pose),
      };
      const assetRefs = ['hair', 'outfit', 'shoe', 'pose']
        .filter(t => assets[t]?.id)
        .map(t => ({ type: t, id: assets[t].id }));
      const prompt = typeof buildRenderPrompt === 'function'
        ? buildRenderPrompt({
            hasReference: Boolean(referenceId),
            hasAssetReferences: assetRefs.length > 0,
            character: chosenChar?.profile || null,
            assets,
            notes: charRenderNotes.trim(),
          })
        : charRenderNotes.trim();
      if (!prompt) return charToast('请先选择素材或填写场景说明', true);
      charRenderGenerating = true;
      charRenderCurrentView();
      charToast('Codex 正在生成 3:4 角色图…');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), Math.max(30_000, charLabSettings.imageTimeoutMs + 60_000));
      try {
        const res = await fetch(`${CHAR_LAB_API}/render`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', accept: 'image/png, image/jpeg, image/webp, application/json' },
          body: JSON.stringify({ prompt, referenceImageId: referenceId || '', assetRefs }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(await charReadError(res, '角色图生成失败'));
        const blob = await res.blob();
        let width = 0;
        let height = 0;
        try {
          const bmp = await createImageBitmap(blob);
          width = bmp.width;
          height = bmp.height;
          bmp.close();
        } catch {}
        const imageId = charUid('img');
        const putRes = await fetch(charImageUrl(imageId), {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'content-type': blob.type || 'image/png' },
          body: blob,
        });
        if (!putRes.ok) throw new Error(await charReadError(putRes, '角色图保存失败'));
        const assetIds = [];
        const assetLabels = [];
        for (const t of ['hair', 'outfit', 'shoe', 'pose']) {
          if (assets[t]) {
            assetIds.push(assets[t].id);
            assetLabels.push(assets[t].name || t);
          }
        }
        const render = {
          id: charUid('render'),
          imageId,
          origin: 'generated',
          title: '',
          originalFileName: '',
          prompt,
          characterId: chosenChar?.id || null,
          characterName: chosenChar?.profile?.name || '',
          sourceType: chosenChar ? 'character' : charRenderUploadId ? 'upload' : 'none',
          referenceImageId: referenceId || null,
          assetIds,
          assetLabels,
          notes: charRenderNotes.trim(),
          width,
          height,
          createdAt: charNow(),
        };
        charLabRenders.unshift(render);
        charRenderActiveId = render.id;
        await charScheduleSaveLibrary(true);
        if (typeof adStudioState !== 'undefined' && adStudioState) {
          adStudioState.charactersLoaded = false;
        }
        charToast('3:4 角色图已生成');
      } catch (err) {
        charToast(err?.name === 'AbortError' ? '生成超时，请重试' : (err.message || '角色图生成失败'), true);
      } finally {
        clearTimeout(timeout);
        charRenderGenerating = false;
        charRenderCurrentView();
      }
    }
  } catch (err) {
    charToast(err.message || '操作未完成', true);
  }
});

function charUpdateTemplatePopover(key) {
  const popover = document.querySelector('[data-char-template-popover]');
  if (!popover) return;
  if (!key) {
    popover.hidden = true;
    popover.innerHTML = '';
    return;
  }
  const tpl = charCardTemplateInfo(key);
  popover.innerHTML = `${charTemplateDiagramSvg(tpl.key)}<div class="char-template-popover-info"><strong>${charEsc(tpl.label)}</strong><span>${charEsc(tpl.hint)}</span></div>`;
  popover.hidden = false;
}

document.addEventListener('mouseover', e => {
  const btn = e.target.closest?.('[data-char-card-template]');
  if (!btn) return;
  charUpdateTemplatePopover(btn.dataset.charCardTemplate);
});

document.addEventListener('mouseout', e => {
  const wrap = e.target.closest?.('[data-char-templates-wrap]');
  if (!wrap) return;
  const related = e.relatedTarget;
  if (related && wrap.contains(related)) return;
  charUpdateTemplatePopover('');
});

document.addEventListener('focusin', e => {
  const btn = e.target.closest?.('[data-char-card-template]');
  if (!btn) return;
  charUpdateTemplatePopover(btn.dataset.charCardTemplate);
});

document.addEventListener('focusout', e => {
  const wrap = e.target.closest?.('[data-char-templates-wrap]');
  if (!wrap) return;
  const related = e.relatedTarget;
  if (related && wrap.contains(related)) return;
  charUpdateTemplatePopover('');
});

document.addEventListener('keydown', e => {
  const tab = e.target.closest?.('.char-tabs [role="tab"]');
  if (!tab) return;
  const order = ['card', 'assets', 'render'];
  const idx = order.indexOf(tab.dataset.charTab);
  if (idx < 0) return;
  let nextIdx = -1;
  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
  else if (e.key === 'Home') nextIdx = 0;
  else if (e.key === 'End') nextIdx = order.length - 1;
  if (nextIdx >= 0) {
    e.preventDefault();
    charLabTab = order[nextIdx];
    if (charLabTab === 'assets' || charLabTab === 'render') charLoadAssets();
    charRenderCurrentView();
    document.querySelector(`.char-tabs [data-char-tab="${charLabTab}"]`)?.focus?.();
  }
});

document.addEventListener('input', e => {
  const el = e.target;
  if (!el.closest?.('.char-lab-page')) return;
  if (el.hasAttribute('data-char-ref-prompt')) {
    charLabRefPrompt = el.value;
    const btn = document.querySelector('[data-char-generate-ref]');
    if (btn) btn.disabled = charIsCardBusy() || !charLabRefPrompt.trim();
    return;
  }
  if (el.hasAttribute('data-char-ref-path')) {
    charLabPathInput = el.value;
    const btn = document.querySelector('[data-char-import-ref]');
    if (btn) btn.disabled = charIsCardBusy() || !charLabPathInput.trim();
    return;
  }
  if (el.hasAttribute('data-char-asset-url')) {
    charAssetUrlInput = el.value;
    const btn = document.querySelector('[data-char-asset-fetch]');
    if (btn) btn.disabled = charIsAssetBusy() || !charAssetUrlInput.trim();
    return;
  }
  if (el.hasAttribute('data-char-render-notes')) {
    charRenderNotes = el.value;
    return;
  }
  if (el.hasAttribute('data-char-render-direct-title')) {
    charRenderDirectTitle = el.value;
    return;
  }
  if (el.hasAttribute('data-char-render-direct-notes')) {
    charRenderDirectNotes = el.value;
    return;
  }
  if (el.dataset.charDraftType) {
    const type = el.dataset.charDraftType;
    const draft = charAssetDrafts?.[type];
    if (!draft) return;
    if (el.dataset.charDraftField) {
      draft.fields ??= {};
      draft.fields[el.dataset.charDraftField] = el.dataset.charDraftMulti === '1' ? charParseList(el.value) : el.value;
    } else if (el.dataset.charDraftKey === 'tags') {
      draft.tags = charParseList(el.value);
    } else if (el.dataset.charDraftKey) {
      draft[el.dataset.charDraftKey] = el.value;
    }
    return;
  }
  const c = charSelectedCharacter();
  if (!c) return;
  if (el.dataset.charField) {
    c.profile ??= {};
    c.profile[el.dataset.charField] = el.value;
    c.updatedAt = charNow();
    if (el.dataset.charField === 'name') {
      const titleEl = document.querySelector('[data-char-title-display]');
      if (titleEl) titleEl.textContent = el.value.trim() || '未命名角色';
    }
    charScheduleSaveLibrary(false);
  } else if (el.hasAttribute('data-char-notes')) {
    c.notes = el.value;
    c.updatedAt = charNow();
    charScheduleSaveLibrary(false);
  }
});

document.addEventListener('change', async e => {
  const el = e.target;
  if (el.hasAttribute('data-char-ref-input') && el.files?.length) {
    const files = Array.from(el.files);
    el.value = '';
    await charUploadImageToLibrary(files, 'card-ref');
    return;
  }
  if (el.hasAttribute('data-char-asset-file') && el.files?.length) {
    const files = Array.from(el.files);
    el.value = '';
    await charUploadImageToLibrary(files, 'asset-ref');
    return;
  }
  if (el.hasAttribute('data-char-render-file') && el.files?.[0]) {
    const file = el.files[0];
    el.value = '';
    await charUploadImageToLibrary(file, 'render-ref');
    return;
  }
  if ((el.hasAttribute('data-char-render-direct-file') || el.hasAttribute('data-char-render-quick-file')) && el.files?.length) {
    const files = Array.from(el.files);
    el.value = '';
    await charUploadImageToLibrary(files, 'render-direct');
    return;
  }
  if (el.hasAttribute('data-char-render-filter-char')) {
    charRenderFilterCharId = el.value;
    charRenderCurrentView();
    return;
  }
  if (el.dataset.charAssetType) {
    charAssetSelectedTypes[el.dataset.charAssetType] = Boolean(el.checked);
    charRenderCurrentView();
  }
});

document.addEventListener('dragover', e => {
  const drop = e.target.closest?.('[data-char-drop]');
  if (!drop || drop.disabled) return;
  e.preventDefault();
  drop.classList.add('is-dragging');
});

document.addEventListener('dragleave', e => {
  const drop = e.target.closest?.('[data-char-drop]');
  if (!drop) return;
  drop.classList.remove('is-dragging');
});

document.addEventListener('drop', async e => {
  const drop = e.target.closest?.('[data-char-drop]');
  if (!drop) return;
  e.preventDefault();
  drop.classList.remove('is-dragging');
  const files = Array.from(e.dataTransfer?.files || []);
  if (files.length) await charUploadImageToLibrary(files, drop.dataset.charDrop);
});

if (typeof window !== 'undefined') {
  window.addEventListener('paste', async e => {
    if (typeof view === 'undefined' || view !== 'characters') return;
    if (e.defaultPrevented) return;
    const target = e.target;
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]')) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    if (!files.length) return;
    e.preventDefault();
    if (charLabTab === 'card' && charSelectedCharacter() && charLabStep === 1 && charLabRefMode === 'upload') {
      await charUploadImageToLibrary(files, 'card-ref');
    } else if (charLabTab === 'assets' && charAssetSubTab === 'ingest') {
      await charUploadImageToLibrary(files, 'asset-ref');
    } else if (charLabTab === 'render' && charRenderPanelMode === 'upload') {
      await charUploadImageToLibrary(files, 'render-direct');
    } else if (charLabTab === 'render' && charRenderSourceMode === 'upload') {
      await charUploadImageToLibrary(files[0], 'render-ref');
    }
  });
}

if (typeof window !== 'undefined' && typeof MutationObserver !== 'undefined') {
  queueMicrotask(() => {
    if (!charLabLoaded && charIsLocalOrigin()) charLoadLibrary();
  });
}
