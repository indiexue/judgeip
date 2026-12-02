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
    '[data-field="heroReasons"]'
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

test('Item 3: SiteStatsBar is moved to footer and top navbar is trimmed to 6 top-level entries', () => {
  assert.ok(!homeAstro.includes('<SiteStatsBar'), 'Hero page must not render SiteStatsBar above #ip-hero');
  for (const page of ['src/pages/gpt.astro', 'src/pages/claude.astro', 'src/pages/ai.astro', 'src/pages/gemini.astro']) {
    assert.ok(!read(page).includes('<SiteStatsBar'), `${page} must not duplicate SiteStatsBar above main content`);
  }
  assert.match(layoutAstro, /<footer class="foot">[\s\S]*<SiteStatsBar \/>/);
  assert.match(layoutAstro, /src="\/assets\/js\/stats\.js" defer/);
  assert.match(spaJs, /'\/assets\/js\/stats\.js': true/);
  assert.match(statsJs, /judgeip:after-swap/);

  // Count topNav items and verify moved routes live in navGroups + active flags
  const topNavBlock = layoutAstro.match(/const topNav = \[([\s\S]*?)\];/)?.[1] || '';
  const topNavPaths = [...topNavBlock.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(topNavPaths, ['/', '/egress', '/platforms']);
  assert.match(layoutAstro, /isLeakActive = \[[^\]]*'\/check'/);
  assert.match(layoutAstro, /isToolsActive = \[[^\]]*'\/claude'[^\]]*'\/gpt'[^\]]*'\/ai'/);
  assert.match(css, /scrollbar-width:\s*none/);
});
