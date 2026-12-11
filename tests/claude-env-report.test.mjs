import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const claude = read('public/assets/js/claude.js');
const probe = read('public/assets/js/probe.js');

class Element {
  attrs = new Map();
  children = [];
  hidden = false;
  disabled = false;
  classList = { add() {}, remove() {} };
  text = '';

  set textContent(text) { this.text = text; this.children = []; }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  appendChild(child) { this.children.push(child); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  setAttribute(key, value) { this.attrs.set(key, value); }
  removeAttribute(key) { this.attrs.delete(key); }
  addEventListener(event, handler) { this[event] = handler; }
  remove() {}
}

function setup({ en = true, purity = 90, rich = false, networkFails = false, countFails = false } = {}) {
  const source = read(en ? 'src/snippets/en/claude.html' : 'src/snippets/claude.html');
  const rows = [...source.matchAll(/data-signal="([^"]+)"\s+data-name="([^"]+)"\s+data-weight="(\d+)"/g)]
    .map(([, id, name, weight]) => {
      const row = new Element();
      row.setAttribute('data-signal', id);
      row.setAttribute('data-name', name);
      row.setAttribute('data-weight', weight);
      const result = new Element();
      row.querySelector = () => result;
      return row;
    });
  const calls = [];
  const fields = new Map();
  const root = new Element();
  root.isConnected = true;
  root.setAttribute('data-visible-ip', '2001:4860:4860::8888');
  root.querySelector = (selector) => {
    assert.ok(source.includes(selector.slice(1, -1)), selector);
    if (!fields.has(selector)) fields.set(selector, new Element());
    return fields.get(selector);
  };
  root.querySelectorAll = () => rows;
  const cell = (name) => root.querySelector('[data-claude-' + name + ']');
  const html = new Element();
  html.lang = en ? 'en' : 'zh-CN';
  const body = new Element();
  const drawings = [];
  const pngs = [];
  const history = [];
  const document = {
    getElementById: () => root,
    querySelector: () => new Element(),
    createElementNS: () => new Element(),
    createElement(tag) {
      if (tag === 'a') {
        const link = new Element();
        link.click = () => pngs.push(link);
        return link;
      }
      if (tag !== 'canvas') return new Element();
      return {
        getContext() {
          return {
            measureText: () => ({ width: 100 }),
            beginPath() {},
            roundRect: (...args) => drawings.push(['radius', args[4]]),
            fill() {}, stroke() {},
            fillRect(x, y, w, h) {
              if (x === 0 && y === 0) drawings.push(['background', this.fillStyle, w, h]);
            },
            fillText: (text) => drawings.push(['text', text]),
          };
        },
        toBlob: (fn, type) => fn(new Blob(['canvas mock'], { type })),
      };
    },
    documentElement: html, body,
    fonts: { load: async () => {} },
    addEventListener() {},
  };
  const palette = { light: '#f4f1ea', dark: '#0c0d10', liquidglass: '#f3f5f8', pixel: '#f6f1e3' };
  const window = {
    T: (zh, english) => en ? english : zh,
    JudgeHistory: { mount: () => ({ add: (entry) => history.push(entry) }) },
    setTimeout: (fn, ms) => setTimeout(fn, ms >= 1000 ? ms : 0),
    clearTimeout, AbortController, Intl,
    getComputedStyle: () => ({
      getPropertyValue: (name) => name === '--bg' ? palette[html.getAttribute('data-theme')] : '#161616',
    }),
    async fetch(url, options) {
      calls.push({ url, options });
      if (url.startsWith('/api/ipinfo?')) {
        if (networkFails) return new Response(null, { status: 502 });
        return Response.json({ ok: true, info: { score: purity, lookupStatus: 'complete' } });
      }
      assert.equal(url, '/api/env-check/count');
      if (options.method === 'POST') return new Response(null, { status: countFails ? 429 : 204 });
      if (countFails) return Response.json({ ok: false }, { status: 503 });
      return Response.json({ ok: true, total: 9, regions: [{ country: 'JP', count: 6 }, { country: 'US', count: 3 }] });
    },
  };
  const navigator = { languages: rich ? ['zh-CN', 'en-US'] : ['en-US'], userAgent: rich ? 'MicroMessenger HarmonyOS' : '' };
  const intl = {
    DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: rich ? 'Asia/Shanghai' : 'UTC', locale: rich ? 'zh-CN' : 'en-US' }) }),
    NumberFormat: Intl.NumberFormat,
    DisplayNames: Intl.DisplayNames,
  };
  class TestDate extends Date { getTimezoneOffset() { return 0; } }
  const context = vm.createContext({ window, document, navigator, AbortController, Intl: intl, Date: TestDate, URL });
  vm.runInContext(probe, context);
  vm.runInContext(claude, context);

  async function waitFor(done) {
    const deadline = Date.now() + 2000;
    while (!done() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(done(), 'check or download did not finish');
  }

  async function run() {
    const previous = calls.filter(({ options }) => options.method === 'POST').length;
    cell('run').click();
    cell('run').click();
    await waitFor(() => !cell('run').disabled && calls.filter(({ options }) => options.method === 'POST').length > previous);
  }

  return { calls, cell, html, history, drawings, pngs, run, waitFor };
}

