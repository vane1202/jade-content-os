import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { isLoopbackHttpUrl } from './models.js';

const SERVICE_META_FILE = '.workbench-service.json';
const BLOCKED_MEDIA_BASENAMES = new Set([
  '.workbench-service.json',
  '.env',
  'ledger.db',
  'ledger.db-wal',
  'ledger.db-shm',
]);
const BLOCKED_MEDIA_EXTS = new Set(['.db', '.db-wal', '.db-shm', '.sqlite', '.sqlite3']);
const SECRET_KEYS = new Set(['token', 'bridge_token', 'csrf_token', 'x-ad-bridge-token', 'x-workbench-token', 'muse2api_key']);

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function resolvePythonExecutable(customPath = '', workbenchDir = '', opts = {}) {
  const env = opts.env || process.env;
  const exists = opts.exists || fs.existsSync;

  const custom = typeof customPath === 'string' ? customPath.trim() : '';
  if (custom) return custom;

  const envPy = typeof env.JADE_PIPELINE_PYTHON === 'string' ? env.JADE_PIPELINE_PYTHON.trim() : '';
  if (envPy && exists(envPy)) return envPy;

  const appData = typeof env.APPDATA === 'string' ? env.APPDATA.trim() : '';
  if (appData) {
    const uvPy = path.join(appData, 'uv', 'tools', 'rea-video', 'Scripts', 'python.exe');
    if (exists(uvPy)) return uvPy;
  }

  const wbDir = typeof workbenchDir === 'string' ? workbenchDir.trim() : '';
  if (wbDir) {
    const venvPy = path.join(wbDir, '.venv', 'Scripts', 'python.exe');
    if (exists(venvPy)) return venvPy;
  }

  return 'python';
}

function runProbe(cmd, args, timeoutMs = 6000) {
  return new Promise(resolve => {
    try {
      execFile(
        cmd,
        args,
        {
          shell: false,
          windowsHide: true,
          timeout: timeoutMs,
          maxBuffer: 512 * 1024,
          env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
        },
        (err, stdout, stderr) => {
          resolve({
            ok: !err,
            stdout: String(stdout || '').trim(),
            stderr: String(stderr || '').trim(),
            error: err ? (err.killed ? '检测超时' : err.message) : null,
          });
        },
      );
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: '', error: err?.message || String(err) });
    }
  });
}

export async function detectEnvironment(config, opts = {}) {
  const probe = opts.runProbe || runProbe;
  const exists = opts.exists || fs.existsSync;
  const pythonPath = resolvePythonExecutable(config?.pythonPath, config?.workbenchDir, opts);

  const [pyVer, pyDeps, ffmpegRes, ffprobeRes] = await Promise.all([
    probe(pythonPath, ['--version'], 5000),
    probe(pythonPath, ['-c', 'import yaml, PIL; print("ok")'], 6000),
    probe('ffmpeg', ['-version'], 5000),
    probe('ffprobe', ['-version'], 5000),
  ]);

  const firstLine = text => String(text || '').split(/\r?\n/, 1)[0].trim();
  const workbenchDir = String(config?.workbenchDir || '');
  const desktopAppPath = workbenchDir ? path.join(workbenchDir, 'desktop_app.py') : '';

  const python = {
    path: pythonPath,
    ok: pyVer.ok,
    version: firstLine(pyVer.stdout || pyVer.stderr),
    depsOk: pyDeps.ok && pyDeps.stdout.includes('ok'),
    error: pyVer.ok ? (pyDeps.ok ? null : (firstLine(pyDeps.stderr) || '缺少 yaml 或 Pillow 依赖')) : (pyVer.error || '无法执行 Python'),
  };
  const ffmpeg = {
    ok: ffmpegRes.ok,
    version: firstLine(ffmpegRes.stdout || ffmpegRes.stderr),
    error: ffmpegRes.ok ? null : (ffmpegRes.error || '未检测到 ffmpeg'),
  };
  const ffprobe = {
    ok: ffprobeRes.ok,
    version: firstLine(ffprobeRes.stdout || ffprobeRes.stderr),
    error: ffprobeRes.ok ? null : (ffprobeRes.error || '未检测到 ffprobe'),
  };
  const workbenchDirExists = Boolean(workbenchDir && exists(workbenchDir));
  const desktopAppExists = Boolean(desktopAppPath && exists(desktopAppPath));

  return {
    python,
    ffmpeg,
    ffprobe,
    workbenchDirExists,
    desktopAppExists,
    ready: python.ok && python.depsOk && ffmpeg.ok && ffprobe.ok && desktopAppExists,
    checkedAt: new Date().toISOString(),
  };
}

