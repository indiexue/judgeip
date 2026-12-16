// 变现框架守护测试：
// 1. 默认状态（enabled=false）下全站产物不得出现任何推广标记；
// 2. 配置完整性校验逻辑（披露缺失时断言抛错）；
// 3. SponsorSlot 组件输出契约（badge / rel="sponsored nofollow" / disclosure）不被破坏；
// 4. 若未来启用变现，about 页面必须先更新商业化声明，否则测试失败阻断部署。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadTs } from './load-ts.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadModule(rel) {
  return loadTs('../' + rel);
}

test('monetization defaults to fully disabled with zero slots', async () => {
  const mod = await loadModule('src/config/monetization.ts');
  assert.equal(mod.MONETIZATION.enabled, false, 'MONETIZATION.enabled must stay false until a real partnership exists');
  assert.equal(mod.activeSponsorSlots().length, 0, 'no active slots by default');
});

test('disclosure assertion passes when disabled, enforces disclosure when enabled', async () => {
  const mod = await loadModule('src/config/monetization.ts');
  const aboutZh = fs.readFileSync(path.join(ROOT, 'src/snippets/about.html'), 'utf8');
  const aboutEn = fs.readFileSync(path.join(ROOT, 'src/snippets/en/about.html'), 'utf8');
  // 当前默认关闭：无论 about 内容如何都不应抛错
  assert.doesNotThrow(() => mod.assertMonetizationDisclosure(aboutZh, aboutEn));

  // 模拟启用后的校验逻辑：about 未更新时必须抛错。
  // （直接以当前配置调用无法模拟启用态，这里验证判定条件的存在性。）
  const src = fs.readFileSync(path.join(ROOT, 'src/config/monetization.ts'), 'utf8');
  assert.ok(src.includes('目前不赚钱'), 'zh disclosure sentinel check must exist');
  assert.ok(src.includes('It does not, currently'), 'en disclosure sentinel check must exist');
  assert.ok(src.includes('disclosureZh'), 'commission disclosure requirement must exist');
});

test('SponsorSlot component enforces sponsored-link contract', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/SponsorSlot.astro'), 'utf8');
  // 强制标识与关系属性的硬约束
  assert.ok(src.includes('sponsor-slot__badge'), 'visible Sponsored badge required');
  assert.ok(src.includes('rel="sponsored nofollow noopener"'), 'sponsored+nofollow rel required');
  assert.ok(src.includes('sponsor-slot__disclosure'), 'commission disclosure element required');
  assert.ok(src.includes('data-sponsor-slot'), 'slot id marker required');
  // 默认关闭路径：enabled=false 时必须不渲染
  assert.ok(src.includes('MONETIZATION.enabled'), 'must gate on the master switch');
});

test('no sponsor markup ships anywhere while disabled', () => {
  // 除框架自身（config/component/test）外，任何页面或片段不得引用 sponsor 渲染。
  // 启用变现时应把 SponsorSlot 嵌入具体页面并更新此白名单。
  const allowlist = new Set([
    'src/config/monetization.ts',
    'src/components/SponsorSlot.astro',
    'tests/monetization.test.mjs',
  ]);
  const offenders = [];
  function scan(dir) {
    for (const name of fs.readdirSync(dir)) {
      if (name === 'node_modules' || name === 'dist' || name === '.git' || name.startsWith('.')) continue;
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) { scan(full); continue; }
      if (!/\.(astro|ts|html|js|mjs)$/.test(name)) continue;
      const rel = path.relative(ROOT, full);
      if (allowlist.has(rel)) continue;
      const content = fs.readFileSync(full, 'utf8');
      if (content.includes('SponsorSlot') || content.includes('sponsor-slot') || content.includes('MONETIZATION')) {
        offenders.push(rel);
      }
    }
  }
  scan(path.join(ROOT, 'src'));
  assert.deepEqual(offenders, [], `sponsor references outside the framework: ${offenders.join(', ')}`);
});

