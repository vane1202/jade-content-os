import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { constants as fsConstants, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAssetAnalysisPrompt,
  buildAssetCodexInstruction,
  buildAssetImagePrompt,
  buildCodexImagePrompt,
  buildProfileCompletePrompt,
  buildReferenceCodexInstruction,
  buildReferencePrompt,
  buildRenderCodexInstruction,
} from './prompts.js';
import { codexEnvironment, expandHome } from './settings.js';
import {
  ID_PATTERN,
  MAX_REFERENCE_PROMPT,
  httpError,
  mimeFor,
  normalizeAssetAnalysis,
  normalizeAssetType,
  normalizeProfile,
  pngSize,
  readReferenceImageIds,
} from './storage.js';

const PROFILE_LIMITS = {
  name: 80,
  gender: 20,
  age: 20,
  region: 80,
  height: 40,
  occupation: 80,
  hobbies: 120,
  personality: 400,
};

export function parseJsonLoose(textValue) {
  const trimmed = String(textValue || '').trim();
  const fenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(fenced);
  } catch {
    // Fall through to the brace slice.
  }
  const start = fenced.indexOf('{');
  const end = fenced.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(fenced.slice(start, end + 1));
    } catch {
      // Fall through to error.
    }
  }
  throw httpError(502, 'Codex 没有返回有效的 JSON');
}

export function extractPaths(textValue, roots) {
  const rootList = (Array.isArray(roots) ? roots : [roots]).filter(Boolean).map(r => path.resolve(r));
  const isInsideAny = candidate => rootList.some(root => {
    const rel = path.relative(root, candidate);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
  const found = [];
  const patterns = [
    /(?:file:\/\/)?(~\/[^\s"'<>)]+?\.(?:png|jpe?g|webp)|\/[^\s"'<>)]+?\.(?:png|jpe?g|webp))/gi,
    /(?:file:\/\/\/)?([A-Za-z]:[\\/][^\r\n"'<>|?*]+?\.(?:png|jpe?g|webp))/gi,
  ];
  for (const pattern of patterns) {
    for (const match of String(textValue || '').matchAll(pattern)) {
      let value = match[1];
      if (value.startsWith('~/') || value.startsWith('~\\')) {
        value = path.join(os.homedir(), value.slice(2));
      }
      const candidate = path.resolve(value);
      if (isInsideAny(candidate) && !found.includes(candidate)) {
        found.push(candidate);
      }
    }
  }
  return found;
}

export function extractThreadIdFromJsonl(stdout) {
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.startsWith('{')) continue;
    try {
      const evt = JSON.parse(line);
      if (typeof evt.thread_id === 'string' && evt.thread_id) {
        return evt.thread_id;
      }
    } catch {}
  }
  return '';
}

export async function findNewestImage(root, since) {
  let newest = null;
  let newestMtime = 0;
  async function walk(dir, depth) {
    if (depth > 4) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) continue;
      try {
        const stat = await fs.stat(full);
        if (stat.mtimeMs < since - 5000) continue;
        if (stat.mtimeMs > newestMtime) {
          newest = full;
          newestMtime = stat.mtimeMs;
        }
      } catch {
        // Ignore files that disappear while scanning.
      }
    }
  }
  await walk(root, 0);
  return newest;
}

export async function resolveCodexCommand(settings, env = process.env) {
  const explicit = String(settings?.codexCommand || '').trim();
  if (explicit) return expandHome(explicit);

  // Check Windows Codex Desktop bundle first.
  const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const winCodexDir = path.join(localAppData, 'OpenAI', 'Codex', 'bin');
  try {
    const subdirs = await fs.readdir(winCodexDir, { withFileTypes: true });
    const candidates = [];
    for (const entry of subdirs) {
      if (!entry.isDirectory()) continue;
      const exe = path.join(winCodexDir, entry.name, 'codex.exe');
      try {
        const stat = await fs.stat(exe);
        if (stat.isFile()) candidates.push({ exe, mtimeMs: stat.mtimeMs });
      } catch {}
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (candidates[0]) return candidates[0].exe;
  } catch {}

  const unixCandidates = [
    path.join(os.homedir(), '.local/bin/codex'),
    '/opt/homebrew/bin/codex',
    '/usr/local/bin/codex',
  ];
  for (const candidate of unixCandidates) {
    try {
      await fs.access(candidate, fsConstants.X_OK);
      return candidate;
    } catch {}
  }

  // Fallback to PATH binaries.
  const pathNames = process.platform === 'win32' ? ['codex.exe', 'codex.cmd'] : ['codex'];
  for (const dir of String(env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const bin of pathNames) {
      const full = path.join(dir, bin);
      try {
        const stat = await fs.stat(full);
        if (stat.isFile()) return full;
      } catch {}
    }
  }
  return 'codex';
}

export function defaultRunProcess(command, args, options) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env,
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(error);
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch {}
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
      }, 2000).unref?.();
      finish(httpError(504, 'Codex 执行超时'));
    }, options.timeoutMs);

    child.stdout.on('data', chunk => {
      if (stdout.length < 500_000) stdout += chunk.toString();
    });
    child.stderr.on('data', chunk => {
      if (stderr.length < 40_000) stderr += chunk.toString();
    });
    child.stdin.on('error', () => {});
    child.on('error', error => {
      finish(httpError(502, error.code === 'ENOENT'
        ? '找不到 codex 命令，请确认 Codex CLI 已安装并在 PATH 中'
        : '无法启动 Codex CLI'));
    });
    child.on('close', code => {
      if (code !== 0) {
        const combined = stdout + '\n' + stderr;
        let message = 'Codex 生成失败（退出码 ' + code + '）';
        if (/login|auth|credential|unauthorized|sign.?in/i.test(combined)) {
          message = 'Codex 登录不可用，请先确认本机 Codex CLI 已登录';
        } else if (/usage|rate.?limit|quota/i.test(combined)) {
          message = 'Codex 额度或请求频率受限，请稍后重试';
        }
        const failure = httpError(502, message);
        failure.output = combined;
        finish(failure);
        return;
      }
      finish(null, { stdout, stderr });
    });
    child.stdin.end(options.stdinText ?? '');
  });
}