export function readServiceMeta(workbenchDir) {
  if (!workbenchDir || typeof workbenchDir !== 'string') return null;
  const metaPath = path.join(workbenchDir, SERVICE_META_FILE);
  try {
    if (!fs.existsSync(metaPath)) return null;
    const data = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

export function sanitizeForClient(value) {
  if (Array.isArray(value)) return value.map(sanitizeForClient);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEYS.has(k.toLowerCase())) continue;
      out[k] = sanitizeForClient(v);
    }
    return out;
  }
  return value;
}

export function validateMediaRelPath(rawPath, workbenchDir) {
  if (typeof rawPath !== 'string') {
    throw httpError(400, '缺少 path 参数');
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0') || /[\x00-\x1f]/.test(trimmed)) {
    throw httpError(400, '非法媒体路径');
  }

  let candidate = trimmed.replaceAll('\\', '/');
  if (/^[A-Za-z]:\//.test(candidate) || candidate.startsWith('/')) {
    if (!workbenchDir) throw httpError(403, '禁止访问工作台目录以外的绝对路径');
    const resolvedRoot = path.resolve(workbenchDir);
    const resolvedTarget = path.resolve(trimmed);
    const rel = path.relative(resolvedRoot, resolvedTarget);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw httpError(403, '拒绝访问工作台根目录以外的文件');
    }
    candidate = rel.replaceAll('\\', '/');
  }

  const normalized = path.posix.normalize(candidate).replace(/^\/+/, '');
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    throw httpError(403, '非法媒体相对路径');
  }

  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw httpError(403, '路径不允许包含 ..');
    }
    if (seg.startsWith('.')) {
      throw httpError(403, '禁止访问隐藏或配置文件');
    }
  }

  const base = segments[segments.length - 1].toLowerCase();
  if (BLOCKED_MEDIA_BASENAMES.has(base)) {
    throw httpError(403, '禁止访问敏感或账本文件');
  }
  for (const ext of BLOCKED_MEDIA_EXTS) {
    if (base.endsWith(ext)) {
      throw httpError(403, '禁止访问数据库文件');
    }
  }

  return normalized;
}

export function rewriteMediaUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return rawUrl;
  const trimmed = rawUrl.trim();
  if (!trimmed) return rawUrl;
  try {
    if (trimmed.startsWith('/api/media?') || trimmed === '/api/media') {
      const parsed = new URL(trimmed, 'http://127.0.0.1');
      const p = parsed.searchParams.get('path');
      if (p) return '/api/ad-studio/media?path=' + encodeURIComponent(p);
      return rawUrl;
    }
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      if (parsed.pathname === '/api/media' && isLoopbackHttpUrl(parsed.origin)) {
        const p = parsed.searchParams.get('path');
        if (p) return '/api/ad-studio/media?path=' + encodeURIComponent(p);
      }
    }
  } catch {
    return rawUrl;
  }
  return rawUrl;
}

export function rewriteMediaUrls(value) {
  if (typeof value === 'string') return rewriteMediaUrl(value);
  if (Array.isArray(value)) return value.map(rewriteMediaUrls);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEYS.has(k.toLowerCase())) continue;
      out[k] = rewriteMediaUrls(v);
    }
    return out;
  }
  return value;
}

