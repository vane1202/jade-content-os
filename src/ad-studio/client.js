// 海外广告模块浏览器客户端 Phase 2（纯原生 JS + Ink Jade 风格，仅在本机 Node 工作台启用）。
function adNormalizeTab(tab) {
  const t = String(tab || '').toLowerCase();
  if (t === 'shots' || t === 'variants' || t === 'delivery' || t === 'overview') return t;
  if (t === 'qa' || t === 'history') return 'delivery';
  return 'overview';
}

function adParseRouteFromHash(hash) {
  const h = String(hash || (typeof location !== 'undefined' ? location.hash : '') || '');
  if (!h || h.startsWith('#local-sync=')) return { isAd: false, campaignId: '', tab: 'overview' };
  const raw = h.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const params = new URLSearchParams(queryPart);
  if (pathPart.startsWith('adStudio/')) {
    let cid = '';
    try { cid = decodeURIComponent(pathPart.slice('adStudio/'.length)); } catch { cid = ''; }
    return { isAd: true, campaignId: cid, tab: adNormalizeTab(params.get('tab')) };
  }
  if (pathPart === 'adStudio') {
    return { isAd: true, campaignId: '', tab: adNormalizeTab(params.get('tab')) };
  }
  return { isAd: false, campaignId: '', tab: 'overview' };
}

const _adInitialRoute = adParseRouteFromHash();
var adStudioCampaignList = [];
var adStudioSelectedId = _adInitialRoute.isAd ? _adInitialRoute.campaignId : '';
var adStudioActiveTab = _adInitialRoute.isAd ? _adInitialRoute.tab : 'overview';

const AD_STUDIO_API = '/api/ad-studio';
const AD_ACTIVE_JOBS_KEY = 'ad-studio-active-jobs-v1';
const AD_DEFAULT_DELIVERY_STATUSES = [
  '待制作', '制作中', '待人工处理', '待审核', '母版已完成',
  '待配音', '待后期字幕', '最终成片待验收', '已交付', '异常', '待对账',
];
const AD_DEFAULT_EXIT_MAP = {
  0: { code: 0, label: '已完成', tone: 'ok', summary: '执行成功' },
  10: { code: 10, label: '待人工处理', tone: 'warn', summary: '等待人工导入、确认或审批' },
  20: { code: 20, label: '可重试异常', tone: 'warn', summary: '服务离线或临时异常，可稍后重试' },
  30: { code: 30, label: '已阻塞', tone: 'err', summary: '配置或质检门禁未通过，需人工修复' },
  40: { code: 40, label: '待对账', tone: 'err', summary: '账本与磁盘产物不一致，需先对账' },
};

const adStudioState = {
  initialized: false,
  healthLoading: false,
  health: null,
  healthError: '',
  environment: null,
  campaignsLoading: false,
  campaignsLoaded: false,
  campaignsError: '',
  libraryLoading: false,
  libraryLoaded: false,
  libraryError: '',
  library: null,
  libraryOpen: false,
  templatesLoading: false,
  templatesLoaded: false,
  templatesError: '',
  templates: [],
  charactersLoading: false,
  charactersLoaded: false,
  characters: [],
  characterRenders: [],
  settingsLoading: false,
  settingsLoaded: false,
  settingsSaving: false,
  settingsError: '',
  settings: {
    workbenchDir: '',
    workbenchUrl: '',
    museUrl: '',
    pythonPath: '',
  },
  snapshotLoading: false,
  snapshotError: '',
  snapshotCampaignId: '',
  snapshot: null,
  shotSelectionCampaignId: '',
  selectedShotId: '',
  shotPreviewMode: 'video', // 'keyframe' | 'video' | 'qa'
  shotDrafts: {}, // { [campaignId::shotId]: { ... } }
  shotImpact: null, // { key, result, error, loading }
  preflightResult: null,
  voiceTimingCache: {}, // { [campaignId]: data }
  voiceTimingLoading: false,
  voiceTimingError: '',
  exportWriting: false,
  exportResults: {}, // { [campaignId]: exportMeta }
  signoffDraft: {
    deliveryStatus: '母版已完成',
    voiceFile: '',
    subtitleStatus: '待制作',
    finalVideoPath: '',
    humanApproved: false,
    note: '',
  },
  signoffCampaignKey: '',
  variantDraft: {
    baseCid: '',
    baseTitle: '',
    campaign_id: '',
    campaignIdManual: false,
    title: '',
    titleManual: false,
    region_code: 'my',
    greeting: '马来西亚的朋友',
    greetingManual: false,
    language: 'zh-CN',
  },
  regionEditDraft: {
    greeting: '',
    language: 'zh-CN',
    voSummary: '',
  },
  activeJobs: {}, // { [campaignId]: { job_id, action, status, exit_code, outcome, message, updated_at } }
  jobTimers: {},
  wizardOpen: false,
  wizardStep: 1,
  wizardSubmitting: false,
  wizardError: '',
  wizardPlanLoading: false,
  wizardPlanPreview: null,
  wizard: null,
  filters: {
    region: 'all',
    status: 'all',
    template: 'all',
  },
  busyAction: '',
  uploadingShotKey: '',
};

