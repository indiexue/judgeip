import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { buildSubset, subset, references, sourcePath, outputPath, root } from '../scripts/subset-open-props.mjs';

test('production build regenerates Open Props before reputation and Astro, stopping on failure', async () => {
  const { scripts } = JSON.parse(await readFile(root + '/package.json', 'utf8'));
  assert.deepEqual(scripts.build.split(/\s*&&\s*/), [
    'node scripts/subset-open-props.mjs',
    'node --experimental-strip-types scripts/build-reputation.ts',
    'astro build',
  ]);
});

test('Open Props subset is reproducible and preserves every used declaration and recursive dependency', async () => {
  const result = await buildSubset();
  assert.equal(await readFile(outputPath, 'utf8'), result.css);
  const reparsed = subset(result.css, result.keep);
  for (const name of result.keep) {
    if (result.declarations.has(name)) assert.deepEqual(reparsed.declarations.get(name), result.declarations.get(name), name);
  }
  const original = await readFile(sourcePath);
  assert.ok(Buffer.byteLength(result.css) < original.length / 2);
  assert.ok(gzipSync(result.css).length < gzipSync(original).length / 2);
});

test('dependency closure handles nested fallbacks, cycles, aliases and conditional overrides', () => {
  const css = ':root{--used:var(--alias,var(--fallback));--alias:var(--cycle);--cycle:var(--alias);--fallback:green;--unused:red}@media(prefers-color-scheme:dark){:root{--alias:var(--dark);--dark:black}}@keyframes spin{to{transform:rotate(1turn)}}';
  const result = subset(css, ['--used']);
  for (const name of ['--used', '--alias', '--fallback', '--cycle', '--dark']) assert.ok(result.keep.has(name), name);
  assert.ok(!result.css.includes('--unused'));
  assert.ok(result.css.includes('@keyframes spin'));
  assert.deepEqual([...references('var(--a, var(--b, red))')], ['--a', '--b']);
});

test('shared layout loads subset and responsive rows retain wrapping and reduced-motion guard', async () => {
  const layout = await readFile(root + '/src/layouts/IpcxLayout.astro', 'utf8');
  const css = await readFile(root + '/public/assets/css/app.css', 'utf8');
  assert.ok(layout.includes('/assets/vendor/open-props.subset.css'));
  assert.match(css, /\.stun > \*,\s*\.dnsrow > \*\s*\{\s*min-inline-size: 0;\s*overflow-wrap: anywhere;/);
  assert.match(css, /\.current__ip\s*\{[^}]*overflow-wrap: anywhere;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*html \{ scroll-behavior: auto !important;/);
});
