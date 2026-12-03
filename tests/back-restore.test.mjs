import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const spaSrc = read('public/assets/js/spa.js');
const ipSearchSrc = read('public/assets/js/ip-search.js');
const appSrc = read('public/assets/js/app.js');
const homenetSrc = read('public/assets/js/homenet.js');
const exitlatSrc = read('public/assets/js/exitlat.js');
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
    children: [],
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
    dispatchEvent(ev) {
      (listeners.get(ev.type) || []).slice().forEach((fn) => fn(ev));
    },
    click() {
      this.dispatchEvent({ type: 'click', preventDefault() {} });
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild(child) { this.children.push(child); return child; },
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

function createHarness({
  url = 'https://judgeip.com/',
  visitorIp = '203.0.113.10',
  navType = 'navigate',
  initialHistoryState = null,
  sharedSession = null,
  sharedLocal = null,
  isSelf = true
} = {}) {
  const sessionStorage = sharedSession || createMockStorage();
  const localStorage = sharedLocal || createMockStorage();
  const winListeners = new Map();
  const docListeners = new Map();
  const fetchCalls = [];
  const manualRefreshEvents = [];
  let currentUrl = new URL(url);
  let historyState = initialHistoryState;
  const historyStack = [{ state: initialHistoryState, url: currentUrl.pathname + currentUrl.search + currentUrl.hash }];
  let historyPos = 0;

  const heroBox = createElement('section');
  heroBox.setAttribute('data-is-self', isSelf ? '1' : '0');
  heroBox.classList.add('is-boot-loading');
  const form = createElement('form');
  const searchInput = createElement('input');
  const searchBtn = createElement('button');
  const refreshBtn = createElement('button');
  const currentIpEl = createElement('span');
  currentIpEl.textContent = visitorIp;
  currentIpEl.setAttribute('data-mask-raw', visitorIp);

  const homenetEl = createElement('div');
  homenetEl.setAttribute('data-homenet', '');
  homenetEl.setAttribute('data-visible-ip', visitorIp);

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
      if (sel === '[data-homenet]') return homenetEl;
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
    localStorage,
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
      if (ev.type === 'judgeip:manual-refresh') manualRefreshEvents.push(ev.detail);
      (winListeners.get(ev.type) || []).slice().forEach((fn) => fn(ev));
    },
    fetch(reqUrl) {
      fetchCalls.push(String(reqUrl));
      const ipMatch = String(reqUrl).match(/[?&]ip=([^&]+)/);
      const reqIp = ipMatch ? decodeURIComponent(ipMatch[1]) : 'me';
      const resolvedIp = reqIp === 'me' ? visitorIp : reqIp;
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
    refreshBtn,
    sessionStorage,
    localStorage,
    fetchCalls,
    manualRefreshEvents,
    historyStack,
    popTo,
    runSpa() { vm.runInContext(spaSrc, ctx); },
    runIpSearch() { vm.runInContext(ipSearchSrc, ctx); }
  };
}

test('same-IP site-wide cache contract is present across all homepage scripts', () => {
  assert.match(spaSrc, /isNoHtmlCacheRoute/, 'spa.js must skip HTML cache on homepage routes to detect live visitor IP');
  assert.match(spaSrc, /cache\s*=\s*'no-store'/, 'spa.js must use no-store fetch for no-cache routes');
  assert.match(spaSrc, /consumeBackRestore/, 'spa.js must expose consumeBackRestore');
  assert.match(spaSrc, /_jidx/, 'spa.js must track monotonic history index');

  assert.match(ipSearchSrc, /judgeip_self_report_cache_v1/, 'ip-search.js must persist same-IP self report cache');
  assert.match(ipSearchSrc, /judgeip_back_report_cache_v1/, 'ip-search.js must persist back-only report snapshots');
  assert.match(ipSearchSrc, /judgeip:manual-refresh/, 'ip-search.js must dispatch manual-refresh on 重新聚合');

  assert.match(appSrc, /judgeip_geo_cache_v1/, 'app.js must cache multi-geo rows by IP');
  assert.match(appSrc, /window\.JudgeGeo\s*=/, 'app.js must expose JudgeGeo.refresh');
  assert.match(appSrc, /judgeip:manual-refresh/, 'app.js must invalidate geo cache on manual-refresh');

  assert.match(homenetSrc, /judgeip_homenet_cache_v1/, 'homenet.js must cache IPv4/IPv6/trace results by visitor IP');
  assert.match(homenetSrc, /judgeip:manual-refresh/, 'homenet.js must invalidate homenet cache on manual-refresh');

  assert.match(exitlatSrc, /judgeip_exitlat_cache_v1/, 'exitlat.js must cache exit latency results by visitor IP');
  assert.match(exitlatSrc, /judgeip:manual-refresh/, 'exitlat.js must invalidate exitlat cache on manual-refresh');

  assert.match(retentionSrc, /judgeip_env_probes_cache_v1/, 'home-retention.js must cache WebRTC and per-site egress probes by IP');
  assert.match(retentionSrc, /__judgeipLastReport/, 'home-retention.js must sync env check when report was restored before listener registration');
  assert.match(retentionSrc, /judgeip:manual-refresh/, 'home-retention.js must invalidate env probe cache on manual-refresh');
});

