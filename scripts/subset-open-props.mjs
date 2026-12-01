import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { parse, walk, generate } from 'css-tree';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const sourcePath = join(root, 'public/assets/vendor/open-props.min.css');
export const outputPath = join(root, 'public/assets/vendor/open-props.subset.css');

// Parse values, including nested fallback var() calls; string matches alone cannot
// discover the transitive dependencies of custom-property aliases.
export function references(value) {
  const names = new Set();
  walk(parse(value, { context: 'value' }), node => {
    // css-tree deliberately stores var() fallback token streams as Raw.
    // Reparse those streams so aliases hidden in fallbacks join the closure.
    if (node.type === 'Raw' && node.value.includes('var(')) {
      for (const name of references(node.value)) names.add(name);
    }
    if (node.type === 'Function' && node.name.toLowerCase() === 'var') {
      const first = node.children.first;
      if (first?.type === 'Identifier') names.add(first.name);
    }
  });
  return names;
}

export function subset(css, roots) {
  const ast = parse(css, { parseCustomProperty: true });
  const declarations = new Map();
  walk(ast, node => {
    if (node.type === 'Declaration' && node.property.startsWith('--')) {
      const values = declarations.get(node.property) || [];
      values.push(generate(node.value));
      declarations.set(node.property, values);
    }
  });
  const keep = new Set(roots);
  const queue = [...keep];
  for (const name of queue) {
    for (const value of declarations.get(name) || []) {
      for (const dependency of references(value)) {
        if (!keep.has(dependency)) { keep.add(dependency); queue.push(dependency); }
      }
    }
  }
  walk(ast, { visit: 'Declaration', enter(node, item, list) {
    if (node.property.startsWith('--') && !keep.has(node.property)) list.remove(item);
  } });
  // Keep all rules/media contexts and keyframes. This deliberately avoids an
  // unsafe animation-name purge (animation shorthands can contain aliases).
  return { css: generate(ast) + '\n', keep, declarations };
}

export async function collectRoots() {
  const names = new Set();
  async function scan(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await scan(path);
      else if (/\.(astro|html|css|[cm]?[jt]sx?|json|svg)$/.test(entry.name) && path !== sourcePath && path !== outputPath) {
        // Conservative roots also cover JS getPropertyValue/setProperty and
        // dynamically assembled CSS fragments; only vendor declarations prune.
        for (const match of (await readFile(path, 'utf8')).matchAll(/--[a-zA-Z_][\w-]*/g)) names.add(match[0]);
      }
    }
  }
  await scan(join(root, 'src'));
  await scan(join(root, 'public'));
  return names;
}

export async function buildSubset() {
  return subset(await readFile(sourcePath, 'utf8'), await collectRoots());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildSubset();
  if (process.argv.includes('--check')) {
    if (await readFile(outputPath, 'utf8') !== result.css) throw new Error('Open Props subset is stale; run node scripts/subset-open-props.mjs');
  } else await writeFile(outputPath, result.css);
  console.log(`Open Props: ${(await readFile(sourcePath)).length} → ${Buffer.byteLength(result.css)} bytes; ${[...result.declarations.keys()].filter(name => result.keep.has(name)).length}/${result.declarations.size} custom properties retained`);
}