function shouldPassModel(model) {
  const m = String(model || '').trim();
  return Boolean(m) && !['auto', 'default'].includes(m.toLowerCase());
}

function normalizeReferenceFiles(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.filter(reference => reference && typeof reference.file === 'string');
}

export function createCharacterLabCodex(settings, storage, deps = {}) {
  const runProcess = deps.runProcess || defaultRunProcess;
  const resolveCmd = deps.resolveCodexCommand || (() => resolveCodexCommand(settings));
  const schemaBaseUrl = new URL('./', import.meta.url);

  function generatedRoot() {
    return path.resolve(settings.codexHome, 'generated_images');
  }

  async function generateImageBytes(instruction, referenceFiles = []) {
    const root = generatedRoot();
    await fs.mkdir(root, { recursive: true });
    const workdir = await fs.mkdtemp(path.join(os.tmpdir(), 'jade-charlab-codex-'));
    const outFile = path.join(workdir, 'last-message.txt');
    const started = Date.now();
    const command = await resolveCmd();
    const args = [
      'exec',
      '--ignore-user-config',
      '--ephemeral',
      '--skip-git-repo-check',
      '-s', 'read-only',
      '--disable', 'shell_tool',
      '--disable', 'apps',
      '--enable', 'image_generation',
      '-c', 'web_search="disabled"',
      '-c', 'project_doc_max_bytes=0',
      '-c', 'model_reasoning_effort="' + settings.imageReasoningEffort + '"',
      '-C', workdir,
      '--color', 'never',
      '--json',
      '-o', outFile,
    ];
    if (shouldPassModel(settings.imageModel)) {
      args.push('-m', settings.imageModel);
    }
    for (const reference of normalizeReferenceFiles(referenceFiles)) {
      args.push('-i', reference.file);
    }
    args.push('-');

    try {
      const result = await runProcess(command, args, {
        cwd: workdir,
        env: codexEnvironment(settings),
        timeoutMs: settings.imageTimeoutMs,
        stdinText: instruction,
      });
      let lastMessage = '';
      try {
        lastMessage = await fs.readFile(outFile, 'utf8');
      } catch {}
      const combined = [lastMessage, result.stdout, result.stderr].filter(Boolean).join('\n');
      const roots = [root, settings.codexHome];
      const extracted = extractPaths(combined, roots);
      let imagePath = null;
      for (const candidate of extracted.reverse()) {
        try {
          const stat = await fs.stat(candidate);
          if (stat.isFile() && stat.size > 0) {
            imagePath = candidate;
            break;
          }
        } catch {}
      }
      if (!imagePath) {
        const threadId = extractThreadIdFromJsonl(result.stdout);
        if (threadId) {
          imagePath = await findNewestImage(path.join(root, threadId), started);
        }
      }
      if (!imagePath) imagePath = await findNewestImage(root, started);
      if (!imagePath) imagePath = await findNewestImage(settings.codexHome, started);
      if (!imagePath) {
        const failure = httpError(502, 'Codex 没有返回图片路径');
        failure.output = combined;
        throw failure;
      }
      const bytes = await fs.readFile(imagePath);
      return { bytes, mime: mimeFor(imagePath), path: imagePath };
    } finally {
      await fs.rm(workdir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function runJsonCompletion(prompt, schemaName, timeoutMs, referenceFiles = []) {
    const workdir = await fs.mkdtemp(path.join(os.tmpdir(), 'jade-charlab-json-'));
    const outFile = path.join(workdir, 'result.json');
    const schemaSource = await fs.readFile(fileURLToPath(new URL(schemaName, schemaBaseUrl)), 'utf8');
    const schemaPath = path.join(workdir, schemaName);
    await fs.writeFile(schemaPath, schemaSource, 'utf8');
    const command = await resolveCmd();
    const args = [
      'exec',
      '--ignore-user-config',
      '--ephemeral',
      '--skip-git-repo-check',
      '-s', 'read-only',
      '--disable', 'shell_tool',
      '--disable', 'apps',
      '--disable', 'image_generation',
      '-c', 'web_search="disabled"',
      '-c', 'project_doc_max_bytes=0',
      '-c', 'model_reasoning_effort="' + settings.analysisReasoningEffort + '"',
      '-C', workdir,
      '--color', 'never',
    ];
    if (shouldPassModel(settings.analysisModel)) {
      args.push('-m', settings.analysisModel);
    }
    for (const reference of normalizeReferenceFiles(referenceFiles)) {
      args.push('-i', reference.file);
    }
    args.push('--output-schema', schemaPath, '-o', outFile, '-');

    try {
      await runProcess(command, args, {
        cwd: workdir,
        env: codexEnvironment(settings),
        timeoutMs,
        stdinText: prompt,
      });
      let textValue;
      try {
        textValue = await fs.readFile(outFile, 'utf8');
      } catch {
        throw httpError(502, 'Codex 没有返回结果');
      }
      return parseJsonLoose(textValue);
    } finally {
      await fs.rm(workdir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function generateWithCodex(prompt, referenceImageIds) {
    const ids = Array.isArray(referenceImageIds) ? referenceImageIds : (referenceImageIds ? [referenceImageIds] : []);
    const references = [];
    for (const id of ids) {
      const reference = await storage.existingImageFile(id);
      if (!reference) throw httpError(404, '参考图不存在，请重新上传');
      references.push(reference);
    }
    if (!references.length) throw httpError(400, '至少需要一张参考图');
    return generateImageBytes(buildCodexImagePrompt(prompt), references);
  }

  async function completeProfile(rawProfile, options = {}) {
    const current = normalizeProfile(rawProfile);
    const referencePrompt = typeof options.referencePrompt === 'string'
      ? options.referencePrompt.slice(0, MAX_REFERENCE_PROMPT).trim()
      : '';
    const ids = readReferenceImageIds(options);
    const referenceFiles = [];
    for (const id of ids) {
      const reference = await storage.existingImageFile(id);
      if (reference) referenceFiles.push(reference);
    }
    const existingNames = Array.isArray(options.existingNames)
      ? options.existingNames.map(name => (typeof name === 'string' ? name.trim() : '')).filter(Boolean)
      : [];
    const forbidden = new Set(existingNames);
    const seed = randomUUID().slice(0, 8);
    let suggestion = await runJsonCompletion(
      buildProfileCompletePrompt(current, referencePrompt, { seed, existingNames: [...forbidden] }),
      'profile.schema.json',
      settings.profileTimeoutMs,
      referenceFiles,
    );
    const firstName = typeof suggestion?.name === 'string' ? suggestion.name.trim() : '';
    if (!current.name && firstName && forbidden.has(firstName)) {
      const retrySeed = randomUUID().slice(0, 8);
      const retryNames = [...forbidden, firstName];
      suggestion = await runJsonCompletion(
        buildProfileCompletePrompt(current, referencePrompt, {
          seed: retrySeed,
          existingNames: retryNames,
          retryNote: '“' + firstName + '”已经用过，本轮必须换一个不同的名字。',
        }),
        'profile.schema.json',
        settings.profileTimeoutMs,
        referenceFiles,
      );
    }
    const merged = { ...current };
    const filled = [];
    for (const key of Object.keys(merged)) {
      if (merged[key]) continue;
      const rawVal = suggestion?.[key];
      const limit = PROFILE_LIMITS[key] || 80;
      const value = typeof rawVal === 'string' ? rawVal.slice(0, limit).trim() : '';
      if (value) {
        merged[key] = value;
        filled.push(key);
      }
    }
    return { profile: merged, filled };
  }

  async function generateReferenceImage(rawPrompt) {
    const brief = typeof rawPrompt === 'string' ? rawPrompt.slice(0, MAX_REFERENCE_PROMPT).trim() : '';
    if (!brief) throw httpError(400, '请先填写角色提示词');
    const image = await generateImageBytes(buildReferenceCodexInstruction(buildReferencePrompt(brief)), null);
    const id = 'img_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    await storage.saveImage(id, image.bytes);
    const size = pngSize(image.bytes);
    return { imageId: id, mime: image.mime, width: size.width, height: size.height };
  }

  async function analyzeAssetReference(referenceImageIds) {
    const ids = Array.isArray(referenceImageIds) ? referenceImageIds : (referenceImageIds ? [referenceImageIds] : []);
    const sources = [];
    for (const id of ids) {
      const source = await storage.existingAssetSource(id);
      if (!source) throw httpError(404, '参考图不存在，请重新上传');
      sources.push(source);
    }
    if (!sources.length) throw httpError(400, '至少需要一张参考图');
    const raw = await runJsonCompletion(
      buildAssetAnalysisPrompt(),
      'assets.schema.json',
      settings.analysisTimeoutMs,
      sources,
    );
    return normalizeAssetAnalysis(raw);
  }

  async function generateAssetEntry(type, referenceImageIds, rawAsset, sourceUrl) {
    const ids = Array.isArray(referenceImageIds) ? referenceImageIds : (referenceImageIds ? [referenceImageIds] : []);
    const sources = [];
    for (const id of ids) {
      const source = await storage.existingAssetSource(id);
      if (!source) throw httpError(404, '参考图不存在，请重新上传');
      sources.push(source);
    }
    if (!sources.length) throw httpError(400, '至少需要一张参考图');
    const asset = normalizeAssetType(type, rawAsset);
    const instruction = buildAssetCodexInstruction(type, buildAssetImagePrompt(type, asset));
    const generationSources = type === 'pose' ? sources.slice(0, 1) : sources;
    const image = await generateImageBytes(instruction, generationSources);
    return storage.saveAssetEntry(type, sources, asset, image, sourceUrl);
  }

  async function renderCharacterImage(prompt, referenceImageId = '', assetRefsRaw = []) {
    let reference = null;
    if (referenceImageId) {
      if (!ID_PATTERN.test(referenceImageId)) {
        throw httpError(400, '参考图 ID 不合法');
      }
      reference = await storage.existingImageFile(referenceImageId);
      if (!reference) throw httpError(404, '参考图不存在，请重新上传');
    }
    const assetRefs = await storage.resolveRenderAssetRefs(assetRefsRaw);
    const references = reference ? [reference, ...assetRefs] : assetRefs;
    return generateImageBytes(
      buildRenderCodexInstruction(prompt, {
        hasReference: Boolean(reference),
        assetTypes: assetRefs.map(item => item.type),
      }),
      references,
    );
  }

  return {
    resolveCodexCommand: resolveCmd,
    generateWithCodex,
    completeProfile,
    generateReferenceImage,
    analyzeAssetReference,
    generateAssetEntry,
    renderCharacterImage,
  };
}