export async function requestPython(config, method, apiPath, {
  body = undefined,
  timeoutMs = 10_000,
  fetchImpl = globalThis.fetch,
} = {}) {
  const origin = isLoopbackHttpUrl(config?.workbenchUrl);
  if (!origin) {
    return { ok: false, status: 400, data: null, error: 'workbenchUrl 不是合法的本机回环地址' };
  }
  if (typeof apiPath !== 'string' || !apiPath.startsWith('/api/')) {
    return { ok: false, status: 400, data: null, error: '仅允许代理工作台 /api/ 接口' };
  }

  const upperMethod = String(method || 'GET').toUpperCase();
  const headers = { Accept: 'application/json' };
  let payload;
  if (upperMethod !== 'GET' && upperMethod !== 'HEAD') {
    headers.Origin = origin;
    const meta = readServiceMeta(config?.workbenchDir);
    if (meta && typeof meta.token === 'string' && meta.token) {
      headers['X-Ad-Bridge-Token'] = meta.token;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      payload = JSON.stringify(body);
    }
  }

  try {
    const resp = await fetchImpl(origin + apiPath, {
      method: upperMethod,
      headers,
      body: payload,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await resp.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text.slice(0, 500) };
      }
    }
    if (!resp.ok) {
      const msg = (data && typeof data.error === 'string' && data.error) || `工作台返回 HTTP ${resp.status}`;
      return { ok: false, status: resp.status, data: sanitizeForClient(data), error: msg };
    }
    return { ok: true, status: resp.status, data: sanitizeForClient(data), error: null };
  } catch (err) {
    const msg = err?.name === 'TimeoutError'
      ? '连接广告工作台超时'
      : '广告工作台离线（' + (err?.cause?.code || err?.message || '无法连接') + '）';
    return { ok: false, status: 503, data: null, error: msg };
  }
}

export async function verifyWorkbenchIdentity(config, opts = {}) {
  const healthRes = await requestPython(config, 'GET', '/api/health', {
    timeoutMs: opts.timeoutMs ?? 2500,
    fetchImpl: opts.fetchImpl,
  });
  if (!healthRes.ok) {
    return { online: false, verified: false, health: null, error: healthRes.error };
  }
  const h = healthRes.data || {};
  if (h.service === 'jade-ad-workbench') {
    return { online: true, verified: true, legacy: false, health: h, error: null };
  }
  if (h.status === 'ok') {
    const campRes = await requestPython(config, 'GET', '/api/campaigns', {
      timeoutMs: opts.timeoutMs ?? 2500,
      fetchImpl: opts.fetchImpl,
    });
    if (campRes.ok && campRes.data && Array.isArray(campRes.data.campaigns)) {
      return { online: true, verified: true, legacy: true, health: h, error: null };
    }
  }
  return {
    online: true,
    verified: false,
    health: null,
    error: '目标端口已有其他服务响应，但不是广告工作台',
  };
}

export async function checkHealth(config, opts = {}) {
  const workbenchUrl = isLoopbackHttpUrl(config?.workbenchUrl) || '';
  const museUrl = isLoopbackHttpUrl(config?.museUrl) || '';
  const identity = await verifyWorkbenchIdentity(config, opts);

  if (!identity.online) {
    return {
      workbench: {
        online: false,
        verified: false,
        url: workbenchUrl,
        service: null,
        pid: null,
        port: null,
        apiVersion: null,
        capabilities: [],
        error: identity.error,
      },
      muse: {
        online: false,
        ready: false,
        url: museUrl,
        status: null,
        error: '工作台离线，无法检测 Muse 状态',
      },
    };
  }

  let muse = { online: false, ready: false, url: museUrl, status: null, error: null };
  if (identity.verified) {
    const museRes = await requestPython(config, 'GET', '/api/muse/status', {
      timeoutMs: opts.museTimeoutMs ?? opts.timeoutMs ?? 6000,
      fetchImpl: opts.fetchImpl,
    });
    if (museRes.ok && museRes.data) {
      const online = Boolean(museRes.data.online ?? museRes.data.ready ?? false);
      const ready = Boolean(museRes.data.ready ?? museRes.data.online ?? false);
      muse = {
        online,
        ready,
        url: museRes.data.base_url || museUrl,
        status: museRes.data,
        error: online ? null : 'Muse 服务未启动',
      };
    } else {
      muse = {
        online: false,
        ready: false,
        url: museUrl,
        status: museRes.data || null,
        error: 'Muse 服务未启动',
      };
    }
  } else {
    muse.error = identity.error;
  }

  const h = identity.health || {};
  return {
    workbench: {
      online: true,
      verified: identity.verified,
      legacy: Boolean(identity.legacy),
      url: workbenchUrl,
      service: h.service || (identity.legacy ? 'jade-ad-workbench-legacy' : null),
      pid: h.pid ?? null,
      port: h.port ?? null,
      apiVersion: h.api_version || null,
      capabilities: Array.isArray(h.capabilities) ? h.capabilities : [],
      error: identity.error,
    },
    muse,
  };
}

