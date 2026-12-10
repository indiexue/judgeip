import { getEdgeEnv } from './edge-env';
import type { HomeIpLookupResult } from './ipcx-lookup';

export const RESULT_CACHE_VERSION = 'lookup-v1-2026-12-02';
export const RESULT_CACHE_TTL_SECONDS = 12 * 60 * 60;

function key(ip: string): string {
  return `result:${RESULT_CACHE_VERSION}:${ip.toLowerCase()}`;
}

export async function readResultCache(ip: string): Promise<HomeIpLookupResult | null> {
  try {
    const value = await getEdgeEnv().IP_CACHE?.get(key(ip), 'json');
    return value && typeof value === 'object' ? value as HomeIpLookupResult : null;
  } catch {
    return null;
  }
}

export async function writeResultCache(ip: string, result: HomeIpLookupResult): Promise<void> {
  try {
    await getEdgeEnv().IP_CACHE?.put(key(ip), JSON.stringify(result), { expirationTtl: RESULT_CACHE_TTL_SECONDS });
  } catch {
    // Cache failures must not affect the lookup response.
  }
}
