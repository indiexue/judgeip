import type { APIRoute } from 'astro';
import { getLang } from '../lib/i18n';
import { MD_HEADERS, renderGuidesIndexMd } from '../lib/geo-markdown';

export const GET: APIRoute = async ({ locals }) => {
  const lang = getLang(locals);
  return new Response(renderGuidesIndexMd(lang), { status: 200, headers: MD_HEADERS });
};
