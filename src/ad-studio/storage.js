import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  isLoopbackHttpUrl,
  normalizeAdCampaign,
  normalizeAdDelivery,
  normalizeAdVariant,
} from './models.js';

export const DEFAULT_AD_STUDIO_CONFIG = Object.freeze({
  workbenchDir: 'D:\\Antigravity\\Ai视频\\projects\\20261224-global-jade-ads',
  workbenchUrl: 'http://127.0.0.1:18710',
  museUrl: 'http://127.0.0.1:18610',
  pythonPath: '',
});

export const MAX_AD_STUDIO_BACKUPS = 40;

function makeHttpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function validateLoopbackUrl(value, fieldName = 'URL') {
  if (typeof value !== 'string') {
    throw makeHttpError(400, fieldName + ' 必须是字符串');
  }
  const trimmed = value.trim();
  const origin = isLoopbackHttpUrl(trimmed);
  if (!origin) {
    throw makeHttpError(400, fieldName + ' 仅允许本机回环地址（127.0.0.1 / localhost / [::1]，且协议为 http/https）');
  }
  return origin;
}

function validatePathField(value, fieldName, { allowEmpty = true } = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw makeHttpError(400, fieldName + ' 必须是字符串');
  }
  if (value.includes('\0')) {
    throw makeHttpError(400, fieldName + ' 包含非法字符');
  }
  const trimmed = value.trim();
  if (!trimmed && !allowEmpty) {
    throw makeHttpError(400, fieldName + ' 不能为空');
  }
  return trimmed;
}

export function validateAdStudioConfig(input, current = DEFAULT_AD_STUDIO_CONFIG) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const base = { ...DEFAULT_AD_STUDIO_CONFIG, ...(current || {}) };

  const workbenchDir = src.workbenchDir !== undefined
    ? validatePathField(src.workbenchDir, 'workbenchDir', { allowEmpty: false })
    : base.workbenchDir;
  const workbenchUrl = src.workbenchUrl !== undefined
    ? validateLoopbackUrl(src.workbenchUrl, 'workbenchUrl')
    : validateLoopbackUrl(base.workbenchUrl, 'workbenchUrl');
  const museUrl = src.museUrl !== undefined
    ? validateLoopbackUrl(src.museUrl, 'museUrl')
    : validateLoopbackUrl(base.museUrl, 'museUrl');
  const pythonPath = src.pythonPath !== undefined
    ? validatePathField(src.pythonPath, 'pythonPath', { allowEmpty: true })
    : base.pythonPath;

  return { workbenchDir, workbenchUrl, museUrl, pythonPath };
}

export function emptyCampaignsStore() {
  return {
    schemaVersion: 1,
    campaigns: [],
    variants: [],
    deliveries: [],
    jobs: [],
  };
}

function normalizeCampaignsStore(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return emptyCampaignsStore();
  }
  return {
    schemaVersion: 1,
    campaigns: Array.isArray(raw.campaigns) ? raw.campaigns.filter(c => c && typeof c === 'object') : [],
    variants: Array.isArray(raw.variants) ? raw.variants.filter(v => v && typeof v === 'object') : [],
    deliveries: Array.isArray(raw.deliveries) ? raw.deliveries.filter(d => d && typeof d === 'object') : [],
    jobs: Array.isArray(raw.jobs) ? raw.jobs.filter(j => j && typeof j === 'object') : [],
  };
}

function writeAtomicWithBackup(filePath, backupsDir, tag, data, maxBackups = MAX_AD_STUDIO_BACKUPS) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });

  if (fs.existsSync(filePath)) {
    const backupName = `${Date.now()}-${randomUUID()}-${tag}.json`;
    fs.copyFileSync(filePath, path.join(backupsDir, backupName));
    const files = fs.readdirSync(backupsDir).filter(f => f.endsWith('.json')).sort();
    const excess = Math.max(0, files.length - maxBackups);
    for (const old of files.slice(0, excess)) {
      try {
        fs.unlinkSync(path.join(backupsDir, old));
      } catch {
        // Best-effort pruning
      }
    }
  }

  const temp = `${filePath}.tmp-${randomUUID()}`;
  const payload = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(temp, payload, 'utf8');
  try {
    let lastErr = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        fs.renameSync(temp, filePath);
        return;
      } catch (err) {
        lastErr = err;
        if ((err?.code === 'EPERM' || err?.code === 'EBUSY') && attempt < 3) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    if (lastErr) throw lastErr;
  } catch (err) {
    try {
      fs.unlinkSync(temp);
    } catch {}
    throw err;
  }
}

