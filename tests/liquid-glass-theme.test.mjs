import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const has = (file) => existsSync(new URL(`../${file}`, import.meta.url));

const bootJs = read('public/assets/js/boot.js');
const appJs = read('public/assets/js/app.js');
const spaJs = read('public/assets/js/spa.js');
const layout = read('src/layouts/IpcxLayout.astro');
const lgCss = read('public/assets/css/liquid-glass.css');
const astroConfig = read('astro.config.mjs');
const runtimeTs = read('src/lib/liquid-glass/runtime.ts');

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

test('boot.js defaults to liquidglass when no theme is stored and respects saved light/dark themes', () => {
  const runBoot = (stored) => {
    const attrs = new Map([['lang', 'zh-CN']]);
    const metas = [
      { attrs: new Map([['data-light', 'only light'], ['data-dark', 'dark'], ['data-liquidglass', 'only light'], ['content', 'only light']]) },
      { attrs: new Map([['data-light', '#f4f1ea'], ['data-dark', '#0c0d10'], ['data-liquidglass', '#f3f5f8'], ['content', '#f3f5f8']]) },
    ];
    const makeEl = (map) => ({
      classList: { add() {} },
      getAttribute: (k) => map.get(k) ?? null,
      setAttribute: (k, v) => { map.set(k, v); },
    });
    const root = makeEl(attrs);
    const metaEls = metas.map((m) => makeEl(m.attrs));
    const window = {
      localStorage: { getItem: (k) => (k === 'judgeip-theme' ? stored : null) },
      matchMedia: () => ({ matches: true }),
      location: { href: 'https://judgeip.com/' },
    };
    const document = {
      documentElement: root,
      querySelectorAll: (sel) => (sel.startsWith('meta[data-') ? metaEls : []),
      addEventListener() {},
    };
    vm.runInNewContext(bootJs, { window, document });
    return { theme: attrs.get('data-theme'), colorScheme: metas[0].attrs.get('content'), themeColor: metas[1].attrs.get('content') };
  };

  assert.deepEqual(runBoot(null), { theme: 'liquidglass', colorScheme: 'only light', themeColor: '#f3f5f8' });
  assert.deepEqual(runBoot('light'), { theme: 'light', colorScheme: 'only light', themeColor: '#f4f1ea' });
  assert.deepEqual(runBoot('dark'), { theme: 'dark', colorScheme: 'dark', themeColor: '#0c0d10' });
});

test('IpcxLayout exposes 3-way theme switcher defaulting to liquidglass, liquid-glass.css, and lazy module loader', () => {
  assert.match(layout, /data-theme="liquidglass"/);
  assert.match(layout, /\/assets\/css\/liquid-glass\.css/);
  assert.match(layout, /content="#f3f5f8" data-light="#f4f1ea" data-dark="#0c0d10" data-liquidglass="#f3f5f8"/);
  assert.match(layout, /data-theme-switcher/);
  assert.match(layout, /data-theme-opt="light"/);
  assert.match(layout, /data-theme-opt="dark"/);
  assert.match(layout, /data-theme-opt="liquidglass"/);
  assert.match(layout, /import\('\.\.\/lib\/liquid-glass\/runtime'\)/);
  assert.match(layout, /judgeip:theme-change/);
});

test('app.js supports 3-way theme options and dispatches judgeip:theme-change', () => {
  assert.match(appJs, /liquidglass:\s*true/);
  assert.match(appJs, /\[data-theme-opt\]/);
  assert.match(appJs, /judgeip:theme-change/);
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
  assert.match(astroConfig, /public\/assets\/js\/boot\.js/);
});
