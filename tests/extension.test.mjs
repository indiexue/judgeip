// Chrome 插件与 /extension 落地页的完整性测试。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const EXT = path.join(ROOT, 'extension');
const HAN = /[一-鿿]/;

test('extension: manifest is valid MV3 with zero permissions and judgeip-only host access', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.default_locale, 'zh_CN');
  assert.deepEqual(manifest.permissions, [], 'extension must request zero permissions');
  assert.deepEqual(manifest.host_permissions, ['https://judgeip.com/*'], 'host access limited to judgeip.com');
  assert.ok(manifest.key, 'stable key required so dev installs and store builds share one ID');
  assert.equal(manifest.content_security_policy.extension_pages.includes("connect-src 'self' https://judgeip.com"), true, 'CSP must allow only judgeip.com API');
  for (const size of [16, 32, 48, 128]) {
    const icon = path.join(EXT, 'icons', `icon${size}.png`);
    assert.ok(fs.existsSync(icon), `missing icon${size}.png`);
    const buf = fs.readFileSync(icon);
    assert.equal(buf.readUInt32BE(16), size, `icon${size}.png width mismatch`);
  }
});

test('extension: popup uses no inline scripts/handlers (CSP) and only calls judgeip.com', () => {
  const html = fs.readFileSync(path.join(EXT, 'popup.html'), 'utf8');
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, 'inline <script> violates MV3 CSP');
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'inline event handlers violate MV3 CSP');
  const js = fs.readFileSync(path.join(EXT, 'popup.js'), 'utf8');
  assert.ok(js.includes('judgeip.com/api/v1/verdict'), 'popup must query the verdict API');
  assert.equal(/eval\(|new Function/.test(js), false, 'no eval in extension code');
  // 不得访问任何非 judgeip.com 的远端
  const urls = js.match(/https?:\/\/[^\s'"`)]+/g) || [];
  for (const u of urls) {
    assert.ok(u.startsWith('https://judgeip.com'), `unexpected remote in popup.js: ${u}`);
  }
});

test('extension: locales cover zh_CN and en with matching keys', () => {
  const zh = JSON.parse(fs.readFileSync(path.join(EXT, '_locales/zh_CN/messages.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(EXT, '_locales/en/messages.json'), 'utf8'));
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), 'locale key mismatch');
  assert.ok(zh.appName.message && en.appName.message);
  assert.equal(HAN.test(en.appDesc.message), false, 'en store description must not contain Han');
});

test('extension landing page: bilingual snippets, CSP-safe, downloads link present', () => {
  const zhHtml = fs.readFileSync(path.join(ROOT, 'src/snippets/extension.html'), 'utf8');
  const enHtml = fs.readFileSync(path.join(ROOT, 'src/snippets/en/extension.html'), 'utf8');
  assert.ok(fs.existsSync(path.join(ROOT, 'src/pages/extension.astro')), 'missing extension.astro');
  assert.equal(HAN.test(enHtml), false, 'en extension snippet contains Han');
  // /downloads/ 是语言无关资源，豁免 /en 前缀规则（与 /assets/ 同类）
  assert.equal(
    /(?:href|action)="\/(?!en(?:\/|[?"#])|assets\/|downloads\/)/.test(enHtml),
    false,
    'en extension snippet has unprefixed internal link'
  );
  assert.ok(zhHtml.includes('/downloads/judgeip-extension-'), 'zh page must link the zip download');
  assert.ok(enHtml.includes('/downloads/judgeip-extension-'), 'en page must link the zip download');
  assert.ok(zhHtml.includes('chrome://extensions/'), 'install instructions required');
  assert.equal(/<script\b|<style\b|\son[a-z]+\s*=/i.test(zhHtml), false, 'CSP violation in zh snippet');
  assert.equal(/<script\b|<style\b|\son[a-z]+\s*=/i.test(enHtml), false, 'CSP violation in en snippet');
  // zip 必须真实存在且与 manifest 版本一致
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  const zip = path.join(ROOT, 'public/downloads', `judgeip-extension-${manifest.version}.zip`);
  assert.ok(fs.existsSync(zip), `missing download zip for version ${manifest.version} — run node scripts/pack-extension.mjs and copy to public/downloads/`);
  // 页面截图资源存在
  assert.ok(fs.existsSync(path.join(ROOT, 'public/assets/img/extension-popup.png')), 'missing popup screenshot asset');
});

test('extension page registered in navigation surfaces', () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/layouts/IpcxLayout.astro'), 'utf8');
  const cmdkSrc = fs.readFileSync(path.join(ROOT, 'public/assets/js/cmdk.js'), 'utf8');
  const sitemapSrc = fs.readFileSync(path.join(ROOT, 'src/pages/sitemap.xml.ts'), 'utf8');
  const llmsSrc = fs.readFileSync(path.join(ROOT, 'src/lib/geo-markdown.ts'), 'utf8');
  const toolsZh = fs.readFileSync(path.join(ROOT, 'src/snippets/tools.html'), 'utf8');
  const toolsEn = fs.readFileSync(path.join(ROOT, 'src/snippets/en/tools.html'), 'utf8');
  assert.ok(layoutSrc.includes("'/extension'"), 'IpcxLayout missing /extension');
  assert.ok(cmdkSrc.includes("path: '/extension'"), 'cmdk.js missing /extension');
  assert.ok(sitemapSrc.includes("'/extension'"), 'sitemap missing /extension');
  assert.ok(llmsSrc.includes('/extension'), 'llms.txt missing /extension');
  assert.ok(toolsZh.includes('href="/extension"'), 'zh tools dir missing /extension');
  assert.ok(toolsEn.includes('href="/en/extension"'), 'en tools dir missing /en/extension');
});
