/* Fetch the non-critical homepage service snapshot when its panel is nearby. */
(function () {
  'use strict';

  var root = document.querySelector('[data-service-status]');
  if (!root || root.getAttribute('data-status-ready') === '1') return;
  root.setAttribute('data-status-ready', '1');

  var lang = document.documentElement.lang.toLowerCase().indexOf('en') === 0 ? 'en' : 'zh';
  var count = root.querySelector('[data-status-count]');
  var summary = root.querySelector('[data-status-summary]');
  var issues = root.querySelector('[data-status-issues]');
  var allclear = root.querySelector('[data-status-allclear]');
  var error = root.querySelector('[data-status-error]');
  var updated = root.querySelector('[data-status-updated]');
  var refresh = root.querySelector('[data-status-refresh]');
  var busy = false;
  var active = true;
  var hasSnapshot = false;
  var observer = null;
  var cancelRequest = null;

  function usable(data) {
    if (!data || !Array.isArray(data.badItems) || !Number.isFinite(new Date(data.checkedAt).getTime())) return false;
    var keys = ['total', 'okCount', 'badCount', 'maintCount', 'mutedCount'];
    if (!keys.every(function (key) { return Number.isInteger(data[key]) && data[key] >= 0; })) return false;
    return data.total > 0 && data.okCount + data.badCount + data.maintCount + data.mutedCount === data.total
      && data.badItems.every(function (item) {
        return item && typeof item.name === 'string' && typeof item.tagText === 'string';
      });
  }

  function render(data) {
    count.classList.toggle('is-warn', data.badCount > 0 || data.maintCount > 0);
    count.classList.toggle('is-good', data.badCount === 0 && data.maintCount === 0 && data.okCount > 0);
    count.classList.toggle('is-muted', data.okCount === 0 && data.badCount === 0 && data.maintCount === 0);
    count.textContent = String(data.okCount);
    var total = document.createElement('span');
    total.className = 'svcmini__total';
    total.textContent = '/' + data.total;
    count.appendChild(total);
    summary.textContent = lang === 'en'
      ? data.okCount + ' operational · ' + data.badCount + ' with issues · ' + data.maintCount + ' under maintenance · ' + data.mutedCount + ' without data'
      : data.okCount + ' 个正常 · ' + data.badCount + ' 个异常 · ' + data.maintCount + ' 个维护中 · ' + data.mutedCount + ' 个暂无数据';

    issues.textContent = '';
    data.badItems.slice(0, 3).forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'svcmini__issue';
      var name = document.createElement('span');
      name.className = 'svcmini__name';
      name.textContent = item.name;
      var tag = document.createElement('span');
      tag.className = 'tag ' + (item.tone === 'bad' ? 'tag--leak' : 'tag--warn');
      tag.textContent = item.tagText;
      li.appendChild(name);
      li.appendChild(tag);
      issues.appendChild(li);
    });
    issues.hidden = data.badCount === 0;
    allclear.hidden = data.badCount !== 0;
    allclear.textContent = data.mutedCount === data.total
      ? (lang === 'en' ? 'No readable status data. Open the official status pages to check.' : '暂未取得可读状态数据，请打开官方状态页核实。')
      : data.maintCount > 0
        ? (lang === 'en' ? 'Maintenance is reported; no other outages on readable status pages.' : '有服务正在维护，可读取的状态页未报告其他故障。')
        : (lang === 'en' ? 'No reported outages on readable status pages.' : '可读取的官方状态页未报告故障。');
    updated.textContent = (lang === 'en' ? 'Snapshot ' : '快照更新于 ') + new Date(data.checkedAt).toLocaleString(lang === 'en' ? 'en' : 'zh-CN');
    hasSnapshot = true;
  }

  /* The deadline includes the response body, even without AbortController. */
  function request(url) {
    return new Promise(function (resolve, reject) {
      var controller = 'AbortController' in window ? new AbortController() : null;
      var settled = false;
      var timer = window.setTimeout(function () { finish(new Error('status_timeout')); }, 8000);
      function finish(failure, data) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        cancelRequest = null;
        if (failure) {
          if (controller) controller.abort();
          reject(failure);
        } else {
          resolve(data);
        }
      }
      cancelRequest = function () { finish(new Error('status_cancelled')); };
      Promise.resolve().then(function () {
        if (settled) throw new Error('status_cancelled');
        return fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: controller ? controller.signal : undefined });
      }).then(function (res) {
        if (settled) throw new Error('status_cancelled');
        if (!res.ok) throw new Error('status_unavailable');
        return res.json();
      }).then(function (data) {
        if (!usable(data)) throw new Error('invalid_status');
        finish(null, data);
      }).catch(function (failure) { finish(failure); });
    });
  }

  function load(force) {
    if (busy || !active || !root.isConnected) return;
    if (observer) observer.disconnect();
    busy = true;
    root.setAttribute('aria-busy', 'true');
    if (refresh) refresh.disabled = true;
    error.hidden = true;
    if (!hasSnapshot) summary.textContent = lang === 'en' ? 'Loading official status…' : '正在读取官方状态…';

    return request('/api/status?lang=' + lang + (force ? '&refresh=1' : ''))
      .then(function (data) {
        if (active && root.isConnected) render(data);
      })
      .catch(function () {
        if (!active || !root.isConnected) return;
        error.hidden = false;
        error.textContent = hasSnapshot
          ? (lang === 'en' ? 'Refresh failed; the previous snapshot is still shown.' : '刷新失败，当前仍显示上次快照。')
          : (lang === 'en' ? 'Status is unavailable. Try again or open the full status page.' : '暂时无法读取状态，请重试或打开完整状态页。');
        if (!hasSnapshot) {
          summary.textContent = lang === 'en' ? 'Status unavailable' : '状态数据暂不可用';
          updated.textContent = lang === 'en' ? 'No snapshot received' : '尚未取得快照';
        }
      })
      .finally(function () {
        busy = false;
        if (!active) return;
        root.setAttribute('aria-busy', 'false');
        if (refresh) refresh.disabled = false;
      });
  }

  function onRefresh() { load(true); }
  function cleanup() {
    active = false;
    if (observer) observer.disconnect();
    if (cancelRequest) cancelRequest();
    if (refresh) {
      refresh.removeEventListener('click', onRefresh);
      refresh.disabled = false;
    }
    root.removeAttribute('data-status-ready');
    root.setAttribute('aria-busy', 'false');
    document.removeEventListener('judgeip:before-swap', cleanup);
  }
  if (refresh) {
    refresh.hidden = false;
    refresh.addEventListener('click', onRefresh);
  }
  document.addEventListener('judgeip:before-swap', cleanup);

  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(function (entries) {
      if (entries.some(function (entry) { return entry.isIntersecting; })) load(false);
    }, { rootMargin: '240px' });
    observer.observe(root);
  } else {
    load(false);
  }
})();
