import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadTs } from './load-ts.mjs';

const HAN_RE = /[一-鿿]/;

function buildIpsumBuffer(ips, lists = 3, date = Date.now()) {
  const sorted = ips
    .map((ip) => ip.split('.').reduce((acc, part) => (acc * 256) + Number(part), 0))
    .sort((a, b) => a - b);
  const buffer = new ArrayBuffer(16 + sorted.length * 5);
  const view = new DataView(buffer);
  view.setUint32(0, 0x4950534d);
  view.setFloat64(4, date);
  view.setUint32(12, sorted.length);
  for (let i = 0; i < sorted.length; i++) {
    view.setUint32(16 + i * 5, sorted[i]);
    view.setUint8(20 + i * 5, lists);
  }
  return buffer;
}

test('P0: detectAsnSelfConflict flags fake residential/ISP ASNs when independent feeds say hosting', async () => {
  const { detectAsnSelfConflict } = await loadTs('../src/lib/asn-intelligence.ts');

  const conflict = detectAsnSelfConflict({
    asn: 399999,
    isp: 'Fake Residential Broadband ISP',
    org: 'Fake Home Fiber',
    peeringDbType: 'Cable/DSL/ISP',
    independentHostingVotes: [true, true, false],
    radarBotPct: 78,
  });
  assert.ok(conflict);
  assert.equal(conflict.severity, 'bad');
  assert.equal(conflict.selfClaim, 'isp');
  assert.ok(conflict.independentDcShare >= 0.5);
  assert.ok(!HAN_RE.test(conflict.summaryEn), 'English conflict summary must not contain Chinese');

  // Curated residential carrier (Comcast AS7922) is exempt from false-positive conflict
  const curated = detectAsnSelfConflict({
    asn: 7922,
    isp: 'Comcast Cable Communications',
    org: 'Comcast',
    peeringDbType: 'Cable/DSL/ISP',
    independentHostingVotes: [true, true],
    radarBotPct: 10,
  });
  assert.equal(curated, null);

  // Reverse mismatch: org name looks hosting but independent DBs overwhelmingly see non-hosting
  const reverse = detectAsnSelfConflict({
    asn: 399998,
    isp: 'CloudFiber Access LLC',
    org: 'CloudFiber Hosting',
    peeringDbType: null,
    independentHostingVotes: [false, false, false],
    radarBotPct: null,
  });
  assert.ok(reverse);
  assert.equal(reverse.severity, 'warn');
  assert.ok(!HAN_RE.test(reverse.summaryEn), `Unexpected Chinese in reverse.summaryEn: ${reverse.summaryEn}`);
});

test('P0: computeAsnTrust grants up to 25% soft-flag relief only on corroborated low-bot consumer ASNs', async () => {
  const { computeAsnTrust } = await loadTs('../src/lib/asn-intelligence.ts');

  const highTrust = computeAsnTrust({
    asn: 7922,
    usage: 'residential',
    leasedRange: false,
    hasConflict: false,
    asnAgeDays: 365 * 20,
    radarBotPct: 8,
    opposingCleanVotes: 3,
  });
  assert.ok(highTrust.relief > 0 && highTrust.relief <= 0.25);
  assert.ok(!HAN_RE.test(highTrust.basisEn));

  // Leased ranges and conflicted ASNs get zero relief
  assert.equal(
    computeAsnTrust({
      asn: 7922,
      usage: 'residential',
      leasedRange: true,
      hasConflict: false,
      asnAgeDays: 365 * 20,
      radarBotPct: 5,
      opposingCleanVotes: 4,
    }).relief,
    0,
  );
  assert.equal(
    computeAsnTrust({
      asn: 7922,
      usage: 'residential',
      leasedRange: false,
      hasConflict: true,
      asnAgeDays: 365 * 20,
      radarBotPct: 5,
      opposingCleanVotes: 4,
    }).relief,
    0,
  );
  // Datacenter/hosting ASNs never get trust relief
  assert.equal(
    computeAsnTrust({
      asn: 14061,
      usage: 'hosting',
      leasedRange: false,
      hasConflict: false,
      asnAgeDays: 365 * 10,
      radarBotPct: 5,
      opposingCleanVotes: 4,
    }).relief,
    0,
  );
});

