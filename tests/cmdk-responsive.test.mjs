import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse, walk, generate } from 'css-tree';

const css = parse(await readFile(new URL('../public/assets/css/cmdk.css', import.meta.url), 'utf8'));

function declarations(tree, selector, mediaQueries = []) {
  const result = {};
  walk(tree, (node) => {
    if (node.type === 'Atrule' && (node.name !== 'media' || !node.prelude || !mediaQueries.includes(generate(node.prelude)))) return walk.skip;
    if (node.type !== 'Rule' || node.prelude?.type !== 'SelectorList') return;
    if (!node.prelude.children.some((item) => generate(item) === selector)) return;
    node.block.children.forEach((declaration) => {
      if (declaration.type === 'Declaration') result[declaration.property] = generate(declaration.value);
    });
  });
  return result;
}

const narrowMedia = ['(max-width:640px)'];

// Source contracts with explicit media contexts, not a replacement for rendered layout checks.
test('CmdK source contracts do not merge declarations from inactive conditional contexts', () => {
  const fixture = parse(`
    .title { white-space: nowrap; }
    @media (max-width: 640px) { .title { white-space: normal; overflow-wrap: anywhere; } }
    @media (min-width: 641px) { .title { color: red; } }
    @supports (display: grid) { .title { display: grid; } }
  `);
  assert.deepEqual(declarations(fixture, '.title'), { 'white-space': 'nowrap' });
  assert.deepEqual(declarations(fixture, '.title', narrowMedia), { 'white-space': 'normal', 'overflow-wrap': 'anywhere' });
});

test('CmdK source contracts merge all selected media blocks in source order', () => {
  const fixture = parse(`
    .item { gap: 12px; }
    @media (max-width: 640px) { .item { flex-direction: column; gap: 8px; } }
    @media (max-width: 640px) { .item { gap: 6px; } .main { width: 100%; } }
    @media (max-width: 640px) { .meta { max-width: 100%; } }
  `);
  assert.deepEqual(declarations(fixture, '.item', narrowMedia), { gap: '6px', 'flex-direction': 'column' });
  assert.equal(declarations(fixture, '.main', narrowMedia).width, '100%');
  assert.equal(declarations(fixture, '.meta', narrowMedia)['max-width'], '100%');
});

test('CmdK source contracts recognize each selector in grouped rules', () => {
  const fixture = parse(`
    .input, .main { flex: 1 1 auto; min-width: 0; }
    @media (max-width: 640px) { .main, .meta { width: 100%; } }
  `);
  for (const selector of ['.input', '.main']) {
    assert.deepEqual(declarations(fixture, selector), { flex: '1 1 auto', 'min-width': '0' });
  }
  assert.equal(declarations(fixture, '.main', narrowMedia).width, '100%');
  assert.equal(declarations(fixture, '.meta', narrowMedia).width, '100%');
});

test('CmdK titles can use remaining width and wrap long IPs or domains without truncation', () => {
  const main = declarations(css, '.cmdk-item__main');
  assert.equal(main.flex, '1 1 auto');
  assert.equal(main['min-width'], '0');
  const title = declarations(css, '.cmdk-item__title');
  assert.equal(title['overflow-wrap'], 'anywhere');
  assert.notEqual(title['white-space'], 'nowrap');
  assert.notEqual(title['text-overflow'], 'ellipsis');
});

test('desktop CmdK bounds complete paths so text zoom cannot consume the title column', () => {
  const meta = declarations(css, '.cmdk-item__meta');
  assert.equal(meta['max-width'], '50%');
  assert.equal(meta['white-space'], 'normal');
  assert.equal(meta['overflow-wrap'], 'anywhere');
  assert.notEqual(meta.display, 'none');
  assert.notEqual(meta['text-overflow'], 'ellipsis');
});

test('narrow CmdK stacks full route paths below titles rather than squeezing the title column', () => {
  const item = declarations(css, '.cmdk-item', narrowMedia);
  assert.equal(item['flex-direction'], 'column');
  assert.equal(item['align-items'], 'flex-start');
  assert.equal(declarations(css, '.cmdk-item__main', narrowMedia).width, '100%');
  const meta = declarations(css, '.cmdk-item__meta', narrowMedia);
  assert.equal(meta['max-width'], '100%');
  assert.equal(meta['white-space'], 'normal');
  assert.equal(meta['overflow-wrap'], 'anywhere');
  assert.notEqual(meta.display, 'none');
  assert.notEqual(meta['text-overflow'], 'ellipsis');
});