test('returning to homepage via any navigation with the same IP restores cached report without re-detecting', async () => {
  const sharedSession = createMockStorage();
  const sharedLocal = createMockStorage();

  // 1. 首次打开首页，完成检测并写入本机 IP 缓存
  const first = createHarness({
    url: 'https://judgeip.com/',
    visitorIp: '203.0.113.10',
    navType: 'navigate',
    sharedSession,
    sharedLocal
  });
  first.runSpa();
  const homeState = first.win.history.state;
  first.runIpSearch();
  await new Promise((r) => setTimeout(r, 340));

  assert.equal(first.fetchCalls.length, 1, 'first visit must query /api/ipinfo/stream once');
  assert.equal(first.currentIpEl.textContent, '203.0.113.10');

  // 2. 从任意子页面点击导航/Logo 回到首页（普通 navigate，不是 back_forward），只要 IP 未变，直接复用缓存
  const revisit = createHarness({
    url: 'https://judgeip.com/',
    visitorIp: '203.0.113.10',
    navType: 'navigate',
    sharedSession,
    sharedLocal
  });
  revisit.runSpa();
  revisit.runIpSearch();
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(revisit.fetchCalls.length, 0, 'returning to homepage with same IP must NOT trigger /api/ipinfo/stream');
  assert.equal(revisit.currentIpEl.textContent, '203.0.113.10', 'cached IP must be rendered immediately');
  assert.equal(revisit.heroBox.classList.contains('is-boot-loading'), false, 'boot loading skeleton must be cleared');

  // 3. 即使在全新标签页（空 sessionStorage）或刷新页面（reload），只要 localStorage 存在且 IP 未变，也不再触发检测
  const freshTab = createHarness({
    url: 'https://judgeip.com/',
    visitorIp: '203.0.113.10',
    navType: 'reload',
    initialHistoryState: homeState,
    sharedSession: createMockStorage(),
    sharedLocal
  });
  freshTab.runSpa();
  freshTab.runIpSearch();
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(freshTab.fetchCalls.length, 0, 'reload or new tab with same IP must NOT re-trigger detection');
  assert.equal(freshTab.currentIpEl.textContent, '203.0.113.10');
});

