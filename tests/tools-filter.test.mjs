import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/assets/js/tools-filter.js', import.meta.url), 'utf8');
const snippets = Object.fromEntries(await Promise.all(['zh', 'en'].map(async lang => [lang,
  await readFile(new URL(`../src/snippets/${lang === 'en' ? 'en/' : ''}tools.html`, import.meta.url), 'utf8')])));

class Element {
  constructor(attrs = {}, text = '') {
    this.attrs = { ...attrs }; this.textContent = text; this.hidden = 'hidden' in attrs;
    this.listeners = new Map(); this.children = []; this.value = ''; this.focused = false;
  }
  get id() { return this.attrs.id; }
  getAttribute(name) { return this.attrs[name] ?? null; }
  setAttribute(name, value) { this.attrs[name] = value; }
  removeAttribute(name) { delete this.attrs[name]; }
  hasAttribute(name) { return name === 'hidden' ? this.hidden : name in this.attrs; }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  dispatch(type, target = this) { for (const fn of [...(this.listeners.get(type) || [])]) fn({ target }); }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  closest(selector) { return selector.split(',').some(part => this.hasAttribute(part.trim().slice(1, -1))) ? this : this.parent?.closest(selector); }
  querySelectorAll(selector) {
    const matches = node => selector === '.group' ? node.attrs.class === 'group'
      : selector.startsWith('.toollist__item') ? node.attrs.class === 'toollist__item' && (!selector.includes(':not') || !node.hidden)
      : node.hasAttribute(selector.slice(1, -1));
    return this.children.flatMap(child => [...(matches(child) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  focus() { this.focused = true; }
}
function append(parent, child) { parent.children.push(child); child.parent = parent; return child; }
function mount(lang) {
  const html = snippets[lang];
  const document = new Element(); document.documentElement = { lang: lang === 'en' ? 'en-US' : 'zh-CN' };
  const filter = append(document, new Element({ 'data-tools-filter': '', hidden: '' }));
  for (const attribute of ['query', 'count', 'empty', 'reset']) append(filter, new Element({ [`data-tools-${attribute}`]: '', ...(['empty', 'reset'].includes(attribute) ? { hidden: '' } : {}) }));
  for (const [, category] of html.matchAll(/data-tools-category="([^"]+)"/g)) append(filter, new Element({ 'data-tools-category': category }));
  const list = append(document, new Element({ 'data-tools-list': '' }));
  for (const [, id, body] of html.matchAll(/<section class="group" id="([^"]+)">([\s\S]*?)<\/section>/g)) {
    const group = append(list, new Element({ class: 'group', id }));
    for (const [, href, bodyText] of body.matchAll(/<a class="toollist__item" href="([^"]+)">([\s\S]*?)<\/a>/g)) {
      append(group, new Element({ class: 'toollist__item', href }, bodyText.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&')));
    }
  }
  const context = vm.createContext({ document });
  const run = () => vm.runInContext(source, context);
  const input = filter.querySelector('[data-tools-query]');
  const items = list.querySelectorAll('.toollist__item');
  const visible = () => items.filter(item => !item.hidden);
  const query = value => { input.value = value; input.dispatch('input'); };
  const click = category => filter.dispatch('click', filter.querySelector(`[data-tools-${category === 'reset' ? 'reset' : 'category'}]`) && (category === 'reset' ? filter.querySelector('[data-tools-reset]') : filter.querySelectorAll('[data-tools-category]').find(button => button.getAttribute('data-tools-category') === category)));
  run();
  return { document, filter, list, input, items, visible, query, click, run };
}

for (const lang of ['zh', 'en']) {
  test(`${lang}: directory initializes with localized counts and matching category IDs`, () => {
    const m = mount(lang);
    assert.equal(m.items.length, 36);
    assert.equal(m.visible().length, 36);
    assert.equal(m.filter.hidden, false);
    assert.equal(m.filter.querySelector('[data-tools-count]').textContent, lang === 'en' ? '36 tools' : '36 个工具');
    assert.deepEqual(m.list.children.map(group => group.id), ['ip', 'net', 'leak', 'ai', 'docs']);
    assert.ok(m.items.every(item => lang === 'en' ? item.getAttribute('href').startsWith('/en') : !item.getAttribute('href').startsWith('/en')));
  });
  test(`${lang}: keywords intersect categories, empty state and clear restore directory`, () => {
    const m = mount(lang);
    m.query('  wEbRtC  ');
    assert.ok(m.visible().length > 1);
    m.click('leak');
    assert.equal(m.visible().length, 1);
    assert.match(m.visible()[0].textContent, /WebRTC/);
    assert.deepEqual(m.list.children.filter(group => !group.hidden).map(group => group.id), ['leak']);
    assert.equal(m.filter.querySelectorAll('[data-tools-category]').find(button => button.getAttribute('data-tools-category') === 'leak').getAttribute('aria-pressed'), 'true');
    m.query('no-such-tool-987654');
    assert.equal(m.visible().length, 0);
    assert.ok(m.list.children.every(group => group.hidden));
    assert.equal(m.filter.querySelector('[data-tools-empty]').hidden, false);
    assert.equal(m.filter.querySelector('[data-tools-reset]').hidden, false);
    m.click('reset');
    assert.equal(m.input.value, ''); assert.equal(m.input.focused, true);
    assert.equal(m.visible().length, m.items.length);
    assert.equal(m.filter.querySelector('[data-tools-empty]').hidden, true);
    assert.equal(m.filter.querySelector('[data-tools-reset]').hidden, true);
    m.query('   ');
    assert.equal(m.visible().length, m.items.length);
  });
}

test('duplicate initialization is inert; departure removes listeners and allows remount', () => {
  const m = mount('en');
  m.click('net'); m.query('global ping');
  m.run();
  assert.equal(m.input.listeners.get('input').size, 1);
  assert.equal(m.filter.listeners.get('click').size, 1);
  assert.equal(m.document.listeners.get('judgeip:before-swap').size, 1);
  assert.equal(m.visible().length, 1);
  m.document.dispatch('judgeip:before-swap');
  assert.equal(m.input.listeners.get('input').size, 0);
  assert.equal(m.filter.listeners.get('click').size, 0);
  assert.equal(m.document.listeners.get('judgeip:before-swap').size, 0);
  m.query('nonexistent');
  assert.equal(m.visible().length, 1);
  m.run();
  assert.equal(m.visible().length, 0);
  assert.equal(m.input.listeners.get('input').size, 1);
  m.click('reset');
  assert.equal(m.visible().length, 36);
});

test('missing directory markup is a safe no-op', () => {
  assert.doesNotThrow(() => vm.runInNewContext(source, { document: new Element() }));
});

test('tools page loads bilingual snippets and filter script', async () => {
  const page = await readFile(new URL('../src/pages/tools.astro', import.meta.url), 'utf8');
  assert.match(page, /snippets\/tools\.html\?raw/);
  assert.match(page, /snippets\/en\/tools\.html\?raw/);
  assert.match(page, /extraJs=\{\['\/assets\/js\/tools-filter\.js'\]\}/);
});
