import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function makeEl(tag = 'div', id = '') {
  return {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    innerHTML: '',
    textContent: '',
    dataset: {},
    attrs: {},
    classList: {
      _set: new Set(),
      add(...xs) { xs.forEach(x => this._set.add(x)); },
      remove(...xs) { xs.forEach(x => this._set.delete(x)); },
      toggle(x, f) { const on = f === undefined ? !this._set.has(x) : !!f; if (on) this._set.add(x); else this._set.delete(x); return on; },
      contains(x) { return this._set.has(x); }
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    closest() { return null; },
    querySelector: () => null,
    querySelectorAll: () => [],
    select() {}
  };
}

test('CSS layers keep zero !important, zero legacy overrides, and include P2 sticky-col and responsive drawers', () => {
  const files = fs.readdirSync(new URL('../src/styles', import.meta.url)).filter(f => f.endsWith('.css')).sort();
  const css = files.map(f => fs.readFileSync(new URL('../src/styles/' + f, import.meta.url), 'utf8')).join('\n');
  assert.equal(css.includes('!important'), false);
  assert.equal(css.includes(':has(.workbench-shell)'), false);
  assert.equal(/#e9f1c5/i.test(css), false);
  assert.equal(/#f3f4f5/i.test(css), false);
  assert.ok(css.includes('.ink-table th.sticky-col'));
  assert.ok(css.includes('.topic-kanban'));
  assert.ok(css.includes('.grok-steps-capsule'));
  assert.ok(css.includes('.script-desk.is-drawer-open .script-context'));
  assert.ok(css.includes('.workbench-shell.is-mobile-nav-open .sidebar'));
});

test('signalsPage renders single-row filterbar and inline promotes without leaving inspiration', async () => {
  const clickListeners = [];
  let patchedSelector = null;
  let toastMsg = '';
  let navSynced = 0;
  const savedItems = [];
  const ctx = {
    query: '',
    TODAY: '2026-10-15',
    day: '2026-10-15',
    view: 'inspiration',
    rows: [
      { id: 'idea-1', kind: 'inspiration', day: '2026-10-15', payload: { title: '手镯选圈口疑问', channel: 'factory', notes: '客户问圈口', source: '' } }
    ],
    channels: { factory: { short: '真实拍摄', color: 'green', tag: '定制' }, calm: { short: '翡翠故事', color: 'amber', tag: '情感' }, ads: { short: '解压视频', color: 'blue', tag: '放松' } },
    settings: () => ({ ignoredSignals: [] }),
    tasks: () => ctx.rows.filter(r => r.kind === 'task' && !r.payload.archived),
    inspirations: () => ctx.rows.filter(r => r.kind === 'inspiration' && !r.payload.archived),
    toSimple: s => String(s ?? ''),
    esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    inspirationOrigin: () => ({ key: 'manual', label: '手工' }),
    safeLink: s => String(s || ''),
    defaultTask: (channel, title, idx, d) => ({ id: 't-new-1', kind: 'task', day: d, payload: { title, code: 'F-99', channel, status: '待选题', duration: 30, referenceIds: [], stages: [] } }),
    saveItem: async item => { savedItems.push(item); },
    patchSlot: (sel) => { patchedSelector = sel; return true; },
    syncNavState: () => { navSynced++; },
    toast: msg => { toastMsg = msg; },
    render: () => { throw new Error('Should inline-patch instead of full render'); },
    document: { addEventListener(t, fn) { if (t === 'click') clickListeners.push(fn); } },
    setInterval() {},
    queueMicrotask() {},
    reachLoaded: true,
    socialLoaded: true,
    reachFeed: { items: [], errors: [] },
    socialFeed: { items: [], configured: false },
    reachError: '',
    socialError: '',
    socialPlatform: 'all',
    reachMetricObservation: () => ({ value: null, approximate: false }),
    loadReach() {},
    loadSocial() {}
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/video-cover.js', import.meta.url), 'utf8').replaceAll('export ', ''), ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/creative-leads.js', import.meta.url), 'utf8').replaceAll('export ', ''), ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/signals-ui.js', import.meta.url), 'utf8'), ctx);
  vm.runInContext("signalAttempted=true; signalFeed={items:[],updatedAt:'2026-10-15T00:00:00Z',errors:[],config:{keywords:['翡翠']}};", ctx);

  const html = ctx.signalsPage();
  assert.ok(html.includes('intel-filterbar'));
  assert.ok(html.includes('data-signal-lane="factory"'));
  assert.equal(html.includes('data-local-search="signals"'), false);
  assert.ok(html.includes('data-signal-promote="idea-1"'));

  const btn = { dataset: { signalPromote: 'idea-1' }, hasAttribute: () => false };
  const ev = { target: { closest: sel => sel === 'button' ? btn : null } };
  await Promise.all(clickListeners.map(fn => fn(ev)));
  assert.equal(ctx.view, 'inspiration');
  assert.equal(savedItems.length, 1);
  assert.equal(patchedSelector, '[data-slot="signals-body"]');
  assert.equal(navSynced, 1);
  assert.ok(toastMsg.includes('选题'));
});

test('topicBankPage renders compact filterbar and switches cleanly between list and 4-column kanban', () => {
  const ctx = {
    day: '2026-10-15',
    filter: 'all',
    query: '',
    rows: [
      { id: 't1', kind: 'task', day: '2026-10-15', payload: { title: '选料待拍', code: 'F-01', channel: 'factory', status: '待选题', duration: 30, referenceIds: [] } },
      { id: 't2', kind: 'task', day: '2026-10-15', payload: { title: '故事写稿', code: 'C-01', channel: 'calm', contentFormat: 'jade_story', status: '脚本中', duration: 60, referenceIds: [] } },
      { id: 't3', kind: 'task', day: '2026-10-15', payload: { title: '解压已发布', code: 'A-01', channel: 'ads', status: '已发布', duration: 10, referenceIds: [] } }
    ],
    listTasks: () => ctx.rows,
    statuses: ['待选题', '脚本中', '待素材', '待制作', '待审核', '待发布', '已发布', '已复盘'],
    filters: () => '<div class="filters"></div>',
    toSimple: s => String(s ?? ''),
    esc: s => String(s ?? ''),
    channels: { factory: { short: '真实拍摄', color: 'green', tag: '定制' }, calm: { short: '翡翠故事', color: 'amber', tag: '情感' }, ads: { short: '解压视频', color: 'blue', tag: '放松' } },
    contentChannel: p => ctx.channels[p.channel],
    location: { origin: 'test' },
    document: { getElementById: () => null, addEventListener() {} },
    MutationObserver: class { observe() {} },
    setInterval() {},
    queueMicrotask() {}
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/topic-codex-ui.js', import.meta.url), 'utf8'), ctx);
  const listHtml = ctx.topicBankPage();
  assert.equal(listHtml.includes('data-local-search="topics"'), false);
  assert.ok(listHtml.includes('data-topic-view="list"'));
  assert.ok(listHtml.includes('data-topic-view="board"'));
  assert.ok(listHtml.includes('sticky-table-wrap'));

  vm.runInContext("topicViewMode='board';", ctx);
  const boardHtml = ctx.topicLibrarySectionHtml();
  assert.ok(boardHtml.includes('class="topic-kanban"'));
  assert.ok(boardHtml.includes('待选题'));
  assert.ok(boardHtml.includes('策划与脚本'));
  assert.ok(boardHtml.includes('制作与审核'));
  assert.ok(boardHtml.includes('发布与复盘'));
});

test('grok-web-ui renders 3-step collab capsule and [data-grok-copy] shows copied feedback + advances state', async () => {
  const clickListeners = [];
  const stateEl = makeEl('select', 'grok-state');
  stateEl.value = '待网页生成';
  const stepsSlot = makeEl('div');
  const updEl = makeEl('span');
  const copyBtn = makeEl('button');
  copyBtn.isConnected = true;
  copyBtn.hasAttribute = a => a === 'data-grok-copy';
  copyBtn.dataset = {};
  const promptEl = makeEl('textarea', 'grok-prompt');
  const existingTask = { id: 'g-1', kind: 'task', day: '2026-10-15', payload: { title: '水滴', channel: 'ads', duration: 10, webProduction: { provider: 'grok', duration: 10, state: '待网页生成', action: '水滴滑过', prompt: '' } } };
  const formEl = {
    dataset: { id: 'g-1', copiedAt: '' },
    elements: {
      title: { value: '水滴' },
      action: { value: '水滴滑过' },
      prompt: { value: '' },
      provider: { value: 'grok' },
      duration: { value: '10' },
      reference: { type: 'checkbox', checked: false, value: '' },
      channel: { value: 'ads' },
      state: stateEl,
      existing: { value: '' },
      namedItem: k => formEl.elements[k]
    },
    querySelector: sel => sel === '[data-slot="grok-form-steps"]' ? stepsSlot : sel === '[data-grok-updated]' ? updEl : null,
    querySelectorAll: () => []
  };
  let savedRecord = null;
  let scheduledTimeout = null;
  const ctx = {
    URL, Date, Math,
    query: '',
    rows: [existingTask],
    tasks: () => ctx.rows,
    activeLane: () => true,
    channels: { ads: { short: '解压视频' }, calm: { short: '翡翠故事' } },
    contentChannel: p => ctx.channels[p.channel],
    buildCalmGrokPrompt: () => 'AI解压提示词内容',
    buildStoryGrokPrompt: () => '',
    esc: s => String(s ?? ''),
    navigator: { clipboard: { writeText: async () => {} } },
    saveItem: async item => { savedRecord = item; },
    patchSlot: () => true,
    syncNavState() {},
    toast() {},
    document: {
      addEventListener(t, fn) { if (t === 'click') clickListeners.push(fn); },
      querySelector: sel => sel === '#grok-web-form' ? formEl : sel === '#grok-prompt' ? promptEl : null
    },
    FormData: class { constructor(f) { this.f = f; } *[Symbol.iterator]() { yield ['title', '水滴']; yield ['action', '水滴滑过']; yield ['prompt', '']; yield ['provider', 'grok']; yield ['duration', '10']; yield ['channel', 'ads']; yield ['state', stateEl.value]; } },
    setInterval() {},
    setTimeout(fn, ms) { scheduledTimeout = { fn, ms }; return 1; },
    clearTimeout() {}
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/grok-web-ui.js', import.meta.url), 'utf8'), ctx);
  const pageHtml = ctx.grokPage();
  assert.ok(pageHtml.includes('grok-steps-capsule'));
  assert.ok(pageHtml.includes('待复制提示词'));
  assert.ok(pageHtml.includes('外部生成中'));
  assert.ok(pageHtml.includes('已回填成片'));
  assert.ok(pageHtml.includes('一键复制提示词'));

  const ev = { target: { closest: sel => sel === 'button' ? copyBtn : null } };
  await Promise.all(clickListeners.filter(fn => fn.constructor.name === 'AsyncFunction').map(fn => fn(ev)));
  assert.equal(copyBtn.textContent, '✓ 已复制');
  assert.equal(copyBtn.classList.contains('is-copied'), true);
  assert.equal(stateEl.value, '网页生成中');
  assert.equal(savedRecord.payload.webProduction.state, '网页生成中');
  assert.ok(savedRecord.payload.webProduction.updatedAt);
  assert.ok(stepsSlot.innerHTML.includes('is-done'));
  assert.equal(scheduledTimeout.ms, 2000);
  scheduledTimeout.fn();
  assert.equal(copyBtn.textContent, '一键复制提示词');
  assert.equal(copyBtn.classList.contains('is-copied'), false);
});

test('publishing, review, and matrix accounts render Ink Jade sticky-col monospace tables', () => {
  const ctx = {
    day: '2026-10-15',
    view: 'publishing',
    filter: 'all',
    query: '',
    rows: [
      { id: 't1', kind: 'task', day: '2026-10-15', payload: { title: '测试发布', code: 'F-01', channel: 'factory', status: '已发布', publishPlans: { fb: { platform: 'facebook', accountId: 'acc1', accountLabel: 'FB主号', title: 'FB标题', state: '已发布（手动回填）', plannedAt: '2026-10-15T18:00', metrics: { views: 500, completionRate: 42 } } } } },
      { id: 'acc1', kind: 'account', day: '', payload: { accountType: 'platform', platformId: 'facebook', role: '主账号', status: '使用中', title: 'FB主账号', accountLabel: '@jade', market: '台湾', language: '繁体中文', owner: '小雪', quota: 3 } }
    ],
    tasks: () => ctx.rows.filter(r => r.kind === 'task'),
    accounts: () => ctx.rows.filter(r => r.kind === 'account'),
    channels: { factory: { short: '真实拍摄', color: 'green', tag: '定制' }, calm: { short: '翡翠故事', color: 'amber', tag: '情感' }, ads: { short: '解压视频', color: 'blue', tag: '放松' } },
    contentChannel: p => ctx.channels[p.channel],
    activeLane: () => true,
    filters: () => '',
    esc: s => String(s ?? ''),
    toSimple: s => String(s ?? ''),
    structuredClone,
    URL,
    document: { addEventListener() {} },
    queueMicrotask() {},
    location: { origin: 'http://127.0.0.1:4318' }
  };
  vm.createContext(ctx);
  const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  vm.runInContext(app.split('\n').find(l => l.startsWith('const metricKeys=')), ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/matrix-ui.js', import.meta.url), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/publishing-ui.js', import.meta.url), 'utf8'), ctx);
  vm.runInContext('publishEnvLoaded=true; matrixEnv.local=true; matrixEnvLoading=true;', ctx);

  const pubHtml = ctx.publishingWorkspace();
  assert.ok(pubHtml.includes('sticky-table-wrap'));
  assert.ok(pubHtml.includes('ink-table'));
  assert.ok(pubHtml.includes('class="sticky-col'));

  const revHtml = ctx.reviewWorkspace();
  assert.ok(revHtml.includes('sticky-table-wrap'));
  assert.ok(revHtml.includes('ink-table'));
  assert.ok(revHtml.includes('500'));

  const accHtml = ctx.matrixAccountPage();
  assert.ok(accHtml.includes('sticky-table-wrap'));
  assert.ok(accHtml.includes('FB主账号'));
});

test('full concatenated browser bundle evaluates without TDZ or ReferenceError at boot', () => {
  const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const bundle =
    read('src/shooting-script-print.js').replace("import OpenCC from 'opencc-js/t2cn';", '').replaceAll('export ', '') + '\n' +
    read('src/factory-policy.js').replaceAll('export ', '') + '\n' +
    read('src/video-cover.js').replaceAll('export ', '') + '\n' +
    read('src/creative-leads.js').replaceAll('export ', '') + '\n' +
    read('src/factory-research.js').replaceAll('export ', '') + '\n' +
    read('src/inspiration-origin.js').replaceAll('export ', '') + '\n' +
    read('src/grok-prompt.js').replaceAll('export ', '') + '\n' +
    read('src/app.js') + '\n' +
    read('src/sync-ui.js') + '\n' +
    read('src/drive-ui.js') + '\n' +
    read('src/signals-ui.js') + '\n' +
    read('src/social-ui.js') + '\n' +
    read('src/reach-ui.js') + '\n' +
    read('src/grok-web-ui.js') + '\n' +
    read('src/codex-script-ui.js') + '\n' +
    read('src/publishing-ui.js') + '\n' +
    read('src/matrix-ui.js') + '\n' +
    read('src/topic-codex-ui.js') + '\n' +
    read('src/character-lab/prompts.js').replaceAll('export ', '') + '\n' +
    read('src/character-lab/client.js') + '\n' +
    read('src/viral-structure-ui.js');

  const els = new Map([
    ['#app', makeEl('div', 'app')],
    ['#viewStage', makeEl('div', 'viewStage')],
    ['#workbenchShell', makeEl('div', 'workbenchShell')],
    ['#topbarTitle', makeEl('span', 'topbarTitle')],
    ['#save-state', makeEl('button', 'save-state')],
    ['#search', makeEl('input', 'search')],
    ['#toast', makeEl('div', 'toast')],
    ['#modal', makeEl('dialog', 'modal')]
  ]);
  const ctx = {
    OpenCC: { Converter: () => s => String(s ?? '') },
    URL, URLSearchParams, Date, Math, Intl, Promise, Set, Map, JSON, Number, String, Array, Object, Boolean, RegExp, Error,
    crypto: { randomUUID: () => 'uuid-full-boot' },
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '#/home', origin: 'http://127.0.0.1:4318', href: 'http://127.0.0.1:4318/#/home' },
    history: { replaceState() {}, pushState() {} },
    window: { addEventListener() {}, matchMedia: () => ({ matches: false }) },
    document: {
      activeElement: null,
      querySelector: sel => els.get(sel) || null,
      getElementById: id => els.get('#' + id) || null,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    fetch: async () => ({ ok: true, json: async () => ({ items: [] }) }),
    setTimeout, clearTimeout, setInterval() {}, queueMicrotask() {},
    MutationObserver: class { observe() {} }
  };
  ctx.window.location = ctx.location;
  vm.createContext(ctx);
  assert.doesNotThrow(() => vm.runInContext(bundle, ctx));
  assert.doesNotThrow(() => ctx.syncNavState());
  assert.doesNotThrow(() => vm.runInContext("view='creation'; render();", ctx));
  assert.doesNotThrow(() => vm.runInContext("view='characters'; render();", ctx));
  assert.doesNotThrow(() => vm.runInContext("view='inspiration'; render();", ctx));
});
