export const AD_EXIT_CODES = Object.freeze({
  0: Object.freeze({ code: 0, key: 'success', label: '已完成', tone: 'ok', summary: '执行成功' }),
  10: Object.freeze({ code: 10, key: 'waiting_human', label: '待人工处理', tone: 'warn', summary: '等待人工导入、确认或审批' }),
  20: Object.freeze({ code: 20, key: 'retryable_error', label: '可重试异常', tone: 'warn', summary: '服务离线或临时异常，可稍后重试' }),
  30: Object.freeze({ code: 30, key: 'blocked', label: '已阻塞', tone: 'err', summary: '配置或质检门禁未通过，需人工修复' }),
  40: Object.freeze({ code: 40, key: 'needs_reconciliation', label: '待对账', tone: 'err', summary: '账本与磁盘产物不一致，需先对账' }),
});

export const AD_DELIVERY_STATUSES = Object.freeze([
  '待制作',
  '制作中',
  '待人工处理',
  '待审核',
  '母版已完成',
  '待配音',
  '待后期字幕',
  '最终成片待验收',
  '已交付',
  '异常',
  '待对账',
]);

export const AD_SAFE_ID_RE = /^[A-Za-z0-9._-]+$/;

const AD_STATUS_SET = new Set(AD_DELIVERY_STATUSES);
const AD_POST_MASTER_STATUSES = new Set(['待配音', '待后期字幕', '最终成片待验收', '已交付']);
const AD_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function mapExitCode(code) {
  if (code === null || code === undefined || code === '') {
    return { code: null, key: 'none', label: '未执行', tone: 'idle', summary: '尚未运行流水线' };
  }
  const num = Number(code);
  if (Number.isInteger(num) && Object.prototype.hasOwnProperty.call(AD_EXIT_CODES, num)) {
    return AD_EXIT_CODES[num];
  }
  return {
    code: Number.isFinite(num) ? num : code,
    key: 'unknown',
    label: '未知状态',
    tone: 'warn',
    summary: '未识别的退出码：' + String(code),
  };
}

export function isValidAdId(id) {
  if (typeof id !== 'string') return false;
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > 100) return false;
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('..')) return false;
  return AD_SAFE_ID_RE.test(trimmed);
}

export function isLoopbackHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!AD_LOOPBACK_HOSTS.has(host)) return null;
  return parsed.origin;
}

export function calcDurationSec(frames, fps = 30) {
  const f = Number(frames);
  const r = Number(fps);
  if (!Number.isFinite(f) || !Number.isFinite(r) || f < 0 || r <= 0) return 0;
  return Math.round((f / r) * 100) / 100;
}

export function calcQaSamples(shotCount, samplesPerShot = 3) {
  const count = Number(shotCount);
  const per = Number(samplesPerShot);
  if (!Number.isFinite(count) || !Number.isFinite(per) || count <= 0 || per <= 0) return 0;
  return Math.round(count) * Math.round(per);
}

export function resolveShotEngine(shot, effectiveEngine = 'hybrid') {
  if (!shot || typeof shot !== 'object') return 'flow';
  if (shot.reuse_clip || shot.reuseClip) return 'reuse';
  const eff = String(effectiveEngine || 'hybrid').trim().toLowerCase();
  if (eff === 'muse' || eff === 'flow') return eff;
  const pref = String(shot.preferred_engine || shot.preferredEngine || '').trim().toLowerCase();
  if (pref === 'muse' || pref === 'flow') return pref;
  return shot.lipsync ? 'flow' : 'muse';
}

