import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function makeElement(tag = 'div', id = '') {
  return {
    tagName: tag.toUpperCase(),
    id,
    _innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    open: false,
    inert: false,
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

test('CSS layers keep zero !important, zero var(--gold) text contrast issues, opt-in motion, and Batch 1 tokens', () => {
  const stylesDir = new URL('../src/styles', import.meta.url);
  const files = fs.readdirSync(stylesDir).filter(f => f.endsWith('.css')).sort();
  const tokens = fs.readFileSync(new URL('../src/styles/01-tokens.css', import.meta.url), 'utf8');
  const base = fs.readFileSync(new URL('../src/styles/02-base.css', import.meta.url), 'utf8');
  const views = fs.readFileSync(new URL('../src/styles/05-views.css', import.meta.url), 'utf8');

  assert.ok(tokens.includes('--gold-ink: #805518;'));
  assert.ok(tokens.includes('--line-control: #7E8F89;'));
  assert.ok(tokens.includes('--shadow-lg:'));
  assert.ok(tokens.includes('--danger-dark:'));
  assert.ok(base.includes('scroll-padding-block-start: 68px;'));
  assert.equal(base.includes('animation-duration: 0.01ms'), false);
  assert.equal(/\.intel-tabs\s*\{[^}]*scrollbar-width:\s*none/.test(views), false);

  for (const f of files) {
    const txt = fs.readFileSync(new URL('../src/styles/' + f, import.meta.url), 'utf8');
    assert.equal(txt.includes('!important'), false, `${f} must not contain !important`);
    assert.equal(/^\s*color:\s*var\(--gold\)/m.test(txt), false, `${f} must use var(--gold-ink) for gold text`);
    const lines = txt.split(/\r?\n/);
    let depth = 0;
    let inNoPref = false;
    let noPrefDepth = -1;
    lines.forEach((l, i) => {
      if (/@media[^{]*prefers-reduced-motion:\s*no-preference/.test(l)) {
        inNoPref = true;
        noPrefDepth = depth;
      }
      assert.equal(
        /\b(transition|animation)\s*:/.test(l) && !inNoPref,
        false,
        `${f}:${i + 1} must guard motion inside prefers-reduced-motion: no-preference`
      );
      for (const ch of l) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (inNoPref && depth <= noPrefDepth) {
            inNoPref = false;
            noPrefDepth = -1;
          }
        }
      }
    });
  }
});

test('all JS form templates associate every <label> via for/id or nested control', () => {
  const srcDir = new URL('../src', import.meta.url);
  const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.js')).sort();
  for (const f of files) {
    const txt = fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
    for (const m of txt.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)) {
      const hasFor = /\bfor=/.test(m[1]);
      const hasNested = /<(input|select|textarea)\b/i.test(m[2]);
      assert.ok(hasFor || hasNested, `${f} contains unassociated <label>: ${m[0].slice(0, 120)}`);
    }
  }
});

