import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIpsumIndex, scanIpsumSubnetMap } from '../src/lib/reputation-feeds.ts';
import { buildAuditReceipt, maskIpForReceipt } from '../src/lib/audit-receipt.ts';

function buildIpsumBuffer(entries, now = Date.now()) {
  const parsed = entries
    .map(({ ip, lists }) => ({
      v: ip.split('.').reduce((acc, part) => acc * 256 + Number(part), 0),
      lists,
    }))
    .sort((a, b) => a.v - b.v);
  const buf = new ArrayBuffer(16 + parsed.length * 5);
  const view = new DataView(buf);
  view.setUint32(0, 0x4950534d);
  view.setFloat64(4, now);
  view.setUint32(12, parsed.length);
  parsed.forEach((row, i) => {
    view.setUint32(16 + i * 5, row.v);
    view.setUint8(20 + i * 5, row.lists);
  });
  return buf;
}

test('#1: scanIpsumSubnetMap extracts every listed /24 host with list counts and selfOctet', () => {
  const base = [];
  for (let i = 0; i < 1000; i += 1) {
    base.push({ ip: `11.0.${Math.floor(i / 256)}.${i % 256}`, lists: 1 });
  }
  base.push(
    { ip: '203.0.113.10', lists: 3 },
    { ip: '203.0.113.12', lists: 7 },
    { ip: '203.0.113.200', lists: 2 },
    { ip: '203.0.114.1', lists: 5 },
  );
  const idx = parseIpsumIndex(buildIpsumBuffer(base));
  assert.ok(idx);

  const hit = scanIpsumSubnetMap(idx, '203.0.113.10');
  assert.deepEqual(hit, {
    subnet: '203.0.113.0/24',
    selfOctet: 10,
    neighbors: 2,
    selfListed: true,
    hits: [
      { octet: 10, lists: 3 },
      { octet: 12, lists: 7 },
      { octet: 200, lists: 2 },
    ],
  });

  const clean = scanIpsumSubnetMap(idx, '203.0.113.99');
  assert.equal(clean?.selfOctet, 99);
  assert.equal(clean?.selfListed, false);
  assert.equal(clean?.neighbors, 3);
  assert.equal(clean?.hits.length, 3);
  assert.equal(scanIpsumSubnetMap(idx, '2001:db8::1'), null);
});

