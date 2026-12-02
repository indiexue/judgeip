import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const spaSrc = read('public/assets/js/spa.js');
const ipSearchSrc = read('public/assets/js/ip-search.js');
const retentionSrc = read('public/assets/js/home-retention.js');

function createMockStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); }
  };
}

function createElement(tag = 'div') {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    nodeName: tag.toUpperCase(),
    hidden: false,
    disabled: false,
    value: '',
    href: '',
    textContent: '',
    innerHTML: '',
    isConnected: true,
    style: {},
    parentNode: null,
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : !!force;
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((f) => f !== fn));
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    remove() {}
  };
  return el;
}

function makeFakeReport(ip, score = 88) {
  return {
    ip,
    version: 4,
    isBogon: false,
    isNative: true,
    isProxy: false,
    isDatacenter: false,
    isDualIsp: false,
    hasThreat: false,
    score,
    scoreBase: 100,
    grade: 'A',
    scoreTone: 'good',
    ipTypeLabel: '家庭宽带',
    ipTypeTone: 'green',
    countryCode: 'US',
    countryZh: '美国',
    flagEmoji: '🇺🇸',
    region: 'California',
    city: 'Los Angeles',
    postalCode: '90001',
    latitude: 34.05,
    longitude: -118.24,
    timezone: 'America/Los_Angeles',
    localTimeHm: '12:00',
    continentZh: '北美洲',
    asn: 7922,
    asnCode: 'AS7922',
    isp: 'Comcast',
    org: 'Comcast',
    bgpPrefix: '73.0.0.0/8',
    rpkiStatus: 'valid',
    rpkiLabel: '有效',
    ptrStatus: 'none',
    ptrRecord: '',
    portsKnown: true,
    openPorts: [],
    dnsblTotal: 4,
    dnsblListed: [],
    dnsblChecks: [],
    riskChecks: [],
    factors: [],
    scenes: []
  };
}