export function createAdStudioStorage({
  root = process.cwd(),
  localDataDir = null,
  maxBackups = MAX_AD_STUDIO_BACKUPS,
} = {}) {
  const dir = path.join(localDataDir || path.join(root, 'local-data'), 'ad-studio');
  const backupsDir = path.join(dir, 'backups');
  const configFile = path.join(dir, 'config.json');
  const campaignsFile = path.join(dir, 'campaigns.json');

  function ensureDirs() {
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(backupsDir, { recursive: true });
  }

  function readJsonFile(target, fallback) {
    try {
      if (!fs.existsSync(target)) return fallback();
      return JSON.parse(fs.readFileSync(target, 'utf8'));
    } catch {
      return fallback();
    }
  }

  function readConfig() {
    const raw = readJsonFile(configFile, () => ({}));
    try {
      return validateAdStudioConfig(raw, DEFAULT_AD_STUDIO_CONFIG);
    } catch {
      return { ...DEFAULT_AD_STUDIO_CONFIG };
    }
  }

  function saveConfig(patch) {
    ensureDirs();
    const current = readConfig();
    const next = validateAdStudioConfig(patch, current);
    writeAtomicWithBackup(configFile, backupsDir, 'config', next, maxBackups);
    return next;
  }

  function readStore() {
    const raw = readJsonFile(campaignsFile, emptyCampaignsStore);
    return normalizeCampaignsStore(raw);
  }

  function saveStore(data) {
    ensureDirs();
    const normalized = normalizeCampaignsStore(data);
    writeAtomicWithBackup(campaignsFile, backupsDir, 'campaigns', normalized, maxBackups);
    return normalized;
  }

  function upsertCampaign(input) {
    const store = readStore();
    const item = normalizeAdCampaign(input);
    if (!item.campaignId) throw makeHttpError(400, '缺少 campaignId');
    const idx = store.campaigns.findIndex(c => (c.campaignId || c.campaign_id || c.id) === item.campaignId);
    if (idx >= 0) store.campaigns[idx] = { ...store.campaigns[idx], ...item };
    else store.campaigns.push(item);
    saveStore(store);
    return item;
  }

  function upsertVariant(input) {
    const store = readStore();
    const item = normalizeAdVariant(input);
    const idx = store.variants.findIndex(v => v.id === item.id);
    if (idx >= 0) store.variants[idx] = { ...store.variants[idx], ...item };
    else store.variants.push(item);
    saveStore(store);
    return item;
  }

  function upsertDelivery(input) {
    const store = readStore();
    const item = normalizeAdDelivery(input);
    const idx = store.deliveries.findIndex(d => d.id === item.id);
    if (idx >= 0) store.deliveries[idx] = { ...store.deliveries[idx], ...item };
    else store.deliveries.push(item);
    saveStore(store);
    return item;
  }

  function upsertJob(job) {
    if (!job || typeof job !== 'object' || !job.job_id) {
      throw makeHttpError(400, '缺少 job_id');
    }
    const store = readStore();
    const id = String(job.job_id);
    const record = { ...job, job_id: id, updatedAt: new Date().toISOString() };
    const idx = store.jobs.findIndex(j => String(j.job_id || j.id) === id);
    if (idx >= 0) store.jobs[idx] = { ...store.jobs[idx], ...record };
    else store.jobs.push(record);
    saveStore(store);
    return record;
  }

  return {
    dir,
    backupsDir,
    configFile,
    campaignsFile,
    ensureDirs,
    readConfig,
    saveConfig,
    readStore,
    saveStore,
    upsertCampaign,
    upsertVariant,
    upsertDelivery,
    upsertJob,
  };
}