export async function startWorkbenchService(config, {
  root = process.cwd(),
  timeoutMs = 15_000,
  pollIntervalMs = 350,
  fetchImpl = globalThis.fetch,
  spawnImpl = spawn,
  exists = fs.existsSync,
} = {}) {
  const origin = isLoopbackHttpUrl(config?.workbenchUrl);
  if (!origin) {
    return { ok: false, status: 400, error: 'workbenchUrl 仅允许本机回环地址' };
  }

  const existing = await verifyWorkbenchIdentity(config, { timeoutMs: 2000, fetchImpl });
  if (existing.online && existing.verified) {
    return { ok: true, status: 200, alreadyRunning: true, started: false, health: existing.health };
  }
  if (existing.online && !existing.verified) {
    return { ok: false, status: 409, error: existing.error };
  }

  const workbenchDir = String(config?.workbenchDir || '').trim();
  const desktopApp = path.join(workbenchDir, 'desktop_app.py');
  if (!workbenchDir || !exists(desktopApp)) {
    return { ok: false, status: 400, error: '未找到广告工作台脚本 desktop_app.py：' + desktopApp };
  }

  const parsed = new URL(origin);
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  const pythonExe = resolvePythonExecutable(config?.pythonPath, workbenchDir, { exists });

  const logsDir = path.join(root, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const outFd = fs.openSync(path.join(logsDir, 'ad-workbench.out.log'), 'a');
  const errFd = fs.openSync(path.join(logsDir, 'ad-workbench.err.log'), 'a');

  let child;
  try {
    child = spawnImpl(
      pythonExe,
      ['-X', 'utf8', 'desktop_app.py', '--port', String(port)],
      {
        cwd: workbenchDir,
        detached: true,
        windowsHide: true,
        shell: false,
        stdio: ['ignore', outFd, errFd],
        env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
      },
    );
    if (child && typeof child.unref === 'function') child.unref();
  } catch (err) {
    try { fs.closeSync(outFd); } catch {}
    try { fs.closeSync(errFd); } catch {}
    return { ok: false, status: 500, error: '启动广告工作台失败：' + (err?.message || String(err)) };
  }
  try { fs.closeSync(outFd); } catch {}
  try { fs.closeSync(errFd); } catch {}

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, pollIntervalMs));
    const check = await verifyWorkbenchIdentity(config, { timeoutMs: 1500, fetchImpl });
    if (check.online && check.verified) {
      return { ok: true, status: 200, alreadyRunning: false, started: true, pid: child?.pid ?? check.health?.pid ?? null, health: check.health };
    }
  }
  return {
    ok: false,
    status: 504,
    pid: child?.pid ?? null,
    error: '已拉起工作台进程，但在 ' + Math.round(timeoutMs / 1000) + ' 秒内未响应 /api/health，请查看 logs/ad-workbench.err.log',
  };
}

export async function startMuseService(config, opts = {}) {
  const res = await requestPython(config, 'POST', '/api/muse/start', {
    body: {},
    timeoutMs: opts.timeoutMs ?? 20_000,
    fetchImpl: opts.fetchImpl,
  });
  if (!res.ok) {
    return { ok: false, status: res.status || 503, error: res.error };
  }
  return { ok: Boolean(res.data?.ok ?? true), status: 200, data: res.data };
}

export function openWorkbenchInBrowser(config, { spawnImpl = spawn, platform = process.platform } = {}) {
  const origin = isLoopbackHttpUrl(config?.workbenchUrl);
  if (!origin) {
    return { ok: false, status: 400, error: 'workbenchUrl 仅允许本机回环地址' };
  }
  const url = origin + '/';
  try {
    if (platform === 'win32') {
      const child = spawnImpl('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
        detached: true,
        windowsHide: true,
        shell: false,
        stdio: 'ignore',
      });
      if (child && typeof child.unref === 'function') child.unref();
    } else if (platform === 'darwin') {
      const child = spawnImpl('open', [url], { detached: true, shell: false, stdio: 'ignore' });
      if (child && typeof child.unref === 'function') child.unref();
    } else {
      const child = spawnImpl('xdg-open', [url], { detached: true, shell: false, stdio: 'ignore' });
      if (child && typeof child.unref === 'function') child.unref();
    }
    return { ok: true, status: 200, url };
  } catch (err) {
    return { ok: false, status: 500, error: '打开浏览器失败：' + (err?.message || String(err)) };
  }
}

