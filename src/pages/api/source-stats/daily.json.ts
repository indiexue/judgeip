import type { APIRoute } from 'astro';
import { getSourceStats } from '../../../lib/source-stats';

const JSON_TYPE = { 'Content-Type': 'application/json; charset=utf-8' };

/**
 * 按天的各源应答量序列（滚动 30 天），供研究者画时间序列图。
 * 与 /api/source-stats 同一份聚合数据的不同切片。
 */
export const GET: APIRoute = async () => {
  const stats = await getSourceStats();
  if (!stats) {
    return new Response(JSON.stringify({ ok: false, error: 'source_stats_unavailable' }), { status: 404, headers: JSON_TYPE });
  }
  return new Response(JSON.stringify({ ok: true, license: 'CC0-1.0', windowDays: stats.windowDays, daily: stats.daily }), {
    status: 200,
    headers: {
      ...JSON_TYPE,
      'Cache-Control': 'public, max-age=600',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