test('#2: buildAuditReceipt generates pass/caution/avoid rulings, receiptId, and masked copyText in zh/en', () => {
  const cleanInfo = {
    ip: '12.104.13.49',
    version: 4,
    isBogon: false,
    ipTypeLabel: '家庭宽带',
    ipTypeTone: 'green',
    usageType: 'residential',
    isDualIsp: true,
    asnConflict: null,
    subnetNeighbors: 0,
    reputationHistorySummary: { status: 'not_listed', currentLists: 0 },
    isp: 'AT&T',
    org: 'AT&T',
    asn: 7018,
    asnCode: 'AS7018',
    domain: 'att.com',
    rirName: 'ARIN',
    rirCountry: 'US',
    isNative: true,
    isDatacenter: false,
    hasThreat: false,
    threatLabel: '未见威胁',
    isProxy: false,
    proxyLabel: '未见代理',
    isTor: false,
    reputationSeverity: 'none',
    score: 98,
    grade: 'A+',
    scoreTone: 'good',
    scoreConfidence: 'high',
    reputationCoverage: 'complete',
    reputationChecks: [],
    scoringVersion: '2026-12-02',
    lookupStatus: 'complete',
    portsKnown: true,
    scoreBase: 98,
    factors: [],
    bgpPrefix: '12.0.0.0/9',
    rpkiStatus: 'valid',
    rpkiLabel: '有效',
    ptrRecord: '—',
    ptrStatus: 'none',
    openPorts: [],
    proxyPorts: [],
    vulnsCount: 0,
    dnsblListed: [],
    dnsblTotal: 4,
    dnsblChecks: [],
    abuseEmail: '—',
    scenes: [
      { key: 'ai', label: 'AI 应用', status: '适合', tone: 'ok', note: '', score: 96, gated: false },
      { key: 'streaming', label: '流媒体解锁', status: '适合', tone: 'ok', note: '', score: 94, gated: false },
    ],
    riskChecks: [],
    countryCode: 'US',
    countryZh: '美国',
    flagEmoji: '🇺🇸',
    region: 'Massachusetts',
    city: 'Boston',
    regionEn: 'Massachusetts',
    cityEn: 'Boston',
    postalCode: '02266',
    asnTraffic: null,
    latitude: 42.35,
    longitude: -71.06,
    timezone: 'America/New_York',
    localTimeHm: '09:34',
    continentZh: '北美洲',
  };

  const zhPass = buildAuditReceipt(cleanInfo, 'zh', { masked: false, now: new Date('2026-12-06T04:00:00Z') });
  assert.equal(zhPass.stamp, 'pass');
  assert.match(zhPass.receiptId, /^JIP-[0-9A-F]{8}$/);
  assert.equal(zhPass.rulings.length, 4);
  assert.ok(zhPass.rulings.every((r) => r.tone === 'pass'));
  assert.match(zhPass.copyText, /12\.104\.13\.49/);

  const zhMasked = buildAuditReceipt(cleanInfo, 'zh', { masked: true, now: new Date('2026-12-06T04:00:00Z') });
  assert.equal(maskIpForReceipt('12.104.13.49'), '12.104.*.*');
  assert.match(zhMasked.copyText, /12\.104\.\*\.\*/);
  assert.doesNotMatch(zhMasked.copyText, /12\.104\.13\.49/);

  const conflictInfo = {
    ...cleanInfo,
    score: 48,
    grade: 'D',
    isNative: false,
    rirCountry: 'US',
    countryCode: 'SG',
    asnConflict: { severity: 'bad', summary: 'conflict', summaryEn: 'conflict', evidence: [] },
    hasThreat: true,
    threatLabel: 'Blocklist hit',
    subnetNeighbors: 14,
    scenes: [
      { key: 'ai', label: 'AI apps', status: 'Caution', tone: 'warn', note: '', score: 45, gated: false },
      { key: 'streaming', label: 'Streaming', status: 'Avoid', tone: 'leak', note: '', score: 40, gated: false },
    ],
  };
  const enAvoid = buildAuditReceipt(conflictInfo, 'en', { masked: false, now: new Date('2026-12-06T04:00:00Z') });
  assert.equal(enAvoid.stamp, 'avoid');
  assert.equal(enAvoid.rulings[0].tone, 'fail');
  assert.equal(enAvoid.rulings[1].tone, 'warn');
  assert.equal(enAvoid.rulings[2].tone, 'fail');
  assert.equal(enAvoid.rulings[3].tone, 'fail');
  assert.doesNotMatch(enAvoid.copyText, /[\u4e00-\u9fff：]/);
});

test('#1/#2/#5 UI wiring exists across homepage, card receipt, and local Top Picker', () => {
  const home = readFileSync(new URL('../src/components/IpcxHomeContent.astro', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../src/pages/card.astro', import.meta.url), 'utf8');
  const retention = readFileSync(new URL('../public/assets/js/home-retention.js', import.meta.url), 'utf8');
  const ipSearch = readFileSync(new URL('../public/assets/js/ip-search.js', import.meta.url), 'utf8');

  assert.match(home, /id="subnet-reputation"/);
  assert.match(home, /data-ip-history-top/);
  assert.match(home, /data-ip-history-top-compare/);
  assert.match(ipSearch, /data-field="subnetRepPanel"/);
  assert.match(card, /buildAuditReceipt/);
  assert.match(card, /btn-copy-verdict/);
  assert.match(retention, /pickTopNode/);
  assert.match(retention, /data-ip-history-top-compare/);
});
