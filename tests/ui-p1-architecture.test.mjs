import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function makeElement(tag = 'div', id = '') {
  const el = {
    tagName: tag.toUpperCase(),
    id,
    _innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    className: '',
    dataset: {},
    attrs: {},
    children: [],
    classList: {
      _set: new Set(),
      add(...xs) { xs.forEach(x => this._set.add(x)); },
      remove(...xs) { xs.forEach(x => this._set.delete(x)); },
      toggle(x, f) { const on = f === undefined ? !this._set.has(x) : !!f; if (on) this._set.add(x); else this._set.delete(x); return on; },
      contains(x) { return this._set.has(x); }
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelector: () => null,
    querySelectorAll: () => [],
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); }
  };
  return el;
}

function loadP1Context(initialHash = '') {
  const appEl = makeElement('div', 'app');
  const stageEl = makeElement('div', 'viewStage');
  const searchEl = makeElement('input', 'search');
  const saveEl = makeElement('button', 'save-state');
  const topbarTitleEl = makeElement('span', 'topbarTitle');
  const shellEl = makeElement('div', 'workbenchShell');
  const toastEl = makeElement('div', 'toast');
  const listeners = {};
  const winListeners = {};
  const navBtns = ['home', 'inspiration', 'topics', 'creation', 'reference', 'production', 'grok', 'publishing', 'review', 'accounts', 'settings'].map(k => {
    const b = makeElement('button');
    b.dataset.nav = k;
    const c = makeElement('span');
    b.querySelector = s => s === '.count' ? c : null;
    b._countEl = c;
    return b;
  });

  const bySel = s => {
    if (s === '#app') return appEl;
    if (s === '#viewStage') return stageEl;
    if (s === '#search') return searchEl;
    if (s === '#save-state') return saveEl;
    if (s === '#topbarTitle') return topbarTitleEl;
    if (s === '#workbenchShell') return shellEl;
    if (s === '#toast') return toastEl;
    if (s === '[data-slot="home-schedule-body"]') return slotSchedule;
    return null;
  };
  const slotSchedule = makeElement('section');

  const locationObj = { hash: initialHash, origin: 'http://127.0.0.1:4318' };
  const historyCalls = [];
  const ctx = {
    OpenCC: { Converter: () => s => String(s ?? '') },
    URLSearchParams,
    crypto: { randomUUID: () => 'uuid-test-1' },
    localStorage: { _m: new Map(), getItem(k) { return this._m.get(k) ?? null; }, setItem(k, v) { this._m.set(k, String(v)); } },
    location: locationObj,
    history: {
      replaceState(_s, _t, u) { locationObj.hash = u; historyCalls.push(['replace', u]); },
      pushState(_s, _t, u) { locationObj.hash = u; historyCalls.push(['push', u]); }
    },
    window: { addEventListener(t, fn) { (winListeners[t] ??= []).push(fn); } },
    document: {
      activeElement: null,
      querySelector: bySel,
      getElementById: id => bySel('#' + id),
      querySelectorAll: s => s === '#mainNav button[data-nav]' ? navBtns : [],
      addEventListener(t, fn) { (listeners[t] ??= []).push(fn); }
    },
    fetch: async () => ({ ok: true, json: async () => ({ items: [{ id: 'settings', kind: 'settings', day: '', payload: { goals: { factory: 3, calm: 15, ads: 3 } } }] }) }),
    setTimeout,
    clearTimeout,
    setInterval() {},
    queueMicrotask() {},
    MutationObserver: class { observe() {} },
    publishingPage: () => '<div>pub</div>',
    grokPage: () => '<div>grok</div>',
    materialLibraryPage: () => '<div>mat</div>',
    signalsPage: () => '<div>sig</div>',
    matrixAccountPage: () => '<div>acc</div>',
    reviewWorkspace: () => '<div>rev</div>',
    productionWorkspacePage: () => '<div>prod</div>',
    topicBankPage: () => '<div>topics</div>',
    topicJobs: new Map(),
    buildCalmGrokPrompt: () => '',
    buildStoryGrokPrompt: () => '',
    factoryStrategyDetails: () => '',
    factoryPreparationFields: () => '',
    factoryPresenterId: () => '',
    scriptPlanningAgent: () => 'Codex',
    inspirationOriginLabels: { manual: '手工' },
    inspirationOrigin: () => ({ key: 'manual', label: '手工' })
  };

  vm.createContext(ctx);
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const scriptSrc = fs.readFileSync(new URL('../src/codex-script-ui.js', import.meta.url), 'utf8');
  vm.runInContext(appSrc + '\n' + scriptSrc, ctx);
  return { ctx, appEl, stageEl, searchEl, navBtns, locationObj, historyCalls, listeners, winListeners, slotSchedule };
}

