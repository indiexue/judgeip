import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTs } from './load-ts.mjs';

const { classifyOrigin, classifyIsp } = await loadTs('../src/lib/ipcx-lookup.ts');
const { assessServices } = await loadTs('../src/lib/platforms.ts');
const { SAMPLE_REPORT } = await loadTs('../src/lib/sample-report.ts');
const clean = { ...SAMPLE_REPORT, score: 95, hasThreat: false, isProxy: false, usageType: 'residential', isDatacenter: false, ipOrigin: classifyOrigin('US', 'US') };

test('origin compares actual registration and GeoIP countries and suppresses invalid values', () => {
  assert.deepEqual(classifyOrigin('us', 'US'), { status: 'native', rirCountry: 'US', geoCountry: 'US' });
  assert.deepEqual(classifyOrigin('JP', 'KR'), { status: 'broadcast', rirCountry: 'JP', geoCountry: 'KR' });
  for (const code of ['', 'EU', 'XX', 'ZZ', 'T1', 'USA']) {
    assert.equal(classifyOrigin(code, 'US'), null);
    assert.equal(classifyOrigin('US', code), null);
  }
});

test('ISP badge requires both upstream types and distinguishes one ISP from two', () => {
  assert.equal(classifyIsp(' ISP ', 'isp', false), 'dual');
  assert.equal(classifyIsp('isp', 'business', false), 'single');
  assert.equal(classifyIsp('business', 'isp', false), 'single');
  assert.equal(classifyIsp('hosting', 'hosting', true), 'hosting');
  assert.equal(classifyIsp('education', 'business', false), null);
  assert.equal(classifyIsp('', 'isp', false), null);
  assert.equal(classifyIsp('hosting', 'unknown', true), null);
});

test('service estimates respect regional limits and never turn missing evidence into a pass', () => {
  const services = assessServices(clean);
  assert.deepEqual(services.map(x => x.name), ['Claude', 'ChatGPT', 'Gemini', 'Grok', 'Netflix', 'TikTok']);
  assert.ok(services.every(x => !x.risk));
  for (const countryCode of ['CN', 'HK', 'RU', 'BY', 'IR']) {
    assert.equal(assessServices({ ...clean, countryCode })[0].reason, 'region');
  }
  assert.ok(assessServices({ ...clean, countryCode: 'CN' }).every(x => x.risk));
  assert.ok(assessServices({ ...clean, countryCode: '' }).every(x => x.reason === 'missing'));
  assert.ok(assessServices({ ...clean, score: null }).every(x => x.risk));
  assert.ok(assessServices({ ...clean, usageType: 'hosting' }).every(x => x.reason === 'hosting'));
  assert.equal(assessServices({ ...clean, score: 79 }).at(-1).reason, 'score');
  assert.equal(assessServices({ ...clean, ipOrigin: null }).at(-1).reason, 'missing');
  assert.deepEqual(assessServices({ ...clean, isBogon: true }), []);
});

test('MCP exposes the same strict country and ISP fields for checks and comparisons', async () => {
  const { handleMcpMessage } = await loadTs('../src/lib/mcp.ts');
  const ctx = { clientIp: '8.8.8.8', lookup: async ip => ({ ...clean, ip, ispClass: 'single' }) };
  const call = async (name, args) => (await handleMcpMessage({
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  }, ctx)).result.structuredContent;
  const one = await call('check_ip', { ip: clean.ip });
  assert.deepEqual(one, { ip: clean.ip, ipOrigin: clean.ipOrigin, ispClass: 'single' });
  const ips = [clean.ip, '1.1.1.1'];
  assert.deepEqual((await call('compare_ips', { ips })).reports, ips.map(ip => ({ ...one, ip })));
});

test('Radar coalesces same-ASN requests and briefly caches malformed answers without inventing percentages', async t => {
  const { lookupIpFull } = await loadTs('../src/lib/ipcx-lookup.ts');
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async input => {
    const url = String(input);
    if (url.includes('radar/http')) {
      calls++;
      return Response.json({ success: true, result: { summary_0: { bot: null, human: '100' } } });
    }
    if (url.includes('api.ipapi.is')) return Response.json({
      asn: { asn: 7922, country: 'US', type: 'isp' }, company: { type: 'isp' }, location: { country_code: 'US' },
    });
    return Response.json({});
  });
  const lookup = n => lookupIpFull('73.162.88.' + n, null, false, { radarToken: 'fixture' });
  const both = await Promise.all([lookup(16), lookup(17)]);
  for (const result of [...both, await lookup(18)]) {
    assert.equal(result.asnTraffic, null);
    assert.equal(result.ipOrigin, null, 'an ASN country alone is not an RIR country');
    assert.equal(result.ispClass, 'dual');
  }
  assert.equal(calls, 1);
});
