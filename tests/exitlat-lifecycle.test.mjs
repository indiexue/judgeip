import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const probeSource = readFileSync(new URL('../public/assets/js/probe.js', import.meta.url), 'utf8');
const exitSource = readFileSync(new URL('../public/assets/js/exitlat.js', import.meta.url), 'utf8');
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

function harness({ controller = true } = {}) {
  const listeners = new Map(), timers = new Map();
  let id = 0;
  function node() {
    const attrs = new Map();
    return {
      isConnected: true, textContent: '', children: [],
      getAttribute(k) { return attrs.get(k); }, setAttribute(k, v) { attrs.set(k, v); },
      removeAttribute(k) { attrs.delete(k); }, appendChild(el) { this.children.push(el); },
    };
  }
  const root = node(), grid = node(), hint = node();
  root.querySelector = k => k === '[data-exitlat-grid]' ? grid : hint;
  const document = {
    querySelector: () => root, createElement: node,
    addEventListener(k, fn) { if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k).add(fn); },
    removeEventListener(k, fn) { listeners.get(k)?.delete(fn); },
  };
  const window = {
    setTimeout(fn) { timers.set(++id, fn); return id; }, clearTimeout(k) { timers.delete(k); },
    fetch: () => new Promise(() => {}),
  };
  if (controller) window.AbortController = AbortController;
  const context = vm.createContext({ window, document, AbortController });
  vm.runInContext(probeSource, context);
  return {
    window, root, grid, hint, timers, P: window.IpcxProbe,
    run: () => vm.runInContext(exitSource, context),
    leave: () => { for (const fn of [...(listeners.get('judgeip:before-swap') || [])]) fn(); },
    tick: () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(fn => fn()); },
  };
}

test('probe cancellation aborts the underlying fetch and settles timing without waiting for its deadline', async () => {
  const h = harness();
  const controller = new AbortController();
  let fetchSignal;
  h.window.fetch = (_url, options) => { fetchSignal = options.signal; return new Promise(() => {}); };
  const result = h.P.timing('https://example.com/', { signal: controller.signal }, 6000);
  await flush();
  assert.notEqual(fetchSignal, controller.signal, 'keep a separate timeout controller');
  controller.abort();
  assert.equal((await result).kind, 'cancelled');
  assert.equal(fetchSignal.aborted, true);
  assert.equal(h.timers.size, 0);
});

test('already cancelled probes do not fetch, including without a local AbortController', async () => {
  for (const controller of [true, false]) {
    const h = harness({ controller });
    const external = new AbortController(); external.abort();
    let calls = 0;
    h.window.fetch = async () => { calls++; return {}; };
    assert.equal((await h.P.timing('https://example.com/', { signal: external.signal })).kind, 'cancelled');
    assert.equal(calls, 0);
    assert.equal(h.timers.size, 0);
  }
});

test('probe success and timeout remove the external abort listener', async () => {
  for (const timeout of [false, true]) {
    const h = harness();
    const callbacks = new Set();
    const signal = { aborted: false, addEventListener: (_k, fn) => callbacks.add(fn), removeEventListener: (_k, fn) => callbacks.delete(fn) };
    let fetchSignal;
    h.window.fetch = (_url, options) => { fetchSignal = options.signal; return timeout ? new Promise(() => {}) : Promise.resolve({}); };
    const result = h.P.timing('https://example.com/', { signal }, 6000);
    await flush();
    if (timeout) h.tick();
    assert.equal((await result).ok, !timeout);
    assert.equal(fetchSignal.aborted, timeout);
    assert.equal(callbacks.size, 0);
    assert.equal(h.timers.size, 0);
  }
});

test('leaving the homepage stops queued rounds and late responses do not update the detached panel', async () => {
  for (const controller of [true, false]) {
    const h = harness({ controller }), pending = [];
    let calls = 0;
    h.P.timing = (_url, options) => { calls++; return new Promise(resolve => pending.push({ resolve, signal: options.signal })); };
    h.run(); h.run(); await flush();
    assert.equal(calls, 3, 'deduplicate initialization and respect the three request lanes');
    h.leave(); h.root.isConnected = false;
    if (controller) assert.ok(pending.every(job => job.signal.aborted));
    pending.forEach(job => job.resolve({ ok: true, ms: 30 }));
    await flush();
    assert.equal(calls, 3, 'do not start the other fifteen probes after leaving');
    assert.equal(h.grid.children.length, 0);
    assert.equal(h.hint.textContent, '');
    assert.equal(h.root.getAttribute('data-exitlat-ready'), undefined);
    h.root.isConnected = true;
    h.run(); await flush();
    assert.equal(calls, 6, 'a retained root can initialize again on return');
    h.leave();
  }
});

test('active homepage probes still finish all rounds and render the six median results', async () => {
  const h = harness(); let calls = 0;
  h.P.timing = async () => { calls++; return { ok: true, ms: 120 }; };
  h.run(); await flush();
  assert.equal(calls, 18);
  assert.equal(h.grid.children.length, 6);
  assert.ok(h.grid.children.every(li => li.children[2].textContent === '120ms'));
  h.leave();
});