test('src/app.js removes the legacy #search selectionStart/setSelectionRange cursor hack', () => {
  const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.equal(src.includes('selectionStart'), false);
  assert.equal(src.includes('setSelectionRange'), false);
});

test('parseHash and buildHash roundtrip views and editor tabs while preserving #local-sync=', () => {
  const { ctx, locationObj } = loadP1Context('#/topics');
  const norm = v => JSON.parse(JSON.stringify(v));
  assert.deepEqual(norm(ctx.parseHash('#/home')), { view: 'home' });
  assert.deepEqual(norm(ctx.parseHash('#/topics')), { view: 'topics' });
  assert.deepEqual(norm(ctx.parseHash('#/editor/content-1?tab=execution')), { view: 'editor', selected: 'content-1', editorTab: 'execution' });
  assert.equal(ctx.parseHash('#local-sync=abc-123'), null);

  locationObj.hash = '#local-sync=abc-123';
  ctx.syncHashFromState();
  assert.equal(locationObj.hash, '#local-sync=abc-123');
});

test('renderShell keeps persistent #search DOM node intact across navigation and patchSearchView', () => {
  const { ctx, appEl, stageEl, searchEl } = loadP1Context('');
  ctx.renderShell();
  const initialAppHtml = appEl.innerHTML;
  assert.ok(initialAppHtml.includes('id="search"'));
  assert.ok(initialAppHtml.includes('id="viewStage"'));
  assert.ok(initialAppHtml.includes('data-sidebar-collapse'));

  ctx.render();
  assert.equal(ctx.document.querySelector('#search'), searchEl);
  const afterShellHtml = appEl.innerHTML;

  // Switching views replaces only #viewStage without touching #app shell or #search node
  vm.runInContext("view='topics'; render();", ctx);
  assert.equal(appEl.innerHTML, afterShellHtml);
  assert.equal(stageEl.innerHTML, '<div>topics</div>');
  assert.equal(ctx.document.querySelector('#search'), searchEl);
});

test('home overview renders 3 quota progress cards (met/warn), blocker direct links, and unconverted leads', () => {
  const { ctx } = loadP1Context('');
  const day = vm.runInContext('TODAY', ctx);
  const seedRows = [
    { id: 'settings', kind: 'settings', day: '', payload: { goals: { factory: 1, calm: 2, ads: 1 } } },
    { id: 't1', kind: 'task', day, payload: { title: '实拍已达标', code: 'F-01', channel: 'factory', status: '待素材', duration: 30, referenceIds: [], stages: [] } },
    { id: 't2', kind: 'task', day, payload: { title: '解压制作中', code: 'A-01', channel: 'ads', contentFormat: 'relaxation', status: '待制作', duration: 10, referenceIds: [], stages: [] } },
    { id: 'idea-1', kind: 'inspiration', day: '', payload: { title: '未转化买家疑问', channel: 'factory', notes: '客户问圈口' } }
  ];
  vm.runInContext(`rows = ${JSON.stringify(seedRows)};`, ctx);
  const html = ctx.homeDashboard();
  assert.ok(html.includes('home-quota-card is-met'));
  assert.ok(html.includes('已达标'));
  assert.ok(html.includes('home-quota-card is-warn'));
  assert.ok(html.includes('缺口 2 条'));
  assert.ok(html.includes('data-open="t1"'));
  assert.ok(html.includes('data-home-open-grok="t2"'));
  assert.ok(html.includes('data-home-promote="idea-1"'));
});

