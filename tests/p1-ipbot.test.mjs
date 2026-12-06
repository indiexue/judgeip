import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadBrowserScript(relPath, extraGlobals = {}) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const listeners = new Map();
  const doc = {
    documentElement: { lang: 'zh-CN', classList: { add() {}, remove() {}, toggle() {} } },
    body: { appendChild() {}, removeChild() {} },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
  };
  const win = {
    document: doc,
    location: { pathname: '/', hash: '', origin: 'https://judgeip.com' },
    navigator: { platform: 'Linux', userAgent: 'node-test' },
    T: (zh) => zh,
    I18N: { lang: 'zh', path: (p) => p },
    ...extraGlobals,
  };
  const sandbox = {
    window: win,
    document: doc,
    location: win.location,
    navigator: win.navigator,
    console,
    setTimeout,
    clearTimeout,
    URL,
    Promise,
  };
  vm.runInNewContext(code, sandbox, { filename: relPath });
  return win;
}

test('JudgeMtr normalizes targets, detects Chinese & Tier-1 carriers, and formats report', () => {
  const win = loadBrowserScript('public/assets/js/mtr.js');
  const M = win.JudgeMtr;
  assert.ok(M, 'window.JudgeMtr should be exported');

  const tHost = M.normalizeTarget('https://Cloudflare.COM/cdn-cgi/trace?a=1#x');
  assert.equal(tHost.ok, true);
  assert.equal(tHost.value, 'cloudflare.com');
  assert.equal(tHost.kind, 'host');
  const tV4 = M.normalizeTarget(' 1.1.1.1:443 ');
  assert.equal(tV4.ok, true);
  assert.equal(tV4.value, '1.1.1.1');
  assert.equal(tV4.kind, 'ipv4');
  const tV6 = M.normalizeTarget('[2606:4700:4700::1111]:443');
  assert.equal(tV6.ok, true);
  assert.equal(tV6.value, '2606:4700:4700::1111');
  assert.equal(tV6.kind, 'ipv6');
  assert.equal(M.normalizeTarget('localhost').ok, false);
  assert.equal(M.normalizeTarget('127.0.0.1').ok, false);
  assert.equal(M.normalizeTarget('192.168.1.1').ok, false);
  assert.equal(M.normalizeTarget('10.0.0.1').ok, false);
  assert.equal(M.normalizeTarget('not a host!').ok, false);

  assert.equal(M.isPublicIp('1.1.1.1'), true);
  assert.equal(M.isPublicIp('59.43.130.1'), true);
  assert.equal(M.isPublicIp('10.0.0.1'), false);
  assert.equal(M.isPublicIp('192.168.0.1'), false);
  assert.equal(M.isPublicIp('172.16.5.1'), false);
  assert.equal(M.isPublicIp('100.64.0.1'), false);
  assert.equal(M.isPublicIp('fe80::1'), false);
  assert.equal(M.isPublicIp('2606:4700:4700::1111'), true);

  assert.equal(M.detectHopCarrier({ resolvedAddress: '59.43.246.1', asn: [4809] })?.label, '电信 CN2 GIA');
  assert.equal(M.detectHopCarrier({ resolvedAddress: '202.97.33.1', asn: [4134] })?.label, '电信 163');
  assert.equal(M.detectHopCarrier({ resolvedAddress: '218.105.2.1', asn: [9929] })?.label, '联通 9929');
  assert.equal(M.detectHopCarrier({ resolvedAddress: '219.158.1.1', asn: [4837] })?.label, '联通 169');
  assert.equal(M.detectHopCarrier({ resolvedAddress: '223.120.2.1', asn: [58807] })?.label, '移动 CMIN2');
  assert.equal(M.detectHopCarrier({ resolvedAddress: '223.120.2.1', asn: [58453] })?.label, '移动 CMI');
  assert.equal(M.detectHopCarrier({ resolvedAddress: '4.69.1.1', asn: [3356] })?.label, 'Lumen');

  const carriers = M.collectCarriers([
    { resolvedAddress: '59.43.1.1', asn: [4809] },
    { resolvedAddress: '59.43.1.2', asn: [4809] },
    { resolvedAddress: '4.69.1.1', asn: [3356] },
  ]);
  assert.deepEqual(Array.from(carriers, (c) => c.label), ['电信 CN2 GIA', 'Lumen']);

  const report = M.formatReport('1.1.1.1', 'ICMP', [
    {
      probe: { city: 'Hong Kong', country: 'HK', asn: 13335, network: 'Cloudflare' },
      result: {
        status: 'finished',
        hops: [
          {
            resolvedAddress: '59.43.1.1',
            resolvedHostname: 'cn2.example',
            asn: [4809],
            stats: { loss: 0, avg: 12.4, min: 11.1, max: 14.0 },
          },
          {
            resolvedAddress: '1.1.1.1',
            resolvedHostname: 'one.one.one.one',
            asn: [13335],
            stats: { loss: 0, avg: 18.2, min: 17.5, max: 19.0 },
          },
        ],
      },
    },
  ]);
  assert.match(report, /Target: 1\.1\.1\.1 \(ICMP\)/);
  assert.match(report, /CN2 GIA/);
  assert.match(report, /AS4809/);
  assert.match(report, /1\.1\.1\.1/);
});

