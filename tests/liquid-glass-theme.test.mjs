import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { generate, parse, walk } from 'css-tree';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const has = (file) => existsSync(new URL(`../${file}`, import.meta.url));

const bootJs = read('public/assets/js/boot.js');
const appJs = read('public/assets/js/app.js');
const spaJs = read('public/assets/js/spa.js');
const layout = read('src/layouts/IpcxLayout.astro');
const lgCss = read('public/assets/css/liquid-glass.css');
const pixelCss = read('public/assets/css/pixel.css');
const astroConfig = read('astro.config.mjs');
const runtimeTs = read('src/lib/liquid-glass/runtime.ts');

function themeMetaAttributes() {
  return ['color-scheme', 'theme-color'].map((name) => {
    const tag = layout.match(new RegExp(`<meta name="${name}"[^>]*>`))?.[0];
    assert.ok(tag, `missing ${name} meta tag`);
    return Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, attr, value]) => [attr, value]));
  });
}

test('verbatim LiquidGlass WebGL2 engine and DOM adapters are installed', () => {
  for (const file of [
    'src/lib/liquid-glass/engine.ts',
    'src/lib/liquid-glass/dom-snapshot.ts',
    'src/lib/liquid-glass/glass-gather.ts',
    'src/lib/liquid-glass/glass-wave-model.ts',
    'src/lib/liquid-glass/glass-wave-renderer.ts',
    'src/lib/liquid-glass/glass-sweep.ts',
    'src/lib/liquid-glass/dom-layer.ts',
    'src/lib/liquid-glass/dom-lens.ts',
    'src/lib/liquid-glass/runtime.ts',
  ]) {
    assert.equal(has(file), true, `${file} must exist`);
  }
  assert.match(runtimeTs, /enableLiquidGlass/);
  assert.match(runtimeTs, /disableLiquidGlass/);
  assert.match(runtimeTs, /sweepPage/);
  assert.match(runtimeTs, /mountGlassLayer/);
  assert.match(runtimeTs, /mountGlassLens/);
});

test('boot.js defaults to liquidglass and applies saved light/dark/pixel themes on first paint', () => {
  const runBoot = (stored) => {
    const attrs = { lang: 'zh-CN' };
    const metas = themeMetaAttributes();
    const makeEl = (attributes) => ({
      classList: { add() {} },
      getAttribute: (key) => attributes[key] ?? null,
      setAttribute: (key, value) => { attributes[key] = value; },
    });
    const root = makeEl(attrs);
    const window = {
      localStorage: { getItem: (k) => (k === 'judgeip-theme' ? stored : null) },
    };
    const document = {
      documentElement: root,
      querySelectorAll: (selector) => {
        const key = selector.match(/^meta\[(data-[\w-]+)\]$/)?.[1];
        return metas.filter((meta) => Object.hasOwn(meta, key)).map(makeEl);
      },
      addEventListener() {},
    };
    vm.runInNewContext(bootJs, { window, document });
    return { theme: attrs['data-theme'], colorScheme: metas[0].content, themeColor: metas[1].content };
  };

  assert.deepEqual(runBoot(null), { theme: 'liquidglass', colorScheme: 'only light', themeColor: '#f3f5f8' });
  assert.deepEqual(runBoot('light'), { theme: 'light', colorScheme: 'only light', themeColor: '#f4f1ea' });
  assert.deepEqual(runBoot('dark'), { theme: 'dark', colorScheme: 'dark', themeColor: '#0c0d10' });
  assert.deepEqual(runBoot('pixel'), { theme: 'pixel', colorScheme: 'only light', themeColor: '#f6f1e3' });
});

test('IpcxLayout exposes the four-way theme switcher, scoped pixel stylesheet, and lazy theme runtimes', () => {
  assert.match(layout, /data-theme="liquidglass"/);
  assert.match(layout, /\/assets\/css\/liquid-glass\.css/);
  assert.match(layout, /\/assets\/css\/pixel\.css/);
  const [colorScheme, themeColor] = themeMetaAttributes();
  assert.equal(colorScheme['data-pixel'], 'only light');
  assert.equal(themeColor['data-pixel'], '#f6f1e3');
  assert.match(layout, /data-theme-switcher/);
  assert.deepEqual([...layout.matchAll(/data-theme-opt="([^"]+)"/g)].map(([, theme]) => theme),
    ['liquidglass', 'light', 'dark', 'pixel']);
  assert.match(layout, /t\('像素主题', 'Pixel theme'\)/);
  assert.match(layout, /import\('\.\.\/lib\/liquid-glass\/runtime'\)/);
  assert.match(layout, /judgeip:theme-change/);
  assert.match(layout, /if \(isGlass\(\)\) mod\.enableLiquidGlass/);
  assert.match(layout, /lgModule\?\.disableLiquidGlass\(\)/);
  assert.match(runtimeTs, /sweepController\?\.abort\(\)/);
});

