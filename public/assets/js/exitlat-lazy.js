/* Load the exit latency probe only when its panel is close to the viewport. */
(function () {
  'use strict';

  var panel = document.querySelector('[data-exitlat]');
  if (!panel || panel.getAttribute('data-exitlat-lazy') === '1') return;
  panel.setAttribute('data-exitlat-lazy', '1');

  var active = true;
  var started = false;
  var observer = null;
  var timer = null;
  var script = null;
  var attempts = 0;

  function cleanup() {
    active = false;
    if (observer) observer.disconnect();
    window.clearTimeout(timer);
    if (script) {
      script.onload = script.onerror = null;
      script.remove();
    }
    panel.removeAttribute('data-exitlat-lazy');
    document.removeEventListener('judgeip:before-swap', cleanup);
  }

  function start() {
    if (started || !active || !panel.isConnected) return;
    started = true;
    attempts++;
    if (observer) observer.disconnect();
    script = document.createElement('script');
    script.src = '/assets/js/exitlat.js';
    script.defer = true;
    script.onload = function () {
      window.clearTimeout(timer);
      script.onload = script.onerror = null;
    };
    script.onerror = function () {
      window.clearTimeout(timer);
      script.onload = script.onerror = null;
      script.remove();
      script = null;
      started = false;
      /* One bounded retry; do not leave a failed request permanently latched. */
      if (attempts < 2 && active) timer = window.setTimeout(start, 1500);
    };
    timer = window.setTimeout(function () { if (script && script.onerror) script.onerror(); }, 15000);
    document.head.appendChild(script);
  }

  document.addEventListener('judgeip:before-swap', cleanup);
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(function (entries) {
      if (entries.some(function (entry) { return entry.isIntersecting; })) start();
    }, { rootMargin: '240px' });
    observer.observe(panel);
  } else {
    timer = window.setTimeout(start, 1500);
  }
})();
