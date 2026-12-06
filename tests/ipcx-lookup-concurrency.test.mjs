import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { loadTs } from './load-ts.mjs';

const IP = '91.108.219.230';
const ASN = 4200003;
const KEYS = { radarToken: 'test-radar-token' };
const ENRICHMENTS = ['peeringdb', 'holder', 'radar'];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const registrant = (name, country) => ({
  roles: ['registrant'],
  vcardArray: ['vcard', [
    ['fn', {}, 'text', name],
    ['kind', {}, 'text', 'org'],
    ['adr', { cc: country }, 'text', ['', '', '', '', '', '', '']],
  ]],
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function gate() {
  return { started: deferred(), release: deferred(), read: deferred() };
}

// A deadline detects accidental serialization; no elapsed-time speedup is asserted.
async function within(promise, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), 5000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function upstream({ gates = {}, calls = [], asn = ASN } = {}) {
  const enrich = async (id, body, url) => {
    calls.push({ id, url });
    const pending = gates[id];
    if (!pending) return json(body);
    pending.started.resolve();
    await pending.release.promise;
    const response = json(body);
    const readJson = response.json.bind(response);
    response.json = async () => {
      const result = await readJson();
      pending.read.resolve();
      return result;
    };
    return response;
  };
  return async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'www.peeringdb.com') {
      return enrich('peeringdb', { data: [{ name: 'Fixture Academic Net', info_type: 'Educational/Research' }] }, url.href);
    }
    if (url.pathname.startsWith('/autnum/')) {
      return enrich('holder', { entities: [registrant('Fixture Holder', 'US')], events: [{ eventAction: 'registration', eventDate: '2010-01-01T00:00:00Z' }] }, url.href);
    }
    if (url.hostname === 'api.cloudflare.com') {
      return enrich('radar', { success: true, result: { summary_0: { human: '57.8', bot: '42.2' } } }, url.href);
    }
    if (url.hostname === 'api.ipapi.is') {
      return json({
        ip: IP,
        is_datacenter: false,
        is_proxy: false,
        is_vpn: false,
        is_tor: false,
        company: { name: 'Fixture Access' },
        asn: { ...(asn ? { asn: 7922 } : {}), org: 'Fixture Access' },
        location: { country_code: 'US', continent: 'NA' },
      });
    }
    if (url.hostname === 'api.ipquery.io') return json({});
    if (url.hostname === 'proxycheck.io') return json({ status: 'ok', [IP]: { proxy: 'no', risk: 0 } });
    if (url.hostname === 'internetdb.shodan.io') return json({ ports: [], tags: [], vulns: [], hostnames: [] });
    if (url.pathname.includes('/whois/')) return json({ data: { authorities: ['RIPE'], records: [[{ key: 'country', value: 'US' }]] } });
    if (url.pathname.includes('/network-info/')) return json({ data: asn ? { prefix: '91.108.216.0/22', asns: [String(asn)] } : {} });
    if (url.pathname.includes('/reverse-dns-ip/')) return json({ data: { result: ['host.example.test'] } });
    if (url.pathname.startsWith('/ip/')) return json({ entities: [registrant('Fixture Registry', 'LV')] });
    if (url.pathname.includes('/rpki-validation/')) return json({ data: { status: 'valid' } });
    if (url.pathname === '/dns-query') return json({ Status: 3, Authority: [{ type: 6 }] });
    if (url.pathname.startsWith('/assets/data/')) return json({}, 404);
    throw new Error(`Unexpected test upstream: ${url.href}`);
  };
}

async function withFetch(fetcher, run) {
  const previous = globalThis.fetch;
  globalThis.fetch = fetcher;
  try {
    const mod = await loadTs('../src/lib/ipcx-lookup.ts');
    return await run(mod);
  } finally {
    globalThis.fetch = previous;
  }
}

// Compare every returned field, excluding only the wall-clock display/check times.
const stable = (result) => JSON.parse(JSON.stringify(result, function (key, value) {
  return ['checkedAt', 'localTimeHm', 'ms'].includes(key) || (key === 'value' && this.field === 'checkedAt') ? '<time>' : value;
}));