function createHarness({ url = 'https://judgeip.com/', navType = 'navigate', initialHistoryState = null, sharedSession = null } = {}) {
  const sessionStorage = sharedSession || createMockStorage();
  const winListeners = new Map();
  const docListeners = new Map();
  const fetchCalls = [];
  let currentUrl = new URL(url);
  let historyState = initialHistoryState;
  const historyStack = [{ state: initialHistoryState, url: currentUrl.pathname + currentUrl.search + currentUrl.hash }];
  let historyPos = 0;

  const heroBox = createElement('section');
  heroBox.setAttribute('data-is-self', '1');
  heroBox.classList.add('is-boot-loading');
  const form = createElement('form');
  const searchInput = createElement('input');
  const searchBtn = createElement('button');
  const refreshBtn = createElement('button');
  const currentIpEl = createElement('span');

  form.querySelector = (sel) => {
    if (sel === '[data-ip-search-input]') return searchInput;
    if (sel === '[data-ip-search-btn]') return searchBtn;
    return null;
  };

  const doc = {
    readyState: 'complete',
    title: 'JudgeIP',
    body: createElement('body'),
    head: createElement('head'),
    documentElement: createElement('html'),
    createElement,
    getElementById(id) {
      if (id === 'ip-hero') return heroBox;
      if (id === 'current-ip') return currentIpEl;
      return null;
    },
    querySelector(sel) {
      if (sel === '[data-ip-search-form]') return form;
      if (sel === '[data-ip-refresh]') return refreshBtn;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      docListeners.set(type, list.filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      (docListeners.get(ev.type) || []).slice().forEach((fn) => fn(ev));
    }
  };

  const win = {
    document: doc,
    sessionStorage,
    URL,
    URLSearchParams,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    DOMParser: class DOMParser {},
    AbortController,
    TextDecoder,
    setTimeout,
    clearTimeout,
    setInterval() { return 1; },
    clearInterval() {},
    scrollTo() {},
    performance: {
      getEntriesByType(kind) {
        return kind === 'navigation' ? [{ type: navType }] : [];
      }
    },
    get location() {
      return {
        get href() { return currentUrl.href; },
        get origin() { return currentUrl.origin; },
        get pathname() { return currentUrl.pathname; },
        get search() { return currentUrl.search; },
        get hash() { return currentUrl.hash; }
      };
    },
    history: {
      get state() { return historyState; },
      replaceState(state, _title, nextUrl) {
        historyState = state;
        if (nextUrl) currentUrl = new URL(nextUrl, currentUrl.origin);
        historyStack[historyPos] = { state, url: currentUrl.pathname + currentUrl.search + currentUrl.hash };
      },
      pushState(state, _title, nextUrl) {
        historyState = state;
        if (nextUrl) currentUrl = new URL(nextUrl, currentUrl.origin);
        historyStack.splice(historyPos + 1);
        historyStack.push({ state, url: currentUrl.pathname + currentUrl.search + currentUrl.hash });
        historyPos = historyStack.length - 1;
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      winListeners.set(type, list.filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      (winListeners.get(ev.type) || []).slice().forEach((fn) => fn(ev));
    },
    fetch(reqUrl) {
      fetchCalls.push(String(reqUrl));
      const ipMatch = String(reqUrl).match(/[?&]ip=([^&]+)/);
      const reqIp = ipMatch ? decodeURIComponent(ipMatch[1]) : 'me';
      const resolvedIp = reqIp === 'me' ? '203.0.113.10' : reqIp;
      const line = JSON.stringify({ type: 'done', ok: true, info: makeFakeReport(resolvedIp) }) + '\n';
      return Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve(line)
      });
    }
  };
  win.window = win;

  const ctx = vm.createContext(win);

  function popTo(index) {
    historyPos = index;
    const entry = historyStack[index];
    historyState = entry.state;
    currentUrl = new URL(entry.url, currentUrl.origin);
    win.dispatchEvent({ type: 'popstate', state: entry.state });
  }

  return {
    win,
    doc,
    ctx,
    heroBox,
    currentIpEl,
    searchInput,
    sessionStorage,
    fetchCalls,
    historyStack,
    popTo,
    runSpa() { vm.runInContext(spaSrc, ctx); },
    runIpSearch() { vm.runInContext(ipSearchSrc, ctx); }
  };
}

test('back-only cache contract is present in spa.js, ip-search.js, and home-retention.js', () => {
  assert.match(spaSrc, /consumeBackRestore/, 'spa.js must expose consumeBackRestore');
  assert.match(spaSrc, /_jidx/, 'spa.js must track monotonic history index');
  assert.match(ipSearchSrc, /judgeip_back_report_cache_v1/, 'ip-search.js must persist back-only report snapshots');
  assert.match(ipSearchSrc, /consumeBackRestore\(\)/, 'ip-search.js must only restore when spa.js signals browser back');
  assert.match(retentionSrc, /__judgeipLastReport/, 'home-retention.js must sync env check when report was restored before listener registration');
});

test('browser back (full-page back_forward with smaller _jidx) restores cached result without re-querying /api/ipinfo/stream', async () => {
  const sharedSession = createMockStorage();

  // 1. 首次打开首页，完成流式查询并写入后退缓存
  const first = createHarness({ url: 'https://judgeip.com/', navType: 'navigate', sharedSession });
  first.runSpa();
  const homeState = first.win.history.state;
  first.runIpSearch();
  await new Promise((r) => setTimeout(r, 340));

  assert.equal(first.fetchCalls.length, 1, 'initial load must query /api/ipinfo/stream once');
  assert.equal(first.currentIpEl.textContent, '203.0.113.10');

  // 2. 模拟用户点击底栏跳转到 /batch（推进历史序号）
  first.win.JudgeSpa.pushState({ spa: true, url: '/batch' }, '/batch');

  // 3. 模拟浏览器后退回到首页（整页 back_forward，history.state._jidx < prevPersistedIdx）
  const back = createHarness({
    url: 'https://judgeip.com/',
    navType: 'back_forward',
    initialHistoryState: homeState,
    sharedSession
  });
  back.runSpa();
  back.runIpSearch();
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(back.fetchCalls.length, 0, 'browser back must NOT re-trigger /api/ipinfo/stream');
  assert.equal(back.currentIpEl.textContent, '203.0.113.10', 'cached IP must be restored immediately');
  assert.equal(back.heroBox.classList.contains('is-boot-loading'), false, 'boot loading skeleton must be cleared');

  // 4. 模拟正常刷新或再次点击进入首页（navType = reload / navigate）：必须照常发起查询
  const reload = createHarness({
    url: 'https://judgeip.com/',
    navType: 'reload',
    initialHistoryState: homeState,
    sharedSession
  });
  reload.runSpa();
  reload.runIpSearch();
  await new Promise((r) => setTimeout(r, 340));

  assert.equal(reload.fetchCalls.length, 1, 'reload must still query /api/ipinfo/stream normally');
});

test('same-page history popstate restores on browser Back but still queries on browser Forward', async () => {
  const h = createHarness({ url: 'https://judgeip.com/', navType: 'navigate' });
  h.runSpa();
  h.runIpSearch();
  await new Promise((r) => setTimeout(r, 340));
  assert.equal(h.fetchCalls.length, 1);

  // 在首页搜索 8.8.8.8（pushState 带递增 _jidx）
  h.win.JudgeSpa.pushState({ ip: '8.8.8.8' }, '/?ip=8.8.8.8');
  // 切回 0（浏览器后退）：应命中缓存，不新增 fetch
  h.popTo(0);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(h.fetchCalls.length, 1, 'browser back to previous homepage IP must not trigger fetch');
  assert.equal(h.currentIpEl.textContent, '203.0.113.10');

  // 向前进到 1（浏览器前进）：不是后退，必须触发查询
  h.popTo(1);
  await new Promise((r) => setTimeout(r, 340));
  assert.equal(h.fetchCalls.length, 2, 'browser forward must still trigger /api/ipinfo/stream');
  assert.equal(h.currentIpEl.textContent, '8.8.8.8');
});
