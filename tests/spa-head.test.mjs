import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const spa = readFileSync(new URL('../public/assets/js/spa.js', import.meta.url), 'utf8');

// A small DOM double, as in the other client lifecycle tests. Head queries support
// tag/attribute selectors; navigation itself runs the unmodified SPA entry point.
function matches(node, selector) {
  return selector.split(',').some((part) => {
    const tag = /^\s*([\w-]+)/.exec(part)?.[1];
    if (node.tagName !== tag?.toUpperCase()) return false;
    return [...part.matchAll(/\[([\w:-]+)(?:(=|\^=|~=)"([^"]*)")?\]/g)].every(([, name, op, value]) => {
      const current = node.getAttribute(name);
      if (!op) return current !== null;
      if (op === '^=') return current?.startsWith(value);
      if (op === '~=') return current?.split(/\s+/).includes(value);
      return current === value;
    });
  });
}

function element(tag, attributes = {}, text = '') {
  const attrs = new Map(Object.entries(attributes));
  const classes = new Set();
  return {
    tagName: tag.toUpperCase(), attrs, children: [], parentNode: null,
    textContent: text, innerHTML: '', className: '', style: {},
    classList: {
      add(...names) { names.forEach((name) => classes.add(name)); },
      remove(...names) { names.forEach((name) => classes.delete(name)); },
      contains(name) { return classes.has(name); },
    },
    getAttribute(name) { return attrs.get(name) ?? null; },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    hasAttribute(name) { return attrs.has(name); },
    appendChild(child) {
      child.parentNode?.removeChild(child);
      this.children.push(child);
      child.parentNode = this;
      return child;
    },
    removeChild(child) {
      assert.ok(this.children.includes(child));
      this.children.splice(this.children.indexOf(child), 1);
      child.parentNode = null;
      return child;
    },
    cloneNode() { return element(tag, Object.fromEntries(attrs), this.textContent); },
    querySelectorAll(selector) { return this.children.filter((child) => matches(child, selector)); },
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
  };
}

const meta = (name, content) => element('meta', { name, content });
const og = (property, content) => element('meta', { property, content });
const link = (attributes) => element('link', attributes);
const ld = (data) => element('script', { type: 'application/ld+json' }, JSON.stringify(data));