export function deriveCampaignStatus(snapshot, localVariant) {
  const campaign = snapshot && typeof snapshot === 'object'
    ? (snapshot.campaign && typeof snapshot.campaign === 'object' ? snapshot.campaign : snapshot)
    : {};
  const exitRaw = campaign.exit_code !== undefined ? campaign.exit_code : campaign.exitCode;
  const exitCode = exitRaw !== null && exitRaw !== undefined && exitRaw !== '' ? Number(exitRaw) : null;
  const rawStatus = String(campaign.status || '').toUpperCase();
  const explicitDeliveryStatus = String(campaign.delivery_status || campaign.deliveryStatus || '').trim();
  const localStatus = String(localVariant?.deliveryStatus || localVariant?.status || '').trim();

  if (exitCode === 40 || rawStatus === 'NEEDS_RECONCILIATION' || explicitDeliveryStatus === '待对账') {
    return '待对账';
  }
  if (
    exitCode === 20 ||
    exitCode === 30 ||
    rawStatus === 'BLOCKED' ||
    rawStatus === 'FAILED' ||
    rawStatus === 'ERROR' ||
    explicitDeliveryStatus === '异常'
  ) {
    return '异常';
  }

  if (localStatus && AD_POST_MASTER_STATUSES.has(localStatus)) {
    return localStatus;
  }

  const hasDelivery = Boolean(
    (snapshot && snapshot.delivery) ||
    campaign.current_delivery_version ||
    campaign.currentDeliveryVersion
  );
  if (hasDelivery) {
    if (explicitDeliveryStatus && AD_POST_MASTER_STATUSES.has(explicitDeliveryStatus)) {
      return explicitDeliveryStatus;
    }
    return '母版已完成';
  }

  if (localStatus && AD_STATUS_SET.has(localStatus) && localStatus !== '待制作') {
    return localStatus;
  }

  const shots = Array.isArray(snapshot?.shots) ? snapshot.shots : [];
  const shotCount = Number(campaign.shot_count || campaign.shotCount || shots.length || 0);
  const completedShots = Number(
    campaign.completed_shots !== undefined
      ? campaign.completed_shots
      : campaign.completedShots !== undefined
        ? campaign.completedShots
        : shots.filter(s => s && (s.has_clip || s.clip_ready || s.status === 'READY' || s.status === 'APPROVED')).length
  );
  const blockers = Array.isArray(snapshot?.blockers) ? snapshot.blockers : [];
  const needsApproval = rawStatus === 'PENDING_APPROVAL' || rawStatus === 'WAITING_APPROVAL' || rawStatus === 'READY_FOR_REVIEW' ||
    shots.some(s => s && String(s.status || '').toUpperCase().includes('PENDING_APPROVAL'));

  if (needsApproval || (shotCount > 0 && completedShots >= shotCount && !hasDelivery)) {
    return '待审核';
  }
  if (exitCode === 10 || rawStatus === 'WAITING_HUMAN' || blockers.some(b => String(b?.code || b || '').includes('WAITING_HUMAN'))) {
    return '待人工处理';
  }
  if (rawStatus === 'RUNNING' || rawStatus === 'IN_PROGRESS' || completedShots > 0) {
    return '制作中';
  }
  if (explicitDeliveryStatus && AD_STATUS_SET.has(explicitDeliveryStatus)) {
    return explicitDeliveryStatus;
  }
  return '待制作';
}

