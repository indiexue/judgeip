import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTs } from './load-ts.mjs';

const NativeDate = globalThis.Date;
const START = NativeDate.parse('2026-11-20T12:00:00.000Z');
const TTL = 5 * 60 * 1000;
const COOLDOWN = 60 * 1000;
const iso = (time) => new NativeDate(time).toISOString();
const json = (body) => ({ ok: true, json: async () => body });
const healthy = () => ({
  status: { indicator: 'none' },
  components: [{ name: 'API', status: 'operational' }, { name: 'Dashboard', status: 'operational' }],
});
const flat = (snapshot) => snapshot.groups.flatMap((group) => group.items);
const find = (snapshot, id) => {
  const item = flat(snapshot).find((entry) => entry.id === id);
  assert.ok(item, `configured service ${id} exists`);
  return item;
};

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

// node:test runs these cases sequentially. Every case gets a fresh loadTs module
// and restores both globals, including when an assertion or import fails.
async function withSnapshot(run, initialResponder = () => json(healthy())) {
  const previous = { fetch: globalThis.fetch, Date: globalThis.Date };
  const clock = { now: START, advance(ms) { this.now += ms; } };
  const calls = [];
  let responder = initialResponder;
  class FakeDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return clock.now; }
  }
  globalThis.Date = FakeDate;
  globalThis.fetch = async (input, init) => {
    const call = { url: String(input), init };
    calls.push(call);
    return responder(call);
  };
  try {
    const module = await loadTs('../src/lib/status-agg.ts');
    return await run({
      ...module, clock, calls,
      respondWith(next) { responder = next; },
    });
  } finally {
    globalThis.fetch = previous.fetch;
    globalThis.Date = previous.Date;
  }
}

function mixed({ url }) {
  switch (new URL(url).hostname) {
    case 'status.claude.com':
      return json({ status: { indicator: 'none' }, components: [{ name: 'API', status: 'under_maintenance' }] });
    case 'groqstatus.com':
      return json({ status: { indicator: 'minor' }, components: [{ name: 'Inference', status: 'degraded_performance' }] });
    case 'status.cursor.com':
      return json({ status: { indicator: 'critical' }, components: [{ name: 'Editor', status: 'major_outage' }] });
    case 'www.cloudflarestatus.com':
      return json({});
    default:
      return json(healthy());
  }
}

function assertCounts(snapshot) {
  const items = flat(snapshot);
  assert.equal(snapshot.total, items.length);
  assert.equal(snapshot.okCount, items.filter((item) => item.tone === 'ok').length);
  assert.equal(snapshot.badCount, items.filter((item) => item.tone === 'warn' || item.tone === 'bad').length);
  assert.equal(snapshot.maintCount, items.filter((item) => item.tone === 'maint').length);
  assert.equal(snapshot.mutedCount, items.filter((item) => item.tone === 'muted').length);
  assert.equal(snapshot.okCount + snapshot.badCount + snapshot.maintCount + snapshot.mutedCount, snapshot.total);
  assert.deepEqual(snapshot.badItems.map((item) => item.id), items.filter((item) => item.tone === 'warn' || item.tone === 'bad').map((item) => item.id));
}

test('status snapshot partitions operational, outage, maintenance, and unavailable services', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, calls }) => {
    const result = await getLiveServiceStatuses();
    assertCounts(result);
    assert.equal(result.checkedAt, iso(START));
    assert.ok(result.okCount > 0);
    assert.equal(result.badCount, 2);
    assert.equal(result.maintCount, 1);
    assert.ok(result.mutedCount > 1, 'unreadable APIs and services without an API both count as no data');
    assert.equal(find(result, 'svc-openai').tone, 'ok');
    assert.equal(find(result, 'svc-claude').tone, 'maint');
    assert.equal(find(result, 'svc-groq').tone, 'warn');
    assert.equal(find(result, 'svc-cursor').tone, 'bad');
    assert.equal(find(result, 'svc-cloudflare').tone, 'muted');
    assert.equal(find(result, 'svc-perplexity').tone, 'muted');
    assert.ok(calls.length > 1);
    assert.equal(new Set(calls.map(({ url }) => url)).size, calls.length);
  }, mixed);
});

