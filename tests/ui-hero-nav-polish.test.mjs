import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const homeAstro = read('src/components/IpcxHomeContent.astro');
const layoutAstro = read('src/layouts/IpcxLayout.astro');
const ipSearchSrc = read('public/assets/js/ip-search.js');
const homenetSrc = read('public/assets/js/homenet.js');
const appJs = read('public/assets/js/app.js');
const statsJs = read('public/assets/js/stats.js');
const spaJs = read('public/assets/js/spa.js');
const css = read('public/assets/css/app.css');

function createElement(tag = 'div') {
  const attrs = new Map();
  const classes = new Set();
  const children = [];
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
    children,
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
    querySelector(sel) {
      if (sel === '.spectrum__thumb') {
        return children.find((c) => c.className && c.className.includes('spectrum__thumb')) || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
    appendChild(child) { children.push(child); return child; },
    remove() {}
  };
  return el;
}

function createHarness(lang = 'zh') {
  const bySelector = new Map();
  const byId = new Map();
  const selectors = [
    '[data-field="scoreSpectrum"]',
    '[data-field="spectrumNote"]',
    '[data-field="spectrumThumb"]',
    '[data-field="cliCmd"]',
    '[data-field="score"]',
    '[data-field="gradeBadge"]',
    '[data-field="heroReasons"]',
    '[data-field="heroStatusWrap"]',
    '[data-field="backMyIp"]',
    '[data-field="ipType"]',
    '[data-field="factors"]',
    '[data-field="riskTiles"]',
    '[data-field="sharingSubnet"]'
  ];
  for (const sel of selectors) bySelector.set(sel, createElement('div'));
  bySelector.set('[data-ip-search-form]', createElement('form'));
  byId.set('ip-hero', createElement('section'));
  byId.set('copy-cli-cmd', createElement('button'));
  byId.set('copy-share-link', createElement('button'));
  byId.set('share-card-masked-link', createElement('a'));
  byId.set('share-card-link', createElement('a'));

  const document = {
    title: '',
    documentElement: createElement('html'),
    querySelector(sel) { return bySelector.get(sel) || null; },
    querySelectorAll(sel) {
      const hit = bySelector.get(sel);
      return hit ? [hit] : [];
    },
    getElementById(id) { return byId.get(id) || null; },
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
    CustomEvent: function (name, opts) { this.type = name; this.detail = opts?.detail; },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    I18N: windowObj.I18N,
    console
  });

  return { applyReport: windowObj.JudgeApplyReport, bySelector, byId };
}

test('Item 1: spectrum remains visible with partial note when score exists but threat feed is incomplete', () => {
  assert.match(homeAstro, /'is-partial': info\.score !== null && info\.hasThreat === null/);
  assert.match(homeAstro, /data-field="scoreSpectrum"[\s\S]*hidden=\{info\.score === null\}/);
  assert.match(homeAstro, /data-field="spectrumNote"/);
  assert.match(homenetSrc, /scoreSpectrum\.classList\.toggle\('is-partial', isPartialSpectrum\)/);
  assert.match(css, /\.spectrum\.is-partial \.spectrum__bar/);
  assert.match(css, /\.hero-box\.is-loading \.spectrum__note/);

  const { applyReport, bySelector } = createHarness('zh');

  // Partial threat data: spectrum stays visible, muted, with note
  applyReport({ ip: '13.107.42.14', version: 4, score: 52, grade: 'C', hasThreat: null, isBogon: false, factors: [] }, false);
  const spec = bySelector.get('[data-field="scoreSpectrum"]');
  const note = bySelector.get('[data-field="spectrumNote"]');
  assert.equal(spec.hidden, false);
  assert.equal(spec.classList.contains('is-partial'), true);
  assert.equal(note.hidden, false);

  // Full threat data: spectrum stays visible without partial class/note
  applyReport({ ip: '13.107.42.14', version: 4, score: 52, grade: 'C', hasThreat: false, isBogon: false, factors: [] }, false);
  assert.equal(spec.hidden, false);
  assert.equal(spec.classList.contains('is-partial'), false);
  assert.equal(note.hidden, true);

  // Bogon / unscored IP: spectrum is hidden
  applyReport({ ip: '10.0.0.1', version: 4, score: null, grade: '—', hasThreat: null, isBogon: true, factors: [] }, false);
  assert.equal(spec.hidden, true);
  assert.equal(spec.classList.contains('is-partial'), false);
  assert.equal(note.hidden, true);
});

