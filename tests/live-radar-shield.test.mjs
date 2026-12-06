import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  recordAsnShieldOutcome,
  getAsnShieldStats,
  normalizeAsn,
  SHIELD_WINDOW_DAYS,
  SHIELD_MIN_SAMPLES,
} from '../src/lib/asn-shield-stats.ts';
import { verifyTurnstile, TURNSTILE_WIDGETS } from '../src/lib/turnstile.ts';

function createMockD1() {
  const rows = new Map();
  const keyOf = (day, asn) => `${day}|${asn}`;
  return {
    rows,
    prepare(sql) {
      let args = [];
      const stmt = {
        sql,
        bind(...values) {
          args = values;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM asn_shield_daily')) {
            const [asn, cutoff] = args;
            let silent_pass = 0;
            let interactive_pass = 0;
            let challenge_fail = 0;
            let total_ms = 0;
            let ms_samples = 0;
            for (const row of rows.values()) {
              if (row.asn === asn && row.day >= cutoff) {
                silent_pass += row.silent_pass;
                interactive_pass += row.interactive_pass;
                challenge_fail += row.challenge_fail;
                total_ms += row.total_ms;
                ms_samples += row.ms_samples;
              }
            }
            return { silent_pass, interactive_pass, challenge_fail, total_ms, ms_samples };
          }
          return null;
        },
        _exec() {
          if (sql.startsWith('DELETE FROM asn_shield_daily')) {
            const [cutoff] = args;
            for (const [k, row] of rows.entries()) {
              if (row.day < cutoff) rows.delete(k);
            }
          } else if (sql.startsWith('INSERT INTO asn_shield_daily')) {
            const [day, asn, sp, ip, cf, tms, ms] = args;
            const k = keyOf(day, asn);
            const cur = rows.get(k) || {
              day,
              asn,
              silent_pass: 0,
              interactive_pass: 0,
              challenge_fail: 0,
              total_ms: 0,
              ms_samples: 0,
            };
            cur.silent_pass += sp;
            cur.interactive_pass += ip;
            cur.challenge_fail += cf;
            cur.total_ms += tms;
            cur.ms_samples += ms;
            rows.set(k, cur);
          }
          return { success: true, results: [] };
        },
      };
      return stmt;
    },
    async batch(statements) {
      return statements.map((s) => s._exec());
    },
  };
}

test('asn-shield-stats aggregates outcomes, enforces sample threshold, ignores invalid ASNs, and evicts >30d rows', async () => {
  const db = createMockD1();
  const baseNow = Date.UTC(2026, 5, 15, 12, 0, 0);
  const oldNow = baseNow - (SHIELD_WINDOW_DAYS + 5) * 86400_000;

  assert.equal(normalizeAsn(13335), 13335);
  assert.equal(normalizeAsn('7922'), 7922);
  assert.equal(normalizeAsn(0), null);
  assert.equal(normalizeAsn(-5), null);
  assert.equal(normalizeAsn('abc'), null);

  assert.equal(await recordAsnShieldOutcome({ asn: 0, outcome: 'silent_pass', elapsedMs: 300 }, db, baseNow), false);

  // Old sample outside 30-day rolling window
  await recordAsnShieldOutcome({ asn: 7922, outcome: 'challenge_fail' }, db, oldNow);

  // 2 samples below SHIELD_MIN_SAMPLES (3): total=2, silentRate=null
  await recordAsnShieldOutcome({ asn: 7922, outcome: 'silent_pass', elapsedMs: 300 }, db, baseNow);
  await recordAsnShieldOutcome({ asn: 7922, outcome: 'silent_pass', elapsedMs: 500 }, db, baseNow);

  const below = await getAsnShieldStats(7922, db, baseNow);
  assert.ok(below);
  assert.equal(below.total, 2);
  assert.equal(below.silentPass, 2);
  assert.equal(below.silentRate, null, `silentRate stays null until ${SHIELD_MIN_SAMPLES} samples`);
  assert.equal(below.avgMs, 400);

  // 3rd & 4th samples: 3 silent, 1 interactive -> 75.0% silent rate, avgMs only counts silent passes
  await recordAsnShieldOutcome({ asn: 7922, outcome: 'silent_pass', elapsedMs: 400 }, db, baseNow);
  await recordAsnShieldOutcome({ asn: 7922, outcome: 'interactive_pass', elapsedMs: 9500 }, db, baseNow);

  const full = await getAsnShieldStats(7922, db, baseNow);
  assert.ok(full);
  assert.equal(full.total, 4);
  assert.equal(full.silentPass, 3);
  assert.equal(full.interactivePass, 1);
  assert.equal(full.challengeFail, 0);
  assert.equal(full.silentRate, 75);
  assert.equal(full.avgMs, 400);
});

