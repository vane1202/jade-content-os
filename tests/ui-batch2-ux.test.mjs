import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function makeElement(tag = 'div', id = '') {
  return {
    tagName: tag.toUpperCase(),
    id,
    _innerHTML: '',
    textContent: '',
    value: '',
    placeholder: '',
    hidden: false,
    open: false,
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
    hasAttribute(k) { return Object.hasOwn(this.attrs, k); },
    focus() {},
    closest() { return null; },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); }
  };
}

test('topbar search hides on settings/grok/editor/character-detail and shows dynamic placeholders elsewhere', () => {
  const appEl = makeElement('div', 'app');
  const stageEl = makeElement('div', 'viewStage');
  const searchWrap = makeElement('div', 'searchWrap');
  const searchEl = makeElement('input', 'search');
  const els = new Map([
    ['#app', appEl],
    ['#viewStage', stageEl],
    ['.topbar .search', searchWrap],
    ['#search', searchEl],
    ['#toast', makeElement('div', 'toast')],
    ['#modal', makeElement('dialog', 'modal')]
  ]);
  const ctx = {
    OpenCC: { Converter: () => s => String(s ?? '') },
    URLSearchParams,
    crypto: { randomUUID: () => 'uuid-search' },
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '#/home', origin: 'http://127.0.0.1:4318' },
    history: { replaceState() {}, pushState() {} },
    window: { addEventListener() {}, matchMedia: () => ({ matches: false }) },
    document: {
      activeElement: null,
      title: '',
      querySelector: sel => els.get(sel) || null,
      getElementById: id => els.get('#' + id) || null,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    fetch: async () => ({ ok: true, json: async () => ({ items: [] }) }),
    setTimeout,
    clearTimeout,
    setInterval() {},
    queueMicrotask() {},
    MutationObserver: class { observe() {} },
    characterLabSelectedId: ''
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'), ctx);

  vm.runInContext("view='home'; syncNavState();", ctx);
  assert.equal(searchWrap.hidden, false);
  assert.equal(searchEl.placeholder, '搜索今日排产…');

  vm.runInContext("view='settings'; syncNavState();", ctx);
  assert.equal(searchWrap.hidden, true);

  vm.runInContext("view='grok'; syncNavState();", ctx);
  assert.equal(searchWrap.hidden, true);

  vm.runInContext("view='editor'; syncNavState();", ctx);
  assert.equal(searchWrap.hidden, true);

  vm.runInContext("view='characters'; characterLabSelectedId='c-1'; syncNavState();", ctx);
  assert.equal(searchWrap.hidden, true);

  vm.runInContext("view='characters'; characterLabSelectedId=''; syncNavState();", ctx);
  assert.equal(searchWrap.hidden, false);
  assert.equal(searchEl.placeholder, '搜索角色名称、特征…');
});

test('intelCleanExcerpt strips Markdown headings and bold/code ticks while keeping #hashtags', () => {
  const ctx = {
    query: '',
    TODAY: '2026-10-15',
    day: '2026-10-15',
    view: 'inspiration',
    rows: [],
    settings: () => ({ ignoredSignals: [] }),
    inspirations: () => [],
    toSimple: String,
    esc: String,
    inspirationOrigin: () => ({ label: '手工' }),
    safeLink: String,
    document: { addEventListener() {} },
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

  const cleaned = ctx.intelCleanExcerpt('### 一、选购避坑\n**重点** 看 `证书` 与自然光 #翡翠定制', '无关标题');
  assert.equal(cleaned.includes('###'), false);
  assert.equal(cleaned.includes('**'), false);
  assert.equal(cleaned.includes('`'), false);
  assert.ok(cleaned.includes('一、选购避坑 重点 看 证书 与自然光 #翡翠定制'));
});

test('matrixAccountPage defaults to table view, toggles to cards, and tucks profileDir in path-disclosure', () => {
  const clickListeners = [];
  const ctx = {
    query: '',
    rows: [
      { id: 'acc1', kind: 'account', day: '', payload: { accountType: 'platform', platformId: 'facebook', role: '主账号', status: '使用中', title: 'FB主号', accountLabel: '@jade', market: '台湾', language: '繁体中文', owner: '小雪', quota: 3 } }
    ],
    tasks: () => [],
    accounts: () => ctx.rows,
    platformAccounts: () => ctx.rows,
    esc: s => String(s ?? ''),
    render() {},
    document: { addEventListener(t, fn) { if (t === 'click') clickListeners.push(fn); } },
    queueMicrotask() {}
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/matrix-ui.js', import.meta.url), 'utf8'), ctx);
  vm.runInContext("matrixEnv = { local: true, environments: [{ accountId: 'acc1', profileDir: 'C:\\\\Users\\\\Admin\\\\PublishingBrowsers\\\\fb' }] }; matrixEnvLoading = false;", ctx);

  const tableHtml = ctx.matrixAccountPage();
  assert.ok(tableHtml.includes('<h1>矩阵账号</h1>'));
  assert.ok(tableHtml.includes('sticky-table-wrap'));
  assert.equal(tableHtml.includes('data-matrix-add="facebook"'), false);

  const cardsBtn = { dataset: { matrixView: 'cards' }, hasAttribute: () => false };
  clickListeners.forEach(fn => fn({ target: { closest: sel => sel === 'button' ? cardsBtn : null } }));
  const cardsHtml = ctx.matrixAccountPage();
  assert.ok(cardsHtml.includes('data-matrix-add="facebook"'));
  assert.ok(cardsHtml.includes('class="path-disclosure"'));
  assert.ok(cardsHtml.includes('查看本地环境目录'));
});

test('materialDetail tucks local Windows paths behind path-disclosure and keeps settings header primary CTA & home empty blocker copy', () => {
  const appEl = makeElement('div', 'app');
  const els = new Map([['#app', appEl], ['#toast', makeElement('div', 'toast')]]);
  const ctx = {
    OpenCC: { Converter: () => s => String(s ?? '') },
    URLSearchParams,
    TODAY: '2026-10-15',
    day: '2026-10-15',
    crypto: { randomUUID: () => 'uuid-b2' },
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '#/settings', origin: 'http://127.0.0.1:4318' },
    history: { replaceState() {}, pushState() {} },
    window: { addEventListener() {}, matchMedia: () => ({ matches: false }) },
    document: { activeElement: null, title: '', querySelector: sel => els.get(sel) || null, getElementById: id => els.get('#' + id) || null, querySelectorAll: () => [], addEventListener() {} },
    fetch: async () => ({ ok: true, json: async () => ({ items: [] }) }),
    setTimeout,
    clearTimeout,
    setInterval() {},
    queueMicrotask() {},
    MutationObserver: class { observe() {} }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'), ctx);

  const matHtml = ctx.materialDetail({
    id: 'ref-win',
    kind: 'reference',
    payload: { title: '原石视频', type: '真实素材', status: '可用', location: 'E:\\视频素材下载\\10.19', notes: '' }
  });
  assert.ok(matHtml.includes('本机文件 / 目录（已登记）'));
  assert.ok(matHtml.includes('<details class="path-disclosure"><summary>查看本地路径</summary>'));
  assert.ok(matHtml.includes('E:\\视频素材下载\\10.19'));

  const matHttpHtml = ctx.materialDetail({
    id: 'ref-web',
    kind: 'reference',
    payload: { title: '网页资料', type: '参考视频', status: '可用', location: 'https://example.com/v', notes: '' }
  });
  assert.ok(matHttpHtml.includes('href="https://example.com/v"'));

  const setHtml = ctx.settingsPage();
  assert.ok(setHtml.includes('<h1>工作台设置</h1>'));
  assert.ok(setHtml.includes('<header class="page-title"><div><div class="eyebrow">WORKSPACE SETTINGS</div><h1>工作台设置</h1>'));
  assert.ok(setHtml.includes('<div class="actions"><button data-action="save-now" class="primary">保存设置</button></div></header>'));

  const emptyBlockers = ctx.homeBlockersHtml([]);
  assert.ok(emptyBlockers.includes('当日尚未排产'));
  assert.equal(emptyBlockers.includes('当日排产均已推进至发布阶段'), false);
});
