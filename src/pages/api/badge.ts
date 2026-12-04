/**
 * /api/badge — 可嵌入的小型 SVG 徽章（shields 风格）。
 * 用法：
 *   /api/badge?ip=1.1.1.1            指定 IP（缺省为访客自己）
 *   /api/badge                       访客自己
 *   &style=flat|dark                 浅色扁平（默认）/ 深色
 *   &mask=1                          脱敏显示 IP
 * README、论坛签名、文档里嵌一张，点过来就是完整报告——传播钩子。
 * 结果属于公共事实（非访客自身时）可缓存 10 分钟。
 */
import type { APIRoute } from 'astro';
import { extractVisitorIp, parseIp } from '../../lib/ip-utils';
import { lookupIpFull } from '../../lib/ipcx-lookup';
import { localizeLookup } from '../../lib/lookup-en';
import { getLang, pick } from '../../lib/i18n';
import { rateLimit, rateHeaders } from '../../lib/rate-limit';

function escXml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* 徽章文本宽度估算：ASCII 约 6.5px/char @11px，全角按 11px */
function textWidth(s: string): number {
  let n = 0;
  for (const ch of s) n += ch.charCodeAt(0) > 0xff ? 11 : 6.6;
  return Math.ceil(n);
}

const toneColors: Record<string, { light: string; dark: string }> = {
  good: { light: '#16a34a', dark: '#22c55e' },
  warn: { light: '#ca8a04', dark: '#eab308' },
  bad: { light: '#dc2626', dark: '#ef4444' },
  muted: { light: '#71717a', dark: '#a1a1aa' },
};

export const GET: APIRoute = async ({ request, url, locals }) => {
  const lang = getLang(locals);
  const t = (zh: string, en: string) => pick(lang, zh, en);
  const visitorIp = extractVisitorIp(request);

  const rate = rateLimit('report', visitorIp);
  if (!rate.ok) {
    return new Response(t('请求过于频繁，请稍后重试。', 'Too many requests. Try again later.'), {
      status: 429,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', ...rateHeaders(rate) },
    });
  }

  const rawIp = (url.searchParams.get('ip') || '').trim();
  const parsed = rawIp ? parseIp(rawIp) : null;
  if (rawIp && !parsed) {
    return new Response(t('IP 地址无效。', 'Invalid IP address.'), {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const targetIp = parsed ? parsed.normalized : visitorIp;
  const masked = url.searchParams.get('mask') === '1';
  const dark = url.searchParams.get('style') === 'dark';

  const cfMeta = (request as Request & { cf?: Record<string, unknown> }).cf || null;
  const info = localizeLookup(await lookupIpFull(targetIp, cfMeta, targetIp === visitorIp, null, { visitorIp }), lang);

  const displayIp = masked
    ? info.ip.includes(':')
      ? info.ip.split(':').slice(0, 2).join(':') + ':*:*'
      : info.ip.split('.').slice(0, 2).join('.') + '.*.*'
    : info.ip;

  /* 徽章文案：分数 + 等级 + 网络类型简称 */
  const toneKey =
    info.score === null ? 'muted' : info.scoreTone === 'good' ? 'good' : info.scoreTone === 'warn' ? 'warn' : 'bad';
  const colors = toneColors[toneKey];
  const valueColor = dark ? colors.dark : colors.light;

  const scorePart = info.score !== null ? `${info.score}` : '—';
  const rightText = info.isBogon
    ? t('保留地址', 'reserved')
    : info.score !== null
      ? `${scorePart} · ${info.grade}`
      : t('数据不足', 'no data');
  const leftText = dark ? `IP ${displayIp}` : displayIp;

  /* 三段式 shields 布局：左 IP 段 + 右分数段 */
  const pad = 8;
  const leftW = textWidth(leftText) + pad * 2;
  const rightW = textWidth(rightText) + pad * 2;
  const totalW = leftW + rightW;
  const height = 22;

  const bg = dark ? '#09090b' : '#f4f4f5';
  const leftBg = dark ? '#27272a' : '#52525b';
  const leftFg = '#fafafa';
  const rightBg = dark ? '#18181b' : '#e4e4e7';
  const rightFg = dark ? '#fafafa' : '#18181b';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${height}" viewBox="0 0 ${totalW} ${height}" role="img" aria-label="JudgeIP ${escXml(displayIp)}: ${escXml(rightText)}">
  <title>JudgeIP ${escXml(displayIp)} — ${escXml(rightText)} · judgeip.com</title>
  <clipPath id="r"><rect width="${totalW}" height="${height}" rx="4"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${totalW}" height="${height}" fill="${bg}"/>
    <rect width="${leftW}" height="${height}" fill="${leftBg}"/>
    <rect x="${leftW}" width="${rightW}" height="${height}" fill="${rightBg}"/>
  </g>
  <text x="${pad}" y="15" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="600" fill="${leftFg}">${escXml(leftText)}</text>
  <text x="${leftW + pad}" y="15" font-family="system-ui,-apple-system,sans-serif" font-size="11" font-weight="700" fill="${valueColor}">${escXml(rightText)}</text>
</svg>`;

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': targetIp === visitorIp || info.lookupStatus === 'limited' ? 'private, no-store' : 'public, max-age=600',
      'Access-Control-Allow-Origin': '*',
      ...rateHeaders(rate),
    },
  });
};