test('verifyTurnstile records verified silent/interactive outcomes to D1 using request.cf.asn and returns asn_shield', async () => {
  const db = createMockD1();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true,
    hostname: 'judgeip.com',
    action: TURNSTILE_WIDGETS.mg.action,
    challenge_ts: '2026-06-15T12:00:00Z',
    cdata: '',
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  try {
    const makeReq = (extra = {}, asn = 15169) => {
      const req = new Request('https://judgeip.com/cloudflare/turnstile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'mg',
          token: 'valid-token',
          action: TURNSTILE_WIDGETS.mg.action,
          ...extra,
        }),
      });
      Object.defineProperty(req, 'cf', { value: { asn } });
      return req;
    };

    const env = { TURNSTILE_SECRET_KEY_MANAGED: 'secret-mg', RANKINGS_DB: db };
    await verifyTurnstile(makeReq({ interactive: false, elapsed_ms: 280 }), env);
    await verifyTurnstile(makeReq({ interactive: false, elapsed_ms: 320 }), env);
    const res3 = await verifyTurnstile(makeReq({ interactive: true, elapsed_ms: 4200 }), env);
    const body = await res3.json();

    assert.equal(body.ok, true);
    assert.equal(body.pass, true);
    assert.ok(body.asn_shield, 'returns aggregated ASN shield stats');
    assert.equal(body.asn_shield.asn, 15169);
    assert.equal(body.asn_shield.total, 3);
    assert.equal(body.asn_shield.silentPass, 2);
    assert.equal(body.asn_shield.interactivePass, 1);
    assert.equal(body.asn_shield.silentRate, 66.7);
    assert.equal(body.asn_shield.avgMs, 300);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('homepage wires Live Node Radar (#1) and Live CF Shield (#2) with SPA cleanup and lazy Turnstile loading', () => {
  const home = readFileSync(new URL('../src/components/IpcxHomeContent.astro', import.meta.url), 'utf8');
  const liveJs = readFileSync(new URL('../public/assets/js/home-live.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/assets/css/app.css', import.meta.url), 'utf8');
  const idx = readFileSync(new URL('../src/pages/index.astro', import.meta.url), 'utf8');

  // #1 Live Node Radar markup & script contracts
  assert.ok(home.includes('data-radar-toggle'), 'homepage has Live Radar toggle button');
  assert.ok(home.includes('id="live-radar-dock"'), 'homepage has Live Radar dock');
  assert.ok(liveJs.includes('/api/v1/ping'), 'radar probes lightweight same-origin ping endpoint');
  assert.ok(liveJs.includes('visibilitychange'), 'radar pauses when browser tab is hidden');
  assert.ok(liveJs.includes('window.JudgeRunLookup'), 'radar triggers real full stream lookup on exit change');

  // #2 Live CF Shield markup & script contracts
  assert.ok(home.includes('data-hero-shield'), 'homepage hero includes CF Shield section');
  assert.ok(home.includes('data-shield-run'), 'homepage hero includes trigger button for live CF challenge');
  assert.ok(home.includes('data-shield-asn'), 'homepage hero displays ASN 30-day silent pass rate');
  assert.ok(liveJs.includes('challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'), 'Turnstile script is lazy-loaded on demand');
  assert.ok(liveJs.includes('judgeip:shield-result'), 'shield broadcasts verdict to Radar & Local History');
  assert.ok(liveJs.includes('judgeip:before-swap'), 'cleans up intervals, widgets, and listeners on SPA swap');

  // Asset loading & boot skeleton
  assert.ok(idx.includes('/assets/js/home-live.js'), 'index page loads home-live.js');
  assert.ok(css.includes(':root.has-js .hero-box.is-boot-loading .hero-shield'), 'boot skeleton hides hero-shield while loading');
  assert.ok(css.includes('.radar-dock'), 'CSS styles Live Radar dock');
  assert.ok(css.includes('.hero-shield'), 'CSS styles Live CF Shield');
});