export async function openFolder(config, relPath = '', {
  fetchImpl = globalThis.fetch,
  spawnImpl = spawn,
  platform = process.platform,
  exists = fs.existsSync,
} = {}) {
  const workbenchDir = String(config?.workbenchDir || '').trim();
  if (!workbenchDir) return { ok: false, status: 400, error: '未配置工作台目录' };

  let targetRel = '';
  let resolvedTarget = path.resolve(workbenchDir);
  if (typeof relPath === 'string' && relPath.trim() && relPath.trim() !== '.') {
    try {
      targetRel = validateMediaRelPath(relPath, workbenchDir);
    } catch (err) {
      return { ok: false, status: err.status || 403, error: err.message };
    }
    resolvedTarget = path.resolve(workbenchDir, targetRel);
  }

  const pyRes = await requestPython(config, 'POST', '/api/open-folder', {
    body: { path: targetRel || '.' },
    timeoutMs: 4000,
    fetchImpl,
  });
  if (pyRes.ok) {
    return { ok: true, status: 200, opened: pyRes.data?.opened || targetRel || '.', via: 'workbench' };
  }

  if (!exists(resolvedTarget)) {
    return { ok: false, status: 404, error: '目录或文件不存在：' + (targetRel || '.') };
  }

  try {
    if (platform === 'win32') {
      const isFile = fs.statSync(resolvedTarget).isFile();
      const args = isFile ? [`/select,${resolvedTarget}`] : [resolvedTarget];
      const child = spawnImpl('explorer.exe', args, { detached: true, shell: false, stdio: 'ignore' });
      if (child && typeof child.unref === 'function') child.unref();
    } else if (platform === 'darwin') {
      const child = spawnImpl('open', [resolvedTarget], { detached: true, shell: false, stdio: 'ignore' });
      if (child && typeof child.unref === 'function') child.unref();
    } else {
      const child = spawnImpl('xdg-open', [resolvedTarget], { detached: true, shell: false, stdio: 'ignore' });
      if (child && typeof child.unref === 'function') child.unref();
    }
    return { ok: true, status: 200, opened: targetRel || '.', via: 'os' };
  } catch (err) {
    return { ok: false, status: 500, error: '打开目录失败：' + (err?.message || String(err)) };
  }
}

export function proxyBinaryUpload(config, apiPath, source, {
  contentType = 'application/octet-stream',
  contentLength = null,
  maxBytes = 512 * 1024 * 1024,
  timeoutMs = 120_000,
} = {}) {
  return new Promise(resolve => {
    const origin = isLoopbackHttpUrl(config?.workbenchUrl);
    if (!origin) {
      return resolve({ ok: false, status: 400, data: null, error: 'workbenchUrl 不是合法的本机回环地址' });
    }
    if (typeof apiPath !== 'string' || !apiPath.startsWith('/api/')) {
      return resolve({ ok: false, status: 400, data: null, error: '仅允许代理工作台 /api/ 接口' });
    }

    const upstreamUrl = new URL(apiPath, origin);
    const transport = upstreamUrl.protocol === 'https:' ? https : http;
    const headers = {
      Origin: origin,
      Accept: 'application/json',
      'Content-Type': contentType || 'application/octet-stream',
    };
    const meta = readServiceMeta(config?.workbenchDir);
    if (meta && typeof meta.token === 'string' && meta.token) {
      headers['X-Ad-Bridge-Token'] = meta.token;
    }
    const isBuffer = Buffer.isBuffer(source);
    const len = isBuffer ? source.length : (Number.isFinite(contentLength) && contentLength >= 0 ? contentLength : null);
    if (len !== null) {
      if (len > maxBytes) {
        return resolve({ ok: false, status: 413, data: null, error: `上传文件超过大小限制（最大 ${Math.round(maxBytes / (1024 * 1024))} MB）` });
      }
      headers['Content-Length'] = len;
    }

    let settled = false;
    const done = result => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const proxyReq = transport.request(
      upstreamUrl,
      { method: 'POST', headers, timeout: timeoutMs },
      proxyRes => {
        const chunks = [];
        proxyRes.on('data', c => chunks.push(c));
        proxyRes.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let data = null;
          if (text) {
            try {
              data = JSON.parse(text);
            } catch {
              data = { raw: text.slice(0, 500) };
            }
          }
          const status = proxyRes.statusCode || 502;
          if (status < 200 || status >= 300) {
            const msg = (data && typeof data.error === 'string' && data.error) || `工作台返回 HTTP ${status}`;
            return done({ ok: false, status, data: sanitizeForClient(data), error: msg });
          }
          done({ ok: true, status, data: rewriteMediaUrls(sanitizeForClient(data)), error: null });
        });
        proxyRes.on('error', err => done({ ok: false, status: 502, data: null, error: '读取上传响应失败：' + (err?.message || String(err)) }));
      },
    );

    proxyReq.on('timeout', () => {
      proxyReq.destroy(new Error('timeout'));
    });
    proxyReq.on('error', err => {
      const msg = err?.message === 'timeout'
        ? '上传至广告工作台超时'
        : '广告工作台离线（' + (err?.code || err?.message || '无法连接') + '）';
      done({ ok: false, status: 503, data: null, error: msg });
    });

    if (isBuffer) {
      proxyReq.end(source);
    } else {
      let seen = 0;
      source.on('data', chunk => {
        seen += chunk.length;
        if (seen > maxBytes) {
          proxyReq.destroy();
          source.pause?.();
          done({ ok: false, status: 413, data: null, error: `上传文件超过大小限制（最大 ${Math.round(maxBytes / (1024 * 1024))} MB）` });
          return;
        }
        if (!proxyReq.write(chunk)) {
          source.pause?.();
          proxyReq.once('drain', () => source.resume?.());
        }
      });
      source.on('end', () => {
        if (!settled && !proxyReq.destroyed) proxyReq.end();
      });
      source.on('error', err => {
        proxyReq.destroy();
        done({ ok: false, status: 400, data: null, error: '读取上传流失败：' + (err?.message || String(err)) });
      });
    }
  });
}