test('status snapshot stays cached until exactly five minutes without moving checkedAt', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, clock, calls }) => {
    const first = await getLiveServiceStatuses();
    const batchSize = calls.length;
    clock.advance(TTL - 1);
    const cached = await getLiveServiceStatuses();
    assert.equal(calls.length, batchSize);
    assert.equal(cached.checkedAt, first.checkedAt);
    assert.deepEqual(cached, first);
    clock.advance(1);
    const refreshed = await getLiveServiceStatuses();
    assert.equal(calls.length, batchSize * 2, 'the exact five-minute boundary expires the cache');
    assert.equal(refreshed.checkedAt, iso(START + TTL));
    assert.equal(first.checkedAt, iso(START), 'a new snapshot does not rewrite the old timestamp');
  });
});

test('status snapshot timestamp and five-minute TTL start when upstream collection completes', async () => {
  const gate = deferred();
  await withSnapshot(async ({ getLiveServiceStatuses, clock, calls }) => {
    const pending = getLiveServiceStatuses();
    clock.advance(25_000);
    gate.resolve();
    const first = await pending;
    const batchSize = calls.length;
    assert.equal(first.checkedAt, iso(START + 25_000));
    clock.advance(TTL - 1);
    assert.equal((await getLiveServiceStatuses()).checkedAt, first.checkedAt);
    assert.equal(calls.length, batchSize, 'slow upstream time does not consume the completed snapshot TTL');
    clock.advance(1);
    assert.equal((await getLiveServiceStatuses()).checkedAt, iso(START + 25_000 + TTL));
    assert.equal(calls.length, batchSize * 2);
  }, async () => { await gate.promise; return json(healthy()); });
});

test('concurrent cold Chinese and English status reads share one upstream batch', async () => {
  const gate = deferred();
  await withSnapshot(async ({ getLiveServiceStatuses, clock, calls }) => {
    const languages = ['zh', 'en', 'zh', 'en', 'zh', 'en'];
    const pending = languages.map((lang) => getLiveServiceStatuses(lang));
    const started = calls.length;
    const uniqueUrls = new Set(calls.map(({ url }) => url)).size;
    clock.advance(17_000);
    gate.resolve();
    const results = await Promise.all(pending);
    assert.ok(uniqueUrls > 1);
    assert.equal(started, uniqueUrls, 'no service is fetched twice while the first snapshot is in flight');
    assert.equal(calls.length, uniqueUrls);
    for (const [index, result] of results.entries()) {
      assert.equal(result.checkedAt, iso(START + 17_000));
      assert.equal(result.groups[0].title, languages[index] === 'en' ? 'AI services' : 'AI 服务');
      assertCounts(result);
    }
  }, async () => { await gate.promise; return json(healthy()); });
});

test('expired normal and forced reads deduplicate onto the same in-flight refresh', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, respondWith, clock, calls }) => {
    await getLiveServiceStatuses();
    const batchSize = calls.length;
    clock.advance(TTL);
    const gate = deferred();
    respondWith(async () => { await gate.promise; return json(healthy()); });
    const pending = [
      getLiveServiceStatuses('zh'),
      getLiveServiceStatuses('en', true),
      getLiveServiceStatuses('zh', true),
      getLiveServiceStatuses('en'),
    ];
    const started = calls.length;
    gate.resolve();
    const results = await Promise.all(pending);
    assert.equal(started, batchSize * 2);
    assert.equal(calls.length, batchSize * 2);
    assert.ok(results.every((result) => result.checkedAt === iso(START + TTL)));
  });
});

test('forced refresh bypasses TTL once, then observes the exact sixty-second cooldown', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, clock, calls }) => {
    const original = await getLiveServiceStatuses();
    const batchSize = calls.length;
    clock.advance(10_000);
    const forced = await getLiveServiceStatuses('zh', true);
    assert.equal(calls.length, batchSize * 2);
    assert.equal(forced.checkedAt, iso(START + 10_000));
    const immediate = await getLiveServiceStatuses('en', true);
    assert.equal(immediate.checkedAt, forced.checkedAt);
    clock.advance(COOLDOWN - 1);
    const coolingDown = await getLiveServiceStatuses('zh', true);
    assert.equal(coolingDown.checkedAt, forced.checkedAt);
    assert.equal(calls.length, batchSize * 2, 'clicks inside the cooldown neither fetch nor advance checkedAt');
    clock.advance(1);
    const allowed = await getLiveServiceStatuses('en', true);
    assert.equal(calls.length, batchSize * 3);
    assert.equal(allowed.checkedAt, iso(START + 10_000 + COOLDOWN));
    assert.equal(original.checkedAt, iso(START));
    assert.equal(forced.checkedAt, iso(START + 10_000));
  });
});