test('P0: classifyDeviceSharing distinguishes address === 0 as unobserved rather than dedicated', async () => {
  const { classifyDeviceSharing } = await loadTs('../src/lib/asn-intelligence.ts');

  const unobserved = classifyDeviceSharing({ address: 0, subnet: 12 });
  assert.ok(unobserved);
  assert.equal(unobserved.tier, 'unobserved');
  assert.equal(unobserved.address, 0);
  assert.match(unobserved.label, /未见/);
  assert.ok(!HAN_RE.test(unobserved.labelEn + unobserved.noteEn));

  const busySubnet = classifyDeviceSharing({ address: 0, subnet: 620 });
  assert.ok(busySubnet);
  assert.equal(busySubnet.tier, 'subnet_busy');
  assert.ok(!HAN_RE.test(busySubnet.labelEn + busySubnet.noteEn));

  const likely = classifyDeviceSharing({ address: 6, subnet: 90 });
  assert.ok(likely);
  assert.equal(likely.tier, 'shared_likely');

  const crowded = classifyDeviceSharing({ address: 45, subnet: 500 });
  assert.ok(crowded);
  assert.equal(crowded.tier, 'crowded');

  assert.equal(classifyDeviceSharing(null), null);
});

test('P2: countIpsumSubnetNeighbors counts /24 threat neighbors using sorted binary bounds', async () => {
  const { parseIpsumIndex, countIpsumSubnetNeighbors } = await loadTs('../src/lib/reputation-feeds.ts');

  const base = [];
  for (let i = 0; i < 1000; i++) {
    base.push(`11.0.${Math.floor(i / 256)}.${i % 256}`);
  }
  base.push('203.0.113.10', '203.0.113.11', '203.0.113.200', '203.0.114.1');
  const parsed = parseIpsumIndex(buildIpsumBuffer(base, 4));
  assert.ok(parsed);

  // Target IP itself is excluded from neighbor count
  const hitSelf = countIpsumSubnetNeighbors(parsed, '203.0.113.10');
  assert.deepEqual(hitSelf, { subnet: '203.0.113.0/24', neighbors: 2, selfListed: true });

  const cleanSelf = countIpsumSubnetNeighbors(parsed, '203.0.113.99');
  assert.deepEqual(cleanSelf, { subnet: '203.0.113.0/24', neighbors: 3, selfListed: false });

  const cleanSubnet = countIpsumSubnetNeighbors(parsed, '198.51.100.5');
  assert.deepEqual(cleanSubnet, { subnet: '198.51.100.0/24', neighbors: 0, selfListed: false });

  assert.equal(countIpsumSubnetNeighbors(parsed, '2001:db8::1'), null);
});

test('P2: GEO_FAMILY deduplicates upstream MaxMind/GeoLite2 providers in geo consensus', async () => {
  const { computeGeoConsensus, weightedEvidence } = await loadTs('../src/lib/ipcx-lookup.ts');

  // Three MaxMind-family entries (US) vs two independent families (SG) -> deduplicated 1 family US vs 2 families SG
  const res = computeGeoConsensus([
    { source: 'cloudflare', country: 'US' },
    { source: 'maxmind', country: 'US' },
    { source: 'geojs', country: 'US' },
    { source: 'ip2location', country: 'SG' },
    { source: 'dbip', country: 'SG' },
  ]);
  assert.ok(res);
  assert.equal(res.familiesTotal, 3);
  assert.equal(res.country, 'SG');
  assert.equal(res.familiesAgreed, 2);

  // Weighted evidence E = H / (H + N) excludes nulls and boosts direct observations
  const ev = weightedEvidence([
    { value: null, weight: 0.9 },
    { value: false, weight: 0.7 },
    { value: true, weight: 0.9, direct: true },
  ]);
  assert.equal(ev.count, 2);
  assert.ok(ev.ratio > 0.9, `Direct observation should outweigh single soft clean vote, got ${ev.ratio}`);
});

