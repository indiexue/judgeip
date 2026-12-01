import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const [statusCss, splitCss] = await Promise.all([
  read('public/assets/css/status.css'),
  read('public/assets/css/split.css'),
]);

// Source contracts only: the parent task verifies the final layouts in a real browser.
function media(css, width) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const query = new RegExp(`@media\\s*\\(max-width:\\s*${width}px\\)\\s*\\{`, 'g');
  const blocks = [];
  for (const match of source.matchAll(query)) {
    const start = match.index + match[0].length;
    let depth = 1;
    let end = start;
    while (end < source.length && depth) {
      if (source[end] === '{') depth++;
      if (source[end] === '}') depth--;
      end++;
    }
    assert.equal(depth, 0, `balanced ${width}px media block`);
    blocks.push(source.slice(start, end - 1));
  }
  assert.ok(blocks.length, `missing ${width}px responsive rules`);
  return blocks.join('\n');
}

function declarations(css, selector) {
  const result = {};
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some((value) => value.trim() === selector)) continue;
    for (const declaration of body.split(';')) {
      const colon = declaration.indexOf(':');
      if (colon < 0) continue;
      result[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim().replace(/\s+/g, ' ');
    }
  }
  return result;
}

test('status stacks service notes through 640px without hiding tablet details', () => {
  const tablet = media(statusCss, 640);
  const service = declarations(tablet, '.svc');
  assert.equal(service['grid-template-columns'], 'minmax(0, 1fr) auto');
  assert.equal(service['grid-template-areas'], '"id state" "note note" "events events"');
  assert.equal(declarations(tablet, '.svc__note')['padding-inline-start'], '38px');
  assert.equal(declarations(tablet, '.svc__events')['padding-inline-start'], '38px');
  assert.doesNotMatch(tablet, /display:\s*none/);
  assert.equal(
    declarations(media(statusCss, 480), '.svc--ok:not(.svc--aged) .svc__note').display,
    'none',
    'only compact phones hide redundant operational notes; stale notices stay visible',
  );
});

test('split gives site identity room through 640px and keeps all result columns', () => {
  const tablet = media(splitCss, 640);
  const row = declarations(tablet, '.splitrow');
  assert.equal(row['grid-template-areas'], '"id id state" "ip geo colo"');
  for (const area of ['id', 'ip', 'geo', 'colo', 'state']) {
    assert.equal(declarations(tablet, `.splitrow__${area}`)['grid-area'], area);
  }
  const header = declarations(tablet, '.splitrow--head');
  assert.equal(header.position, 'absolute');
  assert.equal(header['clip-path'], 'inset(50%)');
  assert.notEqual(header.display, 'none', 'column headers stay available to assistive technology');
});

test('split narrow-screen domains wrap instead of relying on a hover-only title', () => {
  const tablet = media(splitCss, 640);
  const how = declarations(tablet, '.splitrow__how');
  assert.equal(how['white-space'], 'normal');
  assert.equal(how.overflow, 'visible');
  assert.equal(how['text-overflow'], 'clip');
  for (const selector of ['.splitrow__name', '.splitrow__how', '.splitrow__fallback', '.splitrow__note']) {
    assert.equal(declarations(tablet, selector)['overflow-wrap'], 'anywhere', selector);
  }
  assert.equal(declarations(tablet, '.splitrow__name')['min-inline-size'], '0', 'custom host names can shrink inside the flex title');
  for (const width of [640, 480]) {
    const rules = media(splitCss, width);
    for (const selector of ['.splitmask', '.splitshare', '.splitcustom__add', '.splitcustom__remove']) {
      assert.notEqual(declarations(rules, selector).display, 'none', `${selector} stays actionable`);
    }
  }
});

test('status official links and split full domain text remain present in both locales', async () => {
  const page = await read('src/pages/status.astro');
  assert.match(page, /<a class="svc__name" href=\{svc\.pageUrl\}/);
  for (const locale of ['', 'en/']) {
    const snippet = await read(`src/snippets/${locale}split.html`);
    const domains = [...snippet.matchAll(/class="splitrow__how" title="([^"]+)"><span class="mono">([^<]+)<\/span>/g)];
    assert.ok(domains.length >= 35, `${locale || 'zh/'} lists the probe hosts`);
    for (const [, title, content] of domains) assert.equal(content, title);
    assert.match(snippet, /perfops\.<wbr>cloudflareperf\.<wbr>com/);
  }
  const script = await read('public/assets/js/split.js');
  assert.match(script, /el\('span', 'splitrow__name', host\)/);
  assert.match(script, /howWrap\.appendChild\(el\('span', 'mono', host\)\)/);
  assert.match(script, /rmBtn\.setAttribute\('data-split-custom-remove', host\)/);
});
