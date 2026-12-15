import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

function computeAssetVersion() {
  const hash = createHash('sha256');
  for (const rel of [
    'public/assets/css/app.css',
    'public/assets/css/liquid-glass.css',
    'public/assets/css/pixel.css',
    'public/assets/css/claude.css',
    'public/assets/css/guides.css',
    'public/assets/js/boot.js',
    'public/assets/js/claude.js',
    'public/assets/js/app.js',
    'public/assets/js/ip-search.js',
    'public/assets/js/result-insights.js',
    'public/assets/js/probe.js',
    'public/assets/js/stats.js',
    'public/assets/js/homenet.js',
    'public/assets/js/spa.js',
    'public/assets/js/home-retention.js',
    'public/assets/js/home-live.js',
  ]) {
    try {
      hash.update(readFileSync(new URL(`./${rel}`, import.meta.url)));
    } catch {}
  }
  return hash.digest('hex').slice(0, 10);
}

export default defineConfig({
  site: 'https://judgeip.com',
  output: 'server',
  session: false,
  adapter: cloudflare({
    imageService: 'passthrough',
    prerenderEnvironment: 'node',
  }),
  vite: {
    define: {
      __JUDGEIP_ASSET_VER__: JSON.stringify(computeAssetVersion()),
    },
  },
});
