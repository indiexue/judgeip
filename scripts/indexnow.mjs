import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const host = 'judgeip.com';
const origin = `https://${host}`;
const key = '1f6a24bc58374b2d8910e17c968a50fd';
const endpoint = 'https://api.indexnow.org/indexnow';

export function sitemapUrls(xml) {
  const urls = Array.from(xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g), ([, value]) =>
    value.replace(/&(?:amp|lt|gt|apos|quot);/g, (entity) =>
      ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&apos;': "'", '&quot;': '"' })[entity]));
  if (urls.length === 0 || urls.some((url) => new URL(url).origin !== origin)) {
    throw new Error('Expected a URL sitemap containing only https://judgeip.com URLs.');
  }
  return [...new Set(urls)];
}

export async function submitIndexNow(urlList, request = fetch) {
  const keyLocation = `${origin}/${key}.txt`;
  for (let start = 0; start < urlList.length; start += 10_000) {
    const batch = urlList.slice(start, start + 10_000);
    const response = await request(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key, keyLocation, urlList: batch }),
    });
    console.log(`IndexNow HTTP ${response.status} (${batch.length} URLs)`);
    if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
  }
}

async function main() {
  const source = process.argv[2];
  const xml = source ? await readFile(source, 'utf8') : await fetch(`${origin}/sitemap.xml`).then((response) => {
    if (!response.ok) throw new Error(`Sitemap HTTP ${response.status}`);
    return response.text();
  });
  await submitIndexNow(sitemapUrls(xml));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
