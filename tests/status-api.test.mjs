import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

test('status API forwards only supported language and explicit refresh, with no HTTP cache', async () => {
  const source = await readFile(new URL('../src/pages/api/status.ts', import.meta.url), 'utf8');
  const code = stripTypeScriptTypes(source, { mode: 'transform' })
    .replace(/import\s*\{\s*getLiveServiceStatuses\s*\}\s*from\s*['"][^'"]+['"];?/, 'const getLiveServiceStatuses = async (lang, refresh) => ({ lang, refresh });');
  const { GET } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  for (const [query, lang, refresh] of [
    ['', 'zh', false], ['?lang=en', 'en', false], ['?lang=fr&refresh=true', 'zh', false], ['?lang=en&refresh=1', 'en', true],
  ]) {
    const response = await GET({ request: new Request('https://judgeip.com/api/status' + query) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await response.json(), { lang, refresh });
  }
});
