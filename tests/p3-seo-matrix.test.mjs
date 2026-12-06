import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { GUIDES, GUIDE_BY_SLUG, GUIDE_CATEGORIES } from '../src/lib/guides.ts';
import { KNOWN_ASN_PROFILES } from '../src/lib/asn-intelligence.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const HAN = /\p{Script=Han}/u;

test('guides catalog: metadata completeness, slugs, categories, related links and bilingual snippets', () => {
  assert.ok(GUIDES.length >= 7, `expected at least 7 guides, got ${GUIDES.length}`);

  const validCats = new Set(GUIDE_CATEGORIES.map((c) => c.key).filter((k) => k !== 'all'));
  const seenSlugs = new Set();

  for (const g of GUIDES) {
    assert.ok(/^[a-z0-9-]+$/.test(g.slug), `invalid slug: ${g.slug}`);
    assert.equal(seenSlugs.has(g.slug), false, `duplicate slug: ${g.slug}`);
    seenSlugs.add(g.slug);
    assert.equal(GUIDE_BY_SLUG[g.slug], g);
    assert.ok(validCats.has(g.category), `invalid category on ${g.slug}: ${g.category}`);
    assert.ok(g.titleZh.length > 4 && g.titleEn.length > 4);
    assert.equal(HAN.test(g.titleEn), false, `English title contains Han: ${g.slug}`);
    assert.equal(HAN.test(g.descEn), false, `English desc contains Han: ${g.slug}`);
    assert.equal(HAN.test(g.shortLabelEn), false, `English shortLabel contains Han: ${g.slug}`);
    assert.ok(g.readMin >= 3 && g.readMin <= 20);
    assert.ok(g.tools.length >= 2, `guide ${g.slug} should link at least 2 live tools`);
    assert.ok(g.relatedSlugs.length >= 1, `guide ${g.slug} should link related guides`);

    for (const rel of g.relatedSlugs) {
      assert.ok(GUIDE_BY_SLUG[rel], `broken relatedSlug "${rel}" in ${g.slug}`);
      assert.notEqual(rel, g.slug, `self-referencing relatedSlug in ${g.slug}`);
    }

    for (const tool of g.tools) {
      assert.ok(tool.path.startsWith('/'), `tool path must start with /: ${tool.path}`);
      assert.equal(HAN.test(tool.labelEn), false, `tool labelEn contains Han in ${g.slug}`);
      assert.equal(HAN.test(tool.descEn), false, `tool descEn contains Han in ${g.slug}`);
    }

    const zhPath = path.join(ROOT, 'src/snippets/guides', `${g.slug}.html`);
    const enPath = path.join(ROOT, 'src/snippets/en/guides', `${g.slug}.html`);
    assert.ok(fs.existsSync(zhPath), `missing zh guide snippet: ${zhPath}`);
    assert.ok(fs.existsSync(enPath), `missing en guide snippet: ${enPath}`);

    const zhHtml = fs.readFileSync(zhPath, 'utf8');
    const enHtml = fs.readFileSync(enPath, 'utf8');
    assert.ok(zhHtml.includes('<h1') && zhHtml.includes('<article'), `malformed zh snippet: ${g.slug}`);
    assert.ok(enHtml.includes('<h1') && enHtml.includes('<article'), `malformed en snippet: ${g.slug}`);
    assert.equal(HAN.test(enHtml), false, `English guide snippet contains Han: ${g.slug}`);
    assert.equal(
      /(?:href|action)="\/(?!en(?:\/|[?"#])|assets\/)/.test(enHtml),
      false,
      `English guide snippet has unprefixed internal link: ${g.slug}`
    );
    assert.equal(
      /<script\b|<style\b|\son[a-z]+\s*=/i.test(zhHtml) || /<script\b|<style\b|\son[a-z]+\s*=/i.test(enHtml),
      false,
      `CSP violation in guide snippet: ${g.slug}`
    );
  }
});

test('guides dynamic route registers every slug from GUIDES', () => {
  const routeSrc = fs.readFileSync(path.join(ROOT, 'src/pages/guides/[slug].astro'), 'utf8');
  for (const g of GUIDES) {
    assert.ok(routeSrc.includes(`'${g.slug}'`), `guides/[slug].astro missing CONTENT entry for ${g.slug}`);
  }
  assert.equal(
    fs.existsSync(path.join(ROOT, 'src/pages/guides/residential-vs-hosting.astro')),
    false,
    'redundant static residential-vs-hosting.astro should remain removed'
  );
});

