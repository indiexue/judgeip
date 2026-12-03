/* JudgeIP — 首页出口延迟速览。
   从访客浏览器向少量高频服务的轻量端点各发三次 no-cors 探测，取耗时中位数，快速回答
   「我这个出口访问常用网站大概什么水平」。完整版在 /connectivity，这里只做一屏速览。
   探测全部是公开 favicon/204/trace 端点，不产生任何账号相关请求。 */
(function () {
  'use strict';

  var root = document.querySelector('[data-exitlat]');
  if (!root || !window.IpcxProbe || root.getAttribute('data-exitlat-ready') === '1') return;
  root.setAttribute('data-exitlat-ready', '1');
  var active = true;
  var controller = window.AbortController ? new AbortController() : null;
  var P = window.IpcxProbe;
  var grid = root.querySelector('[data-exitlat-grid]');
  var hint = root.querySelector('[data-exitlat-hint]');
  var T = window.T || function (zh) { return zh; };

  /* 端点选择标准：官方轻量地址、全球 CDN 覆盖、允许 no-cors 探测。
     与 connectivity 页一致，但精简到 6 个以保证首屏速度。 */
  var TARGETS = [
    { key: 'cloudflare', label: 'Cloudflare', url: 'https://one.one.one.one/cdn-cgi/trace', icon: 'https://favicon.is/cloudflare.com' },
    { key: 'github', label: 'GitHub', url: 'https://github.com/generate_204', icon: 'https://favicon.is/github.com' },
    { key: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/cdn-cgi/trace', icon: 'https://favicon.is/chatgpt.com' },
    { key: 'claude', label: 'Claude', url: 'https://claude.ai/cdn-cgi/trace', icon: 'https://favicon.is/claude.ai' },
    { key: 'google', label: 'Google', url: 'https://www.google.com/generate_204', icon: 'https://favicon.is/google.com' },
    { key: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/generate_204', icon: 'https://favicon.is/youtube.com' },
  ];
  var TIMEOUT = 6000;
  var ROUNDS = 3;

  function tone(ms) {
    return ms <= 200 ? 'good' : ms <= 450 ? 'ok' : 'slow';
  }

  var EXITLAT_CACHE_KEY = 'judgeip_exitlat_cache_v1';
  var EXITLAT_CACHE_MAX = 4;
  var runSeq = 0;

  function normalizeIpKey(ip) {
    var raw = String(ip || '').trim().toLowerCase();
    if (!raw) return '';
    var mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(raw);
    if (mapped) return mapped[1];
    if (raw.indexOf(':') === -1) return raw;
    var halves = raw.split('::');
    var head = halves[0] ? halves[0].split(':') : [];
    var tail = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
    var fill = [];
    if (halves.length > 1) {
      for (var n = head.length + tail.length; n < 8; n++) fill.push('0');
    }
    return head.concat(fill, tail).map(function (g) { return ('0000' + g).slice(-4); }).join(':');
  }

  function readVisitorIp() {
    var netEl = typeof document.querySelector === 'function' ? document.querySelector('[data-homenet]') : null;
    var vis = netEl && typeof netEl.getAttribute === 'function' ? (netEl.getAttribute('data-visible-ip') || '').trim() : '';
    if (vis) return vis;
    var ipEl = typeof document.getElementById === 'function' ? document.getElementById('current-ip') : null;
    var cur = ipEl && typeof ipEl.getAttribute === 'function'
      ? (ipEl.getAttribute('data-mask-raw') || ipEl.getAttribute('data-copy-value') || ipEl.textContent || '').trim()
      : '';
    return cur && cur.indexOf('*') === -1 ? cur : '';
  }

  var visitorIp = readVisitorIp();

  function getExitLatStorage() {
    try { if (window.localStorage) return window.localStorage; } catch (e) {}
    try { if (window.sessionStorage) return window.sessionStorage; } catch (e) {}
    return null;
  }

  function readExitLatCacheMap() {
    var store = getExitLatStorage();
    if (!store) return {};
    try {
      var raw = store.getItem(EXITLAT_CACHE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeExitLatCacheMap(map) {
    var store = getExitLatStorage();
    if (!store) return;
    try { store.setItem(EXITLAT_CACHE_KEY, JSON.stringify(map)); } catch (e) {}
  }

  function loadExitLatCache(ip) {
    var key = normalizeIpKey(ip);
    if (!key) return null;
    var map = readExitLatCacheMap();
    var entry = map[key];
    return entry && Array.isArray(entry.medians) ? entry : null;
  }

  function saveExitLatCache(ip, results) {
    var key = normalizeIpKey(ip);
    if (!key || !Array.isArray(results)) return;
    var map = readExitLatCacheMap();
    map[key] = {
      medians: results.map(function (r) { return { key: r.target.key, median: r.median }; }),
      savedAt: Date.now()
    };
    var keys = Object.keys(map).filter(function (k) { return map[k] && typeof map[k].savedAt === 'number'; });
    keys.sort(function (a, b) { return (map[b].savedAt || 0) - (map[a].savedAt || 0); });
    var trimmed = {};
    for (var i = 0; i < Math.min(keys.length, EXITLAT_CACHE_MAX); i++) {
      trimmed[keys[i]] = map[keys[i]];
    }
    writeExitLatCacheMap(trimmed);
  }

  function clearExitLatCache(ip) {
    var key = normalizeIpKey(ip);
    if (!key) return;
    var map = readExitLatCacheMap();
    if (map[key]) {
      delete map[key];
      writeExitLatCacheMap(map);
    }
  }

  function cleanup() {
    active = false;
    runSeq++;
    if (controller) controller.abort();
    root.removeAttribute('data-exitlat-ready');
    if (typeof window.removeEventListener === 'function') {
      window.removeEventListener('judgeip:manual-refresh', onManualRefresh);
    }
    document.removeEventListener('judgeip:before-swap', cleanup);
  }

  function probeOne(target, lane, sig) {
    var samples = [];
    var chain = Promise.resolve();
    for (var r = 0; r < ROUNDS; r++) {
      (function () {
        chain = chain.then(function () {
          if (!active || !root.isConnected || (sig && sig.aborted)) return;
          return lane.add(function () {
            if (!active || !root.isConnected || (sig && sig.aborted)) return;
            return P.timing(target.url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: sig }, TIMEOUT)
              .then(function (result) {
                if (result && result.ok && typeof result.ms === 'number') samples.push(result.ms);
              })
              .catch(function () { /* 失败不计入样本 */ });
          });
        });
      })();
    }
    return chain.then(function () {
      return { target: target, median: samples.length ? P.median(samples) : null };
    });
  }

  function render(results) {
    if (!active || !root.isConnected || !grid) return;
    grid.textContent = '';
    var done = 0;
    results.forEach(function (res) {
      var li = document.createElement('li');
      li.className = 'exitlat__item';
      var img = document.createElement('img');
      img.src = res.target.icon;
      img.alt = '';
      img.width = 15;
      img.height = 15;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      var name = document.createElement('span');
      name.className = 'exitlat__name';
      name.textContent = res.target.label;
      var ms = document.createElement('span');
      if (res.median !== null) {
        ms.className = 'exitlat__ms mono is-' + tone(res.median);
        ms.textContent = Math.round(res.median) + 'ms';
        done++;
      } else {
        ms.className = 'exitlat__ms mono is-fail';
        ms.textContent = '—';
      }
      li.appendChild(img);
      li.appendChild(name);
      li.appendChild(ms);
      grid.appendChild(li);
    });
    if (hint) {
      hint.textContent = done > 0
        ? T('从你的出口实测 · 中位数 · 完整检测见网络连通性', 'Measured live from your exit · median · full test under Connectivity')
        : T('探测失败：可能浏览器扩展拦截或网络受限', 'Probes failed: browser extensions or network restrictions may be blocking them');
    }
  }

  function run(forceFresh) {
    if (!active || !root.isConnected) return;
    if (!forceFresh && visitorIp) {
      var cached = loadExitLatCache(visitorIp);
      if (cached) {
        var byKey = {};
        cached.medians.forEach(function (m) {
          if (m && m.key) byKey[m.key] = m.median;
        });
        var restored = TARGETS.map(function (t) {
          return { target: t, median: Object.prototype.hasOwnProperty.call(byKey, t.key) ? byKey[t.key] : null };
        });
        render(restored);
        return;
      }
    }
    if (controller) {
      try { controller.abort(); } catch (e) {}
    }
    controller = window.AbortController ? new AbortController() : null;
    var sig = controller ? controller.signal : undefined;
    var seq = ++runSeq;
    var lane = P.queue(3);
    Promise.all(TARGETS.map(function (target) { return probeOne(target, lane, sig); })).then(function (results) {
      if (!active || !root.isConnected || seq !== runSeq) return;
      if (visitorIp) saveExitLatCache(visitorIp, results);
      render(results);
    });
  }

  var onManualRefresh = function (ev) {
    var detail = (ev && ev.detail) || {};
    if (detail.isSelf === false) return;
    clearExitLatCache(visitorIp);
    if (detail.ip) clearExitLatCache(detail.ip);
    run(true);
  };

  if (!window.fetch) {
    if (hint) hint.textContent = T('当前浏览器不支持网页探测', 'This browser does not support in-page probes');
    return;
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('judgeip:manual-refresh', onManualRefresh);
  }
  document.addEventListener('judgeip:before-swap', cleanup);
  run(false);
})();
