import type { APIRoute } from 'astro';
import { getSourceStats } from '../../lib/source-stats';

const JSON_TYPE = { 'Content-Type': 'application/json; charset=utf-8' };

/**
 * 数据源开放观测：滚动 30 天各上游的应答率、GeoIP 分歧率、类型判定分歧率与风险标记计数。
 * 全部是按 (UTC 日期, 源) 的聚合计数器，不包含任何 IP 或可定位到单次查询的信息。
 * 数据不可用时返回 404；公开数据，缓存 10 分钟，允许跨域（研究引用友好）。
 */
export const GET: APIRoute = async () => {
  const stats = await getSourceStats();
  if (!stats) {
    return new Response(JSON.stringify({ ok: false, error: 'source_stats_unavailable' }), { status: 404, headers: JSON_TYPE });
  }
  return new Response(
    JSON.stringify({
      ok: true,
      methodology: 'https://judgeip.com/data/sources',
      license: 'CC0-1.0',
      ...stats,
    }),
    {
      status: 200,
      headers: {
        ...JSON_TYPE,
        'Cache-Control': 'public, max-age=600',
        'Access-Control-Allow-Origin': '*',
      },
    },
  );
};
