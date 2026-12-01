import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

function harness(file, { observer = false } = {}) {
  const listeners = new Map(), timers = new Map(), assets = [], nodes = new Map();
  let id = 0;
  function node() {
    const attrs = new Map();
    return {
      isConnected: true, hidden: true, disabled: false, textContent: '',
      classList: { toggle() {} },
      setAttribute(k, v) { attrs.set(k, v); }, getAttribute(k) { return attrs.get(k); },
      removeAttribute(k) { attrs.delete(k); },
      querySelector(k) { if (!nodes.has(k)) nodes.set(k, node()); return nodes.get(k); },
      appendChild(el) { assets.push(el); }, remove() { this.isConnected = false; },
      addEventListener(k, fn) { this[k] = fn; }, removeEventListener(k) { delete this[k]; },
    };
  }
  const root = node(), body = node();
  const document = {
    body, head: node(), documentElement: { lang: 'en' },
    querySelector(k) { return k.startsWith('script') ? null : root; },
    querySelectorAll() { return []; }, createElement: node,
    addEventListener(k, fn) { if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k).add(fn); },
    removeEventListener(k, fn) { listeners.get(k)?.delete(fn); },
  };
  const window = { setTimeout(fn) { timers.set(++id, fn); return id; }, clearTimeout(k) { timers.delete(k); } };
  let intersection;
  class IO { constructor(fn) { intersection = fn; } observe() {} disconnect() {} }
  if (observer) window.IntersectionObserver = IO;
  const context = vm.createContext({ window, document, navigator: {}, IntersectionObserver: IO,
    fetch: (...args) => context.fetcher(...args), console });
  const source = readFileSync(new URL(`../public/assets/js/${file}`, import.meta.url), 'utf8');
  const run = () => vm.runInContext(source, context);
  const emit = (name, event = {}) => { for (const fn of [...(listeners.get(name) || [])]) fn(event); };
  const tick = () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(fn => fn()); };
  return { run, emit, tick, assets, root, nodes, context, window, timers,
    intersect: () => intersection([{ isIntersecting: true }]) };
}
const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
const snapshot = { total: 1, okCount: 1, badCount: 0, maintCount: 0, mutedCount: 0, badItems: [], checkedAt: '2026-12-01T00:00:00Z' };

test('exit latency cancels fallback and observer callbacks on navigation', () => {
  for (const observer of [false, true]) {
    const h = harness('exitlat-lazy.js', { observer }); h.run();
    h.emit('judgeip:before-swap'); h.tick(); if (observer) h.intersect();
    assert.equal(h.assets.length, 0);
    assert.equal(h.root.getAttribute('data-exitlat-lazy'), undefined);
  }
});
test('exit latency deduplicates initialization, retries errors once and cancels pending scripts', () => {
  const h = harness('exitlat-lazy.js', { observer: true }); h.run(); h.run(); h.intersect();
  assert.equal(h.assets.length, 1);
  h.assets[0].onerror(); h.tick(); assert.equal(h.assets.length, 2);
  h.assets[1].onerror(); h.tick(); assert.equal(h.assets.length, 2);
  h.emit('judgeip:before-swap'); assert.equal(h.timers.size, 0);
});
test('home status body timeout is retryable and preserves a successful snapshot', async () => {
  const h = harness('home-status.js');
  h.context.fetcher = async () => ({ ok: true, json: () => new Promise(() => {}) });
  h.run(); await flush(); h.tick(); await flush();
  const refresh = h.nodes.get('[data-status-refresh]'); assert.equal(refresh.disabled, false);
  assert.equal(h.nodes.get('[data-status-error]').hidden, false);
  h.context.fetcher = async () => ({ ok: true, json: async () => snapshot });
  refresh.click(); await flush(); assert.equal(h.nodes.get('[data-status-error]').hidden, true);
  const previous = h.nodes.get('[data-status-summary]').textContent;
  h.context.fetcher = async () => ({ ok: true, json: async () => ({ ...snapshot, badItems: [null] }) });
  refresh.click(); await flush();
  assert.equal(h.nodes.get('[data-status-summary]').textContent, previous);
  assert.match(h.nodes.get('[data-status-error]').textContent, /previous snapshot/);
});
test('home status cancels outstanding work and can initialize the same retained root again', async () => {
  const h = harness('home-status.js'); let finish;
  h.context.fetcher = () => new Promise(resolve => { finish = resolve; });
  h.run(); await flush(); h.emit('judgeip:before-swap');
  finish({ ok: true, json: async () => snapshot }); await flush();
  assert.equal(h.nodes.get('[data-status-count]').textContent, '');
  assert.equal(h.root.getAttribute('aria-busy'), 'false');
  h.context.fetcher = async () => ({ ok: true, json: async () => snapshot });
  h.run(); await flush(); assert.equal(h.nodes.get('[data-status-count]').textContent, '1');
});
test('quick search retries failed assets and does not open after navigation', async () => {
  const h = harness('cmdk-lazy.js'); h.run();
  const click = () => h.emit('click', { target: { closest: () => ({}) }, preventDefault() {}, stopImmediatePropagation() {} });
  click(); h.assets[1].onerror(); await flush(); // first asset is the live region
  click(); h.assets[2].onload(); await flush();
  let opens = 0; h.window.JudgeCmdk = { open() { opens++; } };
  h.emit('judgeip:before-swap'); h.assets[3].onload(); await flush();
  assert.equal(opens, 0);
});