export function streamMedia(config, rawPath, req, res) {
  return new Promise(resolve => {
    const sendJson = (status, payload) => {
      if (res.headersSent) {
        try { res.end(); } catch {}
        return resolve();
      }
      const body = JSON.stringify(payload);
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': Buffer.byteLength(body),
      });
      res.end(body);
      resolve();
    };

    let relPath;
    try {
      relPath = validateMediaRelPath(rawPath, config?.workbenchDir);
    } catch (err) {
      return sendJson(err.status || 403, { error: err.message });
    }

    const origin = isLoopbackHttpUrl(config?.workbenchUrl);
    if (!origin) {
      return sendJson(400, { error: 'workbenchUrl 仅允许本机回环地址' });
    }

    const upstreamUrl = new URL('/api/media', origin);
    upstreamUrl.searchParams.set('path', relPath);
    const transport = upstreamUrl.protocol === 'https:' ? https : http;
    const headers = {};
    if (req.headers?.range) {
      headers.Range = String(req.headers.range);
    }

    const proxyReq = transport.request(
      upstreamUrl,
      { method: 'GET', headers, timeout: 30_000 },
      proxyRes => {
        const status = proxyRes.statusCode || 502;
        if (status >= 400 && status !== 416) {
          const chunks = [];
          proxyRes.on('data', c => {
            if (chunks.length < 8) chunks.push(c);
          });
          proxyRes.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let msg = `媒体读取失败（HTTP ${status}）`;
            try {
              const parsed = JSON.parse(text);
              if (parsed?.error) msg = String(parsed.error);
            } catch {}
            sendJson(status, { error: msg });
          });
          proxyRes.on('error', () => sendJson(502, { error: '媒体响应异常' }));
          return;
        }

        const outHeaders = {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Accept-Ranges': proxyRes.headers['accept-ranges'] || 'bytes',
        };
        if (proxyRes.headers['content-type']) outHeaders['Content-Type'] = proxyRes.headers['content-type'];
        if (proxyRes.headers['content-length']) outHeaders['Content-Length'] = proxyRes.headers['content-length'];
        if (proxyRes.headers['content-range']) outHeaders['Content-Range'] = proxyRes.headers['content-range'];

        res.writeHead(status, outHeaders);
        proxyRes.pipe(res);
        proxyRes.on('end', resolve);
        proxyRes.on('error', () => {
          try { res.end(); } catch {}
          resolve();
        });
      },
    );

    proxyReq.on('timeout', () => {
      proxyReq.destroy(new Error('timeout'));
    });
    proxyReq.on('error', err => {
      const msg = err?.message === 'timeout'
        ? '读取工作台媒体超时'
        : '广告工作台离线，无法读取媒体';
      sendJson(503, { error: msg });
    });
    req.on?.('close', () => {
      if (!proxyReq.destroyed) proxyReq.destroy();
    });
    proxyReq.end();
  });
}
