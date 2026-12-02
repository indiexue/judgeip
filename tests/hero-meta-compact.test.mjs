import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const homeAstroSrc = read('src/components/IpcxHomeContent.astro');
const ipSearchSrc = read('public/assets/js/ip-search.js');
const homenetSrc = read('public/assets/js/homenet.js');
const cssSrc = read('public/assets/css/app.css');

function createElement(tag = 'div') {
  const attrs = new Map();
  const classes = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    nodeName: tag.toUpperCase(),
    hidden: false,
    disabled: false,
    value: '',
    href: '',
    textContent: '',
    innerHTML: '',
    style: {},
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
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    remove() {}
  };
  return el;
}

function createHeroHarness(lang = 'zh') {
  const bySelector = new Map();
  const fieldSelectors = [
    '[data-isp-label]',
    '[data-org-row]',
    '[data-botshare-row]',
    '[data-field="isp"]',
    '[data-field="org"]',
    '[data-field="datacenter"]',
    '[data-field="datacenterMerged"]',
    '[data-field="proxy"]',
    '[data-field="threat"]',
    '[data-field="sharingSubnet"]',
    '[data-field="postalCode"]',
    '[data-field="heroPtr"]',
    '[data-field="botShare"]',
    '[data-field="asn"]',
    '[data-field="domain"]',
    '[data-field="domainSep"]',
    '[data-field="rirPrefix"]',
    '[data-field="country"]',
    '[data-field="region"]',
    '[data-field="city"]',
    '[data-field="coords"]',
    '[data-field="timezone"]',
    '[data-field="continent"]',
    '[data-field="ipType"]',
    '[data-field="score"]',
    '[data-field="gradeBadge"]',
    '[data-field="heroReasons"]'
  ];
  for (const sel of fieldSelectors) {
    bySelector.set(sel, createElement('span'));
  }

  const heroBox = createElement('section');
  const formEl = createElement('form');
  bySelector.set('[data-ip-search-form]', formEl);

  const document = {
    title: '',
    documentElement: createElement('html'),
    querySelector(sel) { return bySelector.get(sel) || null; },
    querySelectorAll(sel) {
      const hit = bySelector.get(sel);
      return hit ? [hit] : [];
    },
    getElementById(id) { return id === 'ip-hero' ? heroBox : null; },
    createElement(tag) { return createElement(tag); },
    addEventListener() {},
    removeEventListener() {}
  };

  const windowObj = {
    document,
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    I18N: { lang, path: (p) => (lang === 'en' ? `/en${p}` : p) },
    T: (zh, en) => (lang === 'en' ? en : zh),
    LP: (p) => (lang === 'en' ? `/en${p}` : p),
    JudgeIPRankings: () => {},
    JudgeMask: { isMasked: () => false, maskIp: (v) => v, sync: () => {} },
    location: { href: 'https://judgeip.com/', pathname: '/', search: '' },
    history: { replaceState() {}, pushState() {}, state: null },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  };

  vm.runInNewContext(ipSearchSrc, {
    window: windowObj,
    document,
    navigator: {},
    location: windowObj.location,
    history: windowObj.history,
    sessionStorage: windowObj.sessionStorage,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    I18N: windowObj.I18N,
    console
  });

  return { applyReport: windowObj.JudgeApplyReport, bySelector };
}

function makeReport(overrides = {}) {
  return {
    ip: '13.107.42.14',
    version: 4,
    isBogon: false,
    isNative: true,
    isProxy: false,
    isDatacenter: true,
    isDualIsp: false,
    hasThreat: false,
    score: 52,
    grade: 'C',
    scoreConfidence: 'high',
    reputationCoverage: 'complete',
    ipTypeLabel: '机房 / 托管',
    ipTypeTone: 'danger',
    proxyLabel: '未发现代理',
    threatLabel: '未见威胁',
    countryCode: 'US',
    countryZh: '美国',
    flagEmoji: '🇺🇸',
    region: 'Washington',
    city: 'Redmond',
    postalCode: '98052',
    latitude: 47.674,
    longitude: -122.1215,
    timezone: 'America/Los_Angeles',
    localTimeHm: '12:00',
    continentZh: '北美洲',
    asn: 8075,
    asnCode: 'AS8075',
    domain: 'microsoft.com',
    rirName: 'ARIN',
    rirCountry: 'US',
    isp: 'Microsoft Corporation',
    org: 'Microsoft Corporation',
    bgpPrefix: '13.107.42.0/24',
    ptrStatus: 'none',
    ptrRecord: '',
    deviceSharing: {
      tier: 'high',
      tone: 'warn',
      label: '高共享（100+）',
      labelEn: 'High sharing (100+)',
      note: '多租户共享出口',
      noteEn: 'Shared multi-tenant egress'
    },
    subnetNeighbors: 0,
    subnetCidr: '13.107.42.0/24',
    asnTraffic: { asn: 8075, human: 43, bot: 57 },
    factors: [],
    scenes: [],
    riskChecks: [],
    geoCompare: [],
    sourceDetails: [],
    ...overrides
  };
}

