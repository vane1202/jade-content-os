import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {
  AD_DELIVERY_STATUSES,
  AD_EXIT_CODES,
  calcDurationSec,
  calcQaSamples,
  createAdCampaign,
  createAdDelivery,
  createAdVariant,
  deriveCampaignStatus,
  isLoopbackHttpUrl,
  isValidAdId,
  mapExitCode,
} from '../src/ad-studio/models.js';
import { createAdStudioStorage } from '../src/ad-studio/storage.js';
import {
  detectEnvironment,
  resolvePythonExecutable,
  rewriteMediaUrls,
  startWorkbenchService,
  validateMediaRelPath,
} from '../src/ad-studio/workbench-client.js';
import { createAdStudio } from '../src/ad-studio/index.js';
import { readPortableData } from '../scripts/portable-data.mjs';

function makeTempDir(prefix = 'jade-ad-studio-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function startMockPythonServer(handler) {
  return new Promise(resolve => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}`,
        port: addr.port,
        close: () => new Promise(r => server.close(r)),
      });
    });
  });
}

function invokeRouterHttp(handleRequest, method, rawUrl, { headers = {}, body = null } = {}) {
  return new Promise(resolve => {
    const server = http.createServer(async (req, res) => {
      const parsed = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
      const handled = await handleRequest(req, res, parsed);
      if (!handled && !res.headersSent) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unhandled' }));
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const payload = body === null ? null : (Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
      const reqHeaders = { ...headers };
      if (payload !== null && !reqHeaders['Content-Type']) {
        reqHeaders['Content-Type'] = 'application/json';
      }
      if (payload !== null) {
        reqHeaders['Content-Length'] = Buffer.byteLength(payload);
      }
      const req = http.request(
        { host: '127.0.0.1', port, path: rawUrl, method, headers: reqHeaders },
        res => {
          const chunks = [];
          res.on('data', c => chunks.push(c));
          res.on('end', () => {
            const buf = Buffer.concat(chunks);
            const ct = String(res.headers['content-type'] || '');
            server.close(() => {
              resolve({
                status: res.statusCode,
                headers: res.headers,
                body: buf,
                text: () => buf.toString('utf8'),
                json: () => (ct.includes('json') ? JSON.parse(buf.toString('utf8')) : null),
              });
            });
          });
        },
      );
      if (payload !== null) req.write(payload);
      req.end();
    });
  });
}

test('models.js defines exit codes, all 11 delivery states, dynamic helpers, and runs cleanly in browser VM with export stripped', () => {
  assert.deepEqual(Object.keys(AD_EXIT_CODES).map(Number).sort((a, b) => a - b), [0, 10, 20, 30, 40]);
  assert.equal(mapExitCode(0).key, 'success');
  assert.equal(mapExitCode(10).key, 'waiting_human');
  assert.equal(mapExitCode(20).key, 'retryable_error');
  assert.equal(mapExitCode(30).key, 'blocked');
  assert.equal(mapExitCode(40).key, 'needs_reconciliation');
  assert.equal(mapExitCode(null).key, 'none');
  assert.equal(mapExitCode(99).key, 'unknown');

  assert.deepEqual(AD_DELIVERY_STATUSES, [
    '待制作', '制作中', '待人工处理', '待审核', '母版已完成',
    '待配音', '待后期字幕', '最终成片待验收', '已交付', '异常', '待对账',
  ]);

  assert.equal(calcDurationSec(900, 30), 30);
  assert.equal(calcDurationSec(450, 25), 18);
  assert.equal(calcDurationSec(0, 30), 0);
  assert.equal(calcQaSamples(9), 27);
  assert.equal(calcQaSamples(12, 3), 36);
  assert.equal(calcQaSamples(0), 0);

  assert.equal(deriveCampaignStatus({ campaign: { exit_code: 40, status: 'PLANNED' } }), '待对账');
  assert.equal(deriveCampaignStatus({ campaign: { exit_code: 30, status: 'BLOCKED' } }), '异常');
  assert.equal(deriveCampaignStatus({ campaign: { exit_code: 20 } }), '异常');
  assert.equal(deriveCampaignStatus({ campaign: { status: 'PLANNED', current_delivery_version: 1 }, delivery: { version: 1 } }), '母版已完成');
  assert.equal(deriveCampaignStatus({ campaign: { status: 'PLANNED', current_delivery_version: 1 }, delivery: { version: 1 } }, { deliveryStatus: '待配音' }), '待配音');
  assert.equal(deriveCampaignStatus({ campaign: { status: 'PLANNED', current_delivery_version: 1 }, delivery: { version: 1 } }, { deliveryStatus: '已交付' }), '已交付');
  assert.equal(deriveCampaignStatus({ campaign: { shot_count: 9, completed_shots: 9, current_delivery_version: null } }), '待审核');
  assert.equal(deriveCampaignStatus({ campaign: { exit_code: 10, status: 'WAITING_HUMAN' } }), '待人工处理');
  assert.equal(deriveCampaignStatus({ campaign: { shot_count: 9, completed_shots: 2 } }), '制作中');
  assert.equal(deriveCampaignStatus({ campaign: { shot_count: 9, completed_shots: 0, status: 'PLANNED' } }), '待制作');

  const c = createAdCampaign({ campaign_id: 'nz-model-a', title: 'NZ', expected_total_frames: 900, shot_count: 9 });
  assert.equal(c.expectedDurationSec, 30);
  assert.equal(c.qaSampleCount, 27);
  assert.equal(createAdVariant({ campaignId: 'nz-model-a', label: 'EN', deliveryStatus: '待配音' }).deliveryStatus, '待配音');
  assert.equal(createAdDelivery({ campaignId: 'nz-model-a', version: 2, totalFrames: 900 }).version, 2);

  assert.equal(isValidAdId('nz-model-a'), true);
  assert.equal(isValidAdId('job_1.2-ok'), true);
  assert.equal(isValidAdId('../evil'), false);
  assert.equal(isValidAdId('a/b'), false);
  assert.equal(isValidAdId(''), false);

  assert.equal(isLoopbackHttpUrl('http://127.0.0.1:18710'), 'http://127.0.0.1:18710');
  assert.equal(isLoopbackHttpUrl('http://localhost:18610/readyz'), 'http://localhost:18610');
  assert.equal(isLoopbackHttpUrl('http://[::1]:18710'), 'http://[::1]:18710');
  assert.equal(isLoopbackHttpUrl('https://evil.example.com'), null);
  assert.equal(isLoopbackHttpUrl('file:///C:/Windows/win.ini'), null);
  assert.equal(isLoopbackHttpUrl('http://user:pass@127.0.0.1:18710'), null);

  // Verify browser VM compatibility with `export ` stripped
  const stripped = fs.readFileSync(new URL('../src/ad-studio/models.js', import.meta.url), 'utf8').replaceAll('export ', '');
  const ctx = vm.createContext({});
  vm.runInContext(stripped, ctx);
  assert.equal(ctx.calcQaSamples(9), 27);
  assert.equal(vm.runInContext('AD_DELIVERY_STATUSES.length', ctx), 11);
  assert.equal(vm.runInContext('AD_EXIT_CODES[10].key', ctx), 'waiting_human');
});

test('storage.js persists atomically, rotates backups to keep latest 40, and rejects non-loopback URLs', () => {
  const tmp = makeTempDir('jade-ad-storage-');
  try {
    const storage = createAdStudioStorage({ localDataDir: tmp });
    const defaults = storage.readConfig();
    assert.equal(defaults.workbenchUrl, 'http://127.0.0.1:18710');
    assert.equal(defaults.museUrl, 'http://127.0.0.1:18610');

    // Non-loopback URLs rejected
    assert.throws(() => storage.saveConfig({ workbenchUrl: 'http://example.com:18710' }), /回环/);
    assert.throws(() => storage.saveConfig({ museUrl: 'http://0.0.0.0:18610' }), /回环/);
    assert.throws(() => storage.saveConfig({ workbenchUrl: 'ftp://127.0.0.1:18710' }), /回环/);

    // First save creates config.json; subsequent 45 saves rotate backups to max 40
    storage.saveConfig({ workbenchUrl: 'http://127.0.0.1:18710', pythonPath: 'init' });
    for (let i = 1; i <= 45; i++) {
      storage.saveConfig({ pythonPath: `py-${i}` });
    }
    const backups = fs.readdirSync(storage.backupsDir).filter(f => f.endsWith('.json'));
    assert.equal(backups.length, 40);
    assert.equal(storage.readConfig().pythonPath, 'py-45');

    // Campaigns store CRUD
    storage.upsertCampaign({ campaign_id: 'nz-model-a', title: 'NZ 广告', notes: '本地备注' });
    storage.upsertVariant({ id: 'var_nz_en', campaignId: 'nz-model-a', label: 'EN 母版', deliveryStatus: '待配音' });
    storage.upsertDelivery({ id: 'del_nz_1', campaignId: 'nz-model-a', version: 1, totalFrames: 900 });
    const store = storage.readStore();
    assert.equal(store.schemaVersion, 1);
    assert.equal(store.campaigns.length, 1);
    assert.equal(store.variants[0].deliveryStatus, '待配音');
    assert.equal(store.deliveries[0].version, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('resolvePythonExecutable respects priority order and detectEnvironment checks tools safely', async () => {
  const existing = new Set(['C:\\env\\python.exe', 'C:\\appdata\\uv\\tools\\rea-video\\Scripts\\python.exe', 'D:\\wb\\.venv\\Scripts\\python.exe']);
  const exists = p => existing.has(p);

  assert.equal(resolvePythonExecutable('C:\\custom\\py.exe', 'D:\\wb', { env: { JADE_PIPELINE_PYTHON: 'C:\\env\\python.exe', APPDATA: 'C:\\appdata' }, exists }), 'C:\\custom\\py.exe');
  assert.equal(resolvePythonExecutable('', 'D:\\wb', { env: { JADE_PIPELINE_PYTHON: 'C:\\env\\python.exe', APPDATA: 'C:\\appdata' }, exists }), 'C:\\env\\python.exe');
  assert.equal(resolvePythonExecutable('', 'D:\\wb', { env: { APPDATA: 'C:\\appdata' }, exists }), path.join('C:\\appdata', 'uv', 'tools', 'rea-video', 'Scripts', 'python.exe'));
  assert.equal(resolvePythonExecutable('', 'D:\\wb', { env: {}, exists }), path.join('D:\\wb', '.venv', 'Scripts', 'python.exe'));
  assert.equal(resolvePythonExecutable('', 'D:\\nowhere', { env: {}, exists: () => false }), 'python');

  const envResult = await detectEnvironment(
    { pythonPath: 'C:\\custom\\py.exe', workbenchDir: 'D:\\wb' },
    {
      exists: () => true,
      runProbe: async (cmd, args) => {
        if (args[0] === '--version') return { ok: true, stdout: 'Python 3.12.7', stderr: '' };
        if (args[0] === '-c') return { ok: true, stdout: 'ok', stderr: '' };
        return { ok: true, stdout: `${cmd} version 7.0`, stderr: '' };
      },
    },
  );
  assert.equal(envResult.ready, true);
  assert.equal(envResult.python.depsOk, true);
  assert.equal(envResult.ffmpeg.ok, true);
  assert.equal(envResult.ffprobe.ok, true);
});

test('validateMediaRelPath and rewriteMediaUrls enforce strict boundaries and same-origin URLs', () => {
  const wb = path.resolve(os.tmpdir(), 'mock-wb');
  assert.equal(validateMediaRelPath('nz-model-a/refs/dayuan_v2_front.png', wb), 'nz-model-a/refs/dayuan_v2_front.png');
  assert.equal(validateMediaRelPath('global-assets\\clips\\global_product_004.mp4', wb), 'global-assets/clips/global_product_004.mp4');

  for (const bad of [
    '.workbench-service.json',
    '.env',
    'ledger.db',
    'ledger.db-wal',
    'ledger.db-shm',
    'sub/.hidden.png',
    '../outside.mp4',
    'nz-model-a/../../secret.txt',
    'C:\\Windows\\System32\\cmd.exe',
  ]) {
    assert.throws(() => validateMediaRelPath(bad, wb), err => err.status === 403, `should block ${bad}`);
  }

  const rewritten = rewriteMediaUrls({
    url1: '/api/media?path=nz-model-a%2Frefs%2Fa.png',
    url2: 'http://127.0.0.1:18710/api/media?path=global-assets%2Fclips%2F004.mp4',
    token: 'TOP_SECRET_SHOULD_STRIP',
    nested: { bridge_token: 'ANOTHER_SECRET', ok: true },
  });
  assert.equal(rewritten.url1, '/api/ad-studio/media?path=nz-model-a%2Frefs%2Fa.png');
  assert.equal(rewritten.url2, '/api/ad-studio/media?path=global-assets%2Fclips%2F004.mp4');
  assert.equal('token' in rewritten, false);
  assert.equal('bridge_token' in rewritten.nested, false);
  assert.equal(rewritten.nested.ok, true);
});

test('router + mock Python workbench: forwards bridge token without leaking, streams Range media, blocks dotfiles/traversal, merges local metadata', async () => {
  const tmp = makeTempDir('jade-ad-e2e-');
  const wbDir = path.join(tmp, 'wb');
  const localDataDir = path.join(tmp, 'local-data');
  fs.mkdirSync(wbDir, { recursive: true });
  const BRIDGE_TOKEN = 'super-secret-bridge-token-xyz';
  fs.writeFileSync(path.join(wbDir, '.workbench-service.json'), JSON.stringify({
    pid: 12345,
    port: 18710,
    token: BRIDGE_TOKEN,
    api_version: '2.0',
  }));

  const VIDEO_BYTES = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  const seenPosts = [];

  const mock = await startMockPythonServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && parsed.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        status: 'ok',
        service: 'jade-ad-workbench',
        pid: 12345,
        port: parsed.port,
        api_version: '2.0',
        capabilities: ['snapshot', 'service_auth'],
      }));
    }
    if (req.method === 'GET' && parsed.pathname === '/api/muse/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ online: true, ready: true, base_url: 'http://127.0.0.1:18610' }));
    }
    if (req.method === 'GET' && parsed.pathname === '/api/campaigns') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        campaigns: [{
          campaign_id: 'nz-model-a',
          title: '新西兰广告 A',
          region_code: 'nz',
          region: '新西兰',
          tail_mode: 'custom',
          engine: 'hybrid',
          expected_duration_sec: 30,
          expected_total_frames: 900,
          shot_count: 9,
          completed_shots: 0,
          status: 'PLANNED',
          exit_code: 10,
          current_delivery_version: null,
        }],
        regions: [{ region_code: 'nz', region_short: '新西兰' }],
      }));
    }
    if (req.method === 'GET' && parsed.pathname === '/api/campaigns/nz-model-a/snapshot') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        read_only: true,
        campaign: {
          campaign_id: 'nz-model-a',
          title: '新西兰广告 A',
          expected_total_frames: 900,
          shot_count: 9,
          completed_shots: 0,
          status: 'WAITING_HUMAN',
          exit_code: 10,
        },
        shots: [{ id: 's1', preview_url: '/api/media?path=nz-model-a%2Frefs%2Fdayuan.png' }],
        delivery: null,
        delivery_history: [],
        missing_assets: [],
        blockers: [],
        ledger_state: {},
      }));
    }
    if (req.method === 'GET' && parsed.pathname === '/api/assets/library') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        character_refs: [{ id: 'ref1', url: '/api/media?path=nz-model-a%2Frefs%2Fdayuan.png' }],
        global_clips: [{ id: 'c4', url: 'http://127.0.0.1:18710/api/media?path=global-assets%2Fclips%2F004.mp4' }],
      }));
    }
    if (req.method === 'GET' && parsed.pathname === '/api/jobs/job_001') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ job_id: 'job_001', status: 'running', token: BRIDGE_TOKEN }));
    }
    if (req.method === 'GET' && parsed.pathname === '/api/media') {
      const range = req.headers.range;
      if (range === 'bytes=0-9') {
        res.writeHead(206, {
          'Content-Type': 'video/mp4',
          'Content-Range': `bytes 0-9/${VIDEO_BYTES.length}`,
          'Content-Length': '10',
          'Accept-Ranges': 'bytes',
        });
        return res.end(VIDEO_BYTES.subarray(0, 10));
      }
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': String(VIDEO_BYTES.length),
        'Accept-Ranges': 'bytes',
      });
      return res.end(VIDEO_BYTES);
    }
    if (req.method === 'POST' && (parsed.pathname === '/api/muse/start' || parsed.pathname === '/api/open-folder')) {
      seenPosts.push({ path: parsed.pathname, token: req.headers['x-ad-bridge-token'] });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, opened: 'nz-model-a', token: BRIDGE_TOKEN }));
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });

  try {
    const adStudio = createAdStudio({
      root: tmp,
      localDataDir,
      deps: {
        detectEnvironment: async () => ({
          python: { path: 'mock-python', ok: true, version: 'Python 3.12', depsOk: true, error: null },
          ffmpeg: { ok: true, version: 'ffmpeg 7', error: null },
          ffprobe: { ok: true, version: 'ffprobe 7', error: null },
          ready: true,
        }),
      },
    });
    adStudio.storage.saveConfig({ workbenchDir: wbDir, workbenchUrl: mock.url, museUrl: 'http://127.0.0.1:18610' });
    adStudio.storage.upsertCampaign({ campaign_id: 'nz-model-a', notes: '重点投放', tags: ['NZ'] });
    adStudio.storage.upsertVariant({ id: 'v_nz_1', campaignId: 'nz-model-a', label: 'EN', deliveryStatus: '待人工处理' });

    // 1. Health & Settings never expose bridge token
    const healthRes = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json().workbench.online, true);
    assert.equal(healthRes.json().workbench.service, 'jade-ad-workbench');
    assert.equal(healthRes.json().muse.online, true);
    assert.equal(healthRes.text().includes(BRIDGE_TOKEN), false);

    // 2. PUT /settings validates loopback URL
    const badSettings = await invokeRouterHttp(adStudio.handleRequest, 'PUT', '/api/ad-studio/settings', {
      body: { workbenchUrl: 'https://evil.example.com' },
    });
    assert.equal(badSettings.status, 400);

    // 3. POST routes attach X-Ad-Bridge-Token and strip token from response
    const museStart = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/service/muse/start', { body: {} });
    assert.equal(museStart.status, 200);
    assert.equal(museStart.text().includes(BRIDGE_TOKEN), false);

    const openDir = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/service/open-folder', {
      body: { path: 'nz-model-a' },
    });
    assert.equal(openDir.status, 200);
    assert.equal(openDir.text().includes(BRIDGE_TOKEN), false);
    assert.deepEqual(seenPosts, [
      { path: '/api/muse/start', token: BRIDGE_TOKEN },
      { path: '/api/open-folder', token: BRIDGE_TOKEN },
    ]);

    // 4. GET /campaigns merges local metadata & derives status
    const campRes = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/campaigns');
    assert.equal(campRes.status, 200);
    assert.equal(campRes.json().online, true);
    assert.equal(campRes.json().campaigns[0].delivery_status, '待人工处理');
    assert.equal(campRes.json().campaigns[0].localMeta.notes, '重点投放');

    // 5. GET /campaigns/:id/snapshot rewrites media URLs & blocks invalid IDs
    const snapRes = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/campaigns/nz-model-a/snapshot');
    assert.equal(snapRes.status, 200);
    assert.equal(snapRes.json().read_only, true);
    assert.equal(snapRes.json().shots[0].preview_url, '/api/ad-studio/media?path=nz-model-a%2Frefs%2Fdayuan.png');
    assert.equal(snapRes.json().localMeta.variants.length, 1);

    const badCid = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/campaigns/..%2Fevil/snapshot');
    assert.equal(badCid.status, 400);

    // 6. GET /assets/library rewrites both relative and loopback URLs
    const libRes = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/assets/library');
    assert.equal(libRes.status, 200);
    assert.equal(libRes.json().character_refs[0].url, '/api/ad-studio/media?path=nz-model-a%2Frefs%2Fdayuan.png');
    assert.equal(libRes.json().global_clips[0].url, '/api/ad-studio/media?path=global-assets%2Fclips%2F004.mp4');

    // 7. GET /jobs/:jobId strips token & validates jobId
    const jobRes = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/jobs/job_001');
    assert.equal(jobRes.status, 200);
    assert.equal(jobRes.text().includes(BRIDGE_TOKEN), false);
    const badJob = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/jobs/..%2Fbad');
    assert.equal(badJob.status, 400);

    // 8. GET /media Range streaming (206 & 200) and security blocking
    const rangeRes = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/media?path=global-assets/clips/004.mp4', {
      headers: { Range: 'bytes=0-9' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers['content-range'], `bytes 0-9/${VIDEO_BYTES.length}`);
    assert.equal(rangeRes.headers['accept-ranges'], 'bytes');
    assert.equal(rangeRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(rangeRes.text(), '0123456789');

    const fullRes = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/media?path=global-assets/clips/004.mp4');
    assert.equal(fullRes.status, 200);
    assert.equal(fullRes.text(), VIDEO_BYTES.toString('utf8'));

    for (const blocked of ['.workbench-service.json', '.env', 'ledger.db', 'ledger.db-wal', '../secret']) {
      const bRes = await invokeRouterHttp(adStudio.handleRequest, 'GET', `/api/ad-studio/media?path=${encodeURIComponent(blocked)}`);
      assert.equal(bRes.status, 403, `expected 403 for ${blocked}`);
    }

    // 9. Duplicate start prevention when workbench is already healthy
    let spawnCalled = false;
    const dupRes = await startWorkbenchService(adStudio.storage.readConfig(), {
      root: tmp,
      spawnImpl: () => { spawnCalled = true; return { pid: 99999, unref() {} }; },
    });
    assert.equal(dupRes.ok, true);
    assert.equal(dupRes.alreadyRunning, true);
    assert.equal(spawnCalled, false);
  } finally {
    await mock.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('startWorkbenchService refuses to spawn on port occupied by unknown service, and offline errors are graceful', async () => {
  const unknown = await startMockPythonServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'something-else' }));
  });
  try {
    let spawnCalled = false;
    const res = await startWorkbenchService(
      { workbenchDir: os.tmpdir(), workbenchUrl: unknown.url },
      { spawnImpl: () => { spawnCalled = true; } },
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, 409);
    assert.equal(spawnCalled, false);
  } finally {
    await unknown.close();
  }

  // Offline handling using a closed ephemeral port
  const tmp = makeTempDir('jade-ad-offline-');
  const closed = await startMockPythonServer((_req, res) => res.end());
  const offlineUrl = closed.url;
  await closed.close();
  try {
    const adStudio = createAdStudio({
      root: tmp,
      localDataDir: path.join(tmp, 'local-data'),
      deps: {
        detectEnvironment: async () => ({ ready: false, python: { ok: false }, ffmpeg: { ok: false }, ffprobe: { ok: false } }),
      },
    });
    adStudio.storage.saveConfig({ workbenchUrl: offlineUrl });
    adStudio.storage.upsertCampaign({ campaign_id: 'local-only-1', title: '本地记录' });

    const h = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/health');
    assert.equal(h.status, 200);
    assert.equal(h.json().workbench.online, false);

    const c = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/campaigns');
    assert.equal(c.status, 200);
    assert.equal(c.json().online, false);
    assert.equal(c.json().campaigns.length, 1);

    const s = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/campaigns/nz-model-a/snapshot');
    assert.equal(s.status, 503);
    assert.equal(s.json().online, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('cloud build stays isolated from ad-studio, character-lab, and child_process; portable data excludes local-data/ad-studio', () => {
  const workerSrc = fs.readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const buildSrc = fs.readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');
  for (const forbidden of ['ad-studio', 'character-lab', 'child_process']) {
    assert.equal(workerSrc.includes(forbidden), false, `src/worker.js must not include ${forbidden}`);
    assert.equal(buildSrc.includes(forbidden), false, `scripts/build.mjs must not include ${forbidden}`);
  }

  const tmp = makeTempDir('jade-ad-portable-');
  try {
    fs.mkdirSync(path.join(tmp, 'local-data', 'ad-studio'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'local-data', 'workspace.json'), JSON.stringify({ items: [] }));
    fs.writeFileSync(path.join(tmp, 'local-data', 'ad-studio', 'config.json'), JSON.stringify({ secret: 'nope' }));
    const data = readPortableData(tmp);
    assert.equal(Object.keys(data).some(k => k.includes('ad-studio')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Phase 2 routes: templates, draft/create, config/impact, preflight, binary shot upload, Character Lab refs/import, credit guard, dedup, voice-timing, signoff, offline Muse mapping', async () => {
  const tmp = makeTempDir('jade-ad-p2-');
  const wbDir = path.join(tmp, 'wb');
  const localDataDir = path.join(tmp, 'local-data');
  fs.mkdirSync(wbDir, { recursive: true });
  const BRIDGE_TOKEN = 'p2-secret-token-999';
  fs.writeFileSync(path.join(wbDir, '.workbench-service.json'), JSON.stringify({ pid: 9, port: 18710, token: BRIDGE_TOKEN }));

  const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const VIDEO_BYTES = Buffer.from('FAKE_MP4_BINARY_PAYLOAD_123456');
  const seenCalls = [];

  const mock = await startMockPythonServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks);
      const tokenHeader = req.headers['x-ad-bridge-token'];
      if (req.method === 'POST') {
        seenCalls.push({ method: req.method, path: parsed.pathname, query: parsed.search, token: tokenHeader, len: rawBody.length });
      }
      if (req.method === 'GET' && parsed.pathname === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'ok', service: 'jade-ad-workbench', pid: 9, api_version: '2.0' }));
      }
      if (req.method === 'GET' && parsed.pathname === '/api/muse/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ online: false, ready: false, error: 'connection refused' }));
      }
      if (req.method === 'GET' && parsed.pathname === '/api/templates') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          templates: [{
            id: 'j18-v1',
            name: 'J18 翡翠询价广告',
            shot_count: 13,
            total_frames: 556,
            character_refs: [{ url: '/api/media?path=nz-model-a%2Frefs%2Fdayuan.png' }],
          }],
        }));
      }
      if (req.method === 'POST' && parsed.pathname === '/api/campaigns/create') {
        const body = JSON.parse(rawBody.toString('utf8') || '{}');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, campaign_id: body.campaign_id || 'sg-j18a-test', created: true }));
      }
      if (req.method === 'POST' && parsed.pathname === '/api/campaigns/sg-j18a-test/config') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, changed: true }));
      }
      if (req.method === 'POST' && parsed.pathname === '/api/campaigns/sg-j18a-test/config/impact') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ invalidated_shots: ['shot_02'], reusable_shots: ['shot_01'], delivery_invalidated: true, subtitle_only: false }));
      }
      if (req.method === 'POST' && parsed.pathname === '/api/campaigns/sg-j18a-test/upload-shot') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, received_bytes: rawBody.length, stage: parsed.searchParams.get('stage') }));
      }
      if (req.method === 'POST' && parsed.pathname === '/api/campaigns/sg-j18a-test/import-ref') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ref_key: parsed.searchParams.get('ref_key'),
          rel_path: 'sg-j18a-test/refs/hero.png',
          received_bytes: rawBody.length,
          media_url: '/api/media?path=sg-j18a-test%2Frefs%2Fhero.png',
        }));
      }
      if (req.method === 'POST' && parsed.pathname === '/api/campaigns/sg-j18a-test/action') {
        const body = JSON.parse(rawBody.toString('utf8') || '{}');
        if (body.action === 'dry-run') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: true, exit_code: 10, action: 'dry-run' }));
        }
        res.writeHead(202, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, job_id: 'job_p2_1', status: 'running', exit_code: 0, deduplicated: body.client_request_id === 'req-dup-1' }));
      }
      if (req.method === 'GET' && parsed.pathname === '/api/campaigns/sg-j18a-test/voice-timing') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          campaign_id: 'sg-j18a-test',
          voicestudio_srt: '1\n00:00:00,000 --> 00:00:02,000\nHello',
          voice_segments: [{ index: 1, text: 'Hello' }],
        }));
      }
      if (req.method === 'POST' && parsed.pathname === '/api/campaigns/sg-j18a-test/deliveries/1/approve') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, approved: true, version: 1 }));
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });
  });

  const mockCharacterLab = {
    storage: {
      readLibrary: async () => ({
        characters: [{
          id: 'char_dayuan',
          profile: { name: '大圆', gender: '女', age: '28', region: '腾冲' },
          referenceImageIds: ['img_ref_1'],
          card: { imageId: 'img_card_1' },
          updatedAt: '2026-12-29T00:00:00Z',
        }],
      }),
      readImage: async id => {
        if (id === 'img_ref_1') return { bytes: TINY_PNG, mime: 'image/png' };
        throw Object.assign(new Error('图片不存在'), { status: 404 });
      },
    },
  };

  try {
    const adStudio = createAdStudio({
      root: tmp,
      localDataDir,
      characterLab: mockCharacterLab,
      deps: {
        detectEnvironment: async () => ({ ready: true, python: { ok: true, depsOk: true }, ffmpeg: { ok: true }, ffprobe: { ok: true } }),
      },
    });
    adStudio.storage.saveConfig({ workbenchDir: wbDir, workbenchUrl: mock.url, museUrl: 'http://127.0.0.1:18610' });

    // 1. Offline Muse mapped cleanly to "Muse 服务未启动"
    const h = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/health');
    assert.equal(h.json().workbench.online, true);
    assert.equal(h.json().muse.online, false);
    assert.equal(h.json().muse.error, 'Muse 服务未启动');

    // 2. Templates proxy rewrites media URLs
    const tpl = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/templates');
    assert.equal(tpl.status, 200);
    assert.equal(tpl.json().templates[0].character_refs[0].url, '/api/ad-studio/media?path=nz-model-a%2Frefs%2Fdayuan.png');

    // 3. Characters read-only endpoint
    const chars = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/characters');
    assert.equal(chars.status, 200);
    assert.equal(chars.json().available, true);
    assert.equal(chars.json().characters[0].name, '大圆');
    assert.equal(chars.json().characters[0].cardUrl, '/api/character-lab/image/img_card_1');

    // 4. Draft mode persists locally without calling Python
    const draft = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns', {
      body: { mode: 'draft', campaign_id: 'draft-sg-1', title: '草稿测试', region_code: 'sg', characterIds: ['char_dayuan'], referenceIds: ['img_ref_1'] },
    });
    assert.equal(draft.status, 200);
    assert.equal(draft.json().mode, 'draft');
    assert.equal(draft.json().campaign.draft, true);
    assert.deepEqual(draft.json().campaign.characterIds, ['char_dayuan']);
    assert.equal(seenCalls.length, 0);

    // 5. Create mode forwards to Python and saves local record
    const created = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns', {
      body: {
        mode: 'create',
        template_id: 'j18-v1',
        variant_code: 'A',
        campaign_id: 'sg-j18a-test',
        title: '新加坡 J18 A',
        region_code: 'sg',
        engine: 'hybrid',
        characterIds: ['char_dayuan'],
      },
    });
    assert.equal(created.status, 200);
    assert.equal(created.json().campaign_id, 'sg-j18a-test');
    assert.equal(created.json().localCampaign.draft, false);

    // 6. Config & impact analysis
    const cfgRes = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/config', { body: { title: '新标题' } });
    assert.equal(cfgRes.status, 200);
    const impRes = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/config/impact', { body: { trim_start: 0.5 } });
    assert.equal(impRes.status, 200);
    assert.equal(impRes.json().delivery_invalidated, true);

    // 7. Preflight explicitly marks creditsConsumed: 0
    const pre = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/preflight', { body: {} });
    assert.equal(pre.status, 200);
    assert.equal(pre.json().creditsConsumed, 0);
    assert.equal(pre.json().planRegistered, true);
    assert.equal(pre.json().exitInfo.key, 'waiting_human');

    // 8. Binary shot upload streams cleanly with MIME check
    const badMime = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/shots/shot_01/upload?stage=video&filename=clip.txt', {
      headers: { 'Content-Type': 'text/plain' },
      body: 'not a video',
    });
    assert.equal(badMime.status, 415);

    const shotUp = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/shots/shot_01/upload?stage=video&filename=clip.mp4', {
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(VIDEO_BYTES.length) },
      body: VIDEO_BYTES,
    });
    assert.equal(shotUp.status, 200);
    assert.equal(shotUp.json().received_bytes, VIDEO_BYTES.length);

    // 9. Character Lab refs/import freezes SHA-256 snapshot & rewrites media_url
    const refImp = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/refs/import', {
      body: { characterId: 'char_dayuan', imageId: 'img_ref_1', refKey: 'hero_front' },
    });
    assert.equal(refImp.status, 200);
    assert.equal(refImp.json().media_url, '/api/ad-studio/media?path=sg-j18a-test%2Frefs%2Fhero.png');
    assert.equal(refImp.json().source.sourceType, 'character_lab');
    assert.equal(refImp.json().source.sha256.length, 64);

    // 10. Actions credit confirmation guard + client_request_id dedup forwarding + whitelist
    for (const creditAction of ['keyframes', 'videos', 'all']) {
      const blocked = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/actions', {
        body: { action: creditAction },
      });
      assert.equal(blocked.status, 400, `${creditAction} must require confirmed: true`);
      assert.equal(blocked.json().requiresConfirmation, true);
    }
    const badAction = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/actions', {
      body: { action: 'rm-rf' },
    });
    assert.equal(badAction.status, 400);

    const confirmedAct = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/actions', {
      body: { action: 'keyframes', confirmed: true, client_request_id: 'req-dup-1' },
    });
    assert.equal(confirmedAct.status, 202);
    assert.equal(confirmedAct.json().deduplicated, true);
    assert.equal(confirmedAct.json().job_id, 'job_p2_1');

    // 11. Voice timing proxy
    const vt = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/campaigns/sg-j18a-test/voice-timing');
    assert.equal(vt.status, 200);
    assert.equal(vt.json().voice_segments.length, 1);

    // 12. Delivery signoff (validates 11 states & forwards approve to Python)
    const badStatus = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/deliveries/1/signoff', {
      body: { deliveryStatus: '不存在的状态' },
    });
    assert.equal(badStatus.status, 400);

    const signoff = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns/sg-j18a-test/deliveries/1/signoff', {
      body: {
        deliveryStatus: '已交付',
        humanApproved: true,
        approvedBy: 'tester',
        voiceFile: 'sg_A.wav',
        subtitleStatus: '已完成',
        finalVideoPath: 'final/sg_v1.mp4',
        note: '质检通过',
      },
    });
    assert.equal(signoff.status, 200);
    assert.equal(signoff.json().deliveryStatus, '已交付');
    assert.equal(signoff.json().workbenchApproved, true);

    // All Python POST requests carried the bridge token
    assert.ok(seenCalls.length > 0);
    for (const c of seenCalls) {
      assert.equal(c.token, BRIDGE_TOKEN, `missing bridge token on ${c.path}`);
    }
  } finally {
    await mock.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('wizard and region-variant forms auto-sync campaign_id with region/template changes while preserving manual edits and avoiding collisions', () => {
  const domInputs = {
    '#ad-wiz-cid': { value: '' },
    '[data-ad-wizard-reset-cid]': { hidden: true },
    '#ad-var-cid': { value: '' },
    '#ad-var-title': { value: '' },
  };
  const listeners = {};
  const ctx = {
    esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    URL,
    URLSearchParams,
    document: {
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      querySelector: sel => domInputs[sel] || null,
    },
    window: { addEventListener() {} },
    location: { origin: 'http://127.0.0.1:4318', hash: '#/adStudio' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setInterval() {},
    setTimeout,
    clearTimeout,
    queueMicrotask() {},
  };
  vm.createContext(ctx);
  vm.runInContext(
    fs.readFileSync(new URL('../src/ad-studio/models.js', import.meta.url), 'utf8').replaceAll('export ', ''),
    ctx,
  );
  vm.runInContext(
    fs.readFileSync(new URL('../src/ad-studio/client.js', import.meta.url), 'utf8'),
    ctx,
  );

  vm.runInContext(`
    adStudioCampaignList = [
      { campaign_id: 'nz-model-a-custom', title: 'NZ 已有' }
    ];
    adStudioState.templates = [
      { id: 'model-a', name: 'Model A', variants: [{ code: 'custom' }, { code: 'universal' }], shots: [] },
      { id: 'j18', name: 'J18', variants: [{ code: 'A' }, { code: 'B' }], shots: [] },
    ];
    adStudioState.wizard = {
      clone_from: '',
      title: '',
      campaign_id: '',
      campaignIdManual: false,
      template_id: '',
      variant_code: '',
      tail_mode: 'universal',
      region_code: 'sg',
      shots: [],
    };
    adSeedWizardFromTemplate(adStudioState.templates[0]);
  `, ctx);

  const state = vm.runInContext('adStudioState', ctx);

  // Initial seed: sg-model-a-custom
  assert.equal(state.wizard.campaign_id, 'sg-model-a-custom');
  assert.equal(domInputs['#ad-wiz-cid'].value, 'sg-model-a-custom');

  // Switch region to 'my' -> syncs automatically to my-model-a-custom
  for (const fn of listeners.change) fn({ target: { dataset: { adWiz: 'region_code' }, value: 'my' } });
  assert.equal(state.wizard.campaign_id, 'my-model-a-custom');
  assert.equal(domInputs['#ad-wiz-cid'].value, 'my-model-a-custom');

  // Switch region to 'nz' where nz-model-a-custom already exists -> avoids collision with -2
  for (const fn of listeners.change) fn({ target: { dataset: { adWiz: 'region_code' }, value: 'nz' } });
  assert.equal(state.wizard.campaign_id, 'nz-model-a-custom-2');
  assert.equal(domInputs['#ad-wiz-cid'].value, 'nz-model-a-custom-2');

  // Switch template to j18 (A) -> syncs automatically to nz-j18-a
  vm.runInContext('adSeedWizardFromTemplate(adStudioState.templates[1], "A");', ctx);
  assert.equal(state.wizard.campaign_id, 'nz-j18-a');
  assert.equal(domInputs['#ad-wiz-cid'].value, 'nz-j18-a');

  // Manual edit -> preserved when changing region afterwards
  for (const fn of listeners.input) fn({ target: { dataset: { adWiz: 'campaign_id' }, value: 'kl-jade-special' } });
  assert.equal(state.wizard.campaignIdManual, true);
  assert.equal(domInputs['[data-ad-wizard-reset-cid]'].hidden, false);
  for (const fn of listeners.change) fn({ target: { dataset: { adWiz: 'region_code' }, value: 'hk' } });
  assert.equal(state.wizard.campaign_id, 'kl-jade-special');

  // Force reset restores automatic sync
  vm.runInContext('adSyncWizardCampaignId({ force: true });', ctx);
  assert.equal(state.wizard.campaignIdManual, false);
  assert.equal(state.wizard.campaign_id, 'hk-j18-a');
  assert.equal(domInputs['#ad-wiz-cid'].value, 'hk-j18-a');
  assert.equal(domInputs['[data-ad-wizard-reset-cid]'].hidden, true);

  // Variant draft (detail page clone region) auto-syncs campaign_id and title
  vm.runInContext(`
    adStudioSelectedId = 'sg-model-a';
    adStudioState.variantDraft = {
      baseCid: 'sg-model-a',
      baseTitle: '新加坡源头翡翠',
      campaign_id: 'sg-model-a-my',
      campaignIdManual: false,
      title: '新加坡源头翡翠（马来西亚版）',
      titleManual: false,
      region_code: 'my',
      greeting: '',
      language: 'zh-CN',
    };
  `, ctx);
  for (const fn of listeners.change) fn({ target: { dataset: { adVarDraft: 'region_code' }, value: 'tw' } });
  assert.equal(state.variantDraft.campaign_id, 'sg-model-a-tw');
  assert.equal(domInputs['#ad-var-cid'].value, 'sg-model-a-tw');
  assert.equal(state.variantDraft.title, '新加坡源头翡翠（台湾版）');
  assert.equal(domInputs['#ad-var-title'].value, '新加坡源头翡翠（台湾版）');
});

test('P0-3 draft persistence and resume: draft row keeps metadata, resumes full wizard state, updates same id, and promotes without duplicates', async () => {
  const tmp = makeTempDir('jade-ad-p0-draft-');
  try {
    const adStudio = createAdStudio({
      root: tmp,
      localDataDir: path.join(tmp, 'local-data'),
      deps: {
        detectEnvironment: async () => ({ ready: true, python: { ok: true }, ffmpeg: { ok: true }, ffprobe: { ok: true } }),
        fetchImpl: async (url, init) => {
          const u = String(url);
          if (u.endsWith('/api/campaigns')) {
            return new Response(JSON.stringify({ campaigns: [], regions: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (u.endsWith('/api/campaigns/create')) {
            const body = JSON.parse(init?.body || '{}');
            return new Response(JSON.stringify({ ok: true, campaign_id: body.campaign_id, created: true }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ error: 'not found' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        },
      },
    });
    const wbDir = path.join(tmp, 'wb');
    fs.mkdirSync(wbDir, { recursive: true });
    fs.writeFileSync(path.join(wbDir, '.workbench-service.json'), JSON.stringify({ pid: 1, port: 18710, token: 'tok-draft' }));
    adStudio.storage.saveConfig({ workbenchDir: wbDir, workbenchUrl: 'http://127.0.0.1:18710' });

    // 1. Save a draft at step 3 with J18 B fields, custom shot_02 vo_text, goal/platform/fullScript
    const saveDraft = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns', {
      body: {
        mode: 'draft',
        campaign_id: 'qa-au-j18-draft',
        title: '澳洲 J18 B 草稿',
        template_id: 'j18-v1',
        template_name: 'J18 翡翠询价广告',
        variant_code: 'B',
        region_code: 'au',
        region: '澳大利亚',
        engine: 'flow',
        tail_mode: 'universal',
        goal: '澳洲私信询价',
        platform: 'TikTok AU',
        notes: '保留第2镜新口播',
        fullScript: '澳洲的朋友，买翡翠先看什么？',
        wizardStep: 3,
        expected_duration_sec: 18.533,
        expected_total_frames: 556,
        shot_count: 13,
        region_vars: { greeting: '澳洲的朋友', language: 'zh-CN', selling_point: '实拍量尺寸', cta: '截图私信' },
        character_refs: { close: '../nz-model-a/refs/dayuan_v2_closeup.png', front: '../nz-model-a/refs/dayuan_v2_front.png' },
        shots_override: [
          { id: 'shot_02', vo_text: '{greeting}，买翡翠先看什么？', lipsync: true, preferred_engine: 'flow' },
        ],
      },
    });
    assert.equal(saveDraft.status, 200);

    // 2. Refresh campaigns list -> draft shows real template/duration/shotCount and preserves full draftState
    const listed = await invokeRouterHttp(adStudio.handleRequest, 'GET', '/api/ad-studio/campaigns');
    assert.equal(listed.status, 200);
    const row = listed.json().campaigns.find(c => c.campaign_id === 'qa-au-j18-draft');
    assert.ok(row, 'draft row must be listed');
    assert.equal(row.source, 'draft');
    assert.equal(row.template_name, 'J18 翡翠询价广告');
    assert.equal(row.expected_duration_sec, 18.533);
    assert.equal(row.shot_count, 13);
    assert.equal(row.localMeta?.draftState?.wizardStep, 3);
    assert.equal(row.localMeta?.draftState?.goal, '澳洲私信询价');
    assert.equal(row.localMeta?.draftState?.platform, 'TikTok AU');
    assert.equal(row.localMeta?.draftState?.fullScript, '澳洲的朋友，买翡翠先看什么？');
    assert.equal(row.localMeta?.draftState?.shots_override?.[0]?.vo_text, '{greeting}，买翡翠先看什么？');

    // 3. Client table renders an enabled "继续编辑" action for source==='draft' and resumes state into wizard
    const ctx = {
      esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
      URL,
      URLSearchParams,
      document: { addEventListener() {}, querySelector: () => null },
      window: { addEventListener() {} },
      location: { origin: 'http://127.0.0.1:4318', hash: '#/adStudio' },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      setInterval() {},
      setTimeout,
      clearTimeout,
      queueMicrotask() {},
      fetch: async () => new Response(JSON.stringify({ templates: [], characters: [], renders: [], character_refs: [], reuse_clips: [] }), { status: 200 }),
    };
    vm.createContext(ctx);
    vm.runInContext(
      fs.readFileSync(new URL('../src/ad-studio/models.js', import.meta.url), 'utf8').replaceAll('export ', ''),
      ctx,
    );
    vm.runInContext(
      fs.readFileSync(new URL('../src/ad-studio/client.js', import.meta.url), 'utf8'),
      ctx,
    );
    ctx.__draftRow = row;
    vm.runInContext(`
      adStudioCampaignList = [__draftRow];
      adStudioState.campaignsLoaded = true;
      adStudioState.templatesLoaded = true;
      adStudioState.charactersLoaded = true;
      adStudioState.libraryLoaded = true;
    `, ctx);
    const tableHtml = vm.runInContext('adCampaignTableHtml()', ctx);
    assert.match(tableHtml, /data-ad-resume-draft="qa-au-j18-draft"/, 'draft row must render a dedicated resume-draft button');
    assert.doesNotMatch(tableHtml, /data-ad-open="qa-au-j18-draft"[^>]*disabled/, 'draft link should resume editing rather than stay dead');

    await vm.runInContext('adResumeDraft("qa-au-j18-draft")', ctx);
    const wiz = vm.runInContext('({ open: adStudioState.wizardOpen, step: adStudioState.wizardStep, w: adStudioState.wizard })', ctx);
    assert.equal(wiz.open, true);
    assert.equal(wiz.step, 3);
    assert.equal(wiz.w.region_code, 'au');
    assert.equal(wiz.w.variant_code, 'B');
    assert.equal(wiz.w.goal, '澳洲私信询价');
    assert.equal(wiz.w.platform, 'TikTok AU');
    assert.equal(wiz.w.greeting, '澳洲的朋友');
    assert.equal(wiz.w.shots.find(s => s.id === 'shot_02')?.vo_text, '{greeting}，买翡翠先看什么？');

    // 4. Re-saving draft updates in place and promoting to create leaves no duplicate record
    const resaved = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns', {
      body: { mode: 'draft', campaign_id: 'qa-au-j18-draft', title: '澳洲 J18 B 草稿 v2', wizardStep: 4 },
    });
    assert.equal(resaved.status, 200);
    assert.equal(adStudio.storage.readStore().campaigns.filter(c => c.campaignId === 'qa-au-j18-draft').length, 1);

    const promoted = await invokeRouterHttp(adStudio.handleRequest, 'POST', '/api/ad-studio/campaigns', {
      body: {
        mode: 'create',
        campaign_id: 'qa-au-j18-draft',
        title: '澳洲 J18 B 正式版',
        template_id: 'j18-v1',
        variant_code: 'B',
        region_code: 'au',
      },
    });
    assert.equal(promoted.status, 200);
    const afterStore = adStudio.storage.readStore().campaigns.filter(c => c.campaignId === 'qa-au-j18-draft');
    assert.equal(afterStore.length, 1, 'promoting draft to campaign must not create duplicate record');
    assert.equal(afterStore[0].draft, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P0-2 client wizard submits character_refs as slot dict, blocks missing required ref without consent, and submits per-shot reuse_clip overrides', async () => {
  const capturedPosts = [];
  const ctx = {
    esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    URL,
    URLSearchParams,
    document: { addEventListener() {}, querySelector: () => null },
    window: { addEventListener() {} },
    location: { origin: 'http://127.0.0.1:4318', hash: '#/adStudio' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setInterval() {},
    setTimeout,
    clearTimeout,
    queueMicrotask() {},
    toast() {},
    fetch: async (url, init) => {
      if (init?.method === 'POST' && String(url).endsWith('/api/ad-studio/campaigns')) {
        capturedPosts.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ ok: true, campaign_id: 'au-j18-asset-test' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ campaigns: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
  };
  vm.createContext(ctx);
  vm.runInContext(
    fs.readFileSync(new URL('../src/ad-studio/models.js', import.meta.url), 'utf8').replaceAll('export ', ''),
    ctx,
  );
  vm.runInContext(
    fs.readFileSync(new URL('../src/ad-studio/client.js', import.meta.url), 'utf8'),
    ctx,
  );

  vm.runInContext(`
    adStudioState.templates = [{
      id: 'j18-v1',
      name: 'J18 翡翠询价广告',
      fps: 30,
      total_frames: 556,
      shot_count: 13,
      qa_samples: 39,
      tail_modes: ['universal'],
      variants: [{ code: 'B', name: 'B版' }],
      character_refs: [
        { key: 'close', config_path: '../nz-model-a/refs/dayuan_v2_closeup.png', exists: true },
        { key: 'front', config_path: '../nz-model-a/refs/dayuan_v2_front.png', exists: true },
      ],
      shots: [
        { id: 'shot_01', scope: 'global', reuse_clip: '../global-assets/clips/global_product_004.mp4', target_duration: 0.87, vo_text: '' },
        { id: 'shot_02', scope: 'region', preferred_engine: 'flow', lipsync: true, refs: ['close', 'front'], target_duration: 2.7, vo_text: '{greeting}，买翡翠先看什么？', keyframe_prompt: 'kf', video_prompt: 'vid {vo_text}' },
        { id: 'shot_04', scope: 'global', reuse_clip: '../global-assets/clips/global_product_004.mp4', target_duration: 1.4, vo_text: '手镯、吊坠，' },
      ],
    }];
    adStudioState.library = {
      character_refs: [
        { asset_id: 'dayuan_v2_closeup', filename: 'dayuan_v2_closeup.png', relative_path: 'nz-model-a/refs/dayuan_v2_closeup.png', sha256: 'a'.repeat(64) },
        { asset_id: 'dayuan_v2_front', filename: 'dayuan_v2_front.png', relative_path: 'nz-model-a/refs/dayuan_v2_front.png', sha256: 'b'.repeat(64) },
      ],
      reuse_clips: [
        { asset_id: 'global_product_004', filename: 'global_product_004.mp4', relative_path: 'global-assets/clips/global_product_004.mp4', sha256: 'c'.repeat(64) },
        { asset_id: 'global_product_006', filename: 'global_product_006.mp4', relative_path: 'global-assets/clips/global_product_006.mp4', sha256: 'd'.repeat(64) },
      ],
    };
    adStudioState.wizardOpen = true;
    adStudioState.wizardStep = 4;
    adStudioState.wizard = {
      clone_from: '',
      title: '澳洲素材槽位测试',
      campaign_id: 'au-j18-asset-test',
      campaignIdManual: true,
      template_id: 'j18-v1',
      variant_code: 'B',
      tail_mode: 'universal',
      engine: 'flow',
      region_code: 'au',
      language: 'zh-CN',
      greeting: '澳洲的朋友',
      notes: '',
      goal: '',
      platform: '',
      selling_point: '',
      cta: '',
      fullScript: '',
      selectedCharacterIds: [],
      selectedRenderIds: [],
      selectedRefKeys: ['dayuan_v2_front.png'],
      selectedRefSlots: { close: '', front: '../nz-model-a/refs/dayuan_v2_front.png' },
      allowDefaultRefs: false,
      selectedMaterialIds: [],
      selectedReuseClips: [],
      shots: [],
    };
    adSeedWizardFromTemplate(adStudioState.templates[0], 'B');
    adStudioState.wizard.selectedRefSlots = { close: '', front: '../nz-model-a/refs/dayuan_v2_front.png' };
    adStudioState.wizard.shots[2].reuse_clip = '../global-assets/clips/global_product_006.mp4';
  `, ctx);

  // Missing required slot "close" without consent -> blocked before POST
  await vm.runInContext('adSubmitWizard("create")', ctx);
  assert.equal(capturedPosts.length, 0, 'missing required ref slot without consent must block create');
  const errText = vm.runInContext('adStudioState.wizardError', ctx);
  assert.match(errText, /close/, 'wizardError must list missing required slot');

  // Fill "close" slot -> submits character_refs as object dict and shots_override with reuse_clip
  vm.runInContext(`
    adStudioState.wizard.selectedRefSlots.close = '../nz-model-a/refs/dayuan_v2_closeup.png';
  `, ctx);
  await vm.runInContext('adSubmitWizard("create")', ctx);
  assert.equal(capturedPosts.length, 1);
  const sent = capturedPosts[0];
  assert.equal(Array.isArray(sent.character_refs), false, 'character_refs must be a slot dict, not an array');
  assert.deepEqual(sent.character_refs, {
    close: '../nz-model-a/refs/dayuan_v2_closeup.png',
    front: '../nz-model-a/refs/dayuan_v2_front.png',
  });
  const shot04 = sent.shots_override.find(s => s.id === 'shot_04');
  assert.equal(shot04.reuse_clip, '../global-assets/clips/global_product_006.mp4');
});

test('P1 & P2 client behaviors: unified engine plan, cross-region clone diff, Step 1 validation, auto-focus first missing shot, delivery gate & trackable exports', async () => {
  const ctx = {
    esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    URL,
    URLSearchParams,
    document: { addEventListener() {}, querySelector: () => null },
    window: { addEventListener() {} },
    location: { origin: 'http://127.0.0.1:4318', hash: '#/adStudio' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setInterval() {},
    setTimeout,
    clearTimeout,
    queueMicrotask() {},
    toast() {},
    fetch: async () => new Response(JSON.stringify({}), { status: 200 }),
  };
  vm.createContext(ctx);
  vm.runInContext(
    fs.readFileSync(new URL('../src/ad-studio/models.js', import.meta.url), 'utf8').replaceAll('export ', ''),
    ctx,
  );
  vm.runInContext(
    fs.readFileSync(new URL('../src/ad-studio/client.js', import.meta.url), 'utf8'),
    ctx,
  );

  // 1. P1-1: resolveShotEngine & adWizardPreflightSummary match Python (flow=5/0, hybrid=3/2, muse=0/5)
  vm.runInContext(`
    adStudioState.health = { workbench: { online: true }, muse: { online: false } };
    adStudioCampaignList = [{ campaign_id: 'existing-au', title: '已有澳洲', source: 'workbench' }];
    adStudioState.templates = [{
      id: 'j18-v1',
      name: 'J18 翡翠询价广告',
      fps: 30,
      total_frames: 556,
      shot_count: 13,
      qa_samples: 39,
      tail_modes: ['universal'],
      variants: [{ code: 'B', name: 'B版' }],
      character_refs: [
        { key: 'close', config_path: '../nz-model-a/refs/dayuan_v2_closeup.png', exists: true },
        { key: 'front', config_path: '../nz-model-a/refs/dayuan_v2_front.png', exists: true },
      ],
      shots: [
        { id: 'shot_01', reuse_clip: '../global-assets/clips/global_product_004.mp4', target_duration: 0.87, vo_text: '' },
        { id: 'shot_02', preferred_engine: 'flow', lipsync: true, refs: ['close', 'front'], target_duration: 2.7, vo_text: '{greeting}，买翡翠先看什么？', keyframe_prompt: 'kf', video_prompt: 'speak: {vo_text}' },
        { id: 'shot_03', preferred_engine: 'muse', refs: [], target_duration: 0.7, vo_text: '大小。', keyframe_prompt: 'kf', video_prompt: 'vid' },
        { id: 'shot_04', reuse_clip: '../global-assets/clips/global_product_004.mp4', target_duration: 1.4, vo_text: '手镯、吊坠，' },
        { id: 'shot_05', reuse_clip: '../global-assets/clips/global_product_005.mp4', target_duration: 0.83, vo_text: '拍近了都显大。' },
        { id: 'shot_06', reuse_clip: '../global-assets/clips/global_product_006.mp4', target_duration: 1.6, vo_text: '戒面也一样。' },
        { id: 'shot_07', preferred_engine: 'muse', refs: [], target_duration: 1.43, vo_text: '下单之前，', keyframe_prompt: 'kf', video_prompt: 'vid' },
        { id: 'shot_08', reuse_clip: '../global-assets/clips/global_product_004.mp4', target_duration: 1.53, vo_text: '记得问清尺寸。' },
        { id: 'shot_09', preferred_engine: 'flow', refs: ['close', 'front'], target_duration: 1.43, vo_text: '手镯看内径，', keyframe_prompt: 'kf', video_prompt: 'vid' },
        { id: 'shot_10', reuse_clip: '../global-assets/clips/global_product_005.mp4', target_duration: 1.23, vo_text: '吊坠看长宽。' },
        { id: 'shot_11', reuse_clip: '../global-assets/clips/global_product_006.mp4', target_duration: 1.3, vo_text: '看中哪件，' },
        { id: 'shot_12', preferred_engine: 'flow', refs: ['close', 'front'], target_duration: 2.0, vo_text: '截图私信我，', keyframe_prompt: 'kf', video_prompt: 'vid' },
        { id: 'shot_13', reuse_clip: '../global-assets/clips/global_product_004.mp4', target_duration: 1.5, vo_text: '我回尺寸和报价。' },
      ],
    }];
    adStudioState.wizard = {
      title: '',
      campaign_id: 'existing-au',
      template_id: 'j18-v1',
      variant_code: 'B',
      region_code: 'au',
      greeting: '澳洲的朋友',
      engine: 'flow',
      tail_mode: 'universal',
      selectedRefSlots: { close: '../nz-model-a/refs/dayuan_v2_closeup.png', front: '../nz-model-a/refs/dayuan_v2_front.png' },
      shots: [],
    };
    adSeedWizardFromTemplate(adStudioState.templates[0], 'B');
    adStudioState.wizard.campaign_id = 'existing-au';
  `, ctx);

  // P2 Step 1 validation catches empty title & duplicate campaign_id immediately
  const s1Errs = vm.runInContext('adValidateWizardStep1(adStudioState.wizard)', ctx);
  assert.ok(s1Errs.title, 'empty title must fail Step 1 validation');
  assert.match(s1Errs.campaign_id, /已存在/, 'duplicate campaign_id must fail Step 1 validation');

  // P1-1 strategy consistency
  const pfFlow = vm.runInContext('adWizardPreflightSummary()', ctx);
  assert.equal(pfFlow.flowVid, 5);
  assert.equal(pfFlow.museVid, 0);
  assert.equal(pfFlow.reuseCount, 8);
  assert.equal(pfFlow.reuseUniqueFiles, 3);
  assert.equal(pfFlow.reuseSummaryText, '3 个商品文件供 8 镜使用');
  assert.equal(pfFlow.needsMuse, false);
  assert.equal(pfFlow.museWarning, '');

  const pfHybrid = vm.runInContext('adStudioState.wizard.engine = "hybrid"; adWizardPreflightSummary()', ctx);
  assert.equal(pfHybrid.flowVid, 3);
  assert.equal(pfHybrid.museVid, 2);
  assert.equal(pfHybrid.needsMuse, true);
  assert.match(pfHybrid.museWarning, /Muse/);

  // P1-3 + P2 auto-focus first missing shot & collapse empty QA grid when delivery is null
  const deliveryHtml = vm.runInContext(`
    adStudioSelectedId = 'qa-au-gate';
    const fakeSnap = {
      campaign: { campaign_id: 'qa-au-gate', title: '澳洲测试', template_id: 'j18-v1', fps: 30, shot_count: 13 },
      shots: [
        { id: 'shot_01', engine: 'reuse', vid_ready: true, kf_ready: true },
        { id: 'shot_02', engine: 'flow', lipsync: true, vid_ready: false, kf_ready: false },
      ],
      delivery: null,
      blockers: [],
      missing_assets: [{ shot_id: 'shot_02', kind: 'video' }],
      readiness: {
        can_continue_production: true,
        can_assemble: false,
        missing_video_shots: ['shot_02', 'shot_03', 'shot_07', 'shot_09', 'shot_12'],
        first_missing_shot_id: 'shot_02',
        lipsync_shot_ids: ['shot_02'],
        assemble_block_reasons: ['缺少 5 个镜头视频'],
      },
      latest_export: {
        version_tag: 'v001',
        rel_dir: 'qa-au-gate/exports/v001',
        export_dir: 'C:/tmp/qa-au-gate/exports/v001',
        voice_segment_count: 7,
        shot_count: 13,
        unresolved_vars: [],
        files: [{ filename: 'qa-au-gate-voicestudio.srt', size_bytes: 512, sha256: 'e'.repeat(64), preview: '1\\n00:00:00,900 --> 00:00:03,460\\n澳洲的朋友，买翡翠先看什么？' }],
      },
    };
    adSyncShotSelection(fakeSnap);
    adSnapshotDeliveryHtml(fakeSnap);
  `, ctx);
  assert.equal(vm.runInContext('adStudioState.selectedShotId', ctx), 'shot_02', 'must auto-focus first missing shot');
  assert.match(deliveryHtml, /data-ad-goto-shot="shot_02"/);
  assert.match(deliveryHtml, /去补齐 5 个镜头/);
  assert.doesNotMatch(deliveryHtml, /data-ad-seek=/, 'QA seek buttons must be collapsed when delivery is null');
  assert.match(deliveryHtml, /已写入目录 · v001/);
  assert.match(deliveryHtml, /发起下载 VoiceStudio SRT/);
});
