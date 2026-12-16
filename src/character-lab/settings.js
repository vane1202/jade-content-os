import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_LIBRARY_DIR = path.join(PROJECT_ROOT, 'local-data', 'character-lab');
const DEFAULT_CONFIG_FILE = path.join(PROJECT_ROOT, 'local-data', 'character-lab-config.json');

export const VERSION = '3.1.0';

export const DEFAULTS = Object.freeze({
  libraryDir: DEFAULT_LIBRARY_DIR,
  codexCommand: '',
  codexHome: '~/.codex',
  imageModel: 'gpt-6-sol',
  analysisModel: 'gpt-6-sol',
  imageReasoningEffort: 'low',
  analysisReasoningEffort: 'low',
  imageTimeoutMs: 240_000,
  analysisTimeoutMs: 180_000,
  profileTimeoutMs: 120_000,
  maxUploadBytes: 20 * 1024 * 1024,
  maxPromptChars: 8_000,
  maxRecentRenders: 8,
  thumbnailMaxSide: 460,
  allowRemoteImageFetch: true,
  allowLocalImagePaths: true,
});

const EFFORTS = new Set(['low', 'medium', 'high']);

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function expandHome(value) {
  const s = text(value);
  if (!s) return '';
  if (s === '~') return os.homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) {
    return path.join(os.homedir(), s.slice(2));
  }
  return s;
}

function pick(overrideVal, envVal, fileVal, fallback) {
  if (overrideVal !== undefined && overrideVal !== null && overrideVal !== '') return overrideVal;
  if (envVal !== undefined && envVal !== null && envVal !== '') return envVal;
  if (fileVal !== undefined && fileVal !== null && fileVal !== '') return fileVal;
  return fallback;
}

function pickEnv(env, ...keys) {
  for (const key of keys) {
    const val = env?.[key];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
  }
  return undefined;
}

function readBoolean(name, value, fallback, errors) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0') return false;
  }
  errors.push(name + ' 必须是布尔值');
  return fallback;
}

function readInteger(name, value, fallback, min, max, errors) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    errors.push(name + ' 必须是 ' + min + '–' + max + ' 之间的整数');
    return fallback;
  }
  return number;
}

function readEffort(name, value, fallback, errors) {
  const effort = text(value) || fallback;
  if (!EFFORTS.has(effort)) {
    errors.push(name + ' 必须是 low / medium / high');
    return fallback;
  }
  return effort;
}

function readFileConfig(configFilePath) {
  if (!configFilePath) return {};
  try {
    const raw = fs.readFileSync(configFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('character-lab-config.json 必须是 JSON 对象');
    }
    return parsed;
  } catch (error) {
    if (error?.code === 'ENOENT') return {};
    if (error instanceof SyntaxError) {
      throw new Error('character-lab-config.json 不是有效的 JSON');
    }
    throw error;
  }
}

