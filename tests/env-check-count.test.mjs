import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { loadTs } from './load-ts.mjs';

// Replace the Workers binding only for the real edge-env module. D1 is represented
// by a statement double, so the tests open no port and apply no migration.
const workerStub = 'data:text/javascript,export const env = {}';
const edgeEnvUrl = new URL('../src/lib/edge-env.ts', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers' && context.parentURL === edgeEnvUrl) {
      return { url: workerStub, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
let GET, POST;
try {
  ({ GET, POST } = await loadTs('../src/pages/api/env-check/count.ts'));
} finally {
  hook.deregister();
}
const { env } = await import(workerStub);
const base = 'https://judgeip.com/api/env-check/count';

function fixture(rows = []) {
  const statements = [];
  let fail = false;
  env.RANKINGS_DB = {
    prepare(sql) {
      return { bind(...args) {
        statements.push({ sql, args });
        return {
          async run() { if (fail) throw new Error('unavailable'); },
          async all() {
            if (fail) throw new Error('unavailable');
            return { results: rows };
          },
        };
      } };
    },
  };
  return { statements, fail: () => { fail = true; } };
}

function post({ ip = '8.8.8.8', country, origin = 'https://judgeip.com' } = {}) {
  const request = new Request(base + '?country=US', {
    method: 'POST',
    headers: { origin, 'cf-connecting-ip': ip, 'cf-ipcountry': 'US' },
    body: JSON.stringify({ country: 'US', score: 42, fingerprint: 'test' }),
  });
  Object.defineProperty(request, 'cf', { value: { country } });
  return POST({ request });
}

test('POST atomically increments only the UTC day and edge-derived country and rejects a foreign origin', async () => {
  const { statements } = fixture();
  assert.equal((await post({ origin: 'https://example.net', country: 'JP' })).status, 403);
  assert.equal(statements.length, 0);
  const before = new Date().toISOString().slice(0, 10);
  assert.equal((await post({ country: 'jp' })).status, 204);
  const after = new Date().toISOString().slice(0, 10);
  assert.equal(statements.length, 1);
  const [{ sql, args }] = statements;
  assert.match(sql, /INSERT INTO env_check_counts \(day, country, count\)/);
  assert.match(sql, /ON CONFLICT \(day, country\) DO UPDATE SET count = count \+ 1/);
  assert.equal(args.length, 2);
  assert.ok([before, after].includes(args[0]));
  assert.equal(args[1], 'JP');

  assert.equal((await post({ country: 'T1' })).status, 204);
  assert.equal(statements[1].args[1], 'XX');
});

test('POST limits an IPv6 /64 to five writes per minute and sends Retry-After', async () => {
  const { statements } = fixture();
  for (let i = 1; i <= 5; i++) {
    const result = await post({ ip: '2001:4860:1:1::' + i, country: 'JP' });
    assert.equal(result.status, 204);
    assert.equal(result.headers.get('RateLimit-Remaining'), String(5 - i));
  }
  const denied = await post({ ip: '2001:4860:1:1::6', country: 'JP' });
  assert.equal(denied.status, 429);
  assert.ok(Number(denied.headers.get('Retry-After')) > 0);
  assert.equal(statements.length, 5);
});

test('GET uses a single snapshot for today’s total and the top five known regions', async () => {
  const rows = [
    { country: 'XX', count: 20 }, { country: 'US', count: 8 }, { country: 'JP', count: 5 },
    { country: 'DE', count: 3 }, { country: 'FR', count: 3 }, { country: 'AU', count: 2 },
    { country: 'TW', count: 1 },
  ];
  const { statements } = fixture(rows);
  const response = await GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.total, 42);
  assert.deepEqual(data.regions, rows.slice(1, 6));
  assert.equal(statements.length, 1);
  assert.deepEqual(statements[0].args, [data.day]);
  assert.match(statements[0].sql, /WHERE day = \? ORDER BY count DESC, country ASC/);

  fixture();
  const empty = await (await GET()).json();
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.regions, []);
});

test('missing or failing count storage returns unavailable without a fake count', async () => {
  delete env.RANKINGS_DB;
  assert.equal((await GET()).status, 503);
  assert.equal((await post({ ip: '9.9.9.9' })).status, 503);
  fixture().fail();
  assert.deepEqual(await (await GET()).json(), { ok: false, error: 'unavailable' });
  assert.equal((await post({ ip: '9.9.9.9' })).status, 503);
});
