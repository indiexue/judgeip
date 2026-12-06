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
    location: { pathname: '/', search: '', hash: '', origin: 'https://judgeip.com' },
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
    Uint8Array,
    DataView,
    ArrayBuffer,
    TextDecoder,
  };
  vm.runInNewContext(code, sandbox, { filename: relPath });
  return win;
}

/* 构建最小有效 MP4（ftyp + moov[mvhd + trak(mdia(mdhd+hdlr+minf(stbl(stsd+stts))))]）用于纯 JS 容器解析单测 */
function concatBytes(parts) {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function u32be(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, false);
  return b;
}

function u16be(n) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n & 0xffff, false);
  return b;
}

function ascii(str) {
  return Uint8Array.from(str, (ch) => ch.charCodeAt(0));
}

function mp4Box(type, payload) {
  return concatBytes([u32be(8 + payload.length), ascii(type), payload]);
}

function buildSyntheticMp4({
  width = 1920,
  height = 1080,
  timescale = 30000,
  duration = 300000,
  sampleCount = 300,
  sampleDelta = 1000,
  videoCodec = 'avc1',
  audioCodec = 'mp4a',
  sampleRate = 48000,
  channels = 2,
} = {}) {
  const ftyp = mp4Box('ftyp', concatBytes([ascii('isom'), u32be(512), ascii('isom'), ascii('mp41')]));

  // mvhd v0: 4(flags)+4(ctime)+4(mtime)+4(timescale)+4(duration)
  const mvhdPayload = new Uint8Array(100);
  const mvhdDv = new DataView(mvhdPayload.buffer);
  mvhdDv.setUint32(12, timescale, false);
  mvhdDv.setUint32(16, duration, false);
  const mvhd = mp4Box('mvhd', mvhdPayload);

  // Video track
  const vMdhdPayload = new Uint8Array(24);
  const vMdhdDv = new DataView(vMdhdPayload.buffer);
  vMdhdDv.setUint32(12, timescale, false);
  vMdhdDv.setUint32(16, duration, false);
  const vMdhd = mp4Box('mdhd', vMdhdPayload);

  const vHdlrPayload = new Uint8Array(24);
  vHdlrPayload.set(ascii('vide'), 8);
  const vHdlr = mp4Box('hdlr', vHdlrPayload);

  // VisualSampleEntry inside stsd: 8 header + 24 reserved/index + 2 width + 2 height + 40 tail
  const vEntryPayload = new Uint8Array(78);
  const vEntryDv = new DataView(vEntryPayload.buffer);
  vEntryDv.setUint16(24, width, false);
  vEntryDv.setUint16(26, height, false);
  const vEntry = mp4Box(videoCodec, vEntryPayload);
  const vStsd = mp4Box('stsd', concatBytes([new Uint8Array(4), u32be(1), vEntry]));

  const vStts = mp4Box('stts', concatBytes([new Uint8Array(4), u32be(1), u32be(sampleCount), u32be(sampleDelta)]));
  const vStbl = mp4Box('stbl', concatBytes([vStsd, vStts]));
  const vMinf = mp4Box('minf', vStbl);
  const vMdia = mp4Box('mdia', concatBytes([vMdhd, vHdlr, vMinf]));
  const vTrak = mp4Box('trak', vMdia);

  // Audio track
  const aMdhdPayload = new Uint8Array(24);
  const aMdhdDv = new DataView(aMdhdPayload.buffer);
  aMdhdDv.setUint32(12, sampleRate, false);
  aMdhdDv.setUint32(16, sampleRate * 10, false);
  const aMdhd = mp4Box('mdhd', aMdhdPayload);

  const aHdlrPayload = new Uint8Array(24);
  aHdlrPayload.set(ascii('soun'), 8);
  const aHdlr = mp4Box('hdlr', aHdlrPayload);

  const aEntryPayload = new Uint8Array(28);
  const aEntryDv = new DataView(aEntryPayload.buffer);
  aEntryDv.setUint16(16, channels, false);
  aEntryDv.setUint32(24, sampleRate << 16, false);
  const aEntry = mp4Box(audioCodec, aEntryPayload);
  const aStsd = mp4Box('stsd', concatBytes([new Uint8Array(4), u32be(1), aEntry]));
  const aStbl = mp4Box('stbl', aStsd);
  const aMinf = mp4Box('minf', aStbl);
  const aMdia = mp4Box('mdia', concatBytes([aMdhd, aHdlr, aMinf]));
  const aTrak = mp4Box('trak', aMdia);

  const moov = mp4Box('moov', concatBytes([mvhd, vTrak, aTrak]));
  return concatBytes([ftyp, moov]);
}