export function resolveSettings(
  overrides = {},
  env = process.env,
  configFilePath = DEFAULT_CONFIG_FILE,
) {
  const raw = overrides && typeof overrides === 'object' && !Array.isArray(overrides) ? overrides : {};
  const fileCfg = readFileConfig(configFilePath);
  const errors = [];

  const libraryDirRaw = pick(
    text(raw.libraryDir),
    pickEnv(env, 'JADE_CHARACTER_LAB_DIR', 'SCL_LIBRARY_DIR'),
    text(fileCfg.libraryDir),
    DEFAULTS.libraryDir,
  );
  const libraryDir = path.resolve(expandHome(libraryDirRaw));

  const codexCommand = pick(
    text(raw.codexCommand),
    pickEnv(env, 'JADE_CHARACTER_LAB_CODEX_COMMAND', 'CODEX_COMMAND'),
    text(fileCfg.codexCommand),
    DEFAULTS.codexCommand,
  );

  const codexHomeRaw = pick(
    text(raw.codexHome),
    pickEnv(env, 'JADE_CHARACTER_LAB_CODEX_HOME', 'CODEX_HOME'),
    text(fileCfg.codexHome),
    DEFAULTS.codexHome,
  );
  const codexHome = path.resolve(expandHome(codexHomeRaw));

  const imageModel = pick(
    text(raw.imageModel),
    pickEnv(env, 'JADE_CHARACTER_LAB_IMAGE_MODEL'),
    text(fileCfg.imageModel),
    DEFAULTS.imageModel,
  );
  const analysisModel = pick(
    text(raw.analysisModel),
    pickEnv(env, 'JADE_CHARACTER_LAB_ANALYSIS_MODEL'),
    text(fileCfg.analysisModel),
    DEFAULTS.analysisModel,
  );

  const imageReasoningEffort = readEffort(
    'imageReasoningEffort',
    pick(
      raw.imageReasoningEffort,
      pickEnv(env, 'JADE_CHARACTER_LAB_IMAGE_REASONING_EFFORT'),
      fileCfg.imageReasoningEffort,
      DEFAULTS.imageReasoningEffort,
    ),
    DEFAULTS.imageReasoningEffort,
    errors,
  );
  const analysisReasoningEffort = readEffort(
    'analysisReasoningEffort',
    pick(
      raw.analysisReasoningEffort,
      pickEnv(env, 'JADE_CHARACTER_LAB_ANALYSIS_REASONING_EFFORT'),
      fileCfg.analysisReasoningEffort,
      DEFAULTS.analysisReasoningEffort,
    ),
    DEFAULTS.analysisReasoningEffort,
    errors,
  );

  const imageTimeoutMs = readInteger(
    'imageTimeoutMs',
    pick(raw.imageTimeoutMs, pickEnv(env, 'JADE_CHARACTER_LAB_IMAGE_TIMEOUT_MS'), fileCfg.imageTimeoutMs, undefined),
    DEFAULTS.imageTimeoutMs,
    30_000,
    900_000,
    errors,
  );
  const analysisTimeoutMs = readInteger(
    'analysisTimeoutMs',
    pick(raw.analysisTimeoutMs, pickEnv(env, 'JADE_CHARACTER_LAB_ANALYSIS_TIMEOUT_MS'), fileCfg.analysisTimeoutMs, undefined),
    DEFAULTS.analysisTimeoutMs,
    30_000,
    900_000,
    errors,
  );
  const profileTimeoutMs = readInteger(
    'profileTimeoutMs',
    pick(raw.profileTimeoutMs, pickEnv(env, 'JADE_CHARACTER_LAB_PROFILE_TIMEOUT_MS'), fileCfg.profileTimeoutMs, undefined),
    DEFAULTS.profileTimeoutMs,
    30_000,
    900_000,
    errors,
  );
  const maxUploadBytes = readInteger(
    'maxUploadBytes',
    pick(raw.maxUploadBytes, pickEnv(env, 'JADE_CHARACTER_LAB_MAX_UPLOAD_BYTES'), fileCfg.maxUploadBytes, undefined),
    DEFAULTS.maxUploadBytes,
    1 * 1024 * 1024,
    100 * 1024 * 1024,
    errors,
  );
  const maxPromptChars = readInteger(
    'maxPromptChars',
    pick(raw.maxPromptChars, pickEnv(env, 'JADE_CHARACTER_LAB_MAX_PROMPT_CHARS'), fileCfg.maxPromptChars, undefined),
    DEFAULTS.maxPromptChars,
    1_000,
    50_000,
    errors,
  );
  const maxRecentRenders = readInteger(
    'maxRecentRenders',
    pick(raw.maxRecentRenders, pickEnv(env, 'JADE_CHARACTER_LAB_MAX_RECENT_RENDERS'), fileCfg.maxRecentRenders, undefined),
    DEFAULTS.maxRecentRenders,
    1,
    50,
    errors,
  );
  const thumbnailMaxSide = readInteger(
    'thumbnailMaxSide',
    pick(raw.thumbnailMaxSide, pickEnv(env, 'JADE_CHARACTER_LAB_THUMBNAIL_MAX_SIDE'), fileCfg.thumbnailMaxSide, undefined),
    DEFAULTS.thumbnailMaxSide,
    128,
    1_024,
    errors,
  );

  const allowRemoteImageFetch = readBoolean(
    'allowRemoteImageFetch',
    pick(raw.allowRemoteImageFetch, pickEnv(env, 'JADE_CHARACTER_LAB_ALLOW_REMOTE_IMAGE_FETCH'), fileCfg.allowRemoteImageFetch, undefined),
    DEFAULTS.allowRemoteImageFetch,
    errors,
  );
  const allowLocalImagePaths = readBoolean(
    'allowLocalImagePaths',
    pick(raw.allowLocalImagePaths, pickEnv(env, 'JADE_CHARACTER_LAB_ALLOW_LOCAL_IMAGE_PATHS'), fileCfg.allowLocalImagePaths, undefined),
    DEFAULTS.allowLocalImagePaths,
    errors,
  );

  if (errors.length) {
    throw new Error('Character Studio config: ' + errors.join('；'));
  }

  return Object.freeze({
    version: VERSION,
    libraryDir,
    codexCommand,
    codexHome,
    imageModel,
    analysisModel,
    imageReasoningEffort,
    analysisReasoningEffort,
    imageTimeoutMs,
    analysisTimeoutMs,
    profileTimeoutMs,
    maxUploadBytes,
    maxPromptChars,
    maxRecentRenders,
    thumbnailMaxSide,
    allowRemoteImageFetch,
    allowLocalImagePaths,
  });
}

export function getClientConfig(settings) {
  return {
    version: settings.version,
    libraryDir: settings.libraryDir,
    imageModel: settings.imageModel,
    analysisModel: settings.analysisModel,
    imageTimeoutMs: settings.imageTimeoutMs,
    analysisTimeoutMs: settings.analysisTimeoutMs,
    profileTimeoutMs: settings.profileTimeoutMs,
    maxUploadBytes: settings.maxUploadBytes,
    maxPromptChars: settings.maxPromptChars,
    maxRecentRenders: settings.maxRecentRenders,
    thumbnailMaxSide: settings.thumbnailMaxSide,
    allowRemoteImageFetch: settings.allowRemoteImageFetch,
    allowLocalImagePaths: settings.allowLocalImagePaths,
  };
}

export function formatBytes(bytes) {
  const mb = bytes / (1024 * 1024);
  return (Number.isInteger(mb) ? String(mb) : mb.toFixed(1)) + ' MB';
}

export function codexEnvironment(settings, baseEnv = process.env) {
  return { ...baseEnv, NO_COLOR: '1', CODEX_HOME: settings.codexHome };
}