test('JudgeCmdk parses IP/ASN/domain direct actions and fuzzy-matches bilingual catalog', () => {
  const win = loadBrowserScript('public/assets/js/cmdk.js');
  const C = win.JudgeCmdk;
  assert.ok(C, 'window.JudgeCmdk should be exported');
  assert.ok(C.CATALOG.length >= 30);

  assert.equal(C.isValidIPv4('1.1.1.1'), true);
  assert.equal(C.isValidIPv4('999.1.1.1'), false);
  assert.equal(C.isValidIPv4('01.1.1.1'), false);
  assert.equal(C.isValidIPv6('2606:4700:4700::1111'), true);
  assert.equal(C.isValidIPv6('not:an:ip::zz'), false);
  assert.equal(C.parseAsnQuery('AS13335'), 13335);
  assert.equal(C.parseAsnQuery('as 4809'), 4809);
  assert.equal(C.parseAsnQuery('AS0'), null);
  assert.equal(C.parseDomainQuery('https://Example.COM/foo'), 'example.com');
  assert.equal(C.parseDomainQuery('localhost'), null);

  const ipResZh = C.searchCommands('1.1.1.1', 'zh');
  assert.equal(ipResZh[0].href, '/ip/1.1.1.1');
  assert.ok(ipResZh.some((r) => r.href === '/mtr#host=1.1.1.1'));
  assert.ok(ipResZh.some((r) => r.href === '/ping#host=1.1.1.1'));

  const asnResEn = C.searchCommands('AS13335', 'en');
  assert.equal(asnResEn[0].href, '/en/asn/13335');
  assert.ok(asnResEn.some((r) => r.href === '/en/whois?q=AS13335'));

  const domResEn = C.searchCommands('cloudflare.com', 'en');
  assert.equal(domResEn[0].href, '/en/mtr#host=cloudflare.com');
  assert.ok(domResEn.some((r) => r.href === '/en/ping#host=cloudflare.com'));

  const fuzzyReceipt = C.searchCommands('验货', 'zh');
  assert.equal(fuzzyReceipt[0].href, '/card');

  const fuzzyCompare = C.searchCommands('compare', 'en');
  assert.equal(fuzzyCompare[0].href, '/en/compare');

  const emptyZh = C.searchCommands('', 'zh');
  assert.ok(emptyZh.length >= 6);
});

