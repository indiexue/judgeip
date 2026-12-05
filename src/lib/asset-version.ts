declare const __JUDGEIP_ASSET_VER__: string | undefined;

/**
 * Deterministic build-time content hash of core static CSS/JS assets.
 * Injected by Vite at build time so Cloudflare Workers isolates never rely
 * on module-scope clocks and browsers immediately pick up updated CSS/JS.
 */
export const ASSET_VER =
  typeof __JUDGEIP_ASSET_VER__ === 'string' && __JUDGEIP_ASSET_VER__
    ? __JUDGEIP_ASSET_VER__
    : 'dev';

export function withAssetVer(url: string): string {
  if (!url || !url.startsWith('/assets/') || url.includes('?')) return url;
  return `${url}?v=${ASSET_VER}`;
}
