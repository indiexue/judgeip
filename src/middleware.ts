import { defineMiddleware } from 'astro:middleware';
import { extractVisitorIp, parseIp } from './lib/ip-utils';
import { localePath, splitLocale } from './lib/i18n';
import { hasAsianLocales } from './lib/seo-locales';
import { lookupIpFull } from './lib/ipcx-lookup';
import { localizeLookup } from './lib/lookup-en';
import { rateHeaders, rateLimit } from './lib/rate-limit';
import { renderAnsiReport } from './lib/report-formats';
import { renderTextReport } from './lib/text-report';

const CLI_UA_REGEX = /^(curl|wget|httpie|xh|fetch|libcurl)\b/i;
/* 阻止爬虫落入动态参数 / 任意 IP 报告的无限组合陷阱（如 /compare?ips=...、/ip/...、/?ip=...） */
const CRAWLER_UA_REGEX = /(?:bot|crawl|spider|slurp|meta-externalagent|facebookexternalhit|bytespider|claudebot|gptbot|oai-searchbot|perplexitybot|amazonbot|ccbot|applebot|bingpreview|yandex|sogou|semrush|ahrefs|mj12|dotbot|petalbot|dataforseo|scrapy|headlesschrome|playwright|puppeteer)/i;
/* 只有一段、且只含 IP 地址字符的路径才交给 parseIp 判断，其余路径不受影响 */
const IP_PATH_REGEX = /^\/[0-9a-fA-F:.]+$/;

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

const TEXT_HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  ...SECURITY_HEADERS,
};

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Allows `curl judgeip.com` to immediately return the plain-text visitor IP (`1.2.3.4\n`)
 * without loading full HTML, while normal browsers render the web interface.
 * `curl judgeip.com/<ip>` returns a plain-text report for that IP.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url } = context;

  /* 仅规范化生产域名；一次跳到 HTTPS 主域，保留路径和参数，不影响本地开发。
     GET/HEAD 沿用 301，其他方法用 308，避免 API/MCP 的 POST 被改成 GET。 */
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  const isProductionHost = url.hostname === 'judgeip.com' || url.hostname === 'www.judgeip.com';
  if (isProductionHost && (url.protocol === 'http:' || url.hostname === 'www.judgeip.com')) {
    const canonical = new URL(url.toString());
    canonical.protocol = 'https:';
    canonical.hostname = 'judgeip.com';
    canonical.port = '';
    return new Response(null, {
      status: isRead ? 301 : 308,
      headers: { Location: canonical.toString(), ...SECURITY_HEADERS },
    });
  }

  const isHead = request.method === 'HEAD';
  const isCli =
    isRead && CLI_UA_REGEX.test(request.headers.get('user-agent') || '') && !(request.headers.get('accept') || '').includes('text/html');

  if (url.pathname === '/' && isCli) {
    return new Response(isHead ? null : `${extractVisitorIp(request)}\n`, { status: 200, headers: TEXT_HEADERS });
  }

  const locale = splitLocale(url.pathname);
  const asian = locale.lang === 'ja' || locale.lang === 'ko';
  const lang = locale.lang === 'en' ? 'en' : 'zh';
  const localizedPath = locale.path.replace(/\/$/, '') || '/';
  const path = asian ? (hasAsianLocales(localizedPath) ? localizedPath : url.pathname) : locale.path;

  /* 爬虫访问动态组合/任意 IP 查询页直接 403 止损，避免触发 SSR 与无限组合抓取陷阱 */
  const ua = request.headers.get('user-agent') || '';
  const isDynamicTrap =
    path.startsWith('/ip/') ||
    (path === '/compare' && url.searchParams.has('ips')) ||
    (path === '/' && (url.searchParams.has('ip') || url.searchParams.has('q'))) ||
    ((path === '/card' || path === '/platforms') && url.searchParams.has('ip'));
  if (isRead && isDynamicTrap && CRAWLER_UA_REGEX.test(ua)) {
    return new Response('Forbidden\n', {
      status: 403,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'public, max-age=86400',
        ...SECURITY_HEADERS,
      },
    });
  }

  /* /8.8.8.8 与 /en/8.8.8.8：命令行拿到纯文本报告，浏览器跳到完整报告页 */
  if (isRead && IP_PATH_REGEX.test(path)) {
    const parsed = parseIp(path.slice(1));
    if (parsed) {
      if (!isCli) return withSecurityHeaders(context.redirect(localePath(`/ip/${parsed.normalized}`, lang), 302));
      if (isHead) return new Response(null, { status: 200, headers: TEXT_HEADERS });
      const outLang = url.searchParams.get('lang') === 'en' ? 'en' : lang;
      const rate = rateLimit('report', extractVisitorIp(request));
      if (!rate.ok) {
        const wait = outLang === 'en' ? `Too many requests. Try again in ${rate.resetIn}s.` : `请求过于频繁，请在 ${rate.resetIn} 秒后重试。`;
        return new Response(`${wait}\n`, { status: 429, headers: { ...TEXT_HEADERS, ...rateHeaders(rate) } });
      }
      try {
        const info = localizeLookup(await lookupIpFull(parsed.normalized, null, false, null, { visitorIp: extractVisitorIp(request) }), outLang);
        if (info.lookupStatus === 'limited') {
          const retry = info.retryAfter || 60;
          const wait = outLang === 'en' ? `Too many lookups. Try again in ${retry}s.` : `查询过于频繁，请在 ${retry} 秒后重试。`;
          return new Response(`${wait}\n`, { status: 429, headers: { ...TEXT_HEADERS, 'Retry-After': String(retry) } });
        }
        /* 终端默认 ANSI 着色；?format=text 或 color=0/no 或 NO_COLOR 约定的环境变量
           经 x-no-color 头传入时回退纯文本（管道/日志场景） */
        const noColorParam = url.searchParams.get('color');
        const wantPlain =
          url.searchParams.get('format') === 'text' ||
          noColorParam === '0' ||
          noColorParam === 'no' ||
          request.headers.get('x-no-color') === '1';
        const body = wantPlain ? renderTextReport(info, outLang) : renderAnsiReport(info, outLang);
        return new Response(body, { status: 200, headers: { ...TEXT_HEADERS, ...rateHeaders(rate) } });
      } catch {
        return new Response(outLang === 'en' ? 'Lookup failed. Try again later.\n' : '查询失败，请稍后重试。\n', { status: 502, headers: TEXT_HEADERS });
      }
    }
  }

  if (locale.lang === 'ja' || locale.lang === 'ko') {
    if (!hasAsianLocales(path)) return withSecurityHeaders(new Response('Not found', { status: 404 }));
    context.locals.lang = locale.lang;
    return withSecurityHeaders(await next(path + url.search));
  }
  if (lang === 'en') {
    context.locals.lang = lang;
    return withSecurityHeaders(await next(path + url.search));
  }
  /* 改写后的请求若再次经过这里，不要把已定的 en 覆盖回 zh */
  if (!context.locals.lang) context.locals.lang = 'zh';
  return withSecurityHeaders(await next());
});
