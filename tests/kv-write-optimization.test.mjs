import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadTs } from './load-ts.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('IP_CACHE only stores complete, non-self results for 24 hours', async () => {
  const { RESULT_CACHE_TTL_SECONDS, RESULT_CACHE_VERSION, isCacheableResult } = await loadTs('../src/lib/result-cache.ts');
  assert.equal(RESULT_CACHE_TTL_SECONDS, 24 * 60 * 60);
  assert.equal(RESULT_CACHE_VERSION, 'lookup-v2-2026-12-13');
  assert.equal(isCacheableResult({ lookupStatus: 'complete' }), true);
  for (const lookupStatus of ['partial', 'unavailable', 'limited']) {
    assert.equal(isCacheableResult({ lookupStatus }), false);
  }

  const lookup = fs.readFileSync(path.join(ROOT, 'src/lib/ipcx-lookup.ts'), 'utf8');
  assert.match(lookup, /finalResult\.lookupStatus === 'complete' && !isSelf/);
  assert.match(lookup, /edgeCached\.lookupStatus === 'complete'.*!isSelf/);
});

test('quota circuit persistence is limited to a transition into cooldown', async () => {
  const { shouldPersistQuotaCooldown } = await loadTs('../src/lib/ipcx-lookup.ts');
  assert.equal(shouldPersistQuotaCooldown(undefined, 1000), true);
  assert.equal(shouldPersistQuotaCooldown({ coolUntil: 1000 }, 999), false);
  assert.equal(shouldPersistQuotaCooldown({ coolUntil: 1000 }, 1000), true);
  assert.equal(shouldPersistQuotaCooldown({ coolUntil: 1000 }, 1001), true);
});

test('all rate limits remain isolate-memory counters without KV writes', () => {
  const rateLimit = fs.readFileSync(path.join(ROOT, 'src/lib/rate-limit.ts'), 'utf8');
  assert.match(rateLimit, /const buckets = new Map/);
  assert.doesNotMatch(rateLimit, /\.put\(|IP_CACHE|CIRCUIT_CACHE/);
});
