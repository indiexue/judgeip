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

  function cleanup() {
    active = false;
    if (controller) controller.abort();
    root.removeAttribute('data-exitlat-ready');
    document.removeEventListener('judgeip:before-swap', cleanup);
  }

  function probeOne(target, lane) {
    var samples = [];
    var chain = Promise.resolve();
    for (var r = 0; r < ROUNDS; r++) {
      (function () {
        chain = chain.then(function () {
          if (!active || !root.isConnected) return;
          return lane.add(function () {
            if (!active || !root.isConnected) return;
            return P.timing(target.url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: controller ? controller.signal : undefined }, TIMEOUT)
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

  if (!window.fetch) {
    if (hint) hint.textContent = T('当前浏览器不支持网页探测', 'This browser does not support in-page probes');
    return;
  }

  document.addEventListener('judgeip:before-swap', cleanup);
  var lane = P.queue(3);
  Promise.all(TARGETS.map(function (target) { return probeOne(target, lane); })).then(render);
})();
