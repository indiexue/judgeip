import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const home = read('src/components/IpcxHomeContent.astro');
const index = read('src/pages/index.astro');
const ipPage = read('src/pages/ip/[ip].astro');
const css = read('public/assets/css/app.css');
const ipSearch = read('public/assets/js/ip-search.js');

/* 首屏加载骨架的核心契约：公网地址的 HTML 直出 is-boot-loading，
   由 boot.js 的 has-js 门控——JS 可用时显示骨架与多源聚合面板，
   无 JS 浏览器与爬虫直接读到占位快照，双端都没有误导性的「暂无评分」。 */

test('home and /ip pages render the hero in boot-loading state for public IPs and self-IP awaiting v4', () => {
  assert.match(index, /bootLoading=\{!info\.isBogon \|\| isSelf\}/, 'index.astro must pass bootLoading for public IPs and self-IP visits');
  assert.match(index, /resolvingIp=\{awaitingV4\}/, 'index.astro must pass resolvingIp when self-IP is IPv6 or bogon');
  assert.match(ipPage, /bootLoading=\{!info\.isBogon\}/, '[ip].astro must pass bootLoading');
  assert.match(home, /'is-boot-loading':\s*bootLoading/, 'component must map bootLoading onto the hero class');
  assert.match(home, /'is-resolving-ip':\s*resolvingIp/, 'component must map resolvingIp onto the hero class');
  assert.match(home, /data-awaiting-v4=\{resolvingIp \? '1' : '0'\}/, 'component must expose data-awaiting-v4');
});

test('boot loading state is gated on the synchronous has-js flag so no-JS clients see the snapshot', () => {
  assert.match(css, /:root\.has-js \.hero-box\.is-boot-loading/, 'boot skeleton must require .has-js');
  for (const field of ['hero-box__pills', 'hero-score__main', 'hero-reasons', 'hero-rankings', 'hero-meta']) {
    assert.ok(css.includes(`:root.has-js .hero-box.is-boot-loading .${field}`), `boot state must hide ${field}`);
  }
  assert.ok(css.includes(':root.has-js .hero-box.is-boot-loading [data-field="gradeBadge"]'), 'boot state must hide gradeBadge');
  assert.match(css, /:root\.has-js \.hero-box\.is-boot-loading \.agg-loader/, 'boot state must reveal the aggregator panel');
  assert.match(css, /:root\.has-js \.hero-box\.is-boot-loading \.hero-score__skel/, 'boot state must reveal the score skeleton');
});

test('loading state keeps the identity strip visible instead of blanking the IP the user asked about', () => {
  assert.ok(!/\.hero-box\.is-loading \.hero-box__identity/.test(css), 'identity must not be hidden');
  assert.ok(!/is-boot-loading \.hero-box__identity/.test(css), 'identity must not be hidden in boot state');
  assert.match(css, /\.hero-box\.is-loading \.hero-box__pills/, 'unevaluated pills must be hidden');
});

test('ip-search hands the boot skeleton off to the streaming loader instead of hiding it', () => {
  assert.match(ipSearch, /is-boot-loading/, 'ip-search must recognise the boot skeleton');
  assert.match(ipSearch, /heroBox\.classList\.remove\('is-boot-loading'\)/, 'exit must drop the boot class');
  const handoff = ipSearch.indexOf('handoffBoot');
  assert.ok(handoff !== -1, 'initial query must detect the boot skeleton handoff');
  assert.match(ipSearch, /startElapsedTicker\(startedAt\)/, 'elapsed ticker must run during the initial stream');
});

test('self-IP IPv6/bogon boot keeps loading state and hides IPv6 identity until IPv4 resolution settles', () => {
  assert.match(css, /:root\.has-js \.hero-box\.is-resolving-ip \.hero-box__identity/, 'resolving state must hide IPv6/loopback identity while awaiting IPv4');
  assert.match(css, /:root\.has-js \.hero-box\.is-resolving-ip \.hero-identity-loading/, 'resolving state must show inline loading label');
  assert.match(ipSearch, /data-awaiting-v4/, 'ip-search must inspect data-awaiting-v4 on boot');
  assert.match(ipSearch, /window\.JudgeResolveSelfV4\s*=\s*resolveSelfV4/, 'ip-search must expose JudgeResolveSelfV4 for homenet handoff');
});