test('SSR template implements compact hero-meta rows and conditional ISP/Org merge', () => {
  assert.match(homeAstroSrc, /function isSameIspAndOrg/);
  assert.match(homeAstroSrc, /运营商 \(ISP\)\/所属机构/);
  assert.match(homeAstroSrc, /ISP \/ Organization/);
  assert.match(homeAstroSrc, /data-org-row hidden=\{sameIspOrg\}/);
  assert.match(homeAstroSrc, /邮编 \/ PTR/);
  assert.match(homeAstroSrc, /Postcode \/ PTR/);
  assert.match(homeAstroSrc, /风险与共享/);
  assert.match(homeAstroSrc, /Risk & Sharing/);
  assert.match(homenetSrc, /运营商 \(ISP\)\/所属机构/);
  assert.match(cssSrc, /\.hero-meta__val--bot\s*\{/);
  assert.match(cssSrc, /\.hero-meta__pair\s*\{/);
});

test('JudgeApplyReport collapses ISP and Org into one row when values match (ignoring case/whitespace)', () => {
  const { applyReport, bySelector } = createHeroHarness('zh');

  applyReport(makeReport({ isp: 'Microsoft Corporation', org: '  microsoft   corporation ', isDatacenter: true }), true);
  assert.equal(bySelector.get('[data-isp-label]').textContent, '运营商 (ISP)/所属机构');
  assert.equal(bySelector.get('[data-org-row]').hidden, true);
  assert.equal(bySelector.get('[data-field="datacenterMerged"]').hidden, false);
  assert.match(bySelector.get('[data-field="datacenterMerged"]').innerHTML, /机房 \/ IDC/);
  assert.equal(bySelector.get('[data-field="datacenter"]').innerHTML, '');

  // Switching to an IP with distinct ISP and Org splits the rows again and moves the IDC badge back
  applyReport(makeReport({ isp: 'China Telecom', org: 'Alibaba Cloud', isDatacenter: true }), true);
  assert.equal(bySelector.get('[data-isp-label]').textContent, '运营商 (ISP)');
  assert.equal(bySelector.get('[data-org-row]').hidden, false);
  assert.equal(bySelector.get('[data-field="datacenterMerged"]').hidden, true);
  assert.equal(bySelector.get('[data-field="datacenterMerged"]').innerHTML, '');
  assert.match(bySelector.get('[data-field="datacenter"]').innerHTML, /机房 \/ IDC/);
});

test('JudgeApplyReport keeps ISP/Org separate when missing or placeholder dashes', () => {
  const { applyReport, bySelector } = createHeroHarness('en');

  applyReport(makeReport({ isp: '—', org: '—', isDatacenter: false }), true);
  assert.equal(bySelector.get('[data-isp-label]').textContent, 'ISP');
  assert.equal(bySelector.get('[data-org-row]').hidden, false);

  applyReport(makeReport({ isp: 'Cloudflare, Inc.', org: 'Cloudflare, Inc.', isDatacenter: true }), true);
  assert.equal(bySelector.get('[data-isp-label]').textContent, 'ISP / Organization');
  assert.equal(bySelector.get('[data-org-row]').hidden, true);
  assert.match(bySelector.get('[data-field="datacenterMerged"]').innerHTML, /IDC \/ Hosting/);
});

test('JudgeApplyReport populates merged Risk & Sharing, compact BotShare, and single-row Postcode / PTR', () => {
  const { applyReport, bySelector } = createHeroHarness('zh');

  applyReport(makeReport({ postalCode: '—', ptrStatus: 'found', ptrRecord: 'dns.google' }), true);
  assert.match(bySelector.get('[data-field="sharingSubnet"]').innerHTML, /高共享（100\+）/);
  assert.match(bySelector.get('[data-field="sharingSubnet"]').innerHTML, /13\.107\.42\.0\/24 同段命中 0/);
  assert.match(bySelector.get('[data-field="botShare"]').innerHTML, /AS8075 · Radar 7d/);
  assert.match(bySelector.get('[data-field="postalCode"]').innerHTML, /无邮编/);
  assert.match(bySelector.get('[data-field="heroPtr"]').innerHTML, /data-mask-kind="ptr">dns\.google</);

  applyReport(makeReport({ postalCode: '94043', ptrStatus: 'none', ptrRecord: '' }), true);
  assert.match(bySelector.get('[data-field="postalCode"]').innerHTML, />94043</);
  assert.match(bySelector.get('[data-field="heroPtr"]').innerHTML, /未设置/);
});