/* 构建最小有效 EBML/WebM 字节流用于纯 JS Matroska/WebM 解析单测 */
function ebmlVintLen(len) {
  if (len < 127) return Uint8Array.from([0x80 | len]);
  return Uint8Array.from([0x40 | ((len >> 8) & 0x3f), len & 0xff]);
}

function ebmlEl(idBytes, payload) {
  return concatBytes([Uint8Array.from(idBytes), ebmlVintLen(payload.length), payload]);
}

function buildSyntheticWebm() {
  const docType = ebmlEl([0x42, 0x82], ascii('webm'));
  const ebmlHead = ebmlEl([0x1a, 0x45, 0xdf, 0xa3], docType);

  const tsScale = ebmlEl([0x2a, 0xd7, 0xb1], u32be(1000000));
  const durBytes = new Uint8Array(4);
  new DataView(durBytes.buffer).setFloat32(0, 12500, false); // 12.5s
  const durEl = ebmlEl([0x44, 0x89], durBytes);
  const muxApp = ebmlEl([0x4d, 0x80], ascii('Lavf60.16.100'));
  const info = ebmlEl([0x15, 0x49, 0xa9, 0x66], concatBytes([tsScale, durEl, muxApp]));

  const pw = ebmlEl([0xb0], u16be(3840));
  const ph = ebmlEl([0xba], u16be(2160));
  const video = ebmlEl([0xe0], concatBytes([pw, ph]));
  const vTrack = ebmlEl(
    [0xae],
    concatBytes([
      ebmlEl([0x83], Uint8Array.from([1])),
      ebmlEl([0x86], ascii('V_VP9')),
      ebmlEl([0x23, 0xe3, 0x83], u32be(16666667)), // ~60 fps
      video,
    ])
  );

  const aFreqBytes = new Uint8Array(4);
  new DataView(aFreqBytes.buffer).setFloat32(0, 48000, false);
  const audio = ebmlEl([0xe1], concatBytes([ebmlEl([0x9f], Uint8Array.from([2])), ebmlEl([0xb5], aFreqBytes)]));
  const aTrack = ebmlEl(
    [0xae],
    concatBytes([ebmlEl([0x83], Uint8Array.from([2])), ebmlEl([0x86], ascii('A_OPUS')), audio])
  );

  const tracks = ebmlEl([0x16, 0x54, 0xae, 0x6b], concatBytes([vTrack, aTrack]));
  const segment = ebmlEl([0x18, 0x53, 0x80, 0x67], concatBytes([info, tracks]));
  return concatBytes([ebmlHead, segment]);
}

test('JudgeSpeedtest calculates percentiles, jitter, suitability verdicts, SVG points & reports', () => {
  const win = loadBrowserScript('public/assets/js/speedtest.js');
  const S = win.JudgeSpeedtest;
  assert.ok(S, 'window.JudgeSpeedtest should be exported');

  assert.equal(S.median([10, 30, 20]), 20);
  assert.equal(S.median([10, 20, 30, 40]), 25);
  assert.equal(S.median([]), null);
  assert.equal(S.percentile([10, 20, 30, 40, 50], 0.9), 50);
  assert.equal(S.calcJitter([20, 25, 19, 23]), 5); // diffs: 5, 6, 4 => avg 5
  assert.equal(S.bytesToMbps(1250000, 1000), 10);
  assert.equal(S.formatMbps(123.45), '123');
  assert.equal(S.formatMbps(23.45), '23.4');
  assert.equal(S.formatBytes(1048576), '1.0 MB');

  const high = S.evaluateSuitability({ downMbps: 320, upMbps: 85, idlePing: 18, loadedPing: 28, jitter: 2.5 });
  assert.equal(high.browse.level, 'good');
  assert.equal(high.stream.level, 'good');
  assert.equal(high.call.level, 'good');
  assert.equal(high.game.level, 'good');

  const bloated = S.evaluateSuitability({ downMbps: 40, upMbps: 2, idlePing: 22, loadedPing: 210, jitter: 50 });
  assert.equal(bloated.browse.level, 'good');
  assert.equal(bloated.stream.level, 'good');
  assert.equal(bloated.call.level, 'bad');
  assert.equal(bloated.game.level, 'warn');

  const pts = S.buildPolylinePoints([10, 50, 100], 600, 120);
  assert.match(pts, /^\d+,\d+ \d+,\d+ \d+,\d+$/);

  const report = S.formatReport({
    downMbps: 150.2,
    upMbps: 42.8,
    idlePing: 24.5,
    jitter: 3.1,
    downLoadedPing: 38.2,
    upLoadedPing: 49.4,
    totalBytes: 17000000,
    elapsedMs: 4200,
    meta: { colo: 'HKG', city: 'Hong Kong', country: 'HK', asn: '13335', ip: '1.1.1.1' },
  });
  assert.match(report, /150 Mbps/);
  assert.match(report, /42\.8 Mbps/);
  assert.match(report, /HKG/);
});