test('3-column script desk renders live word metrics, checklist progress, amber facts card, and quick materials', () => {
  const { ctx } = loadP1Context('');
  const day = vm.runInContext('TODAY', ctx);
  const seedRows = [
    { id: 'r1', kind: 'reference', day: '', payload: { title: '原石A视频', status: '可用', project: 'P-100' } },
    { id: 't1', kind: 'task', day, payload: { title: '手镯定制', code: 'F-02', channel: 'factory', status: '脚本中', duration: 30, platform: 'Facebook', account: '', script: '你好这是三十秒的测试口播文本内容', facts: '待核实尺寸', notes: '', checks: { voice: true, product: true, source: false, subtitle: false, cta: false }, referenceIds: ['r1'], stages: [] } }
  ];
  vm.runInContext(`rows = ${JSON.stringify(seedRows)}; view='creation'; selected='t1';`, ctx);
  const html = ctx.scriptDeskPage();
  assert.ok(html.includes('data-script-list-toggle'));
  assert.ok(html.includes('data-slot="script-topic-scroll"'));
  assert.ok(html.includes('class="script-meta-bar"'));
  assert.ok(html.includes('复制 Codex 策划稿'));
  assert.ok(html.includes('data-script-word-metrics>约 16 字 · 预计 4 秒</span>'));
  assert.ok(html.includes('data-slot="script-checklist"'));
  assert.ok(html.includes('2/5'));
  assert.ok(html.includes('class="script-facts-card"'));
  assert.ok(html.includes('事实边界与合规红线'));
  assert.ok(html.includes('data-quick-ref="r1" checked'));
});

test('boot sequence with empty rows and hash #/topics does not crash syncHomeSelection or trigger TDZ on trailing modules', () => {
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const scriptSrc = fs.readFileSync(new URL('../src/codex-script-ui.js', import.meta.url), 'utf8');
  const appEl = makeElement('div', 'app');
  const stageEl = makeElement('div', 'viewStage');
  const shellEl = makeElement('div', 'workbenchShell');
  const topbarTitleEl = makeElement('span', 'topbarTitle');
  const saveEl = makeElement('button', 'save-state');
  const searchEl = makeElement('input', 'search');
  const locationObj = { hash: '#/topics', origin: 'http://127.0.0.1:4318' };
  const ctx = {
    OpenCC: { Converter: () => s => String(s ?? '') },
    URLSearchParams,
    crypto: { randomUUID: () => 'uuid-test-boot' },
    localStorage: { _m: new Map(), getItem(k) { return this._m.get(k) ?? null; }, setItem(k, v) { this._m.set(k, String(v)); } },
    location: locationObj,
    history: { replaceState(_s, _t, u) { locationObj.hash = u; }, pushState(_s, _t, u) { locationObj.hash = u; } },
    window: { addEventListener() {} },
    document: {
      activeElement: null,
      querySelector: s => s === '#app' ? appEl : s === '#viewStage' ? stageEl : s === '#workbenchShell' ? shellEl : s === '#topbarTitle' ? topbarTitleEl : s === '#save-state' ? saveEl : s === '#search' ? searchEl : null,
      getElementById: id => id === 'viewStage' ? stageEl : id === 'app' ? appEl : null,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    fetch: async () => ({ ok: true, json: async () => ({ items: [] }) }),
    setTimeout, clearTimeout, setInterval() {}, queueMicrotask() {},
    MutationObserver: class { observe() {} },
    publishingPage: () => '', grokPage: () => '', materialLibraryPage: () => '', signalsPage: () => '', matrixAccountPage: () => '', reviewWorkspace: () => '', productionWorkspacePage: () => '',
    topicBankPage: () => `<div>${topicLoaded ? 'loaded' : 'init'}</div>`,
    topicJobs: new Map(),
    buildCalmGrokPrompt: () => '', buildStoryGrokPrompt: () => '', factoryStrategyDetails: () => '', factoryPreparationFields: () => '', factoryPresenterId: () => '',
    scriptPlanningAgent: () => 'Codex', inspirationOriginLabels: { manual: '手工' }, inspirationOrigin: () => ({ key: 'manual', label: '手工' })
  };
  vm.createContext(ctx);
  // Trailing let bindings emulate src/topic-codex-ui.js loaded after src/app.js in single bundle
  vm.runInContext(appSrc + '\n' + scriptSrc + '\nlet topicLoaded = true;\n', ctx);
  assert.equal(locationObj.hash, '#/topics');
  assert.doesNotThrow(() => ctx.syncHomeSelection());
});
