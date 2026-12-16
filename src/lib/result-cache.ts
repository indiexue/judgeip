import type { HomeIpLookupResult } from './ipcx-lookup';

export const RESULT_CACHE_VERSION = 'lookup-v2-2026-12-13';
export const RESULT_CACHE_TTL_SECONDS = 24 * 60 * 60;

export function isCacheableResult(result: Pick<HomeIpLookupResult, 'lookupStatus'>): boolean {
  return result.lookupStatus === 'complete';
}

function key(ip: string): string {
  return `result:${RESULT_CACHE_VERSION}:${ip.toLowerCase()}`;
}

export async function readResultCache(ip: string): Promise<HomeIpLookupResult | null> {
  try {
    if (!globalThis.caches) return null;
    const { getEdgeEnv } = await import('./edge-env');
    const value = await getEdgeEnv().IP_CACHE?.get(key(ip), 'json');
    return value && typeof value === 'object' ? value as HomeIpLookupResult : null;
  } catch {
    return null;
  }
}

export async function writeResultCache(ip: string, result: HomeIpLookupResult): Promise<void> {
  if (!isCacheableResult(result)) return;
  try {
    if (!globalThis.caches) return;
    const { getEdgeEnv } = await import('./edge-env');
    await getEdgeEnv().IP_CACHE?.put(key(ip), JSON.stringify(result), { expirationTtl: RESULT_CACHE_TTL_SECONDS });
  } catch {
    // Cache failures must not affect the lookup response.
  }
}