test('app.js supports four themes and cycles light, dark, liquidglass, then pixel', () => {
  const themes = ['light', 'dark', 'liquidglass', 'pixel'];
  const makeElement = (attrs) => ({
    getAttribute: (key) => attrs[key] ?? null,
    setAttribute: (key, value) => { attrs[key] = value; },
    classList: { add() {}, remove() {}, toggle() {} },
  });
  const root = makeElement({ 'data-theme': 'light' });
  const options = themes.map((theme) => makeElement({ 'data-theme-opt': theme }));
  const [colorScheme, themeColor] = themeMetaAttributes().map(makeElement);
  const toggle = makeElement({ 'data-theme-toggle': '' });
  const click = (element, selector) => documentEvents.click({ target: { closest: (value) => value === selector ? element : null } });
  const documentEvents = {};
  const windowEvents = {};
  const changes = [];
  const storage = new Map();
  const document = {
    documentElement: root,
    querySelector: () => toggle,
    querySelectorAll: (selector) => {
      if (selector === '[data-theme-opt]') return options;
      const key = selector.match(/^meta\[(data-[\w-]+)\]$/)?.[1];
      return [colorScheme, themeColor].filter((meta) => meta.getAttribute(key) !== null);
    },
    addEventListener: (name, fn) => { documentEvents[name] = fn; },
  };
  const window = {
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    setTimeout: () => {},
    addEventListener: (name, fn) => { windowEvents[name] = fn; },
    dispatchEvent: (event) => changes.push(event),
  };
  class CustomEvent {
    constructor(type, { detail }) {
      this.type = type;
      this.detail = detail;
    }
  }
  const start = appJs.indexOf('  (function () {\n    var THEME_KEY');
  const end = appJs.indexOf('  })();', start) + '  })();'.length;
  vm.runInNewContext(appJs.slice(start, end), { document, window, CustomEvent, T: (_, en) => en });

  for (const [theme, nextLabel] of [
    ['dark', 'Switch to Liquid Glass'],
    ['liquidglass', 'Switch to the Pixel theme'],
    ['pixel', 'Switch to light mode'],
    ['light', 'Switch to dark mode'],
  ]) {
    click(toggle, '[data-theme-toggle]');
    assert.equal(root.getAttribute('data-theme'), theme);
    assert.equal(storage.get('judgeip-theme'), theme);
    assert.equal(toggle.getAttribute('aria-label'), nextLabel);
    assert.equal(toggle.getAttribute('title'), nextLabel);
  }
  click(options[1], '[data-theme-opt]');
  assert.equal(colorScheme.getAttribute('content'), 'dark');
  click(options[3], '[data-theme-opt]');
  assert.equal(root.getAttribute('data-theme'), 'pixel');
  assert.equal(storage.get('judgeip-theme'), 'pixel');
  assert.equal(options[3].getAttribute('aria-checked'), 'true');
  assert.equal(options[1].getAttribute('aria-checked'), 'false');
  assert.equal(colorScheme.getAttribute('content'), 'only light');
  assert.equal(themeColor.getAttribute('content'), '#f6f1e3');
  assert.equal(toggle.getAttribute('aria-label'), 'Switch to light mode');
  assert.equal(changes.at(-1).type, 'judgeip:theme-change');
  assert.equal(changes.at(-1).detail.theme, 'pixel');
  assert.equal(changes.at(-1).detail.prev, 'dark');
  options[3].setAttribute('aria-checked', 'false');
  documentEvents['judgeip:after-swap']();
  assert.equal(root.getAttribute('data-theme'), 'pixel');
  assert.equal(options[3].getAttribute('aria-checked'), 'true');
  storage.set('judgeip-theme', 'dark');
  windowEvents.storage({ key: 'judgeip-theme' });
  assert.equal(root.getAttribute('data-theme'), 'dark');
  storage.set('judgeip-theme', 'pixel');
  windowEvents.pageshow({ persisted: true });
  assert.equal(root.getAttribute('data-theme'), 'pixel');
});

