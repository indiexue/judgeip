import type { APIRoute } from 'astro';
import { renderLlmsFullTxt } from '../lib/geo-markdown';

export const GET: APIRoute = async () => {
  return new Response(renderLlmsFullTxt(), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