// Mirrors the page-level head emitted by IpcxLayout, including repeated OG
// values and multiple JSON-LD blocks that cannot be updated with querySelector.
function seo({ path = '/scoring', lang = 'zh-CN', markdown = true, article = false, noindex = false } = {}) {
  const english = lang === 'en';
  const base = path.replace(/^\/en(?=\/|$)/, '') || '/';
  const canonical = `https://judgeip.com${path}`;
  const title = `${english ? 'Scoring rules' : '评分规则'} ${path} · JudgeIP`;
  const description = `${title} description`;
  return {
    title, lang,
    nodes: [
      meta('description', description), meta('keywords', `${title},IP`),
      meta('robots', noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1'),
      link({ rel: 'canonical', href: canonical }),
      ...[['zh-CN', base], ['en', `/en${base}`], ['x-default', base]].map(([hreflang, pathname]) =>
        link({ rel: 'alternate', hreflang, href: `https://judgeip.com${pathname}` })),
      ...(markdown ? [link({ rel: 'alternate', type: 'text/markdown', href: `${canonical}.md` })] : []),
      og('og:type', article ? 'article' : 'website'), og('og:site_name', 'JudgeIP'),
      og('og:url', canonical), og('og:title', title), og('og:description', description),
      og('og:image', `${canonical}/og.png`), og('og:image:width', '1200'), og('og:image:height', '630'),
      og('og:locale', english ? 'en_US' : 'zh_CN'), og('og:locale:alternate', english ? 'zh_CN' : 'en_US'),
      ...(article ? [og('og:image', `${canonical}/second.png`), og('og:image:alt', title)] : []),
      meta('twitter:card', article ? 'summary' : 'summary_large_image'), meta('twitter:title', title),
      meta('twitter:description', description), meta('twitter:image', `${canonical}/twitter.png`),
      ...(article ? [meta('twitter:image:alt', title), meta('twitter:creator', '@judgeip')] : []),
      ld({ '@context': 'https://schema.org', '@graph': [
        { '@type': 'WebPage', url: canonical, name: title, inLanguage: lang },
        ...(!noindex ? [{ '@type': article ? 'Article' : 'WebApplication', url: canonical }] : []),
      ] }),
      ...(article ? [ld({ '@context': 'https://schema.org', '@type': 'FAQPage', name: title })] : []),
    ],
  };
}

function page({ title = '', lang = 'zh-CN', nodes = [] } = {}) {
  const head = element('head');
  [
    element('meta', { charset: 'utf-8' }), meta('viewport', 'width=device-width'),
    element('meta', {
      name: 'theme-color', content: '#f3f5f8', 'data-liquidglass': '#f3f5f8',
      'data-light': '#f4f1ea', 'data-dark': '#0c0d10', 'data-pixel': '#f6f1e3',
    }),
    element('meta', {
      name: 'color-scheme', content: 'only light', 'data-liquidglass': 'only light',
      'data-light': 'only light', 'data-dark': 'dark', 'data-pixel': 'only light',
    }),
    meta('google-site-verification', 'test-placeholder'),
    link({ rel: 'stylesheet', href: '/assets/css/app.css' }),
    link({ rel: 'stylesheet', href: '/assets/css/pixel.css' }),
    link({ rel: 'icon', href: '/favicon.svg' }),
    link({ rel: 'alternate', type: 'application/rss+xml', href: '/feed.xml' }),
    element('style', {}, ':root { color-scheme: light dark; }'),
    ...['boot', 'app', 'spa'].map((name) => element('script', { src: `/assets/js/${name}.js`, defer: '' })),
    element('script', {}, 'window.__headInlineExecuted = true;'),
    element('script', { type: 'application/json', id: 'shell-config' }, '{"shell":true}'),
    ...nodes,
  ].forEach((node) => head.appendChild(node));
  const wrap = element('div'), main = element('main'), listeners = new Map();
  wrap.className = 'wrap';
  wrap.innerHTML = `<main>${title}</main>`;
  return {
    readyState: 'complete', title, head, wrap, body: element('body'),
    documentElement: element('html', { lang, 'data-theme': 'liquidglass' }), createElement: element,
    querySelector(selector) { return selector === 'body > .wrap' ? wrap : null; },
    querySelectorAll() { return []; },
    getElementById(id) { return id === 'main' ? main : null; },
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    dispatchEvent(event) { (listeners.get(event.type) || []).forEach((fn) => fn(event)); },
  };
}

// Independent classifier for comparisons against a direct document, rather
// than reusing the implementation's selector and hiding an omitted tag family.
function isSeo(node) {
  const name = node.getAttribute('name') || '';
  const property = node.getAttribute('property') || '';
  if (node.tagName === 'META') return ['description', 'keywords', 'robots'].includes(name) || name.startsWith('twitter:') || property.startsWith('og:');
  if (node.tagName === 'SCRIPT') return node.getAttribute('type') === 'application/ld+json';
  const rel = (node.getAttribute('rel') || '').split(/\s+/);
  return node.tagName === 'LINK' && (rel.includes('canonical') || (rel.includes('alternate') && (node.hasAttribute('hreflang') || node.getAttribute('type') === 'text/markdown')));
}
function snapshot(doc) {
  return {
    title: doc.title, lang: doc.documentElement.getAttribute('lang'),
    nodes: doc.head.children.filter(isSeo).map((node) => ({
      tag: node.tagName, attributes: [...node.attrs].sort(), text: node.textContent,
    })),
  };
}
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

function harness(initialPath, fixtures, theme = 'dark') {
  const doc = fixtures[initialPath]();
  const persistent = doc.head.children.filter((node) => !isSeo(node));
  for (const node of doc.head.querySelectorAll(`meta[data-${theme}]`)) {
    node.setAttribute('content', node.getAttribute(`data-${theme}`));
  }
  doc.documentElement.setAttribute('data-theme', theme);
  const persistentState = persistent.map((node) => ({ node, attributes: [...node.attrs], text: node.textContent }));
  const requests = [], swaps = [], lifecycle = [], appended = [], fallbacks = [], listeners = new Map(), store = new Map();
  let current = new URL(initialPath, 'https://judgeip.com'), position = 0, timer = 0, evaluations = 0;
  const stack = [{ url: current.href, state: null }];
  const originalAppend = doc.head.appendChild;
  doc.head.appendChild = function (node) { appended.push(node); return originalAppend.call(this, node); };
  for (const name of ['judgeip:before-swap', 'judgeip:after-swap']) {
    doc.addEventListener(name, (event) => {
      lifecycle.push(name);
      if (name === 'judgeip:after-swap') swaps.push(event.detail);
    });
  }
  const location = {
    get href() { return current.href; }, set href(value) { fallbacks.push(value); },
    get origin() { return current.origin; }, get pathname() { return current.pathname; },
    get search() { return current.search; }, get hash() { return current.hash; },
  };
  const window = {
    document: doc, location, URL, console, AbortController, I18N: {},
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    Function: function () { evaluations++; throw new Error('Unexpected page script evaluation'); },
    setTimeout() { return ++timer; }, clearTimeout() {}, scrollTo() {},
    sessionStorage: { getItem(key) { return store.get(key) ?? null; }, setItem(key, value) { store.set(key, value); } },
    history: {
      get state() { return stack[position].state; },
      replaceState(state, _title, url) {
        if (url) current = new URL(url, current);
        stack[position] = { url: current.href, state };
      },
      pushState(state, _title, url) {
        current = new URL(url, current);
        stack.splice(++position);
        stack.push({ url: current.href, state });
      },
    },
    DOMParser: class {
      parseFromString(key, type) { assert.equal(type, 'text/html'); return fixtures[key](); }
    },
    async fetch(url, options) {
      const parsed = new URL(url, current), key = parsed.pathname + parsed.search;
      requests.push({ key, options });
      assert.ok(fixtures[key], `unexpected fetch: ${key}`);
      return { ok: true, status: 200, url: parsed.href, headers: { get: () => 'text/html' }, text: async () => key };
    },
    addEventListener(name, fn) { listeners.set(name, fn); },
  };
  window.window = window;
  vm.runInNewContext(spa, window);
  async function complete(action) {
    const count = swaps.length;
    action();
    await flush();
    assert.deepEqual(fallbacks, [], 'navigation must not silently fall back to a full document load');
    assert.equal(swaps.length, count + 1, 'navigation must complete a same-document swap');
    for (const entry of persistentState) {
      assert.ok(doc.head.children.includes(entry.node), 'persistent head node identity must survive');
      assert.deepEqual([...entry.node.attrs], entry.attributes);
      assert.equal(entry.node.textContent, entry.text);
    }
    assert.equal(doc.documentElement.getAttribute('data-theme'), theme);
  }
  return {
    doc, window, requests, swaps, lifecycle, stack, appended,
    get evaluations() { return evaluations; },
    async navigate(path) { await complete(() => window.JudgeSpa.navigate(path)); },
    async pop(index) {
      await complete(() => {
        position = index;
        current = new URL(stack[index].url);
        listeners.get('popstate')({ state: stack[index].state });
      });
    },
  };
}

test('SPA English head equals a direct English document, including repeated social metadata and JSON-LD', async () => {
  const fixtures = {
    '/scoring': () => page(seo()),
    '/en/guides/residential-vs-hosting': () => page(seo({ path: '/en/guides/residential-vs-hosting', lang: 'en', markdown: false, article: true })),
    '/en/scoring?ip=8.8.8.8': () => page(seo({ path: '/en/scoring', lang: 'en', noindex: true })),
  };
  const h = harness('/scoring', fixtures);
  await h.navigate('/en/guides/residential-vs-hosting');
  assert.deepEqual(snapshot(h.doc), snapshot(fixtures['/en/guides/residential-vs-hosting']()));
  assert.equal(h.doc.head.querySelectorAll('meta[property="og:image"]').length, 2);
  assert.equal(h.doc.head.querySelectorAll('script[type="application/ld+json"]').length, 2);
  assert.equal(h.window.I18N.lang, 'en');
  assert.equal(h.window.I18N.path('/scoring'), '/en/scoring');
  assert.equal(h.window.T('中文', 'English'), 'English');
  await h.navigate('/en/scoring?ip=8.8.8.8');
  assert.deepEqual(snapshot(h.doc), snapshot(fixtures['/en/scoring?ip=8.8.8.8']()));
  assert.equal(h.doc.head.querySelector('meta[name="robots"]').getAttribute('content'), 'noindex, follow');
  const data = JSON.parse(h.doc.head.querySelector('script[type="application/ld+json"]').textContent);
  assert.deepEqual(data['@graph'].map((node) => node['@type']), ['WebPage']);
  assert.deepEqual(h.swaps.map(({ langChanged }) => langChanged), [true, false]);
});

test('head sync removes missing and duplicate old tags, handles empty targets, and adds tags when none exist', async () => {
  const fixtures = {
    '/scoring': () => page(seo()),
    '/minimal': () => page({ title: 'Minimal', nodes: [meta('description', 'Only the next description')] }),
    '/empty': () => page(),
    '/en/scoring': () => page(seo({ path: '/en/scoring', lang: 'en' })),
  };
  const h = harness('/scoring', fixtures);
  [meta('description', 'stale duplicate'), meta('robots', 'noindex'),
    link({ rel: 'alternate', hreflang: 'fr', href: '/old-fr' }),
    link({ rel: 'alternate', type: 'text/markdown', href: '/old.md' }),
    og('og:image', '/old-image'), meta('twitter:creator', '@old'), ld({ stale: true }),
  ].forEach((node) => h.doc.head.appendChild(node));
  await h.navigate('/minimal');
  assert.deepEqual(snapshot(h.doc), snapshot(fixtures['/minimal']()));
  await h.navigate('/empty');
  assert.deepEqual(snapshot(h.doc), snapshot(fixtures['/empty']()));
  assert.equal(h.doc.title, '', 'a target without a title must not inherit the previous title');
  await h.navigate('/en/scoring');
  assert.deepEqual(snapshot(h.doc), snapshot(fixtures['/en/scoring']()));
  await h.navigate('/en/scoring');
  assert.deepEqual(snapshot(h.doc), snapshot(fixtures['/en/scoring']()), 'cached/repeated visits must not accumulate nodes');
});

test('head JSON-LD is copied only as inert data and executable head scripts are not inserted or evaluated', async () => {
  const text = 'window.__jsonLdExecuted = true;';
  const fixtures = {
    '/empty': () => page(),
    '/structured': () => page({ title: 'Structured', nodes: [
      ld({ '@context': 'https://schema.org', '@type': 'WebPage', name: '<script>window.__escapedExecuted = true;</script>' }),
      element('script', { type: 'application/ld+json', onload: 'window.__eventExecuted = true;' }, text),
      element('script', {}, 'window.__pageHeadExecuted = true;'),
      element('script', { type: 'module' }, 'window.__moduleExecuted = true;'),
    ] }),
  };
  const h = harness('/empty', fixtures);
  await h.navigate('/structured');
  const scripts = h.appended.filter((node) => node.tagName === 'SCRIPT');
  assert.equal(scripts.length, 2);
  for (const script of scripts) {
    assert.deepEqual([...script.attrs], [['type', 'application/ld+json']]);
    assert.equal(script.hasAttribute('src'), false);
  }
  assert.equal(scripts[1].textContent, text, 'even invalid JSON-LD must remain data, never evaluated');
  assert.match(JSON.parse(scripts[0].textContent).name, /<script>/);
  assert.equal(h.evaluations, 0);
  for (const name of ['__jsonLdExecuted', '__escapedExecuted', '__eventExecuted', '__pageHeadExecuted', '__moduleExecuted', '__headInlineExecuted']) {
    assert.equal(h.window[name], undefined);
  }
  await h.navigate('/empty');
  assert.equal(h.doc.head.querySelectorAll('script[type="application/ld+json"]').length, 0);
});

test('Back and Forward restore direct-document SEO, alternates and language without breaking the HTML cache or lifecycle', async () => {
  const fixtures = {
    '/scoring': () => page(seo()),
    '/en/scoring': () => page(seo({ path: '/en/scoring', lang: 'en' })),
    '/en/guides/native-ip': () => page(seo({ path: '/en/guides/native-ip', lang: 'en', markdown: false, article: true })),
  };
  const h = harness('/scoring', fixtures, 'pixel');
  await h.navigate('/en/scoring');
  await h.navigate('/en/guides/native-ip');
  for (const [index, path, kind] of [
    [1, '/en/scoring', 'back'], [0, '/scoring', 'back'],
    [1, '/en/scoring', 'forward'], [2, '/en/guides/native-ip', 'forward'],
  ]) {
    await h.pop(index);
    assert.deepEqual(snapshot(h.doc), snapshot(fixtures[path]()));
    assert.equal(h.window.JudgeSpa.getLastNavigationKind(), kind);
    assert.equal(h.window.JudgeSpa.consumeBackRestore(), kind === 'back');
    assert.equal(h.window.JudgeSpa.consumeBackRestore(), false);
  }
  assert.equal(h.stack.length, 3, 'popstate must not create more history entries');
  assert.deepEqual(h.requests.map(({ key }) => key), ['/en/scoring', '/en/guides/native-ip', '/scoring']);
  assert.deepEqual(h.lifecycle, Array.from({ length: 6 }, () => ['judgeip:before-swap', 'judgeip:after-swap']).flat());
});
