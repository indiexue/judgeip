import type { APIRoute } from 'astro';
import { KNOWN_ASN_PROFILES } from '../lib/asn-intelligence';
import { GUIDES } from '../lib/guides';
import { COUNTRY_PROFILES } from '../lib/countries';
import { localePath } from '../lib/i18n';
import { hasAsianLocales } from '../lib/seo-locales';
import { aggregateCountryStats, hasEnoughCountrySample } from '../lib/country-stats';
import { readRankingSignals } from '../lib/ip-rankings';

interface SitemapEntry {
  path: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: string;
  lastmod?: string;
}

const GUIDE_ENTRIES: SitemapEntry[] = GUIDES.map((g) => ({
  path: `/guides/${g.slug}`,
  changefreq: 'monthly',
  priority: '0.8',
  lastmod: g.summaryEn && g.dateModified < '2026-12-12' ? '2026-12-12' : g.dateModified || g.datePublished,
}));

// 所有精选高置信度 ASN 档案页（按 ASN 号升序），均具备静态档案 + BGP/RDAP 实时分析
const CURATED_ASN_ENTRIES: SitemapEntry[] = Object.keys(KNOWN_ASN_PROFILES)
  .map((k) => Number(k))
  .filter((n) => Number.isFinite(n) && n > 0)
  .sort((a, b) => a - b)
  .map((asn) => ({
    path: `/asn/${asn}`,
    changefreq: 'monthly' as const,
    priority: '0.6',
  }));

// 按内容定位分级权重，覆盖全站全部可收录页面（中英文双向 hreflang + x-default）
const STATIC_COUNTRY_ENTRIES: SitemapEntry[] = COUNTRY_PROFILES.map(({ code }): SitemapEntry => ({
  path: `/country/${code.toLowerCase()}`, changefreq: 'monthly', priority: '0.7', lastmod: '2026-12-12',
}));

const CORE_ENTRIES: SitemapEntry[] = [
  // 首页
  { path: '/', changefreq: 'daily', priority: '1.0', lastmod: '2026-12-12' },

  // 核心体检 & AI 风控高价值着陆页
  { path: '/check', changefreq: 'daily', priority: '0.9' },
  { path: '/claude', changefreq: 'daily', priority: '0.9', lastmod: '2026-12-12' },
  { path: '/ai', changefreq: 'daily', priority: '0.9' },
  { path: '/gpt', changefreq: 'daily', priority: '0.9' },
  { path: '/gemini', changefreq: 'daily', priority: '0.9' },
  { path: '/platforms', changefreq: 'daily', priority: '0.9', lastmod: '2026-12-12' },
  { path: '/native-ip', changefreq: 'weekly', priority: '0.9' },
  { path: '/residential-ip', changefreq: 'weekly', priority: '0.9' },
  { path: '/tiktok-ip', changefreq: 'weekly', priority: '0.9' },
  { path: '/t', changefreq: 'weekly', priority: '0.9' },
  { path: '/guides', changefreq: 'weekly', priority: '0.9', lastmod: '2026-12-15' },

  // 平台场景检测落地页 /t/*
  { path: '/t/chatgpt-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/claude-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/gemini-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/paypal-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/stripe-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/wise-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/tiktok-shop-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/amazon-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/ebay-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/netflix-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/disney-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/reddit-ip', changefreq: 'weekly', priority: '0.8' },
  { path: '/t/x-ip', changefreq: 'weekly', priority: '0.8' },

  // 泄漏排查 / 核验工具页
  { path: '/compare', changefreq: 'weekly', priority: '0.8', lastmod: '2026-12-12' },
  { path: '/egress', changefreq: 'weekly', priority: '0.8' },
  { path: '/webrtc', changefreq: 'weekly', priority: '0.8' },
  { path: '/dnsleak', changefreq: 'weekly', priority: '0.8' },
  { path: '/whois', changefreq: 'weekly', priority: '0.8' },
  { path: '/asn', changefreq: 'weekly', priority: '0.8' },
  { path: '/ip-calc', changefreq: 'weekly', priority: '0.8' },
  { path: '/headers', changefreq: 'weekly', priority: '0.8' },
  { path: '/fingerprint', changefreq: 'weekly', priority: '0.8' },
  { path: '/card', changefreq: 'weekly', priority: '0.7' },
  { path: '/tools', changefreq: 'weekly', priority: '0.8' },
  { path: '/cdn', changefreq: 'monthly', priority: '0.6' },
  { path: '/cloudflare', changefreq: 'monthly', priority: '0.6' },
  { path: '/connectivity', changefreq: 'monthly', priority: '0.6' },
  { path: '/dns-check', changefreq: 'monthly', priority: '0.6' },
  { path: '/dns-tools', changefreq: 'monthly', priority: '0.6' },
  { path: '/mtr', changefreq: 'monthly', priority: '0.6' },
  { path: '/ping', changefreq: 'monthly', priority: '0.6' },
  { path: '/pricing', changefreq: 'weekly', priority: '0.6' },
  { path: '/speedtest', changefreq: 'monthly', priority: '0.6' },
  { path: '/split', changefreq: 'monthly', priority: '0.6' },
  { path: '/video-check', changefreq: 'monthly', priority: '0.6' },

  // 方法论 / 数据源 / API / 状态
  { path: '/scoring', changefreq: 'monthly', priority: '0.8' },
  { path: '/data', changefreq: 'monthly', priority: '0.8' },
  { path: '/data/sources', changefreq: 'daily', priority: '0.7' },
  { path: '/api-docs', changefreq: 'monthly', priority: '0.8', lastmod: '2026-12-12' },
  { path: '/status', changefreq: 'daily', priority: '0.6' },

  // 信任与法律页面
  { path: '/about', changefreq: 'monthly', priority: '0.5' },
  { path: '/contact', changefreq: 'monthly', priority: '0.5' },
  { path: '/privacy', changefreq: 'monthly', priority: '0.4' },
  { path: '/terms', changefreq: 'monthly', priority: '0.4' },

  // 专题指南 & 精选 ASN 目录
  ...GUIDE_ENTRIES,
  ...CURATED_ASN_ENTRIES,
];

