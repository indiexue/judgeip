import type { APIRoute } from 'astro';
import { getLang } from '../lib/i18n';
import { MD_HEADERS, renderApiDocsMd } from '../lib/geo-markdown';

export const GET: APIRoute = async ({ locals }) => {
  const lang = getLang(locals);
  return new Response(renderApiDocsMd(lang), { status: 200, headers: MD_HEADERS });
};