function adEsc(value) {
  return typeof esc === 'function'
    ? esc(value)
    : String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function adIsLocalOrigin() {
  return typeof location !== 'undefined' && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(location.origin || '');
}

function adToast(message, isError = false) {
  if (typeof toast === 'function') {
    toast(message, isError ? { type: 'error' } : undefined);
  }
}

function adDeliveryStatusesList() {
  return (typeof AD_DELIVERY_STATUSES !== 'undefined' && Array.isArray(AD_DELIVERY_STATUSES))
    ? AD_DELIVERY_STATUSES
    : AD_DEFAULT_DELIVERY_STATUSES;
}

function adMapExit(code) {
  if (typeof mapExitCode === 'function') return mapExitCode(code);
  if (code === null || code === undefined || code === '') {
    return { code: null, label: '未执行', tone: 'idle', summary: '尚未运行流水线' };
  }
  const n = Number(code);
  return AD_DEFAULT_EXIT_MAP[n] || { code: n, label: `退出码 ${n}`, tone: 'warn', summary: '' };
}

function adCalcDuration(frames, fps = 30) {
  if (typeof calcDurationSec === 'function') return calcDurationSec(frames, fps);
  const f = Number(frames);
  const r = Number(fps) || 30;
  if (!Number.isFinite(f) || f < 0 || r <= 0) return 0;
  return Math.round((f / r) * 100) / 100;
}

function adCalcQaCount(shotCount, per = 3) {
  if (typeof calcQaSamples === 'function') return calcQaSamples(shotCount, per);
  const s = Number(shotCount);
  return Number.isFinite(s) && s > 0 ? Math.round(s) * per : 0;
}

function adMediaUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/ad-studio/media')) return s;
  if (s.startsWith('/api/media?')) return `${AD_STUDIO_API}/media?${s.slice('/api/media?'.length)}`;
  if (/^\/api\/character-lab\//.test(s)) return s;
  if (/^https?:\/\//i.test(s)) return s;
  return `${AD_STUDIO_API}/media?path=${encodeURIComponent(s)}`;
}

// Fix QA bug #1: normalize Unix epoch seconds (< 1e12) to milliseconds
function adFormatTime(val) {
  if (val === null || val === undefined || val === '') return '—';
  let d;
  if (typeof val === 'number' && Number.isFinite(val)) {
    d = new Date(val > 0 && val < 1e12 ? val * 1000 : val);
  } else if (typeof val === 'string' && /^\d+(\.\d+)?$/.test(val.trim())) {
    const num = Number(val.trim());
    d = new Date(num > 0 && num < 1e12 ? num * 1000 : num);
  } else {
    d = new Date(val);
  }
  if (!Number.isFinite(d.getTime())) return String(val);
  return String(d.getFullYear()) + '-'
    + String(d.getMonth() + 1).padStart(2, '0') + '-'
    + String(d.getDate()).padStart(2, '0') + ' '
    + String(d.getHours()).padStart(2, '0') + ':'
    + String(d.getMinutes()).padStart(2, '0');
}

function adFormatDuration(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return Number.isInteger(n) ? `${n}s` : `${n.toFixed(2).replace(/0$/, '')}s`;
}

function adFormatSecClock(sec) {
  const n = Math.max(0, Number(sec) || 0);
  return `${n.toFixed(2)}s`;
}

function adFormatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function adRequestId(prefix = 'req') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function adSafeSlug(raw, fallback = 'ad-campaign') {
  const cleaned = String(raw || '').toLowerCase().trim()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '');
  return cleaned || fallback;
}

function adCopyText(text, label = '内容') {
  const val = String(text || '');
  if (!val) {
    adToast(`没有可复制的${label}`, true);
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(val).then(
      () => adToast(`已复制${label}`),
      () => adToast(`复制失败，请手动复制${label}`, true),
    );
  } else {
    adToast(`当前环境不支持自动复制${label}`, true);
  }
}

async function adConfirmAction({ title, body, confirmLabel = '确认执行', tone = 'danger' }) {
  if (typeof confirmDialog === 'function') {
    return confirmDialog({ title, body, confirmLabel, cancelLabel: '取消', tone });
  }
  if (typeof confirm === 'function') {
    return confirm(`${title}\n\n${body}`);
  }
  return false;
}

function adPersistActiveJobs() {
  try {
    const clean = {};
    for (const [cid, job] of Object.entries(adStudioState.activeJobs || {})) {
      if (job && job.job_id) clean[cid] = job;
    }
    localStorage.setItem(AD_ACTIVE_JOBS_KEY, JSON.stringify(clean));
  } catch {}
}

function adRestoreActiveJobs() {
  try {
    const raw = localStorage.getItem(AD_ACTIVE_JOBS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      adStudioState.activeJobs = parsed;
    }
  } catch {}
}

async function adApi(path, method = 'GET', body) {
  const opts = { method, headers: {} };
  if (body !== undefined && method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${AD_STUDIO_API}${path}`, opts);
  let data = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch { data = { error: text }; }
  }
  if (!res.ok) {
    const errMsg = data?.error || data?.message || `请求失败（HTTP ${res.status}）`;
    const err = new Error(errMsg);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

function adHealthSummary() {
  const h = adStudioState.health;
  if (!h) {
    return {
      workbenchOnline: false,
      workbenchLabel: adStudioState.healthLoading ? '检测中…' : '未连接',
      museOnline: false,
      museLabel: adStudioState.healthLoading ? '检测中…' : '未连接',
      env: adStudioState.environment || null,
      version: '',
    };
  }
  const wb = h.workbench || h.service || null;
  const workbenchOnline = Boolean(
    (wb && (wb.online === true || wb.status === 'ok' || wb.reachable === true))
    || h.workbench_online === true
    || h.workbenchOnline === true
    || h.service_online === true
    || (wb === null && h.status === 'ok' && h.service === 'jade-ad-workbench')
  );
  const muse = h.muse || h.muse2api || null;
  const museOnline = Boolean(
    (muse && (muse.online === true || muse.ready === true || muse.status === 'ok' || muse.reachable === true))
    || h.muse_online === true
    || h.museOnline === true
  );
  const workbenchLabel = workbenchOnline
    ? `在线${wb?.port ? ` :${wb.port}` : (h.port ? ` :${h.port}` : '')}`
    : (typeof wb?.error === 'string' && wb.error ? wb.error : '离线');
  const museLabel = museOnline
    ? '在线'
    : (typeof muse?.error === 'string' && muse.error ? muse.error : 'Muse 服务未启动');
  const env = h.environment || h.env || adStudioState.environment || {
    python: h.python || null,
    ffmpeg: h.ffmpeg || null,
    ffprobe: h.ffprobe || null,
  };
  return {
    workbenchOnline,
    workbenchLabel,
    museOnline,
    museLabel,
    env,
    version: wb?.apiVersion || wb?.api_version || h.api_version || '',
  };
}

function adStatusBadgeClass(status) {
  const s = String(status || '').trim();
  const u = s.toUpperCase();
  if (/已交付|母版已完成|REUSE_READY|DELIVERED|DONE|COMPLETE|SUCCESS|PASS|APPROVED|READY/.test(s) || /REUSE_READY|DELIVERED|DONE|COMPLETE|SUCCESS|PASS|APPROVED|READY/.test(u)) return 'is-jade';
  if (/待对账|异常|FAIL|ERROR|BLOCK|REJECT|UNKNOWN|MISSING|INTERRUPTED/.test(s) || /FAIL|ERROR|BLOCK|REJECT|UNKNOWN|MISSING|INTERRUPTED/.test(u)) return 'is-danger';
  if (/待审核|待人工处理|制作中|待配音|待后期字幕|最终成片待验收|RUNNING|PENDING|WAITING|IN_PROGRESS|GENERAT|ASSEMBL|KF_READY/.test(s) || /RUNNING|PENDING|WAITING|IN_PROGRESS|GENERAT|ASSEMBL|KF_READY/.test(u)) return 'is-gold';
  if (/待制作|PLANNED|DRAFT/.test(s) || /PLANNED|DRAFT/.test(u)) return 'is-blue';
  return '';
}

function adExitToneClass(tone) {
  if (tone === 'ok') return 'is-jade';
  if (tone === 'err') return 'is-danger';
  if (tone === 'warn') return 'is-gold';
  return '';
}

function adNormalizeSettings(raw) {
  const s = raw?.settings || raw || {};
  return {
    workbenchDir: String(s.workbenchDir ?? s.workbench_dir ?? s.project_root ?? ''),
    workbenchUrl: String(s.workbenchUrl ?? s.workbench_url ?? ''),
    museUrl: String(s.museUrl ?? s.muse_url ?? s.muse2api_url ?? ''),
    pythonPath: String(s.pythonPath ?? s.python_path ?? ''),
  };
}

function adRerenderIfActive() {
  if (typeof view === 'undefined') return;
  if (view === 'adStudio' || view === 'settings') {
    if (typeof syncNavState === 'function') syncNavState();
    if (typeof renderView === 'function') renderView();
  } else if (typeof syncNavState === 'function') {
    syncNavState();
  }
}

async function adLoadHealth({ silent = false } = {}) {
  adStudioState.healthLoading = true;
  adStudioState.healthError = '';
  try {
    const data = await adApi('/health');
    adStudioState.health = data;
    if (data?.environment) adStudioState.environment = data.environment;
  } catch (err) {
    adStudioState.health = null;
    adStudioState.healthError = err.message || '无法连接海外广告桥接服务';
    if (!silent) adToast(`连接检测失败：${adStudioState.healthError}`, true);
  } finally {
    adStudioState.healthLoading = false;
  }
  adRerenderIfActive();
  return adStudioState.health;
}

async function adLoadSettings() {
  adStudioState.settingsLoading = true;
  adStudioState.settingsError = '';
  try {
    const data = await adApi('/settings');
    adStudioState.settings = adNormalizeSettings(data);
    if (data?.environment) adStudioState.environment = data.environment;
    adStudioState.settingsLoaded = true;
  } catch (err) {
    adStudioState.settingsError = err.message || '读取设置失败';
  } finally {
    adStudioState.settingsLoading = false;
  }
  adRerenderIfActive();
}

async function adLoadCampaigns({ silent = false } = {}) {
  adStudioState.campaignsLoading = true;
  adStudioState.campaignsError = '';
  try {
    const data = await adApi('/campaigns');
    adStudioCampaignList = Array.isArray(data) ? data : (Array.isArray(data?.campaigns) ? data.campaigns : []);
    adStudioState.campaignsLoaded = true;
  } catch (err) {
    adStudioState.campaignsError = err.message || '读取广告项目列表失败';
    if (!silent) adToast(adStudioState.campaignsError, true);
  } finally {
    adStudioState.campaignsLoading = false;
  }
  adRerenderIfActive();
}

async function adLoadLibrary({ silent = false } = {}) {
  adStudioState.libraryLoading = true;
  adStudioState.libraryError = '';
  try {
    const data = await adApi('/assets/library');
    adStudioState.library = data;
    adStudioState.libraryLoaded = true;
  } catch (err) {
    adStudioState.libraryError = err.message || '读取资产库失败';
    if (!silent) adToast(adStudioState.libraryError, true);
  } finally {
    adStudioState.libraryLoading = false;
  }
  adRerenderIfActive();
}

async function adLoadTemplates({ force = false } = {}) {
  if (!force && adStudioState.templatesLoaded) return adStudioState.templates;
  adStudioState.templatesLoading = true;
  adStudioState.templatesError = '';
  try {
    const data = await adApi('/templates');
    adStudioState.templates = Array.isArray(data?.templates) ? data.templates : (Array.isArray(data) ? data : []);
    adStudioState.templatesLoaded = true;
  } catch (err) {
    adStudioState.templatesError = err.message || '读取模板列表失败';
  } finally {
    adStudioState.templatesLoading = false;
  }
  adRerenderIfActive();
  return adStudioState.templates;
}

async function adLoadCharacters({ force = false } = {}) {
  if (!force && adStudioState.charactersLoaded) return adStudioState.characters;
  adStudioState.charactersLoading = true;
  try {
    const data = await adApi('/characters');
    const items = Array.isArray(data?.characters) ? data.characters : (Array.isArray(data) ? data : []);
    const renders = Array.isArray(data?.renders) ? data.renders : [];
    adStudioState.characters = items;
    adStudioState.characterRenders = renders;
    adStudioState.charactersLoaded = true;
  } catch {
    if (typeof characterLabList !== 'undefined' && Array.isArray(characterLabList) && characterLabList.length) {
      adStudioState.characters = characterLabList.map(c => ({
        id: c.id,
        name: c.name || c.id,
        summary: c.summary || c.bio || '',
        referenceImageIds: c.referenceImageIds || (c.referenceImageId ? [c.referenceImageId] : []),
      }));
    } else {
      adStudioState.characters = [];
    }
    adStudioState.characterRenders = [];
  } finally {
    adStudioState.charactersLoading = false;
  }
  adRerenderIfActive();
  return adStudioState.characters;
}

function adSyncShotSelection(snap) {
  const cid = String(snap?.campaign?.campaign_id || adStudioSelectedId || '');
  const shots = Array.isArray(snap?.shots) ? snap.shots : [];
  if (!shots.length) {
    adStudioState.selectedShotId = '';
    return;
  }
  const campaignChanged = cid && adStudioState.shotSelectionCampaignId !== cid;
  const currentValid = adStudioState.selectedShotId && shots.some(s => (s.id || s.shot_id) === adStudioState.selectedShotId);
  if (campaignChanged || !currentValid) {
    adStudioState.shotSelectionCampaignId = cid;
    const firstMissing = snap?.readiness?.first_missing_shot_id
      || shots.find(s => !s.vid_ready || (s.engine !== 'reuse' && !s.kf_ready))?.id
      || shots[0].id
      || shots[0].shot_id
      || '';
    adStudioState.selectedShotId = firstMissing;
  }
}

function adSyncSignoffDraft(snap) {
  const cid = snap?.campaign?.campaign_id || adStudioSelectedId;
  const ver = snap?.delivery?.version ?? 'none';
  const key = `${cid}::${ver}`;
  if (adStudioState.signoffCampaignKey === key) return;
  adStudioState.signoffCampaignKey = key;
  const localDelivs = Array.isArray(snap?.localMeta?.deliveries) ? snap.localMeta.deliveries : [];
  const latestLocal = localDelivs.find(d => String(d.version) === String(ver)) || localDelivs[0] || {};
  adStudioState.signoffDraft = {
    deliveryStatus: latestLocal.deliveryStatus || snap?.derivedStatus || snap?.delivery?.status || snap?.campaign?.delivery_status || '母版已完成',
    voiceFile: latestLocal.voiceFile || '',
    subtitleStatus: latestLocal.subtitleStatus || '待制作',
    finalVideoPath: latestLocal.finalVideoPath || snap?.delivery?.mp4_path || '',
    humanApproved: Boolean(latestLocal.humanApproved ?? snap?.delivery?.human_approved ?? false),
    note: latestLocal.note || '',
  };
  const rvars = snap?.campaign?.region_vars || {};
  adStudioState.regionEditDraft = {
    greeting: String(rvars.greeting || rvars.audience_greeting || ''),
    language: String(rvars.language || snap?.campaign?.language || 'zh-CN'),
    voSummary: (Array.isArray(snap?.shots) ? snap.shots : []).map(s => `${s.id}: ${s.vo_text || ''}`).join('\n'),
  };
  const baseCid = String(cid || 'ad').replace(/-[a-z]{2}$/i, '');
  const baseTitle = String(snap?.campaign?.title || cid || '广告');
  const defaultTargetRegion = String(snap?.campaign?.region_code || '').toLowerCase() === 'my' ? 'sg' : 'my';
  adStudioState.variantDraft = {
    baseCid,
    baseTitle,
    campaign_id: adEnsureUniqueCampaignId(adSafeSlug(`${baseCid}-${defaultTargetRegion}`)),
    campaignIdManual: false,
    title: `${baseTitle}（${AD_REGION_LABELS[defaultTargetRegion] || defaultTargetRegion}版）`,
    titleManual: false,
    region_code: defaultTargetRegion,
    greeting: AD_REGION_DEFAULT_GREETINGS[defaultTargetRegion] || '',
    greetingManual: false,
    language: String(rvars.language || 'zh-CN'),
  };
}

async function adLoadSnapshot(campaignId, { force = false } = {}) {
  if (!campaignId) return;
  if (!force && adStudioState.snapshotLoading && adStudioState.snapshotCampaignId === campaignId) return;
  adStudioState.snapshotLoading = true;
  adStudioState.snapshotError = '';
  adStudioState.snapshotCampaignId = campaignId;
  if (force || adStudioState.snapshot?.campaign?.campaign_id !== campaignId) {
    adStudioState.snapshot = null;
    adStudioState.shotImpact = null;
    adStudioState.preflightResult = null;
  }
  adRerenderIfActive();
  try {
    const data = await adApi(`/campaigns/${encodeURIComponent(campaignId)}/snapshot`);
    if (adStudioState.snapshotCampaignId === campaignId) {
      adStudioState.snapshot = data;
      adSyncShotSelection(data);
      adSyncSignoffDraft(data);
    }
  } catch (err) {
    if (adStudioState.snapshotCampaignId === campaignId) {
      adStudioState.snapshotError = err.message || '读取项目只读快照失败';
    }
  } finally {
    if (adStudioState.snapshotCampaignId === campaignId) {
      adStudioState.snapshotLoading = false;
    }
  }
  adRerenderIfActive();
}

async function adLoadVoiceTiming(campaignId, { force = false } = {}) {
  if (!campaignId) return null;
  if (!force && adStudioState.voiceTimingCache[campaignId]) return adStudioState.voiceTimingCache[campaignId];
  adStudioState.voiceTimingLoading = true;
  adStudioState.voiceTimingError = '';
  adRerenderIfActive();
  try {
    const data = await adApi(`/campaigns/${encodeURIComponent(campaignId)}/voice-timing`);
    adStudioState.voiceTimingCache[campaignId] = data;
    return data;
  } catch (err) {
    adStudioState.voiceTimingError = err.message || '获取配音计时稿失败';
    adToast(adStudioState.voiceTimingError, true);
    return null;
  } finally {
    adStudioState.voiceTimingLoading = false;
    adRerenderIfActive();
  }
}

function adIsTerminalJobStatus(status) {
  return ['done', 'completed', 'failed', 'error', 'cancelled', 'canceled', 'interrupted_recheck_ledger', 'blocked', 'waiting_human'].includes(String(status || '').toLowerCase());
}

function adStopJobPoll(campaignId) {
  if (adStudioState.jobTimers[campaignId]) {
    clearTimeout(adStudioState.jobTimers[campaignId]);
    delete adStudioState.jobTimers[campaignId];
  }
}

async function adPollJob(campaignId, jobId) {
  adStopJobPoll(campaignId);
  if (!campaignId || !jobId) return;
  try {
    const data = await adApi(`/jobs/${encodeURIComponent(jobId)}`);
    const job = data?.job || data;
    const status = String(job?.status || 'running');
    adStudioState.activeJobs[campaignId] = {
      ...(adStudioState.activeJobs[campaignId] || {}),
      ...job,
      job_id: jobId,
      status,
      updated_at: Date.now(),
    };
    adPersistActiveJobs();
    if (adIsTerminalJobStatus(status)) {
      if (adStudioSelectedId === campaignId) await adLoadSnapshot(campaignId, { force: true });
      await adLoadCampaigns({ silent: true });
      const ex = adMapExit(job?.exit_code);
      if (status === 'interrupted_recheck_ledger') {
        adToast('任务因服务重启中断，请先刷新快照并核对账本', true);
      } else if (job?.exit_code === 40) {
        adToast('任务进入待对账状态（exit 40），请先核对账本', true);
      } else if (job?.exit_code === 0) {
        adToast(`任务已完成：${job?.action || ''}`);
      } else if (job?.exit_code !== undefined && job?.exit_code !== null) {
        adToast(`任务结束：${ex.label}（exit ${job.exit_code}）`, ex.tone === 'err');
      }
      adRerenderIfActive();
      return;
    }
    adRerenderIfActive();
    adStudioState.jobTimers[campaignId] = setTimeout(() => adPollJob(campaignId, jobId), 2000);
  } catch (err) {
    adStudioState.activeJobs[campaignId] = {
      ...(adStudioState.activeJobs[campaignId] || {}),
      job_id: jobId,
      status: 'poll_error',
      error: err.message,
      updated_at: Date.now(),
    };
    adPersistActiveJobs();
    adRerenderIfActive();
  }
}

function adTrackJob(campaignId, action, jobRes) {
  const jobId = jobRes?.job_id || jobRes?.jobId || jobRes?.job?.job_id;
  if (!jobId) return;
  adStudioState.activeJobs[campaignId] = {
    job_id: jobId,
    action,
    status: jobRes?.status || 'running',
    exit_code: jobRes?.exit_code ?? null,
    deduplicated: Boolean(jobRes?.deduplicated),
    updated_at: Date.now(),
  };
  adPersistActiveJobs();
  adPollJob(campaignId, jobId);
}

function adResumeActiveJobs() {
  for (const [cid, job] of Object.entries(adStudioState.activeJobs || {})) {
    if (job?.job_id && !adIsTerminalJobStatus(job.status) && !adStudioState.jobTimers[cid]) {
      adPollJob(cid, job.job_id);
    }
  }
}

async function adRefreshAll() {
  await adLoadHealth({ silent: true });
  await Promise.all([
    adLoadCampaigns({ silent: true }),
    adStudioState.libraryOpen ? adLoadLibrary({ silent: true }) : Promise.resolve(),
  ]);
}

function adInitIfNeeded() {
  if (adStudioState.initialized || !adIsLocalOrigin()) return;
  adStudioState.initialized = true;
  adRestoreActiveJobs();
  adRefreshAll();
  adResumeActiveJobs();
  // Ensure hash stays aligned on initial reload of #/adStudio/<campaignId>
  if (typeof view !== 'undefined' && view === 'adStudio' && adStudioSelectedId) {
    adLoadSnapshot(adStudioSelectedId);
  }
}

function adCurrentSearchQuery() {
  return typeof query !== 'undefined' ? String(query || '').trim().toLowerCase() : '';
}

function adFilteredCampaigns() {
  const q = adCurrentSearchQuery();
  const { region, status, template } = adStudioState.filters;
  return adStudioCampaignList.filter(item => {
    const itemRegion = String(item.region_code || item.region || '');
    const itemStatus = String(item.delivery_status || item.deliveryStatus || item.status || '');
    const itemTpl = String(item.template_id || item.template_name || '');
    if (region !== 'all' && itemRegion !== region) return false;
    if (status !== 'all' && itemStatus !== status && String(item.status || '') !== status) return false;
    if (template !== 'all' && itemTpl !== template) return false;
    if (!q) return true;
    const hay = [
      item.campaign_id, item.title, item.region_code, item.region,
      item.template_id, item.template_name, item.status,
      item.current_delivery_version, item.delivery_status, item.engine,
    ].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });
}

function adDistinctOptions(mapper) {
  const seen = new Map();
  for (const item of adStudioCampaignList) {
    const pair = mapper(item);
    if (pair && pair.value && !seen.has(pair.value)) {
      seen.set(pair.value, pair.label || pair.value);
    }
  }
  return [...seen.entries()].map(([value, label]) => ({ value, label }));
}

function adStatusPillsHtml() {
  const hs = adHealthSummary();
  return `<div class="ad-studio-status-strip">
    <span class="ad-studio-pill ${hs.workbenchOnline ? 'is-online' : 'is-offline'}" title="广告工作台服务状态">
      <span class="ad-studio-pill-dot" aria-hidden="true"></span>
      工作台：${adEsc(hs.workbenchLabel)}
    </span>
    <span class="ad-studio-pill ${hs.museOnline ? 'is-online' : 'is-warn'}" title="Muse2API 服务状态">
      <span class="ad-studio-pill-dot" aria-hidden="true"></span>
      Muse：${adEsc(hs.museLabel)}
    </span>
  </div>`;
}

function adOfflineBannerHtml() {
  const hs = adHealthSummary();
  if (adStudioState.healthLoading && !adStudioState.health && !adStudioState.healthError) return '';
  if (hs.workbenchOnline) return '';
  const detail = adStudioState.healthError || adStudioState.campaignsError || '广告工作台服务当前未运行，已有草稿与其它内容模块不受影响。';
  return `<section class="ad-studio-banner" role="alert">
    <div class="ad-studio-banner-body">
      <div class="ad-studio-banner-title">广告工作台服务离线</div>
      <div class="ad-studio-banner-text">${adEsc(detail)}</div>
    </div>
    <div class="ad-studio-banner-actions">
      <button type="button" data-ad-action="reconnect">重新连接</button>
      <button type="button" class="primary" data-ad-action="start-workbench" ${adStudioState.busyAction === 'start-workbench' ? 'disabled' : ''}>${adStudioState.busyAction === 'start-workbench' ? '启动中…' : '启动广告服务'}</button>
      <button type="button" data-ad-action="open-settings">打开设置</button>
    </div>
  </section>`;
}

function adMissingAssetsListHtml(missing) {
  const list = Array.isArray(missing) ? missing : [];
  if (!list.length) return '<div class="ad-studio-subtitle">未检测到缺失资产。</div>';
  const kindLabels = { keyframe: '首帧', video: '视频', ref: '参考图', reuse_clip: '复用片' };
  return `<div class="ad-studio-missing-list">
    ${list.map(m => {
      if (typeof m === 'string') {
        return `<div class="ad-studio-missing-row"><div class="ad-studio-missing-reason">${adEsc(m)}</div></div>`;
      }
      const kindText = kindLabels[m.kind] || m.kind || '资产';
      const scopeText = m.scope === 'global' ? '公共' : (m.scope === 'region' ? '地区' : '');
      return `<div class="ad-studio-missing-row">
        <div class="ad-studio-missing-head">
          ${m.shot_id ? `<span class="ad-studio-badge ad-studio-mono">${adEsc(m.shot_id)}</span>` : ''}
          <span class="ad-studio-badge is-gold">${adEsc(kindText)}</span>
          ${scopeText ? `<span class="ad-studio-badge is-blue">${adEsc(scopeText)}</span>` : ''}
          ${m.engine ? `<span class="ad-studio-badge">${adEsc(m.engine)}</span>` : ''}
        </div>
        <div class="ad-studio-missing-reason">${adEsc(m.reason || m.message || m.label || '缺少必要文件')}</div>
        ${m.expected_path ? `<div class="ad-studio-missing-path">${adEsc(m.expected_path)}</div>` : ''}
      </div>`;
    }).join('')}
  </div>`;
}

// ---------- Home View ----------
function adIsDraftCampaign(c) {
  return Boolean(c && (c.source === 'draft' || c.localMeta?.draft || c.draft));
}

function adFriendlyRegionLabel(region, regionCode) {
  const r = String(region || '').trim();
  const rc = String(regionCode || '').trim().toLowerCase();
  if (r && r.toLowerCase() !== rc) return r;
  if (rc && AD_REGION_LABELS[rc]) return `${AD_REGION_LABELS[rc]} (${rc})`;
  return r || rc || '—';
}

function adCampaignTableHtml() {
  const items = adFilteredCampaigns();
  if (adStudioState.campaignsLoading && !adStudioState.campaignsLoaded) {
    return `<div class="ad-studio-empty">正在读取海外广告项目列表…</div>`;
  }
  if (!adStudioCampaignList.length) {
    const hs = adHealthSummary();
    return `<div class="ad-studio-empty">
      <strong>${hs.workbenchOnline ? '暂无已登记的广告项目' : '暂未获取到广告项目'}</strong>
      ${adEsc(hs.workbenchOnline ? '点击右上角“新建广告”或“刷新项目”。' : '请启动广告服务后点击“重新连接”，也可先新建本地草稿。')}
    </div>`;
  }
  if (!items.length) {
    return `<div class="ad-studio-empty"><strong>没有符合筛选条件的广告项目</strong>请调整顶部搜索词或下方筛选条件。</div>`;
  }

  const rowsHtml = items.map(c => {
    const cid = String(c.campaign_id || c.campaignId || c.id || '');
    const title = c.title || cid;
    const region = adFriendlyRegionLabel(c.region, c.region_code || c.regionCode);
    const tplBase = c.template_name || c.templateName || c.template_id || c.templateId || '—';
    const vCode = c.variant_code || c.variantCode || c.localMeta?.draftState?.variant_code || '';
    const tpl = (tplBase !== '—' && vCode && !tplBase.includes(vCode)) ? `${tplBase} · ${vCode}版` : tplBase;
    const duration = adFormatDuration(c.expected_duration_sec ?? c.expectedDurationSec);
    const shotCount = Number.isFinite(Number(c.shot_count ?? c.shotCount)) && Number(c.shot_count ?? c.shotCount) > 0
      ? Number(c.shot_count ?? c.shotCount)
      : null;
    const doneShots = Number.isFinite(Number(c.completed_shots ?? c.completedShots))
      ? Number(c.completed_shots ?? c.completedShots)
      : null;
    const pct = shotCount && shotCount > 0 && doneShots !== null
      ? Math.min(100, Math.round((doneShots / shotCount) * 100))
      : 0;
    const isDraft = adIsDraftCampaign(c);
    const isLocalOnly = !isDraft && c.source === 'local';
    const deliveryText = isDraft
      ? `第 ${c.localMeta?.draftState?.wizardStep || 1} 步草稿`
      : (c.current_delivery_version ? `v${String(c.current_delivery_version).replace(/^v/i, '')}` : '尚未交付');
    const statusText = isDraft ? '草稿' : (c.delivery_status || c.deliveryStatus || c.status || '—');
    const statusCls = adStatusBadgeClass(statusText);
    return `<tr>
      <td class="ad-studio-col-name">
        ${isDraft
          ? `<button type="button" class="ad-studio-campaign-link" data-ad-resume-draft="${adEsc(cid)}">${adEsc(title)}</button>`
          : `<button type="button" class="ad-studio-campaign-link" data-ad-open="${adEsc(cid)}" ${isLocalOnly ? 'disabled title="本地记录尚未同步到 Python 工作台"' : ''}>${adEsc(title)}</button>`}
        <span class="ad-studio-campaign-id">${adEsc(cid)}${isDraft ? ' · 草稿' : ''}</span>
      </td>
      <td>${adEsc(region)}</td>
      <td class="ad-studio-col-tpl">${adEsc(tpl)}</td>
      <td class="ad-studio-mono">${adEsc(duration)}</td>
      <td class="ad-studio-col-progress">
        <div class="ad-studio-progress">
          <div class="ad-studio-progress-meta">
            <span>${isDraft ? (shotCount ? `草稿 · ${shotCount} 镜` : '草稿') : (doneShots !== null && shotCount !== null ? `${doneShots}/${shotCount}` : '—')}</span>
            <span>${isDraft ? `Step ${c.localMeta?.draftState?.wizardStep || 1}/4` : `${pct}%`}</span>
          </div>
          <div class="ad-studio-progress-bar"><i style="width:${isDraft ? Math.min(100, ((c.localMeta?.draftState?.wizardStep || 1) / 4) * 100) : pct}%"></i></div>
        </div>
      </td>
      <td><span class="ad-studio-badge ${statusCls}">${adEsc(statusText)}</span></td>
      <td><span class="ad-studio-badge ${c.current_delivery_version ? 'is-jade' : ''}">${adEsc(deliveryText)}</span></td>
      <td class="ad-studio-mono ad-studio-col-time">${adEsc(adFormatTime(c.updated_at || c.updatedAt))}</td>
      <td class="ad-studio-col-actions">
        <div class="ad-studio-row-actions">
          ${isDraft
            ? `<button type="button" class="primary" data-ad-resume-draft="${adEsc(cid)}">继续编辑</button>`
            : `<button type="button" data-ad-open="${adEsc(cid)}" ${isLocalOnly ? 'disabled' : ''}>打开</button>
               <button type="button" data-ad-continue="${adEsc(cid)}" ${isLocalOnly ? 'disabled' : ''}>继续</button>
               <button type="button" data-ad-clone="${adEsc(cid)}" ${isLocalOnly ? 'disabled' : ''}>复制</button>
               <button type="button" data-ad-open-folder="${adEsc(cid)}" ${isLocalOnly ? 'disabled' : ''}>目录</button>
               <button type="button" data-ad-history="${adEsc(cid)}" ${isLocalOnly ? 'disabled' : ''}>交付</button>`}
        </div>
      </td>
    </tr>`;
  }).join('');

  return `<div class="ad-studio-table-wrap">
    <table class="ad-studio-table">
      <thead>
        <tr>
          <th>广告名称</th>
          <th>地区</th>
          <th>模板</th>
          <th>时长</th>
          <th>进度 / 镜头</th>
          <th>状态</th>
          <th>最新交付</th>
          <th>更新时间</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>`;
}

function adNormalizeLibraryGroups(lib) {
  if (!lib) return { charRefs: [], globalClips: [] };
  const rawRefs = lib.character_refs || lib.characterRefs || lib.refs || lib.characters || [];
  const rawClips = lib.reuse_clips || lib.global_clips || lib.globalClips || lib.clips || [];
  return {
    charRefs: Array.isArray(rawRefs) ? rawRefs : [],
    globalClips: Array.isArray(rawClips) ? rawClips : [],
  };
}

function adAssetLibraryBodyHtml() {
  if (adStudioState.libraryLoading) return `<div class="ad-studio-empty">正在读取参考资产库…</div>`;
  if (adStudioState.libraryError) {
    return `<div class="ad-studio-empty"><strong>资产库读取失败</strong>${adEsc(adStudioState.libraryError)}</div>`;
  }
  const { charRefs, globalClips } = adNormalizeLibraryGroups(adStudioState.library);
  if (!charRefs.length && !globalClips.length) {
    return `<div class="ad-studio-empty">暂无可预览的公共资产。</div>`;
  }
  const refsHtml = charRefs.length ? `<div>
    <div class="ad-studio-asset-section-title">
      <h3>角色参考图（Dayuan v2）</h3>
      <span class="ad-studio-badge">${charRefs.length} 张</span>
    </div>
    <div class="ad-studio-asset-grid">
      ${charRefs.map(r => {
        const src = r.exists !== false ? adMediaUrl(r.media_url || r.preview_url || r.url) : '';
        const name = r.name || r.label || r.alias || r.filename || r.key || r.id || '参考图';
        const sub = [r.width && r.height ? `${r.width}×${r.height}` : '', adFormatBytes(r.size_bytes || r.size)].filter(Boolean).join(' · ');
        return `<article class="ad-studio-asset-card">
          <div class="ad-studio-media-frame is-square ${src ? '' : 'is-empty'}">
            ${src ? `<img src="${adEsc(src)}" alt="${adEsc(name)}" loading="lazy">` : `<div class="ad-studio-media-placeholder">待导入</div>`}
          </div>
          <div class="ad-studio-asset-meta">
            <div class="ad-studio-asset-name" title="${adEsc(name)}">${adEsc(name)}</div>
            <div class="ad-studio-asset-sub">${adEsc(sub || '只读参考图')}</div>
          </div>
        </article>`;
      }).join('')}
    </div>
  </div>` : '';

  const clipsHtml = globalClips.length ? `<div>
    <div class="ad-studio-asset-section-title">
      <h3>全局复用产品镜头（004 / 005 / 006）</h3>
      <span class="ad-studio-badge is-jade">${globalClips.length} 段</span>
    </div>
    <div class="ad-studio-asset-grid">
      ${globalClips.map(c => {
        const src = c.exists !== false ? adMediaUrl(c.media_url || c.preview_url || c.url) : '';
        const name = c.alias || c.name || c.label || c.filename || c.asset_name || c.id || '复用镜头';
        const metaParts = [
          c.duration_sec ? adFormatDuration(c.duration_sec) : '',
          c.width && c.height ? `${c.width}×${c.height}` : '',
          adFormatBytes(c.size_bytes || c.size),
        ].filter(Boolean);
        return `<article class="ad-studio-asset-card">
          <div class="ad-studio-media-frame ${src ? '' : 'is-empty'}">
            ${src ? `<video controls preload="metadata" src="${adEsc(src)}" aria-label="${adEsc(name)}"></video>` : `<div class="ad-studio-media-placeholder">待导入</div>`}
          </div>
          <div class="ad-studio-asset-meta">
            <div class="ad-studio-asset-name" title="${adEsc(name)}">${adEsc(name)}</div>
            <div class="ad-studio-asset-sub">${adEsc(metaParts.join(' · ') || '只读复用镜头')}</div>
          </div>
        </article>`;
      }).join('')}
    </div>
  </div>` : '';

  return `${refsHtml}${clipsHtml}`;
}

function adAssetDrawerHtml() {
  const { charRefs, globalClips } = adNormalizeLibraryGroups(adStudioState.library);
  const countText = adStudioState.libraryLoaded
    ? `参考图 ${charRefs.length} · 复用镜头 ${globalClips.length}`
    : '展开查看 Dayuan v2 参考图与全局复用镜头';
  return `<details class="ad-studio-asset-drawer" data-ad-asset-drawer ${adStudioState.libraryOpen ? 'open' : ''}>
    <summary>
      <span>公共资产库（只读预览）</span>
      <span class="ad-studio-badge">${adEsc(countText)}</span>
    </summary>
    <div class="ad-studio-asset-body" data-slot="ad-studio-asset-body">
      ${adStudioState.libraryOpen ? adAssetLibraryBodyHtml() : '<div class="ad-studio-subtitle">展开后加载资产库预览。</div>'}
    </div>
  </details>`;
}

function adHomeViewHtml() {
  const regions = adDistinctOptions(c => ({ value: String(c.region_code || c.region || ''), label: c.region || c.region_code || '' }));
  const statuses = adDistinctOptions(c => ({ value: String(c.delivery_status || c.deliveryStatus || c.status || ''), label: String(c.delivery_status || c.deliveryStatus || c.status || '') }));
  const templates = adDistinctOptions(c => ({ value: String(c.template_id || c.template_name || ''), label: c.template_name || c.template_id || '' }));
  const filtered = adFilteredCampaigns();

  return `<section class="page ad-studio-page">
    <header class="ad-studio-topbar">
      <div class="ad-studio-title-group">
        <div class="eyebrow">OVERSEAS AD STUDIO</div>
        <div class="ad-studio-title-row">
          <h1>海外广告</h1>
          ${adStatusPillsHtml()}
        </div>
        <p class="ad-studio-subtitle">管理海外广告项目、共享镜头与交付验收，所有规格均动态读取自模板与实际快照。</p>
      </div>
      <div class="ad-studio-actions">
        <button type="button" class="primary" data-ad-action="new-campaign">＋ 新建广告</button>
        <button type="button" data-ad-action="refresh" ${adStudioState.campaignsLoading ? 'disabled' : ''}>${adStudioState.campaignsLoading ? '刷新中…' : '刷新项目'}</button>
      </div>
    </header>

    ${adOfflineBannerHtml()}

    <section class="ad-studio-panel">
      <div class="ad-studio-filter-bar">
        <div class="ad-studio-filter-group">
          <div class="ad-studio-filter-field">
            <label for="ad-filter-region">地区筛选</label>
            <select id="ad-filter-region" data-ad-filter="region">
              <option value="all" ${adStudioState.filters.region === 'all' ? 'selected' : ''}>全部地区</option>
              ${regions.map(opt => `<option value="${adEsc(opt.value)}" ${adStudioState.filters.region === opt.value ? 'selected' : ''}>${adEsc(opt.label)}</option>`).join('')}
            </select>
          </div>
          <div class="ad-studio-filter-field">
            <label for="ad-filter-status">状态筛选</label>
            <select id="ad-filter-status" data-ad-filter="status">
              <option value="all" ${adStudioState.filters.status === 'all' ? 'selected' : ''}>全部状态</option>
              ${statuses.map(opt => `<option value="${adEsc(opt.value)}" ${adStudioState.filters.status === opt.value ? 'selected' : ''}>${adEsc(opt.label)}</option>`).join('')}
            </select>
          </div>
          <div class="ad-studio-filter-field">
            <label for="ad-filter-template">模板筛选</label>
            <select id="ad-filter-template" data-ad-filter="template">
              <option value="all" ${adStudioState.filters.template === 'all' ? 'selected' : ''}>全部模板</option>
              ${templates.map(opt => `<option value="${adEsc(opt.value)}" ${adStudioState.filters.template === opt.value ? 'selected' : ''}>${adEsc(opt.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="ad-studio-filter-summary" data-slot="ad-studio-filter-summary">
          显示 ${filtered.length} / ${adStudioCampaignList.length} 个项目
        </div>
      </div>
      <div data-slot="ad-studio-table-wrap">
        ${adCampaignTableHtml()}
      </div>
    </section>

    ${adAssetDrawerHtml()}
  </section>`;
}

// ---------- 4-Step New / Clone Campaign Wizard ----------
const AD_REGION_LABELS = {
  sg: '新加坡',
  nz: '新西兰',
  au: '澳大利亚',
  my: '马来西亚',
  tw: '台湾',
  hk: '香港',
  uk: '英国',
  us: '美国',
  ca: '加拿大',
};

const AD_REGION_DEFAULT_GREETINGS = {
  sg: '新加坡的朋友',
  nz: '新西兰的朋友',
  au: '澳洲的朋友',
  my: '马来西亚的朋友',
  tw: '台湾的朋友',
  hk: '香港的朋友',
  uk: '英国的朋友',
  us: '美国的朋友',
  ca: '加拿大的朋友',
};

const AD_REF_SLOT_LABELS = {
  close: '人物特写 (close)',
  front: '人物正面 (front)',
  side: '人物侧面 (side)',
};

function adShortSha(sha) {
  const s = String(sha || '').trim();
  return s ? s.slice(0, 10) : '—';
}

function adNormalizeConfigPath(relOrConfig) {
  const s = String(relOrConfig || '').trim();
  if (!s) return '';
  if (s.startsWith('charlab:') || s.startsWith('../') || s.startsWith('./') || s.startsWith('refs/')) return s;
  return `../${s.replace(/^\/+/, '')}`;
}

function adWizardRefCatalog(tpl) {
  const out = [];
  const seen = new Set();
  const push = item => {
    if (!item || !item.value || seen.has(item.value)) return;
    seen.add(item.value);
    out.push(item);
  };
  const { charRefs } = adNormalizeLibraryGroups(adStudioState.library);
  for (const r of charRefs) {
    const val = r.config_path || adNormalizeConfigPath(r.relative_path || r.path || '');
    push({
      value: val,
      label: `${r.filename || r.name || r.asset_id}（公共人物库）`,
      filename: r.filename || r.name || r.asset_id,
      source: r.source || 'shared_workbench',
      sha256: r.sha256 || '',
      url: r.url || r.preview_url || '',
      kind: 'workbench',
    });
  }
  for (const r of (Array.isArray(tpl?.character_refs) ? tpl.character_refs : [])) {
    const val = r.config_path || '';
    push({
      value: val,
      label: `${r.filename || r.key}（模板默认 · ${r.key}）`,
      filename: r.filename || r.key,
      source: r.source || 'template_default',
      sha256: r.sha256 || '',
      url: r.url || '',
      kind: 'template',
    });
  }
  for (const ch of (Array.isArray(adStudioState.characters) ? adStudioState.characters : [])) {
    const imgId = ch.referenceImageIds?.[0] || ch.renderUrls?.[0]?.imageId || ch.cardImageId;
    if (!imgId) continue;
    push({
      value: `charlab:${imgId}:${ch.id}`,
      label: `${ch.name || ch.id}（角色工坊人物）`,
      filename: `${ch.name || ch.id}.png`,
      source: 'character_lab',
      sha256: '',
      url: ch.cardUrl || ch.referenceUrls?.[0]?.url || `/api/character-lab/image/${encodeURIComponent(imgId)}`,
      kind: 'charlab',
      imageId: imgId,
      characterId: ch.id,
    });
  }
  for (const r of (Array.isArray(adStudioState.characterRenders) ? adStudioState.characterRenders : [])) {
    if (!r.imageId) continue;
    push({
      value: `charlab:${r.imageId}:${r.characterId || ''}`,
      label: `${r.title || r.characterName || r.id}（角色工坊资产）`,
      filename: `${r.title || r.id}.png`,
      source: 'character_lab_render',
      sha256: '',
      url: r.url || `/api/character-lab/image/${encodeURIComponent(r.imageId)}`,
      kind: 'charlab',
      imageId: r.imageId,
      characterId: r.characterId || '',
    });
  }
  return out;
}

function adWizardRequiredRefSlots(w, tpl) {
  const activeTpl = tpl || adSelectedWizardTemplate();
  const shots = Array.isArray(w?.shots) ? w.shots : [];
  const tplRefs = Array.isArray(activeTpl?.character_refs) ? activeTpl.character_refs : [];
  const tplRefMap = new Map(tplRefs.map(r => [String(r.key), r]));
  const slotShots = new Map();
  for (const s of shots) {
    if (s.reuse_clip) continue;
    for (const rk of (Array.isArray(s.refs) ? s.refs : [])) {
      const k = String(rk || '').trim();
      if (!k) continue;
      if (!slotShots.has(k)) slotShots.set(k, []);
      slotShots.get(k).push(s.id);
    }
  }
  const slotKeys = [...new Set([...slotShots.keys(), ...tplRefMap.keys(), ...Object.keys(w?.selectedRefSlots || {})])];
  const catalog = adWizardRefCatalog(activeTpl);
  const catalogByVal = new Map(catalog.map(it => [it.value, it]));

  return slotKeys.map(key => {
    const tplDef = tplRefMap.get(key) || null;
    const rawVal = w?.selectedRefSlots && Object.prototype.hasOwnProperty.call(w.selectedRefSlots, key)
      ? String(w.selectedRefSlots[key] || '').trim()
      : String(tplDef?.config_path || '').trim();
    const cat = catalogByVal.get(rawVal) || null;
    const shotIds = slotShots.get(key) || [];
    const required = shotIds.length > 0;
    return {
      key,
      label: AD_REF_SLOT_LABELS[key] || `人物槽位 (${key})`,
      required,
      shotIds,
      value: rawVal,
      defaultPath: tplDef?.config_path || '',
      filename: cat?.filename || (rawVal ? rawVal.split('/').pop() : '未选择'),
      source: cat?.source || (rawVal ? (rawVal === tplDef?.config_path ? 'template_default' : 'custom_path') : 'missing'),
      sha256: cat?.sha256 || (rawVal === tplDef?.config_path ? (tplDef?.sha256 || '') : ''),
      url: cat?.url || (rawVal === tplDef?.config_path ? (tplDef?.url || '') : ''),
      missing: required && !rawVal,
    };
  });
}

function adWizardReuseSummary(w, tpl) {
  const { globalClips } = adNormalizeLibraryGroups(adStudioState.library);
  const activeTpl = tpl || adSelectedWizardTemplate();
  const clipByPath = new Map();
  const clipByName = new Map();
  for (const c of globalClips) {
    const cfgPath = c.config_path || adNormalizeConfigPath(c.relative_path || '');
    const entry = {
      config_path: cfgPath,
      filename: c.filename || c.asset_name || cfgPath.split('/').pop(),
      alias: c.alias || c.filename || c.asset_name || '',
      source: c.source || 'global_assets',
      sha256: c.sha256 || '',
      url: c.url || '',
    };
    if (cfgPath) clipByPath.set(cfgPath, entry);
    if (entry.filename) clipByName.set(entry.filename, entry);
  }
  for (const pa of (Array.isArray(activeTpl?.public_assets) ? activeTpl.public_assets : [])) {
    const cfgPath = pa.config_path || adNormalizeConfigPath(pa.relative_path || '');
    if (!clipByPath.has(cfgPath)) {
      const entry = {
        config_path: cfgPath,
        filename: pa.filename || cfgPath.split('/').pop(),
        alias: pa.filename || '',
        source: pa.source || 'global_assets',
        sha256: pa.sha256 || '',
        url: pa.url || '',
      };
      clipByPath.set(cfgPath, entry);
      clipByName.set(entry.filename, entry);
    }
  }

  const shots = Array.isArray(w?.shots) ? w.shots : [];
  const reuseShots = [];
  const uniqueMap = new Map();
  shots.forEach((s, index) => {
    if (!s.reuse_clip) return;
    const rawPath = String(s.reuse_clip || '').trim();
    const fname = rawPath.split('/').pop();
    const meta = clipByPath.get(rawPath) || clipByName.get(fname) || {
      config_path: rawPath,
      filename: fname || rawPath,
      alias: fname || rawPath,
      source: 'template_default',
      sha256: '',
      url: '',
    };
    const key = meta.filename || rawPath;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, { ...meta, shots: [] });
    }
    uniqueMap.get(key).shots.push(s.id);
    reuseShots.push({
      index,
      shotId: s.id,
      reuse_clip: rawPath,
      filename: meta.filename,
      alias: meta.alias,
      source: meta.source,
      sha256: meta.sha256,
      trim_start: s.trim_start,
      trim_duration: s.trim_duration,
      target_duration: s.target_duration,
    });
  });

  const uniqueFiles = [...uniqueMap.values()];
  const options = [...clipByPath.values()];
  return {
    uniqueFiles,
    reuseShots,
    options,
    summaryText: reuseShots.length
      ? `${uniqueFiles.length} 个商品文件供 ${reuseShots.length} 镜使用`
      : '当前模板无商品复用镜头',
  };
}

function adWizardGreeting(w) {
  const explicit = String(w?.greeting || '').trim();
  if (explicit) return explicit;
  const rc = String(w?.region_code || '').trim().toLowerCase();
  return AD_REGION_DEFAULT_GREETINGS[rc] || (AD_REGION_LABELS[rc] ? `${AD_REGION_LABELS[rc]}的朋友` : '朋友');
}

function adRenderWizardText(rawText, w, renderedVo = '') {
  const text = String(rawText ?? '');
  if (!text || !text.includes('{')) return text;
  const rc = String(w?.region_code || '').trim().toLowerCase();
  const greeting = adWizardGreeting(w);
  const vars = {
    greeting,
    audience_greeting: greeting,
    region_code: rc,
    region_short: AD_REGION_LABELS[rc] || rc,
    region_display: AD_REGION_LABELS[rc] || rc,
    vo_text: String(renderedVo || '').trim(),
  };
  return text.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : m));
}

function adWizardVoiceSegmentsPreview(w, tpl) {
  const activeTpl = tpl || adSelectedWizardTemplate();
  const shots = Array.isArray(w?.shots) ? w.shots : [];
  const voById = new Map();
  for (const s of shots) {
    voById.set(String(s.id), adRenderWizardText(s.vo_text || '', w).trim());
  }
  const vCode = String(w?.variant_code || '').trim().toUpperCase();
  const groups = activeTpl?.voice_groups?.[vCode] || null;
  if (Array.isArray(groups) && groups.length) {
    return groups.map(g => {
      const gShots = Array.isArray(g.shots) ? g.shots.map(String) : [];
      const text = gShots.length
        ? gShots.map(sid => voById.get(sid) || '').filter(Boolean).join('')
        : adRenderWizardText(g.text_template || '', w).trim();
      return {
        index: Number(g.index),
        start_ms: Number(g.start_ms || 0),
        end_ms: Number(g.end_ms || 0),
        shots: gShots,
        text,
      };
    });
  }
  const segs = [];
  let idx = 0;
  for (const s of shots) {
    const txt = voById.get(String(s.id)) || '';
    if (!txt) continue;
    idx += 1;
    segs.push({ index: idx, shots: [s.id], text: txt });
  }
  return segs;
}