test('when visitor IP changes, homepage automatically re-detects instead of showing stale IP cache', async () => {
  const sharedSession = createMockStorage();
  const sharedLocal = createMockStorage();

  const first = createHarness({
    url: 'https://judgeip.com/',
    visitorIp: '203.0.113.10',
    navType: 'navigate',
    sharedSession,
    sharedLocal
  });
  first.runSpa();
  first.runIpSearch();
  await new Promise((r) => setTimeout(r, 340));
  assert.equal(first.fetchCalls.length, 1);

  // 切换节点后，SSR 首帧给出的访客 IP 变为 198.51.100.77：缓存不命中，必须重新检测
  const changed = createHarness({
    url: 'https://judgeip.com/',
    visitorIp: '198.51.100.77',
    navType: 'navigate',
    sharedSession,
    sharedLocal
  });
  changed.runSpa();
  changed.runIpSearch();
  await new Promise((r) => setTimeout(r, 340));

  assert.equal(changed.fetchCalls.length, 1, 'changed visitor IP must trigger /api/ipinfo/stream');
  assert.equal(changed.currentIpEl.textContent, '198.51.100.77');

  // 再次返回首页且 IP 仍为新 IP 198.51.100.77：命中新缓存，不再请求
  const backNew = createHarness({
    url: 'https://judgeip.com/',
    visitorIp: '198.51.100.77',
    navType: 'navigate',
    sharedSession,
    sharedLocal
  });
  backNew.runSpa();
  backNew.runIpSearch();
  await new Promise((r) => setTimeout(r, 50));

  assert.equal(backNew.fetchCalls.length, 0, 'returning with already-checked new IP must reuse cache');
  assert.equal(backNew.currentIpEl.textContent, '198.51.100.77');
});

test('clicking 重新聚合 clears same-IP cache, emits manual-refresh, and forces fresh detection', async () => {
  const sharedSession = createMockStorage();
  const sharedLocal = createMockStorage();

  const first = createHarness({
    url: 'https://judgeip.com/',
    visitorIp: '203.0.113.10',
    navType: 'navigate',
    sharedSession,
    sharedLocal
  });
  first.runSpa();
  first.runIpSearch();
  await new Promise((r) => setTimeout(r, 340));
  assert.equal(first.fetchCalls.length, 1);

  // 再次回到首页：0 次请求
  const revisit = createHarness({
    url: 'https://judgeip.com/',
    visitorIp: '203.0.113.10',
    navType: 'navigate',
    sharedSession,
    sharedLocal
  });
  revisit.runSpa();
  revisit.runIpSearch();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(revisit.fetchCalls.length, 0);

  // 用户手动点击「重新聚合」：必须派发 judgeip:manual-refresh 并发起 fresh=1 查询
  revisit.refreshBtn.click();
  await new Promise((r) => setTimeout(r, 340));

  assert.equal(revisit.manualRefreshEvents.length, 1, 'clicking refresh must dispatch judgeip:manual-refresh');
  assert.equal(revisit.fetchCalls.length, 1, 'clicking refresh must force /api/ipinfo/stream');
  assert.match(revisit.fetchCalls[0], /fresh=1/, 'manual refresh request must include fresh=1');
});

test('same-page history popstate restores cached self IP on Back and still queries non-self IP on Forward', async () => {
  const h = createHarness({ url: 'https://judgeip.com/', visitorIp: '203.0.113.10', navType: 'navigate' });
  h.runSpa();
  h.runIpSearch();
  await new Promise((r) => setTimeout(r, 340));
  assert.equal(h.fetchCalls.length, 1);

  // 在首页搜索 8.8.8.8（pushState 带递增 _jidx）
  h.win.JudgeSpa.pushState({ ip: '8.8.8.8' }, '/?ip=8.8.8.8');
  // 切回 0（浏览器后退）：命中本机缓存，不新增 fetch
  h.popTo(0);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(h.fetchCalls.length, 1, 'browser back to previous homepage IP must not trigger fetch');
  assert.equal(h.currentIpEl.textContent, '203.0.113.10');

  // 向前进到 1（浏览器前进到手动查询的 8.8.8.8）：不是本机自检，也不是后退，必须触发查询
  h.popTo(1);
  await new Promise((r) => setTimeout(r, 340));
  assert.equal(h.fetchCalls.length, 2, 'browser forward to non-self IP must still trigger /api/ipinfo/stream');
  assert.equal(h.currentIpEl.textContent, '8.8.8.8');
});