test('Gemini check page: bilingual snippets, endpoints, script and CSP safety', () => {
  const pageSrc = fs.readFileSync(path.join(ROOT, 'src/pages/gemini.astro'), 'utf8');
  const zhHtml = fs.readFileSync(path.join(ROOT, 'src/snippets/gemini.html'), 'utf8');
  const enHtml = fs.readFileSync(path.join(ROOT, 'src/snippets/en/gemini.html'), 'utf8');
  const jsSrc = fs.readFileSync(path.join(ROOT, 'public/assets/js/gemini.js'), 'utf8');

  assert.ok(pageSrc.includes('/assets/js/gemini.js'));
  assert.ok(pageSrc.includes('__VISITOR_IP__'));
  assert.ok(pageSrc.includes('application/ld+json'));

  const requiredRows = ['gemini-web', 'aistudio', 'gemini-api', 'notebooklm', 'google-labs', 'google-auth', 'intl-exit', 'deepseek'];
  for (const row of requiredRows) {
    assert.ok(zhHtml.includes(`data-gem-row="${row}"`), `zh gemini snippet missing row ${row}`);
    assert.ok(enHtml.includes(`data-gem-row="${row}"`), `en gemini snippet missing row ${row}`);
  }

  assert.equal(HAN.test(enHtml), false, 'English gemini snippet contains Han');
  assert.equal(/(?:href|action)="\/(?!en(?:\/|[?"#])|assets\/)/.test(enHtml), false, 'English gemini snippet has unprefixed internal link');
  assert.equal(/<script\b|<style\b|\son[a-z]+\s*=/i.test(zhHtml), false);
  assert.equal(/<script\b|<style\b|\son[a-z]+\s*=/i.test(enHtml), false);
  assert.ok(zhHtml.includes('data-history="judgeip:history:gemini"'));
  assert.ok(enHtml.includes('data-history="judgeip:history:gemini"'));
  assert.ok(jsSrc.includes("document.getElementById('gemini')"));
  assert.ok(jsSrc.includes('JudgeHistory'));
  assert.ok(jsSrc.includes('one.one.one.one'));
});

test('ASN directory page: backed by KNOWN_ASN_PROFILES with filter/search/jump assets', () => {
  const profilesCount = Object.keys(KNOWN_ASN_PROFILES).length;
  assert.ok(profilesCount >= 200, `expected >= 200 curated ASN profiles, got ${profilesCount}`);

  const indexSrc = fs.readFileSync(path.join(ROOT, 'src/pages/asn/index.astro'), 'utf8');
  const detailSrc = fs.readFileSync(path.join(ROOT, 'src/pages/asn/[asn].astro'), 'utf8');
  const jsSrc = fs.readFileSync(path.join(ROOT, 'public/assets/js/asn-dir.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'public/assets/css/asn-dir.css'), 'utf8');

  assert.ok(indexSrc.includes('KNOWN_ASN_PROFILES'));
  assert.ok(indexSrc.includes('/assets/css/asn-dir.css'));
  assert.ok(indexSrc.includes('/assets/js/asn-dir.js'));
  assert.ok(indexSrc.includes('data-asn-jump'));
  assert.ok(indexSrc.includes('data-asn-search'));
  assert.ok(indexSrc.includes('CollectionPage'));
  assert.ok(detailSrc.includes("href('/asn')"), 'ASN detail page should link back to /asn directory');
  assert.ok(jsSrc.includes("document.getElementById('asn-dir')"));
  assert.ok(cssSrc.includes('.asndir__table'));
});

test('site-wide SEO wiring: navigation, tools, cmdk and sitemap cover Gemini, ASN directory and all guides', () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/layouts/IpcxLayout.astro'), 'utf8');
  const toolsZh = fs.readFileSync(path.join(ROOT, 'src/snippets/tools.html'), 'utf8');
  const toolsEn = fs.readFileSync(path.join(ROOT, 'src/snippets/en/tools.html'), 'utf8');
  const cmdkSrc = fs.readFileSync(path.join(ROOT, 'public/assets/js/cmdk.js'), 'utf8');
  const sitemapSrc = fs.readFileSync(path.join(ROOT, 'src/pages/sitemap.xml.ts'), 'utf8');

  for (const route of ['/gemini', '/asn', '/guides']) {
    assert.ok(layoutSrc.includes(`'${route}'`), `IpcxLayout missing ${route}`);
    assert.ok(cmdkSrc.includes(`path: '${route}'`), `cmdk.js missing ${route}`);
    assert.ok(sitemapSrc.includes(`'${route}'`), `sitemap.xml.ts missing ${route}`);
  }
  // /tools directory consolidates /gemini under /platforms while linking /asn, /guides, and /platforms
  for (const route of ['/platforms', '/asn', '/guides']) {
    assert.ok(toolsZh.includes(`href="${route}"`), `zh tools.html missing ${route}`);
    assert.ok(toolsEn.includes(`href="/en${route}"`), `en tools.html missing /en${route}`);
  }

  for (const g of GUIDES) {
    assert.ok(cmdkSrc.includes(`path: '/guides/${g.slug}'`), `cmdk.js missing /guides/${g.slug}`);
  }
  assert.ok(sitemapSrc.includes('GUIDES'), 'sitemap.xml.ts should derive guide routes from GUIDES');
  assert.equal(HAN.test(toolsEn), false, 'en tools.html contains Han');
});
