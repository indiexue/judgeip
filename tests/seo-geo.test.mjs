import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadTs } from './load-ts.mjs';
import { GUIDES } from '../src/lib/guides.ts';
import { KNOWN_ASN_PROFILES } from '../src/lib/asn-intelligence.ts';
import { sitemapUrls, submitIndexNow } from '../scripts/indexnow.mjs';

/* home-faq 经过 loadTs 动态加载：它内部用裸相对导入（'./score-rules'）引用常量，
   顶层静态 import 会在 registerHooks 生效前同步解析失败；loadTs 的重写才能补全 .ts 后缀。 */
const { HOME_FAQS, buildFaqLd } = await loadTs('../src/lib/home-faq.ts');

const {
  renderLlmsTxt,
  renderLlmsFullTxt,
  renderScoringMd,
  renderDataMd,
  renderApiDocsMd,
  renderGuidesIndexMd,
  renderGuideMd,
  htmlSnippetToMarkdown,
} = await loadTs('../src/lib/geo-markdown.ts');

import { SCORE_BASE, SCORE_MAX, SCORE_MIN } from '../src/lib/score-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const HAN = /\p{Script=Han}/u;

test('IndexNow submits the sitemap URLs and publishes its key at keyLocation', async () => {
  const { GET } = await import('../src/pages/sitemap.xml.ts');
  const urls = sitemapUrls(await (await GET()).text());
  assert.ok(urls.length > 600);
  assert.throws(() => sitemapUrls('<loc>https://example.com/</loc>'));
  let calls = 0;
  await submitIndexNow(urls, async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.indexnow.org/indexnow');
    assert.equal(options.method, 'POST');
    const { host, key, keyLocation, urlList } = JSON.parse(options.body);
    assert.equal(host, 'judgeip.com');
    assert.match(key, /^[0-9a-f]{32}$/);
    assert.equal(keyLocation, `https://judgeip.com/${key}.txt`);
    assert.equal(fs.readFileSync(path.join(ROOT, 'public', key + '.txt'), 'utf8').trim(), key);
    assert.deepEqual(urlList, urls);
    return new Response(null, { status: 202 });
  });
  assert.equal(calls, 1);
});

test('sitemap includes only supported locale and country combinations', async () => {
  const { GET } = await import('../src/pages/sitemap.xml.ts');
  const { countryProfile } = await import('../src/lib/countries.ts');
  const { CORE_LOCALIZED_PATHS, LOCALIZED_GUIDES } = await import('../src/lib/seo-locales.ts');
  const { asianPage, asianGuide } = await import('../src/lib/seo-translations.ts');
  const { localePath, splitLocale } = await import('../src/lib/i18n.ts');
  const xml = await (await GET()).text();
  const urls = sitemapUrls(xml);
  for (const locale of ['ja', 'ko']) {
    for (const route of CORE_LOCALIZED_PATHS) {
      const href = localePath(route, locale);
      assert.deepEqual(splitLocale(href), { lang: locale, path: route });
      assert.ok(asianPage(route, locale)?.description);
      assert.ok(urls.includes('https://judgeip.com' + href));
      assert.ok(xml.includes(`hreflang="${locale}" href="https://judgeip.com${href}"`));
    }
    for (const slug of LOCALIZED_GUIDES) {
      assert.ok(asianGuide(slug, locale)?.answer);
      assert.ok(urls.includes(`https://judgeip.com/${locale}/guides/${slug}`));
    }
    assert.ok(!urls.includes(`https://judgeip.com/${locale}/whois`));
  }
  for (const code of ['US', 'CN', 'JP', 'KR', 'DE', 'SG']) {
    const country = countryProfile(code);
    assert.ok(country.networks.length >= 3);
    assert.ok(country.networks.every((network) => network.registeredCountry === code));
    assert.ok(urls.includes(`https://judgeip.com/en/country/${code.toLowerCase()}`));
  }
  assert.equal(countryProfile('ZZ'), undefined);
  assert.ok(GUIDES.every((guide) => guide.summaryZh && guide.summaryEn));
});