test('Item 2: hero bottom bar groups secondary links into More popover and makes curl command copyable', () => {
  assert.match(homeAstro, /data-hero-more/);
  assert.match(homeAstro, /data-hero-more-toggle/);
  assert.match(homeAstro, /id="hero-more-menu" role="menu" hidden/);
  assert.match(homeAstro, /id="copy-cli-cmd"/);
  assert.match(homeAstro, /data-field="cliCmd" data-mask-kind="text"/);
  assert.match(appJs, /\[data-hero-more-toggle\]/);
  assert.ok(!/\.hero-box\s*\{[^}]*overflow:\s*hidden/.test(css), '.hero-box must not clip the More popover');
  assert.match(css, /\.foot-more__menu\s*\{/);
  assert.match(css, /\.hero-box__cli\.copy\s*\{/);

  const { applyReport, bySelector, byId } = createHarness('en');
  applyReport({ ip: '1.1.1.1', version: 4, score: 65, grade: 'B', hasThreat: false, isBogon: false, factors: [] }, false);
  assert.equal(bySelector.get('[data-field="cliCmd"]').textContent, 'curl -sL judgeip.com/1.1.1.1');
  assert.equal(byId.get('copy-cli-cmd').getAttribute('data-copy'), 'curl -sL judgeip.com/1.1.1.1');
});

test('Item 3: SiteStatsBar is moved to footer and top navbar keeps five focused entries', () => {
  assert.ok(!homeAstro.includes('<SiteStatsBar'), 'Hero page must not render SiteStatsBar above #ip-hero');
  for (const page of ['src/pages/gpt.astro', 'src/pages/claude.astro', 'src/pages/ai.astro', 'src/pages/gemini.astro']) {
    assert.ok(!read(page).includes('<SiteStatsBar'), `${page} must not duplicate SiteStatsBar above main content`);
  }
  assert.match(layoutAstro, /<footer class="foot">[\s\S]*<SiteStatsBar \/>/);
  assert.match(layoutAstro, /src=(?:"\/assets\/js\/stats\.js"|\{withAssetVer\('\/assets\/js\/stats\.js'\)\}) defer/);
  assert.match(spaJs, /'\/assets\/js\/stats\.js': true/);
  assert.match(statsJs, /judgeip:after-swap/);

  // Count focused top-level entries and verify grouped routes stay reachable through related links
  const topNavBlock = layoutAstro.match(/const topNav = \[([\s\S]*?)\];/)?.[1] || '';
  const topNavPaths = [...topNavBlock.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(topNavPaths, ['/', '/check', '/egress', '/platforms', '/tools']);
  assert.match(layoutAstro, /related:[\s\S]*'\/webrtc'/);
  assert.match(layoutAstro, /related:[\s\S]*'\/split'/);
  assert.match(layoutAstro, /related:[\s\S]*'\/gpt'/);
  assert.match(layoutAstro, /related:[\s\S]*'\/mtr'/);
  assert.match(css, /scrollbar-width:\s*none/);
});

test('FindAIFor.Me footer link is a plain dofollow text link', () => {
  const footer = layoutAstro.match(/<footer class="foot">([\s\S]*?)<\/footer>/)?.[1] || '';
  const link = footer.match(/<a class="foot__link" href="https:\/\/findaifor\.me">FindAIFor\.Me<\/a>/)?.[0];
  assert.ok(link, 'shared footer must link to FindAIFor.Me');
  assert.doesNotMatch(link, /\b(?:rel|target)=/);
});

test('Hero top strip removes eyebrowTag ("当前出口") and hides heroStatusWrap in self-IP mode', () => {
  assert.ok(!homeAstro.includes('eyebrowTag'), 'SSR hero must not render eyebrowTag');
  assert.ok(!homeAstro.includes('eyebrow-tag'), 'SSR hero must not use .eyebrow-tag');
  assert.ok(!css.includes('.eyebrow-tag'), 'CSS should remove unused .eyebrow-tag rule');
  assert.match(homeAstro, /class="hero-box__status" data-field="heroStatusWrap" hidden=\{isSelf\}/);
  assert.match(css, /\.hero-box__status\[hidden\]\s*\{\s*display:\s*none;/);

  const { applyReport, bySelector } = createHarness('zh');
  const statusWrap = bySelector.get('[data-field="heroStatusWrap"]');
  const backMyIp = bySelector.get('[data-field="backMyIp"]');

  applyReport({ ip: '1.2.3.4', version: 4, score: 82, grade: 'A', hasThreat: false, isBogon: false, factors: [] }, true);
  assert.equal(statusWrap.hidden, true);
  assert.equal(backMyIp.hidden, true);

  applyReport({ ip: '8.8.8.8', version: 4, score: 70, grade: 'B', hasThreat: false, isBogon: false, factors: [] }, false);
  assert.equal(statusWrap.hidden, false);
  assert.equal(backMyIp.hidden, false);
});

test('Micro-badges (?/!) and explanatory pills use interactive [data-tip] floating tooltip', () => {
  assert.match(homeAstro, /class="micro-badge micro-badge--uncertain"[\s\S]*data-tip=/);
  assert.match(homeAstro, /class="mix-pill"[\s\S]*data-tip=/);
  assert.match(appJs, /id = 'jip-tooltip'/);
  assert.match(appJs, /closest\('\[data-tip\]'\)/);
  assert.match(appJs, /anchor\.closest\('summary'\)/);
  assert.match(css, /\.jip-tooltip\s*\{/);
  assert.match(css, /\.micro-badge\[data-tip\]:hover/);

  const { applyReport, bySelector } = createHarness('zh');
  applyReport({
    ip: '203.0.113.5',
    version: 4,
    score: 88,
    grade: 'A',
    ipTypeTone: 'green',
    ipTypeLabel: '家庭宽带',
    typeMix: { uncertain: true, split: true, resPct: 60, dcPct: 40, label: '60% 住宅 / 40% 机房', labelEn: '60% Res / 40% DC' },
    asnConflict: { summary: 'PeeringDB 声明与机房库冲突', summaryEn: 'PeeringDB conflicts with hosting feed' },
    isDualIsp: true,
    asnTrust: { relief: 0.2, basis: '低机器人占比', basisEn: 'Low bot ratio' },
    deviceSharing: { tier: 'unobserved', tone: 'muted', label: '共享未观测', labelEn: 'Unobserved', note: '暂未观测到设备共享记录', noteEn: 'No sharing observed' },
    hasThreat: false,
    isBogon: false,
    factors: [{ label: '网络类型', status: '家宽', tone: 'ok', delta: 0, badge: 'uncertain', evidence: [] }],
    riskChecks: [{ label: '代理检测', status: '未命中', tone: 'ok', badge: 'uncertain' }]
  }, true);

  const ipTypeHtml = bySelector.get('[data-field="ipType"]').innerHTML;
  assert.match(ipTypeHtml, /class="micro-badge micro-badge--uncertain" tabindex="0" data-tip="多库类型判定存在分歧或样本偏少"/);
  assert.ok(!ipTypeHtml.includes('title="'), 'data-tip pills must not also set native title');
  assert.match(bySelector.get('[data-field="sharingSubnet"]').innerHTML, /data-tip="暂未观测到设备共享记录"/);
  assert.match(bySelector.get('[data-field="factors"]').innerHTML, /class="micro-badge micro-badge--uncertain" tabindex="0" data-tip="多库分歧或样本不足"/);
  assert.match(bySelector.get('[data-field="riskTiles"]').innerHTML, /class="micro-badge micro-badge--uncertain" tabindex="0" data-tip="未观测到记录或样本不足"/);
});