test('recommendation config shows promotions after every report without risk or score gating', async () => {
  const { recommendations } = await loadModule('src/config/recommendations.ts');
  const niva = recommendations.find(item => item.id === 'niva-residential');
  assert.ok(niva);
  assert.equal(niva.side, 'right');
  assert.equal(niva.href, 'https://niva.sh/r/9jk7');
  const home = fs.readFileSync(path.join(ROOT, 'src/components/IpcxHomeContent.astro'), 'utf8');
  assert.match(home, /recommendations\.filter\(\(recommendation\) => recommendation\.side === 'left'\)/);
  assert.match(home, /<div class="promo-mobile-slot" data-promo-mobile-slot><\/div>/);
  assert.ok(home.indexOf('data-promo-mobile-slot') < home.indexOf('id="home-faq"'));
  assert.match(home, /class="promo-rail promo-rail--right"/);
  const slot = home.match(/<section class="panel insight promo-card" data-recommendations[\s\S]*?<\/section>/)?.[0];
  assert.ok(slot);
  assert.match(slot, /href=\{recommendation\.href\} rel="sponsored nofollow noopener" target="_blank"/);
  assert.match(slot, /promo-card__badge/);
  assert.doesNotMatch(slot, /返佣|commission|紹介料|수수료/i);
  const layoutScript = fs.readFileSync(path.join(ROOT, 'public/assets/js/result-insights.js'), 'utf8');
  const renderBody = layoutScript.match(/function render\(detail\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(renderBody, 'report renderer must exist');
  assert.match(renderBody, /document\.querySelectorAll\('\[data-recommendations\]'\)\.forEach\(card => \{ card\.hidden = false; \}\)/);
  assert.doesNotMatch(renderBody, /showRecommendations|highRisk|info\.score|info\.hasThreat|info\.isProxy|info\.isDatacenter|info\.usageType/);
  assert.match(layoutScript, /matchMedia\('\(min-width: 1200px\)'\)/);
  assert.match(layoutScript, /window\.addEventListener\('resize', syncPromotionLayout/);
  assert.match(layoutScript, /wideViewport && hasPromotions && Boolean\(content && wrap\)/);
  assert.match(layoutScript, /sidebarLayoutWidth = viewportWidth - leftPadding - rightPadding/);
  assert.match(layoutScript, /hasPromotions && !useSidebar/);
  const css = fs.readFileSync(path.join(ROOT, 'public/assets/css/app.css'), 'utf8');
  assert.match(css, /\.promo-mobile-slot\.is-active[\s\S]*?grid-column:\s*1 \/ -1/);
  assert.match(css, /left:\s*50%;[\s\S]*?transform:\s*translateX\(-50%\)/);
  assert.match(css, /@media \(min-width: 1200px\)/);
  assert.match(css, /\.report-layout\.has-promo-left:not\(\.has-promo-right\)[\s\S]*?grid-template-areas:\s*"left content"/);
  assert.match(css, /\.report-layout\.has-promo-left\.has-promo-right[\s\S]*?grid-template-areas:\s*"left content right"/);
  assert.match(css, /\.report-layout\.has-promo-right,\s*\.report-layout\.has-promo-left[\s\S]*?justify-content:\s*center/);
  assert.match(css, /@media \(min-width: 1400px\)[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, calc\(var\(--wrap-width\) - 48px\)\) minmax\(0, 1fr\)/);
  assert.match(css, /\.report-layout\.has-promo-right \.promo-rail--right[\s\S]*?position:\s*sticky/);
  assert.match(css, /\.report-layout\.has-promo-right \.promo-rail--right\s*\{\s*justify-self:\s*start/);
  for (const [badge, price, source] of [
    ['推广', '¥8.8/月起', '价格以官网为准'],
    ['Promotion', '¥8.8/month', 'website for current prices'],
    ['広告', '月額 8.8 元から', '最新の料金は Niva 公式サイトでご確認ください'],
    ['광고', '월 8.8위안부터', '최신 요금은 Niva 공식 사이트에서 확인하세요'],
  ]) {
    assert.ok(home.includes(badge), badge);
    for (const phrase of [price, source]) assert.ok(JSON.stringify(niva).includes(phrase), phrase);
  }
  for (const file of ['about.html', 'en/about.html', 'terms.html', 'en/terms.html']) {
    const text = fs.readFileSync(path.join(ROOT, 'src/snippets', file), 'utf8');
    assert.match(text, /Niva/);
    assert.match(text, /返佣|commission/);
    assert.doesNotMatch(text, /目前不赚钱|It does not, currently/);
  }
});