test('public API discovery assets are present, parseable and linked', () => {
  const read = (name) => fs.readFileSync(path.join(ROOT, 'public', name), 'utf8');
  const openapi = JSON.parse(read('openapi.json'));
  const apis = JSON.parse(read('apis.json'));
  const llms = read('llms.txt');
  assert.equal(openapi.openapi, '3.1.0');
  assert.deepEqual(openapi.security, []);
  assert.deepEqual(openapi.servers, [{ url: 'https://judgeip.com' }]);
  for (const pathItem of Object.values(openapi.paths)) {
    for (const operation of Object.values(pathItem)) {
      assert.ok(operation.summary?.trim() && operation.description?.trim(), operation.operationId);
    }
  }
  const dir = path.join(ROOT, 'src/pages/api');
  const apiFiles = fs.readdirSync(dir, { recursive: true }).filter((file) => file.endsWith('.ts'));
  for (const file of apiFiles) {
    const route = '/api/' + file.slice(0, -3);
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const [, method] of source.matchAll(/export const (GET|POST):/g)) {
      assert.ok(openapi.paths[route]?.[method.toLowerCase()]?.responses, `${method} ${route} is undocumented`);
    }
  }
  assert.ok(apis.apis[0].properties.some(({ type, url }) => type === 'OpenAPI' && url === 'https://judgeip.com/openapi.json'));
  assert.ok(apis.apis[0].properties.some(({ type, url }) => type === 'Documentation' && url === 'https://judgeip.com/api-docs'));
  assert.equal(llms, renderLlmsTxt());
  assert.ok(llms.includes('https://judgeip.com/llms-full.txt'));
  assert.ok(renderLlmsFullTxt().includes('https://judgeip.com/llms.txt'));
  const worker = fs.readFileSync(path.join(ROOT, 'src/worker.ts'), 'utf8');
  const config = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  const privateAsset = /^const PRIVATE_ASSET = \/(.*)\/;/m.exec(worker);
  assert.ok(privateAsset);
  const privatePath = new RegExp(privateAsset[1]);
  const workerFirst = /^run_worker_first\s*=\s*(\[.*\])/m.exec(config);
  assert.ok(workerFirst);
  for (const name of ['openapi.json', 'apis.json', 'llms.txt', 'llms-full.txt']) {
    assert.equal(privatePath.test('/' + name), false);
    assert.ok(JSON.parse(workerFirst[1]).every((route) => route.startsWith('/assets/data/')));
  }
});

test('audit receipt social metadata uses a crawler-readable static PNG', () => {
  const card = fs.readFileSync(path.join(ROOT, 'src/pages/card.astro'), 'utf8');
  const layout = fs.readFileSync(path.join(ROOT, 'src/layouts/IpcxLayout.astro'), 'utf8');
  const png = fs.readFileSync(path.join(ROOT, 'public/og-card.png'));
  assert.match(card, /path: '\/og-card\.png', width: 1200, height: 630/);
  assert.match(layout, /property="og:image" content=\{previewUrl\}/);
  assert.match(layout, /name="twitter:image" content=\{previewUrl\}/);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
});