test('P0/P1/P2 end-to-end: lookupIpFull produces quantified scenes, riskChecks, sourceDetails, deviceSharing, subnetNeighbors, and clean EN localization', async () => {
  const { lookupIpFull } = await loadTs('../src/lib/ipcx-lookup.ts');
  const { localizeLookup } = await loadTs('../src/lib/lookup-en.ts');
  const { renderTextReport } = await loadTs('../src/lib/text-report.ts');

  // Use a routable public IP (not RFC 5737 TEST-NET which isBogon filters out)
  const targetIp = '45.33.32.55';
  const ipsumBuf = buildIpsumBuffer(
    [
      ...Array.from({ length: 1000 }, (_, i) => `11.0.${Math.floor(i / 256)}.${i % 256}`),
      '45.33.32.12',
      '45.33.32.13',
      '45.33.32.14',
    ],
    4,
  );

  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('ipsum.bin')) return new Response(ipsumBuf, { status: 200 });
    if (url.includes('ipsum-history.bin')) return new Response(null, { status: 404 });
    if (url.includes('api.ipapi.is')) {
      return Response.json({
        ip: targetIp,
        is_datacenter: true,
        is_proxy: false,
        is_vpn: false,
        is_tor: false,
        company: { name: 'Fake Home Fiber ISP', type: 'hosting' },
        asn: { asn: 399900, org: 'Fake Residential Broadband', type: 'hosting', country: 'US' },
        location: {
          country: 'United States',
          country_code: 'US',
          state: 'California',
          city: 'Los Angeles',
          zip: '90001',
          latitude: 34.05,
          longitude: -118.24,
          timezone: 'America/Los_Angeles',
        },
      });
    }
    if (url.includes('ipquery.io')) {
      return Response.json({
        ip: targetIp,
        isp: { asn: 'AS399900', isp: 'Fake Home Fiber ISP', org: 'Fake Residential Broadband' },
        location: { country: 'United States', country_code: 'US', state: 'California', city: 'Los Angeles', zipcode: '90001', timezone: 'America/Los_Angeles' },
        risk: { is_datacenter: true, is_proxy: true, is_vpn: false, is_tor: false, is_abuser: false, is_mobile: false, risk_score: 72 },
      });
    }
    if (url.includes('proxycheck.io')) {
      return Response.json({
        status: 'ok',
        [targetIp]: {
          asn: 'AS399900',
          provider: 'Fake Home Fiber ISP',
          country: 'United States',
          isocode: 'US',
          type: 'Hosting',
          proxy: 'yes',
          risk: 80,
          device_estimate: { address: 0, subnet: 14 },
        },
      });
    }
    if (url.includes('peeringdb.com')) {
      return Response.json({ data: [{ asn: 399900, name: 'Fake Home Fiber', info_type: 'Cable/DSL/ISP' }] });
    }
    if (url.includes('internetdb.shodan.io')) {
      return Response.json({ ip: targetIp, ports: [443], cpes: [], hostnames: [], tags: [], vulns: [] });
    }
    if (url.includes('stat.ripe.net/data/whois')) {
      return Response.json({ data: { authorities: ['ARIN'], records: [[{ key: 'country', value: 'US' }, { key: 'netname', value: 'FAKE-ISP' }]] } });
    }
    if (url.includes('stat.ripe.net/data/network-info')) {
      return Response.json({ data: { asns: ['399900'], prefix: '45.33.32.0/24' } });
    }
    if (url.includes('stat.ripe.net/data/reverse-dns-ip')) {
      return Response.json({ data: { result: ['host-55.fakehome.example'] } });
    }
    if (url.includes('stat.ripe.net/data/rpki-validation')) {
      return Response.json({ data: { status: 'valid' } });
    }
    if (url.includes('cloudflare-dns.com')) {
      return Response.json({ Status: 3, Answer: [], Authority: [{ type: 6 }] });
    }
    return new Response(null, { status: 404 });
  };

  try {
    const zh = await lookupIpFull(targetIp, null, false, null, { visitorIp: '45.33.32.1', bypassCache: true });

    // P0: ASN self-conflict detected, Dual ISP suppressed, deviceSharing address===0 -> unobserved
    assert.ok(zh.asnConflict, 'expected ASN self-declaration conflict');
    assert.equal(zh.asnConflict.severity, 'bad');
    assert.equal(zh.isDualIsp, false);
    assert.ok(zh.factors.some((f) => f.key === 'network' && f.badge === 'conflict'));
    assert.ok(zh.deviceSharing);
    assert.equal(zh.deviceSharing.tier, 'unobserved');
    assert.equal(zh.deviceSharing.address, 0);

    // P1: Quantified 0-100 scenes with reasons and riskChecks with penalty badges
    assert.equal(zh.scenes.length, 8);
    for (const sc of zh.scenes) {
      assert.ok(typeof sc.score === 'number' && sc.score >= 0 && sc.score <= 100);
      assert.ok(Array.isArray(sc.reasons));
    }
    assert.ok(zh.riskChecks.length >= 6);
    assert.ok(zh.riskChecks.some((rc) => typeof rc.penalty === 'number' && rc.penalty < 0));

    // P2: /24 neighbor count & sourceDetails
    assert.equal(zh.subnetNeighbors, 3);
    assert.equal(zh.subnetCidr, '45.33.32.0/24');
    assert.ok(Array.isArray(zh.sourceDetails) && zh.sourceDetails.length >= 4);

    // Full EN localization parity: zero Chinese characters anywhere in English output
    const en = localizeLookup(zh, 'en');
    const enText = renderTextReport(en, 'en');
    assert.ok(!HAN_RE.test(enText), `English text report contains Han chars:\n${enText}`);
    for (const sc of en.scenes) {
      assert.ok(!HAN_RE.test(sc.label + sc.status + sc.note + (sc.reasons || []).join(' ')), `Chinese leaked into EN scene ${sc.key}`);
    }
    for (const rc of en.riskChecks) {
      assert.ok(!HAN_RE.test(rc.label + rc.status + (rc.detail || '')), `Chinese leaked into EN riskCheck ${rc.label}`);
    }
    assert.ok(en.deviceSharing && !HAN_RE.test(en.deviceSharing.label + en.deviceSharing.note));
    assert.ok(!HAN_RE.test(en.asnConflict?.summary || ''));
    for (const f of en.factors) {
      assert.ok(!HAN_RE.test(f.label + f.status), `Chinese leaked into EN factor ${f.key}: ${f.status}`);
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('P0/P1/P2 frontend contracts: global JudgeMask, per-site egress probes, lookup details, and no ipnano.io references', async () => {
  const [appJs, searchJs, homenetJs, retentionJs, homeAstro, css] = await Promise.all([
    readFile(new URL('../public/assets/js/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/assets/js/ip-search.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/assets/js/homenet.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/assets/js/home-retention.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/IpcxHomeContent.astro', import.meta.url), 'utf8'),
    readFile(new URL('../public/assets/css/app.css', import.meta.url), 'utf8'),
  ]);

  assert.match(appJs, /window\.JudgeMask\s*=/);
  assert.match(appJs, /judgeip:mask-change/);
  assert.match(searchJs, /window\.JudgeApplyReport\s*=\s*applyReportToDom/);
  assert.match(searchJs, /renderLookupDetails/);
  assert.match(homenetJs, /window\.JudgeApplyReport/);
  assert.match(homenetJs, /judgeip:mask-change/);

  // Per-site egress probes in home-retention.js
  for (const endpoint of [
    'https://chatgpt.com/cdn-cgi/trace',
    'https://api.openai.com/cdn-cgi/trace',
    'https://claude.ai/cdn-cgi/trace',
    'https://api.anthropic.com/cdn-cgi/trace',
    'https://dns.google/resolve?name=o-o.myaddr.l.google.com&type=TXT',
    'https://api.fast.com/netflix/speedtest/v2',
    'https://myip.ipip.net/json',
  ]) {
    assert.ok(retentionJs.includes(endpoint), `Missing egress probe endpoint: ${endpoint}`);
  }
  assert.match(retentionJs, /judgeip:mask-change/);
  assert.match(retentionJs, /egressAbortCtrl/);

  // SSR markup and CSS hooks
  for (const marker of ['data-mask-kind', 'data-lookup-details', 'data-egress-split', 'scene-gauge__marker', 'env-fold', 'mix-pill']) {
    assert.ok(homeAstro.includes(marker), `Missing SSR marker: ${marker}`);
  }
  for (const selector of ['.mix-pill', '.micro-badge--conflict', '.lookup-details', '.scene-gauge__track', '.risk-tile.has-penalty', '.egress-card.is-mixed']) {
    assert.ok(css.includes(selector), `Missing CSS selector: ${selector}`);
  }

  for (const [name, body] of Object.entries({ appJs, searchJs, homenetJs, retentionJs, homeAstro, css })) {
    assert.ok(!/ipnano\.io/i.test(body), `Forbidden reference found in ${name}`);
  }
});