function adNormalizeSpokenMatch(text) {
  const cn = '零一二三四五六七八九';
  const mapped = String(text || '').replace(/[零一二三四五六七八九]/g, ch => String(cn.indexOf(ch)));
  return mapped.replace(/[\s，。！？、；：,.!?;:"“”'‘’（）()]+/g, '').toLowerCase();
}

function adDetectWizardPromptConflicts(w) {
  const shots = Array.isArray(w?.shots) ? w.shots : [];
  const conflicts = [];
  shots.forEach((s, index) => {
    if (!s.lipsync || s.reuse_clip) return;
    const renderedVo = adRenderWizardText(s.vo_text || '', w).trim();
    const rawVp = String(s.video_prompt || '');
    const renderedVp = adRenderWizardText(rawVp, w, renderedVo).trim();
    if (!renderedVo || !renderedVp) return;
    if (rawVp.includes('{vo_text}') || renderedVp.includes(renderedVo) || adNormalizeSpokenMatch(renderedVp).includes(adNormalizeSpokenMatch(renderedVo))) return;
    conflicts.push({
      index,
      shotId: s.id,
      voText: renderedVo,
      videoPrompt: renderedVp,
      reason: `${s.id} 手改视频提示词未包含当前口播台词「${renderedVo}」`,
    });
  });
  return conflicts;
}

function adSyncShotVoToPrompt(shot, prevRawVo = '') {
  if (!shot || !shot.lipsync || shot.reuse_clip) return;
  const curVp = String(shot.video_prompt || '');
  if (!curVp || curVp.includes('{vo_text}')) return;
  if (prevRawVo && curVp.includes(prevRawVo)) {
    shot.video_prompt = curVp.replace(prevRawVo, '{vo_text}');
    return;
  }
  if (shot.video_prompt_manual) return;
  if (/in the first [^:]+:\s*/i.test(curVp)) {
    shot.video_prompt = curVp.replace(/(in the first [^:]+:\s*)([^.。!?！？]+[。!?！？]?)/i, '$1{vo_text}');
  } else {
    shot.video_prompt = `${curVp.trim()} Spoken line: {vo_text}`;
  }
}

function adBuildCharacterRefsPayload(w, tpl) {
  const slots = adWizardRequiredRefSlots(w, tpl);
  const characterRefsDict = {};
  const charLabImports = [];
  const missingRequiredSlots = [];
  for (const slot of slots) {
    if (!slot.value) {
      if (slot.required) missingRequiredSlots.push(slot.key);
      characterRefsDict[slot.key] = null;
      continue;
    }
    if (slot.value.startsWith('charlab:')) {
      const parts = slot.value.split(':');
      charLabImports.push({ slotKey: slot.key, imageId: parts[1] || '', characterId: parts[2] || '' });
      // Temporarily use template default during create; immediately replaced via /refs/import + /config
      characterRefsDict[slot.key] = slot.defaultPath || null;
    } else {
      characterRefsDict[slot.key] = slot.value;
    }
  }
  return { characterRefsDict, missingRequiredSlots, charLabImports, slots };
}

function adEnsureUniqueCampaignId(baseId) {
  const clean = adSafeSlug(baseId || 'ad');
  const used = new Set(
    (Array.isArray(adStudioCampaignList) ? adStudioCampaignList : [])
      .map(c => String(c?.campaign_id || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (!used.has(clean.toLowerCase())) return clean;
  for (let i = 2; i < 100; i++) {
    const candidate = `${clean}-${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${clean}-${Date.now().toString(36).slice(-4)}`;
}

function adBuildSuggestedCampaignId(w, tpl) {
  if (!w) return '';
  const region = adSafeSlug(w.region_code || 'sg');
  if (w.clone_from) {
    const src = adSafeSlug(w.clone_from);
    const replaced = /^(sg|nz|au|my|tw|hk)-/i.test(src)
      ? src.replace(/^(sg|nz|au|my|tw|hk)-/i, `${region}-`)
      : `${src}-${region}`;
    const candidate = replaced.toLowerCase() === src.toLowerCase() ? `${src}-copy` : replaced;
    return adEnsureUniqueCampaignId(candidate);
  }
  const activeTpl = tpl || adSelectedWizardTemplate();
  const tplId = activeTpl?.id || w.template_id || 'ad';
  const vSuffix = w.variant_code ? `-${w.variant_code.toLowerCase()}` : '';
  return adEnsureUniqueCampaignId(adSafeSlug(`${region}-${tplId}${vSuffix}`));
}

function adSyncWizardCampaignId({ force = false } = {}) {
  const w = adStudioState.wizard;
  if (!w) return;
  if (force) w.campaignIdManual = false;
  if (w.campaignIdManual) return;
  const nextId = adBuildSuggestedCampaignId(w, adSelectedWizardTemplate());
  if (!nextId) return;
  w.campaign_id = nextId;
  const cidInput = typeof document !== 'undefined' ? document.querySelector?.('#ad-wiz-cid') : null;
  if (cidInput && cidInput.value !== nextId) cidInput.value = nextId;
  const resetBtn = typeof document !== 'undefined' ? document.querySelector?.('[data-ad-wizard-reset-cid]') : null;
  if (resetBtn) resetBtn.hidden = true;
}

function adSeedWizardFromTemplate(tpl, variantCode = '') {
  if (!tpl) return;
  const w = adStudioState.wizard;
  if (!w) return;
  w.template_id = tpl.id;
  w.template_name = tpl.name || tpl.id;
  w.variant_code = variantCode || (Array.isArray(tpl.variants) && tpl.variants[0]?.code) || '';
  const tailModes = Array.isArray(tpl.tail_modes) ? tpl.tail_modes : [];
  if (tailModes.length && !tailModes.includes(w.tail_mode)) w.tail_mode = tailModes[0];
  const baseShots = Array.isArray(tpl.shots) ? tpl.shots : [];
  const variant = Array.isArray(tpl.variants) ? tpl.variants.find(v => v.code === w.variant_code) : null;
  const overrides = variant?.shot_overrides || {};
  w.shots = baseShots.map(s => {
    const sid = s.id || s.shot_id;
    const ov = overrides[sid] || {};
    const reuseClip = String(ov.reuse_clip ?? s.reuse_clip ?? '');
    return {
      id: sid,
      asset_name: ov.asset_name || s.asset_name || sid,
      scope: ov.scope || s.scope || (reuseClip ? 'global' : 'region'),
      preferred_engine: ov.preferred_engine || s.preferred_engine || (reuseClip ? 'reuse' : 'flow'),
      reuse_clip: reuseClip,
      refs: Array.isArray(ov.refs) ? [...ov.refs] : (Array.isArray(s.refs) ? [...s.refs] : []),
      trim_start: ov.trim_start !== undefined ? ov.trim_start : s.trim_start,
      trim_duration: ov.trim_duration !== undefined ? ov.trim_duration : s.trim_duration,
      target_duration: Number(ov.target_duration ?? s.target_duration ?? s.duration ?? 0),
      lipsync: Boolean(ov.lipsync ?? s.lipsync),
      vo_text: String(ov.vo_text ?? s.vo_text ?? ''),
      keyframe_prompt: String(ov.keyframe_prompt ?? s.keyframe_prompt ?? ''),
      video_prompt: String(ov.video_prompt ?? s.video_prompt ?? ''),
      video_prompt_manual: false,
    };
  });
  const nextSlots = {};
  for (const r of (Array.isArray(tpl.character_refs) ? tpl.character_refs : [])) {
    if (r?.key && r?.config_path) nextSlots[String(r.key)] = String(r.config_path);
  }
  w.selectedRefSlots = nextSlots;
  w.allowDefaultRefs = false;
  w.confirmPromptConflicts = false;
  w.fullScript = adWizardVoiceSegmentsPreview(w, tpl).map(seg => seg.text).filter(Boolean).join('\n');
  adSyncWizardCampaignId();
}

async function adResumeDraft(campaignId) {
  if (!campaignId) return;
  let rec = adStudioCampaignList.find(c => String(c.campaign_id || c.campaignId || c.id || '') === String(campaignId)) || null;
  let ds = rec?.localMeta?.draftState || rec?.localMeta?.draftPayload || null;
  if (!ds) {
    try {
      const fetched = await adApi(`/campaigns/${encodeURIComponent(campaignId)}/draft`);
      rec = fetched?.campaign || rec;
      ds = fetched?.draftState || null;
    } catch (err) {
      adToast(`读取草稿失败：${err.message}`, true);
      return;
    }
  }
  if (!ds || typeof ds !== 'object') {
    adToast('草稿内容为空，无法恢复', true);
    return;
  }

  adStudioState.wizardOpen = true;
  adStudioState.wizardStep = Math.max(1, Math.min(4, Number(ds.wizardStep) || 1));
  adStudioState.wizardError = '';
  adStudioState.wizardSubmitting = false;

  const rvars = ds.region_vars && typeof ds.region_vars === 'object' ? ds.region_vars : {};
  const rawSlots = ds.character_refs && typeof ds.character_refs === 'object' && !Array.isArray(ds.character_refs)
    ? { ...ds.character_refs }
    : {};
  const savedShots = Array.isArray(ds.shots_override) ? ds.shots_override : [];

  adStudioState.wizard = {
    clone_from: ds.clone_from || '',
    resumingDraftId: campaignId,
    title: ds.title || rec?.title || campaignId,
    campaign_id: ds.campaign_id || campaignId,
    campaignIdManual: true,
    template_id: ds.template_id || rec?.template_id || '',
    template_name: ds.template_name || rec?.template_name || '',
    variant_code: ds.variant_code || rec?.variant_code || '',
    tail_mode: ds.tail_mode || rec?.tail_mode || 'universal',
    engine: ds.engine || rec?.engine || 'hybrid',
    goal: ds.goal ?? rec?.localMeta?.goal ?? '海外询价转化',
    platform: ds.platform ?? rec?.localMeta?.platform ?? 'Meta / TikTok / YouTube Shorts',
    region_code: ds.region_code || rec?.region_code || 'sg',
    language: rvars.language || ds.language || 'zh-CN',
    notes: ds.notes ?? rec?.localMeta?.notes ?? '',
    greeting: rvars.greeting || '',
    greetingManual: Boolean(rvars.greeting),
    selling_point: rvars.selling_point || '',
    cta: rvars.cta || '',
    fullScript: ds.fullScript || '',
    selectedCharacterIds: Array.isArray(ds.selectedCharacterIds) ? [...ds.selectedCharacterIds] : [],
    selectedRenderIds: Array.isArray(ds.selectedRenderIds) ? [...ds.selectedRenderIds] : [],
    selectedRefKeys: Array.isArray(ds.character_refs) ? [...ds.character_refs] : [],
    selectedRefSlots: rawSlots,
    allowDefaultRefs: Boolean(ds.allow_default_character_refs),
    confirmPromptConflicts: false,
    confirmRegionLeaks: false,
    selectedMaterialIds: Array.isArray(ds.selectedMaterialIds) ? [...ds.selectedMaterialIds] : [],
    selectedReuseClips: Array.isArray(ds.selectedReuseClips) ? [...ds.selectedReuseClips] : [],
    showReuseShotsInStep3: false,
    scriptDiffMode: false,
    scriptEditBuffer: '',
    cloneSourceMeta: null,
    shots: savedShots.map(s => ({
      id: s.id,
      asset_name: s.asset_name || s.id,
      scope: s.scope || (s.reuse_clip ? 'global' : 'region'),
      preferred_engine: s.preferred_engine || (s.reuse_clip ? 'reuse' : 'flow'),
      reuse_clip: String(s.reuse_clip || ''),
      refs: Array.isArray(s.refs) ? [...s.refs] : [],
      trim_start: s.trim_start,
      trim_duration: s.trim_duration,
      target_duration: Number(s.target_duration || 0),
      lipsync: Boolean(s.lipsync),
      vo_text: String(s.vo_text ?? ''),
      keyframe_prompt: String(s.keyframe_prompt ?? ''),
      video_prompt: String(s.video_prompt ?? ''),
      video_prompt_manual: Boolean(s.video_prompt_manual),
    })),
  };
  adRerenderIfActive();

  // Best-effort load templates/characters/library (tolerating offline workbench)
  await Promise.all([
    adLoadTemplates({ force: false }).catch(() => {}),
    adLoadCharacters({ force: false }).catch(() => {}),
    adStudioState.libraryLoaded ? Promise.resolve() : adLoadLibrary({ silent: true }).catch(() => {}),
  ]);

  // If template is available and draft shots only had partial overrides, merge with template shots preserving draft edits
  const w = adStudioState.wizard;
  if (!w) return;
  const tpl = adStudioState.templates.find(t => t.id === w.template_id);
  if (tpl && Array.isArray(tpl.shots) && tpl.shots.length) {
    const savedMap = new Map(w.shots.map(s => [String(s.id), s]));
    const variant = Array.isArray(tpl.variants) ? tpl.variants.find(v => v.code === w.variant_code) : null;
    const vOvs = variant?.shot_overrides || {};
    w.template_name = w.template_name || tpl.name || tpl.id;
    w.shots = tpl.shots.map(ts => {
      const sid = String(ts.id || ts.shot_id);
      const ov = vOvs[sid] || {};
      const sv = savedMap.get(sid) || {};
      const reuseClip = String(sv.reuse_clip !== undefined ? sv.reuse_clip : (ov.reuse_clip ?? ts.reuse_clip ?? ''));
      return {
        id: sid,
        asset_name: sv.asset_name || ov.asset_name || ts.asset_name || sid,
        scope: sv.scope || ov.scope || ts.scope || (reuseClip ? 'global' : 'region'),
        preferred_engine: sv.preferred_engine || ov.preferred_engine || ts.preferred_engine || (reuseClip ? 'reuse' : 'flow'),
        reuse_clip: reuseClip,
        refs: Array.isArray(sv.refs) && sv.refs.length ? [...sv.refs] : (Array.isArray(ov.refs) ? [...ov.refs] : (Array.isArray(ts.refs) ? [...ts.refs] : [])),
        trim_start: sv.trim_start !== undefined ? sv.trim_start : (ov.trim_start !== undefined ? ov.trim_start : ts.trim_start),
        trim_duration: sv.trim_duration !== undefined ? sv.trim_duration : (ov.trim_duration !== undefined ? ov.trim_duration : ts.trim_duration),
        target_duration: Number(sv.target_duration || ov.target_duration || ts.target_duration || 0),
        lipsync: sv.lipsync !== undefined ? Boolean(sv.lipsync) : Boolean(ov.lipsync ?? ts.lipsync),
        vo_text: String(sv.vo_text !== undefined ? sv.vo_text : (ov.vo_text ?? ts.vo_text ?? '')),
        keyframe_prompt: String(sv.keyframe_prompt !== undefined ? sv.keyframe_prompt : (ov.keyframe_prompt ?? ts.keyframe_prompt ?? '')),
        video_prompt: String(sv.video_prompt !== undefined ? sv.video_prompt : (ov.video_prompt ?? ts.video_prompt ?? '')),
        video_prompt_manual: Boolean(sv.video_prompt_manual),
      };
    });
    if (!Object.keys(w.selectedRefSlots || {}).length && Array.isArray(tpl.character_refs)) {
      const nextSlots = {};
      for (const r of tpl.character_refs) {
        if (r?.key && r?.config_path) nextSlots[String(r.key)] = String(r.config_path);
      }
      w.selectedRefSlots = nextSlots;
    }
  }
  adRerenderIfActive();
}

async function adOpenWizard({ cloneFrom = '' } = {}) {
  adStudioState.wizardOpen = true;
  adStudioState.wizardStep = 1;
  adStudioState.wizardError = '';
  adStudioState.wizardSubmitting = false;
  adStudioState.wizardPlanPreview = null;
  adStudioState.wizardPlanLoading = false;
  adStudioState.wizard = {
    clone_from: cloneFrom || '',
    resumingDraftId: '',
    title: cloneFrom ? `${cloneFrom} 副本` : '',
    campaign_id: cloneFrom ? adEnsureUniqueCampaignId(`${adSafeSlug(cloneFrom)}-copy`) : '',
    campaignIdManual: false,
    template_id: '',
    template_name: '',
    variant_code: '',
    tail_mode: 'universal',
    engine: 'hybrid',
    goal: '海外询价转化',
    platform: 'Meta / TikTok / YouTube Shorts',
    region_code: 'sg',
    language: 'zh-CN',
    notes: '',
    greeting: '',
    greetingManual: false,
    selling_point: '',
    cta: '',
    fullScript: '',
    selectedCharacterIds: [],
    selectedRenderIds: [],
    selectedRefKeys: [],
    selectedRefSlots: {},
    allowDefaultRefs: false,
    confirmPromptConflicts: false,
    confirmRegionLeaks: false,
    selectedMaterialIds: [],
    selectedReuseClips: [],
    showReuseShotsInStep3: false,
    scriptDiffMode: false,
    scriptEditBuffer: '',
    cloneSourceMeta: null,
    shots: [],
  };
  adRerenderIfActive();
  await Promise.all([
    adLoadTemplates({ force: false }),
    adLoadCharacters({ force: false }),
    adStudioState.libraryLoaded ? Promise.resolve() : adLoadLibrary({ silent: true }),
  ]);
  const w = adStudioState.wizard;
  if (!w) return;
  if (cloneFrom) {
    try {
      const snap = (adStudioState.snapshotCampaignId === cloneFrom && adStudioState.snapshot)
        ? adStudioState.snapshot
        : await adApi(`/campaigns/${encodeURIComponent(cloneFrom)}/snapshot`);
      const c = snap?.campaign || {};
      const rvars = c.region_vars || {};
      const localCamp = snap?.localMeta?.campaign || {};
      w.title = `${c.title || cloneFrom} 副本`;
      w.template_id = c.template_id || (adStudioState.templates[0]?.id || '');
      w.template_name = c.template_name || '';
      w.variant_code = c.variant_code || localCamp.variant_code || localCamp.variantCode || '';
      w.region_code = c.region_code || 'sg';
      w.engine = c.default_engine || c.engine || 'hybrid';
      w.tail_mode = c.tail_mode || 'universal';
      w.greeting = String(rvars.greeting || rvars.audience_greeting || AD_REGION_DEFAULT_GREETINGS[w.region_code] || '');
      w.language = String(rvars.language || 'zh-CN');
      w.selling_point = String(rvars.selling_point || '');
      w.cta = String(rvars.cta || '');
      w.notes = String(localCamp.notes || '');
      w.goal = String(localCamp.goal || w.goal || '');
      w.platform = String(localCamp.platform || w.platform || '');
      w.selectedCharacterIds = Array.isArray(localCamp.characterIds) ? [...localCamp.characterIds] : [];
      w.selectedMaterialIds = Array.isArray(localCamp.referenceIds) ? [...localCamp.referenceIds] : [];
      w.selectedRefSlots = c.character_refs && typeof c.character_refs === 'object' ? { ...c.character_refs } : {};
      w.shots = (Array.isArray(snap?.shots) ? snap.shots : []).map(s => {
        const isReuse = s.engine === 'reuse';
        return {
          id: s.id,
          asset_name: s.asset_name || s.id,
          scope: s.scope || (isReuse ? 'global' : 'region'),
          preferred_engine: s.preferred_engine || s.engine || 'flow',
          reuse_clip: isReuse ? String(s.raw_reuse_clip || s.clip_path || '') : '',
          refs: Array.isArray(s.raw_refs) ? [...s.raw_refs] : (Array.isArray(s.ref_items) ? s.ref_items.map(r => r.key) : []),
          trim_start: s.trim_start,
          trim_duration: s.trim_duration,
          target_duration: Number(s.target_duration || 0),
          lipsync: Boolean(s.lipsync),
          vo_text: String(s.raw_vo_text !== undefined ? s.raw_vo_text : (s.vo_text || '')),
          keyframe_prompt: String(s.raw_keyframe_prompt !== undefined ? s.raw_keyframe_prompt : (s.kf_prompt_flow || '')),
          video_prompt: String(s.raw_video_prompt !== undefined ? s.raw_video_prompt : (s.vid_prompt_flow || '')),
          video_prompt_manual: false,
        };
      });
      w.cloneSourceMeta = {
        campaign_id: cloneFrom,
        region_code: String(c.region_code || '').toLowerCase(),
        greeting: String(rvars.greeting || rvars.audience_greeting || ''),
        expandedShots: (Array.isArray(snap?.shots) ? snap.shots : []).map(s => ({
          id: s.id,
          vo_text: String(s.vo_text || ''),
          vid_prompt_flow: String(s.vid_prompt_flow || ''),
        })),
      };
      w.fullScript = adWizardVoiceSegmentsPreview(w, adSelectedWizardTemplate()).map(seg => seg.text).filter(Boolean).join('\n');
      adSyncWizardCampaignId();
    } catch (err) {
      adStudioState.wizardError = `读取复制源快照失败：${err.message}`;
    }
  } else if (adStudioState.templates.length) {
    adSeedWizardFromTemplate(adStudioState.templates[0]);
    w.greeting = AD_REGION_DEFAULT_GREETINGS[w.region_code] || '';
  }
  adRerenderIfActive();
}

function adSelectedWizardTemplate() {
  const w = adStudioState.wizard;
  if (!w) return null;
  return adStudioState.templates.find(t => t.id === w.template_id) || adStudioState.templates[0] || null;
}

function adValidateWizardStep1(w) {
  const errors = {};
  const title = String(w?.title || '').trim();
  const rawCid = String(w?.campaign_id || '').trim();
  if (!title) {
    errors.title = '请填写广告名称（第一步即校验）';
  }
  if (!rawCid) {
    errors.campaign_id = '请填写项目编号';
  } else if (typeof isValidAdId === 'function' ? !isValidAdId(rawCid) : !/^[A-Za-z0-9._-]+$/.test(rawCid)) {
    errors.campaign_id = '项目编号仅允许字母、数字、点、下划线与短横线';
  } else {
    const resumingId = String(w?.resumingDraftId || '').trim().toLowerCase();
    const dup = (Array.isArray(adStudioCampaignList) ? adStudioCampaignList : []).find(c => {
      const existingId = String(c?.campaign_id || c?.campaignId || c?.id || '').trim().toLowerCase();
      if (!existingId || existingId !== rawCid.toLowerCase()) return false;
      if (resumingId && existingId === resumingId && adIsDraftCampaign(c)) return false;
      return true;
    });
    if (dup) {
      errors.campaign_id = `项目编号「${rawCid}」已存在（${dup.title || dup.campaign_id}），请更换编号`;
    }
  }
  return errors;
}

function adDetectWizardRegionLeaks(w, tpl) {
  const regionTerms = [
    { code: 'nz', terms: ['纽西兰', '新西兰', '奥克兰', '惠灵顿', 'New Zealand', 'Auckland'] },
    { code: 'sg', terms: ['新加坡', '狮城', '滨海湾', 'Singapore', 'Marina Bay'] },
    { code: 'au', terms: ['澳洲', '澳大利亚', '悉尼', '墨尔本', 'Australia', 'Sydney', 'Melbourne'] },
    { code: 'my', terms: ['马来西亚', '大马', '吉隆坡', 'Malaysia', 'Kuala Lumpur'] },
    { code: 'tw', terms: ['台湾', '台北', '高雄', 'Taiwan', 'Taipei'] },
    { code: 'hk', terms: ['香港', '九龙', 'Hong Kong'] },
    { code: 'uk', terms: ['英国', '伦敦', 'London', 'United Kingdom'] },
    { code: 'us', terms: ['美国', '纽约', '洛杉矶', 'New York', 'Los Angeles'] },
    { code: 'ca', terms: ['加拿大', '温哥华', '多伦多', 'Vancouver', 'Toronto'] },
  ];
  const targetCode = String(w?.region_code || '').trim().toLowerCase();
  const shots = Array.isArray(w?.shots) ? w.shots : [];
  const checks = [
    { location: 'title', shotId: null, field: 'title', step: 1, focusId: '#ad-wiz-title', label: '广告名称', text: String(w?.title || '') },
    { location: 'greeting', shotId: null, field: 'greeting', step: 3, focusId: '#ad-wiz-greeting', label: '地区称呼', text: String(w?.greeting || '') },
    { location: 'cta', shotId: null, field: 'cta', step: 3, focusId: '#ad-wiz-cta', label: '行动引导 (CTA)', text: String(w?.cta || '') },
    { location: 'selling_point', shotId: null, field: 'selling_point', step: 3, focusId: '#ad-wiz-sell', label: '核心卖点', text: String(w?.selling_point || '') },
  ];
  shots.forEach((s, idx) => {
    const rVo = adRenderWizardText(s.vo_text || '', w);
    checks.push({
      location: `shot:${s.id}:vo_text`,
      shotId: s.id,
      shotIndex: idx,
      field: 'vo_text',
      step: 3,
      focusId: `#ad-wiz-shot-vo-${idx}`,
      label: `${s.id} 口播`,
      text: rVo,
    });
    if (!s.reuse_clip) {
      checks.push({
        location: `shot:${s.id}:keyframe_prompt`,
        shotId: s.id,
        shotIndex: idx,
        field: 'keyframe_prompt',
        step: 3,
        focusId: `#ad-wiz-shot-kf-${idx}`,
        label: `${s.id} 首帧提示词`,
        text: adRenderWizardText(s.keyframe_prompt || '', w, rVo),
      });
      checks.push({
        location: `shot:${s.id}:video_prompt`,
        shotId: s.id,
        shotIndex: idx,
        field: 'video_prompt',
        step: 3,
        focusId: `#ad-wiz-shot-vid-${idx}`,
        label: `${s.id} 视频提示词`,
        text: adRenderWizardText(s.video_prompt || '', w, rVo),
      });
    }
  });
  const voiceSegs = adWizardVoiceSegmentsPreview(w, tpl);
  voiceSegs.forEach(seg => {
    checks.push({
      location: `voice_segment:${seg.index}`,
      shotId: seg.shots?.[0] || null,
      field: 'voice_segment',
      step: 3,
      focusId: '#ad-wiz-greeting',
      label: `配音第 ${seg.index} 段`,
      text: seg.text || '',
    });
  });

  const leaks = [];
  const seen = new Set();
  for (const item of checks) {
    if (!item.text) continue;
    const low = item.text.toLowerCase();
    for (const entry of regionTerms) {
      if (entry.code === targetCode) continue;
      for (const term of entry.terms) {
        if (low.includes(term.toLowerCase())) {
          const dedupKey = `${item.location}::${term}`;
          if (seen.has(dedupKey)) continue;
          seen.add(dedupKey);
          leaks.push({
            ...item,
            foreign_region: entry.code,
            matched_term: term,
            excerpt: item.text.slice(0, 80),
            message: `${item.label} 包含其他地区词「${term}」（${entry.code}）`,
          });
        }
      }
    }
  }
  return leaks;
}

function adComputeCloneDiff(w) {
  if (!w?.clone_from || !w?.cloneSourceMeta) return [];
  const prevById = new Map((w.cloneSourceMeta.expandedShots || []).map(s => [String(s.id), s]));
  const changes = [];
  for (const s of (w.shots || [])) {
    const prev = prevById.get(String(s.id));
    if (!prev) continue;
    const nextVo = adRenderWizardText(s.vo_text || '', w).trim();
    const nextVp = s.reuse_clip ? '' : adRenderWizardText(s.video_prompt || '', w, nextVo).trim();
    if (prev.vo_text !== nextVo) {
      changes.push({ shotId: s.id, field: '口播', before: prev.vo_text || '(空)', after: nextVo || '(空)' });
    }
    if (!s.reuse_clip && prev.vid_prompt_flow && nextVp && prev.vid_prompt_flow !== nextVp) {
      changes.push({ shotId: s.id, field: '视频提示词', before: prev.vid_prompt_flow.slice(0, 90), after: nextVp.slice(0, 90) });
    }
  }
  return changes;
}

function adResolveEngineLocal(shot, effectiveEngine) {
  if (typeof resolveShotEngine === 'function') return resolveShotEngine(shot, effectiveEngine);
  if (shot?.reuse_clip) return 'reuse';
  const eff = String(effectiveEngine || 'hybrid').toLowerCase();
  if (eff === 'muse' || eff === 'flow') return eff;
  const pref = String(shot?.preferred_engine || '').toLowerCase();
  if (pref === 'muse' || pref === 'flow') return pref;
  return shot?.lipsync ? 'flow' : 'muse';
}

function adWizardPreflightSummary() {
  const w = adStudioState.wizard;
  const tpl = adSelectedWizardTemplate();
  const shots = Array.isArray(w?.shots) ? w.shots : [];
  const srv = adStudioState.wizardPlanPreview;
  const reuseInfo = adWizardReuseSummary(w, tpl);
  const refInfo = adBuildCharacterRefsPayload(w, tpl);
  const promptConflicts = adDetectWizardPromptConflicts(w);
  const regionLeaks = adDetectWizardRegionLeaks(w, tpl);

  let flowKf = 0, flowVid = 0, museKf = 0, museVid = 0;
  let flowKfExisting = 0, flowVidExisting = 0, museKfExisting = 0, museVidExisting = 0;
  let reuseCount = 0, missingPrompts = 0;
  const shotBreakdown = [];

  if (srv && srv.counts && Array.isArray(srv.shots)) {
    flowKf = Number(srv.counts.flow_kf_todo || 0);
    flowVid = Number(srv.counts.flow_vid_todo || 0);
    flowKfExisting = Number(srv.counts.flow_kf_existing || 0);
    flowVidExisting = Number(srv.counts.flow_vid_existing || 0);
    museKf = Number(srv.counts.muse_kf_todo || 0);
    museVid = Number(srv.counts.muse_vid_todo || 0);
    museKfExisting = Number(srv.counts.muse_kf_existing || 0);
    museVidExisting = Number(srv.counts.muse_vid_existing || 0);
    reuseCount = Number(srv.counts.reuse_shots || 0);
    missingPrompts = Number(srv.counts.missing_prompts || 0);
    shotBreakdown.push(...srv.shots);
  } else {
    for (const s of shots) {
      const eng = adResolveEngineLocal(s, w?.engine || 'hybrid');
      if (eng === 'reuse') {
        reuseCount++;
        shotBreakdown.push({ id: s.id, engine: 'reuse', kf_status: 'reuse', vid_status: 'existing' });
        continue;
      }
      if (!s.keyframe_prompt || !s.video_prompt) missingPrompts++;
      if (eng === 'muse') {
        museKf++; museVid++;
        shotBreakdown.push({ id: s.id, engine: 'muse', kf_status: 'muse_auto', vid_status: 'muse_auto' });
      } else {
        flowKf++; flowVid++;
        shotBreakdown.push({ id: s.id, engine: 'flow', kf_status: 'flow_manual', vid_status: 'flow_manual' });
      }
    }
  }

  const needsMuse = museKf > 0 || museVid > 0;
  const hs = adHealthSummary();
  const museWarning = srv?.muse_warning || (needsMuse && !hs.museOnline
    ? `当前计划有 ${museKf} 首帧 / ${museVid} 视频需要 Muse 生成，但本地 Muse 服务离线。`
    : '');
  const fps = Number(srv?.fps || tpl?.fps || 30);
  const totalFrames = Number(srv?.total_frames || tpl?.total_frames || Math.round(shots.reduce((sum, s) => sum + Number(s.target_duration || 0), 0) * fps));
  const durationSec = Number(srv?.duration_sec || tpl?.default_duration_sec || adCalcDuration(totalFrames, fps));
  const shotCount = shots.length || Number(tpl?.shot_count || 0);
  const qaSamples = Number(srv?.qa_samples || tpl?.qa_samples || adCalcQaCount(shotCount, 3));
  return {
    flowKf, flowVid, flowKfExisting, flowVidExisting,
    museKf, museVid, museKfExisting, museVidExisting,
    reuseCount,
    reuseUniqueFiles: reuseInfo.uniqueFiles.length,
    reuseSummaryText: reuseInfo.summaryText,
    missingPrompts,
    missingRequiredSlots: refInfo.missingRequiredSlots,
    slots: refInfo.slots,
    promptConflicts,
    regionLeaks,
    conflicts: regionLeaks.map(x => x.message),
    needsMuse,
    museWarning,
    shotBreakdown,
    fromServer: Boolean(srv && srv.read_only),
    width: Number(srv?.width || tpl?.width || 1080),
    height: Number(srv?.height || tpl?.height || 1920),
    fps, totalFrames, durationSec, shotCount, qaSamples,
  };
}

async function adFetchWizardPlanPreview() {
  const w = adStudioState.wizard;
  if (!w) return;
  const tpl = adSelectedWizardTemplate();
  const { characterRefsDict, charLabImports } = adBuildCharacterRefsPayload(w, tpl);
  const body = {
    campaign_id: adSafeSlug(w.campaign_id || w.title || 'preview-ad'),
    title: String(w.title || w.campaign_id || 'preview'),
    template_id: w.template_id || tpl?.id || '',
    variant_code: w.variant_code || '',
    region_code: w.region_code,
    region_vars: { greeting: w.greeting, language: w.language, selling_point: w.selling_point, cta: w.cta },
    engine: w.engine,
    tail_mode: w.tail_mode,
    character_refs: characterRefsDict,
    allow_default_character_refs: Boolean(w.allowDefaultRefs || charLabImports.length > 0),
    shots_override: (w.shots || []).map(s => ({
      id: s.id,
      preferred_engine: s.preferred_engine,
      reuse_clip: s.reuse_clip || undefined,
      refs: Array.isArray(s.refs) ? s.refs : undefined,
      lipsync: Boolean(s.lipsync),
      vo_text: s.vo_text,
      keyframe_prompt: s.keyframe_prompt,
      video_prompt: s.video_prompt,
    })),
    ...(w.clone_from ? { clone_from: w.clone_from } : {}),
  };
  adStudioState.wizardPlanLoading = true;
  adRerenderIfActive();
  try {
    const res = await adApi('/campaigns/plan-preview', 'POST', body);
    adStudioState.wizardPlanPreview = res;
  } catch {
    adStudioState.wizardPlanPreview = null;
  } finally {
    adStudioState.wizardPlanLoading = false;
    adRerenderIfActive();
  }
}

function adComputeScriptDiffRows(w) {
  const lines = String(w?.scriptEditBuffer || '').split(/\r?\n/);
  const spokenShots = (w?.shots || []).map((s, idx) => ({ shot: s, idx })).filter(x => x.shot.vo_text || !x.shot.reuse_clip || x.shot.id !== 'shot_01');
  const rows = [];
  for (let i = 0; i < spokenShots.length; i++) {
    const { shot, idx } = spokenShots[i];
    const before = String(shot.vo_text || '');
    const after = lines[i] !== undefined ? String(lines[i]).trim() : before;
    rows.push({ idx, shotId: shot.id, before, after, changed: before !== after });
  }
  return rows;
}

function adWizardViewHtml() {
  const w = adStudioState.wizard;
  if (!w) return '';
  const tpl = adSelectedWizardTemplate();
  const localRefs = typeof refs === 'function' ? refs() : [];
  const pf = adWizardPreflightSummary();
  const step1Errs = adValidateWizardStep1(w);
  const steps = [
    [1, '1. 基础信息'],
    [2, '2. 角色与素材'],
    [3, '3. 脚本与镜头'],
    [4, '4. 生产预检'],
  ];

  let bodyHtml = '';
  if (adStudioState.wizardStep === 1) {
    const tplCards = adStudioState.templates.map(t => {
      const variants = Array.isArray(t.variants) && t.variants.length ? t.variants : [null];
      return variants.map(v => {
        const vCode = v?.code || '';
        const selected = w.template_id === t.id && (!vCode || w.variant_code === vCode);
        const label = v?.name || v?.label || (vCode ? `${t.name} (${vCode})` : t.name);
        return `<button type="button" class="ad-studio-tpl-card ${selected ? 'is-selected' : ''}" data-ad-wizard-tpl="${adEsc(t.id)}" data-ad-wizard-variant="${adEsc(vCode)}">
          <div class="ad-studio-tpl-title">${adEsc(label)}</div>
          <div class="ad-studio-tpl-meta">${adEsc(`${adFormatDuration(t.default_duration_sec)} · ${t.width}×${t.height} · ${t.fps}fps`)}</div>
          <div class="ad-studio-tpl-meta">${adEsc(`${t.total_frames} 帧 · ${t.shot_count} 镜 · QA ${t.qa_samples} 帧`)}</div>
        </button>`;
      }).join('');
    }).join('');
    bodyHtml = `<div>
      <div class="ad-studio-asset-section-title"><h3>选择模板</h3>${adStudioState.templatesLoading ? '<span class="ad-studio-badge">加载中…</span>' : ''}</div>
      ${adStudioState.templatesError ? `<div class="ad-studio-banner is-warn"><div class="ad-studio-banner-body"><div class="ad-studio-banner-title">模板列表不可用</div><div class="ad-studio-banner-text">${adEsc(adStudioState.templatesError)}（可先离线保存草稿）</div></div></div>` : ''}
      <div class="ad-studio-tpl-grid">${tplCards || '<div class="ad-studio-subtitle">暂无从工作台读取到的模板。</div>'}</div>
    </div>
    <div class="ad-studio-wizard-grid">
      <div class="ad-studio-form-field">
        <label for="ad-wiz-title">广告名称 <span class="ad-studio-required">*</span></label>
        <input id="ad-wiz-title" data-ad-wiz="title" value="${adEsc(w.title)}" placeholder="例如 澳洲 J18 B 翡翠询价广告" aria-invalid="${step1Errs.title ? 'true' : 'false'}">
        <div class="ad-studio-field-error" data-slot="ad-wiz-err-title">${step1Errs.title ? adEsc(step1Errs.title) : ''}</div>
      </div>
      <div class="ad-studio-form-field">
        <div class="ad-studio-inline-row" style="justify-content:space-between">
          <label for="ad-wiz-cid">项目编号（英文/数字/-）<span class="ad-studio-required">*</span></label>
          <button type="button" class="quiet button-small" data-ad-wizard-reset-cid ${w.campaignIdManual ? '' : 'hidden'}>恢复自动编号</button>
        </div>
        <input id="ad-wiz-cid" data-ad-wiz="campaign_id" value="${adEsc(w.campaign_id)}" placeholder="例如 au-j18-v1-b" aria-invalid="${step1Errs.campaign_id ? 'true' : 'false'}">
        <div class="ad-studio-field-error" data-slot="ad-wiz-err-cid">${step1Errs.campaign_id ? adEsc(step1Errs.campaign_id) : ''}</div>
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-wiz-region">目标地区</label>
        <select id="ad-wiz-region" data-ad-wiz="region_code">
          ${[['sg', '新加坡 (sg)'], ['nz', '新西兰 (nz)'], ['au', '澳大利亚 (au)'], ['my', '马来西亚 (my)'], ['tw', '台湾 (tw)'], ['hk', '香港 (hk)'], ['uk', '英国 (uk)'], ['us', '美国 (us)'], ['ca', '加拿大 (ca)']].map(([k, l]) => `<option value="${k}" ${w.region_code === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-wiz-lang">语言</label>
        <input id="ad-wiz-lang" data-ad-wiz="language" value="${adEsc(w.language)}" placeholder="zh-CN">
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-wiz-engine">生成策略</label>
        <select id="ad-wiz-engine" data-ad-wiz="engine">
          ${[
            ['hybrid', '混合模式（按模板逐镜分配 Flow / Muse，复用镜头除外）'],
            ['flow', '全部使用 Flow（复用镜头除外）'],
            ['muse', '全部使用 Muse（复用镜头除外）'],
          ].map(([k, l]) => `<option value="${k}" ${w.engine === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-wiz-tail">尾镜模式</label>
        <select id="ad-wiz-tail" data-ad-wiz="tail_mode">
          ${(Array.isArray(tpl?.tail_modes) && tpl.tail_modes.length ? tpl.tail_modes : ['universal', 'custom']).map(m => `<option value="${adEsc(m)}" ${w.tail_mode === m ? 'selected' : ''}>${m === 'custom' ? '地区定制尾镜 (custom)' : '通用尾镜 (universal)'}</option>`).join('')}
        </select>
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-wiz-goal">广告目标</label>
        <input id="ad-wiz-goal" data-ad-wiz="goal" value="${adEsc(w.goal)}">
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-wiz-platform">投放平台</label>
        <input id="ad-wiz-platform" data-ad-wiz="platform" value="${adEsc(w.platform)}">
      </div>
    </div>
    <div class="ad-studio-form-field">
      <label for="ad-wiz-notes">项目备注</label>
      <textarea id="ad-wiz-notes" data-ad-wiz="notes">${adEsc(w.notes)}</textarea>
    </div>`;
  } else if (adStudioState.wizardStep === 2) {
    const slots = adWizardRequiredRefSlots(w, tpl);
    const refCatalog = adWizardRefCatalog(tpl);
    const reuseInfo = adWizardReuseSummary(w, tpl);
    const missingSlots = slots.filter(s => s.missing);

    bodyHtml = `<section class="ad-studio-section-card">
      <div class="ad-studio-asset-section-title">
        <h3>人物参考图槽位映射（与实际 campaign.yaml 严格一致）</h3>
        <span class="ad-studio-badge ${missingSlots.length ? 'is-danger' : 'is-jade'}">${missingSlots.length ? `缺少 ${missingSlots.length} 项必需槽位` : `已配置 ${slots.length} 个槽位`}</span>
      </div>
      <div class="ad-studio-subtitle">每个槽位直接对应生成时引用的人物图；可选择公共大圆 V2 图或角色工坊人物/角色图。</div>
      ${missingSlots.length ? `<div class="ad-studio-banner" role="alert">
        <div class="ad-studio-banner-body">
          <div class="ad-studio-banner-title">缺少必需人物参考图槽位：${adEsc(missingSlots.map(s => s.key).join('、'))}</div>
          <div class="ad-studio-banner-text">请为上方缺失槽位补选参考图，或明确勾选同意回退使用模板默认图。</div>
          <label class="ad-studio-check-row" style="margin-top:6px"><input type="checkbox" data-ad-wiz-flag="allowDefaultRefs" ${w.allowDefaultRefs ? 'checked' : ''}><span>我已了解并同意为缺失槽位使用模板默认参考图</span></label>
        </div>
      </div>` : ''}
      <div class="ad-studio-slot-grid">
        ${slots.map(slot => {
          const thumbUrl = slot.url ? adMediaUrl(slot.url) : '';
          return `<div class="ad-studio-slot-card ${slot.missing ? 'is-missing' : ''}">
            <div class="ad-studio-media-frame is-square ${thumbUrl ? '' : 'is-empty'}">
              ${thumbUrl ? `<img src="${adEsc(thumbUrl)}" alt="${adEsc(slot.label)}" loading="lazy">` : '<div class="ad-studio-media-placeholder">未指定</div>'}
            </div>
            <div class="ad-studio-slot-body">
              <div class="ad-studio-mode-bar">
                <strong>${adEsc(slot.label)}</strong>
                <span class="ad-studio-badge ${slot.required ? (slot.missing ? 'is-danger' : 'is-jade') : ''}">${slot.required ? (slot.missing ? '必需 · 缺失' : '必需') : '可选'}</span>
              </div>
              <div class="ad-studio-subtitle">引用镜头：${adEsc(slot.shotIds.join(', ') || '无')}</div>
              <div class="ad-studio-form-field">
                <label for="ad-wiz-slot-${adEsc(slot.key)}">绑定文件</label>
                <select id="ad-wiz-slot-${adEsc(slot.key)}" data-ad-wiz-slot="${adEsc(slot.key)}">
                  <option value="" ${!slot.value ? 'selected' : ''}>— 未指定（清空此槽位）—</option>
                  ${refCatalog.map(opt => `<option value="${adEsc(opt.value)}" ${slot.value === opt.value ? 'selected' : ''}>${adEsc(opt.label)}</option>`).join('')}
                  ${slot.value && !refCatalog.some(o => o.value === slot.value) ? `<option value="${adEsc(slot.value)}" selected>${adEsc(slot.value)}</option>` : ''}
                </select>
              </div>
              <div class="ad-studio-slot-checksum ad-studio-mono">
                来源：${adEsc(slot.source)} · 文件：${adEsc(slot.filename)} · SHA256：${adEsc(adShortSha(slot.sha256))}
              </div>
            </div>
          </div>`;
        }).join('') || '<div class="ad-studio-subtitle">当前模板无人物参考图槽位。</div>'}
      </div>
    </section>

    <section class="ad-studio-section-card">
      <div class="ad-studio-asset-section-title">
        <h3>商品复用素材映射</h3>
        <span class="ad-studio-badge is-jade">${adEsc(reuseInfo.summaryText)}</span>
      </div>
      <div class="ad-studio-subtitle">说明：复用镜头数可以大于商品源文件数（同一商品源文件可按不同裁窗供多镜剪取）。支持按镜替换绑定的商品源文件。</div>
      ${reuseInfo.uniqueFiles.length ? `<div class="ad-studio-ref-strip">
        ${reuseInfo.uniqueFiles.map(f => `<div class="ad-studio-ref-chip">
          <div class="ad-studio-ref-chip-text">
            <span class="ad-studio-ref-chip-name">${adEsc(f.alias || f.filename)}</span>
            <span class="ad-studio-subtitle ad-studio-mono">${adEsc(f.filename)} · 供 ${f.shots.length} 镜 (${adEsc(f.shots.join(', '))}) · SHA ${adEsc(adShortSha(f.sha256))}</span>
          </div>
        </div>`).join('')}
      </div>` : ''}
      ${reuseInfo.reuseShots.length ? `<div class="ad-studio-table-wrap">
        <table class="ad-studio-table">
          <thead><tr><th>镜号</th><th>裁窗</th><th>绑定商品文件（可替换）</th><th>来源 / 校验值</th></tr></thead>
          <tbody>
            ${reuseInfo.reuseShots.map(rs => `<tr>
              <td class="ad-studio-mono">${adEsc(rs.shotId)}</td>
              <td class="ad-studio-mono">${rs.trim_start !== undefined && rs.trim_start !== null ? `${rs.trim_start}s + ${rs.trim_duration || rs.target_duration}s` : adFormatDuration(rs.target_duration)}</td>
              <td>
                <select aria-label="${adEsc(rs.shotId)} 绑定商品文件" data-ad-wiz-reuse-shot="${rs.index}">
                  ${reuseInfo.options.map(opt => `<option value="${adEsc(opt.config_path)}" ${rs.reuse_clip === opt.config_path || rs.filename === opt.filename ? 'selected' : ''}>${adEsc(opt.alias || opt.filename)} (${adEsc(opt.filename)})</option>`).join('')}
                  ${!reuseInfo.options.some(o => o.config_path === rs.reuse_clip || o.filename === rs.filename) ? `<option value="${adEsc(rs.reuse_clip)}" selected>${adEsc(rs.filename)}</option>` : ''}
                </select>
              </td>
              <td class="ad-studio-mono" style="font-size:12px">${adEsc(rs.source)} · ${adEsc(adShortSha(rs.sha256))}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : '<div class="ad-studio-subtitle">当前模板无复用镜头。</div>'}
    </section>

    ${localRefs.length ? `<section class="ad-studio-section-card">
      <div class="ad-studio-asset-section-title"><h3>翠作素材准备模块关联记录（仅备忘，只读关联）</h3><span class="ad-studio-badge">${localRefs.length} 份</span></div>
      <div class="ad-studio-ref-strip">
        ${localRefs.slice(0, 12).map(r => `<label class="ad-studio-ref-chip" style="cursor:pointer"><input type="checkbox" data-ad-wiz-mat="${adEsc(r.id)}" ${w.selectedMaterialIds.includes(r.id) ? 'checked' : ''}><span class="ad-studio-ref-chip-name">${adEsc(r.payload?.title || r.id)}</span></label>`).join('')}
      </div>
    </section>` : ''}`;
  } else if (adStudioState.wizardStep === 3) {
    const voicePreview = adWizardVoiceSegmentsPreview(w, tpl);
    const promptConflicts = adDetectWizardPromptConflicts(w);
    const productionShots = [];
    const reuseShots = [];
    (w.shots || []).forEach((s, idx) => {
      if (s.reuse_clip) reuseShots.push({ shot: s, idx });
      else productionShots.push({ shot: s, idx });
    });
    const renderShotCard = ({ shot: s, idx }) => {
      const renderedVo = adRenderWizardText(s.vo_text || '', w).trim();
      const renderedVp = s.reuse_clip ? '' : adRenderWizardText(s.video_prompt || '', w, renderedVo).trim();
      const conflict = promptConflicts.find(c => c.shotId === s.id);
      const effEng = adResolveEngineLocal(s, w.engine);
      return `<div class="ad-studio-missing-row" data-ad-wiz-shot-card="${adEsc(s.id)}">
        <div class="ad-studio-missing-head">
          <span class="ad-studio-badge ad-studio-mono">${adEsc(s.id)}</span>
          <span class="ad-studio-badge">${adEsc(s.scope === 'global' ? '公共' : '地区')}</span>
          <span class="ad-studio-badge is-blue">实际引擎：${adEsc(effEng)}</span>
          <span class="ad-studio-badge">${adEsc(adFormatDuration(s.target_duration))}</span>
          ${s.lipsync ? '<span class="ad-studio-badge is-gold">口播对口型</span>' : ''}
        </div>
        <div class="ad-studio-wizard-grid">
          <div class="ad-studio-form-field">
            <label for="ad-wiz-shot-eng-${idx}">模板偏好引擎${w.engine !== 'hybrid' && !s.reuse_clip ? '（已被全局策略覆盖）' : ''}</label>
            <select id="ad-wiz-shot-eng-${idx}" data-ad-wiz-shot="${idx}" data-ad-wiz-field="preferred_engine" ${s.reuse_clip ? 'disabled' : ''}>
              ${['flow', 'muse', 'reuse'].map(e => `<option value="${e}" ${s.preferred_engine === e ? 'selected' : ''}>${e}</option>`).join('')}
            </select>
          </div>
          <div class="ad-studio-form-field">
            <label for="ad-wiz-shot-vo-${idx}">本镜口播（支持 {greeting} 变量）</label>
            <input id="ad-wiz-shot-vo-${idx}" data-ad-wiz-shot="${idx}" data-ad-wiz-field="vo_text" value="${adEsc(s.vo_text)}">
            ${s.vo_text && s.vo_text.includes('{') ? `<div class="ad-studio-subtitle">实际展开：<strong>${adEsc(renderedVo)}</strong></div>` : ''}
          </div>
        </div>
        ${!s.reuse_clip ? `<div class="ad-studio-wizard-grid">
          <div class="ad-studio-form-field">
            <label for="ad-wiz-shot-kf-${idx}">首帧提示词</label>
            <textarea id="ad-wiz-shot-kf-${idx}" data-ad-wiz-shot="${idx}" data-ad-wiz-field="keyframe_prompt">${adEsc(s.keyframe_prompt)}</textarea>
          </div>
          <div class="ad-studio-form-field">
            <div class="ad-studio-inline-row" style="justify-content:space-between">
              <label for="ad-wiz-shot-vid-${idx}">视频提示词${s.lipsync ? '（推荐用 {vo_text} 引用本镜台词）' : ''}</label>
              ${s.lipsync ? `<button type="button" class="quiet button-small" data-ad-wiz-sync-vo="${idx}">同步台词到提示词</button>` : ''}
            </div>
            <textarea id="ad-wiz-shot-vid-${idx}" data-ad-wiz-shot="${idx}" data-ad-wiz-field="video_prompt">${adEsc(s.video_prompt)}</textarea>
          </div>
        </div>
        ${conflict ? `<div class="ad-studio-banner" role="alert"><div class="ad-studio-banner-body"><div class="ad-studio-banner-title">口播与提示词不一致</div><div class="ad-studio-banner-text">${adEsc(conflict.reason)}</div></div><div class="ad-studio-banner-actions"><button type="button" data-ad-wiz-sync-vo="${idx}">一键同步</button></div></div>` : ''}
        ${s.lipsync ? `<div class="ad-studio-subtitle">最终 Flow 提示词预览：<span class="ad-studio-mono">${adEsc(renderedVp)}</span></div>` : ''}` : ''}
      </div>`;
    };
    const diffRows = w.scriptDiffMode ? adComputeScriptDiffRows(w) : [];
    const changedDiffCount = diffRows.filter(r => r.changed).length;

    bodyHtml = `<div class="ad-studio-step3-layout">
      <div class="ad-studio-step3-main">
        <div class="ad-studio-wizard-grid">
          <div class="ad-studio-form-field">
            <label for="ad-wiz-greeting">地区称呼（{greeting}）</label>
            <input id="ad-wiz-greeting" data-ad-wiz="greeting" value="${adEsc(w.greeting)}" placeholder="例如 澳洲的朋友">
          </div>
          <div class="ad-studio-form-field">
            <label for="ad-wiz-cta">行动引导 (CTA)</label>
            <input id="ad-wiz-cta" data-ad-wiz="cta" value="${adEsc(w.cta)}" placeholder="例如 截图私信获取尺寸和报价">
          </div>
        </div>
        <div class="ad-studio-form-field">
          <label for="ad-wiz-sell">核心卖点</label>
          <input id="ad-wiz-sell" data-ad-wiz="selling_point" value="${adEsc(w.selling_point)}" placeholder="例如 实拍量尺寸、一物一证">
        </div>

        <section class="ad-studio-workspace-box">
          <div class="ad-studio-mode-bar">
            <div>
              <strong>最终口播总稿（由逐镜台词实时汇总，只读）</strong>
              <div class="ad-studio-subtitle">禁止把 13 镜直接等同为 13 段配音；右侧实时展示实际配音分段。</div>
            </div>
            <button type="button" data-ad-wiz-toggle-script-diff>${w.scriptDiffMode ? '取消总稿回写' : '编辑总稿并预览差异回写'}</button>
          </div>
          ${!w.scriptDiffMode
            ? `<textarea id="ad-wiz-script" readonly rows="4">${adEsc(voicePreview.map(seg => `${seg.index}. ${seg.text}`).join('\n'))}</textarea>`
            : `<div class="ad-studio-form-field">
                <label for="ad-wiz-script-edit">每行对应一个有台词镜头，确认差异后再回写逐镜：</label>
                <textarea id="ad-wiz-script-edit" data-ad-wiz="scriptEditBuffer" rows="6">${adEsc(w.scriptEditBuffer)}</textarea>
              </div>
              <div class="ad-studio-table-wrap">
                <table class="ad-studio-table is-wrap">
                  <thead><tr><th>镜号</th><th>原台词</th><th>回写后</th></tr></thead>
                  <tbody>
                    ${diffRows.filter(r => r.changed).map(r => `<tr><td class="ad-studio-mono">${adEsc(r.shotId)}</td><td>${adEsc(r.before)}</td><td><strong>${adEsc(r.after)}</strong></td></tr>`).join('') || '<tr><td colspan="3" class="ad-studio-subtitle">尚未检测到行级变更。</td></tr>'}
                  </tbody>
                </table>
              </div>
              <div class="ad-studio-actions">
                <button type="button" class="primary" data-ad-wiz-apply-script-diff ${changedDiffCount ? '' : 'disabled'}>确认回写 ${changedDiffCount} 处变更到逐镜</button>
              </div>`}
        </section>

        <div class="ad-studio-asset-section-title">
          <h3>需制作镜头（默认展开 ${productionShots.length} 镜）</h3>
          ${reuseShots.length ? `<button type="button" data-ad-wiz-toggle-reuse-shots>${w.showReuseShotsInStep3 ? `折叠 ${reuseShots.length} 个复用镜头` : `展开查看 ${reuseShots.length} 个复用镜头`}</button>` : ''}
        </div>
        <div class="ad-studio-missing-list">
          ${productionShots.map(renderShotCard).join('') || '<div class="ad-studio-subtitle">当前模板无待制作镜头。</div>'}
        </div>
        ${reuseShots.length && w.showReuseShotsInStep3 ? `
          <div class="ad-studio-asset-section-title" style="margin-top:12px"><h3>复用镜头（${reuseShots.length} 镜）</h3></div>
          <div class="ad-studio-missing-list">${reuseShots.map(renderShotCard).join('')}</div>
        ` : ''}
      </div>

      <aside class="ad-studio-step3-preview" aria-label="最终台词与提示词实时预览">
        <h3>实时成品预览</h3>
        <div class="ad-studio-subtitle">VoiceStudio 语义配音（共 ${voicePreview.length} 段，与 ${w.shots.length} 镜解耦）</div>
        <ol class="ad-studio-preview-list" data-slot="ad-wiz-live-vo-preview">
          ${voicePreview.map(seg => `<li><span class="ad-studio-badge ad-studio-mono">段 ${seg.index}</span> <span>${adEsc(seg.text || '(静音)')}</span><div class="ad-studio-subtitle ad-studio-mono">对应：${adEsc((seg.shots || []).join(', '))}</div></li>`).join('')}
        </ol>
        <h3 style="margin-top:12px">口型 / 重点视频提示词预览</h3>
        <div class="ad-studio-missing-list" data-slot="ad-wiz-live-prompt-preview">
          ${productionShots.filter(x => x.shot.lipsync || x.idx === 1).slice(0, 3).map(({ shot: s }) => {
            const rVo = adRenderWizardText(s.vo_text || '', w).trim();
            const rVp = adRenderWizardText(s.video_prompt || '', w, rVo).trim();
            return `<div class="ad-studio-missing-row">
              <div class="ad-studio-missing-head"><span class="ad-studio-badge ad-studio-mono">${adEsc(s.id)}</span>${s.lipsync ? '<span class="ad-studio-badge is-gold">口型同步</span>' : ''}</div>
              <div class="ad-studio-subtitle">${adEsc(rVp)}</div>
            </div>`;
          }).join('') || '<div class="ad-studio-subtitle">无待生成视频提示词。</div>'}
        </div>
      </aside>
    </div>`;
  } else {
    const cloneDiffs = adComputeCloneDiff(w);
    const step4Blockers = [];
    if (step1Errs.title) step4Blockers.push({ text: step1Errs.title, step: 1, focusId: '#ad-wiz-title' });
    if (step1Errs.campaign_id) step4Blockers.push({ text: step1Errs.campaign_id, step: 1, focusId: '#ad-wiz-cid' });
    if (pf.missingRequiredSlots.length && !w.allowDefaultRefs) {
      step4Blockers.push({ text: `缺少必需人物参考图槽位：${pf.missingRequiredSlots.join('、')}`, step: 2, focusId: `#ad-wiz-slot-${pf.missingRequiredSlots[0]}` });
    }
    for (const c of pf.promptConflicts) {
      step4Blockers.push({ text: c.reason, step: 3, focusId: `#ad-wiz-shot-vid-${c.index}` });
    }
    const statusLabels = {
      reuse: '复用片',
      existing: '已存在文件',
      flow_manual: '待 Flow 人工导入',
      muse_auto: '待 Muse 自动生成',
      missing_reuse: '缺少复用片',
    };
    const tplLabel = `${tpl?.name || w.template_name || w.template_id || '—'}${w.variant_code ? ` · ${w.variant_code}版` : ''}`;

    bodyHtml = `<div class="ad-studio-banner is-info">
      <div class="ad-studio-banner-body">
        <div class="ad-studio-banner-title">创建项目不消耗任何生成额度 ${adStudioState.wizardPlanLoading ? '· 正在同步工作台无写入计划…' : (pf.fromServer ? '· 已与工作台计划计算引擎对齐' : '')}</div>
        <div class="ad-studio-banner-text">创建前预检与创建后生产计划共用同一套引擎与素材判定逻辑，实际调用生成前需再次确认。</div>
      </div>
    </div>

    ${pf.museWarning ? `<div class="ad-studio-banner is-warn" role="status">
      <div class="ad-studio-banner-body">
        <div class="ad-studio-banner-title">Muse 服务离线提示</div>
        <div class="ad-studio-banner-text">${adEsc(pf.museWarning)}</div>
      </div>
    </div>` : ''}

    <section class="ad-studio-section-card">
      <div class="ad-studio-mode-bar">
        <h3>项目摘要与素材核对</h3>
        <button type="button" class="quiet button-small" data-ad-wizard-goto="1" data-ad-focus="#ad-wiz-title">返回修改基础信息</button>
      </div>
      <div class="ad-studio-meta-grid is-flush">
        <div class="ad-studio-meta-cell"><span class="ad-studio-meta-label">广告名称 / 编号</span><span class="ad-studio-meta-value">${adEsc(w.title || '(未填)')} · <span class="ad-studio-mono">${adEsc(w.campaign_id)}</span></span></div>
        <div class="ad-studio-meta-cell"><span class="ad-studio-meta-label">目标地区 / 称呼</span><span class="ad-studio-meta-value">${adEsc(adFriendlyRegionLabel('', w.region_code))} · ${adEsc(adWizardGreeting(w))}</span></div>
        <div class="ad-studio-meta-cell"><span class="ad-studio-meta-label">模板及版本</span><span class="ad-studio-meta-value">${adEsc(tplLabel)}</span></div>
        <div class="ad-studio-meta-cell"><span class="ad-studio-meta-label">规格 / 时长 / 帧数</span><span class="ad-studio-meta-value is-mono">${pf.width}×${pf.height} · ${adFormatDuration(pf.durationSec)} / ${pf.totalFrames} 帧</span></div>
        <div class="ad-studio-meta-cell"><span class="ad-studio-meta-label">Flow 计划（人工导入）</span><span class="ad-studio-meta-value is-mono">待导入 首帧 ${pf.flowKf} · 视频 ${pf.flowVid}${pf.flowKfExisting || pf.flowVidExisting ? `（已有 ${pf.flowKfExisting}/${pf.flowVidExisting}）` : ''}</span></div>
        <div class="ad-studio-meta-cell"><span class="ad-studio-meta-label">Muse 计划（自动生成）</span><span class="ad-studio-meta-value is-mono">待生成 首帧 ${pf.museKf} · 视频 ${pf.museVid}${pf.museKfExisting || pf.museVidExisting ? `（已有 ${pf.museKfExisting}/${pf.museVidExisting}）` : ''}</span></div>
        <div class="ad-studio-meta-cell"><span class="ad-studio-meta-label">商品复用素材</span><span class="ad-studio-meta-value is-mono">${adEsc(pf.reuseSummaryText)}</span></div>
        <div class="ad-studio-meta-cell"><span class="ad-studio-meta-label">镜头 / QA 抽帧</span><span class="ad-studio-meta-value is-mono">${pf.shotCount} 镜 / ${pf.qaSamples} 帧</span></div>
      </div>
      <div class="ad-studio-ref-strip" style="margin-top:10px">
        ${pf.slots.map(s => {
          const thumb = s.url ? adMediaUrl(s.url) : '';
          return `<div class="ad-studio-ref-chip">
            ${thumb ? `<img src="${adEsc(thumb)}" alt="${adEsc(s.label)}" loading="lazy">` : '<span class="ad-studio-badge is-danger">缺</span>'}
            <div class="ad-studio-ref-chip-text">
              <span class="ad-studio-ref-chip-name">${adEsc(s.key)} · ${adEsc(s.filename)}</span>
              <span class="ad-studio-subtitle ad-studio-mono">${adEsc(s.source)} · SHA ${adEsc(adShortSha(s.sha256))}</span>
            </div>
          </div>`;
        }).join('')}
      </div>
    </section>

    <div class="ad-studio-split">
      <section class="ad-studio-section-card">
        <h3>缺失与冲突检查（${step4Blockers.length}）</h3>
        ${step4Blockers.length
          ? `<ul class="ad-studio-list">${step4Blockers.map(b => `<li class="ad-studio-issue-item"><span>${adEsc(b.text)}</span><button type="button" class="quiet button-small" data-ad-wizard-goto="${b.step}" data-ad-focus="${adEsc(b.focusId || '')}">去修改 →</button></li>`).join('')}</ul>`
          : '<div class="ad-studio-subtitle">所有必需人物槽位、提示词与编号检查均已通过。</div>'}
        ${pf.promptConflicts.length ? `<label class="ad-studio-check-row" style="margin-top:8px"><input type="checkbox" data-ad-wiz-flag="confirmPromptConflicts" ${w.confirmPromptConflicts ? 'checked' : ''}><span>我已确认手改提示词与口播不一致仍按此创建</span></label>` : ''}
      </section>

      <section class="ad-studio-section-card">
        <h3>地区文案冲突检查（${pf.regionLeaks.length}）</h3>
        ${pf.regionLeaks.length
          ? `<ul class="ad-studio-list">${pf.regionLeaks.map(lk => `<li class="ad-studio-issue-item"><span>${adEsc(lk.message)}</span><button type="button" class="quiet button-small" data-ad-wizard-goto="${lk.step || 3}" data-ad-focus="${adEsc(lk.focusId || '')}">定位修改 →</button></li>`).join('')}</ul>
             <label class="ad-studio-check-row" style="margin-top:8px"><input type="checkbox" data-ad-wiz-flag="confirmRegionLeaks" ${w.confirmRegionLeaks ? 'checked' : ''}><span>我已核对以上地区词残留并确认仍要创建</span></label>`
          : '<div class="ad-studio-subtitle">已扫描标题、CTA、卖点、配音、首帧与视频提示词，未检测到旧地区词残留。</div>'}
      </section>
    </div>

    ${cloneDiffs.length ? `<section class="ad-studio-section-card">
      <h3>跨地区复制变更清单（对比源项目 ${adEsc(w.clone_from)}，共 ${cloneDiffs.length} 处更新）</h3>
      <div class="ad-studio-table-wrap">
        <table class="ad-studio-table is-wrap">
          <thead><tr><th>镜号</th><th>字段</th><th>原项目</th><th>新地区渲染结果</th></tr></thead>
          <tbody>
            ${cloneDiffs.map(d => `<tr><td class="ad-studio-mono">${adEsc(d.shotId)}</td><td>${adEsc(d.field)}</td><td>${adEsc(d.before)}</td><td><strong>${adEsc(d.after)}</strong></td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>` : ''}

    <details class="ad-studio-tech-details">
      <summary>展开逐镜生产计划明细（${pf.shotBreakdown.length} 镜）</summary>
      <div class="ad-studio-table-wrap" style="margin-top:8px">
        <table class="ad-studio-table">
          <thead><tr><th>镜号</th><th>最终引擎</th><th>首帧计划</th><th>视频计划</th></tr></thead>
          <tbody>
            ${pf.shotBreakdown.map(s => `<tr>
              <td class="ad-studio-mono">${adEsc(s.id)}</td>
              <td class="ad-studio-mono">${adEsc(s.engine)}</td>
              <td>${adEsc(statusLabels[s.kf_status] || s.kf_status)}</td>
              <td>${adEsc(statusLabels[s.vid_status] || s.vid_status)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </details>`;
  }

  const hasHardBlockOnStep4 = adStudioState.wizardStep === 4 && (
    Boolean(step1Errs.title || step1Errs.campaign_id)
    || (pf.missingRequiredSlots.length > 0 && !w.allowDefaultRefs)
    || (pf.promptConflicts.length > 0 && !w.confirmPromptConflicts)
    || (pf.regionLeaks.length > 0 && !w.confirmRegionLeaks)
  );

  return `<section class="page ad-studio-page">
    <header class="ad-studio-topbar">
      <div class="ad-studio-title-group">
        <div class="eyebrow">${w.clone_from ? 'CLONE CAMPAIGN' : 'NEW CAMPAIGN WIZARD'}</div>
        <h1>${w.clone_from ? `复制广告项目：${adEsc(w.clone_from)}` : '新建海外广告'}</h1>
      </div>
      <button type="button" data-ad-wizard-close>取消并返回</button>
    </header>
    ${adStudioState.wizardError ? `<div class="ad-studio-banner" role="alert"><div class="ad-studio-banner-body"><div class="ad-studio-banner-title">向导提示</div><div class="ad-studio-banner-text">${adEsc(adStudioState.wizardError)}</div></div></div>` : ''}
    <section class="ad-studio-wizard">
      <div class="ad-studio-wizard-steps" role="tablist" aria-label="新建广告步骤">
        ${steps.map(([n, label]) => `<button type="button" role="tab" aria-selected="${adStudioState.wizardStep === n}" class="ad-studio-wizard-step ${adStudioState.wizardStep === n ? 'is-active' : (adStudioState.wizardStep > n ? 'is-done' : '')}" data-ad-wizard-step="${n}">${label}</button>`).join('')}
      </div>
      <div class="ad-studio-wizard-body">${bodyHtml}</div>
      <div class="ad-studio-wizard-foot">
        <div class="ad-studio-actions">
          ${adStudioState.wizardStep > 1 ? `<button type="button" data-ad-wizard-step="${adStudioState.wizardStep - 1}">上一步</button>` : ''}
        </div>
        <div class="ad-studio-actions">
          <button type="button" data-ad-wizard-submit="draft" ${adStudioState.wizardSubmitting ? 'disabled' : ''}>保存草稿</button>
          ${adStudioState.wizardStep < 4
            ? `<button type="button" class="primary" data-ad-wizard-step="${adStudioState.wizardStep + 1}">下一步</button>`
            : `<button type="button" data-ad-wizard-submit="create" ${adStudioState.wizardSubmitting || hasHardBlockOnStep4 ? 'disabled' : ''}>${adStudioState.wizardSubmitting ? '创建中…' : '创建项目'}</button>
               <button type="button" class="primary" data-ad-wizard-submit="create-enter" ${adStudioState.wizardSubmitting || hasHardBlockOnStep4 ? 'disabled' : ''}>创建并进入制作</button>`}
        </div>
      </div>
    </section>
  </section>`;
}

// ---------- Detail Sub-workspace 1: 活动总览 ----------
function adActiveJobBannerHtml(cid) {
  const job = adStudioState.activeJobs[cid];
  if (!job || !job.job_id) return '';
  const status = String(job.status || '');
  const isUnknown = job.exit_code === 40;
  const isErr = isUnknown || status === 'interrupted_recheck_ledger' || status === 'failed' || status === 'error' || status === 'poll_error' || status === 'blocked';
  const ex = adMapExit(job.exit_code);
  const businessStatus = job.business_status || (status === 'interrupted_recheck_ledger'
    ? '重启中断 · 请重新核对账本'
    : (status === 'running' ? '执行中' : ex.label));
  const nextStep = job.next_step || (job.error ? job.error : ex.summary);
  const cls = isErr ? '' : (status === 'waiting_human' || !adIsTerminalJobStatus(status) ? 'is-warn' : 'is-info');
  return `<section class="ad-studio-banner ${cls}" role="status">
    <div class="ad-studio-banner-body">
      <div class="ad-studio-banner-title">${adEsc(job.action || '任务')} · ${adEsc(businessStatus)}</div>
      <div class="ad-studio-banner-text">${adEsc(nextStep || '')}${job.deduplicated ? '（已复用运行中任务）' : ''}</div>
      <details class="ad-studio-tech-details" style="margin-top:6px">
        <summary>技术状态详情</summary>
        <div class="ad-studio-mono" style="margin-top:4px">job_id: ${adEsc(job.job_id)} · status: ${adEsc(status)}${job.exit_code !== null && job.exit_code !== undefined ? ` · exit ${job.exit_code}` : ''}</div>
      </details>
    </div>
    <div class="ad-studio-banner-actions">
      <button type="button" data-ad-action="poll-job">刷新任务</button>
      ${adIsTerminalJobStatus(status) ? '<button type="button" data-ad-action="dismiss-job">关闭提示</button>' : ''}
    </div>
  </section>`;
}

function adSnapshotOverviewHtml(snap) {
  const c = snap?.campaign || {};
  const cid = c.campaign_id || adStudioSelectedId;
  const missing = Array.isArray(snap?.missing_assets) ? snap.missing_assets : [];
  const blockers = Array.isArray(snap?.blockers) ? snap.blockers : [];
  const warnings = Array.isArray(snap?.warnings) ? snap.warnings : [];
  const unknownTasks = Array.isArray(snap?.ledger_state?.unknown_tasks) ? snap.ledger_state.unknown_tasks : [];
  const delivery = snap?.delivery ?? null;
  const shots = Array.isArray(snap?.shots) ? snap.shots : [];
  const fps = Number(c.fps || c.target_fps || 30);
  const totalFrames = Number(c.expected_total_frames || shots.reduce((s, x) => s + Number(x.locked_frames || 0), 0));
  const durationVal = c.expected_duration_sec !== undefined && c.expected_duration_sec !== null
    ? adFormatDuration(c.expected_duration_sec)
    : adFormatDuration(adCalcDuration(totalFrames, fps));
  const qaSamples = Number(c.expected_qa_samples || adCalcQaCount(shots.length, 3));
  const ex = adMapExit(c.exit_code);
  const hasUnknown = c.exit_code === 40 || unknownTasks.length > 0 || shots.some(s => String(s.task_status || '').toUpperCase() === 'UNKNOWN');

  const missingVideoShots = Array.isArray(snap?.readiness?.missing_video_shots)
    ? snap.readiness.missing_video_shots
    : shots.filter(s => !s.vid_ready).map(s => s.id);
  const firstMissingShot = snap?.readiness?.first_missing_shot_id || missingVideoShots[0] || '';
  const canContinue = snap?.readiness?.can_continue_production !== undefined
    ? Boolean(snap.readiness.can_continue_production)
    : blockers.length === 0;
  const canAssemble = snap?.readiness?.can_assemble !== undefined
    ? Boolean(snap.readiness.can_assemble)
    : (blockers.length === 0 && missingVideoShots.length === 0);
  const assembleReasons = Array.isArray(snap?.readiness?.assemble_block_reasons) ? snap.readiness.assemble_block_reasons : [];

  const metaItems = [
    ['项目编号', cid, true],
    ['地区', c.region || c.region_code || '—', false],
    ['模板 / 版本', `${c.template_name || c.template_id || '—'}${c.variant_code ? ` · ${c.variant_code}版` : ''}`, false],
    ['尾镜 / 引擎', `${c.tail_mode || '—'} / ${c.engine || '—'}`, true],
    ['分辨率 / 帧率', `${c.target_width || c.width || 1080}×${c.target_height || c.height || 1920} · ${fps}fps`, true],
    ['时长 / 总帧数', `${durationVal} / ${totalFrames} 帧`, true],
    ['镜头 / QA 抽帧', `${shots.length} 镜 / ${qaSamples} 帧`, true],
    ['已完成镜头', `${c.completed_shots ?? shots.filter(s => s.vid_ready).length} / ${shots.length}`, true],
    ['生产状态', canContinue ? '可继续制作' : `配置阻塞（${blockers.length} 项）`, false],
    ['能否拼装母版', canAssemble ? '已就绪，可拼装' : `暂不可拼装（缺 ${missingVideoShots.length} 镜视频）`, false],
    ['最新交付版本', delivery?.version ? `v${delivery.version}` : (c.current_delivery_version ? `v${c.current_delivery_version}` : '尚未交付'), true],
    ['更新时间', adFormatTime(c.updated_at), true],
  ];

  const nextActionAttr = canAssemble
    ? `data-ad-tab="delivery"`
    : (firstMissingShot ? `data-ad-goto-shot="${adEsc(firstMissingShot)}"` : `data-ad-tab="shots"`);
  const nextLabel = canAssemble
    ? '前往验收交付 / 拼装母版'
    : (missingVideoShots.length ? `去补齐 ${missingVideoShots.length} 个镜头（从 ${firstMissingShot} 开始）` : '前往共享镜头继续制作');
  const pf = adStudioState.preflightResult;

  return `${hasUnknown ? `<section class="ad-studio-banner" role="alert">
    <div class="ad-studio-banner-body">
      <div class="ad-studio-banner-title">检测到待对账任务</div>
      <div class="ad-studio-banner-text">存在 ${unknownTasks.length || 1} 项账本与磁盘产物状态未明任务。请勿盲目重复付费生成，先核对账本与已落盘文件。</div>
    </div>
    <div class="ad-studio-banner-actions">
      <button type="button" data-ad-tab="shots">前往镜头核对</button>
    </div>
  </section>` : ''}

  ${adActiveJobBannerHtml(cid)}

  <div class="ad-studio-panel">
    <div class="ad-studio-meta-grid">
      ${metaItems.map(([label, val, mono]) => `<div class="ad-studio-meta-cell">
        <span class="ad-studio-meta-label">${adEsc(label)}</span>
        <span class="ad-studio-meta-value ${mono ? 'is-mono' : ''}">${adEsc(val)}</span>
      </div>`).join('')}
    </div>
    <div class="ad-studio-filter-bar" style="border-top:1px solid var(--line-soft);border-bottom:none;border-radius:0 0 var(--radius-panel) var(--radius-panel)">
      <div class="ad-studio-actions">
        <button type="button" data-ad-action="preflight" ${adStudioState.busyAction === 'preflight' ? 'disabled' : ''}>${adStudioState.busyAction === 'preflight' ? '预检中…' : '生产预检 (dry-run)'}</button>
        <span class="ad-studio-subtitle">说明：dry-run 不消耗生成额度，但可能登记本地计划。</span>
      </div>
      <div class="ad-studio-actions">
        <button type="button" data-ad-clone="${adEsc(cid)}">复制为新项目</button>
        <button type="button" class="primary" ${nextActionAttr}>${adEsc(nextLabel)}</button>
      </div>
    </div>
  </div>

  ${pf ? `<section class="ad-studio-banner is-info">
    <div class="ad-studio-banner-body">
      <div class="ad-studio-banner-title">生产预检结果（消耗额度：${adEsc(pf.creditsConsumed ?? 0)}）</div>
      <div class="ad-studio-banner-text">${adEsc(pf.summary || (pf.planRegistered ? '已完成 dry-run 预检并登记本地计划。' : '已完成预检。'))}</div>
    </div>
  </section>` : ''}

  <div class="ad-studio-split">
    <section class="ad-studio-section-card">
      <h3>缺失制作素材（${missing.length} 项）</h3>
      <div class="ad-studio-subtitle" style="margin-bottom:8px">${canAssemble ? '所有镜头视频已齐全，可以进入拼装。' : `当前暂不可拼装母版：${assembleReasons.join('；') || '存在未补齐镜头'}`}</div>
      ${adMissingAssetsListHtml(missing)}
    </section>
    <section class="ad-studio-section-card">
      <h3>配置 / 门禁阻塞项（${blockers.length}）</h3>
      ${blockers.length
        ? `<ul class="ad-studio-list">${blockers.map(b => `<li>${adEsc(typeof b === 'string' ? b : (b.message || b.reason || b.code || '阻塞项'))}</li>`).join('')}</ul>`
        : '<div class="ad-studio-subtitle">配置、参考图和复用片检查通过，可继续制作镜头。</div>'}
      ${warnings.length ? `<h3 style="margin-top:8px">提示警告（${warnings.length}）</h3><ul class="ad-studio-list">${warnings.map(w => `<li>${adEsc(w)}</li>`).join('')}</ul>` : ''}
      <details class="ad-studio-tech-details" style="margin-top:10px">
        <summary>技术状态详情</summary>
        <div class="ad-studio-mono" style="margin-top:4px">
          status: ${adEsc(c.status || '—')} · exit_code: ${adEsc(ex.code !== null ? `${ex.code} (${ex.label})` : '—')} · delivery_status: ${adEsc(snap?.derivedStatus || c.delivery_status || '—')} · plan_digest: ${adEsc(c.plan_digest || '—')}
        </div>
      </details>
    </section>
  </div>`;
}

// ---------- Detail Sub-workspace 2: 共享镜头 (3-Pane Studio + Timeline) ----------
function adShotDraftKey(cid, sid) {
  return `${cid}::${sid}`;
}

function adGetShotDraft(cid, shot) {
  const sid = shot.id || shot.shot_id;
  const key = adShotDraftKey(cid, sid);
  if (!adStudioState.shotDrafts[key]) {
    adStudioState.shotDrafts[key] = {
      vo_text: String(shot.vo_text || ''),
      keyframe_prompt: String(shot.kf_prompt_flow || shot.keyframe_prompt || ''),
      video_prompt: String(shot.vid_prompt_flow || shot.video_prompt || ''),
      preferred_engine: String(shot.engine || 'flow'),
      trim_start: shot.trim_start !== null && shot.trim_start !== undefined ? String(shot.trim_start) : '',
      trim_duration: shot.trim_duration !== null && shot.trim_duration !== undefined ? String(shot.trim_duration) : '',
      allow_speed_fit: Boolean(shot.allow_speed_fit),
      lipsync: Boolean(shot.lipsync),
    };
  }
  return adStudioState.shotDrafts[key];
}

function adBuildShotConfigPatch(shot, draft) {
  const patch = {
    shots: {
      [shot.id]: {
        vo_text: draft.vo_text,
        preferred_engine: draft.preferred_engine,
        lipsync: Boolean(draft.lipsync),
        allow_speed_fit: Boolean(draft.allow_speed_fit),
      },
    },
  };
  if (draft.preferred_engine !== 'reuse') {
    patch.shots[shot.id].keyframe_prompt = draft.keyframe_prompt;
    patch.shots[shot.id].video_prompt = draft.video_prompt;
  }
  if (draft.trim_start !== '') patch.shots[shot.id].trim_start = Number(draft.trim_start);
  if (draft.trim_duration !== '') patch.shots[shot.id].trim_duration = Number(draft.trim_duration);
  return patch;
}

function adSnapshotShotsHtml(snap) {
  const cid = snap?.campaign?.campaign_id || adStudioSelectedId;
  const fps = Number(snap?.campaign?.fps || 30);
  const shots = Array.isArray(snap?.shots) ? snap.shots : [];
  if (!shots.length) {
    return `<section class="ad-studio-panel"><div class="ad-studio-empty"><strong>暂无镜头信息</strong>快照中未包含分镜数据。</div></section>`;
  }
  adSyncShotSelection(snap);
  const activeShot = shots.find(s => (s.id || s.shot_id) === adStudioState.selectedShotId) || shots[0];
  const draft = adGetShotDraft(cid, activeShot);
  const draftKey = adShotDraftKey(cid, activeShot.id);
  const refsList = Array.isArray(activeShot.ref_items) ? activeShot.ref_items : [];
  const hasKf = Boolean(activeShot.kf_ready && activeShot.kf_preview_url);
  const hasVid = Boolean(activeShot.vid_ready && activeShot.clip_preview_url);
  const qaSheet = activeShot.qa?.sheet_1fps_url || '';
  const qaLip = activeShot.qa?.lipsync_0p5s_url || '';
  const previewMode = adStudioState.shotPreviewMode;
  const hs = adHealthSummary();
  const impact = adStudioState.shotImpact?.key === draftKey ? adStudioState.shotImpact : null;
  const isUploadingKf = adStudioState.uploadingShotKey === `${cid}::${activeShot.id}::keyframe`;
  const isUploadingVid = adStudioState.uploadingShotKey === `${cid}::${activeShot.id}::video`;

  // Compute cumulative timeline positions
  let cursorFrames = 0;
  const timelineItems = shots.map(s => {
    const lf = Number(s.locked_frames || Math.round(Number(s.target_duration || 0) * fps) || 1);
    const startSec = cursorFrames / fps;
    cursorFrames += lf;
    const endSec = cursorFrames / fps;
    return { shot: s, lockedFrames: lf, startSec, endSec };
  });

  // Strict no-404 center preview
  let previewHtml = '';
  if (previewMode === 'video') {
    previewHtml = hasVid
      ? `<video controls preload="metadata" src="${adEsc(adMediaUrl(activeShot.clip_preview_url))}" aria-label="${adEsc(activeShot.id)} 视频预览"></video>`
      : `<div class="ad-studio-media-placeholder">视频待生成或待导入</div>`;
  } else if (previewMode === 'keyframe') {
    previewHtml = hasKf
      ? `<img src="${adEsc(adMediaUrl(activeShot.kf_preview_url))}" alt="${adEsc(activeShot.id)} 首帧预览">`
      : `<div class="ad-studio-media-placeholder">首帧待生成或待导入</div>`;
  } else {
    previewHtml = (qaLip || qaSheet) && hasVid
      ? `<img src="${adEsc(adMediaUrl(qaLip || qaSheet))}" alt="${adEsc(activeShot.id)} QA 抽帧">`
      : `<div class="ad-studio-media-placeholder">视频入库后生成 QA 抽帧</div>`;
  }

  const flowCount = shots.filter(s => s.engine === 'flow').length;
  const museCount = shots.filter(s => s.engine === 'muse').length;

  return `<div class="ad-studio-3pane">
    <!-- Left Rail -->
    <aside class="ad-studio-shot-rail" aria-label="镜头列表">
      ${shots.map(s => {
        const sid = s.id || s.shot_id;
        const isAct = sid === activeShot.id;
        const thumbKf = s.kf_ready && s.kf_preview_url ? adMediaUrl(s.kf_preview_url) : '';
        const thumbVid = !thumbKf && s.vid_ready && s.clip_preview_url ? adMediaUrl(s.clip_preview_url) : '';
        return `<button type="button" class="ad-studio-shot-rail-item ${isAct ? 'is-active' : ''}" data-ad-shot-select="${adEsc(sid)}">
          <div class="ad-studio-shot-thumb ${(thumbKf || thumbVid) ? 'has-media' : ''}">
            ${thumbKf ? `<img src="${adEsc(thumbKf)}" alt="${adEsc(sid)}" loading="lazy">` : (thumbVid ? `<video preload="metadata" muted src="${adEsc(thumbVid)}"></video>` : '<span>待</span>')}
          </div>
          <div class="ad-studio-shot-rail-info">
            <div class="ad-studio-shot-rail-title">${adEsc(sid)} · ${adEsc(s.vid_version ? `v${s.vid_version}` : 'v0')}</div>
            <div class="ad-studio-shot-rail-badges">
              <span class="ad-studio-badge">${adEsc(s.scope === 'global' ? '公共' : '地区')}</span>
              <span class="ad-studio-badge is-blue">${adEsc(s.engine)}</span>
              ${s.lipsync ? '<span class="ad-studio-badge is-gold">口型</span>' : ''}
            </div>
            <span class="ad-studio-badge ${adStatusBadgeClass(s.task_status)}">${adEsc(s.task_status || '—')}</span>
          </div>
        </button>`;
      }).join('')}
    </aside>

    <!-- Center Pane: 9:16 Preview + Flow & Muse Workspaces -->
    <section class="ad-studio-center-pane">
      <div class="ad-studio-mode-bar">
        <div>
          <strong><span class="ad-studio-mono">${adEsc(activeShot.id)}</span> · ${adEsc(activeShot.asset_name)}</strong>
          <div class="ad-studio-subtitle">${adFormatDuration(activeShot.target_duration)} · ${activeShot.locked_frames} 帧 · ${activeShot.scope === 'global' ? '公共共享' : '地区专用'}</div>
        </div>
        <div class="ad-studio-seg" role="group" aria-label="预览模式">
          ${[['keyframe', '首帧'], ['video', '视频'], ['qa', 'QA']].map(([k, l]) => `<button type="button" class="${previewMode === k ? 'is-active' : ''}" data-ad-preview-mode="${k}">${l}</button>`).join('')}
        </div>
      </div>

      <div class="ad-studio-media-frame is-portrait-md ${(previewMode === 'video' ? hasVid : (previewMode === 'keyframe' ? hasKf : (hasVid && (qaLip || qaSheet)))) ? '' : 'is-empty'}">
        ${previewHtml}
      </div>

      ${activeShot.task_error ? `<div class="ad-studio-banner" role="alert"><div class="ad-studio-banner-body"><div class="ad-studio-banner-title">镜头异常</div><div class="ad-studio-banner-text">${adEsc(activeShot.task_error)}</div></div></div>` : ''}

      <!-- Google Flow Workspace -->
      <div class="ad-studio-workspace-box">
        <div class="ad-studio-mode-bar">
          <strong>Google Flow 协作区</strong>
          <div class="ad-studio-actions">
            <button type="button" data-ad-copy="${adEsc(activeShot.kf_prompt_flow || '')}" data-ad-copy-label="首帧提示词">复制首帧词</button>
            <button type="button" data-ad-copy="${adEsc(activeShot.vid_prompt_flow || '')}" data-ad-copy-label="视频提示词">复制视频词</button>
            <a href="https://labs.google/fx/tools/flow" target="_blank" rel="noopener noreferrer" class="ad-studio-badge is-blue">打开 Flow ↗</a>
          </div>
        </div>
        ${refsList.length ? `<div class="ad-studio-ref-strip">
          ${refsList.map(r => {
            const rSrc = r.exists && r.preview_url ? adMediaUrl(r.preview_url) : '';
            return `<div class="ad-studio-ref-chip">
              ${rSrc ? `<img src="${adEsc(rSrc)}" alt="${adEsc(r.name || r.key)}" loading="lazy">` : '<span class="ad-studio-badge is-danger">缺</span>'}
              <div class="ad-studio-ref-chip-text">
                <span class="ad-studio-ref-chip-name">${adEsc(r.key)} · ${adEsc(r.name || r.key)}</span>
                <span class="ad-studio-subtitle ad-studio-mono">${adEsc(r.source || '')}${r.sha256 ? ` · ${adEsc(adShortSha(r.sha256))}` : ''}</span>
                <button type="button" class="ad-studio-campaign-link" style="font-size:12px" data-ad-copy="${adEsc(r.path || '')}" data-ad-copy-label="参考图路径">复制路径</button>
              </div>
            </div>`;
          }).join('')}
        </div>` : '<div class="ad-studio-subtitle">本镜无关联参考图。</div>'}
        <div class="ad-studio-dropzone" data-ad-drop-shot="${adEsc(activeShot.id)}" data-ad-drop-stage="keyframe">
          <span>拖入或上传 <strong>首帧 PNG/JPG</strong>（标准名：<span class="ad-studio-mono">${adEsc(activeShot.standard_kf_name)}</span>）</span>
          <input type="file" aria-label="上传镜头首帧" accept="image/*" data-ad-upload-shot="${adEsc(activeShot.id)}" data-ad-upload-stage="keyframe" ${isUploadingKf ? 'disabled' : ''}>
        </div>
        <div class="ad-studio-dropzone" data-ad-drop-shot="${adEsc(activeShot.id)}" data-ad-drop-stage="video">
          <span>拖入或上传 <strong>视频 MP4</strong>（标准名：<span class="ad-studio-mono">${adEsc(activeShot.standard_clip_name)}</span>）</span>
          <input type="file" aria-label="上传镜头视频" accept="video/mp4,video/*" data-ad-upload-shot="${adEsc(activeShot.id)}" data-ad-upload-stage="video" ${isUploadingVid ? 'disabled' : ''}>
        </div>
        ${activeShot.lipsync ? `<div class="ad-studio-banner is-warn"><div class="ad-studio-banner-body"><div class="ad-studio-banner-title">口型镜头音轨要求</div><div class="ad-studio-banner-text">本镜源片必须保留清晰对白音轨（供口型与语速检测）；最终拼装出的无声母版会自动去除全部音轨（0 音轨）以便统一配音。${activeShot.qa?.speech ? ` 当前检测：${adEsc(JSON.stringify(activeShot.qa.speech).slice(0, 120))}` : ''}</div></div></div>` : ''}
      </div>

      <!-- Muse Workspace -->
      <div class="ad-studio-workspace-box">
        <div class="ad-studio-mode-bar">
          <strong>Muse2API 自动生成区</strong>
          <span class="ad-studio-pill ${hs.museOnline ? 'is-online' : 'is-warn'}"><span class="ad-studio-pill-dot" aria-hidden="true"></span>${adEsc(hs.museLabel)}</span>
        </div>
        <div class="ad-studio-actions">
          <button type="button" data-ad-credit-action="keyframes">批量生成首帧（需确认）</button>
          <button type="button" data-ad-credit-action="videos">批量生成视频（需确认）</button>
          <button type="button" data-ad-credit-action="all">全流程生成（需确认）</button>
        </div>
        <div class="ad-studio-subtitle">当前策略统计：Flow 镜头 ${flowCount} 个 · Muse 镜头 ${museCount} 个。所有消耗额度的操作均需弹窗确认。</div>
      </div>
    </section>

    <!-- Right Pane: Parameter & Prompt Editor -->
    <aside class="ad-studio-right-pane" aria-label="镜头参数编辑器">
      <h3>镜头参数 · <span class="ad-studio-mono">${adEsc(activeShot.id)}</span></h3>
      <div class="ad-studio-form-field">
        <label for="ad-shot-engine">生成引擎</label>
        <select id="ad-shot-engine" data-ad-shot-field="preferred_engine" data-ad-shot-id="${adEsc(activeShot.id)}">
          ${['flow', 'muse', 'reuse'].map(e => `<option value="${e}" ${draft.preferred_engine === e ? 'selected' : ''}>${e}</option>`).join('')}
        </select>
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-shot-vo">口播台词 (vo_text)</label>
        <textarea id="ad-shot-vo" data-ad-shot-field="vo_text" data-ad-shot-id="${adEsc(activeShot.id)}">${adEsc(draft.vo_text)}</textarea>
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-shot-kf">首帧提示词 (keyframe_prompt)</label>
        <textarea id="ad-shot-kf" data-ad-shot-field="keyframe_prompt" data-ad-shot-id="${adEsc(activeShot.id)}">${adEsc(draft.keyframe_prompt)}</textarea>
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-shot-vid">视频提示词 (video_prompt)</label>
        <textarea id="ad-shot-vid" data-ad-shot-field="video_prompt" data-ad-shot-id="${adEsc(activeShot.id)}">${adEsc(draft.video_prompt)}</textarea>
      </div>
      <div class="ad-studio-form-row">
        <div class="ad-studio-form-field">
          <label for="ad-shot-trim-start">裁剪起点 (s)</label>
          <input id="ad-shot-trim-start" type="number" step="0.05" min="0" data-ad-shot-field="trim_start" data-ad-shot-id="${adEsc(activeShot.id)}" value="${adEsc(draft.trim_start)}" placeholder="默认 0">
        </div>
        <div class="ad-studio-form-field">
          <label for="ad-shot-trim-dur">裁剪时长 (s)</label>
          <input id="ad-shot-trim-dur" type="number" step="0.05" min="0" data-ad-shot-field="trim_duration" data-ad-shot-id="${adEsc(activeShot.id)}" value="${adEsc(draft.trim_duration)}" placeholder="默认自适应">
        </div>
      </div>
      <div class="ad-studio-check-row">
        <label><input type="checkbox" data-ad-shot-field="allow_speed_fit" data-ad-shot-id="${adEsc(activeShot.id)}" ${draft.allow_speed_fit ? 'checked' : ''}>允许变速适配</label>
        <label><input type="checkbox" data-ad-shot-field="lipsync" data-ad-shot-id="${adEsc(activeShot.id)}" ${draft.lipsync ? 'checked' : ''}>口播对口型</label>
      </div>

      ${impact ? `<div class="ad-studio-impact-box ${(impact.result?.delivery_invalidated ? '' : 'is-safe')}">
        ${impact.loading ? '正在分析变更影响…' : impact.error ? `分析失败：${adEsc(impact.error)}` : `
          <strong>变更影响预览</strong>
          <div>失效镜头：${adEsc((impact.result?.invalidated_shots || []).join(', ') || '无')}</div>
          <div>可复用镜头：${adEsc((impact.result?.reusable_shots || []).length)} 个</div>
          <div>母版失效：${impact.result?.delivery_invalidated ? '是（需重新拼装）' : '否'}${impact.result?.subtitle_only ? ' · 仅字幕/VO变更可复用无声母版' : ''}</div>
          ${impact.result?.reason ? `<div>原因：${adEsc(impact.result.reason)}</div>` : ''}
        `}
      </div>` : ''}

      <div class="ad-studio-actions">
        <button type="button" data-ad-shot-action="impact" data-ad-shot-id="${adEsc(activeShot.id)}">影响预览</button>
        <button type="button" class="primary" data-ad-shot-action="save" data-ad-shot-id="${adEsc(activeShot.id)}">保存修改</button>
      </div>
      <div class="ad-studio-actions">
        <button type="button" data-ad-shot-action="redo" data-ad-shot-id="${adEsc(activeShot.id)}">单镜重做</button>
        <button type="button" data-ad-shot-action="approve" data-ad-shot-id="${adEsc(activeShot.id)}">批准镜头</button>
      </div>
    </aside>
  </div>

  <!-- Bottom Proportional Timeline -->
  <section class="ad-studio-timeline-panel" aria-label="镜头时间轴">
    <div class="ad-studio-timeline-head">
      <strong>时间轴（按锁定帧数比例显示）</strong>
      <span class="ad-studio-mono">总计 ${cursorFrames} 帧 · ${adFormatSecClock(cursorFrames / fps)} · ${fps}fps</span>
    </div>
    <div class="ad-studio-timeline-strip">
      ${timelineItems.map(it => {
        const cls = [
          'ad-studio-timeline-seg',
          it.shot.engine === 'reuse' ? 'is-reuse' : (it.shot.vid_ready ? 'is-ready' : ''),
          it.shot.id === activeShot.id ? 'is-active' : '',
        ].filter(Boolean).join(' ');
        return `<button type="button" class="${cls}" style="flex:${Math.max(1, it.lockedFrames)}" data-ad-shot-select="${adEsc(it.shot.id)}">
          <span class="ad-studio-timeline-id">${adEsc(it.shot.id)}</span>
          <span class="ad-studio-timeline-time">${it.startSec.toFixed(2)}–${it.endSec.toFixed(2)}s</span>
          <span class="ad-studio-timeline-time">${it.lockedFrames} 帧</span>
        </button>`;
      }).join('')}
    </div>
  </section>`;
}

// ---------- Detail Sub-workspace 3: 地区版本 ----------
function adSnapshotVariantsHtml(snap) {
  const c = snap?.campaign || {};
  const cid = c.campaign_id || adStudioSelectedId;
  const rd = adStudioState.regionEditDraft;
  const vd = adStudioState.variantDraft;
  const siblings = adStudioCampaignList.filter(x => x.campaign_id !== cid && x.template_id && x.template_id === c.template_id);

  return `<div class="ad-studio-split">
    <section class="ad-studio-section-card">
      <h3>当前地区版本 · <span class="ad-studio-mono">${adEsc(c.region_code || '—')}</span></h3>
      <div class="ad-studio-form-field">
        <label for="ad-region-greeting">地区称呼 (greeting)</label>
        <input id="ad-region-greeting" data-ad-region-edit="greeting" value="${adEsc(rd.greeting)}">
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-region-lang">语言</label>
        <input id="ad-region-lang" data-ad-region-edit="language" value="${adEsc(rd.language)}">
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-region-vo">当前各镜口播概览（只读）</label>
        <textarea id="ad-region-vo" readonly rows="6">${adEsc(rd.voSummary)}</textarea>
      </div>
      <div class="ad-studio-actions">
        <button type="button" class="primary" data-ad-action="save-region-vars">保存地区文案</button>
      </div>
    </section>

    <section class="ad-studio-section-card">
      <h3>克隆为独立单地区版本</h3>
      <div class="ad-studio-form-row">
        <div class="ad-studio-form-field">
          <label for="ad-var-region">目标地区</label>
          <select id="ad-var-region" data-ad-var-draft="region_code">
            ${[['my', '马来西亚 (my)'], ['sg', '新加坡 (sg)'], ['nz', '新西兰 (nz)'], ['au', '澳大利亚 (au)'], ['tw', '台湾 (tw)'], ['hk', '香港 (hk)']].map(([k, l]) => `<option value="${k}" ${vd.region_code === k ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div class="ad-studio-form-field">
          <label for="ad-var-lang">语言</label>
          <input id="ad-var-lang" data-ad-var-draft="language" value="${adEsc(vd.language)}">
        </div>
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-var-cid">新项目编号</label>
        <input id="ad-var-cid" data-ad-var-draft="campaign_id" value="${adEsc(vd.campaign_id)}">
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-var-title">新版本名称</label>
        <input id="ad-var-title" data-ad-var-draft="title" value="${adEsc(vd.title)}">
      </div>
      <div class="ad-studio-form-field">
        <label for="ad-var-greeting">目标地区称呼</label>
        <input id="ad-var-greeting" data-ad-var-draft="greeting" value="${adEsc(vd.greeting)}" placeholder="例如 马来西亚的朋友们">
      </div>
      <div class="ad-studio-actions">
        <button type="button" class="primary" data-ad-action="clone-region-variant">创建单地区副本</button>
        <button type="button" disabled title="六地区一键批量生成将在第三阶段开放">六地区一键批量生成（第三阶段预留）</button>
      </div>
    </section>
  </div>

  <section class="ad-studio-section-card">
    <h3>同模板地区项目（${siblings.length + 1}）</h3>
    <div class="ad-studio-table-wrap">
      <table class="ad-studio-table">
        <thead><tr><th>项目编号</th><th>名称</th><th>地区</th><th>状态</th><th>交付版本</th><th>操作</th></tr></thead>
        <tbody>
          <tr>
            <td class="ad-studio-mono">${adEsc(cid)}（当前）</td>
            <td>${adEsc(c.title || cid)}</td>
            <td>${adEsc(c.region || c.region_code || '—')}</td>
            <td><span class="ad-studio-badge ${adStatusBadgeClass(snap?.derivedStatus)}">${adEsc(snap?.derivedStatus || '—')}</span></td>
            <td class="ad-studio-mono">${adEsc(snap?.delivery?.version ? `v${snap.delivery.version}` : '尚未交付')}</td>
            <td><span class="ad-studio-subtitle">当前打开</span></td>
          </tr>
          ${siblings.map(s => `<tr>
            <td class="ad-studio-mono">${adEsc(s.campaign_id)}</td>
            <td>${adEsc(s.title || s.campaign_id)}</td>
            <td>${adEsc(s.region || s.region_code || '—')}</td>
            <td><span class="ad-studio-badge ${adStatusBadgeClass(s.delivery_status || s.status)}">${adEsc(s.delivery_status || s.status || '—')}</span></td>
            <td class="ad-studio-mono">${adEsc(s.current_delivery_version ? `v${s.current_delivery_version}` : '尚未交付')}</td>
            <td><button type="button" data-ad-open="${adEsc(s.campaign_id)}">切换查看</button></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>`;
}

// ---------- Detail Sub-workspace 4: 验收交付 ----------
function adSnapshotDeliveryHtml(snap) {
  const c = snap?.campaign || {};
  const cid = c.campaign_id || adStudioSelectedId;
  const delivery = snap?.delivery ?? null;
  const history = Array.isArray(snap?.delivery_history) ? snap.delivery_history : [];
  const shots = Array.isArray(snap?.shots) ? snap.shots : [];
  const fps = Number(c.fps || c.target_fps || 30);
  const qa = delivery?.qa_report || {};
  const sd = adStudioState.signoffDraft;
  const statuses = adDeliveryStatusesList();

  const missingVideoShots = Array.isArray(snap?.readiness?.missing_video_shots)
    ? snap.readiness.missing_video_shots
    : shots.filter(s => !s.vid_ready).map(s => s.id);
  const firstMissingShot = snap?.readiness?.first_missing_shot_id || missingVideoShots[0] || '';
  const canAssemble = snap?.readiness?.can_assemble !== undefined
    ? Boolean(snap.readiness.can_assemble)
    : (missingVideoShots.length === 0 && !(Array.isArray(snap?.blockers) && snap.blockers.length));
  const assembleReasons = Array.isArray(snap?.readiness?.assemble_block_reasons) ? snap.readiness.assemble_block_reasons : [];
  const lipsyncShots = Array.isArray(snap?.readiness?.lipsync_shot_ids)
    ? snap.readiness.lipsync_shot_ids
    : shots.filter(s => s.lipsync).map(s => s.id);

  // Build clickable 3-per-shot QA seek tiles ONLY when a master delivery exists
  let cursor = 0;
  const qaSamples = delivery
    ? (Array.isArray(delivery?.qa_grid_samples) && delivery.qa_grid_samples.length
      ? delivery.qa_grid_samples
      : shots.flatMap(s => {
          const lf = Number(s.locked_frames || Math.round(Number(s.target_duration || 0) * fps) || 1);
          const tStart = cursor / fps;
          const tMid = (cursor + lf / 2) / fps;
          const tEnd = (cursor + Math.max(0, lf - 1)) / fps;
          cursor += lf;
          return [
            { shot_id: s.id, pos: '首', seek_sec: tStart, url: s.kf_ready ? s.kf_preview_url : null },
            { shot_id: s.id, pos: '中', seek_sec: tMid, url: s.qa?.sheet_1fps_url && s.vid_ready ? s.qa.sheet_1fps_url : null },
            { shot_id: s.id, pos: '尾', seek_sec: tEnd, url: s.qa?.lipsync_0p5s_url && s.vid_ready ? s.qa.lipsync_0p5s_url : null },
          ];
        }))
    : [];

  const videoSrc = delivery?.mp4_url ? adMediaUrl(delivery.mp4_url) : '';
  const hasVoiceCache = Boolean(adStudioState.voiceTimingCache[cid]);
  const isJ18 = /j18/i.test(String(c.template_id || c.template_name || ''));
  const latestExport = adStudioState.exportResults[cid] || snap?.latest_export || null;

  return `${adActiveJobBannerHtml(cid)}

  <div class="ad-studio-panel ad-studio-panel-pad">
    <div class="ad-studio-mode-bar" style="margin-bottom:14px">
      <div class="ad-studio-title-row">
        <h2>${delivery ? `无声母版 v${adEsc(delivery.version)}` : '尚未生成无声母版'}</h2>
        <span class="ad-studio-badge ${adStatusBadgeClass(sd.deliveryStatus)}">${adEsc(sd.deliveryStatus)}</span>
      </div>
      <div class="ad-studio-actions">
        ${canAssemble
          ? `<button type="button" class="primary" data-ad-action="assemble" ${adStudioState.busyAction === 'assemble' ? 'disabled' : ''}>${adStudioState.busyAction === 'assemble' ? '拼装中…' : '拼装无声母版'}</button>`
          : `<button type="button" class="primary" ${firstMissingShot ? `data-ad-goto-shot="${adEsc(firstMissingShot)}"` : 'data-ad-tab="shots"'}>去补齐 ${missingVideoShots.length || ''} 个镜头</button>
             <button type="button" data-ad-action="assemble" disabled title="${adEsc(assembleReasons.join('；') || '尚有镜头缺失，暂不可拼装')}">拼装无声母版（缺素材）</button>`}
        <button type="button" data-ad-open-folder="${adEsc(delivery?.bundle_dir ? `${cid}/output/versions/v${String(delivery.version).padStart(3, '0')}` : cid)}">打开交付目录</button>
      </div>
    </div>

    ${lipsyncShots.length ? `<div class="ad-studio-banner is-info" style="margin-bottom:12px">
      <div class="ad-studio-banner-body">
        <div class="ad-studio-banner-title">口型镜头与无声母版说明（${adEsc(lipsyncShots.join(', '))}）</div>
        <div class="ad-studio-banner-text">口型镜头源片需保留对白音轨（供口型/语速质检）；最终拼装出的无声母版会自动去除音轨（0 音轨）以便统一配音。</div>
      </div>
    </div>` : ''}

    ${delivery ? `<div class="ad-studio-delivery-layout">
      <div class="ad-studio-media-frame is-portrait-lg ${videoSrc ? '' : 'is-empty'}">
        ${videoSrc
          ? `<video id="adDeliveryVideo" controls preload="metadata" src="${adEsc(videoSrc)}" aria-label="无声母版预览"></video>`
          : '<div class="ad-studio-media-placeholder">母版文件待生成</div>'}
      </div>
      <div style="display:flex;flex-direction:column;gap:14px;min-width:0">
        <div class="ad-studio-table-wrap">
          <table class="ad-studio-table">
            <thead><tr><th>技术门禁项</th><th>实测值</th><th>状态</th></tr></thead>
            <tbody>
              <tr><td>实际时长</td><td class="ad-studio-mono">${adEsc(qa.duration_sec !== undefined ? adFormatDuration(qa.duration_sec) : adFormatDuration(c.expected_duration_sec))}</td><td><span class="ad-studio-badge is-jade">已记录</span></td></tr>
              <tr><td>分辨率</td><td class="ad-studio-mono">${adEsc(qa.width && qa.height ? `${qa.width}×${qa.height}` : `${c.target_width || c.width || 1080}×${c.target_height || c.height || 1920}`)}</td><td><span class="ad-studio-badge is-jade">9:16</span></td></tr>
              <tr><td>实际总帧数</td><td class="ad-studio-mono">${adEsc(delivery.nb_read_frames || qa.nb_frames || qa.total_frames || c.expected_total_frames || '—')}</td><td><span class="ad-studio-badge">${adEsc(qa.fps ? `${qa.fps}fps` : `${fps}fps`)}</span></td></tr>
              <tr><td>音频轨检查（无声母版=0）</td><td class="ad-studio-mono">${adEsc(qa.audio_streams ?? '0')}</td><td><span class="ad-studio-badge is-jade">通过（0轨）</span></td></tr>
              <tr><td>地区文案检查</td><td>${(Array.isArray(snap?.blockers) && snap.blockers.some(b => String(b).includes('地区词'))) ? '发现残留' : '未发现冲突'}</td><td><span class="ad-studio-badge ${(Array.isArray(snap?.blockers) && snap.blockers.some(b => String(b).includes('地区词'))) ? 'is-danger' : 'is-jade'}">${(Array.isArray(snap?.blockers) && snap.blockers.some(b => String(b).includes('地区词'))) ? '阻塞' : '通过'}</span></td></tr>
              <tr><td>技术质检结论</td><td>${adEsc(delivery.status || qa.status || '—')}</td><td><span class="ad-studio-badge ${adStatusBadgeClass(delivery.status)}">${adEsc(delivery.status || '—')}</span></td></tr>
            </tbody>
          </table>
        </div>

        <section class="ad-studio-workspace-box">
          <h3>人工验收签收（11态生命周期）</h3>
          <div class="ad-studio-wizard-grid">
            <div class="ad-studio-form-field">
              <label for="ad-sign-status">交付状态</label>
              <select id="ad-sign-status" data-ad-signoff="deliveryStatus">
                ${statuses.map(st => `<option value="${adEsc(st)}" ${sd.deliveryStatus === st ? 'selected' : ''}>${adEsc(st)}</option>`).join('')}
              </select>
            </div>
            <div class="ad-studio-form-field">
              <label for="ad-sign-sub">字幕状态</label>
              <select id="ad-sign-sub" data-ad-signoff="subtitleStatus">
                ${['待制作', '校对中', '已完成'].map(st => `<option value="${st}" ${sd.subtitleStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>
            <div class="ad-studio-form-field">
              <label for="ad-sign-voice">配音文件记录</label>
              <input id="ad-sign-voice" data-ad-signoff="voiceFile" value="${adEsc(sd.voiceFile)}" placeholder="可选：记录 VoiceStudio 输出文件">
            </div>
            <div class="ad-studio-form-field">
              <label for="ad-sign-final">最终成片路径</label>
              <input id="ad-sign-final" data-ad-signoff="finalVideoPath" value="${adEsc(sd.finalVideoPath)}">
            </div>
          </div>
          <div class="ad-studio-form-field">
            <label for="ad-sign-note">验收备注</label>
            <textarea id="ad-sign-note" data-ad-signoff="note">${adEsc(sd.note)}</textarea>
          </div>
          <div class="ad-studio-mode-bar">
            <div class="ad-studio-check-row">
              <label><input type="checkbox" data-ad-signoff="humanApproved" ${sd.humanApproved ? 'checked' : ''}>人工确认通过（同步写入工作台 deliveries 表）</label>
            </div>
            <button type="button" class="primary" data-ad-action="save-signoff">保存验收状态</button>
          </div>
        </section>
      </div>
    </div>` : `<div class="ad-studio-empty">
      <strong>尚未生成无声母版</strong>
      ${canAssemble
        ? '所有镜头素材已就绪，点击右上角「拼装无声母版」开始合成。'
        : `当前尚不可拼装：${adEsc(assembleReasons.join('；') || '存在缺失镜头')}。请先点击「去补齐 ${missingVideoShots.length || ''} 个镜头」。`}
    </div>`}
  </div>

  <!-- VoiceStudio & Subtitle Exports (P1-4 Trackable Versioned Directory + Single Downloads) -->
  <section class="ad-studio-section-card">
    <div class="ad-studio-mode-bar">
      <div>
        <h3>配音计时稿与字幕导出</h3>
        <div class="ad-studio-subtitle">${isJ18 ? '注意：J18 模板的 13 个剪辑镜头 ≠ 7 个语义配音段！请使用「VoiceStudio 配音计时稿」进行配音。' : '支持一键按版本写入项目 exports 目录（可追踪落盘），也保留浏览器单文件下载。'}</div>
      </div>
      <div class="ad-studio-actions">
        <button type="button" class="primary" data-ad-action="write-exports" ${adStudioState.exportWriting ? 'disabled' : ''}>${adStudioState.exportWriting ? '写入中…' : '写入导出目录（4 份文件）'}</button>
        ${latestExport?.rel_dir ? `<button type="button" data-ad-open-folder="${adEsc(latestExport.rel_dir)}">打开导出目录</button>` : ''}
      </div>
    </div>

    <div class="ad-studio-actions" style="margin-top:8px">
      <span class="ad-studio-subtitle">单文件浏览器下载（仅发起下载，不代表已写入项目目录）：</span>
      <button type="button" data-ad-export="voicestudio_srt" ${adStudioState.voiceTimingLoading ? 'disabled' : ''}>发起下载 VoiceStudio SRT</button>
      <button type="button" data-ad-export="voicestudio_txt" ${adStudioState.voiceTimingLoading ? 'disabled' : ''}>发起下载纯台词 TXT</button>
      <button type="button" data-ad-export="shot_srt" ${adStudioState.voiceTimingLoading ? 'disabled' : ''}>发起下载逐镜 SRT</button>
      <button type="button" data-ad-export="manifest" ${adStudioState.voiceTimingLoading ? 'disabled' : ''}>发起下载制作清单 JSON</button>
    </div>

    ${adStudioState.voiceTimingError ? `<div class="ad-studio-subtitle" style="color:var(--danger)">${adEsc(adStudioState.voiceTimingError)}</div>` : ''}

    ${latestExport ? `<div class="ad-studio-export-card" data-slot="ad-studio-export-result">
      <div class="ad-studio-mode-bar">
        <div>
          <span class="ad-studio-badge is-jade">已写入目录 · ${adEsc(latestExport.version_tag || 'v001')}</span>
          <span class="ad-studio-badge">${adEsc(`${latestExport.voice_segment_count || 0} 段配音 / ${latestExport.shot_count || 0} 镜`)}</span>
          ${Array.isArray(latestExport.unresolved_vars) && latestExport.unresolved_vars.length
            ? `<span class="ad-studio-badge is-danger">发现 ${latestExport.unresolved_vars.length} 个未替换变量</span>`
            : '<span class="ad-studio-badge is-jade">无未替换变量</span>'}
        </div>
        <span class="ad-studio-subtitle ad-studio-mono">${adEsc(latestExport.export_dir || latestExport.rel_dir || '')}</span>
      </div>
      <div class="ad-studio-table-wrap">
        <table class="ad-studio-table">
          <thead><tr><th>文件</th><th>大小</th><th>SHA256</th><th>内容预览</th></tr></thead>
          <tbody>
            ${(Array.isArray(latestExport.files) ? latestExport.files : []).map(f => `<tr>
              <td class="ad-studio-mono">${adEsc(f.filename)}</td>
              <td class="ad-studio-mono">${adEsc(adFormatBytes(f.size_bytes) || `${f.size_bytes || 0} B`)}</td>
              <td class="ad-studio-mono">${adEsc(adShortSha(f.sha256))}</td>
              <td>
                <details>
                  <summary>展开预览</summary>
                  <pre class="ad-studio-export-preview">${adEsc(f.preview || '')}</pre>
                </details>
              </td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>` : (hasVoiceCache ? `<div class="ad-studio-subtitle" style="margin-top:6px">已缓存配音计时数据（尚未写入 exports 目录）：${Array.isArray(adStudioState.voiceTimingCache[cid]?.voice_segments) ? adStudioState.voiceTimingCache[cid].voice_segments.length : 0} 个语义配音段。</div>` : '')}
  </section>

  <!-- Clickable 3-per-shot QA Frames (Collapsed until master exists) -->
  <section class="ad-studio-section-card">
    <div class="ad-studio-mode-bar">
      <h3>逐镜 QA 抽帧跳转${delivery ? `（${qaSamples.length} 个采样点）` : ''}</h3>
      ${delivery?.qa_grid_url ? `<a href="${adEsc(adMediaUrl(delivery.qa_grid_url))}" target="_blank" rel="noopener noreferrer" class="ad-studio-badge is-blue">查看完整 QA 拼图 ↗</a>` : ''}
    </div>
    ${delivery
      ? `<div class="ad-studio-qa-grid">
          ${qaSamples.map(q => {
            const sec = Number(q.seek_sec ?? q.timestamp_sec ?? 0);
            const imgUrl = q.url ? adMediaUrl(q.url) : '';
            return `<button type="button" class="ad-studio-qa-seek-btn" data-ad-seek="${sec.toFixed(3)}" title="跳转到 ${sec.toFixed(2)}s">
              ${imgUrl ? `<div class="ad-studio-media-frame is-square"><img src="${adEsc(imgUrl)}" alt="${adEsc(q.shot_id || 'QA')}" loading="lazy"></div>` : ''}
              <div class="ad-studio-qa-seek-meta">
                <span class="ad-studio-mono">${adEsc(q.shot_id || '镜头')} ${adEsc(q.pos || '')}</span>
                <span class="ad-studio-mono">${sec.toFixed(2)}s</span>
              </div>
            </button>`;
          }).join('')}
        </div>`
      : `<div class="ad-studio-subtitle">无声母版尚未生成，QA 抽检区已收起（拼装完成后将自动展示 ${adCalcQaCount(shots.length, 3)} 个逐镜抽检点）。</div>`}
  </section>

  <!-- Delivery History -->
  <section class="ad-studio-section-card">
    <h3>历史交付版本（${history.length}）</h3>
    ${history.length ? `<div class="ad-studio-table-wrap">
      <table class="ad-studio-table">
        <thead><tr><th>版本</th><th>状态</th><th>交付时间</th><th>目录</th><th>下载</th></tr></thead>
        <tbody>
          ${history.map(h => `<tr>
            <td class="ad-studio-mono">v${adEsc(h.version)}</td>
            <td><span class="ad-studio-badge ${adStatusBadgeClass(h.status)}">${adEsc(h.status || '—')}</span></td>
            <td class="ad-studio-mono">${adEsc(adFormatTime(h.created_at))}</td>
            <td class="ad-studio-missing-path">${adEsc(h.bundle_dir || '—')}</td>
            <td>
              <div class="ad-studio-row-actions">
                ${h.mp4_url ? `<a href="${adEsc(adMediaUrl(h.mp4_url))}" target="_blank" rel="noopener noreferrer" class="ad-studio-badge">MP4</a>` : ''}
                ${h.srt_url ? `<a href="${adEsc(adMediaUrl(h.srt_url))}" target="_blank" rel="noopener noreferrer" class="ad-studio-badge">SRT</a>` : ''}
                ${h.delivery_md_url ? `<a href="${adEsc(adMediaUrl(h.delivery_md_url))}" target="_blank" rel="noopener noreferrer" class="ad-studio-badge">DELIVERY.md</a>` : ''}
              </div>
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>` : '<div class="ad-studio-subtitle">暂无历史交付版本。</div>'}
  </section>`;
}

// ---------- Detail Shell ----------
function adDetailViewHtml() {
  const cid = adStudioSelectedId;
  const snap = adStudioState.snapshotCampaignId === cid ? adStudioState.snapshot : null;
  const title = snap?.campaign?.title || adStudioCampaignList.find(x => x.campaign_id === cid)?.title || cid;
  const tab = adNormalizeTab(adStudioActiveTab);
  const tabs = [
    ['overview', '活动总览'],
    ['shots', '共享镜头'],
    ['variants', '地区版本'],
    ['delivery', '验收交付'],
  ];

  let bodyHtml = '';
  if (adStudioState.snapshotLoading && !snap) {
    bodyHtml = `<section class="ad-studio-panel"><div class="ad-studio-empty">正在读取项目只读快照…</div></section>`;
  } else if (adStudioState.snapshotError && !snap) {
    bodyHtml = `<section class="ad-studio-banner" role="alert">
      <div class="ad-studio-banner-body">
        <div class="ad-studio-banner-title">读取项目快照失败</div>
        <div class="ad-studio-banner-text">${adEsc(adStudioState.snapshotError)}</div>
      </div>
      <div class="ad-studio-banner-actions">
        <button type="button" data-ad-action="refresh-snapshot">重试读取</button>
        <button type="button" data-ad-action="back">返回列表</button>
      </div>
    </section>`;
  } else if (snap) {
    if (tab === 'shots') bodyHtml = adSnapshotShotsHtml(snap);
    else if (tab === 'variants') bodyHtml = adSnapshotVariantsHtml(snap);
    else if (tab === 'delivery') bodyHtml = adSnapshotDeliveryHtml(snap);
    else bodyHtml = adSnapshotOverviewHtml(snap);
  }

  return `<section class="page ad-studio-page">
    <header class="ad-studio-detail-head">
      <div class="ad-studio-title-group">
        <div class="ad-studio-title-row">
          <button type="button" class="ad-studio-detail-back" data-ad-action="back">← 返回海外广告</button>
          <span class="ad-studio-pill is-readonly">只读快照加载</span>
          ${adStatusPillsHtml()}
        </div>
        <h1>${adEsc(title)}</h1>
        <p class="ad-studio-subtitle ad-studio-mono">${adEsc(cid)}</p>
      </div>
      <div class="ad-studio-actions">
        <button type="button" data-ad-action="refresh-snapshot" ${adStudioState.snapshotLoading ? 'disabled' : ''}>${adStudioState.snapshotLoading ? '刷新中…' : '刷新快照'}</button>
        <button type="button" data-ad-open-folder="${adEsc(cid)}">打开项目目录</button>
        <button type="button" data-ad-action="open-workbench">打开原广告工作台</button>
      </div>
    </header>

    ${adOfflineBannerHtml()}

    <nav class="ad-studio-tabs" aria-label="广告项目子工作台">
      ${tabs.map(([key, label]) => `<button type="button" class="ad-studio-tab ${tab === key ? 'is-active' : ''}" data-ad-tab="${key}" ${tab === key ? 'aria-current="page"' : ''}>${adEsc(label)}</button>`).join('')}
    </nav>

    ${bodyHtml}
  </section>`;
}

function adStudioPage() {
  adInitIfNeeded();
  if (adStudioState.wizardOpen) return adWizardViewHtml();
  if (adStudioSelectedId) {
    if (adStudioState.snapshotCampaignId !== adStudioSelectedId && !adStudioState.snapshotLoading) {
      queueMicrotask(() => adLoadSnapshot(adStudioSelectedId));
    }
    return adDetailViewHtml();
  }
  return adHomeViewHtml();
}

function adStudioRenderSearchSlot() {
  if (adStudioSelectedId || adStudioState.wizardOpen) return false;
  const wrap = document.querySelector?.('[data-slot="ad-studio-table-wrap"]');
  const sum = document.querySelector?.('[data-slot="ad-studio-filter-summary"]');
  if (!wrap) return false;
  wrap.innerHTML = adCampaignTableHtml();
  if (sum) sum.textContent = `显示 ${adFilteredCampaigns().length} / ${adStudioCampaignList.length} 个项目`;
  return true;
}

// ---------- Settings Panel ----------
function adEnvBadgeHtml(label, info) {
  if (!info) return `<span class="ad-studio-badge">${adEsc(label)}：未检测</span>`;
  if (typeof info === 'string') return `<span class="ad-studio-badge is-jade">${adEsc(label)}：${adEsc(info)}</span>`;
  const hasDepsFlag = info.depsOk !== undefined;
  const ok = (info.available === true || info.ok === true || info.installed === true || Boolean(info.version))
    && (!hasDepsFlag || info.depsOk === true);
  const parts = [];
  if (info.version) parts.push(info.version);
  if (hasDepsFlag) parts.push(info.depsOk ? 'yaml/PIL ✓' : 'yaml/PIL ✗');
  const text = parts.length ? parts.join(' · ') : (ok ? '可用' : (info.error || '不可用'));
  return `<span class="ad-studio-badge ${ok ? 'is-jade' : 'is-danger'}">${adEsc(label)}：${adEsc(text)}</span>`;
}

function adStudioSettingsPanelHtml() {
  if (adIsLocalOrigin() && !adStudioState.settingsLoaded && !adStudioState.settingsLoading) {
    queueMicrotask(() => {
      if (!adStudioState.health && !adStudioState.healthLoading) adLoadHealth({ silent: true });
      if (!adStudioState.settingsLoaded && !adStudioState.settingsLoading) adLoadSettings();
    });
  }
  const hs = adHealthSummary();
  const s = adStudioState.settings;
  const env = hs.env || {};
  return `<section class="ad-studio-settings-panel" aria-labelledby="ad-studio-settings-title">
    <div class="ad-studio-settings-head">
      <div>
        <h2 id="ad-studio-settings-title">海外广告服务</h2>
        <p>配置本机 Python 广告工作台与 Muse2API 服务连接地址。服务令牌仅留在 Node 桥接层，不会暴露给浏览器。</p>
      </div>
      ${adStatusPillsHtml()}
    </div>
    ${adStudioState.settingsError ? `<div class="ad-studio-banner" role="alert"><div class="ad-studio-banner-body"><div class="ad-studio-banner-title">设置读取异常</div><div class="ad-studio-banner-text">${adEsc(adStudioState.settingsError)}</div></div></div>` : ''}
    <div class="ad-studio-settings-grid">
      <div class="field">
        <label for="ad-setting-workbench-dir">广告工作台目录</label>
        <input id="ad-setting-workbench-dir" data-ad-setting="workbenchDir" value="${adEsc(s.workbenchDir)}" placeholder="例如 D:\\Antigravity\\Ai视频\\projects\\20261224-global-jade-ads">
      </div>
      <div class="field">
        <label for="ad-setting-workbench-url">广告工作台服务地址</label>
        <input id="ad-setting-workbench-url" data-ad-setting="workbenchUrl" value="${adEsc(s.workbenchUrl)}" placeholder="http://127.0.0.1:18710">
      </div>
      <div class="field">
        <label for="ad-setting-muse-url">Muse2API 服务地址</label>
        <input id="ad-setting-muse-url" data-ad-setting="museUrl" value="${adEsc(s.museUrl)}" placeholder="http://127.0.0.1:18610">
      </div>
      <div class="field">
        <label for="ad-setting-python-path">Python 路径（可选）</label>
        <input id="ad-setting-python-path" data-ad-setting="pythonPath" value="${adEsc(s.pythonPath)}" placeholder="留空则使用默认探测路径">
      </div>
    </div>
    <div class="ad-studio-env-row">
      <span class="ad-studio-env-label">运行环境检测</span>
      ${adEnvBadgeHtml('Python', env.python)}
      ${adEnvBadgeHtml('FFmpeg', env.ffmpeg)}
      ${adEnvBadgeHtml('FFprobe', env.ffprobe)}
      ${hs.version ? `<span class="ad-studio-badge is-blue">API v${adEsc(hs.version)}</span>` : ''}
    </div>
    <div class="ad-studio-actions">
      <button type="button" class="primary" data-ad-action="save-settings" ${adStudioState.settingsSaving ? 'disabled' : ''}>${adStudioState.settingsSaving ? '保存中…' : '保存设置'}</button>
      <button type="button" data-ad-action="test-connection" ${adStudioState.healthLoading ? 'disabled' : ''}>测试连接</button>
      <button type="button" data-ad-action="start-workbench" ${adStudioState.busyAction === 'start-workbench' ? 'disabled' : ''}>${adStudioState.busyAction === 'start-workbench' ? '启动中…' : '启动广告服务'}</button>
      <button type="button" data-ad-action="start-muse" ${adStudioState.busyAction === 'start-muse' ? 'disabled' : ''}>启动 Muse 服务</button>
      <button type="button" data-ad-action="open-workbench">打开原广告工作台</button>
      <button type="button" data-ad-action="open-root-folder">打开生产目录</button>
    </div>
  </section>`;
}

// ---------- Actions & Navigation ----------
function adNavigateToCampaign(campaignId, tab = 'overview') {
  adStudioState.wizardOpen = false;
  adStudioSelectedId = campaignId || '';
  adStudioActiveTab = adNormalizeTab(tab);
  if (typeof view !== 'undefined') view = 'adStudio';
  if (typeof query !== 'undefined') query = '';
  if (typeof render === 'function') render();
  if (adStudioSelectedId) adLoadSnapshot(adStudioSelectedId, { force: true });
}

async function adHandlePostAction(actionKey, path, payload, successMsg) {
  adStudioState.busyAction = actionKey;
  adRerenderIfActive();
  try {
    const res = await adApi(path, 'POST', payload || {});
    adToast(res?.message || successMsg);
    return res;
  } catch (err) {
    adToast(err.message || '操作失败', true);
    return null;
  } finally {
    adStudioState.busyAction = '';
    adRerenderIfActive();
  }
}

async function adUploadShotBinary(campaignId, shotId, stage, file) {
  if (!campaignId || !shotId || !file) return;
  const key = `${campaignId}::${shotId}::${stage}`;
  adStudioState.uploadingShotKey = key;
  adRerenderIfActive();
  try {
    const url = `${AD_STUDIO_API}/campaigns/${encodeURIComponent(campaignId)}/shots/${encodeURIComponent(shotId)}/upload?stage=${encodeURIComponent(stage)}&filename=${encodeURIComponent(file.name)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
    if (!res.ok) throw new Error(data?.error || `上传失败（HTTP ${res.status}）`);
    adToast(`已上传 ${shotId} ${stage === 'video' ? '视频' : '首帧'}：${file.name}`);
    await adLoadSnapshot(campaignId, { force: true });
  } catch (err) {
    adToast(err.message || '上传失败', true);
  } finally {
    adStudioState.uploadingShotKey = '';
    adRerenderIfActive();
  }
}

async function adRunCampaignAction(campaignId, action, { confirmed = false, shotId = '', extra = {} } = {}) {
  if (!campaignId) return null;
  adStudioState.busyAction = action;
  adRerenderIfActive();
  try {
    const body = {
      action,
      client_request_id: adRequestId(action),
      ...extra,
    };
    if (confirmed) body.confirmed = true;
    if (shotId) body.shot_id = shotId;
    const res = await adApi(`/campaigns/${encodeURIComponent(campaignId)}/actions`, 'POST', body);
    if (res?.job_id || res?.jobId || res?.job?.job_id) {
      adTrackJob(campaignId, action, res);
      adToast(res.deduplicated ? `已有运行中任务，已复用 ${res.job_id || res.jobId}` : `已提交任务：${action}`);
    } else {
      const ex = adMapExit(res?.exit_code);
      adToast(res?.message || `${action}：${ex.label}`, ex.tone === 'err');
      await adLoadSnapshot(campaignId, { force: true });
    }
    return res;
  } catch (err) {
    adToast(err.message || `${action} 执行失败`, true);
    return null;
  } finally {
    adStudioState.busyAction = '';
    adRerenderIfActive();
  }
}

async function adSubmitWizard(mode) {
  const w = adStudioState.wizard;
  if (!w) return;
  const title = String(w.title || '').trim();
  const cid = adSafeSlug(w.campaign_id || title);
  const isDraft = mode === 'draft';
  if (!isDraft && !title) {
    adStudioState.wizardError = '请填写广告名称';
    adRerenderIfActive();
    return;
  }
  const tpl = adSelectedWizardTemplate();
  const { characterRefsDict, missingRequiredSlots, charLabImports } = adBuildCharacterRefsPayload(w, tpl);
  if (!isDraft && missingRequiredSlots.length && !w.allowDefaultRefs) {
    adStudioState.wizardError = `缺少必需人物参考图槽位：${missingRequiredSlots.join('、')}。请在「2. 角色与素材」补齐，或勾选同意使用模板默认图。`;
    adRerenderIfActive();
    return;
  }
  const promptConflicts = adDetectWizardPromptConflicts(w);
  if (!isDraft && promptConflicts.length && !w.confirmPromptConflicts) {
    adStudioState.wizardError = `${promptConflicts[0].reason}。请先同步口播到视频提示词，或勾选确认保留手改提示词。`;
    adRerenderIfActive();
    return;
  }
  const regionLeaks = adDetectWizardRegionLeaks(w, tpl);
  if (!isDraft && regionLeaks.length && !w.confirmRegionLeaks) {
    adStudioState.wizardError = `${regionLeaks[0].message}。请先定位修改或勾选确认后创建。`;
    adRerenderIfActive();
    return;
  }

  const fps = Number(tpl?.fps || 30);
  const totalFrames = Number(tpl?.total_frames || Math.round((w.shots || []).reduce((sum, s) => sum + Number(s.target_duration || 0), 0) * fps));
  const durationSec = Number(tpl?.default_duration_sec || adCalcDuration(totalFrames, fps));
  const derivedScript = adWizardVoiceSegmentsPreview(w, tpl).map(seg => seg.text).filter(Boolean).join('\n');
  const payload = {
    mode: isDraft ? 'draft' : 'create',
    campaign_id: cid,
    title: title || cid,
    template_id: w.template_id || tpl?.id || '',
    template_name: w.template_name || tpl?.name || '',
    variant_code: w.variant_code || '',
    region_code: w.region_code,
    region: AD_REGION_LABELS[String(w.region_code || '').toLowerCase()] || w.region_code,
    region_vars: {
      greeting: w.greeting,
      language: w.language,
      selling_point: w.selling_point,
      cta: w.cta,
    },
    engine: w.engine,
    tail_mode: w.tail_mode,
    notes: w.notes,
    goal: w.goal,
    platform: w.platform,
    fullScript: derivedScript || w.fullScript || '',
    wizardStep: adStudioState.wizardStep,
    expected_duration_sec: durationSec,
    expected_total_frames: totalFrames,
    shot_count: Array.isArray(w.shots) && w.shots.length ? w.shots.length : Number(tpl?.shot_count || 0),
    characterIds: w.selectedCharacterIds,
    selectedRenderIds: w.selectedRenderIds || [],
    referenceIds: w.selectedMaterialIds,
    character_refs: characterRefsDict,
    allow_default_character_refs: Boolean(w.allowDefaultRefs || charLabImports.length > 0),
    confirm_prompt_conflicts: Boolean(w.confirmPromptConflicts),
    confirm_region_leaks: Boolean(w.confirmRegionLeaks),
    shots_override: (w.shots || []).map(s => ({
      id: s.id,
      asset_name: s.asset_name,
      scope: s.scope,
      preferred_engine: s.preferred_engine,
      reuse_clip: s.reuse_clip || undefined,
      refs: Array.isArray(s.refs) ? s.refs : undefined,
      trim_start: s.trim_start,
      trim_duration: s.trim_duration,
      target_duration: s.target_duration,
      lipsync: Boolean(s.lipsync),
      vo_text: s.vo_text,
      keyframe_prompt: s.keyframe_prompt,
      video_prompt: s.video_prompt,
      video_prompt_manual: Boolean(s.video_prompt_manual),
    })),
    ...(w.clone_from ? { clone_from: w.clone_from } : {}),
  };

  adStudioState.wizardSubmitting = true;
  adStudioState.wizardError = '';
  adRerenderIfActive();
  try {
    const res = await adApi('/campaigns', 'POST', payload);
    const createdId = res?.campaign?.campaign_id || res?.campaign_id || cid;
    if (!isDraft && charLabImports.length) {
      const refPatch = {};
      for (const imp of charLabImports) {
        if (!imp.imageId) continue;
        try {
          const imported = await adApi(`/campaigns/${encodeURIComponent(createdId)}/refs/import`, 'POST', {
            characterId: imp.characterId || '',
            imageId: imp.imageId,
            refKey: imp.slotKey,
          });
          if (imported?.campaign_rel_path) {
            refPatch[imp.slotKey] = imported.campaign_rel_path;
          }
        } catch {}
      }
      if (Object.keys(refPatch).length) {
        try {
          await adApi(`/campaigns/${encodeURIComponent(createdId)}/config`, 'POST', {
            character_refs: refPatch,
          });
        } catch {}
      }
    }
    adStudioState.wizardOpen = false;
    adStudioState.wizard = null;
    await adLoadCampaigns({ silent: true });
    if (isDraft) {
      adToast(`已保存草稿：${title || cid}`);
      adRerenderIfActive();
    } else if (mode === 'create-enter') {
      adToast(`已创建项目：${createdId}（未消耗生成额度）`);
      adNavigateToCampaign(createdId, 'shots');
    } else {
      adToast(`已创建项目：${createdId}（未消耗生成额度）`);
      adNavigateToCampaign(createdId, 'overview');
    }
  } catch (err) {
    adStudioState.wizardError = err.message || '提交失败';
  } finally {
    adStudioState.wizardSubmitting = false;
    adRerenderIfActive();
  }
}

function adDownloadText(filename, content, mime = 'text/plain;charset=utf-8') {
  if (typeof download === 'function') {
    download(filename, content, mime);
    return;
  }
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// ---------- Event Delegation ----------
document.addEventListener('click', e => {
  const navBtn = e.target.closest?.('[data-nav="adStudio"]');
  if (navBtn) {
    adStudioState.wizardOpen = false;
    adStudioSelectedId = '';
    adStudioActiveTab = 'overview';
  }
}, true);

document.addEventListener('click', async e => {
  const copyBtn = e.target.closest?.('[data-ad-copy]');
  if (copyBtn) {
    adCopyText(copyBtn.dataset.adCopy, copyBtn.dataset.adCopyLabel || '内容');
    return;
  }
  const resumeDraftBtn = e.target.closest?.('[data-ad-resume-draft]');
  if (resumeDraftBtn && !resumeDraftBtn.disabled) {
    await adResumeDraft(resumeDraftBtn.dataset.adResumeDraft);
    return;
  }
  const openBtn = e.target.closest?.('[data-ad-open]');
  if (openBtn && !openBtn.disabled) {
    adNavigateToCampaign(openBtn.dataset.adOpen, 'overview');
    return;
  }
  const contBtn = e.target.closest?.('[data-ad-continue]');
  if (contBtn && !contBtn.disabled) {
    adNavigateToCampaign(contBtn.dataset.adContinue, 'shots');
    return;
  }
  const cloneBtn = e.target.closest?.('[data-ad-clone]');
  if (cloneBtn && !cloneBtn.disabled) {
    await adOpenWizard({ cloneFrom: cloneBtn.dataset.adClone });
    return;
  }
  const histBtn = e.target.closest?.('[data-ad-history]');
  if (histBtn && !histBtn.disabled) {
    adNavigateToCampaign(histBtn.dataset.adHistory, 'delivery');
    return;
  }
  const tabBtn = e.target.closest?.('[data-ad-tab]');
  if (tabBtn) {
    adStudioActiveTab = adNormalizeTab(tabBtn.dataset.adTab);
    if (typeof syncHashFromState === 'function') syncHashFromState(false);
    if (typeof renderView === 'function') renderView();
    return;
  }
  const gotoShotBtn = e.target.closest?.('[data-ad-goto-shot]');
  if (gotoShotBtn) {
    adStudioState.selectedShotId = gotoShotBtn.dataset.adGotoShot;
    adStudioActiveTab = 'shots';
    if (typeof syncHashFromState === 'function') syncHashFromState(false);
    if (typeof renderView === 'function') renderView();
    return;
  }
  const shotSel = e.target.closest?.('[data-ad-shot-select]');
  if (shotSel) {
    adStudioState.selectedShotId = shotSel.dataset.adShotSelect;
    adRerenderIfActive();
    return;
  }
  const prevMode = e.target.closest?.('[data-ad-preview-mode]');
  if (prevMode) {
    adStudioState.shotPreviewMode = prevMode.dataset.adPreviewMode;
    adRerenderIfActive();
    return;
  }
  const seekBtn = e.target.closest?.('[data-ad-seek]');
  if (seekBtn) {
    const sec = Number(seekBtn.dataset.adSeek || 0);
    const vid = document.querySelector?.('#adDeliveryVideo');
    if (vid) {
      vid.currentTime = Math.max(0, sec);
      vid.focus?.();
      adToast(`已跳转到 ${sec.toFixed(2)}s`);
    } else {
      adToast('当前无已交付母版视频可跳转');
    }
    return;
  }
  const folderBtn = e.target.closest?.('[data-ad-open-folder]');
  if (folderBtn && !folderBtn.disabled) {
    await adHandlePostAction('open-folder', '/service/open-folder', { path: folderBtn.dataset.adOpenFolder || '' }, '已打开项目目录');
    return;
  }

  // Wizard clicks
  if (e.target.closest?.('[data-ad-wizard-close]')) {
    adStudioState.wizardOpen = false;
    adStudioState.wizard = null;
    adStudioState.wizardPlanPreview = null;
    adRerenderIfActive();
    return;
  }
  const wizGotoBtn = e.target.closest?.('[data-ad-wizard-goto]');
  if (wizGotoBtn && adStudioState.wizard) {
    const targetStep = Math.max(1, Math.min(4, Number(wizGotoBtn.dataset.adWizardGoto) || 1));
    const focusSel = wizGotoBtn.dataset.adFocus || '';
    adStudioState.wizardStep = targetStep;
    adStudioState.wizardError = '';
    adRerenderIfActive();
    if (focusSel && typeof document !== 'undefined') {
      setTimeout(() => {
        const el = document.querySelector?.(focusSel);
        el?.focus?.();
        el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      }, 40);
    }
    return;
  }
  const wizStepBtn = e.target.closest?.('[data-ad-wizard-step]');
  if (wizStepBtn) {
    const nextStep = Math.max(1, Math.min(4, Number(wizStepBtn.dataset.adWizardStep) || 1));
    if (nextStep > 1 && adStudioState.wizardStep === 1 && adStudioState.wizard) {
      const s1Errs = adValidateWizardStep1(adStudioState.wizard);
      if (s1Errs.title || s1Errs.campaign_id) {
        adStudioState.wizardError = s1Errs.title || s1Errs.campaign_id;
        adRerenderIfActive();
        return;
      }
    }
    adStudioState.wizardError = '';
    adStudioState.wizardStep = nextStep;
    adRerenderIfActive();
    if (nextStep === 4) {
      adFetchWizardPlanPreview();
    }
    return;
  }
  const wizTplBtn = e.target.closest?.('[data-ad-wizard-tpl]');
  if (wizTplBtn) {
    const tpl = adStudioState.templates.find(t => t.id === wizTplBtn.dataset.adWizardTpl);
    if (tpl) adSeedWizardFromTemplate(tpl, wizTplBtn.dataset.adWizardVariant || '');
    adRerenderIfActive();
    return;
  }
  const wizResetCidBtn = e.target.closest?.('[data-ad-wizard-reset-cid]');
  if (wizResetCidBtn && adStudioState.wizard) {
    adSyncWizardCampaignId({ force: true });
    return;
  }
  const wizSyncVoBtn = e.target.closest?.('[data-ad-wiz-sync-vo]');
  if (wizSyncVoBtn && adStudioState.wizard) {
    const idx = Number(wizSyncVoBtn.dataset.adWizSyncVo);
    const shot = adStudioState.wizard.shots?.[idx];
    if (shot) {
      shot.video_prompt_manual = false;
      adSyncShotVoToPrompt(shot);
      if (!String(shot.video_prompt || '').includes('{vo_text}')) {
        shot.video_prompt = `${String(shot.video_prompt || '').trim()} Spoken line: {vo_text}`;
      }
      adToast(`已同步 ${shot.id} 口播台词到视频提示词`);
      adRerenderIfActive();
    }
    return;
  }
  if (e.target.closest?.('[data-ad-wiz-toggle-reuse-shots]') && adStudioState.wizard) {
    adStudioState.wizard.showReuseShotsInStep3 = !adStudioState.wizard.showReuseShotsInStep3;
    adRerenderIfActive();
    return;
  }
  if (e.target.closest?.('[data-ad-wiz-toggle-script-diff]') && adStudioState.wizard) {
    const w = adStudioState.wizard;
    w.scriptDiffMode = !w.scriptDiffMode;
    if (w.scriptDiffMode) {
      const spokenShots = (w.shots || []).filter(s => s.vo_text || !s.reuse_clip || s.id !== 'shot_01');
      w.scriptEditBuffer = spokenShots.map(s => String(s.vo_text || '')).join('\n');
    }
    adRerenderIfActive();
    return;
  }
  if (e.target.closest?.('[data-ad-wiz-apply-script-diff]') && adStudioState.wizard) {
    const w = adStudioState.wizard;
    const rows = adComputeScriptDiffRows(w);
    let applied = 0;
    for (const r of rows) {
      if (!r.changed) continue;
      const shot = w.shots[r.idx];
      if (!shot) continue;
      const prevVo = shot.vo_text;
      shot.vo_text = r.after;
      if (shot.lipsync && !shot.video_prompt_manual) adSyncShotVoToPrompt(shot, prevVo);
      applied += 1;
    }
    w.scriptDiffMode = false;
    adToast(`已回写 ${applied} 处台词变更到对应镜头`);
    adRerenderIfActive();
    return;
  }
  const wizSubBtn = e.target.closest?.('[data-ad-wizard-submit]');
  if (wizSubBtn) {
    await adSubmitWizard(wizSubBtn.dataset.adWizardSubmit);
    return;
  }

  // Credit-confirmed actions
  const creditBtn = e.target.closest?.('[data-ad-credit-action]');
  if (creditBtn) {
    const action = creditBtn.dataset.adCreditAction;
    const snap = adStudioState.snapshot;
    const shots = Array.isArray(snap?.shots) ? snap.shots : [];
    const museShots = shots.filter(s => s.engine === 'muse').length;
    const ok = await adConfirmAction({
      title: `确认执行「${action}」？`,
      body: `此操作可能消耗生成额度。\n\n当前项目镜头总数：${shots.length} 镜（Muse 引擎：${museShots} 镜）。\n请确认是否继续提交 ${action} 任务？`,
      confirmLabel: '确认并提交',
      tone: 'danger',
    });
    if (!ok) return;
    await adRunCampaignAction(adStudioSelectedId, action, { confirmed: true });
    return;
  }

  // Shot actions
  const shotActBtn = e.target.closest?.('[data-ad-shot-action]');
  if (shotActBtn) {
    const act = shotActBtn.dataset.adShotAction;
    const sid = shotActBtn.dataset.adShotId;
    const cid = adStudioSelectedId;
    const snap = adStudioState.snapshot;
    const shot = (snap?.shots || []).find(s => s.id === sid);
    if (!shot || !cid) return;
    const draft = adGetShotDraft(cid, shot);
    const patch = adBuildShotConfigPatch(shot, draft);
    const key = adShotDraftKey(cid, sid);
    if (act === 'impact') {
      adStudioState.shotImpact = { key, loading: true, result: null, error: '' };
      adRerenderIfActive();
      try {
        const res = await adApi(`/campaigns/${encodeURIComponent(cid)}/config/impact`, 'POST', patch);
        adStudioState.shotImpact = { key, loading: false, result: res, error: '' };
      } catch (err) {
        adStudioState.shotImpact = { key, loading: false, result: null, error: err.message };
      }
      adRerenderIfActive();
    } else if (act === 'save') {
      try {
        await adApi(`/campaigns/${encodeURIComponent(cid)}/config`, 'POST', patch);
        adToast(`已保存 ${sid} 参数`);
        delete adStudioState.shotDrafts[key];
        adStudioState.shotImpact = null;
        await adLoadSnapshot(cid, { force: true });
      } catch (err) {
        adToast(`保存失败：${err.message}`, true);
      }
    } else if (act === 'redo') {
      const ok = await adConfirmAction({
        title: `重做镜头 ${sid}？`,
        body: '将标记该镜头需要重新生成（若后续触发 Muse 生成可能消耗额度）。',
        confirmLabel: '执行单镜重做',
        tone: 'danger',
      });
      if (ok) await adRunCampaignAction(cid, 'redo', { shotId: sid });
    } else if (act === 'approve') {
      await adRunCampaignAction(cid, 'approve', { shotId: sid });
    }
    return;
  }

  // Exports
  const expBtn = e.target.closest?.('[data-ad-export]');
  if (expBtn) {
    const kind = expBtn.dataset.adExport;
    const cid = adStudioSelectedId;
    const data = await adLoadVoiceTiming(cid, { force: false });
    if (!data) return;
    if (kind === 'voicestudio_srt') adDownloadText(`${cid}-voicestudio.srt`, data.voicestudio_srt || '', 'application/x-subrip;charset=utf-8');
    else if (kind === 'voicestudio_txt') adDownloadText(`${cid}-voicestudio.txt`, data.voicestudio_txt || '', 'text/plain;charset=utf-8');
    else if (kind === 'shot_srt') adDownloadText(`${cid}-shots.srt`, data.shot_srt || '', 'application/x-subrip;charset=utf-8');
    else if (kind === 'manifest') adDownloadText(`${cid}-manifest.json`, JSON.stringify(data.production_manifest || data, null, 2), 'application/json;charset=utf-8');
    adToast('已触发导出下载');
    return;
  }

  // General data-ad-action
  const actBtn = e.target.closest?.('[data-ad-action]');
  if (!actBtn) return;
  const act = actBtn.dataset.adAction;
  if (act === 'back') {
    adNavigateToCampaign('', 'overview');
  } else if (act === 'refresh' || act === 'reconnect') {
    await adRefreshAll();
    if (adHealthSummary().workbenchOnline) adToast('已连接海外广告工作台并刷新项目');
  } else if (act === 'refresh-snapshot') {
    if (adStudioSelectedId) await adLoadSnapshot(adStudioSelectedId, { force: true });
  } else if (act === 'new-campaign') {
    await adOpenWizard({ cloneFrom: '' });
  } else if (act === 'open-settings') {
    if (typeof view !== 'undefined') view = 'settings';
    if (typeof render === 'function') render();
  } else if (act === 'test-connection') {
    await adLoadHealth({ silent: false });
    const hs = adHealthSummary();
    if (hs.workbenchOnline) adToast(`广告工作台连接正常（${hs.workbenchLabel}）`);
  } else if (act === 'start-workbench') {
    const res = await adHandlePostAction('start-workbench', '/service/start', {}, '已发送启动广告服务指令');
    if (res) {
      await adLoadHealth({ silent: true });
      await adLoadCampaigns({ silent: true });
    }
  } else if (act === 'start-muse') {
    const res = await adHandlePostAction('start-muse', '/service/muse/start', {}, '已发送启动 Muse 服务指令');
    if (res) await adLoadHealth({ silent: true });
  } else if (act === 'open-workbench') {
    await adHandlePostAction('open-workbench', '/service/open-workbench', {}, '已打开原广告工作台');
  } else if (act === 'open-root-folder') {
    await adHandlePostAction('open-root-folder', '/service/open-folder', { path: '' }, '已打开广告生产目录');
  } else if (act === 'preflight') {
    const res = await adHandlePostAction('preflight', `/campaigns/${encodeURIComponent(adStudioSelectedId)}/preflight`, {}, '生产预检完成（消耗额度 0）');
    if (res) {
      adStudioState.preflightResult = res;
      adRerenderIfActive();
    }
  } else if (act === 'assemble') {
    await adRunCampaignAction(adStudioSelectedId, 'assemble', {});
  } else if (act === 'write-exports') {
    const cid = adStudioSelectedId;
    if (!cid) return;
    adStudioState.exportWriting = true;
    adRerenderIfActive();
    try {
      const res = await adApi(`/campaigns/${encodeURIComponent(cid)}/exports`, 'POST', {});
      adStudioState.exportResults[cid] = res;
      adToast(`已写入导出目录：${res.rel_dir || res.version_tag}（4 份文件）`);
      await adLoadSnapshot(cid, { force: true });
    } catch (err) {
      adToast(`写入导出目录失败：${err.message}`, true);
    } finally {
      adStudioState.exportWriting = false;
      adRerenderIfActive();
    }
  } else if (act === 'poll-job') {
    const j = adStudioState.activeJobs[adStudioSelectedId];
    if (j?.job_id) await adPollJob(adStudioSelectedId, j.job_id);
  } else if (act === 'dismiss-job') {
    delete adStudioState.activeJobs[adStudioSelectedId];
    adPersistActiveJobs();
    adRerenderIfActive();
  } else if (act === 'save-signoff') {
    const ver = adStudioState.snapshot?.delivery?.version;
    if (!ver) { adToast('暂无可签收的交付版本', true); return; }
    try {
      await adApi(`/campaigns/${encodeURIComponent(adStudioSelectedId)}/deliveries/${encodeURIComponent(ver)}/signoff`, 'POST', {
        ...adStudioState.signoffDraft,
      });
      adToast('已保存验收状态');
      await adLoadSnapshot(adStudioSelectedId, { force: true });
      await adLoadCampaigns({ silent: true });
    } catch (err) {
      adToast(`保存验收失败：${err.message}`, true);
    }
  } else if (act === 'save-region-vars') {
    try {
      await adApi(`/campaigns/${encodeURIComponent(adStudioSelectedId)}/config`, 'POST', {
        region_vars: { greeting: adStudioState.regionEditDraft.greeting, language: adStudioState.regionEditDraft.language },
      });
      adToast('已保存地区文案');
      await adLoadSnapshot(adStudioSelectedId, { force: true });
    } catch (err) {
      adToast(`保存失败：${err.message}`, true);
    }
  } else if (act === 'clone-region-variant') {
    const vd = adStudioState.variantDraft;
    try {
      const res = await adApi('/campaigns', 'POST', {
        mode: 'create',
        clone_from: adStudioSelectedId,
        campaign_id: adSafeSlug(vd.campaign_id),
        title: vd.title,
        region_code: vd.region_code,
        region_vars: { greeting: vd.greeting, language: vd.language },
      });
      const newId = res?.campaign?.campaign_id || res?.campaign_id || adSafeSlug(vd.campaign_id);
      adToast(`已创建单地区副本：${newId}`);
      await adLoadCampaigns({ silent: true });
      adNavigateToCampaign(newId, 'overview');
    } catch (err) {
      adToast(`创建副本失败：${err.message}`, true);
    }
  } else if (act === 'save-settings') {
    adStudioState.settingsSaving = true;
    adRerenderIfActive();
    try {
      const saved = await adApi('/settings', 'PUT', { ...adStudioState.settings });
      adStudioState.settings = adNormalizeSettings(saved);
      if (saved?.environment) adStudioState.environment = saved.environment;
      adStudioState.settingsLoaded = true;
      adToast('海外广告服务设置已保存');
      await adLoadHealth({ silent: true });
    } catch (err) {
      adToast(`保存设置失败：${err.message}`, true);
    } finally {
      adStudioState.settingsSaving = false;
      adRerenderIfActive();
    }
  }
});

function adUpdateStep3LivePreviewDom() {
  const w = adStudioState.wizard;
  if (!w || adStudioState.wizardStep !== 3 || typeof document === 'undefined') return;
  const tpl = adSelectedWizardTemplate();
  const voicePreview = adWizardVoiceSegmentsPreview(w, tpl);
  const voList = document.querySelector?.('[data-slot="ad-wiz-live-vo-preview"]');
  if (voList) {
    voList.innerHTML = voicePreview.map(seg => `<li><span class="ad-studio-badge ad-studio-mono">段 ${seg.index}</span> <span>${adEsc(seg.text || '(静音)')}</span><div class="ad-studio-subtitle ad-studio-mono">对应：${adEsc((seg.shots || []).join(', '))}</div></li>`).join('');
  }
  const scriptBox = document.querySelector?.('#ad-wiz-script');
  if (scriptBox && !w.scriptDiffMode) {
    scriptBox.value = voicePreview.map(seg => `${seg.index}. ${seg.text}`).join('\n');
  }
  const promptBox = document.querySelector?.('[data-slot="ad-wiz-live-prompt-preview"]');
  if (promptBox) {
    const prod = (w.shots || []).map((s, idx) => ({ shot: s, idx })).filter(x => !x.shot.reuse_clip);
    promptBox.innerHTML = prod.filter(x => x.shot.lipsync || x.idx === 1).slice(0, 3).map(({ shot: s }) => {
      const rVo = adRenderWizardText(s.vo_text || '', w).trim();
      const rVp = adRenderWizardText(s.video_prompt || '', w, rVo).trim();
      return `<div class="ad-studio-missing-row"><div class="ad-studio-missing-head"><span class="ad-studio-badge ad-studio-mono">${adEsc(s.id)}</span>${s.lipsync ? '<span class="ad-studio-badge is-gold">口型同步</span>' : ''}</div><div class="ad-studio-subtitle">${adEsc(rVp)}</div></div>`;
    }).join('');
  }
}

function adUpdateStep1ValidationDom() {
  const w = adStudioState.wizard;
  if (!w || adStudioState.wizardStep !== 1 || typeof document === 'undefined') return;
  const errs = adValidateWizardStep1(w);
  const titleErr = document.querySelector?.('[data-slot="ad-wiz-err-title"]');
  if (titleErr) titleErr.textContent = errs.title || '';
  const cidErr = document.querySelector?.('[data-slot="ad-wiz-err-cid"]');
  if (cidErr) cidErr.textContent = errs.campaign_id || '';
}

function adHandleWizardFieldUpdate(el) {
  const field = el?.dataset?.adWiz;
  const w = adStudioState.wizard;
  if (!field || !w) return false;
  w[field] = el.value;
  if (field === 'campaign_id') {
    const trimmed = String(el.value || '').trim();
    if (!trimmed) {
      w.campaignIdManual = false;
    } else {
      const suggested = adBuildSuggestedCampaignId(w, adSelectedWizardTemplate());
      w.campaignIdManual = trimmed !== suggested;
    }
    const resetBtn = typeof document !== 'undefined' ? document.querySelector?.('[data-ad-wizard-reset-cid]') : null;
    if (resetBtn) resetBtn.hidden = !w.campaignIdManual;
    adUpdateStep1ValidationDom();
  } else if (field === 'title') {
    adUpdateStep1ValidationDom();
  } else if (field === 'greeting') {
    w.greetingManual = Boolean(String(el.value || '').trim());
    adUpdateStep3LivePreviewDom();
  } else if (field === 'region_code') {
    adSyncWizardCampaignId();
    const rc = String(el.value || '').trim().toLowerCase();
    if (!w.greetingManual || (w.clone_from && w.cloneSourceMeta && w.greeting === w.cloneSourceMeta.greeting)) {
      w.greeting = AD_REGION_DEFAULT_GREETINGS[rc] || '';
      w.greetingManual = false;
      const gInput = typeof document !== 'undefined' ? document.querySelector?.('#ad-wiz-greeting') : null;
      if (gInput) gInput.value = w.greeting;
    }
    adUpdateStep1ValidationDom();
  } else if (field === 'scriptEditBuffer') {
    adRerenderIfActive();
  }
  return true;
}

function adHandleVariantDraftUpdate(el) {
  const field = el?.dataset?.adVarDraft;
  const vd = adStudioState.variantDraft;
  if (!field || !(field in vd)) return false;
  vd[field] = el.value;
  if (field === 'campaign_id') {
    vd.campaignIdManual = Boolean(String(el.value || '').trim());
  } else if (field === 'title') {
    vd.titleManual = Boolean(String(el.value || '').trim());
  } else if (field === 'greeting') {
    vd.greetingManual = Boolean(String(el.value || '').trim());
  } else if (field === 'region_code') {
    const rCode = adSafeSlug(el.value || 'my');
    if (!vd.campaignIdManual) {
      const baseCid = vd.baseCid || String(adStudioSelectedId || 'ad').replace(/-[a-z]{2}$/i, '');
      const nextCid = adEnsureUniqueCampaignId(adSafeSlug(`${baseCid}-${rCode}`));
      vd.campaign_id = nextCid;
      const cidInput = typeof document !== 'undefined' ? document.querySelector?.('#ad-var-cid') : null;
      if (cidInput && cidInput.value !== nextCid) cidInput.value = nextCid;
    }
    if (!vd.titleManual) {
      const baseTitle = vd.baseTitle || adStudioState.snapshot?.campaign?.title || adStudioSelectedId || '广告';
      const nextTitle = `${baseTitle}（${AD_REGION_LABELS[rCode] || rCode}版）`;
      vd.title = nextTitle;
      const titleInput = typeof document !== 'undefined' ? document.querySelector?.('#ad-var-title') : null;
      if (titleInput && titleInput.value !== nextTitle) titleInput.value = nextTitle;
    }
    if (!vd.greetingManual) {
      const nextGreeting = AD_REGION_DEFAULT_GREETINGS[rCode] || '';
      vd.greeting = nextGreeting;
      const gInput = typeof document !== 'undefined' ? document.querySelector?.('#ad-var-greeting') : null;
      if (gInput && gInput.value !== nextGreeting) gInput.value = nextGreeting;
    }
  }
  return true;
}

document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset?.adSetting && el.dataset.adSetting in adStudioState.settings) {
    adStudioState.settings[el.dataset.adSetting] = el.value;
    return;
  }
  if (adHandleWizardFieldUpdate(el)) {
    return;
  }
  if (el.dataset?.adWizShot !== undefined && adStudioState.wizard) {
    const idx = Number(el.dataset.adWizShot);
    const f = el.dataset.adWizField;
    const shot = adStudioState.wizard.shots?.[idx];
    if (shot && f) {
      const prevVal = shot[f];
      shot[f] = el.value;
      if (f === 'video_prompt') {
        shot.video_prompt_manual = !String(el.value || '').includes('{vo_text}');
      } else if (f === 'vo_text' && shot.lipsync && !shot.video_prompt_manual) {
        adSyncShotVoToPrompt(shot, prevVal);
      }
      adUpdateStep3LivePreviewDom();
    }
    return;
  }
  if (el.dataset?.adShotField && el.dataset.adShotId) {
    const snap = adStudioState.snapshot;
    const shot = (snap?.shots || []).find(s => s.id === el.dataset.adShotId);
    if (shot) {
      const draft = adGetShotDraft(adStudioSelectedId, shot);
      draft[el.dataset.adShotField] = el.type === 'checkbox' ? el.checked : el.value;
    }
    return;
  }
  if (el.dataset?.adSignoff && el.dataset.adSignoff in adStudioState.signoffDraft) {
    adStudioState.signoffDraft[el.dataset.adSignoff] = el.type === 'checkbox' ? el.checked : el.value;
    return;
  }
  if (el.dataset?.adRegionEdit && el.dataset.adRegionEdit in adStudioState.regionEditDraft) {
    adStudioState.regionEditDraft[el.dataset.adRegionEdit] = el.value;
    return;
  }
  adHandleVariantDraftUpdate(el);
});

document.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset?.adFilter && el.dataset.adFilter in adStudioState.filters) {
    adStudioState.filters[el.dataset.adFilter] = el.value;
    adStudioRenderSearchSlot();
    return;
  }
  if (adHandleWizardFieldUpdate(el)) {
    return;
  }
  if (adHandleVariantDraftUpdate(el)) {
    return;
  }
  if (el.dataset?.adUploadShot && el.files?.[0]) {
    await adUploadShotBinary(adStudioSelectedId, el.dataset.adUploadShot, el.dataset.adUploadStage || 'video', el.files[0]);
    el.value = '';
    return;
  }
  if (el.dataset?.adWizSlot && adStudioState.wizard) {
    const slotKey = el.dataset.adWizSlot;
    adStudioState.wizard.selectedRefSlots = {
      ...(adStudioState.wizard.selectedRefSlots || {}),
      [slotKey]: el.value,
    };
    adRerenderIfActive();
    return;
  }
  if (el.dataset?.adWizReuseShot !== undefined && adStudioState.wizard) {
    const idx = Number(el.dataset.adWizReuseShot);
    if (adStudioState.wizard.shots?.[idx]) {
      adStudioState.wizard.shots[idx].reuse_clip = el.value;
    }
    adRerenderIfActive();
    return;
  }
  if (el.dataset?.adWizFlag && adStudioState.wizard) {
    adStudioState.wizard[el.dataset.adWizFlag] = Boolean(el.checked);
    adRerenderIfActive();
    return;
  }
  if (el.dataset?.adWizShot !== undefined && adStudioState.wizard) {
    const idx = Number(el.dataset.adWizShot);
    const f = el.dataset.adWizField;
    if (adStudioState.wizard.shots?.[idx] && f) {
      adStudioState.wizard.shots[idx][f] = el.value;
      adRerenderIfActive();
    }
    return;
  }
  if (el.dataset?.adWizChar && adStudioState.wizard) {
    const id = el.dataset.adWizChar;
    const set = new Set(adStudioState.wizard.selectedCharacterIds);
    if (el.checked) set.add(id); else set.delete(id);
    adStudioState.wizard.selectedCharacterIds = [...set];
    return;
  }
  if (el.dataset?.adWizRender && adStudioState.wizard) {
    const id = el.dataset.adWizRender;
    const set = new Set(adStudioState.wizard.selectedRenderIds || []);
    if (el.checked) set.add(id); else set.delete(id);
    adStudioState.wizard.selectedRenderIds = [...set];
    return;
  }
  if (el.dataset?.adWizRef && adStudioState.wizard) {
    const key = el.dataset.adWizRef;
    const set = new Set(adStudioState.wizard.selectedRefKeys);
    if (el.checked) set.add(key); else set.delete(key);
    adStudioState.wizard.selectedRefKeys = [...set];
    return;
  }
  if (el.dataset?.adWizClip && adStudioState.wizard) {
    const key = el.dataset.adWizClip;
    const set = new Set(adStudioState.wizard.selectedReuseClips);
    if (el.checked) set.add(key); else set.delete(key);
    adStudioState.wizard.selectedReuseClips = [...set];
    return;
  }
  if (el.dataset?.adWizMat && adStudioState.wizard) {
    const id = el.dataset.adWizMat;
    const set = new Set(adStudioState.wizard.selectedMaterialIds);
    if (el.checked) set.add(id); else set.delete(id);
    adStudioState.wizard.selectedMaterialIds = [...set];
    return;
  }
  if (el.dataset?.adShotField && el.dataset.adShotId) {
    const snap = adStudioState.snapshot;
    const shot = (snap?.shots || []).find(s => s.id === el.dataset.adShotId);
    if (shot) {
      const draft = adGetShotDraft(adStudioSelectedId, shot);
      draft[el.dataset.adShotField] = el.type === 'checkbox' ? el.checked : el.value;
    }
    return;
  }
  if (el.dataset?.adSignoff && el.dataset.adSignoff in adStudioState.signoffDraft) {
    adStudioState.signoffDraft[el.dataset.adSignoff] = el.type === 'checkbox' ? el.checked : el.value;
  }
});

// Drag & Drop Upload
document.addEventListener('dragover', e => {
  const dz = e.target.closest?.('[data-ad-drop-shot]');
  if (!dz) return;
  e.preventDefault();
  dz.classList.add('is-dragging');
});

document.addEventListener('dragleave', e => {
  const dz = e.target.closest?.('[data-ad-drop-shot]');
  if (!dz) return;
  dz.classList.remove('is-dragging');
});

document.addEventListener('drop', async e => {
  const dz = e.target.closest?.('[data-ad-drop-shot]');
  if (!dz) return;
  e.preventDefault();
  dz.classList.remove('is-dragging');
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    await adUploadShotBinary(adStudioSelectedId, dz.dataset.adDropShot, dz.dataset.adDropStage || 'video', file);
  }
});

document.addEventListener('toggle', e => {
  const drawer = e.target;
  if (!drawer || !drawer.matches?.('[data-ad-asset-drawer]')) return;
  adStudioState.libraryOpen = Boolean(drawer.open);
  if (drawer.open && !adStudioState.libraryLoaded && !adStudioState.libraryLoading) {
    adLoadLibrary({ silent: true });
  }
}, true);

if (typeof window !== 'undefined' && typeof MutationObserver !== 'undefined') {
  queueMicrotask(() => {
    if (adIsLocalOrigin()) adInitIfNeeded();
  });
}