test('concurrent forced refreshes share a batch and cooldown starts at its completion', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, respondWith, clock, calls }) => {
    await getLiveServiceStatuses();
    const batchSize = calls.length;
    const gate = deferred();
    respondWith(async () => { await gate.promise; return json(healthy()); });
    clock.advance(10_000);
    const pending = ['zh', 'en', 'zh'].map((lang) => getLiveServiceStatuses(lang, true));
    const started = calls.length;
    clock.advance(20_000);
    gate.resolve();
    const results = await Promise.all(pending);
    assert.equal(started, batchSize * 2);
    assert.ok(results.every((result) => result.checkedAt === iso(START + 30_000)));
    clock.advance(COOLDOWN - 1);
    assert.equal((await getLiveServiceStatuses('zh', true)).checkedAt, results[0].checkedAt);
    assert.equal(calls.length, batchSize * 2);
    clock.advance(1);
    assert.equal((await getLiveServiceStatuses('zh', true)).checkedAt, iso(START + 30_000 + COOLDOWN));
    assert.equal(calls.length, batchSize * 3);
  });
});

test('English localization, including outage items, never contaminates the cached Chinese snapshot', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, clock, calls }) => {
    const chinese = await getLiveServiceStatuses('zh');
    const before = structuredClone(chinese);
    const batchSize = calls.length;
    clock.advance(45_000);
    const english = await getLiveServiceStatuses('en');
    assert.equal(english.checkedAt, chinese.checkedAt);
    assert.deepEqual(english.groups.map((group) => group.title), ['AI services', 'Cloud and network', 'Developer and collaboration']);
    assert.equal(find(english, 'svc-openai').tagText, 'Operational');
    assert.equal(find(english, 'svc-openai').note, 'All 2 components operational');
    assert.equal(find(english, 'svc-claude').tagText, 'Maintenance');
    assert.equal(find(english, 'svc-claude').note, 'Scheduled maintenance in progress');
    assert.equal(find(english, 'svc-cloudflare').tagText, 'No data');
    assert.equal(find(english, 'svc-cloudflare').note, 'Could not read the official status page this time');
    assert.equal(find(english, 'svc-perplexity').note, 'No public status API; click the name to open the official status page');
    assert.deepEqual(english.badItems.map((item) => item.tagText), ['Minor issue', 'Major outage']);
    assert.match(english.badItems[0].note, /^1 components affected:/);
    assertCounts(english);
    assert.deepEqual(chinese, before);
    assert.deepEqual(await getLiveServiceStatuses('zh'), before);
    assert.equal(calls.length, batchSize);
  }, mixed);
});

test('an English-first read still caches canonical Chinese status text', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, calls }) => {
    const english = await getLiveServiceStatuses('en');
    const batchSize = calls.length;
    const chinese = await getLiveServiceStatuses('zh');
    assert.equal(english.groups[0].title, 'AI services');
    assert.equal(chinese.groups[0].title, 'AI 服务');
    assert.equal(find(chinese, 'svc-claude').tagText, '维护中');
    assert.equal(find(chinese, 'svc-groq').tagText, '轻微故障');
    assert.equal(find(chinese, 'svc-cursor').tagText, '严重故障');
    assert.equal(chinese.checkedAt, english.checkedAt);
    assert.equal(calls.length, batchSize);
  }, mixed);
});

test('a wholly unreadable snapshot is entirely no-data, never operational or an outage', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, calls, clock }) => {
    const result = await getLiveServiceStatuses();
    assertCounts(result);
    assert.ok(result.total > 0);
    assert.equal(result.mutedCount, result.total);
    assert.equal(result.okCount, 0);
    assert.equal(result.badCount, 0);
    assert.equal(result.maintCount, 0);
    assert.deepEqual(result.badItems, []);
    assert.ok(flat(result).every((item) => item.tagText === '暂无数据'));
    const batchSize = calls.length;
    clock.advance(30_000);
    const english = await getLiveServiceStatuses('en');
    assert.ok(flat(english).every((item) => item.tagText === 'No data'));
    assert.equal(english.checkedAt, result.checkedAt);
    assert.equal(calls.length, batchSize, 'no-data results are snapshots too, not a per-read refetch loop');
  }, () => { throw new Error('fixture upstream unavailable'); });
});

