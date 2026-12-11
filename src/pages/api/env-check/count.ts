import type { APIRoute } from 'astro';
import { getEdgeEnv } from '../../../lib/edge-env';
import { extractVisitorIp } from '../../../lib/ip-utils';
import { rateHeaders, rateLimit } from '../../../lib/rate-limit';

const UNKNOWN_COUNTRY = 'XX';
const TOP_REGIONS = 5;

interface RegionCount {
  country: string;
  count: number;
}

function currentDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function json(data: object, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export const GET: APIRoute = async () => {
  const db = getEdgeEnv().RANKINGS_DB;
  if (!db) return json({ ok: false, error: 'unavailable' }, 503);

  try {
    const day = currentDay();
    // One read keeps the total and ranking on the same snapshot.
    const { results } = await db.prepare(`
      SELECT country, count FROM env_check_counts
      WHERE day = ? ORDER BY count DESC, country ASC
    `).bind(day).all<RegionCount>();
    const total = results.reduce((sum, row) => sum + row.count, 0);
    const regions = results.filter((row) => row.country !== UNKNOWN_COUNTRY).slice(0, TOP_REGIONS);
    return json({ ok: true, day, total, regions });
  } catch {
    return json({ ok: false, error: 'unavailable' }, 503);
  }
};

export const POST: APIRoute = async ({ request }) => {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return json({ ok: false, error: 'forbidden_origin' }, 403);
  }

  const rate = rateLimit('env-check', extractVisitorIp(request));
  const headers = rateHeaders(rate);
  if (!rate.ok) {
    return json({ ok: false, error: 'rate_limited', retryAfter: rate.resetIn }, 429, headers);
  }

  const db = getEdgeEnv().RANKINGS_DB;
  if (!db) return json({ ok: false, error: 'unavailable' }, 503, headers);

  // Cloudflare supplies the region. The endpoint consumes no client payload.
  const cf = (request as Request & { cf?: { country?: unknown } }).cf;
  const code = typeof cf?.country === 'string' ? cf.country.toUpperCase() : '';
  const country = /^[A-Z]{2}$/.test(code) ? code : UNKNOWN_COUNTRY;
  try {
    await db.prepare(`
      INSERT INTO env_check_counts (day, country, count) VALUES (?, ?, 1)
      ON CONFLICT (day, country) DO UPDATE SET count = count + 1
    `).bind(currentDay(), country).run();
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', ...headers } });
  } catch {
    return json({ ok: false, error: 'unavailable' }, 503, headers);
  }
};