test('JudgeVideoCheck parses synthetic MP4 & WebM binary headers and evaluates specs honestly', () => {
  const win = loadBrowserScript('public/assets/js/video-check.js');
  const V = win.JudgeVideoCheck;
  assert.ok(V, 'window.JudgeVideoCheck should be exported');

  const mp4Buf = buildSyntheticMp4({
    width: 1920,
    height: 1080,
    timescale: 30000,
    duration: 300000, // 10s
    sampleCount: 300,
    sampleDelta: 1000, // 30 fps
    videoCodec: 'avc1',
    audioCodec: 'mp4a',
    sampleRate: 48000,
    channels: 2,
  });
  const mp4 = V.parseMp4Buffer(mp4Buf);
  assert.equal(mp4.container, 'MP4 (isom)');
  assert.equal(mp4.majorBrand, 'isom');
  assert.equal(mp4.duration, 10);
  assert.equal(mp4.video.codec, 'avc1');
  assert.equal(mp4.video.width, 1920);
  assert.equal(mp4.video.height, 1080);
  assert.equal(Math.round(mp4.video.fps), 30);
  assert.equal(mp4.video.vfr, false);
  assert.equal(mp4.audio.codec, 'mp4a');
  assert.equal(mp4.audio.channels, 2);
  assert.equal(mp4.audio.sampleRate, 48000);

  const webmBuf = buildSyntheticWebm();
  const webm = V.parseEbmlBuffer(webmBuf);
  assert.equal(webm.container, 'WebM (EBML)');
  assert.equal(webm.duration, 12.5);
  assert.equal(webm.encoder, 'Lavf60.16.100');
  assert.equal(webm.video.codec, 'V_VP9');
  assert.equal(webm.video.width, 3840);
  assert.equal(webm.video.height, 2160);
  assert.equal(Math.round(webm.video.fps), 60);
  assert.equal(webm.audio.codec, 'A_OPUS');
  assert.equal(webm.audio.channels, 2);
  assert.equal(webm.audio.sampleRate, 48000);

  assert.equal(V.resolutionTier(3840, 2160), '4K UHD (2160p)');
  assert.equal(V.resolutionTier(1920, 1080), '1080p Full HD');
  assert.equal(V.formatAspect(1920, 1080), '16:9');
  assert.equal(V.friendlyCodec('avc1'), 'H.264 / AVC (avc1)');
  assert.equal(V.friendlyCodec('V_VP9'), 'VP9 (V_VP9)');

  const normalEval = V.evaluateVideoSpec({
    width: 1920,
    height: 1080,
    duration: 10,
    fileSize: 12_500_000, // 10 Mbps
    fps: 30,
  });
  assert.equal(normalEval.level, 'ok');
  assert.ok(normalEval.bpp > 0.1);

  const lowBitrateEval = V.evaluateVideoSpec({
    width: 3840,
    height: 2160,
    duration: 100,
    fileSize: 5_000_000, // 400 kbps for 4K -> severely starved BPP
    fps: 30,
  });
  assert.equal(lowBitrateEval.level, 'warn');

  const rep = V.formatReport(
    {
      fileName: 'sample.mp4',
      fileSize: 12_500_000,
      container: 'MP4 (isom)',
      width: 1920,
      height: 1080,
      fps: 30,
      vfr: false,
      duration: 10,
      videoCodec: 'avc1',
      audio: { codec: 'mp4a', channels: 2, sampleRate: 48000 },
      encoder: 'Lavf60',
    },
    normalEval
  );
  assert.match(rep, /sample\.mp4/);
  assert.match(rep, /1920x1080/);
  assert.match(rep, /H\.264 \/ AVC/);
});

