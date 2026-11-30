import type { APIRoute } from 'astro';
import { localePath } from '../lib/i18n';
import { GUIDES } from '../lib/guides';

const GUIDE_ROUTES = GUIDES.map((g) => `/guides/${g.slug}`);

// 标杆 ASN 详情页：均具备完整静态档案 + BGP/RDAP 实时分析，优先收录覆盖大厂云、三网、家宽与典型 VPN/机房
const FEATURED_ASN_ROUTES = [
  '/asn/15169', // Google
  '/asn/13335', // Cloudflare
  '/asn/16509', // Amazon AWS
  '/asn/4134',  // China Telecom
  '/asn/4837',  // China Unicom
  '/asn/9808',  // China Mobile
  '/asn/7922',  // Comcast Residential
  '/asn/4713',  // NTT OCN
  '/asn/14061', // DigitalOcean
  '/asn/24940', // Hetzner
  '/asn/16276', // OVHcloud
  '/asn/9009',  // M247
];

const CORE_ROUTES = [
  '/',
  '/check',
  '/claude',
  '/ai',
  '/gpt',
  '/gemini',
  '/platforms',
  '/compare',
  '/egress',
  '/native-ip',
  '/residential-ip',
  '/tiktok-ip',
  '/webrtc',
  '/dnsleak',
  '/cloudflare',
  '/connectivity',
  '/cdn',
  '/split',
  '/ping',
  '/mtr',
  '/speedtest',
  '/dns-check',
  '/video-check',
  '/whois',
  '/asn',
  '/dns-tools',
  '/ip-calc',
  '/headers',
  '/fingerprint',
  '/card',
  '/status',
  '/tools',
  '/scoring',
  '/data',
  '/api-docs',
  '/privacy',
  '/terms',
  '/about',
  '/contact',
  '/pricing',
  '/guides',
  ...GUIDE_ROUTES,
  ...FEATURED_ASN_ROUTES,
];

export const GET: APIRoute = async () => {
  /* 每个页面中英文各一条，用 xhtml:link 互相标注另一种语言。没有可靠的内容更新时间，所以不写 lastmod */
  const urls = CORE_ROUTES.flatMap((path) => {
    const zh = `https://judgeip.com${path}`;
    const en = `https://judgeip.com${localePath(path, 'en')}`;
    const alternates = `
    <xhtml:link rel="alternate" hreflang="zh-CN" href="${zh}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${en}"/>`;
    return [zh, en].map(
      (loc) => `  <url>
    <loc>${loc}</loc>${alternates}
    <changefreq>daily</changefreq>
    <priority>${path === '/' ? '1.0' : '0.8'}</priority>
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
