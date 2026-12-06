import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const spa = read('public/assets/js/spa.js');
const home = read('src/components/IpcxHomeContent.astro');
const appCss = read('public/assets/css/app.css');
const cmdkCss = read('public/assets/css/cmdk.css');

function navigation({ reduced = false, media = true } = {}) {
  const listeners = new Map(), scrolls = [], queries = [];
  const location = new URL('https://judgeip.com/tools?group=ip');
  const unexpected = () => assert.fail('same-page links must not fetch or replace history');
  const window = {
    location, fetch: unexpected, DOMParser: unexpected,
    history: { pushState: unexpected, replaceState: unexpected },
    addEventListener() {},
    scrollTo(options) { scrolls.push({ ...options }); },
  };
  if (media) window.matchMedia = (query) => {
    queries.push(query);
    return { matches: reduced };
  };
  const document = {
    readyState: 'loading',
    createElement() { return { setAttribute() {} }; },
    addEventListener(name, listener) { listeners.set(name, listener); },
  };
  vm.runInNewContext(spa, { window, document, URL, fetch: unexpected });
  return {
    scrolls, queries,
    reduce(value) { reduced = value; },
    click(href = location.href) {
      const anchor = {
        nodeName: 'A', href: new URL(href, location).href,
        hasAttribute() { return false; },
        getAttribute(name) { return name === 'href' ? href : null; },
      };
      const event = {
        button: 0, defaultPrevented: false,
        target: { closest() { return anchor; } },
        preventDefault() { this.defaultPrevented = true; },
      };
      listeners.get('click')(event);
      return event;
    },
  };
}

for (const [name, options, behavior] of [
  ['reduced motion', { reduced: true }, 'auto'],
  ['normal motion', { reduced: false }, 'smooth'],
  ['no matchMedia support', { media: false }, 'smooth'],
]) {
  test(`same-URL return-to-top respects ${name} without navigating`, () => {
    const h = navigation(options);
    assert.equal(h.click().defaultPrevented, true);
    assert.deepEqual(h.scrolls, [{ top: 0, behavior }]);
    assert.deepEqual(h.queries, options.media === false ? [] : ['(prefers-reduced-motion: reduce)']);
  });
}

test('same-URL return-to-top reads motion preference again on each click', () => {
  const h = navigation();
  h.click();
  h.reduce(true);
  h.click();
  h.reduce(false);
  h.click();
  assert.deepEqual(h.scrolls.map(({ behavior }) => behavior), ['smooth', 'auto', 'smooth']);
});

test('section jump links stay static, resolve to sections and use native hash navigation', () => {
  const links = [...home.matchAll(/<a\b[^>]*class="secnav__link[^\"]*"[^>]*>/g)].map(([tag]) => tag);
  const targets = links.map((tag) => /href="#([^\"]+)"/.exec(tag)?.[1]);
  assert.deepEqual(targets, ['ip-hero', 'scene-fit', 'score-factors', 'subnet-reputation', 'multi-geo', 'net-conn']);
  for (const [index, tag] of links.entries()) {
    assert.doesNotMatch(tag, /\bis-active\b|aria-current=/, 'static links must not claim a current section');
    assert.ok(home.includes(`id="${targets[index]}"`), `missing section ${targets[index]}`);
  }
  const h = navigation({ reduced: true });
  for (const href of ['#ip-hero', '/tools?group=ip#scene-fit']) {
    assert.equal(h.click(href).defaultPrevented, false, 'same-page hashes belong to the browser');
  }
  assert.deepEqual(h.scrolls, []);
});

// Small source-contract checks; no browser, build output or unrelated test suite required.
function declarations(css, selector) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some((value) => value.trim() === selector)) continue;
    return Object.fromEntries(body.split(';').filter((value) => value.includes(':')).map((value) => {
      const colon = value.indexOf(':');
      return [value.slice(0, colon).trim(), value.slice(colon + 1).trim()];
    }));
  }
  assert.fail(`missing selector ${selector}`);
}

function reducedTransparency(css) {
  const query = /@media\s*\(max-width:\s*760px\)\s*,\s*\(prefers-reduced-transparency:\s*reduce\)\s*\{/;
  const match = query.exec(css);
  assert.ok(match, 'narrow screens OR reduced transparency must disable blur');
  const start = match.index + match[0].length;
  let depth = 1, end = start;
  while (end < css.length && depth) {
    if (css[end] === '{') depth++;
    if (css[end] === '}') depth--;
    end++;
  }
  assert.equal(depth, 0, 'balanced fallback media block');
  return css.slice(start, end - 1);
}

test('narrow/reduced-transparency navbar is opaque and disables both blur properties', () => {
  const fallback = declarations(reducedTransparency(appCss), '.navbar');
  assert.equal(fallback.background, 'var(--bg)');
  assert.equal(fallback['-webkit-backdrop-filter'], 'none');
  assert.equal(fallback['backdrop-filter'], 'none');
  assert.equal(declarations(appCss, '.navbar')['backdrop-filter'], 'blur(14px)', 'desktop styling is unchanged');
});

test('narrow/reduced-transparency CmdK replaces blur with a strong scrim and keeps a solid panel', () => {
  const fallback = declarations(reducedTransparency(cmdkCss), '.cmdk-backdrop');
  assert.equal(fallback.background, 'rgba(0, 0, 0, 0.72)');
  assert.equal(fallback['-webkit-backdrop-filter'], 'none');
  assert.equal(fallback['backdrop-filter'], 'none');
  assert.equal(declarations(cmdkCss, '.cmdk-panel').background, 'var(--surface)');
  assert.equal(declarations(cmdkCss, '.cmdk-backdrop')['backdrop-filter'], 'blur(4px)', 'desktop styling is unchanged');
});

test('reduced-motion CSS still disables native smooth scrolling and animations', () => {
  assert.match(appCss, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*html \{ scroll-behavior: auto !important;/);
  assert.match(appCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition: none !important;\s*animation: none !important;/);
});
