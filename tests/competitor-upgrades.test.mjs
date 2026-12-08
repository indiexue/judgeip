import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { HOME_SCENARIOS, MULTI_SOURCE_COMPARE } from '../src/lib/home-scenarios.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const HAN = /\p{Script=Han}/u;

test('technical SEO: raster icons, favicon.ico and manifest.webmanifest exist and are wired in layout', () => {
  for (const rel of [
    'public/favicon.ico',
    'public/apple-touch-icon.png',
    'public/icon-192.png',
    'public/icon-512.png',
    'public/manifest.webmanifest',
  ]) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `missing ${rel}`);
    assert.ok(fs.statSync(full).size > 200, `${rel} looks unexpectedly small`);
  }

  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(manifest.short_name, 'JudgeIP');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.src === '/icon-192.png' && i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.src === '/icon-512.png' && i.sizes === '512x512'));

  const layout = read('src/layouts/IpcxLayout.astro');
  assert.ok(layout.includes('href="/favicon.ico"'));
  assert.ok(layout.includes('href="/apple-touch-icon.png"'));
  assert.ok(layout.includes('href="/manifest.webmanifest"'));
  assert.ok(layout.includes('https://judgeip.com/icon-512.png'));
});

test('quantified concurrent aggregator progress: markup, styles and ip-search runtime hooks', () => {
  const home = read('src/components/IpcxHomeContent.astro');
  const js = read('public/assets/js/ip-search.js');
  const css = read('public/assets/css/app.css');

  assert.ok(home.includes('data-agg-stats'), 'IpcxHomeContent.astro missing data-agg-stats');
  for (const attr of ['data-agg-pct', 'data-agg-done', 'data-agg-running', 'data-agg-ok', 'data-agg-fail', 'data-agg-track', 'data-agg-ms']) {
    assert.ok(home.includes(attr), `IpcxHomeContent.astro missing ${attr}`);
    assert.ok(js.includes(attr), `ip-search.js missing ${attr}`);
  }
  assert.ok(home.includes('role="progressbar"'));
  assert.ok(css.includes('.agg-loader__pct'));
  assert.ok(css.includes('.agg-loader__stats'));
  assert.ok(css.includes('.agg-chip__ms'));
});