test('combined assessment inverts IP purity, rounds the equal-weight mean and respects both band boundaries', async () => {
  for (const [purity, band] of [[42, 'Low risk'], [40, 'Medium risk'], [0, 'Medium risk'], [100, 'Low risk']]) {
    const h = setup({ purity });
    await h.run();
    assert.equal(h.cell('score').textContent, '1/100');
    assert.equal(h.cell('network').textContent, (100 - purity) + '/100');
    assert.equal(h.cell('band').textContent, band);
  }
  const high = setup({ purity: 0, rich: true });
  await high.run();
  assert.equal(high.cell('score').textContent, '61/100');
  assert.equal(high.cell('band').textContent, 'High risk');
});

test('failed lookups preserve the environment, checklist and summary while regional counters fail independently', async () => {
  const h = setup({ en: false, rich: true, networkFails: true, countFails: true });
  await h.run();
  assert.equal(h.cell('score').textContent, '61/100');
  assert.match(h.cell('network').textContent, /暂不可用/);
  assert.equal(h.cell('band').textContent, '暂缺网络分');
  assert.equal(h.cell('share').hidden, false);
  assert.match(h.cell('count').textContent, /暂不可用/);
  assert.match(h.cell('copy').getAttribute('data-copy'), /judgeip\.com/);
  assert.deepEqual(h.cell('guidance-list').children.map((item) => item.children[0].textContent), [
    '系统时区 +24', '浏览器语言 +18', '国产浏览器 / WebView +8', '国产品牌设备 +6', 'Intl 区域设置 +4', 'Emoji 渲染风格 +1',
  ]);
});

test('the report counts each completed run once, sends no report payload and downloads a local PNG in each theme', async () => {
  const h = setup({ rich: true });
  await h.run();
  assert.equal(h.cell('count').textContent, 'Checks today: 9');
  assert.deepEqual(h.cell('region-list').children.map((entry) => entry.textContent), ['Japan · 6', 'United States · 3']);
  const summary = h.cell('copy').getAttribute('data-copy');
  assert.match(summary, /System time zone \+24, Browser languages? \+18, Chinese browser \/ WebView \+8/);
  assert.doesNotMatch(summary, /Asia\/Shanghai|zh-CN|2001:4860/);
  for (const [theme, bg, radius] of [['light', '#f4f1ea', 8], ['dark', '#0c0d10', 8], ['liquidglass', '#f3f5f8', 22], ['pixel', '#f6f1e3', 0]]) {
    const expected = h.pngs.length + 1;
    h.drawings.length = 0;
    h.html.setAttribute('data-theme', theme);
    h.cell('download').click();
    await h.waitFor(() => h.pngs.length === expected);
    assert.deepEqual(h.drawings[0], ['background', bg, 640, 420]);
    assert.deepEqual(h.drawings[1], ['radius', radius]);
    assert.ok(h.drawings.some((line) => line[1] === 'judgeip.com'));
    assert.equal(h.pngs.at(-1).download, 'judgeip-claude-environment.png');
    assert.match(h.pngs.at(-1).href, /^blob:/);
  }
  assert.equal(h.calls.filter(({ options }) => options.method === 'POST').length, 1);
  await h.run();
  assert.equal(h.history.length, 2);
  assert.equal(h.calls.filter(({ url }) => url === '/api/ipinfo?ip=2001%3A4860%3A4860%3A%3A8888').length, 2);
  const posts = h.calls.filter(({ options }) => options.method === 'POST');
  assert.equal(posts.length, 2);
  for (const { url, options } of posts) {
    assert.equal(url, '/api/env-check/count');
    assert.equal(options.body, undefined);
  }
});

test('both locale pages have the 10 original weights, attribution and reciprocal related links', () => {
  for (const prefix of ['', 'en/']) {
    const page = read('src/snippets/' + prefix + 'claude.html');
    assert.deepEqual([...page.matchAll(/data-weight="(\d+)"/g)].map(([, weight]) => Number(weight)), [24, 18, 14, 10, 10, 8, 6, 4, 3, 3]);
    assert.match(page, /FuckClaude/);
    for (const tool of ['gpt', 'gemini', 'ai']) {
      assert.ok(page.includes('href="/' + prefix + tool + '"'));
      assert.ok(read('src/snippets/' + prefix + tool + '.html').includes('href="/' + prefix + 'claude"'));
    }
  }
});