export const GET: APIRoute = async () => {
  const rows = await readRankingSignals();
  const countryEntries = rows === null
    ? STATIC_COUNTRY_ENTRIES
    : COUNTRY_PROFILES
      .filter(({ code }) => hasEnoughCountrySample(aggregateCountryStats(rows, code)))
      .map(({ code }): SitemapEntry => ({
        path: `/country/${code.toLowerCase()}`, changefreq: 'monthly', priority: '0.7', lastmod: '2026-12-21',
      }));
  const entries = [...CORE_ENTRIES, ...countryEntries];
  /* 仅列出已有对应内容的语言版本及已知的编辑日期。 */
  const urls = entries.flatMap((entry) => {
    const zh = `https://judgeip.com${entry.path}`;
    const en = `https://judgeip.com${localePath(entry.path, 'en')}`;
    const alternates = `
    <xhtml:link rel="alternate" hreflang="zh-CN" href="${zh}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${en}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${zh}"/>`;
    /* 国家页保留四语路由与 hreflang，sitemap 维持现有国家页的中英文收录口径。
       本期新增的四篇指南才扩展到日文和韩文 URL，保持 sitemap 增量与工单预期一致。 */
    const asian = hasAsianLocales(entry.path) && !entry.path.startsWith('/country/') ? (['ja', 'ko'] as const) : [];
    const asianAlternates = asian.map((lang) => `\n    <xhtml:link rel="alternate" hreflang="${lang}" href="https://judgeip.com${localePath(entry.path, lang)}"/>`).join('');
    const lastmodTag = entry.lastmod ? `\n    <lastmod>${entry.lastmod}</lastmod>` : '';
    return [zh, en, ...asian.map((lang) => `https://judgeip.com${localePath(entry.path, lang)}`)].map(
      (loc) => `  <url>
    <loc>${loc}</loc>${alternates}${asianAlternates}${lastmodTag}
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
    );
  }).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
