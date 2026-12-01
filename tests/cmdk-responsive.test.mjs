import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse, walk, generate } from 'css-tree';

const css = parse(await readFile(new URL('../public/assets/css/cmdk.css', import.meta.url), 'utf8'));

function declarations(tree, selector) {
  const result = {};
  walk(tree, (node) => {
    if (node.type !== 'Rule' || !node.prelude || generate(node.prelude) !== selector) return;
    node.block.children.forEach((declaration) => {
      if (declaration.type === 'Declaration') result[declaration.property] = generate(declaration.value);
    });
  });
  return result;
}

// Source contracts only; real-browser acceptance also checks the rendered row geometry.
test('CmdK titles can use remaining width and wrap long IPs or domains without truncation', () => {
  const main = declarations(css, '.cmdk-item__main');
  assert.equal(main.flex, '1 1 auto');
  assert.equal(main['min-width'], '0');
  const title = declarations(css, '.cmdk-item__title');
  assert.equal(title['overflow-wrap'], 'anywhere');
  assert.notEqual(title['white-space'], 'nowrap');
  assert.notEqual(title['text-overflow'], 'ellipsis');
});

test('narrow CmdK stacks full route paths below titles rather than squeezing the title column', () => {
  let narrow;
  walk(css, (node) => {
    if (node.type === 'Atrule' && node.name === 'media' && generate(node.prelude) === '(max-width:640px)') {
      if (declarations(node.block, '.cmdk-item')['flex-direction']) narrow = node.block;
    }
  });
  assert.ok(narrow, 'missing narrow result-row rules');
  const item = declarations(narrow, '.cmdk-item');
  assert.equal(item['flex-direction'], 'column');
  assert.equal(item['align-items'], 'flex-start');
  assert.equal(declarations(narrow, '.cmdk-item__main').width, '100%');
  const meta = declarations(narrow, '.cmdk-item__meta');
  assert.equal(meta['max-width'], '100%');
  assert.equal(meta['white-space'], 'normal');
  assert.equal(meta['overflow-wrap'], 'anywhere');
  assert.notEqual(meta.display, 'none');
  assert.notEqual(meta['text-overflow'], 'ellipsis');
});