test('JudgeDnsCheck normalizes domains, flags poisoned/bogon IPs and distinguishes CDN routing', () => {
  const win = loadBrowserScript('public/assets/js/dns-check.js');
  const D = win.JudgeDnsCheck;
  assert.ok(D, 'window.JudgeDnsCheck should be exported');

  assert.equal(D.normalizeDomain('https://GitHub.COM/org/repo?x=1'), 'github.com');
  assert.equal(D.normalizeDomain('openai.com.'), 'openai.com');
  assert.equal(D.normalizeDomain('1.1.1.1'), '');
  assert.equal(D.normalizeDomain('localhost'), '');
  assert.equal(D.normalizeDomain('bad host!'), '');

  assert.equal(D.isPrivateOrBogonIp('127.0.0.1'), true);
  assert.equal(D.isPrivateOrBogonIp('10.0.0.1'), true);
  assert.equal(D.isPrivateOrBogonIp('192.168.1.1'), true);
  assert.equal(D.isPrivateOrBogonIp('0.0.0.0'), true);
  assert.equal(D.isPrivateOrBogonIp('::1'), true);
  assert.equal(D.isPrivateOrBogonIp('1.1.1.1'), false);

  assert.equal(D.isKnownPoisonIp('31.13.73.1'), true);
  assert.equal(D.isKnownPoisonIp('140.82.121.4'), false);

  assert.deepEqual(
    Array.from(D.extractDohIps({ Status: 0, Answer: [{ type: 5, data: 'a.example.' }, { type: 1, data: '140.82.121.4' }] }, 'A')),
    ['140.82.121.4']
  );

  // Poisoned CN probe (known poison IP) vs clean baseline
  const baseline = ['142.250.190.46', '142.250.72.14'];
  const poisonedVerdict = D.classifyProbeResult(
    { status: 'finished', ips: ['31.13.73.1'] },
    baseline
  );
  assert.equal(poisonedVerdict.code, 'poisoned');

  // Matching overseas probe
  const matchVerdict = D.classifyProbeResult(
    { status: 'finished', ips: ['142.250.190.46'] },
    baseline
  );
  assert.equal(matchVerdict.code, 'clean');

  // Regional GeoDNS/CDN divergence (different prefix, not bogon/poison)
  const diffVerdict = D.classifyProbeResult(
    { status: 'finished', ips: ['20.205.243.166'] },
    baseline
  );
  assert.equal(diffVerdict.code, 'geo-diff');

  const summaryPoison = D.summarizeCheck(
    'google.com',
    baseline,
    [
      { country: 'CN', verdict: poisonedVerdict, ips: ['31.13.73.1'] },
      { country: 'US', verdict: matchVerdict, ips: ['142.250.190.46'] },
    ],
    []
  );
  assert.equal(summaryPoison.level, 'warn');
  assert.match(summaryPoison.title, /污染|Poisoning/);

  const summaryBlock = D.summarizeCheck(
    'example-blocked.org',
    baseline,
    [
      { country: 'CN', verdict: matchVerdict, ips: ['142.250.190.46'] },
      { country: 'US', verdict: matchVerdict, ips: ['142.250.190.46'] },
    ],
    [
      { country: 'CN', ok: false, statusCode: null },
      { country: 'US', ok: true, statusCode: 200 },
    ]
  );
  assert.equal(summaryBlock.level, 'warn');
  assert.match(summaryBlock.title, /HTTPS/);

  const summaryCdn = D.summarizeCheck(
    'cdn-site.example',
    baseline,
    [
      { country: 'CN', verdict: diffVerdict, ips: ['20.205.243.166'] },
      { country: 'US', verdict: matchVerdict, ips: ['142.250.190.46'] },
    ],
    [
      { country: 'CN', ok: true, statusCode: 200 },
      { country: 'US', ok: true, statusCode: 200 },
    ]
  );
  assert.equal(summaryCdn.level, 'ok');
  assert.match(summaryCdn.title, /CDN|GeoDNS/);
});

