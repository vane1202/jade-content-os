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