test('independent ASN enrichments overlap and each may finish last without changing the result', async (t) => {
  const reference = await withFetch(upstream(), ({ lookupIpFull }) => lookupIpFull(IP, null, false, KEYS));
  assert.equal(reference.asn, ASN, 'the single BGP origin overrides the stale upstream ASN');
  assert.equal(reference.usageType, 'education', 'PeeringDB participates in classification');
  assert.ok(reference.factors.find((factor) => factor.key === 'network').evidence.some((item) => item.source === 'PeeringDB'));
  assert.ok(reference.factors.find((factor) => factor.key === 'native').evidence.some((item) => item.field === `AS${ASN} registrant` && item.value === 'Fixture Holder (US) · registered 2010-01-01'));
  assert.deepEqual(reference.asnTraffic, { asn: ASN, human: 57.8, bot: 42.2, dateRange: '7d' });

  for (const last of ENRICHMENTS) {
    await t.test(`${last} may finish last without serializing or losing evidence`, async () => {
      const gates = Object.fromEntries(ENRICHMENTS.map((id) => [id, gate()]));
      const calls = [];
      await withFetch(upstream({ gates, calls }), async ({ lookupIpFull, STREAM_SOURCES }) => {
        let pending;
        let settled = false;
        const events = [];
        try {
          pending = lookupIpFull(IP, null, false, KEYS, { onSource: (event) => events.push(event) });
          pending.then(() => { settled = true; }, () => { settled = true; });
          await within(Promise.all(ENRICHMENTS.map((id) => gates[id].started.promise)), 'all three ASN requests must start before any response is released');
          assert.deepEqual(calls.map(({ id }) => id).sort(), [...ENRICHMENTS].sort());
          for (const { id, url } of calls) {
            assert.equal(id === 'holder' ? Number(new URL(url).pathname.split('/').pop()) : Number(new URL(url).searchParams.get('asn')), ASN);
          }

          const earlier = ENRICHMENTS.filter((id) => id !== last);
          for (const id of earlier) gates[id].release.resolve();
          await within(Promise.all(earlier.map((id) => gates[id].read.promise)), 'released enrichment responses must be consumed');
          await setImmediate();
          assert.equal(settled, false, `the query must still await ${last}`);
          assert.equal(events.some((event) => event.id === 'peeringdb'), false, 'the enrichment source event waits for all enrichments');

          gates[last].release.resolve();
          const result = await within(pending, 'lookup must finish after the last enrichment');
          assert.deepEqual(stable(result), stable(reference), 'completion order changes neither scoring nor returned fields');
          assert.deepEqual(events.map(({ id }) => id).sort(), STREAM_SOURCES.map(({ id }) => id).sort(), 'every source reports completion');
          assert.equal(events.find((event) => event.id === 'peeringdb').status, 'ok');
        } finally {
          for (const pendingGate of Object.values(gates)) pendingGate.release.resolve();
          if (pending) await pending.catch(() => {});
        }
      });
    });
  }
});

test('ASN enrichment eligibility is unchanged for missing keys, curated ASNs, and missing ASNs', async (t) => {
  for (const scenario of [
    { name: 'no Radar key', asn: ASN, keys: {}, expected: ['holder', 'peeringdb'] },
    { name: 'curated ASN', asn: 7922, keys: KEYS, expected: ['radar'] },
    { name: 'missing ASN', asn: null, keys: KEYS, expected: [] },
  ]) {
    await t.test(scenario.name, async () => {
      const calls = [];
      const info = await withFetch(upstream({ asn: scenario.asn, calls }), ({ lookupIpFull }) => lookupIpFull(IP, null, false, scenario.keys));
      assert.deepEqual(calls.map(({ id }) => id).sort(), scenario.expected);
      assert.equal(info.asn, scenario.asn);
      if (!scenario.expected.includes('radar')) assert.equal(info.asnTraffic, null);
    });
  }
});

test('concurrent self lookups keep their own Cloudflare metadata', async () => {
  await withFetch(upstream(), async ({ lookupIpFull }) => {
    const metadata = [
      { country: 'JP', city: 'Tokyo', timezone: 'Asia/Tokyo' },
      { country: 'DE', city: 'Berlin', timezone: 'Europe/Berlin' },
    ];
    const results = await Promise.all(metadata.map((cf) => lookupIpFull(IP, cf, true)));
    for (const [index, info] of results.entries()) {
      assert.equal(info.countryCode, metadata[index].country);
      assert.equal(info.city, metadata[index].city);
      assert.equal(info.timezone, metadata[index].timezone);
      assert.ok(info.factors.find((factor) => factor.key === 'native').evidence.some((item) => item.source === 'Cloudflare' && item.value === metadata[index].country));
    }
  });
});