test('new guides have localized keywords, linked tools and visible FAQ data', () => {
  const template = fs.readFileSync(path.join(ROOT, 'src/pages/guides/[slug].astro'), 'utf8');
  assert.match(template, /'@type': 'FAQPage'/);
  assert.match(template, /<h3>\{question\}<\/h3>\s*<p>\{answer\}<\/p>/);
  for (const slug of [
    'ip-purity', 'residential-ip-check', 'datacenter-vs-residential', 'claude-environment-check',
    'claude-ban-ip', 'webrtc-leak-check', 'dns-leak-check', 'native-vs-broadcast-ip',
  ]) {
    const guide = GUIDES.find((item) => item.slug === slug);
    assert.ok(guide?.keywordsZh && guide.keywordsEn);
    assert.ok(guide.faq?.length >= 2);
    for (const [lang, dir] of [['zh', 'guides'], ['en', 'en/guides']]) {
      const snippet = fs.readFileSync(path.join(ROOT, 'src/snippets', dir, slug + '.html'), 'utf8');
      for (const { path: tool } of guide.tools) {
        const href = lang === 'en' ? '/en' + (tool === '/' ? '' : tool) : tool;
        assert.ok(snippet.includes(`href="${href}"`), `${slug} (${lang}) missing body link to ${tool}`);
      }
      const md = renderGuideMd(guide, snippet, lang);
      for (const item of guide.faq) {
        assert.ok(md.includes(lang === 'en' ? item.questionEn : item.questionZh));
        assert.ok(md.includes(lang === 'en' ? item.answerEn : item.answerZh));
      }
    }
  }
});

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
  /* /en/* 改写到同一批处理器，英文别名必须覆盖每个受保护路径，否则爬虫可绕过抓取预算与上游配额控制 */
  assert.ok(robots.includes('Disallow: /en/api/'), 'robots.txt missing Disallow: /en/api/ (English alias bypasses /api/ block)');
  assert.ok(robots.includes('Disallow: /en/geo/api'), 'robots.txt missing Disallow: /en/geo/api');
  assert.ok(robots.includes('Disallow: /en/dnsleak/api'), 'robots.txt missing Disallow: /en/dnsleak/api');
  assert.ok(robots.includes('Allow: /en/llms.txt'), 'robots.txt missing Allow: /en/llms.txt');
  assert.ok(robots.includes('Allow: /en/guides/'), 'robots.txt missing Allow: /en/guides/');
  assert.ok(robots.includes('Disallow: /ip/'));
  assert.ok(robots.includes('Sitemap: https://judgeip.com/sitemap.xml'));
  assert.ok(robots.includes('https://judgeip.com/llms.txt'));
  for (const bot of ['AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'BLEXBot', 'DataForSeoBot', 'PetalBot']) {
    assert.ok(robots.includes(`User-agent: ${bot}`), `robots.txt should block ${bot}`);
  }
});

