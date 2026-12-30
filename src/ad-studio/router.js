import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  AD_DELIVERY_STATUSES,
  deriveCampaignStatus,
  isValidAdId,
  mapExitCode,
  normalizeAdCampaign,
} from './models.js';
import {
  checkHealth,
  detectEnvironment,
  openFolder,
  openWorkbenchInBrowser,
  proxyBinaryUpload,
  requestPython,
  resolvePythonExecutable,
  rewriteMediaUrls,
  startMuseService,
  startWorkbenchService,
  streamMedia,
} from './workbench-client.js';

const MAX_JSON_BODY = 2 * 1024 * 1024;
const MAX_SHOT_UPLOAD_BYTES = 512 * 1024 * 1024;
const MAX_REF_UPLOAD_BYTES = 25 * 1024 * 1024;
const ENV_CACHE_TTL_MS = 30_000;

const AD_STATUS_SET = new Set(AD_DELIVERY_STATUSES);
const ACTION_WHITELIST = new Set(['flow-board', 'approve', 'redo', 'keyframes', 'videos', 'assemble', 'all']);
const CREDIT_ACTIONS = new Set(['keyframes', 'videos', 'all']);
const IMAGE_EXT_SET = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const VIDEO_EXT_SET = new Set(['.mp4', '.mov', '.webm']);
const CHAR_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, limit = MAX_JSON_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('无效的 JSON 请求体'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function redactSettings(config) {
  return {
    workbenchDir: config.workbenchDir,
    workbenchUrl: config.workbenchUrl,
    museUrl: config.museUrl,
    pythonPath: config.pythonPath,
  };
}

function safeDecode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function sanitizeFilename(name, fallback) {
  const base = path.basename(String(name || fallback || 'upload'));
  const cleaned = base.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  return cleaned || fallback;
}

function pickCreatePayload(body) {
  const out = {};
  const allowed = [
    'template_id', 'variant_code', 'campaign_id', 'title',
    'region_code', 'region', 'region_vars', 'engine', 'tail_mode',
    'character_refs', 'allow_default_character_refs',
    'confirm_prompt_conflicts', 'confirm_region_leaks',
    'shots_override', 'clone_from',
  ];
  for (const key of allowed) {
    if (body[key] !== undefined) out[key] = body[key];
  }
  return out;
}

function buildDraftState(body, cid, existing = {}) {
  const prev = existing && typeof existing === 'object' ? existing : {};
  const payload = pickCreatePayload(body);
  const shots = Array.isArray(body.shots_override)
    ? body.shots_override
    : (Array.isArray(body.shots) ? body.shots : (Array.isArray(prev.shots_override) ? prev.shots_override : []));
  const rvars = body.region_vars && typeof body.region_vars === 'object'
    ? body.region_vars
    : (prev.region_vars && typeof prev.region_vars === 'object' ? prev.region_vars : {});
  return {
    ...prev,
    ...payload,
    campaign_id: cid,
    title: body.title !== undefined ? String(body.title || '') : (prev.title || cid),
    template_id: body.template_id !== undefined ? String(body.template_id || '') : (prev.template_id || ''),
    template_name: body.template_name !== undefined ? String(body.template_name || '') : (prev.template_name || ''),
    variant_code: body.variant_code !== undefined ? String(body.variant_code || '') : (prev.variant_code || ''),
    region_code: body.region_code !== undefined ? String(body.region_code || '') : (prev.region_code || ''),
    region: body.region !== undefined ? String(body.region || '') : (prev.region || ''),
    engine: body.engine !== undefined ? String(body.engine || 'hybrid') : (prev.engine || 'hybrid'),
    tail_mode: body.tail_mode !== undefined ? String(body.tail_mode || 'universal') : (prev.tail_mode || 'universal'),
    goal: body.goal !== undefined ? String(body.goal || '') : (prev.goal || ''),
    platform: body.platform !== undefined ? String(body.platform || '') : (prev.platform || ''),
    notes: body.notes !== undefined ? String(body.notes || '') : (prev.notes || ''),
    fullScript: body.fullScript !== undefined ? String(body.fullScript || '') : (prev.fullScript || ''),
    wizardStep: Number.isInteger(Number(body.wizardStep))
      ? Math.max(1, Math.min(4, Number(body.wizardStep)))
      : (Number.isInteger(Number(prev.wizardStep)) ? Number(prev.wizardStep) : 1),
    region_vars: rvars,
    character_refs: body.character_refs !== undefined ? body.character_refs : (prev.character_refs || {}),
    allow_default_character_refs: body.allow_default_character_refs !== undefined
      ? Boolean(body.allow_default_character_refs)
      : Boolean(prev.allow_default_character_refs),
    selectedCharacterIds: Array.isArray(body.characterIds)
      ? body.characterIds
      : (Array.isArray(body.selectedCharacterIds) ? body.selectedCharacterIds : (prev.selectedCharacterIds || [])),
    selectedRenderIds: Array.isArray(body.selectedRenderIds)
      ? body.selectedRenderIds
      : (prev.selectedRenderIds || []),
    selectedMaterialIds: Array.isArray(body.referenceIds)
      ? body.referenceIds
      : (Array.isArray(body.selectedMaterialIds) ? body.selectedMaterialIds : (prev.selectedMaterialIds || [])),
    selectedReuseClips: Array.isArray(body.selectedReuseClips)
      ? body.selectedReuseClips
      : (prev.selectedReuseClips || []),
    shots_override: shots,
    expected_duration_sec: body.expected_duration_sec !== undefined
      ? Number(body.expected_duration_sec) || 0
      : (Number(prev.expected_duration_sec) || 0),
    expected_total_frames: body.expected_total_frames !== undefined
      ? Number(body.expected_total_frames) || 0
      : (Number(prev.expected_total_frames) || 0),
    shot_count: body.shot_count !== undefined
      ? Number(body.shot_count) || shots.length
      : (Number(prev.shot_count) || shots.length),
    savedAt: new Date().toISOString(),
  };
}

function mimeExtForUpload(contentType) {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (ct === 'image/png') return '.png';
  if (ct === 'image/jpeg' || ct === 'image/jpg') return '.jpg';
  if (ct === 'image/webp') return '.webp';
  if (ct === 'video/mp4') return '.mp4';
  if (ct === 'video/quicktime') return '.mov';
  if (ct === 'video/webm') return '.webm';
  return '';
}

function isAllowedUploadType(stage, filename, contentType) {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  const ext = path.extname(String(filename || '')).toLowerCase() || mimeExtForUpload(ct);
  if (stage === 'keyframe') {
    const mimeOk = !ct || ct === 'application/octet-stream' || /^image\/(png|jpeg|jpg|webp)$/.test(ct);
    const extOk = !ext || IMAGE_EXT_SET.has(ext);
    return mimeOk && extOk;
  }
  if (stage === 'video') {
    const mimeOk = !ct || ct === 'application/octet-stream' || /^video\/(mp4|quicktime|webm)$/.test(ct);
    const extOk = !ext || VIDEO_EXT_SET.has(ext);
    return mimeOk && extOk;
  }
  return false;
}

export function createAdStudioRouter({
  root = process.cwd(),
  storage,
  characterLab = null,
  apiPrefix = '/api/ad-studio',
  deps = {},
} = {}) {
  let envCache = { key: '', at: 0, value: null };

  async function getEnvironment(config, { force = false } = {}) {
    const key = `${config.workbenchDir}|${config.pythonPath}`;
    if (!force && envCache.value && envCache.key === key && Date.now() - envCache.at < ENV_CACHE_TTL_MS) {
      return envCache.value;
    }
    const envFn = deps.detectEnvironment || detectEnvironment;
    const value = await envFn(config, deps);
    envCache = { key, at: Date.now(), value };
    return value;
  }

  function mergeCampaignList(remoteItems, store) {
    const localMap = new Map();
    for (const c of store.campaigns || []) {
      const id = c.campaignId || c.campaign_id || c.id;
      if (id) localMap.set(id, c);
    }
    const variantsByCampaign = new Map();
    for (const v of store.variants || []) {
      const cid = v.campaignId || v.campaign_id;
      if (!cid) continue;
      if (!variantsByCampaign.has(cid)) variantsByCampaign.set(cid, []);
      variantsByCampaign.get(cid).push(v);
    }
    const deliveriesByCampaign = new Map();
    for (const d of store.deliveries || []) {
      const cid = d.campaignId || d.campaign_id;
      if (!cid) continue;
      if (!deliveriesByCampaign.has(cid)) deliveriesByCampaign.set(cid, []);
      deliveriesByCampaign.get(cid).push(d);
    }

    const seen = new Set();
    const merged = [];
    for (const remote of remoteItems || []) {
      const cid = String(remote.campaign_id || remote.campaignId || remote.id || '').trim();
      if (!cid) continue;
      seen.add(cid);
      const local = localMap.get(cid) || {};
      const variants = variantsByCampaign.get(cid) || [];
      const deliveries = deliveriesByCampaign.get(cid) || [];
      const primaryVariant = variants[0] || null;
      const derivedStatus = deriveCampaignStatus(remote, primaryVariant);
      const normalized = normalizeAdCampaign({
        ...remote,
        notes: local.notes || remote.notes || '',
        tags: local.tags || remote.tags || [],
        localVariant: primaryVariant,
      });
      merged.push(rewriteMediaUrls({
        ...remote,
        ...normalized,
        delivery_status: derivedStatus,
        deliveryStatus: derivedStatus,
        exitInfo: mapExitCode(remote.exit_code ?? remote.exitCode),
        localMeta: {
          notes: local.notes || '',
          tags: Array.isArray(local.tags) ? local.tags : [],
          variants,
          deliveries,
          characterIds: Array.isArray(local.characterIds) ? local.characterIds : [],
          referenceIds: Array.isArray(local.referenceIds) ? local.referenceIds : [],
          frozenRefs: Array.isArray(local.frozenRefs) ? local.frozenRefs : [],
          draft: Boolean(local.draft),
        },
        source: 'workbench',
      }));
    }

    for (const [cid, local] of localMap.entries()) {
      if (seen.has(cid)) continue;
      const variants = variantsByCampaign.get(cid) || [];
      const deliveries = deliveriesByCampaign.get(cid) || [];
      const draftState = local.draftState || local.draftPayload || null;
      const normalized = normalizeAdCampaign({
        ...local,
        template_id: local.template_id || local.templateId || draftState?.template_id || '',
        template_name: local.template_name || local.templateName || draftState?.template_name || '',
        variant_code: local.variant_code || local.variantCode || draftState?.variant_code || '',
        expected_duration_sec: local.expected_duration_sec ?? local.expectedDurationSec ?? draftState?.expected_duration_sec ?? 0,
        expected_total_frames: local.expected_total_frames ?? local.expectedTotalFrames ?? draftState?.expected_total_frames ?? 0,
        shot_count: local.shot_count ?? local.shotCount ?? draftState?.shot_count ?? (Array.isArray(draftState?.shots_override) ? draftState.shots_override.length : 0),
        localVariant: variants[0] || null,
      });
      merged.push({
        ...normalized,
        draft: Boolean(local.draft),
        localMeta: {
          notes: local.notes || draftState?.notes || '',
          goal: local.goal || draftState?.goal || '',
          platform: local.platform || draftState?.platform || '',
          tags: Array.isArray(local.tags) ? local.tags : [],
          variants,
          deliveries,
          characterIds: Array.isArray(local.characterIds) ? local.characterIds : [],
          referenceIds: Array.isArray(local.referenceIds) ? local.referenceIds : [],
          frozenRefs: Array.isArray(local.frozenRefs) ? local.frozenRefs : [],
          draft: Boolean(local.draft),
          draftState,
          draftPayload: local.draftPayload || draftState,
        },
        source: local.draft ? 'draft' : 'local',
      });
    }
    return merged;
  }

  async function handleRequest(req, res, parsedUrl) {
    const pathname = parsedUrl.pathname;
    if (pathname !== apiPrefix && !pathname.startsWith(apiPrefix + '/')) {
      return false;
    }
    const sub = pathname.slice(apiPrefix.length).replace(/\/+$/, '') || '/';
    const config = storage.readConfig();
    const uploadFn = deps.proxyBinaryUpload || proxyBinaryUpload;

    try {
      // ---- Health & Settings ----
      if (req.method === 'GET' && sub === '/health') {
        const forceEnv = parsedUrl.searchParams.get('refresh') === '1';
        const skipEnv = parsedUrl.searchParams.get('env') === '0';
        const healthFn = deps.checkHealth || checkHealth;
        const [health, environment] = await Promise.all([
          healthFn(config, deps),
          skipEnv ? Promise.resolve(envCache.value) : getEnvironment(config, { force: forceEnv }),
        ]);
        sendJson(res, 200, {
          ok: true,
          ...health,
          environment,
          settings: redactSettings(config),
        });
        return true;
      }

      if (req.method === 'GET' && sub === '/settings') {
        const forceEnv = parsedUrl.searchParams.get('refresh') === '1';
        const environment = await getEnvironment(config, { force: forceEnv });
        sendJson(res, 200, {
          settings: redactSettings(config),
          resolvedPython: resolvePythonExecutable(config.pythonPath, config.workbenchDir, deps),
          environment,
        });
        return true;
      }

      if (req.method === 'PUT' && sub === '/settings') {
        const body = await readJsonBody(req);
        const saved = storage.saveConfig(body);
        envCache = { key: '', at: 0, value: null };
        const environment = await getEnvironment(saved, { force: true });
        sendJson(res, 200, {
          ok: true,
          settings: redactSettings(saved),
          resolvedPython: resolvePythonExecutable(saved.pythonPath, saved.workbenchDir, deps),
          environment,
        });
        return true;
      }

      // ---- Local service controls ----
      if (req.method === 'POST' && sub === '/service/start') {
        const startFn = deps.startWorkbenchService || startWorkbenchService;
        const result = await startFn(config, { root, ...deps });
        sendJson(res, result.status || (result.ok ? 200 : 500), result);
        return true;
      }

      if (req.method === 'POST' && sub === '/service/muse/start') {
        const museFn = deps.startMuseService || startMuseService;
        const result = await museFn(config, deps);
        sendJson(res, result.status || (result.ok ? 200 : 500), result);
        return true;
      }

      if (req.method === 'POST' && sub === '/service/open-workbench') {
        const openWbFn = deps.openWorkbenchInBrowser || openWorkbenchInBrowser;
        const result = openWbFn(config, deps);
        sendJson(res, result.status || (result.ok ? 200 : 500), result);
        return true;
      }

      if (req.method === 'POST' && sub === '/service/open-folder') {
        const body = await readJsonBody(req);
        const openFolderFn = deps.openFolder || openFolder;
        const result = await openFolderFn(config, body?.path || '', deps);
        sendJson(res, result.status || (result.ok ? 200 : 500), result);
        return true;
      }

      // ---- Templates & Characters ----
      if (req.method === 'GET' && sub === '/templates') {
        const pyRes = await requestPython(config, 'GET', '/api/templates', {
          timeoutMs: deps.timeoutMs ?? 8000,
          fetchImpl: deps.fetchImpl,
        });
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error });
          return true;
        }
        sendJson(res, 200, { online: true, ...rewriteMediaUrls(pyRes.data || {}) });
        return true;
      }

      if (req.method === 'GET' && sub === '/characters') {
        if (!characterLab?.storage?.readLibrary) {
          sendJson(res, 200, { available: false, characters: [], renders: [] });
          return true;
        }
        const lib = await characterLab.storage.readLibrary();
        const renders = (Array.isArray(lib?.renders) ? lib.renders : [])
          .filter(r => r && CHAR_ID_RE.test(String(r.imageId || '')))
          .map(r => ({
            id: r.id,
            imageId: r.imageId,
            url: `/api/character-lab/image/${encodeURIComponent(r.imageId)}`,
            origin: r.origin === 'uploaded' ? 'uploaded' : 'generated',
            title: r.title || r.characterName || r.originalFileName || r.id,
            characterId: r.characterId || null,
            characterName: r.characterName || '',
            notes: r.notes || '',
            width: Number.isFinite(r.width) ? r.width : 0,
            height: Number.isFinite(r.height) ? r.height : 0,
            createdAt: r.createdAt || null,
          }));
        const characters = (Array.isArray(lib?.characters) ? lib.characters : []).map(ch => {
          const refIds = Array.isArray(ch.referenceImageIds)
            ? ch.referenceImageIds.filter(id => CHAR_ID_RE.test(String(id || '')))
            : (ch.referenceImageId && CHAR_ID_RE.test(String(ch.referenceImageId)) ? [ch.referenceImageId] : []);
          const cardId = ch.card?.imageId && CHAR_ID_RE.test(String(ch.card.imageId)) ? ch.card.imageId : null;
          const charRenders = renders.filter(r => r.characterId === ch.id);
          return {
            id: ch.id,
            name: ch.profile?.name || ch.id,
            gender: ch.profile?.gender || '',
            age: ch.profile?.age || '',
            region: ch.profile?.region || '',
            cardImageId: cardId,
            cardUrl: cardId ? `/api/character-lab/image/${encodeURIComponent(cardId)}` : null,
            referenceImageIds: refIds,
            referenceUrls: refIds.map(id => ({
              imageId: id,
              url: `/api/character-lab/image/${encodeURIComponent(id)}`,
            })),
            renderUrls: charRenders.map(r => ({
              id: r.id,
              imageId: r.imageId,
              url: r.url,
              title: r.title,
              origin: r.origin,
            })),
            updatedAt: ch.updatedAt || null,
          };
        });
        sendJson(res, 200, { available: true, characters, renders });
        return true;
      }

      // ---- Campaigns list & creation ----
      if (req.method === 'GET' && sub === '/campaigns') {
        const store = storage.readStore();
        const pyRes = await requestPython(config, 'GET', '/api/campaigns', {
          timeoutMs: deps.timeoutMs ?? 6000,
          fetchImpl: deps.fetchImpl,
        });
        if (!pyRes.ok) {
          sendJson(res, 200, {
            online: false,
            error: pyRes.error,
            campaigns: mergeCampaignList([], store),
            regions: [],
          });
          return true;
        }
        const remoteCampaigns = Array.isArray(pyRes.data?.campaigns) ? pyRes.data.campaigns : [];
        const regions = Array.isArray(pyRes.data?.regions) ? rewriteMediaUrls(pyRes.data.regions) : [];
        sendJson(res, 200, {
          online: true,
          campaigns: mergeCampaignList(remoteCampaigns, store),
          regions,
        });
        return true;
      }

      if (req.method === 'POST' && sub === '/campaigns') {
        const body = await readJsonBody(req);
        const mode = String(body?.mode || 'create').trim().toLowerCase();
        if (mode !== 'draft' && mode !== 'create') {
          sendJson(res, 400, { error: 'mode 必须是 draft 或 create' });
          return true;
        }

        const characterIds = Array.isArray(body.characterIds)
          ? body.characterIds.map(x => String(x || '').trim()).filter(Boolean)
          : [];
        const referenceIds = Array.isArray(body.referenceIds)
          ? body.referenceIds.map(x => String(x || '').trim()).filter(Boolean)
          : [];

        if (mode === 'draft') {
          const rawCid = String(body.campaign_id || body.campaignId || '').trim();
          const cid = rawCid || ('draft_' + Date.now().toString(36));
          if (!isValidAdId(cid)) {
            sendJson(res, 400, { error: 'campaign_id 不合法' });
            return true;
          }
          const prevStore = storage.readStore();
          const prevRec = (prevStore.campaigns || []).find(c => (c.campaignId || c.campaign_id || c.id) === cid) || {};
          const draftState = buildDraftState(body, cid, prevRec.draftState || prevRec.draftPayload || {});
          const campaign = storage.upsertCampaign({
            campaign_id: cid,
            title: draftState.title || cid,
            region_code: draftState.region_code || '',
            region: draftState.region || draftState.region_code || '',
            template_id: draftState.template_id || '',
            template_name: draftState.template_name || prevRec.template_name || prevRec.templateName || '',
            variant_code: draftState.variant_code || '',
            tail_mode: draftState.tail_mode || 'universal',
            engine: draftState.engine || 'hybrid',
            expected_duration_sec: draftState.expected_duration_sec || 0,
            expected_total_frames: draftState.expected_total_frames || 0,
            shot_count: draftState.shot_count || 0,
            notes: draftState.notes || '',
            goal: draftState.goal || '',
            platform: draftState.platform || '',
            tags: body.tags || prevRec.tags || [],
          });
          // Store full draft metadata on local store record (updating in place for same campaign_id)
          const store = storage.readStore();
          const idx = store.campaigns.findIndex(c => (c.campaignId || c.campaign_id || c.id) === cid);
          if (idx >= 0) {
            store.campaigns[idx] = {
              ...store.campaigns[idx],
              draft: true,
              characterIds: characterIds.length ? characterIds : (draftState.selectedCharacterIds || []),
              referenceIds: referenceIds.length ? referenceIds : (draftState.selectedMaterialIds || []),
              draftState,
              draftPayload: draftState,
            };
            storage.saveStore(store);
          }
          const variant = storage.upsertVariant({
            id: `var_${cid}_${String(draftState.variant_code || 'A').toLowerCase()}`,
            campaignId: cid,
            label: body.variantLabel || `${draftState.region || draftState.region_code || '默认'} ${draftState.variant_code || 'A'}版`,
            language: draftState.region_vars?.language || body.language || '',
            regionCode: draftState.region_code || '',
            deliveryStatus: '待制作',
            notes: draftState.notes || '',
          });
          sendJson(res, 200, { ok: true, mode: 'draft', campaign: store.campaigns[idx] || campaign, draftState, variant });
          return true;
        }

        // mode === 'create'
        const payload = pickCreatePayload(body);
        if (payload.campaign_id !== undefined && payload.campaign_id !== '' && !isValidAdId(String(payload.campaign_id))) {
          sendJson(res, 400, { error: 'campaign_id 不合法' });
          return true;
        }
        const pyRes = await requestPython(config, 'POST', '/api/campaigns/create', {
          body: payload,
          timeoutMs: deps.timeoutMs ?? 15_000,
          fetchImpl: deps.fetchImpl,
        });
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error, data: pyRes.data });
          return true;
        }
        const data = rewriteMediaUrls(pyRes.data || {});
        const createdId = String(data.campaign_id || payload.campaign_id || '').trim();
        let localCampaign = null;
        let localVariant = null;
        if (createdId && isValidAdId(createdId)) {
          const prevStore = storage.readStore();
          const prevRec = (prevStore.campaigns || []).find(c => (c.campaignId || c.campaign_id || c.id) === createdId) || {};
          localCampaign = storage.upsertCampaign({
            campaign_id: createdId,
            title: payload.title || data.title || createdId,
            region_code: payload.region_code || '',
            region: body.region || payload.region_code || '',
            template_id: payload.template_id || data.template_id || '',
            template_name: body.template_name || data.template_name || prevRec.template_name || '',
            variant_code: payload.variant_code || data.variant_code || '',
            tail_mode: payload.tail_mode || 'custom',
            engine: payload.engine || 'hybrid',
            expected_duration_sec: body.expected_duration_sec ?? prevRec.expected_duration_sec ?? 0,
            expected_total_frames: body.expected_total_frames ?? prevRec.expected_total_frames ?? 0,
            shot_count: body.shot_count ?? prevRec.shot_count ?? 0,
            notes: body.notes ?? prevRec.notes ?? '',
            goal: body.goal ?? prevRec.goal ?? '',
            platform: body.platform ?? prevRec.platform ?? '',
            tags: body.tags || prevRec.tags || [],
          });
          const store = storage.readStore();
          const idx = store.campaigns.findIndex(c => (c.campaignId || c.campaign_id || c.id) === createdId);
          if (idx >= 0) {
            store.campaigns[idx] = {
              ...store.campaigns[idx],
              draft: false,
              draftState: null,
              draftPayload: null,
              characterIds,
              referenceIds,
              variantCode: String(payload.variant_code || data.variant_code || 'A'),
              variant_code: String(payload.variant_code || data.variant_code || 'A'),
              goal: String(body.goal ?? prevRec.goal ?? ''),
              platform: String(body.platform ?? prevRec.platform ?? ''),
              cloneFrom: payload.clone_from || null,
            };
            storage.saveStore(store);
            localCampaign = store.campaigns[idx];
          }
          localVariant = storage.upsertVariant({
            id: `var_${createdId}_${String(payload.variant_code || 'A').toLowerCase()}`,
            campaignId: createdId,
            label: body.variantLabel || `${body.region || payload.region_code || createdId} ${payload.variant_code || 'A'}版`,
            language: body.region_vars?.language || body.language || '',
            regionCode: payload.region_code || '',
            deliveryStatus: '待制作',
            notes: body.notes || '',
          });
        }
        sendJson(res, 200, { ok: true, mode: 'create', ...data, localCampaign, localVariant });
        return true;
      }

      // ---- Draft read (works offline too) ----
      const draftMatch = /^\/campaigns\/([^/]+)\/draft$/.exec(sub);
      if (req.method === 'GET' && draftMatch) {
        const campaignId = safeDecode(draftMatch[1]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const store = storage.readStore();
        const rec = (store.campaigns || []).find(c => (c.campaignId || c.campaign_id || c.id) === campaignId);
        if (!rec || !rec.draft) {
          sendJson(res, 404, { error: '未找到本地草稿：' + campaignId });
          return true;
        }
        sendJson(res, 200, {
          ok: true,
          campaign: rec,
          draftState: rec.draftState || rec.draftPayload || {},
        });
        return true;
      }

      // ---- Campaign snapshot ----
      const snapMatch = /^\/campaigns\/([^/]+)\/snapshot$/.exec(sub);
      if (req.method === 'GET' && snapMatch) {
        const campaignId = safeDecode(snapMatch[1]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const qs = new URLSearchParams();
        for (const key of ['engine', 'tail_mode']) {
          const val = parsedUrl.searchParams.get(key);
          if (val) qs.set(key, val);
        }
        const querySuffix = qs.toString() ? '?' + qs.toString() : '';
        const pyRes = await requestPython(
          config,
          'GET',
          `/api/campaigns/${encodeURIComponent(campaignId)}/snapshot${querySuffix}`,
          { timeoutMs: deps.timeoutMs ?? 10_000, fetchImpl: deps.fetchImpl },
        );
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error });
          return true;
        }
        const store = storage.readStore();
        const variants = (store.variants || []).filter(v => (v.campaignId || v.campaign_id) === campaignId);
        const deliveries = (store.deliveries || []).filter(d => (d.campaignId || d.campaign_id) === campaignId);
        const localCampaign = (store.campaigns || []).find(c => (c.campaignId || c.campaign_id || c.id) === campaignId) || null;
        const rewritten = rewriteMediaUrls(pyRes.data || {});
        const derivedStatus = deriveCampaignStatus(rewritten, variants[0] || null);
        sendJson(res, 200, {
          ...rewritten,
          read_only: true,
          derivedStatus,
          localMeta: {
            campaign: localCampaign,
            variants,
            deliveries,
          },
        });
        return true;
      }

      // ---- Campaign config & impact analysis ----
      const cfgMatch = /^\/campaigns\/([^/]+)\/config(\/impact)?$/.exec(sub);
      if (req.method === 'POST' && cfgMatch) {
        const campaignId = safeDecode(cfgMatch[1]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const isImpact = Boolean(cfgMatch[2]);
        const body = await readJsonBody(req);
        const targetPath = `/api/campaigns/${encodeURIComponent(campaignId)}/config${isImpact ? '/impact' : ''}`;
        const pyRes = await requestPython(config, 'POST', targetPath, {
          body,
          timeoutMs: deps.timeoutMs ?? 10_000,
          fetchImpl: deps.fetchImpl,
        });
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error, data: pyRes.data });
          return true;
        }
        sendJson(res, 200, rewriteMediaUrls(pyRes.data || {}));
        return true;
      }

      // ---- Preflight (dry-run, 0 credits) ----
      const preflightMatch = /^\/campaigns\/([^/]+)\/preflight$/.exec(sub);
      if (req.method === 'POST' && preflightMatch) {
        const campaignId = safeDecode(preflightMatch[1]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const body = await readJsonBody(req);
        const pyRes = await requestPython(
          config,
          'POST',
          `/api/campaigns/${encodeURIComponent(campaignId)}/action`,
          {
            body: {
              action: 'dry-run',
              engine: body?.engine,
              tail_mode: body?.tail_mode,
              client_request_id: body?.client_request_id,
            },
            timeoutMs: deps.timeoutMs ?? 20_000,
            fetchImpl: deps.fetchImpl,
          },
        );
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error });
          return true;
        }
        const data = rewriteMediaUrls(pyRes.data || {});
        sendJson(res, 200, {
          ...data,
          creditsConsumed: 0,
          planRegistered: true,
          exitInfo: mapExitCode(data.exit_code),
        });
        return true;
      }

      // ---- Binary shot upload ----
      const shotUploadMatch = /^\/campaigns\/([^/]+)\/shots\/([^/]+)\/upload$/.exec(sub);
      if (req.method === 'POST' && shotUploadMatch) {
        const campaignId = safeDecode(shotUploadMatch[1]);
        const shotId = safeDecode(shotUploadMatch[2]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        if (!shotId || !isValidAdId(shotId)) {
          sendJson(res, 400, { error: 'shotId 不合法' });
          return true;
        }
        const stage = String(parsedUrl.searchParams.get('stage') || '').trim().toLowerCase();
        if (stage !== 'keyframe' && stage !== 'video') {
          sendJson(res, 400, { error: 'stage 必须是 keyframe 或 video' });
          return true;
        }
        const contentType = String(req.headers['content-type'] || 'application/octet-stream');
        const defaultName = `${shotId}${stage === 'keyframe' ? '.png' : '.mp4'}`;
        const filename = sanitizeFilename(parsedUrl.searchParams.get('filename') || defaultName, defaultName);
        if (!isAllowedUploadType(stage, filename, contentType)) {
          sendJson(res, 415, { error: stage === 'keyframe' ? '首帧仅支持 PNG/JPG/WebP 图片' : '视频仅支持 MP4/MOV/WebM 格式' });
          return true;
        }
        const rawLen = req.headers['content-length'];
        const contentLength = rawLen !== undefined ? Number(rawLen) : null;
        if (contentLength !== null) {
          if (!Number.isFinite(contentLength) || contentLength <= 0) {
            sendJson(res, 400, { error: '上传文件为空' });
            return true;
          }
          if (contentLength > MAX_SHOT_UPLOAD_BYTES) {
            sendJson(res, 413, { error: '上传文件超出 512 MB 限制' });
            return true;
          }
        }
        const qs = new URLSearchParams({ shot_id: shotId, stage, filename });
        for (const key of ['engine', 'tail_mode']) {
          const val = parsedUrl.searchParams.get(key);
          if (val) qs.set(key, val);
        }
        const pyRes = await uploadFn(
          config,
          `/api/campaigns/${encodeURIComponent(campaignId)}/upload-shot?${qs.toString()}`,
          req,
          { contentType, contentLength, maxBytes: MAX_SHOT_UPLOAD_BYTES, timeoutMs: 180_000 },
        );
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error, data: pyRes.data });
          return true;
        }
        sendJson(res, 200, rewriteMediaUrls(pyRes.data || {}));
        return true;
      }

      // ---- Reference image import (Character Lab JSON or raw binary) ----
      const refImportMatch = /^\/campaigns\/([^/]+)\/refs\/import$/.exec(sub);
      if (req.method === 'POST' && refImportMatch) {
        const campaignId = safeDecode(refImportMatch[1]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        if (contentType.startsWith('application/json')) {
          const body = await readJsonBody(req);
          const imageId = String(body?.imageId || '').trim();
          const characterId = String(body?.characterId || '').trim();
          const refKey = String(body?.refKey || body?.ref_key || imageId || 'ref').trim();
          if (!CHAR_ID_RE.test(imageId)) {
            sendJson(res, 400, { error: 'imageId 不合法' });
            return true;
          }
          if (!characterLab?.storage?.readImage) {
            sendJson(res, 503, { error: '角色工坊存储不可用' });
            return true;
          }
          let media;
          try {
            media = await characterLab.storage.readImage(imageId);
          } catch (err) {
            sendJson(res, err?.status || 404, { error: err?.message || '角色工坊图片不存在' });
            return true;
          }
          if (!media?.bytes || !media.bytes.length) {
            sendJson(res, 404, { error: '角色工坊图片为空' });
            return true;
          }
          if (media.bytes.length > MAX_REF_UPLOAD_BYTES) {
            sendJson(res, 413, { error: '参考图超过 25 MB 限制' });
            return true;
          }
          const ext = mimeExtForUpload(media.mime) || '.png';
          const filename = sanitizeFilename(body?.filename || `${imageId}${ext}`, `${imageId}${ext}`);
          const sha256 = createHash('sha256').update(media.bytes).digest('hex');
          const qs = new URLSearchParams({ filename, ref_key: refKey });
          const pyRes = await uploadFn(
            config,
            `/api/campaigns/${encodeURIComponent(campaignId)}/import-ref?${qs.toString()}`,
            media.bytes,
            { contentType: media.mime || 'image/png', contentLength: media.bytes.length, maxBytes: MAX_REF_UPLOAD_BYTES, timeoutMs: 30_000 },
          );
          if (!pyRes.ok) {
            sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error, data: pyRes.data });
            return true;
          }

          // Record frozen SHA-256 source snapshot in local campaigns.json
          const store = storage.readStore();
          const idx = store.campaigns.findIndex(c => (c.campaignId || c.campaign_id || c.id) === campaignId);
          const snapshotEntry = {
            sourceType: 'character_lab',
            characterId,
            imageId,
            refKey: pyRes.data?.ref_key || refKey,
            relPath: pyRes.data?.rel_path || '',
            sha256,
            importedAt: new Date().toISOString(),
          };
          if (idx >= 0) {
            const existingRefs = Array.isArray(store.campaigns[idx].frozenRefs) ? store.campaigns[idx].frozenRefs : [];
            store.campaigns[idx] = {
              ...store.campaigns[idx],
              frozenRefs: [...existingRefs.filter(r => r.refKey !== snapshotEntry.refKey), snapshotEntry],
            };
            storage.saveStore(store);
          } else {
            store.campaigns.push({
              ...normalizeAdCampaign({ campaign_id: campaignId, title: campaignId }),
              frozenRefs: [snapshotEntry],
            });
            storage.saveStore(store);
          }

          sendJson(res, 200, {
            ok: true,
            ...rewriteMediaUrls(pyRes.data || {}),
            source: snapshotEntry,
          });
          return true;
        }

        // Raw binary image import
        const defaultName = 'ref.png';
        const filename = sanitizeFilename(parsedUrl.searchParams.get('filename') || defaultName, defaultName);
        if (!isAllowedUploadType('keyframe', filename, contentType)) {
          sendJson(res, 415, { error: '参考图仅支持 PNG/JPG/WebP 图片' });
          return true;
        }
        const rawLen = req.headers['content-length'];
        const contentLength = rawLen !== undefined ? Number(rawLen) : null;
        if (contentLength !== null) {
          if (!Number.isFinite(contentLength) || contentLength <= 0) {
            sendJson(res, 400, { error: '上传图片为空' });
            return true;
          }
          if (contentLength > MAX_REF_UPLOAD_BYTES) {
            sendJson(res, 413, { error: '参考图超过 25 MB 限制' });
            return true;
          }
        }
        const refKey = String(parsedUrl.searchParams.get('ref_key') || parsedUrl.searchParams.get('refKey') || '').trim();
        const qs = new URLSearchParams({ filename });
        if (refKey) qs.set('ref_key', refKey);
        const pyRes = await uploadFn(
          config,
          `/api/campaigns/${encodeURIComponent(campaignId)}/import-ref?${qs.toString()}`,
          req,
          { contentType: contentType || 'application/octet-stream', contentLength, maxBytes: MAX_REF_UPLOAD_BYTES, timeoutMs: 60_000 },
        );
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error, data: pyRes.data });
          return true;
        }
        sendJson(res, 200, rewriteMediaUrls(pyRes.data || {}));
        return true;
      }

      // ---- Campaign actions (with strict whitelist & credit confirmation guard) ----
      const actionMatch = /^\/campaigns\/([^/]+)\/actions$/.exec(sub);
      if (req.method === 'POST' && actionMatch) {
        const campaignId = safeDecode(actionMatch[1]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const body = await readJsonBody(req);
        const action = String(body?.action || '').trim().toLowerCase();
        if (!ACTION_WHITELIST.has(action)) {
          sendJson(res, 400, { error: '不支持的操作：' + (action || '(空)') });
          return true;
        }
        if (CREDIT_ACTIONS.has(action) && body?.confirmed !== true) {
          sendJson(res, 400, {
            error: '生成操作可能消耗额度，请先确认后提交',
            requiresConfirmation: true,
            action,
          });
          return true;
        }
        const payload = { action };
        for (const key of ['engine', 'tail_mode', 'shot_id', 'shot_ids', 'redo_part', 'concurrency', 'start_muse', 'client_request_id']) {
          if (body[key] !== undefined) payload[key] = body[key];
        }
        const pyRes = await requestPython(
          config,
          'POST',
          `/api/campaigns/${encodeURIComponent(campaignId)}/action`,
          { body: payload, timeoutMs: deps.timeoutMs ?? 20_000, fetchImpl: deps.fetchImpl },
        );
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error, data: pyRes.data });
          return true;
        }
        const data = rewriteMediaUrls(pyRes.data || {});
        if (data.job_id) {
          try {
            storage.upsertJob({
              job_id: data.job_id,
              campaign_id: campaignId,
              action,
              status: data.status || 'queued',
              client_request_id: body.client_request_id || null,
            });
          } catch {}
        }
        sendJson(res, pyRes.status || 200, {
          ...data,
          exitInfo: mapExitCode(data.exit_code),
        });
        return true;
      }

      // ---- Plan preview (strictly read-only, unified with Python resolve_shot_engine) ----
      if (req.method === 'POST' && sub === '/campaigns/plan-preview') {
        const body = await readJsonBody(req);
        const payload = pickCreatePayload(body);
        const pyRes = await requestPython(config, 'POST', '/api/campaigns/plan-preview', {
          body: payload,
          timeoutMs: deps.timeoutMs ?? 10_000,
          fetchImpl: deps.fetchImpl,
        });
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error, data: pyRes.data });
          return true;
        }
        sendJson(res, 200, rewriteMediaUrls(pyRes.data || {}));
        return true;
      }

      // ---- Voice timing exports ----
      const voiceMatch = /^\/campaigns\/([^/]+)\/voice-timing$/.exec(sub);
      if (req.method === 'GET' && voiceMatch) {
        const campaignId = safeDecode(voiceMatch[1]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const pyRes = await requestPython(
          config,
          'GET',
          `/api/campaigns/${encodeURIComponent(campaignId)}/voice-timing`,
          { timeoutMs: deps.timeoutMs ?? 8000, fetchImpl: deps.fetchImpl },
        );
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error });
          return true;
        }
        sendJson(res, 200, rewriteMediaUrls(pyRes.data || {}));
        return true;
      }

      // ---- Versioned campaign exports (write & read) ----
      const exportsMatch = /^\/campaigns\/([^/]+)\/exports$/.exec(sub);
      if ((req.method === 'GET' || req.method === 'POST') && exportsMatch) {
        const campaignId = safeDecode(exportsMatch[1]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const pyRes = await requestPython(
          config,
          req.method,
          `/api/campaigns/${encodeURIComponent(campaignId)}/exports`,
          {
            body: req.method === 'POST' ? await readJsonBody(req) : undefined,
            timeoutMs: deps.timeoutMs ?? 12_000,
            fetchImpl: deps.fetchImpl,
          },
        );
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error, data: pyRes.data });
          return true;
        }
        sendJson(res, 200, rewriteMediaUrls(pyRes.data || {}));
        return true;
      }

      // ---- Delivery signoff (11-state lifecycle + optional Python approval) ----
      const signoffMatch = /^\/campaigns\/([^/]+)\/deliveries\/([^/]+)\/signoff$/.exec(sub);
      if (req.method === 'POST' && signoffMatch) {
        const campaignId = safeDecode(signoffMatch[1]);
        const versionStr = safeDecode(signoffMatch[2]);
        if (!campaignId || !isValidAdId(campaignId)) {
          sendJson(res, 400, { error: 'campaignId 不合法' });
          return true;
        }
        const version = Number(versionStr);
        if (!Number.isInteger(version) || version <= 0) {
          sendJson(res, 400, { error: '版本号必须是正整数' });
          return true;
        }
        const body = await readJsonBody(req);
        const deliveryStatus = String(body?.deliveryStatus || body?.status || '母版已完成').trim();
        if (!AD_STATUS_SET.has(deliveryStatus)) {
          sendJson(res, 400, { error: '非法交付状态：' + deliveryStatus });
          return true;
        }
        const humanApproved = Boolean(body?.humanApproved ?? body?.humanSignoff ?? false);
        const approvedBy = String(body?.approvedBy || body?.approved_by || 'local_operator').trim();
        const now = new Date().toISOString();

        const delivery = storage.upsertDelivery({
          id: `del_${campaignId}_v${version}`,
          campaignId,
          version,
          status: deliveryStatus,
          voiceFile: String(body?.voiceFile || '').trim(),
          subtitleStatus: String(body?.subtitleStatus || '').trim(),
          finalPath: String(body?.finalVideoPath || body?.finalPath || '').trim(),
          masterPath: String(body?.masterPath || '').trim(),
          qaPassed: Boolean(body?.qaPassed ?? humanApproved),
          acceptedBy: humanApproved ? approvedBy : '',
          acceptedAt: humanApproved ? now : null,
          notes: String(body?.note || body?.notes || '').trim(),
        });

        // Also keep checklist fields on the stored record
        const store = storage.readStore();
        const dIdx = store.deliveries.findIndex(d => d.id === delivery.id);
        if (dIdx >= 0) {
          store.deliveries[dIdx] = {
            ...store.deliveries[dIdx],
            voiceFile: String(body?.voiceFile || '').trim(),
            subtitleStatus: String(body?.subtitleStatus || '').trim(),
            finalVideoPath: String(body?.finalVideoPath || body?.finalPath || '').trim(),
            humanSignoff: humanApproved,
            humanApproved,
            approvedBy: humanApproved ? approvedBy : '',
            approvedAt: humanApproved ? now : null,
          };
          // Update primary variant's deliveryStatus so campaign status reflects lifecycle immediately
          const vIdx = store.variants.findIndex(v => (v.campaignId || v.campaign_id) === campaignId);
          if (vIdx >= 0) {
            store.variants[vIdx] = {
              ...store.variants[vIdx],
              deliveryStatus,
              updatedAt: now,
            };
          } else {
            store.variants.push({
              schemaVersion: 1,
              id: `var_${campaignId}_default`,
              campaignId,
              label: campaignId,
              deliveryStatus,
              updatedAt: now,
            });
          }
          storage.saveStore(store);
        }

        let workbenchApproved = false;
        let workbenchError = null;
        if (humanApproved) {
          const pyRes = await requestPython(
            config,
            'POST',
            `/api/campaigns/${encodeURIComponent(campaignId)}/deliveries/${version}/approve`,
            {
              body: { approved: true, approved_by: approvedBy, note: String(body?.note || body?.notes || '').trim() },
              timeoutMs: deps.timeoutMs ?? 8000,
              fetchImpl: deps.fetchImpl,
            },
          );
          if (pyRes.ok) {
            workbenchApproved = true;
          } else {
            workbenchError = pyRes.error;
          }
        }

        sendJson(res, 200, {
          ok: true,
          delivery: store.deliveries[dIdx] || delivery,
          deliveryStatus,
          workbenchApproved,
          ...(workbenchError ? { workbenchError } : {}),
        });
        return true;
      }

      // ---- Assets library, media streaming, jobs ----
      if (req.method === 'GET' && sub === '/assets/library') {
        const pyRes = await requestPython(config, 'GET', '/api/assets/library', {
          timeoutMs: deps.timeoutMs ?? 8000,
          fetchImpl: deps.fetchImpl,
        });
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error });
          return true;
        }
        sendJson(res, 200, {
          online: true,
          ...rewriteMediaUrls(pyRes.data || {}),
        });
        return true;
      }

      if (req.method === 'GET' && sub === '/media') {
        const rawPath = parsedUrl.searchParams.get('path') || '';
        const streamFn = deps.streamMedia || streamMedia;
        await streamFn(config, rawPath, req, res);
        return true;
      }

      const jobMatch = /^\/jobs\/([^/]+)$/.exec(sub);
      if (req.method === 'GET' && jobMatch) {
        const jobId = safeDecode(jobMatch[1]);
        if (!jobId || !isValidAdId(jobId)) {
          sendJson(res, 400, { error: 'jobId 不合法' });
          return true;
        }
        const pyRes = await requestPython(config, 'GET', `/api/jobs/${encodeURIComponent(jobId)}`, {
          timeoutMs: deps.timeoutMs ?? 6000,
          fetchImpl: deps.fetchImpl,
        });
        if (!pyRes.ok) {
          sendJson(res, pyRes.status || 503, { online: pyRes.status !== 503, error: pyRes.error });
          return true;
        }
        const data = rewriteMediaUrls(pyRes.data || {});
        sendJson(res, 200, {
          ...data,
          ...(data.exit_code !== undefined ? { exitInfo: mapExitCode(data.exit_code) } : {}),
        });
        return true;
      }

      sendJson(res, 404, { error: '未知广告工作台接口：' + sub });
      return true;
    } catch (err) {
      if (res.headersSent) {
        try { res.end(); } catch {}
        return true;
      }
      sendJson(res, typeof err?.status === 'number' ? err.status : 500, {
        error: err?.message || '广告工作台内部错误',
      });
      return true;
    }
  }

  return { handleRequest };
}