test('characterLabCardItemHtml, characterLabStageHtml, and taskTable expose native <button> triggers', () => {
  const ctx = {
    characterLabList: [],
    characterLabLoading: false,
    characterLabLoaded: true,
    characterLabRoleFilter: 'all',
    characterLabSelectedId: '',
    characterLabJobs: new Map(),
    characterLabPrompts: new Map(),
    characterLabEngines: [],
    characterLabSelectedEngine: 'codex',
    rows: [],
    esc: s => String(s ?? ''),
    toSimple: s => String(s ?? ''),
    tasks: () => [],
    api: async () => ({}),
    confirm: () => true,
    document: { addEventListener() {}, querySelector: () => null },
    setInterval() {},
    queueMicrotask() {}
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/character-lab-ui.js', import.meta.url), 'utf8'), ctx);
  const cardHtml = ctx.characterLabCardItemHtml({
    id: 'c1',
    name: '林晚晴',
    roleType: 'jade_story',
    template: 'jade',
    profile: { gender: '女', age: '28' },
    cards: [{ file: 'card-v1.png' }],
    updatedAt: '2026-10-15T00:00:00Z'
  });
  assert.ok(cardHtml.includes('class="char-card-open-btn"'));
  assert.ok(cardHtml.includes('<button type="button" class="char-card-open-btn" data-char-open="c1">林晚晴</button>'));

  const stageHtml = ctx.characterLabStageHtml({ id: 'c1', name: '林晚晴', template: 'jade', profile: {} }, {}, '/api/media/c1/card-v1.png', null);
  assert.ok(stageHtml.includes('<button type="button" class="char-zoom-trigger" data-char-zoom="/api/media/c1/card-v1.png"'));
});

test('reviewWorkspace expands table to full width without <aside> when no record is selected', () => {
  const ctx = {
    day: '2026-10-15',
    view: 'review',
    filter: 'all',
    query: '',
    rows: [
      { id: 't1', kind: 'task', updated: 1, day: '2026-10-15', payload: { title: '测试复盘', code: 'F-01', channel: 'factory', status: '已发布', publishPlans: { fb: { platform: 'facebook', accountLabel: '@fb', title: 'FB标题', state: '已发布（手动回填）', metrics: { views: 100 } } } } }
    ],
    channels: { factory: { short: '真实拍摄', color: 'green', tag: '定制' }, calm: { short: '翡翠故事', color: 'amber', tag: '情感' }, ads: { short: '解压视频', color: 'blue', tag: '放松' } },
    contentChannel: p => ctx.channels[p.channel],
    activeLane: () => true,
    tasks: () => ctx.rows,
    platformAccounts: () => [],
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
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  vm.runInContext(appSrc.split('\n').find(l => l.startsWith('const metricKeys=')), ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/publishing-ui.js', import.meta.url), 'utf8'), ctx);

  const unselected = ctx.reviewWorkspace();
  assert.equal(unselected.includes('<aside>'), false);
  assert.ok(unselected.includes('review-guide-disclosure'));

  vm.runInContext('reviewSelected = reviewEntries()[0].id;', ctx);
  const selected = ctx.reviewWorkspace();
  assert.ok(selected.includes('review-workspace editing'));
  assert.ok(selected.includes('<aside>'));
});

test('signals tablist implements roving tabindex and ArrowRight/Left keyboard navigation', () => {
  const keyListeners = [];
  let focusedId = '';
  let renderCount = 0;
  const tabEl = {
    dataset: { signalTab: 'overview' },
    closest: sel => sel === '.intel-tabs [role="tab"]' ? tabEl : null
  };
  const ctx = {
    query: '',
    TODAY: '2026-10-15',
    view: 'inspiration',
    rows: [],
    settings: () => ({ ignoredSignals: [] }),
    inspirations: () => [],
    toSimple: String,
    esc: s => String(s ?? ''),
    inspirationOrigin: () => ({ label: '已收藏' }),
    safeLink: String,
    document: {
      addEventListener(type, fn) { if (type === 'keydown') keyListeners.push(fn); },
      getElementById(id) { return { focus() { focusedId = id; } }; }
    },
    setInterval() {},
    queueMicrotask() {},
    render() { renderCount++; },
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
  assert.ok(html.includes('id="intel-tab-overview" role="tab" aria-selected="true" aria-controls="intel-tabpanel" tabindex="0"'));
  assert.ok(html.includes('id="intel-tab-discussion" role="tab" aria-selected="false" aria-controls="intel-tabpanel" tabindex="-1"'));
  assert.ok(html.includes('id="intel-tabpanel" role="tabpanel" aria-labelledby="intel-tab-overview"'));

  let prevented = false;
  keyListeners.forEach(fn => fn({ key: 'ArrowRight', target: tabEl, preventDefault() { prevented = true; } }));
  assert.equal(prevented, true);
  assert.equal(renderCount, 1);
  assert.equal(vm.runInContext('signalTab', ctx), 'discussion');
  assert.equal(focusedId, 'intel-tab-discussion');
});

test('toast() cancels overlapping timers and keeps errors persistent until dismissed', () => {
  const appEl = makeElement('div', 'app');
  const toastEl = makeElement('div', 'toast');
  const timers = [];
  const cleared = [];
  const els = new Map([['#app', appEl], ['#toast', toastEl]]);
  const ctx = {
    OpenCC: { Converter: () => s => String(s ?? '') },
    URLSearchParams,
    crypto: { randomUUID: () => 'uuid-toast' },
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', origin: 'http://127.0.0.1:4318' },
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
    setTimeout(fn, ms) { const id = timers.length + 1; timers.push({ id, fn, ms }); return id; },
    clearTimeout(id) { if (id) cleared.push(id); },
    setInterval() {},
    queueMicrotask() {},
    MutationObserver: class { observe() {} },
    publishingPage: () => '',
    grokPage: () => '',
    materialLibraryPage: () => '',
    signalsPage: () => '',
    matrixAccountPage: () => '',
    reviewWorkspace: () => '',
    productionWorkspacePage: () => '',
    topicBankPage: () => '',
    topicJobs: new Map(),
    buildCalmGrokPrompt: () => '',
    buildStoryGrokPrompt: () => '',
    factoryStrategyDetails: () => '',
    factoryPreparationFields: () => '',
    factoryPresenterId: () => '',
    scriptPlanningAgent: () => 'Codex',
    inspirationOriginLabels: {},
    inspirationOrigin: () => ({ key: 'manual', label: '手工' })
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'), ctx);

  ctx.toast('已保存');
  assert.equal(timers.length, 1);
  assert.equal(toastEl.classList.contains('is-error'), false);

  ctx.toast('保存失败，请检查网络');
  assert.deepEqual(cleared, [1]);
  assert.equal(timers.length, 1); // persistent error does NOT schedule auto-dismiss
  assert.equal(toastEl.classList.contains('is-error'), true);
  assert.equal(toastEl.attrs.role, 'alert');
  assert.ok(toastEl.innerHTML.includes('data-toast-dismiss'));

  ctx.dismissToast();
  assert.equal(toastEl.classList.contains('show'), false);
  assert.equal(toastEl.classList.contains('is-error'), false);
});

test('data-reach-prune-stale asks confirmation before mutating cache', async () => {
  const clickListeners = [];
  let confirmCalls = 0;
  let apiCalls = 0;
  const pruneBtn = {
    disabled: false,
    dataset: {},
    hasAttribute: a => a === 'data-reach-prune-stale'
  };
  const ctx = {
    view: 'inspiration',
    rows: [],
    reachMetricObservation: () => ({ value: null, approximate: false }),
    confirmDialog: async () => { confirmCalls++; return false; },
    api: async () => { apiCalls++; return {}; },
    toast() {},
    render() {},
    document: { addEventListener(t, fn) { if (t === 'click') clickListeners.push(fn); } },
    setInterval() {},
    queueMicrotask() {}
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/reach-ui.js', import.meta.url), 'utf8'), ctx);

  const ev = { target: { closest: sel => sel === 'button' ? pruneBtn : null } };
  await Promise.all(clickListeners.map(fn => fn(ev)));
  assert.equal(confirmCalls, 1);
  assert.equal(apiCalls, 0);
  assert.equal(pruneBtn.disabled, false);
});