test('llms.txt & markdown GEO generators: concise index and full bilingual guide coverage', () => {
  const llms = renderLlmsTxt();
  const fullLlms = renderLlmsFullTxt();
  assert.ok(llms.startsWith('# JudgeIP'));
  assert.ok(llms.includes('https://judgeip.com/llms-full.txt'));
  assert.ok(fullLlms.includes('https://judgeip.com/scoring.md'));
  assert.ok(fullLlms.includes('https://judgeip.com/data.md'));
  assert.ok(fullLlms.includes('https://judgeip.com/api-docs.md'));
  assert.ok(fullLlms.includes('https://judgeip.com/guides.md'));
  assert.ok(llms.includes('https://judgeip.com/mcp'));
  for (const text of [llms, fullLlms]) {
    assert.match(text, /remote MCP server/i);
    assert.match(text, /AI agents|AI Agent/);
    for (const tool of ['check_ip', 'compare_ips', 'scoring_rules']) {
      assert.ok(text.includes(tool), `LLM discovery text missing MCP tool ${tool}`);
    }
  }
  for (const g of GUIDES) {
    assert.ok(fullLlms.includes(`/guides/${g.slug}.md`), `llms-full.txt missing guide markdown link for ${g.slug}`);
    /* 英文 llms 的指南行必须并列英文 Markdown 入口，不能让读英文描述的消费者只跳到中文正文 */
    assert.ok(
      fullLlms.includes(`/en/guides/${g.slug}.md`),
      `llms-full.txt missing English markdown entry /en/guides/${g.slug}.md`,
    );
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

test('homepage metadata advertises MCP and AI agents within length budgets in all four locales', async () => {
  const homePage = fs.readFileSync(path.join(ROOT, 'src/pages/index.astro'), 'utf8');
  const layout = fs.readFileSync(path.join(ROOT, 'src/layouts/IpcxLayout.astro'), 'utf8');
  const pickCopy = (name) => {
    const match = homePage.match(new RegExp(String.raw`const ${name} = pick\(\s*lang,\s*'([^']*)',\s*'([^']*)',\s*\);`));
    assert.ok(match, `missing ${name} zh/en copy in homepage`);
    return { zh: match[1], en: match[2] };
  };
  const title = pickCopy('title');
  const description = pickCopy('description');

  const { asianPage } = await import('../src/lib/seo-translations.ts');
  const ja = asianPage('/', 'ja');
  const ko = asianPage('/', 'ko');
  assert.ok(ja && ko, 'missing ja/ko homepage translation');

  const titles = { zh: title.zh, en: title.en, ja: ja.title, ko: ko.title };
  const descriptions = { zh: description.zh, en: description.en, ja: ja.description, ko: ko.description };
  for (const locale of ['zh', 'en', 'ja', 'ko']) {
    assert.ok(titles[locale].startsWith('JudgeIP'), `${locale} home title must keep JudgeIP first`);
    assert.ok(titles[locale].length <= 60, `${locale} home title too long: ${titles[locale].length}`);
    assert.match(titles[locale], /API/);
    assert.match(titles[locale], /MCP/);
    assert.match(titles[locale], /AI Agent/i);
    assert.ok(
      descriptions[locale].length >= 120 && descriptions[locale].length <= 160,
      `${locale} home description length out of budget: ${descriptions[locale].length}`,
    );
    assert.match(descriptions[locale], /API/);
    assert.match(descriptions[locale], /MCP/);
    assert.match(descriptions[locale], /AI Agent/i);
    for (const tool of ['check_ip', 'compare_ips', 'scoring_rules']) {
      assert.ok(descriptions[locale].includes(tool), `${locale} home description missing MCP tool ${tool}`);
    }
  }

  for (const tag of [
    '<meta property="og:title" content={title} />',
    '<meta property="og:description" content={description} />',
    '<meta name="twitter:title" content={title} />',
    '<meta name="twitter:description" content={description} />',
  ]) {
    assert.ok(layout.includes(tag), `layout must sync social metadata: ${tag}`);
  }
});

test('homepage internal-link hub covers six tools and core guides inside report content with localized paths', async () => {
  const home = fs.readFileSync(path.join(ROOT, 'src/components/IpcxHomeContent.astro'), 'utf8');
  const reportLayoutIdx = home.indexOf('<div class="report-layout"');
  const contentIdx = home.indexOf('<div class="report-layout__content">');
  const hubIdx = home.indexOf('id="home-tools-guides"');
  const promoIdx = home.indexOf('<aside class="promo-rail promo-rail--left"');
  assert.ok(
    reportLayoutIdx >= 0 && reportLayoutIdx < contentIdx && contentIdx < hubIdx && hubIdx < promoIdx,
    'home link hub must stay inside report-layout__content alongside the promotion rails',
  );
  assert.ok(home.includes('const lp = (path: string) => localePath(path, hasAsianLocales(path) ? siteLang : lang);'));
  assert.ok(home.includes('lang={languageTags[siteLang]}'));
  assert.ok(home.includes('href={lp(link.path)}'));

  const paths = [
    '/webrtc', '/dnsleak', '/residential-ip', '/native-ip', '/tiktok-ip', '/claude',
    '/guides/ip-purity', '/guides/residential-ip-check', '/guides/datacenter-vs-residential', '/guides/claude-environment-check',
  ];
  for (const url of paths) {
    assert.ok(home.includes(`path: '${url}'`), `homepage hub missing internal link ${url}`);
  }

  const { hasAsianLocales } = await import('../src/lib/seo-locales.ts');
  const { localePath } = await import('../src/lib/i18n.ts');
  for (const url of paths) {
    assert.equal(hasAsianLocales(url), true, `${url} should support ja/ko localized links`);
    assert.equal(localePath(url, 'zh'), url);
    assert.equal(localePath(url, 'en'), `/en${url}`);
    assert.equal(localePath(url, 'ja'), `/ja${url}`);
    assert.equal(localePath(url, 'ko'), `/ko${url}`);
  }
});

test('tools index metadata exposes API and MCP access', () => {
  const tools = fs.readFileSync(path.join(ROOT, 'src/pages/tools.astro'), 'utf8');
  assert.match(tools, /全部工具、API 与 MCP/);
  assert.match(tools, /All Tools, API & MCP/);
  assert.match(tools, /MCP Server/);
});

test('htmlSnippetToMarkdown preserves entity-encoded placeholders like <port> instead of stripping them as tags', () => {
  /* 回归问题 5：片段源码把 <port> 实体编码为 &lt;port&gt;，转换器必须先剥离真实 HTML 标签、
     再解码实体，否则占位符会在解码后被误当标签删除，丢失语义。 */
  const inlineFrag =
    '优先设置 <span class="mono">HTTP_PROXY</span> 为 <span class="mono">http://127.0.0.1:&lt;port&gt;</span>，或直接开启 TUN 模式。';
  const inlineOut = htmlSnippetToMarkdown(`<p>${inlineFrag}</p>`);
  assert.ok(inlineOut.includes('http://127.0.0.1:<port>'), `inline placeholder lost: ${inlineOut}`);
  assert.equal(/<span/.test(inlineOut), false, 'real <span> tags should be stripped');

  const preFrag = '<pre class="guide-code"><code>export HTTP_PROXY="http://127.0.0.1:&lt;port&gt;" &amp;&amp; echo done</code></pre>';
  const preOut = htmlSnippetToMarkdown(preFrag);
  assert.ok(preOut.includes('http://127.0.0.1:<port>'), `pre placeholder lost: ${preOut}`);
  assert.ok(preOut.includes('&& echo done'), 'pre entity &amp; should decode to &&');
  assert.ok(preOut.includes('```'), 'pre should become a fenced code block');

  /* 真实指南片段端到端验证：proxy-split-routing-ai-cli 的 <port> 必须出现在中文 Markdown 产物里。
     注意该占位符仅存在于中文片段（英文片段对应句用具体端口 7890），故英文断言验证其真实内容完整、
     且无 <span>/<code> 真实标签残留即可。 */
  const zhSplit = fs.readFileSync(path.join(ROOT, 'src/snippets/guides/proxy-split-routing-ai-cli.html'), 'utf8');
  const zhSplitMd = htmlSnippetToMarkdown(zhSplit);
  assert.ok(zhSplitMd.includes('<port>'), 'real zh split-routing guide markdown lost the <port> placeholder');
  const enSplit = fs.readFileSync(path.join(ROOT, 'src/snippets/en/guides/proxy-split-routing-ai-cli.html'), 'utf8');
  const enSplitMd = htmlSnippetToMarkdown(enSplit);
  assert.ok(enSplitMd.includes('export HTTP_PROXY="http://127.0.0.1:7890"'), 'real en guide markdown mangled its export code block');
  assert.equal(/<span|<code/.test(enSplitMd), false, 'real en guide markdown should not leak real HTML tags');
});

test('GEO markdown route endpoints exist', () => {
  for (const rel of [
    'src/pages/llms.txt.ts',
    'src/pages/llms-full.txt.ts',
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

test('sitemap.xml.ts: emits all curated ASNs, /compare (not /batch), hreflang x-default, priority and lastmod', async () => {
  const { GET } = await import('../src/pages/sitemap.xml.ts');
  const res = await GET({});
  assert.equal(res.status, 200);
  const xml = await res.text();

  assert.ok(xml.includes('hreflang="zh-CN"'));
  assert.ok(xml.includes('hreflang="en"'));
  assert.ok(xml.includes('hreflang="x-default"'));
  assert.ok(xml.includes('<loc>https://judgeip.com/compare</loc>'));
  assert.ok(xml.includes('<loc>https://judgeip.com/en/compare</loc>'));
  assert.ok(!xml.includes('<loc>https://judgeip.com/batch</loc>'), '/batch 301-redirects to /compare and should stay out of sitemap');
  assert.ok(xml.includes('<lastmod>'));
  assert.ok(xml.includes('<priority>1.0</priority>'));

  const batchSrc = fs.readFileSync(path.join(ROOT, 'src/pages/batch.astro'), 'utf8');
  assert.match(batchSrc, /Astro\.redirect\(/);
  assert.match(batchSrc, /\/compare/);
  assert.match(batchSrc, /301/);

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

  /* FAQ 必须与真实评分常量一致：从 SCORE_BASE 起算、钳制在 SCORE_MIN–SCORE_MAX。
     不能再出现写死的 100 起算或 0–100 区间，与 /scoring 页和实际计分冲突。 */
  const scoringFaq = HOME_FAQS.find((item) => item.questionZh.includes('纯净度评分') || item.questionEn.includes('purity score'));
  assert.ok(scoringFaq, 'missing the scoring FAQ item');
  assert.ok(scoringFaq.answerZh.includes(`从 ${SCORE_BASE} 分起算`), `zh FAQ should start at SCORE_BASE ${SCORE_BASE}`);
  assert.ok(scoringFaq.answerEn.includes(`starts at ${SCORE_BASE}`), `en FAQ should start at SCORE_BASE ${SCORE_BASE}`);
  assert.ok(scoringFaq.answerZh.includes(`${SCORE_MIN}–${SCORE_MAX}`), `zh FAQ should clamp to ${SCORE_MIN}–${SCORE_MAX}`);
  assert.ok(scoringFaq.answerEn.includes(`${SCORE_MIN}–${SCORE_MAX}`), `en FAQ should clamp to ${SCORE_MIN}–${SCORE_MAX}`);
  for (const item of HOME_FAQS) {
    assert.equal(/从 100 分起算/.test(item.answerZh), false, 'zh FAQ still hardcodes the stale 100-point base');
    assert.equal(/starts at 100\b/.test(item.answerEn), false, 'en FAQ still hardcodes the stale 100-point base');
    assert.equal(/0–100/.test(item.answerZh + item.answerEn), false, 'FAQ still hardcodes the stale 0–100 clamp');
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

test('crawler spider-trap defenses: robots.txt RFC 9309 inheritance, nofollow on dynamic IP links, and observability sampling', () => {
  const robots = fs.readFileSync(path.join(ROOT, 'public/robots.txt'), 'utf8');
  // Never emit standalone `User-agent: X\nAllow: /` blocks that override User-agent: * Disallow rules
  assert.equal(/User-agent:\s*(?:GPTBot|ClaudeBot|Meta-ExternalAgent|Amazonbot|CCBot)\s*\nAllow:\s*\//i.test(robots), false);
  assert.ok(robots.includes('Disallow: /compare?*'));
  assert.ok(robots.includes('Disallow: /en/compare?*'));
  for (const bot of ['Bytespider', 'CCBot', 'Amazonbot', 'Meta-ExternalAgent']) {
    assert.ok(robots.includes(`User-agent: ${bot}\nDisallow: /`), `robots.txt should block bulk crawler ${bot}`);
  }

  const compare = fs.readFileSync(path.join(ROOT, 'src/pages/compare.astro'), 'utf8');
  assert.equal(compare.includes('[visitorIp,'), false, 'compare.astro SSR example must not embed visitorIp');
  assert.ok(compare.includes('rel="nofollow" href={listHref([...ips, visitorIp])}'));
  assert.ok(compare.includes('rel="nofollow" href={listHref(ips.filter'));

  const layout = fs.readFileSync(path.join(ROOT, 'src/layouts/IpcxLayout.astro'), 'utf8');
  assert.ok(layout.includes("'noindex, nofollow'"));

  const middleware = fs.readFileSync(path.join(ROOT, 'src/middleware.ts'), 'utf8');
  assert.ok(middleware.includes('isDynamicTrap'));
  assert.ok(middleware.includes('CRAWLER_UA_REGEX'));

  const wrangler = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  assert.match(wrangler, /head_sampling_rate\s*=\s*0\.05/);
});
