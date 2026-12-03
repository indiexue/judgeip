import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadTs } from './load-ts.mjs';
import { GUIDES } from '../src/lib/guides.ts';
import { KNOWN_ASN_PROFILES } from '../src/lib/asn-intelligence.ts';
import { HOME_FAQS, buildFaqLd } from '../src/lib/home-faq.ts';

const {
  renderLlmsTxt,
  renderScoringMd,
  renderDataMd,
  renderApiDocsMd,
  renderGuidesIndexMd,
  renderGuideMd,
  htmlSnippetToMarkdown,
} = await loadTs('../src/lib/geo-markdown.ts');

import { SCORE_BASE } from '../src/lib/score-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const HAN = /\p{Script=Han}/u;

test('robots.txt: Content-Signal, ordered Allow before Disallow /api/, SEO scraper blocks, sitemap and llms.txt', () => {
  const robots = fs.readFileSync(path.join(ROOT, 'public/robots.txt'), 'utf8');
  const lines = robots.split('\n');
  assert.ok(robots.includes('Content-Signal: search=yes, ai-input=yes, ai-train=no'));
  assert.ok(robots.includes('Allow: /api/stats'));
  assert.ok(robots.includes('Allow: /api/status'));
  assert.ok(robots.includes('Allow: /llms.txt'));
  assert.ok(robots.includes('Disallow: /api/'));
  assert.ok(
    lines.indexOf('Allow: /api/stats') < lines.indexOf('Disallow: /api/'),
    'Allow: /api/stats should appear before Disallow: /api/',
  );
  assert.ok(robots.includes('Disallow: /ip/'));
  assert.ok(robots.includes('Sitemap: https://judgeip.com/sitemap.xml'));
  assert.ok(robots.includes('https://judgeip.com/llms.txt'));
  for (const bot of ['AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'BLEXBot', 'DataForSeoBot', 'PetalBot']) {
    assert.ok(robots.includes(`User-agent: ${bot}`), `robots.txt should block ${bot}`);
  }
});

test('llms.txt & markdown GEO generators: bilingual clean output and full guide coverage', () => {
  const llms = renderLlmsTxt();
  assert.ok(llms.startsWith('# JudgeIP'));
  assert.ok(llms.includes('https://judgeip.com/scoring.md'));
  assert.ok(llms.includes('https://judgeip.com/data.md'));
  assert.ok(llms.includes('https://judgeip.com/api-docs.md'));
  assert.ok(llms.includes('https://judgeip.com/guides.md'));
  assert.ok(llms.includes('https://judgeip.com/mcp'));
  for (const g of GUIDES) {
    assert.ok(llms.includes(`/guides/${g.slug}.md`), `llms.txt missing guide markdown link for ${g.slug}`);
  }

  for (const lang of ['zh', 'en']) {
    const scoring = renderScoringMd(lang);
    const data = renderDataMd(lang);
    const apiDocs = renderApiDocsMd(lang);
    const guidesIdx = renderGuidesIndexMd(lang);
    assert.ok(scoring.includes(String(SCORE_BASE)), `scoring.md (${lang}) missing base score ${SCORE_BASE}`);
    assert.ok(data.includes('Cloudflare') || data.includes('RDAP'), `data.md (${lang}) missing sources`);
    assert.ok(apiDocs.includes('/api/ipinfo') && apiDocs.includes('/mcp'), `api-docs.md (${lang}) missing endpoints`);
    for (const g of GUIDES) {
      assert.ok(guidesIdx.includes(`/guides/${g.slug}`), `guides.md (${lang}) missing ${g.slug}`);
    }
    if (lang === 'en') {
      assert.equal(HAN.test(scoring), false, 'scoring.md (en) contains Han');
      assert.equal(HAN.test(data), false, 'data.md (en) contains Han');
      assert.equal(HAN.test(apiDocs), false, 'api-docs.md (en) contains Han');
      assert.equal(HAN.test(guidesIdx), false, 'guides.md (en) contains Han');
    }
  }

  const sampleGuide = GUIDES[0];
  const sampleHtml = fs.readFileSync(path.join(ROOT, 'src/snippets/en/guides', `${sampleGuide.slug}.html`), 'utf8');
  const guideMd = renderGuideMd(sampleGuide, sampleHtml, 'en');
  assert.ok(guideMd.includes('\n# '), 'rendered guide markdown missing H1 heading');
  assert.ok(guideMd.includes(`https://judgeip.com/en/guides/${sampleGuide.slug}`));
  assert.equal(HAN.test(guideMd), false, 'English guide markdown contains Han');
  assert.equal(/<\/?[a-z][^>]*>/i.test(htmlSnippetToMarkdown(sampleHtml)), false, 'converted markdown still contains raw HTML tags');
});

test('GEO markdown route endpoints exist', () => {
  for (const rel of [
    'src/pages/llms.txt.ts',
    'src/pages/scoring.md.ts',
    'src/pages/data.md.ts',
    'src/pages/api-docs.md.ts',
    'src/pages/guides.md.ts',
    'src/pages/guides/[slug].md.ts',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing GEO route file ${rel}`);
  }
  const guideMdRoute = fs.readFileSync(path.join(ROOT, 'src/pages/guides/[slug].md.ts'), 'utf8');
  for (const g of GUIDES) {
    assert.ok(guideMdRoute.includes(`'${g.slug}'`), `guides/[slug].md.ts missing ${g.slug}`);
  }
  assert.ok(
    guideMdRoute.includes("url.pathname.match(/\\/guides\\/([^/]+?)\\.md$/)"),
    'guides/[slug].md.ts should fall back to parsing slug from url.pathname for middleware /en rewrites',
  );
});

test('sitemap.xml.ts: emits all curated ASNs, /batch, hreflang x-default, priority and lastmod', async () => {
  const { GET } = await import('../src/pages/sitemap.xml.ts');
  const res = await GET({});
  assert.equal(res.status, 200);
  const xml = await res.text();

  assert.ok(xml.includes('hreflang="zh-CN"'));
  assert.ok(xml.includes('hreflang="en"'));
  assert.ok(xml.includes('hreflang="x-default"'));
  assert.ok(xml.includes('<loc>https://judgeip.com/batch</loc>'));
  assert.ok(xml.includes('<loc>https://judgeip.com/en/batch</loc>'));
  assert.ok(xml.includes('<lastmod>'));
  assert.ok(xml.includes('<priority>1.0</priority>'));

  const asnKeys = Object.keys(KNOWN_ASN_PROFILES);
  assert.ok(asnKeys.length >= 200);
  for (const asn of asnKeys) {
    assert.ok(xml.includes(`<loc>https://judgeip.com/asn/${asn}</loc>`), `sitemap missing zh /asn/${asn}`);
    assert.ok(xml.includes(`<loc>https://judgeip.com/en/asn/${asn}</loc>`), `sitemap missing en /asn/${asn}`);
  }
  for (const g of GUIDES) {
    assert.ok(xml.includes(`<loc>https://judgeip.com/guides/${g.slug}</loc>`), `sitemap missing /guides/${g.slug}`);
  }
});

test('homepage FAQ data, JSON-LD, semantic H1 and layout @graph schema', () => {
  assert.ok(HOME_FAQS.length >= 5);
  for (const item of HOME_FAQS) {
    assert.ok(item.questionZh.length > 5 && item.answerZh.length > 20);
    assert.ok(item.questionEn.length > 5 && item.answerEn.length > 20);
    assert.equal(HAN.test(item.questionEn), false, 'FAQ questionEn contains Han');
    assert.equal(HAN.test(item.answerEn), false, 'FAQ answerEn contains Han');
  }
  const faqLd = buildFaqLd(HOME_FAQS, 'en', 'https://judgeip.com/en');
  assert.equal(faqLd['@type'], 'FAQPage');
  assert.equal(Array.isArray(faqLd.mainEntity), true);

  const layout = fs.readFileSync(path.join(ROOT, 'src/layouts/IpcxLayout.astro'), 'utf8');
  assert.ok(layout.includes("'@graph'"));
  assert.ok(layout.includes("'Organization'"));
  assert.ok(layout.includes("'WebSite'"));
  assert.ok(layout.includes("'SearchAction'"));
  assert.ok(layout.includes("'BreadcrumbList'"));
  assert.ok(layout.includes("'WebApplication'"));
  assert.ok(layout.includes('type="text/markdown"'));
  assert.ok(layout.includes('name="keywords"'));

  const homeContent = fs.readFileSync(path.join(ROOT, 'src/components/IpcxHomeContent.astro'), 'utf8');
  assert.ok(homeContent.includes('<h1 class="sr-only">'));
  assert.ok(homeContent.includes('id="home-faq"'));

  const page404 = fs.readFileSync(path.join(ROOT, 'src/pages/404.astro'), 'utf8');
  assert.ok(page404.includes('noindex={true}'));
});

test('no broken internal links to /leak or /dns across pages, lib and snippets', () => {
  const dirs = [
    path.join(ROOT, 'src/pages'),
    path.join(ROOT, 'src/components'),
    path.join(ROOT, 'src/lib'),
    path.join(ROOT, 'src/snippets'),
  ];
  const brokenRe = /(?:href|action)=["'](?:\/en)?\/(?:leak|dns)["']|path:\s*['"]\/(?:leak|dns)['"]|lp\(['"]\/(?:leak|dns)['"]\)/;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(astro|ts|html)$/.test(entry.name)) {
        const src = fs.readFileSync(full, 'utf8');
        assert.equal(brokenRe.test(src), false, `broken internal link (/leak or /dns) found in ${path.relative(ROOT, full)}`);
      }
    }
  };
  for (const d of dirs) walk(d);
});