test('multi-geo cache in app.js restores all rows without network calls on same IP', async () => {
  const sharedLocal = createMockStorage();
  const fetchCalls = [];

  function runGeoPage({ ip = '203.0.113.10', isSelf = true } = {}) {
    const rows = ['ipinfo', 'dbip', 'ip2location', 'maxmind', 'cloudflare'].map((key) => {
      const row = createElement('div');
      row.setAttribute('data-geo-source', key);
      if (key === 'ipinfo') row.setAttribute('data-geo-url', 'https://ipinfo.io/json');
      if (key === 'dbip') row.setAttribute('data-geo-url', 'https://api.db-ip.com/v2/free/self');
      if (key === 'cloudflare') row.setAttribute('data-geo-url', 'https://speed.cloudflare.com/cdn-cgi/trace');
      const val = createElement('span');
      val.classList.add('row__value');
      row.val = val;
      return { key, row, val };
    });

    const consEl = createElement('span');
    consEl.hidden = true;
    const geo = createElement('section');
    geo.setAttribute('data-geo', '');
    geo.setAttribute('data-ip', ip);
    geo.setAttribute('data-self', isSelf ? '1' : '0');
    geo.querySelectorAll = (sel) => {
      if (sel === '[data-geo-source]') return rows.map((r) => r.row);
      if (sel === '[data-geo-source] .row__value') return rows.map((r) => r.val);
      return [];
    };
    geo.querySelector = (sel) => {
      if (sel === '[data-field="geoConsensus"]') return consEl;
      const m = sel.match(/\[data-geo-source="([^"]+)"\]\s*\.row__value/);
      if (m) {
        const hit = rows.find((r) => r.key === m[1]);
        return hit ? hit.val : null;
      }
      const rm = sel.match(/\[data-geo-source="([^"]+)"\]/);
      if (rm) {
        const hit = rows.find((r) => r.key === rm[1]);
        return hit ? hit.row : null;
      }
      return null;
    };

    const doc = {
      readyState: 'complete',
      documentElement: createElement('html'),
      body: createElement('body'),
      createElement,
      querySelector(sel) {
        if (sel === '[data-geo]') return geo;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {},
      removeEventListener() {}
    };

    const winListeners = new Map();
    const win = {
      document: doc,
      localStorage: sharedLocal,
      sessionStorage: createMockStorage(),
      Intl,
      AbortController,
      setTimeout,
      clearTimeout,
      matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener() {},
      dispatchEvent(ev) {
        (winListeners.get(ev.type) || []).slice().forEach((fn) => fn(ev));
      },
      fetch(url) {
        const u = String(url);
        fetchCalls.push(u);
        if (u.includes('ipinfo.io')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            text: () => Promise.resolve(JSON.stringify({ ip, country: 'US', region: 'California', city: 'Los Angeles' }))
          });
        }
        if (u.includes('db-ip.com')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            text: () => Promise.resolve(JSON.stringify({ ipAddress: ip, countryCode: 'US', stateProv: 'California', city: 'Los Angeles' }))
          });
        }
        if (u.includes('cdn-cgi/trace')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            text: () => Promise.resolve(`ip=${ip}\nloc=US\ncolo=LAX\n`)
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify({
            ok: true,
            ip,
            sources: {
              ip2location: { status: 'ok', country: 'US', region: 'California', city: 'Los Angeles' },
              maxmind: { status: 'ok', country: 'US', region: 'California', city: 'Los Angeles' }
            },
            consensus: { country: 'US', familiesAgreed: 4, familiesTotal: 4 }
          }))
        });
      }
    };
    win.window = win;
    vm.runInContext(appSrc, vm.createContext(win));
    return { win, rows, consEl };
  }

  const first = runGeoPage({ ip: '203.0.113.10', isSelf: true });
  await new Promise((r) => setTimeout(r, 80));
  const initialCalls = fetchCalls.length;
  assert.ok(initialCalls >= 4, 'first geo run should query browser providers, cloudflare trace, and /geo/api');
  assert.equal(first.consEl.hidden, false);

  // 再次进入首页，相同 IP：0 次额外请求，直接从 localStorage 恢复全部行和共识
  const second = runGeoPage({ ip: '203.0.113.10', isSelf: true });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(fetchCalls.length, initialCalls, 'second geo run with same IP must make 0 network requests');
  assert.equal(second.consEl.hidden, false, 'cached consensus must be restored');
  assert.ok(second.rows[0].val.children.length > 0, 'cached geo row content must be rendered');

  // IP 变更后：重新触发查询
  runGeoPage({ ip: '198.51.100.77', isSelf: true });
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(fetchCalls.length > initialCalls, 'changed IP must trigger fresh geo queries');
});
