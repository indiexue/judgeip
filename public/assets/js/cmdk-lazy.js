/* JudgeIP — 快捷搜索按需加载。SPA 会重新执行此文件，监听器只绑定一次。 */
(function () {
  'use strict';
  if (window.__judgeCmdkLazy || !document.body) return;
  window.__judgeCmdkLazy = true;

  var config = document.querySelector('script[data-cmdk-js][data-cmdk-css]');
  var jsUrl = config && config.getAttribute('data-cmdk-js') || '/assets/js/cmdk.js';
  var cssUrl = config && config.getAttribute('data-cmdk-css') || '/assets/css/cmdk.css';
  var isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');
  var loading = null;
  var stylesheet = null;
  var pendingOpen = false;
  var status = null;

  function report(zh, en) {
    if (!status || !status.isConnected) {
      status = document.createElement('span');
      status.className = 'sr-only';
      status.setAttribute('role', 'status');
      document.body.appendChild(status);
    }
    var enLang = window.I18N ? window.I18N.lang === 'en' : /^en/i.test(document.documentElement.lang);
    status.textContent = enLang ? en : zh;
  }

  function syncTriggers() {
    var triggers = document.querySelectorAll('[data-cmdk-open]');
    for (var i = 0; i < triggers.length; i++) {
      var kbd = triggers[i].querySelector('.cmdk-trigger__kbd');
      if (kbd) kbd.textContent = isMac ? '⌘K' : 'Ctrl K';
      if (pendingOpen) triggers[i].setAttribute('aria-busy', 'true');
      else triggers[i].removeAttribute('aria-busy');
    }
  }

  function cancelOpen() {
    pendingOpen = false;
    syncTriggers();
    if (status) status.textContent = '';
  }

  function panelReady() {
    return window.JudgeCmdk && typeof window.JudgeCmdk.open === 'function';
  }

  function loadAsset(tag, url) {
    return new Promise(function (resolve, reject) {
      var el = document.createElement(tag);
      var settled = false;
      var timer = window.setTimeout(function () { finish(false); }, 15000);
      function finish(ok) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        el.onload = el.onerror = null;
        if (ok) resolve(el);
        else {
          el.remove();
          reject(new Error('Quick search asset failed: ' + url));
        }
      }
      el.onload = function () { finish(true); };
      el.onerror = function () { finish(false); };
      if (tag === 'link') {
        el.rel = 'stylesheet';
        el.href = url;
        /* spa.js 仅同步 head 的样式表；与面板一起长驻 body，切页后仍可使用。 */
        document.body.appendChild(el);
      } else {
        el.src = url;
        document.head.appendChild(el);
      }
    });
  }

  function requestOpen() {
    pendingOpen = true;
    syncTriggers();
    report('正在加载快捷搜索…', 'Loading quick search…');
    if (loading) return;
    /* 先等 CSS 成功，避免首击打开无样式面板；失败时不留下不可重试的 Promise。 */
    loading = (stylesheet && stylesheet.isConnected ? Promise.resolve(stylesheet) : loadAsset('link', cssUrl))
      .then(function (link) {
        stylesheet = link;
        if (panelReady()) return;
        return loadAsset('script', jsUrl).then(function (script) {
          if (panelReady()) return;
          script.remove();
          throw new Error('Quick search did not initialize');
        });
      });
    loading.then(function () {
      loading = null;
      var shouldOpen = pendingOpen;
      cancelOpen();
      /* 完成后交回 cmdk.js，避免一次快捷键被两个监听器处理。 */
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeydown, true);
      document.removeEventListener('judgeip:before-swap', cancelOpen);
      document.removeEventListener('judgeip:after-swap', afterSwap);
      if (shouldOpen) window.JudgeCmdk.open();
    }, function () {
      loading = null;
      var shouldReport = pendingOpen;
      cancelOpen();
      if (shouldReport) report('快捷搜索加载失败，请再次点击或按 Ctrl/Cmd+K 重试。', 'Quick search failed to load. Click again or press Ctrl/Cmd+K to retry.');
    });
  }

  function onClick(event) {
    var btn = event.target && event.target.closest ? event.target.closest('[data-cmdk-open]') : null;
    if (!btn) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    requestOpen();
  }

  function onKeydown(event) {
    var key = (event.key || '').toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 'k') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (pendingOpen) cancelOpen();
      else requestOpen();
    } else if (key === 'escape' && pendingOpen) {
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelOpen();
    }
  }

  function afterSwap() {
    cancelOpen();
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeydown, true);
  document.addEventListener('judgeip:before-swap', cancelOpen);
  document.addEventListener('judgeip:after-swap', afterSwap);
  syncTriggers();
})();