test('pixel.css defines a colorful hard-edge theme without unscoped style rules', () => {
  assert.match(pixelCss, /--bg:\s*#f6f1e3/);
  assert.match(pixelCss, /border-radius:\s*0\s*!important/);
  assert.match(pixelCss, /box-shadow:\s*4px 4px 0/);
  assert.match(pixelCss, /min-width:\s*40px/);
  walk(parse(pixelCss), {
    visit: 'Rule',
    enter(rule) {
      for (const node of rule.prelude.children) {
        const selector = generate(node);
        assert.ok(selector.startsWith(':root[data-theme="pixel"]'), `unscoped pixel selector: ${selector}`);
      }
    },
  });
});

test('Pixel font faces use bundled WOFF2 files with both OFL licenses', () => {
  const sources = [];
  walk(parse(pixelCss), {
    visit: 'Url',
    enter(node) { sources.push(node.value); },
  });
  assert.deepEqual(sources.sort(), [
    '/assets/fonts/pixelify-sans-variable.woff2',
    '/assets/fonts/silkscreen-400.woff2',
    '/assets/fonts/silkscreen-700.woff2',
  ]);
  for (const source of sources) {
    const font = readFileSync(new URL(`../public${source}`, import.meta.url));
    assert.equal(font.toString('ascii', 0, 4), 'wOF2', source);
    assert.equal(font.readUInt32BE(8), font.length, source);
  }
  for (const family of ['pixelify-sans', 'silkscreen']) {
    assert.match(read(`public/assets/fonts/OFL-${family}.txt`), /SIL OPEN FONT LICENSE Version 1\.1/);
  }
});

test('spa.js skips Astro ES module scripts during soft navigation and syncs active nav cleanly', () => {
  assert.match(spaJs, /tag\.getAttribute\('type'\) === 'module'/);
  assert.match(spaJs, /\/_astro\//);
  assert.match(spaJs, /header\[data-navbar\] a\.nav__item\[href="/);
  assert.match(spaJs, /removeAttribute\('aria-current'\)/);
});

test('liquid-glass.css stays strictly scoped to data-theme="liquidglass" and protects hero overflow', () => {
  assert.match(lgCss, /\[data-theme="liquidglass"\]/);
  assert.match(lgCss, /\.lg-ambient/);
  assert.match(lgCss, /\.theme-switcher/);
  assert.match(lgCss, /\.tools-filter__categories/);
  assert.match(lgCss, /\.cmdk-panel/);
  assert.match(lgCss, /\.jip-tooltip/);
  assert.match(lgCss, /\.rows:not\(\.rows--flush\)/);
  assert.match(lgCss, /\.tablewrap:not\(\.tablewrap--flush\)/);
  assert.match(lgCss, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(runtimeTs, /'\.group'/);
  assert.match(runtimeTs, /\.tools-filter__categories/);
  assert.match(runtimeTs, /\.guides-tabs/);
  assert.match(runtimeTs, /\.asndir__tabs/);
  assert.doesNotMatch(read('src/lib/liquid-glass/dom-layer.ts'), /insertBefore\(canvas/);
  assert.doesNotMatch(read('src/lib/liquid-glass/dom-lens.ts'), /insertBefore\(canvas/);
  // Performance guards: never re-introduce scroll-jank patterns
  assert.doesNotMatch(lgCss, /background-attachment\s*:\s*fixed/i, 'fixed body background breaks fast scrolling');
  assert.doesNotMatch(lgCss, /(?<!backdrop-)filter\s*:\s*blur\(/i, 'huge blurred animated orbs invalidate backdrop caches every frame');
  assert.match(read('src/lib/liquid-glass/dom-layer.ts'), /scrollSettleTimer/, 'scroll repaints must wait for scroll idle');
  // Mobile navbar & drawer guards: navbar must stay sticky above .wrap so hamburger menu is never covered
  assert.match(lgCss, /\[data-theme="liquidglass"\]\s+\.navbar\s*\{[^}]*position:\s*sticky;[^}]*z-index:\s*40;/s);
  assert.match(lgCss, /:root\[data-theme="liquidglass"\]\.has-js\s+\.navbar__toggle/);
  assert.match(lgCss, /:root\[data-theme="liquidglass"\]\.has-js\s+\.cmdk-trigger/);
  assert.match(read('src/lib/liquid-glass/dom-lens.ts'), /root\.scrollLeft/);
  assert.doesNotMatch(
    lgCss,
    /\.hero-box[^{]*\{[^}]*overflow\s*:\s*hidden/i,
    '.hero-box must never clip popovers with overflow: hidden',
  );
  assert.match(lgCss, /--accent:\s*#10b981/);
  assert.match(lgCss, /--accent-action:\s*#059669/);
  assert.match(lgCss, /\[data-theme="liquidglass"\]\s+\.hero-box__top\s*\{[^}]*color:\s*var\(--text\)/s);
  assert.match(runtimeTs, /#047857.*#10B981/);
  // Every non-comment rule selector block should scope under [data-theme="liquidglass"] or @keyframes
  const stripped = lgCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes\s+[\w-]+\s*\{[\s\S]*?\}\s*\}/g, '');
  assert.doesNotMatch(stripped, /^\s*body\s*\{/m, 'unscoped body rule must not leak into light/dark modes');
});

test('astro.config.mjs hashes liquid-glass.css and boot.js in asset version', () => {
  assert.match(astroConfig, /public\/assets\/css\/liquid-glass\.css/);
  assert.match(astroConfig, /public\/assets\/css\/pixel\.css/);
  assert.match(astroConfig, /public\/assets\/js\/boot\.js/);
});
