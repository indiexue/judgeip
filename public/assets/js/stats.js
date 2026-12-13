/* JudgeIP — 站点统计条客户端刷新（常驻脚本，支持 SPA 与语言切换）。
   拉取 /api/stats 最新计数并渲染到页脚 [data-site-stats]；
   拉取失败保持隐藏，绝不展示虚构数字。 */
(function () {
  'use strict';

  if (window.__judgeSiteStatsInit || !window.fetch) return;
  window.__judgeSiteStatsInit = true;

  var cachedStats = null;
  var fmt = function (n) { return Number(n).toLocaleString('en-US'); };

  function t(zh, en) {
    var locale = document.documentElement.lang;
    if (locale === 'ja') return { Checked: '累計', times: '回', Today: '本日', 'Online since': '開始日' }[en] || en;
    if (locale === 'ko') return { Checked: '누적 검사', times: '회', Today: '오늘', 'Online since': '시작일' }[en] || en;
    if (typeof window.T === 'function') return window.T(zh, en);
    var lang = (document.documentElement.lang || '').toLowerCase();
    return lang.indexOf('en') === 0 ? en : zh;
  }

  function build(wrap, stats) {
    wrap.innerHTML =
      '<span class="site-stats__item">' +
        '<svg class="site-stats__icon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3 13V8h2v5H3zm4 0V3h2v10H7zm4 0V6h2v7h-2z"/></svg>' +
        t('已检测', 'Checked') + ' <strong class="mono" data-stats-total>' + fmt(stats.totalChecks) + '</strong> ' + t('次', 'times') +
      '</span>' +
      '<span class="site-stats__item site-stats__item--today">' +
        '<span class="site-stats__dot" aria-hidden="true"></span>' +
        t('今日', 'Today') + ' <strong class="mono" data-stats-today>' + fmt(stats.todayChecks) + '</strong> ' + t('次', 'times') +
      '</span>' +
      (stats.onlineSince ? '<span class="site-stats__item">' +
        '<svg class="site-stats__icon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M13 2h-9a1 1 0 0 0-1 1v10a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1zM5 4h6v2H5V4zm0 4h6v2H5V8z"/></svg>' +
        t('上线于', 'Online since') + ' <strong class="mono" data-stats-since>' + (stats.onlineSince || '') + '</strong>' +
      '</span>' : '');
    wrap.hidden = false;
  }

  function renderAll(stats) {
    if (!stats || !Number.isSafeInteger(stats.totalChecks) || stats.totalChecks < 1 || !Number.isSafeInteger(stats.todayChecks) || stats.todayChecks < 0) return;
    var wraps = document.querySelectorAll('[data-site-stats]');
    for (var i = 0; i < wraps.length; i++) {
      build(wraps[i], stats);
    }
  }

  function loadStats() {
    if (!document.querySelector('[data-site-stats]')) return;
    fetch('/api/stats', { headers: { Accept: 'application/json' } })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !data.ok || typeof data.totalChecks !== 'number') return;
        cachedStats = data;
        renderAll(data);
      })
      .catch(function () { /* 保持现状或继续隐藏 */ });
  }

  loadStats();

  document.addEventListener('judgeip:after-swap', function () {
    if (cachedStats) {
      renderAll(cachedStats);
    } else {
      loadStats();
    }
  });
})();