test('purity signal matrix: SSR markup, boot hiding and live JudgeApplyReport clean vs risk rendering', () => {
  const home = read('src/components/IpcxHomeContent.astro');
  const css = read('public/assets/css/app.css');
  const js = read('public/assets/js/ip-search.js');

  assert.ok(home.includes('data-field="heroMatrix"'));
  assert.ok(home.includes('data-verdict={heroVerdict}'));
  assert.ok(home.includes('judgeip.com · Multi-Source Verified'));
  assert.ok(css.includes(':root.has-js .hero-box.is-boot-loading .hero-matrix'));
  assert.ok(css.includes('.hero-box.is-loading .hero-matrix'));
  assert.ok(css.includes('.hero-box[data-verdict="clean"]'));
  assert.ok(css.includes('.hero-box[data-verdict="risk"]'));

  // Run JudgeApplyReport in VM to verify clean all-green vs red risk verdict
  function makeEl(tag = 'div') {
    const attrs = new Map();
    const classes = new Set();
    return {
      tagName: tag.toUpperCase(),
      hidden: false,
      disabled: false,
      value: '',
      href: '',
      textContent: '',
      innerHTML: '',
      className: '',
      style: {},
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
        toggle: (c, f) => {
          const next = f === undefined ? !classes.has(c) : !!f;
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        },
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: (k) => attrs.delete(k),
      addEventListener() {},
      removeEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      appendChild() {},
      remove() {},
    };
  }

  const bySel = new Map();
  for (const sel of [
    '[data-ip-search-form]',
    '[data-field="heroMatrix"]',
    '[data-field="heroMatrixVerdict"]',
    '[data-field="heroMatrixGrid"]',
    '[data-field="ipType"]',
    '[data-field="score"]',
    '[data-field="gradeBadge"]',
    '[data-field="heroReasons"]',
  ]) {
    bySel.set(sel, makeEl());
  }
  const heroBox = makeEl('section');
  const document = {
    title: '',
    documentElement: makeEl('html'),
    querySelector: (s) => bySel.get(s) || null,
    querySelectorAll: (s) => (bySel.get(s) ? [bySel.get(s)] : []),
    getElementById: (id) => (id === 'ip-hero' ? heroBox : null),
    createElement: (t) => makeEl(t),
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    document,
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    I18N: { lang: 'zh', path: (p) => p },
    T: (zh) => zh,
    JudgeIPRankings: () => {},
    JudgeMask: { isMasked: () => false, maskIp: (v) => v, applyToDom: () => {} },
    location: { origin: 'https://judgeip.com', href: 'https://judgeip.com/', pathname: '/', search: '' },
    history: { replaceState() {}, pushState() {}, state: null },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(js, {
    window: win,
    document,
    navigator: {},
    location: win.location,
    history: win.history,
    sessionStorage: win.sessionStorage,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    I18N: win.I18N,
    console,
  });

  // Case 1: Clean native residential IP -> all 6 green -> data-verdict="clean"
  win.JudgeApplyReport({
    ip: '1.2.3.4',
    version: 4,
    isBogon: false,
    ipTypeTone: 'green',
    ipTypeLabel: '住宅 / 家宽',
    isNative: true,
    isProxy: false,
    proxyLabel: '未发现代理',
    hasThreat: false,
    threatLabel: '未见威胁',
    dnsblListed: [],
    dnsblTotal: 4,
    subnetNeighbors: 0,
    score: 96,
    grade: 'A+',
    scoreConfidence: 'high',
    reputationCoverage: 'complete',
    factors: [],
    scenes: [],
    riskChecks: [],
  }, true);
  assert.equal(heroBox.getAttribute('data-verdict'), 'clean');
  assert.match(bySel.get('[data-field="heroMatrixVerdict"]').innerHTML, /6\/6 全绿纯净/);
  assert.equal((bySel.get('[data-field="heroMatrixGrid"]').innerHTML.match(/matrix-cell is-ok/g) || []).length, 6);

  // Case 2: Hosting + Proxy + Listed IP -> data-verdict="risk"
  win.JudgeApplyReport({
    ip: '5.6.7.8',
    version: 4,
    isBogon: false,
    ipTypeTone: 'danger',
    ipTypeLabel: '机房 / 托管',
    isNative: false,
    isProxy: true,
    proxyLabel: '代理 / VPN',
    hasThreat: true,
    threatLabel: '命中威胁',
    dnsblListed: ['zen.spamhaus.org'],
    dnsblTotal: 4,
    subnetNeighbors: 15,
    score: 22,
    grade: 'F',
    scoreConfidence: 'high',
    reputationCoverage: 'complete',
    factors: [],
    scenes: [],
    riskChecks: [],
  }, true);
  assert.equal(heroBox.getAttribute('data-verdict'), 'risk');
  assert.match(bySel.get('[data-field="heroMatrixVerdict"]').innerHTML, /发现 5 项风险信号/);
  assert.equal((bySel.get('[data-field="heroMatrixGrid"]').innerHTML.match(/matrix-cell is-risk/g) || []).length, 5);
});

test('structured homepage scenarios: bilingual clean copy, valid internal routes and SSR section', () => {
  assert.equal(MULTI_SOURCE_COMPARE.length, 2);
  assert.ok(HOME_SCENARIOS.length >= 8);

  for (const card of MULTI_SOURCE_COMPARE) {
    assert.equal(HAN.test(card.badgeEn), false);
    assert.equal(HAN.test(card.titleEn), false);
    for (const pt of card.pointsEn) assert.equal(HAN.test(pt), false);
  }

  for (const sc of HOME_SCENARIOS) {
    assert.ok(sc.titleZh.length >= 4 && sc.descZh.length >= 16);
    assert.equal(HAN.test(sc.titleEn), false, `English scenario title contains Han: ${sc.titleEn}`);
    assert.equal(HAN.test(sc.descEn), false, `English scenario desc contains Han: ${sc.descEn}`);
    assert.ok(sc.links.length >= 2);
    for (const lk of sc.links) {
      assert.equal(HAN.test(lk.labelEn), false, `English link label contains Han: ${lk.labelEn}`);
      assert.ok(lk.path.startsWith('/'));
      const clean = lk.path.replace(/^\//, '');
      const exists =
        fs.existsSync(path.join(ROOT, 'src/pages', `${clean}.astro`)) ||
        fs.existsSync(path.join(ROOT, 'src/pages', clean, 'index.astro'));
      assert.ok(exists, `Scenario link ${lk.path} does not point to an existing page`);
    }
  }

  const home = read('src/components/IpcxHomeContent.astro');
  assert.ok(home.includes('id="home-scenarios"'));
  assert.ok(home.includes('HOME_SCENARIOS'));
  assert.ok(home.includes('MULTI_SOURCE_COMPARE'));
});
