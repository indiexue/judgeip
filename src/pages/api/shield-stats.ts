import type { APIRoute } from 'astro';
import { getEdgeEnv } from '../../lib/edge-env';
import { extractRequestAsn, getAsnShieldStats, normalizeAsn, recordAsnShieldOutcome } from '../../lib/asn-shield-stats';
import { extractVisitorIp } from '../../lib/ip-utils';
import { rateHeaders, rateLimit } from '../../lib/rate-limit';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
};

/**
 * GET /api/shield-stats?asn=13335
 * 返回该 ASN 近 30 天匿名聚合的 Cloudflare Turnstile 真实过盾率。
 */
export const GET: APIRoute = async ({ url }) => {
  const asn = normalizeAsn(url.searchParams.get('asn'));
  if (!asn) {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_asn' }), {
      status: 400,
      headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' },
    });
  }
  const env = getEdgeEnv();
  const stats = await getAsnShieldStats(asn, env.RANKINGS_DB ?? null);
  return new Response(JSON.stringify({ ok: true, stats }), {
    status: 200,
    headers: {
      ...JSON_HEADERS,
      'Cache-Control': 'public, max-age=120',
    },
  });
};

/**
 * POST /api/shield-stats
 * 仅用于记录客户端在真实 Turnstile 质询中收到 600xxx 风控拦截码的聚合计数。
 * ASN 严格取自 Cloudflare 边缘 request.cf.asn（不信任客户端提交的 ASN），并受同源与频率限制。
 */
export const POST: APIRoute = async ({ request }) => {
  const origin = request.headers.get('origin') || '';
  const reqOrigin = new URL(request.url).origin;
  if (origin && origin !== reqOrigin) {
    return new Response(JSON.stringify({ ok: false, error: 'forbidden_origin' }), {
      status: 403,
      headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' },
    });
  }

  const visitorIp = extractVisitorIp(request);
  const rate = rateLimit('report', visitorIp);
  if (!rate.ok) {
    return new Response(JSON.stringify({ ok: false, error: 'rate_limited', retryAfter: rate.resetIn }), {
      status: 429,
      headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store', ...rateHeaders(rate) },
    });
  }

  let body: Record<string, unknown> | null = null;
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = null;
  }

  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  if (!/^600\d{3}$/.test(code)) {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_code' }), {
      status: 400,
      headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' },
    });
  }

  const asn = extractRequestAsn(request);
  const env = getEdgeEnv();
  let recorded = false;
  let stats = null;
  if (asn && env.RANKINGS_DB) {
    recorded = await recordAsnShieldOutcome({ asn, outcome: 'challenge_fail' }, env.RANKINGS_DB);
    stats = await getAsnShieldStats(asn, env.RANKINGS_DB);
  }

  return new Response(JSON.stringify({ ok: true, recorded, stats }), {
    status: 200,
    headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store', ...rateHeaders(rate) },
  });
};