test('JudgeSplit normalizes custom hosts and formats masked/unmasked summaries', () => {
  const win = loadBrowserScript('public/assets/js/split.js');
  const S = win.JudgeSplit;
  assert.ok(S, 'window.JudgeSplit should be exported');

  assert.equal(S.normalizeCustomHost('https://GitHub.com/login?x=1'), 'github.com');
  assert.equal(S.normalizeCustomHost('discord.com:443/'), 'discord.com');
  assert.equal(S.normalizeCustomHost('localhost'), '');
  assert.equal(S.normalizeCustomHost('foo.local'), '');
  assert.equal(S.normalizeCustomHost('invalid host'), '');

  assert.equal(S.maskIpValue('203.0.113.45'), '203.0.*.*');
  assert.equal(S.maskIpValue('2606:4700:4700::1111'), '2606:4700:*');

  const exits = [
    {
      no: 1,
      ip: '203.0.113.45',
      loc: 'US',
      tags: ['AI', '国外'],
      rows: [{ name: 'ChatGPT' }, { name: 'Claude' }],
    },
    {
      no: 2,
      ip: '114.114.114.114',
      loc: 'CN',
      tags: ['国内'],
      rows: [{ name: '网易' }],
    },
  ];
  const reachRows = [{ name: 'github.com', ms: 142 }];

  const plainZh = S.formatSplitSummary({
    lang: 'zh',
    masked: false,
    exits,
    reachRows,
    verdictTitle: '分流正常：国内网站直连，国外网站走代理',
    countryName: (cc) => (cc === 'US' ? '美国' : cc === 'CN' ? '中国' : cc),
  });
  assert.match(plainZh, /出口数：2/);
  assert.match(plainZh, /203\.0\.113\.45/);
  assert.match(plainZh, /114\.114\.114\.114/);
  assert.match(plainZh, /github\.com: 可达 \(142 ms\)/);
  assert.doesNotMatch(plainZh, /已脱敏/);

  const maskedEn = S.formatSplitSummary({
    lang: 'en',
    masked: true,
    exits,
    reachRows,
    verdictTitle: 'Split routing works',
    countryName: (cc) => cc,
  });
  assert.match(maskedEn, /Exits: 2/);
  assert.match(maskedEn, /203\.0\.\*\.\*/);
  assert.match(maskedEn, /114\.114\.\*\.\*/);
  assert.doesNotMatch(maskedEn, /203\.0\.113\.45/);
  assert.doesNotMatch(maskedEn, /114\.114\.114\.114/);
  assert.match(maskedEn, /IP masking is on/);
});

test('P1 wiring: /mtr route, sitemap, layout nav/cmdk, and SPA persistent JS', () => {
  const layout = fs.readFileSync(path.join(ROOT, 'src/layouts/IpcxLayout.astro'), 'utf8');
  const spa = fs.readFileSync(path.join(ROOT, 'public/assets/js/spa.js'), 'utf8');
  const sitemap = fs.readFileSync(path.join(ROOT, 'src/pages/sitemap.xml.ts'), 'utf8');
  const toolsZh = fs.readFileSync(path.join(ROOT, 'src/snippets/tools.html'), 'utf8');
  const toolsEn = fs.readFileSync(path.join(ROOT, 'src/snippets/en/tools.html'), 'utf8');

  assert.ok(fs.existsSync(path.join(ROOT, 'src/pages/mtr.astro')));
  assert.ok(fs.existsSync(path.join(ROOT, 'src/snippets/mtr.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'src/snippets/en/mtr.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public/assets/css/mtr.css')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public/assets/css/cmdk.css')));

  assert.match(layout, /\/assets\/css\/cmdk\.css/);
  assert.match(layout, /\/assets\/js\/cmdk\.js/);
  assert.match(layout, /data-cmdk-open/);
  assert.match(layout, /related:[\s\S]*'\/mtr'/);
  assert.match(spa, /'\/assets\/js\/cmdk\.js':\s*true/);
  // /mtr route stays live (zero 404s) while excluded from the focused sitemap and /tools directory
  assert.doesNotMatch(sitemap, /'\/mtr'/);
  assert.doesNotMatch(toolsZh, /href="\/mtr"/);
  assert.doesNotMatch(toolsEn, /href="\/en\/mtr"/);
});