test('P2 wiring, Cmd+K entries, cross-links, zero inline styles, and zero CJK in EN snippets', () => {
  const layout = fs.readFileSync(path.join(ROOT, 'src/layouts/IpcxLayout.astro'), 'utf8');
  const sitemap = fs.readFileSync(path.join(ROOT, 'src/pages/sitemap.xml.ts'), 'utf8');
  const toolsZh = fs.readFileSync(path.join(ROOT, 'src/snippets/tools.html'), 'utf8');
  const toolsEn = fs.readFileSync(path.join(ROOT, 'src/snippets/en/tools.html'), 'utf8');
  const dnsTools = fs.readFileSync(path.join(ROOT, 'src/pages/dns-tools.astro'), 'utf8');
  const dnsleakZh = fs.readFileSync(path.join(ROOT, 'src/snippets/dnsleak.html'), 'utf8');
  const dnsleakEn = fs.readFileSync(path.join(ROOT, 'src/snippets/en/dnsleak.html'), 'utf8');

  const routes = ['/speedtest', '/video-check', '/dns-check'];
  for (const r of routes) {
    const slug = r.slice(1);
    assert.ok(fs.existsSync(path.join(ROOT, `src/pages/${slug}.astro`)), `missing page ${slug}`);
    assert.ok(fs.existsSync(path.join(ROOT, `src/snippets/${slug}.html`)), `missing zh snippet ${slug}`);
    assert.ok(fs.existsSync(path.join(ROOT, `src/snippets/en/${slug}.html`)), `missing en snippet ${slug}`);
    assert.ok(fs.existsSync(path.join(ROOT, `public/assets/css/${slug}.css`)), `missing css ${slug}`);
    assert.ok(fs.existsSync(path.join(ROOT, `public/assets/js/${slug}.js`)), `missing js ${slug}`);

    assert.match(layout, new RegExp(`'${r}'`), `layout missing ${r}`);
    // Legacy utility pages stay live (zero 404s) while excluded from focused sitemap and /tools
    assert.doesNotMatch(sitemap, new RegExp(`'${r}'`), `sitemap should exclude non-core ${r}`);
    assert.doesNotMatch(toolsZh, new RegExp(`href="${r}"`), `zh tools should exclude non-core ${r}`);
    assert.doesNotMatch(toolsEn, new RegExp(`href="/en${r}"`), `en tools should exclude non-core ${r}`);

    // CSP hygiene: zero inline style="" in new HTML snippets, zero .style. in new JS
    const zhHtml = fs.readFileSync(path.join(ROOT, `src/snippets/${slug}.html`), 'utf8');
    const enHtml = fs.readFileSync(path.join(ROOT, `src/snippets/en/${slug}.html`), 'utf8');
    const js = fs.readFileSync(path.join(ROOT, `public/assets/js/${slug}.js`), 'utf8');
    assert.doesNotMatch(zhHtml, /\bstyle\s*=/i, `zh ${slug} must not use inline style`);
    assert.doesNotMatch(enHtml, /\bstyle\s*=/i, `en ${slug} must not use inline style`);
    assert.doesNotMatch(js, /\.style\./, `${slug}.js must not mutate .style.*`);
    assert.doesNotMatch(enHtml, /[一-鿿]/, `en ${slug} must contain zero CJK characters`);
  }

  // Cross-links from /dns-tools and /dnsleak to /dns-check
  assert.match(dnsTools, /\/dns-check/);
  assert.match(dnsleakZh, /href="\/dns-check"/);
  assert.match(dnsleakEn, /href="\/en\/dns-check"/);

  // Cmd+K domain direct action still links to /dns-check while off-brand utilities stay out of default catalog
  const cmdkWin = loadBrowserScript('public/assets/js/cmdk.js');
  const C = cmdkWin.JudgeCmdk;
  assert.ok(C.searchCommands('github.com', 'en').some((r) => r.href === '/en/dns-check?domain=github.com'));
  assert.equal(C.searchCommands('audit receipt', 'en')[0].href, '/en/card');
});