export function normalizeAdCampaign(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = String(src.campaign_id || src.campaignId || src.id || '').trim();
  const fps = Number(src.fps || 30) || 30;
  const expectedTotalFrames = Number(src.expected_total_frames ?? src.expectedTotalFrames ?? 0) || 0;
  const expectedDurationSec = Number(src.expected_duration_sec ?? src.expectedDurationSec ?? 0) || calcDurationSec(expectedTotalFrames, fps);
  const shotCount = Number(src.shot_count ?? src.shotCount ?? 0) || 0;
  const completedShots = Number(src.completed_shots ?? src.completedShots ?? 0) || 0;
  const exitRaw = src.exit_code ?? src.exitCode;
  const exitCode = exitRaw !== null && exitRaw !== undefined && exitRaw !== '' ? Number(exitRaw) : null;
  return {
    schemaVersion: 1,
    id,
    campaignId: id,
    campaign_id: id,
    title: String(src.title || id).trim(),
    regionCode: String(src.region_code || src.regionCode || '').trim(),
    region_code: String(src.region_code || src.regionCode || '').trim(),
    region: String(src.region || src.region_code || src.regionCode || '').trim(),
    templateId: String(src.template_id || src.templateId || '').trim(),
    template_id: String(src.template_id || src.templateId || '').trim(),
    templateName: String(src.template_name || src.templateName || '').trim(),
    template_name: String(src.template_name || src.templateName || '').trim(),
    variantCode: String(src.variant_code || src.variantCode || '').trim(),
    variant_code: String(src.variant_code || src.variantCode || '').trim(),
    tailMode: String(src.tail_mode || src.tailMode || 'custom').trim(),
    tail_mode: String(src.tail_mode || src.tailMode || 'custom').trim(),
    engine: String(src.engine || src.default_engine || 'hybrid').trim(),
    fps,
    expectedTotalFrames,
    expected_total_frames: expectedTotalFrames,
    expectedDurationSec,
    expected_duration_sec: expectedDurationSec,
    shotCount,
    shot_count: shotCount,
    completedShots,
    completed_shots: completedShots,
    qaSampleCount: calcQaSamples(shotCount),
    configFile: String(src.config_file || src.configFile || '').trim(),
    currentDeliveryVersion: src.current_delivery_version ?? src.currentDeliveryVersion ?? null,
    current_delivery_version: src.current_delivery_version ?? src.currentDeliveryVersion ?? null,
    status: String(src.status || 'PLANNED').trim(),
    exitCode,
    exit_code: exitCode,
    exitInfo: mapExitCode(exitCode),
    deliveryStatus: deriveCampaignStatus(src, src.localVariant),
    delivery_status: deriveCampaignStatus(src, src.localVariant),
    notes: String(src.notes || '').trim(),
    goal: String(src.goal || '').trim(),
    platform: String(src.platform || '').trim(),
    tags: Array.isArray(src.tags) ? src.tags.map(t => String(t).trim()).filter(Boolean) : [],
    updatedAt: src.updated_at || src.updatedAt || new Date().toISOString(),
    updated_at: src.updated_at || src.updatedAt || new Date().toISOString(),
  };
}

export function createAdCampaign(input = {}) {
  return normalizeAdCampaign(input);
}

export function normalizeAdVariant(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const campaignId = String(src.campaignId || src.campaign_id || '').trim();
  const variantId = String(src.id || src.variantId || ('var_' + Date.now().toString(36))).trim();
  const statusCandidate = String(src.deliveryStatus || src.status || '待制作').trim();
  return {
    schemaVersion: 1,
    id: variantId,
    campaignId,
    label: String(src.label || src.name || variantId).trim(),
    language: String(src.language || '').trim(),
    regionCode: String(src.regionCode || src.region_code || '').trim(),
    deliveryStatus: AD_STATUS_SET.has(statusCandidate) ? statusCandidate : '待制作',
    voiceStatus: String(src.voiceStatus || '待配音').trim(),
    subtitleStatus: String(src.subtitleStatus || '待制作').trim(),
    notes: String(src.notes || '').trim(),
    updatedAt: src.updatedAt || new Date().toISOString(),
  };
}

export function createAdVariant(input = {}) {
  return normalizeAdVariant(input);
}

export function normalizeAdDelivery(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const versionRaw = src.version ?? src.deliveryVersion ?? null;
  const version = versionRaw !== null && versionRaw !== undefined && versionRaw !== '' ? Number(versionRaw) : null;
  const statusCandidate = String(src.status || src.deliveryStatus || '母版已完成').trim();
  return {
    schemaVersion: 1,
    id: String(src.id || ('del_' + Date.now().toString(36))).trim(),
    campaignId: String(src.campaignId || src.campaign_id || '').trim(),
    variantId: String(src.variantId || '').trim(),
    version,
    status: AD_STATUS_SET.has(statusCandidate) ? statusCandidate : '母版已完成',
    masterPath: String(src.masterPath || src.master_path || '').trim(),
    finalPath: String(src.finalPath || src.final_path || '').trim(),
    durationSec: Number(src.durationSec ?? src.duration_sec ?? 0) || 0,
    totalFrames: Number(src.totalFrames ?? src.total_frames ?? 0) || 0,
    qaPassed: Boolean(src.qaPassed ?? src.qa_passed ?? false),
    acceptedBy: String(src.acceptedBy || '').trim(),
    acceptedAt: src.acceptedAt || null,
    createdAt: src.createdAt || src.created_at || new Date().toISOString(),
    notes: String(src.notes || '').trim(),
  };
}

export function createAdDelivery(input = {}) {
  return normalizeAdDelivery(input);
}