test('maintenance-only data has its own count and is excluded from outages in both locales', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses }) => {
    for (const lang of ['zh', 'en']) {
      const result = await getLiveServiceStatuses(lang);
      assertCounts(result);
      assert.ok(result.maintCount > 0);
      assert.ok(result.mutedCount > 0, 'services without a public API remain no-data');
      assert.equal(result.okCount, 0);
      assert.equal(result.badCount, 0);
      assert.deepEqual(result.badItems, []);
      assert.equal(find(result, 'svc-openai').tagText, lang === 'en' ? 'Maintenance' : '维护中');
    }
  }, () => json({ status: { indicator: 'maintenance' }, components: [] }));
});

test('an outage alongside maintenance is still an outage, not maintenance-only', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses }) => {
    const result = await getLiveServiceStatuses();
    const item = find(result, 'svc-openai');
    assert.equal(item.tone, 'bad');
    assert.equal(result.maintCount, 0);
    assert.ok(result.badCount > 0);
    assertCounts(result);
    assert.match(item.note, /1 个组件异常：API/);
    assert.doesNotMatch(item.note, /Dashboard/);
  }, () => json({
    status: { indicator: 'maintenance' },
    components: [{ name: 'Dashboard', status: 'under_maintenance' }, { name: 'API', status: 'major_outage' }],
  }));
});

test('unreadable or malformed summaries cannot be counted as healthy', async (t) => {
  for (const [name, respond] of [
    ['null JSON', () => json(null)],
    ['empty JSON', () => json({})],
    ['unknown indicator', () => json({ status: { indicator: 'unrecognized' } })],
    ['non-array components', () => json({ status: { indicator: 'none' }, components: {} })],
    ['null component', () => json({ status: { indicator: 'none' }, components: [null] })],
    ['component missing its state', () => json({ status: { indicator: 'none' }, components: [{ name: 'API' }] })],
    ['unknown component state', () => json({ status: { indicator: 'none' }, components: [{ status: 'unknown' }] })],
    ['HTTP error', () => ({ ok: false, json: async () => healthy() })],
    ['invalid JSON body', () => ({ ok: true, json: async () => { throw new SyntaxError('fixture invalid JSON'); } })],
  ]) {
    await t.test(name, async () => {
      await withSnapshot(async ({ getLiveServiceStatuses }) => {
        const result = await getLiveServiceStatuses();
        assertCounts(result);
        assert.equal(result.mutedCount, result.total);
        assert.equal(result.okCount, 0);
        assert.equal(result.badCount, 0);
        assert.equal(result.maintCount, 0);
      }, respond);
    });
  }
});

test('fresh loadTs instances do not inherit a previous snapshot or force-refresh cooldown', async () => {
  await withSnapshot(async ({ getLiveServiceStatuses, calls, respondWith }) => {
    await getLiveServiceStatuses('zh', true);
    const batchSize = calls.length;
    respondWith(() => { throw new Error('second isolated module has a different upstream'); });
    const isolated = await loadTs('../src/lib/status-agg.ts');
    const result = await isolated.getLiveServiceStatuses('zh', true);
    assert.equal(calls.length, batchSize * 2);
    assert.equal(result.mutedCount, result.total);
    assert.equal(result.okCount, 0);
  });
});

test('status test fixtures restore fetch and Date even when a scenario throws', async () => {
  const previous = { fetch: globalThis.fetch, Date: globalThis.Date };
  await assert.rejects(withSnapshot(async ({ clock }) => {
    clock.advance(1234);
    assert.equal(Date.now(), START + 1234);
    assert.equal(new Date().getTime(), Date.now(), 'both wall-clock APIs use the same fake instant');
    assert.equal(new Date('2020-01-01T00:00:00Z').getTime(), NativeDate.parse('2020-01-01T00:00:00Z'));
    throw new Error('fixture failure');
  }), /fixture failure/);
  assert.equal(globalThis.fetch, previous.fetch);
  assert.equal(globalThis.Date, previous.Date);
});
