import type { APIRoute } from 'astro';
import { getLiveServiceStatuses } from '../../lib/status-agg';

export const GET: APIRoute = async ({ request }) => {
  const url = new URL(request.url);
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'zh';
  const refresh = url.searchParams.get('refresh') === '1';
  const snapshot = await getLiveServiceStatuses(lang, refresh);

  return new Response(JSON.stringify(snapshot), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
};
