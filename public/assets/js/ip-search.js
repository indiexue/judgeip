/* JudgeIP — 实时多数据源流式聚合查询（/ 与 /ip/<ip>）。
   公网地址的首屏 HTML 以加载骨架直出（无 JS 时自动回退为占位快照），本脚本接管计时与徽标推进；
   提交搜索框或点击「重新聚合」时也会切回同款骨架屏 + 右侧多源聚合进度面板，
   通过 /api/ipinfo/stream 逐行读取每个上游数据源的真实完成状态并点亮对应徽标、推进进度条与秒表，
   聚合完成后无刷新更新整页全部卡片（含评分、场景圆环、证据明细、风险路由、多库定位）并同步 URL。 */
(function () {
  'use strict';

  var T = window.T || function (zh) { return zh; };
  var lp = function (p) {
    var lang = document.documentElement.lang;
    if ((lang === 'ja' || lang === 'ko') && (p === '/' || p.startsWith('/?'))) return '/' + lang + p.slice(1);
    return window.I18N ? window.I18N.path(p) : p;
  };
  var isEn = !!(window.I18N && window.I18N.lang === 'en');

  function local(zh, en, ja, ko) {
    var lang = document.documentElement.lang;
    return lang === 'ja' ? ja : lang === 'ko' ? ko : T(zh, en);
  }

  // 样本数未过门槛时服务端不下发排名（样本照常积累）：回退显示不依赖样本量的真实检测指标，
  // 排名出现后取而代之。两个区块同一位置互斥，避免左栏留白。
  window.JudgeIPRankings = function (info) {
    var wrap = document.querySelector('[data-field="heroRankings"]');
    var metrics = document.querySelector('[data-field="heroMetrics"]');
    if (!wrap) return;
    var hasRanking = !!info.siteRanking;
    wrap.hidden = !hasRanking;
    if (!hasRanking) {
      if (metrics) {
        metrics.hidden = !!info.isBogon;
        if (!info.isBogon) {
          var listedCount = Array.isArray(info.dnsblListed) ? info.dnsblListed.length : 0;
          var totalCount = info.dnsblTotal || 4;
          var openLen = Array.isArray(info.openPorts) ? info.openPorts.length : 0;
          var rpkiText = info.rpkiStatus === 'valid' ? 'VALID' : info.rpkiStatus === 'invalid' ? 'INVALID' : '—';
          metrics.querySelector('.hero-kpis').innerHTML =
            '<div class="hero-kpi"><span class="hero-kpi__label">' + T('DNSBL 黑名单', 'Blocklists') + '</span><span class="hero-kpi__val mono ' + (listedCount > 0 ? 'is-bad' : 'is-good') + '">' + (info.version !== 4 ? 'IPv4' : listedCount + ' / ' + totalCount) + '</span></div>' +
            '<div class="hero-kpi"><span class="hero-kpi__label">' + T('公网开放端口', 'Open ports') + '</span><span class="hero-kpi__val mono">' + (info.version !== 4 ? '—' : !info.portsKnown ? '?' : openLen) + '</span></div>' +
            '<div class="hero-kpi"><span class="hero-kpi__label">' + T('RPKI 路由签名', 'RPKI ROA') + '</span><span class="hero-kpi__val mono ' + (info.rpkiStatus === 'valid' ? 'is-good' : info.rpkiStatus === 'invalid' ? 'is-bad' : '') + '">' + rpkiText + '</span></div>';
        }
      }
      return;
    }
    if (metrics) metrics.hidden = true;
    function set(name, value) {
      var el = wrap.querySelector('[data-rank="' + name + '"]');
      if (el) el.textContent = value;
    }
    var fmt = function (n) { return Number(n).toLocaleString('en-US'); };
    set('site', '#' + fmt(info.siteRanking.rank));
    set('siteTotal', ' / ' + fmt(info.siteRanking.total));
    set('percentile', typeof info.percentileRanking === 'number' ? info.percentileRanking.toFixed(1) + '%' : '—');
    set('asLabel', info.asn ? T('AS' + info.asn + ' 内排名', 'Rank in AS' + info.asn) : T('AS 内排名', 'AS rank'));
    set('as', info.asRanking ? '#' + fmt(info.asRanking.rank) : '—');
    set('asTotal', info.asRanking ? ' / ' + fmt(info.asRanking.total) : '');
    set('note', T('近 30 天已评分 IP · 同分并列', 'Scored IPs in the last 30 days · ties share a rank'));
  };

  var heroBox = document.getElementById('ip-hero');
  var form = document.querySelector('[data-ip-search-form]');
  if (!heroBox || !form || !window.fetch) return;

  var searchInput = form.querySelector('[data-ip-search-input]');
  var searchBtn = form.querySelector('[data-ip-search-btn]');
  var refreshBtn = document.querySelector('[data-ip-refresh]');
  var errorBox = document.querySelector('[data-search-error]');
  var errorText = document.querySelector('[data-search-error-text]');

  var aggTitle = heroBox.querySelector('[data-agg-title]');
  var aggPct = heroBox.querySelector('[data-agg-pct]');
  var aggElapsed = heroBox.querySelector('[data-agg-elapsed]');
  var aggTrack = heroBox.querySelector('[data-agg-track]');
  var aggBar = heroBox.querySelector('[data-agg-bar]');
  var aggDoneEl = heroBox.querySelector('[data-agg-done]');
  var aggRunningEl = heroBox.querySelector('[data-agg-running]');
  var aggOkEl = heroBox.querySelector('[data-agg-ok]');
  var aggFailEl = heroBox.querySelector('[data-agg-fail]');
  var aggChips = heroBox.querySelectorAll('[data-agg-source]');
  var resolvingLabel = heroBox.querySelector('[data-resolving-label]');
  var totalSources = aggChips.length || 10;
  var aggStats = { total: totalSources, completed: 0, ok: 0, skip: 0, fail: 0 };

  var activeController = null;
  var elapsedTimer = null;
  var elapsedStartedAt = 0;
  var queryGeneration = 0;
  var finishTimer = null;
  var v4WaitTimer = null;
  var awaitingV4Pending = false;
  var streamSourceRecords = {};

  function resetStreamRecords() {
    streamSourceRecords = {};
  }

  function recordStreamSource(msg) {
    if (!msg || !msg.id) return;
    streamSourceRecords[msg.id] = {
      id: msg.id,
      label: msg.label || msg.id,
      status: msg.status === 'ok' ? 'ok' : msg.status === 'skip' ? 'skip' : 'fail',
      detail: msg.detail || '',
      cached: !!msg.cached,
      ms: typeof msg.ms === 'number' ? msg.ms : null
    };
  }

  function renderLookupDetails(info) {
    var box = document.querySelector('[data-lookup-details]');
    if (!box) return;
    var tbody = box.querySelector('[data-lookup-details-body]');
    var summaryEl = box.querySelector('[data-lookup-summary-text]');
    var details = Array.isArray(info && info.sourceDetails) && info.sourceDetails.length > 0
      ? info.sourceDetails.map(function (sd) {
          var live = streamSourceRecords[sd.id];
          return {
            id: sd.id,
            label: sd.label || (live && live.label) || sd.id,
            status: sd.status || (live && live.status) || 'fail',
            detail: sd.detail || (live && live.detail) || '',
            cached: typeof sd.cached === 'boolean' ? sd.cached : !!(live && live.cached),
            ms: typeof sd.ms === 'number' ? sd.ms : (live && typeof live.ms === 'number' ? live.ms : null)
          };
        })
      : Object.keys(streamSourceRecords).map(function (k) { return streamSourceRecords[k]; });

    if (!details.length) {
      box.hidden = true;
      return;
    }
    var okCount = details.filter(function (d) { return d.status === 'ok'; }).length;
    if (summaryEl) {
      summaryEl.textContent = T(
        '查询明细 · ' + okCount + '/' + details.length + ' 个数据源成功',
        'Lookup Details · ' + okCount + '/' + details.length + ' sources ok'
      );
    }
    if (tbody) {
      tbody.innerHTML = details.map(function (sd) {
        var st = sd.status === 'ok' ? 'ok' : sd.status === 'skip' ? 'skip' : 'fail';
        var msText = typeof sd.ms === 'number' ? sd.ms + ' ms' : '—';
        return '<tr class="is-' + st + '">' +
          '<td class="mono">' + esc(sd.label) + '</td>' +
          '<td><span class="ld-badge ld-badge--' + st + '">' + st + '</span>' + (sd.cached ? '<span class="ld-cache">cache</span>' : '') + '</td>' +
          '<td class="mono is-num">' + esc(msText) + '</td>' +
          '<td class="dim">' + esc(sd.detail || '—') + '</td>' +
        '</tr>';
      }).join('');
    }
    box.hidden = false;
  }

  /* 首页本机 IP 结果持久化缓存（按当前访客 IP + 语言存 localStorage，回退 sessionStorage）：
     全站任意跳转后只要访客 IP 未变，回到首页直接恢复上次结果，不再触发流式重新检测；
     若访客 IP 发生变化、或用户点击「重新聚合」、或搜索其他 IP，则照常发起流式检测。
     同时保留后退缓存（BACK_CACHE_KEY）用于非本机查询页（/?ip=...、/ip/...）的浏览器后退瞬时恢复。 */
  var SELF_CACHE_KEY = 'judgeip_self_report_cache_v1';
  var SELF_CACHE_MAX = 4;
  var BACK_CACHE_KEY = 'judgeip_back_report_cache_v1';
  var BACK_CACHE_TTL_MS = 30 * 60 * 1000;
  var BACK_CACHE_MAX = 8;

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

  function readInitialVisitorIp() {
    var netEl = document.querySelector('[data-homenet]');
    var vis = netEl ? (netEl.getAttribute('data-visible-ip') || '').trim() : '';
    if (vis) return vis;
    if (heroBox.getAttribute('data-is-self') === '1') {
      var ipEl = document.getElementById('current-ip');
      var cur = ipEl ? (ipEl.getAttribute('data-mask-raw') || ipEl.getAttribute('data-copy-value') || ipEl.textContent || '').trim() : '';
      if (cur && cur.indexOf('*') === -1) return cur;
    }
    return '';
  }

  var initialVisitorIp = readInitialVisitorIp();

  function getPersistentStorage() {
    try {
      if (window.localStorage) return window.localStorage;
    } catch (e) {}
    try {
      if (window.sessionStorage) return window.sessionStorage;
    } catch (e) {}
    return null;
  }

  function buildSelfCacheKey(visitorIp) {
    var langKey = isEn ? 'en-v2' : 'zh-v2';
    var norm = normalizeIpKey(visitorIp);
    return norm ? (langKey + '|' + norm) : '';
  }

  function readSelfCacheMap() {
    var store = getPersistentStorage();
    if (!store) return {};
    try {
      var raw = store.getItem(SELF_CACHE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeSelfCacheMap(map) {
    var store = getPersistentStorage();
    if (!store) return;
    try {
      store.setItem(SELF_CACHE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function isCacheableReport(info) {
    if (!info || !info.ip || info.isBogon || info.lookupStatus === 'limited') return false;
    if (info.version === 4 && typeof info.score !== 'number') return false;
    return true;
  }

  function saveSelfSnapshot(visitorIp, info) {
    if (!isCacheableReport(info)) return;
    var primaryKey = buildSelfCacheKey(visitorIp || info.ip);
    var reportKey = buildSelfCacheKey(info.ip);
    if (!primaryKey && !reportKey) return;
    var map = readSelfCacheMap();
    var now = Date.now();
    var record = {
      info: info,
      isSelfMode: true,
      visitorIp: visitorIp || info.ip,
      savedAt: now
    };
    if (primaryKey) map[primaryKey] = record;
    if (reportKey && reportKey !== primaryKey) map[reportKey] = record;

    var keys = Object.keys(map).filter(function (k) {
      var entry = map[k];
      return entry && entry.info && typeof entry.savedAt === 'number';
    });
    keys.sort(function (a, b) { return (map[b].savedAt || 0) - (map[a].savedAt || 0); });
    var trimmedMap = {};
    for (var i = 0; i < Math.min(keys.length, SELF_CACHE_MAX); i++) {
      trimmedMap[keys[i]] = map[keys[i]];
    }
    writeSelfCacheMap(trimmedMap);
  }

  function loadSelfSnapshot(visitorIp) {
    var key = buildSelfCacheKey(visitorIp);
    if (!key) return null;
    var map = readSelfCacheMap();
    var entry = map[key];
    if (!entry || !entry.info) return null;
    return entry;
  }

  function clearSelfSnapshot(visitorIp) {
    var map = readSelfCacheMap();
    var key = buildSelfCacheKey(visitorIp);
    if (key && map[key]) {
      delete map[key];
      writeSelfCacheMap(map);
    }
  }

  function buildBackCacheKey(rawTarget, isSelfMode) {
    var langKey = isEn ? 'en-v2' : 'zh-v2';
    var normalized = isSelfMode ? 'me' : String(rawTarget || '').trim().toLowerCase();
    return langKey + '|' + normalized;
  }

  function readBackCacheMap() {
    try {
      var raw = window.sessionStorage.getItem(BACK_CACHE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeBackCacheMap(map) {
    try {
      window.sessionStorage.setItem(BACK_CACHE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function saveBackSnapshot(rawTarget, isSelfMode, info) {
    if (!isCacheableReport(info)) return;
    if (isSelfMode) {
      saveSelfSnapshot(initialVisitorIp || info.ip, info);
    }
    var map = readBackCacheMap();
    var now = Date.now();
    var key = buildBackCacheKey(rawTarget, isSelfMode);
    map[key] = { info: info, isSelfMode: !!isSelfMode, visitorIp: isSelfMode ? (initialVisitorIp || info.ip) : info.ip, savedAt: now };

    /* 清理过期项并限制条目上限，避免占满 sessionStorage */
    var keys = Object.keys(map).filter(function (k) {
      var entry = map[k];
      return entry && entry.info && typeof entry.savedAt === 'number' && (now - entry.savedAt) < BACK_CACHE_TTL_MS;
    });
    keys.sort(function (a, b) { return (map[b].savedAt || 0) - (map[a].savedAt || 0); });
    var trimmedMap = {};
    for (var i = 0; i < Math.min(keys.length, BACK_CACHE_MAX); i++) {
      trimmedMap[keys[i]] = map[keys[i]];
    }
    writeBackCacheMap(trimmedMap);
  }

  function loadBackSnapshot(rawTarget, isSelfMode) {
    var map = readBackCacheMap();
    var entry = map[buildBackCacheKey(rawTarget, isSelfMode)];
    if (!entry || !isCacheableReport(entry.info)) return null;
    if (Date.now() - (entry.savedAt || 0) >= BACK_CACHE_TTL_MS) return null;
    if (isSelfMode && initialVisitorIp) {
      var curKey = normalizeIpKey(initialVisitorIp);
      var entryVisitorKey = normalizeIpKey(entry.visitorIp || entry.info.ip);
      var entryInfoKey = normalizeIpKey(entry.info.ip);
      if (curKey && curKey !== entryVisitorKey && curKey !== entryInfoKey) {
        return null;
      }
    }
    return entry;
  }

  function restoreFromBackSnapshot(entry, rawTarget, restoreOpts) {
    if (!entry || !entry.info || !heroBox.isConnected) return false;
    var isSelfMode = !!entry.isSelfMode;
    heroBox.setAttribute('data-is-self', isSelfMode ? '1' : '0');
    applyReportToDom(entry.info, isSelfMode, { restored: true, refreshMultiGeo: !!(restoreOpts && restoreOpts.refreshMultiGeo) });
    if (searchInput) {
      searchInput.value = isSelfMode ? '' : (rawTarget && rawTarget !== 'me' ? rawTarget : entry.info.ip);
    }
    exitLoading();
    return true;
  }

  function startElapsedTicker(startedAt) {
    elapsedStartedAt = startedAt;
    if (aggElapsed) aggElapsed.textContent = '0.0s';
    window.clearInterval(elapsedTimer);
    elapsedTimer = window.setInterval(function () {
      var sec = ((Date.now() - elapsedStartedAt) / 1000).toFixed(1);
      if (aggElapsed) aggElapsed.textContent = sec + 's';
    }, 100);
  }

  function ptrCell(info, cls) {
    if (info.ptrStatus === 'found' || (!info.ptrStatus && info.ptrRecord && info.ptrRecord !== '—')) {
      return '<span class="' + (cls || 'mono') + '" data-mask-kind="ptr">' + esc(info.ptrRecord) + '</span>';
    }
    return '<span class="geo__note">' + (info.ptrStatus === 'none' ? T('未设置', 'Not set') : T('查询失败', 'Lookup failed')) + '</span>';
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function maskIp(value) {
    if (value.indexOf(':') !== -1) return value.split(':').slice(0, 2).join(':') + ':*:*';
    var octets = value.split('.');
    return octets.length === 4 ? octets[0] + '.' + octets[1] + '.*.*' : '*.*.*.*';
  }

  function isMasked() {
    var button = document.querySelector('[data-mask-toggle]');
    return !!button && button.getAttribute('aria-pressed') === 'true';
  }

  function setFieldHtml(name, html) {
    var el = document.querySelector('[data-field="' + name + '"]');
    if (el) el.innerHTML = html;
  }

  function setFieldText(name, text) {
    var el = document.querySelector('[data-field="' + name + '"]');
    if (el) el.textContent = text;
  }

  function showError(msg) {
    if (!errorBox || !errorText) return;
    if (!msg) {
      errorBox.hidden = true;
      errorText.textContent = '';
    } else {
      errorText.textContent = msg;
      errorBox.hidden = false;
    }
  }

  function scoreRiskTier(score, version, factors) {
    if (typeof score !== 'number') {
      return {
        cls: 'muted',
        badge: 'gray',
        label: T('暂未评分', 'No score'),
        desc: version === 6
          ? T('端口与黑名单数据仅覆盖 IPv4，暂不出综合分', 'Port and blocklist feeds cover IPv4 only')
          : T('基础归属或风险数据源未返回，暂不出分', 'Core network or risk sources did not respond')
      };
    }
    // 分级名称描述适用程度，说明写出最主要的扣分项（与服务端渲染一致）
    var top = (factors || []).filter(function (f) { return f.delta < 0 && f.key !== 'clamp'; }).sort(function (a, b) { return a.delta - b.delta; })[0];
    var desc = top
      ? T('主要扣分：' + top.status + '（' + top.delta + '）', 'Main deduction: ' + top.status + ' (' + top.delta + ')')
      : T('已查来源未见扣分项，不保证平台放行', 'No deductions in checked sources; platform acceptance is not guaranteed');
    if (score >= 90) return { cls: 'excellent', badge: 'green', label: T('优', 'Excellent'), desc: desc };
    if (score >= 80) return { cls: 'good', badge: 'green', label: T('良好', 'Good'), desc: desc };
    if (score >= 68) return { cls: 'ok', badge: 'green', label: T('一般', 'Fair'), desc: desc };
    if (score >= 50) return { cls: 'warn', badge: 'amber', label: T('受限', 'Restricted'), desc: desc };
    if (score >= 30) return { cls: 'bad', badge: 'danger', label: T('风险较高', 'Elevated risk'), desc: desc };
    return { cls: 'danger', badge: 'danger', label: T('高风险', 'High risk'), desc: desc };
  }

  function refreshMultiGeo(ip, fresh) {
    var geoSec = document.querySelector('[data-geo]');
    if (!geoSec) return;
    geoSec.setAttribute('data-ip', ip);

    if (window.JudgeGeo && typeof window.JudgeGeo.refresh === 'function') {
      window.JudgeGeo.refresh({ ip: ip, isSelf: false, force: !!fresh });
      return;
    }

    var cfVal = geoSec.querySelector('[data-geo-source="cloudflare"] .row__value');
    if (cfVal) {
      cfVal.innerHTML = '<span class="geo__note">' + T('仅支持查询本机 IP', 'Only your own IP can be looked up') + '</span>';
    }
    ['maxmind', 'ipinfo', 'ip2location', 'dbip'].forEach(function (k) {
      var v = geoSec.querySelector('[data-geo-source="' + k + '"] .row__value');
      if (v) v.innerHTML = '<span class="geo__note">' + T('查询中…', 'Looking up…') + '</span>';
    });

    var SHORT_NAMES = { CN: T('中国大陆', 'Mainland China'), HK: T('中国香港', 'Hong Kong'), MO: T('中国澳门', 'Macau'), TW: T('中国台湾', 'Taiwan') };
    var regionNames = null;
    try {
      if (window.Intl && Intl.DisplayNames) regionNames = new Intl.DisplayNames([window.I18N ? window.I18N.locale : 'zh-CN'], { type: 'region' });
    } catch (e) { regionNames = null; }

    function countryLabel(code) {
      if (!/^[A-Z]{2}$/.test(code || '')) return '';
      var flag = String.fromCodePoint
        ? String.fromCodePoint(0x1F1E6 + code.charCodeAt(0) - 65, 0x1F1E6 + code.charCodeAt(1) - 65) + ' '
        : '';
      var name = SHORT_NAMES[code] || code;
      if (!SHORT_NAMES[code]) {
        try { name = (regionNames && regionNames.of(code)) || code; } catch (e) { name = code; }
      }
      return flag + name;
    }

    function fillGeoRow(key, place, noteText) {
      var c = geoSec.querySelector('[data-geo-source="' + key + '"] .row__value');
      if (!c) return;
      var parts = [];
      if (place) {
        var cnt = countryLabel((place.country || '').toUpperCase());
        var reg = place.region || '';
        var cty = place.city || '';
        if (cnt) parts.push(cnt);
        if (reg) parts.push(reg);
        if (cty && cty.toLowerCase() !== reg.toLowerCase()) parts.push(cty);
      }
      c.textContent = '';
      if (!parts.length) {
        var noteSpan = document.createElement('span');
        noteSpan.className = 'geo__note';
        noteSpan.textContent = noteText || T('库中无位置数据', 'No location in this database');
        c.appendChild(noteSpan);
        return;
      }
      for (var i = 0; i < parts.length; i++) {
        if (i > 0) {
          var sep = document.createElement('span');
          sep.className = 'geo__sep';
          sep.setAttribute('aria-hidden', 'true');
          sep.textContent = '/';
          c.appendChild(sep);
        }
        var sp = document.createElement('span');
        sp.textContent = parts[i];
        c.appendChild(sp);
      }
    }

    window.fetch('/geo/api?ip=' + encodeURIComponent(ip), {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-Requested-With': 'ipcx' }
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.ok || !data.sources) return;
        ['ip2location', 'dbip', 'ipinfo', 'maxmind'].forEach(function (key) {
          var item = data.sources[key];
          if (item && item.status === 'ok') fillGeoRow(key, item, '');
          else fillGeoRow(key, null, item && item.reason === 'limited' ? T('查询额度已用完', 'Lookup quota used up') : T('查询失败', 'Lookup failed'));
        });
        var consensusEl = geoSec.querySelector('[data-field="geoConsensus"]');
        if (consensusEl && data.consensus && data.consensus.country) {
          var c = data.consensus;
          consensusEl.textContent = T(
            '按库族去重：' + c.familiesAgreed + '/' + c.familiesTotal + ' 一致 (' + c.country + ')',
            'By DB family: ' + c.familiesAgreed + '/' + c.familiesTotal + ' agree (' + c.country + ')'
          );
        }
      })
      .catch(function () {});
  }

  function applyReportToDom(info, isSelfMode, reportOpts) {
    heroBox.classList.remove('is-resolving-ip');
    if (resolvingLabel) resolvingLabel.hidden = true;
    var currentIpEl = document.getElementById('current-ip');
    if (currentIpEl) {
      currentIpEl.setAttribute('data-mask-kind', 'ip');
      currentIpEl.setAttribute('data-mask-raw', info.ip);
      currentIpEl.removeAttribute('data-copy-value');
      currentIpEl.textContent = info.ip;
    }
    setFieldText('protoVersion', 'IPv' + info.version);
    var cliEl = document.querySelector('[data-field="cliCmd"]');
    var rawCli = 'curl -sL judgeip.com/' + info.ip;
    if (cliEl) {
      cliEl.setAttribute('data-mask-kind', 'text');
      cliEl.setAttribute('data-mask-raw', rawCli);
      cliEl.textContent = rawCli;
    }
    var cliCopyBtn = document.getElementById('copy-cli-cmd');
    if (cliCopyBtn) {
      cliCopyBtn.setAttribute('data-copy', rawCli);
    }
    var statusWrap = document.querySelector('[data-field="heroStatusWrap"]');
    if (statusWrap) statusWrap.hidden = !!isSelfMode;
    var backLink = document.querySelector('[data-field="backMyIp"]');
    if (backLink) backLink.hidden = !!isSelfMode;

    var selfPanels = document.querySelectorAll('[data-self-only]');
    for (var s = 0; s < selfPanels.length; s++) {
      selfPanels[s].hidden = !isSelfMode;
    }
    var multiGeoEl = document.getElementById('multi-geo');
    if (multiGeoEl && multiGeoEl.classList) {
      multiGeoEl.classList.toggle('group--span2', !isSelfMode);
    }
    var netConnEl = document.getElementById('net-conn');
    if (netConnEl && netConnEl.classList) {
      netConnEl.classList.toggle('group--span2', !!info.isBogon);
    }

    var publicPanels = document.querySelectorAll('[data-public-panel]');
    for (var p = 0; p < publicPanels.length; p++) {
      publicPanels[p].hidden = !!info.isBogon;
    }

    var cardLink = document.getElementById('share-card-link');
    if (cardLink) {
      var rawCardHref = lp('/card') + '?ip=' + encodeURIComponent(info.ip);
      cardLink.setAttribute('data-raw-href', rawCardHref);
      cardLink.href = rawCardHref;
    }
    var pfLink = document.getElementById('platforms-check-link');
    if (pfLink) pfLink.href = lp('/platforms') + '?ip=' + encodeURIComponent(info.ip);
    var cmpLink = document.getElementById('compare-ips-link');
    if (cmpLink) cmpLink.href = lp('/compare') + '?ips=' + encodeURIComponent(info.ip) + ',8.8.8.8,1.1.1.1';
    document.title = (isMasked() ? maskIp(info.ip) : info.ip) + T(' 的 IP 归属与威胁情报查询 · JudgeIP', ': owner, network type and threat data · JudgeIP');

    var uncertainTip = T('多库类型判定存在分歧或样本偏少', 'Sources disagree or evidence is sparse');
    var ipTypeHtml =
      '<span class="badge badge--solid badge--' + esc(info.ipTypeTone) + '">' +
        esc(info.ipTypeLabel) +
        (info.typeMix && info.typeMix.uncertain
          ? '<span class="micro-badge micro-badge--uncertain" tabindex="0" data-tip="' + esc(uncertainTip) + '" aria-label="' + esc(uncertainTip) + '">?</span>'
          : '') +
      '</span>';
    if (info.typeMix && info.typeMix.split) {
      var mixLabel = isEn ? info.typeMix.labelEn : info.typeMix.label;
      var mixTitle = T(
        '加权投票：住宅/非机房 ' + info.typeMix.resPct + '% vs 机房 ' + info.typeMix.dcPct + '%',
        'Weighted votes: Residential/ISP ' + info.typeMix.resPct + '% vs Hosting ' + info.typeMix.dcPct + '%'
      );
      ipTypeHtml += '<span class="mix-pill" style="--mix-res:' + Number(info.typeMix.resPct) + '%;--mix-dc:' + Number(info.typeMix.dcPct) + '%" tabindex="0" data-tip="' + esc(mixTitle) + '">' + esc(mixLabel) + '</span>';
    }
    if (info.asnConflict) {
      var confTitle = isEn ? (info.asnConflict.summaryEn || info.asnConflict.summary) : info.asnConflict.summary;
      ipTypeHtml += '<span class="badge badge--solid badge--amber badge--conflict" tabindex="0" data-tip="' + esc(confTitle) + '"><span class="micro-badge micro-badge--conflict" aria-hidden="true">!</span>' + T('ASN 声明冲突', 'ASN Conflict') + '</span>';
    }
    var ispLabel = {
      dual: local('双 ISP 住宅', 'Dual ISP residential', 'デュアル ISP 住宅回線', '듀얼 ISP 가정용'),
      single: local('单 ISP', 'Single ISP', 'シングル ISP', '단일 ISP'),
      hosting: local('机房', 'Datacenter', 'データセンター', '데이터센터')
    }[info.ispClass];
    if (ispLabel) {
      ipTypeHtml += '<span class="badge badge--solid badge--' + (info.ispClass === 'hosting' ? 'amber' : 'green') + '">' + esc(ispLabel) + '</span>';
    }
    if (info.asnTrust && info.asnTrust.relief > 0) {
      var trustPct = Math.round(info.asnTrust.relief * 100);
      var trustTitle = isEn ? (info.asnTrust.basisEn || info.asnTrust.basis) : info.asnTrust.basis;
      ipTypeHtml += '<span class="badge badge--green" tabindex="0" data-tip="' + esc(trustTitle) + '">' + T('高信誉 ASN (-' + trustPct + '%)', 'Trusted ASN (-' + trustPct + '%)') + '</span>';
    }
    var origin = info.ipOrigin;
    var originRow = document.querySelector('[data-origin-row]');
    var native = origin ? origin.status === 'native' : info.ipOrigin === undefined ? info.isNative : null;
    var originLabel = native ? local('原生 IP', 'Native IP', 'ネイティブ IP', '네이티브 IP') : local('广播 IP', 'Broadcast IP', '国外登録 IP', '해외 등록 IP');
    if (originRow) {
      originRow.hidden = !origin;
      setFieldText('ipOrigin', origin ? originLabel + ' · RIR ' + origin.rirCountry + ' / GeoIP ' + origin.geoCountry : '');
    }
    if (info.isProxy) {
      ipTypeHtml += '<span class="badge badge--solid badge--danger">' + esc(info.proxyLabel) + '</span>';
    }
    setFieldHtml('ipType', ipTypeHtml);

    setFieldText('isp', info.isp);
    setFieldText('org', info.org);
    var ispNorm = String(info.isp || '').trim().replace(/\s+/g, ' ');
    var orgNorm = String(info.org || '').trim().replace(/\s+/g, ' ');
    var sameIspOrg = !!(ispNorm && orgNorm && ispNorm !== '—' && orgNorm !== '—' && ispNorm.toLowerCase() === orgNorm.toLowerCase());
    var ispLabelEl = document.querySelector('[data-isp-label]');
    if (ispLabelEl) {
      ispLabelEl.textContent = sameIspOrg ? T('运营商 (ISP)/所属机构', 'ISP / Organization') : T('运营商 (ISP)', 'ISP');
    }
    var orgRowEl = document.querySelector('[data-org-row]');
    if (orgRowEl) orgRowEl.hidden = sameIspOrg;
    var dcBadgeHtml = info.isDatacenter ? '<span class="badge badge--danger">' + T('机房 / IDC', 'IDC / Hosting') + '</span>' : '';
    var dcMergedEl = document.querySelector('[data-field="datacenterMerged"]');
    if (dcMergedEl) {
      dcMergedEl.hidden = !(sameIspOrg && info.isDatacenter);
      dcMergedEl.innerHTML = sameIspOrg && info.isDatacenter ? ' ' + dcBadgeHtml : '';
    }
    if (info.asn) {
      setFieldHtml(
        'asn',
        '<a class="asn-link mono" href="' + lp('/asn/' + info.asn) + T('" title="查看 ', '" title="Network profile of ') + esc(info.asnCode) + T(' 网络画像">', '">') + esc(info.asnCode) + '</a>' +
        '<a class="asn-whois dim" href="' + lp('/whois') + '?q=' + esc(info.asnCode) + T('" title="', '" title="Raw registration data for ') + esc(info.asnCode) + T(' 原始注册信息">whois</a>', '">whois</a>')
      );
    } else {
      setFieldText('asn', '—');
    }
    var domEl = document.querySelector('[data-field="domain"]');
    var domSep = document.querySelector('[data-field="domainSep"]');
    var hasDom = !!(info.domain && info.domain !== '—');
    if (domSep) domSep.hidden = !hasDom;
    if (domEl) {
      domEl.textContent = info.domain || '—';
      domEl.hidden = !hasDom;
    }

    var rirPrefixHtml = '<span data-field="rirName">' + esc(info.rirName) + '</span>' +
      (info.rirCountry ? '<span class="dim mono"> (' + esc(info.rirCountry) + ')</span>' : '') +
      (info.bgpPrefix && info.bgpPrefix !== '—'
        ? '<span class="dim"> · </span><a class="asn-link mono" data-mask-kind="cidr" href="' + lp('/ip-calc') + '?q=' + encodeURIComponent(info.bgpPrefix) + '">' + esc(info.bgpPrefix) + '</a>'
        : '');
    setFieldHtml('rirPrefix', rirPrefixHtml);

    setFieldHtml('datacenter', !sameIspOrg ? dcBadgeHtml : '');
    setFieldHtml('threat', '<span class="badge badge--' + (info.hasThreat === null ? 'gray' : info.hasThreat ? 'danger' : 'green') + '">' + esc(info.threatLabel) + '</span>');
    setFieldHtml('proxy', '<span class="badge badge--' + (info.isProxy === null ? 'gray' : info.isProxy ? 'amber' : 'green') + '">' + esc(info.proxyLabel) + '</span>');

    var sharingRow = document.querySelector('[data-sharing-row]');
    var shHtml = '';
    if (info.deviceSharing) {
      var ds = info.deviceSharing;
      var dsBadge = ds.tone === 'ok' ? 'green' : ds.tone === 'warn' ? 'amber' : ds.tone === 'leak' ? 'danger' : 'gray';
      shHtml += '<span class="badge badge--' + dsBadge + '" tabindex="0" data-tip="' + esc(isEn ? ds.noteEn : ds.note) + '">' +
        esc(isEn ? ds.labelEn : ds.label) +
        (ds.tier === 'unobserved' ? '<span class="micro-badge micro-badge--uncertain" aria-hidden="true">?</span>' : '') +
        '</span>';
    }
    if (typeof info.subnetNeighbors === 'number' && info.subnetCidr) {
      var nb = info.subnetNeighbors;
      var nbBadge = nb >= 10 ? 'danger' : nb >= 3 ? 'amber' : nb > 0 ? 'gray' : 'green';
      shHtml += '<span class="badge badge--' + nbBadge + '" data-mask-kind="text" tabindex="0" data-tip="' + esc(T('IPsum 威胁索引中同一 /24 网段的命中 IP 数', 'IPsum threat feed hits inside the same /24 subnet')) + '">' +
        esc(T(info.subnetCidr + ' 同段命中 ' + nb, info.subnetCidr + ' · ' + nb + ' /24 hits')) +
        '</span>';
    }
    if (sharingRow) {
      sharingRow.hidden = !shHtml;
    }
    setFieldHtml('sharingSubnet', shHtml);

    setFieldHtml('heroPtr', ptrCell(info, 'current__host mono'));
    renderLookupDetails(info);

    var tier = typeof info.score === 'number' && info.reputationCoverage !== 'complete' && info.hasThreat !== true
          ? { cls: 'muted', badge: 'gray', label: T('信誉证据不足', 'Limited reputation evidence'), desc: T('分数受证据上限限制；不代表已发现滥用，也不能判为纯净', 'Score capped for missing evidence; neither proof of abuse nor a clean verdict') }
          : scoreRiskTier(info.score, info.version, info.factors);
    var scoreEl = document.querySelector('[data-field="score"]');
    if (scoreEl) {
      scoreEl.className = 'hero-score__main is-' + tier.cls;
      scoreEl.innerHTML =
        '<span class="hero-score__num mono">' + (typeof info.score === 'number' ? Number(info.score) : '—') + '</span>' +
        '<div class="hero-score__verdict">' +
          '<span class="hero-score__pill badge badge--solid badge--' + tier.badge + '">' + esc(tier.label) + '</span>' +
          '<p class="hero-score__desc">' + esc(tier.desc) + '</p>' +
        '</div>';
    }

    var gradeEl = document.querySelector('[data-field="gradeBadge"]');
    if (gradeEl) {
      var sources = info.sourceDetails || [];
      var ok = sources.filter(function (s) { return s.status === 'ok'; }).length;
      var coverage = sources.length ? local('置信度 ', 'Confidence ', '信頼度 ', '신뢰도 ') + Math.round(100 * ok / sources.length) + '% · ' + ok + '/' + sources.length + local(' 源', ' sources', ' 件', '개 출처') : '';
      var letter = info.grade === 'A+' ? 'S' : info.grade === 'F' ? 'D' : info.grade;
      gradeEl.className = 'badge badge--' + (typeof info.score === 'number' ? 'blue' : 'gray');
      gradeEl.textContent = typeof info.score === 'number'
        ? local('等级 ', 'Grade ', '評価 ', '등급 ') + letter + (coverage ? ' · ' + coverage : '')
        : coverage || (info.isBogon ? T('内网保留', 'Reserved') : T('数据源不可达', 'Unavailable'));
    }

    var scoreSpectrum = document.querySelector('[data-field="scoreSpectrum"]');
    var hasScore = typeof info.score === 'number';
    var isPartialSpectrum = hasScore && info.hasThreat === null;
    if (scoreSpectrum) {
      scoreSpectrum.hidden = !hasScore;
      scoreSpectrum.classList.toggle('is-partial', isPartialSpectrum);
    }
    var spectrumNote = document.querySelector('[data-field="spectrumNote"]');
    if (spectrumNote) {
      spectrumNote.hidden = !isPartialSpectrum;
    }
    var specEl = document.querySelector('[data-field="spectrumThumb"]');
    if (specEl) {
      var oldThumb = specEl.querySelector('.spectrum__thumb');
      if (oldThumb) oldThumb.remove();
      if (hasScore) {
        var thumb = document.createElement('span');
        thumb.className = 'spectrum__thumb is-' + tier.cls;
        thumb.style.left = Math.max(2, Math.min(98, Number(info.score))) + '%';
        specEl.appendChild(thumb);
      }
    }

    if (info.isBogon) {
      setFieldHtml('heroReasons', '<li class="hero-reasons__item is-muted"><span class="hero-reasons__dot">·</span><span>' + esc(info.bogonReason || T('保留或内网地址，不参与公网纯净度评分', 'Private or reserved range; not scored')) + '</span></li>');
    } else if (Array.isArray(info.factors)) {
      var signDelta = function (d) { return d > 0 ? '+' + d : d < 0 ? '−' + Math.abs(d) : '0'; };
      var negs = info.factors.filter(function (f) { return f.delta < 0 && f.key !== 'clamp'; });
      var reasonsHtml = '';
      if (negs.length > 0) {
        reasonsHtml = negs.map(function (f) {
          return '<li class="hero-reasons__item ' + (f.key === 'coverage' ? 'is-muted' : 'is-bad') + '"><span class="hero-reasons__dot">' + (f.key === 'coverage' ? '·' : '×') + '</span><span>' + esc(f.label) + '：' + esc(f.status) + '（<span class="mono">' + signDelta(f.delta) + '</span>）</span></li>';
        }).join('');
      } else if (typeof info.score === 'number') {
        reasonsHtml =
          '<li class="hero-reasons__item is-good"><span class="hero-reasons__dot">✓</span><span>' + T('网络类型与注册归属核验正常，无扣分项', 'Network type and RIR origin verified with zero deductions') + '</span></li>' +
          '<li class="hero-reasons__item is-good"><span class="hero-reasons__dot">✓</span><span>' + T((info.dnsblTotal || 4) + ' 个 DNSBL 黑名单与威胁库均未命中', 'Clean across all ' + (info.dnsblTotal || 4) + ' DNSBLs and threat feeds') + '</span></li>';
      } else {
        reasonsHtml = '<li class="hero-reasons__item is-muted"><span class="hero-reasons__dot">·</span><span>' + esc(tier.desc) + '</span></li>';
      }
      setFieldHtml('heroReasons', reasonsHtml);
    }

    window.JudgeIPRankings(info);

    // 同步 6 项「全绿即纯净 / 见红即风险」速览灯阵与 Hero 顶边语义色
    (function renderPurityMatrix() {
      var matrixEl = document.querySelector('[data-field="heroMatrix"]');
      if (info.isBogon) {
        heroBox.setAttribute('data-verdict', 'muted');
        if (matrixEl) matrixEl.hidden = true;
        return;
      }
      var netTone = info.ipTypeTone === 'green'
        ? 'ok'
        : info.ipTypeTone === 'danger'
          ? 'risk'
          : (info.ipTypeTone === 'amber' || info.ipTypeTone === 'blue')
            ? 'warn'
            : 'muted';
      var originTone = native === true ? 'ok' : native === false ? 'warn' : 'muted';
      var originVal = native == null ? local('归属未知', 'Unknown', '不明', '알 수 없음') : originLabel;
      var proxyTone = info.isProxy === false ? 'ok' : info.isProxy === true ? 'risk' : 'muted';
      var proxyVal = info.isProxy === false ? T('无代理', 'No Proxy') : info.isProxy === true ? (info.proxyLabel || T('代理 / VPN', 'Proxy / VPN')) : T('未取得', 'Pending');
      var threatTone = info.hasThreat === false ? 'ok' : info.hasThreat === true ? 'risk' : 'muted';
      var threatVal = info.hasThreat === false ? T('无威胁', 'No Threats') : info.hasThreat === true ? (info.threatLabel || T('命中威胁', 'Flagged')) : T('未取得', 'Pending');
      var listedLen = Array.isArray(info.dnsblListed) ? info.dnsblListed.length : 0;
      var dnsblTotal = info.dnsblTotal || 0;
      var dnsblTone = info.version !== 4 || dnsblTotal === 0 ? 'muted' : listedLen > 0 ? 'risk' : 'ok';
      var dnsblVal = info.version !== 4
        ? T('仅 IPv4', 'IPv4 Only')
        : dnsblTotal === 0
          ? T('未取得', 'Pending')
          : listedLen > 0
            ? T('命中 ' + listedLen + '/' + dnsblTotal, listedLen + '/' + dnsblTotal + ' Hits')
            : T('0/' + dnsblTotal + ' 全绿', '0/' + dnsblTotal + ' Clean');
      var nb = typeof info.subnetNeighbors === 'number' ? info.subnetNeighbors : null;
      var subnetTone = nb === null ? 'muted' : nb >= 10 ? 'risk' : nb >= 3 ? 'warn' : 'ok';
      var subnetVal = nb === null
        ? (info.version === 6 ? T('仅 IPv4', 'IPv4 Only') : T('未取得', 'Pending'))
        : nb === 0
          ? T('0/255 洁净', '0/255 Clean')
          : nb >= 10
            ? T('脏段 ' + nb + ' 命中', nb + ' Dirty')
            : nb >= 3
              ? T('同段 ' + nb + ' 命中', nb + ' Hits')
              : T('偶发 ' + nb + ' 命中', nb + ' Sparse');

      var items = [
        { key: 'network', label: T('网络类型', 'Network'), val: info.ipTypeLabel || '—', tone: netTone },
        { key: 'origin', label: local('IP 来源', 'IP origin', 'IP の登録地域', 'IP 출처'), val: originVal, tone: originTone },
        { key: 'proxy', label: T('代理 / VPN', 'Proxy / VPN'), val: proxyVal, tone: proxyTone },
        { key: 'threat', label: T('威胁情报', 'Threat'), val: threatVal, tone: threatTone },
        { key: 'dnsbl', label: T('黑名单', 'Blocklists'), val: dnsblVal, tone: dnsblTone },
        { key: 'subnet', label: T('同段 /24', 'Subnet /24'), val: subnetVal, tone: subnetTone }
      ];
      var okCount = 0;
      var riskCount = 0;
      var warnCount = 0;
      for (var i = 0; i < items.length; i++) {
        if (items[i].tone === 'ok') okCount++;
        else if (items[i].tone === 'risk') riskCount++;
        else if (items[i].tone === 'warn') warnCount++;
      }
      var verdict = riskCount > 0 ? 'risk' : warnCount > 0 ? 'warn' : okCount >= 4 ? 'clean' : 'muted';
      var summary = riskCount > 0
        ? T('发现 ' + riskCount + ' 项风险信号', riskCount + (riskCount > 1 ? ' Risk Flags' : ' Risk Flag'))
        : warnCount > 0
          ? T(okCount + '/6 项全绿 · ' + warnCount + ' 项注意', okCount + '/6 Green · ' + warnCount + ' Caution')
          : okCount === 6
            ? T('6/6 全绿纯净 · ALL CLEAR', '6/6 All Green · ALL CLEAR')
            : okCount >= 4
              ? T(okCount + '/6 核心全绿 · CLEAN', okCount + '/6 Core Green · CLEAN')
              : T('等待多源核验', 'Awaiting verification');

      heroBox.setAttribute('data-verdict', verdict);
      if (!matrixEl) return;
      matrixEl.hidden = false;
      matrixEl.className = 'hero-matrix is-' + verdict;
      var verdictEl = document.querySelector('[data-field="heroMatrixVerdict"]');
      if (verdictEl) {
        verdictEl.className = 'hero-matrix__verdict is-' + verdict;
        verdictEl.innerHTML = '<span class="hero-matrix__pulse" aria-hidden="true"></span><span>' + esc(summary) + '</span>';
      }
      var gridEl = document.querySelector('[data-field="heroMatrixGrid"]');
      if (gridEl) {
        gridEl.innerHTML = items.map(function (it) {
          var ico = it.tone === 'ok' ? '✓' : it.tone === 'risk' ? '×' : it.tone === 'warn' ? '!' : '·';
          return '<div class="matrix-cell is-' + it.tone + '" data-matrix-key="' + it.key + '">' +
            '<span class="matrix-cell__label">' + esc(it.label) + '</span>' +
            '<span class="matrix-cell__val"><span class="matrix-cell__icon" aria-hidden="true">' + ico + '</span><span>' + esc(it.val) + '</span></span>' +
          '</div>';
        }).join('');
      }
    })();

    setFieldHtml(
      'country',
      (info.flagEmoji ? '<span class="flag">' + esc(info.flagEmoji) + '</span> ' : '') +
      '<strong>' + esc(info.countryZh) + '</strong>' +
      (info.countryCode ? ' <span class="dim mono">' + esc(info.countryCode) + '</span>' : '')
    );
    setFieldText('region', info.region);
    setFieldText('city', info.city);
    var sampleRow = document.querySelector('[data-sample-row]');
    if (sampleRow) {
      var sample = info.asnSample;
      sampleRow.hidden = !(info.asn && sample && sample.count > 0);
      if (!sampleRow.hidden) {
        var avg = sample.count >= 3 && typeof sample.average === 'number'
          ? local('均分 ', 'Avg ', '平均 ', '평균 ') + sample.average + ' · ' : '';
        setFieldText('asnSample', 'AS' + info.asn + ' · ' + avg + sample.count + local(' 测 · 30 天', ' checks · 30d', ' 件 · 30日', '건 · 30일'));
      }
    }
    var botRow = document.querySelector('[data-botshare-row]');
    if (botRow) {
      var share = info.asnTraffic;
      botRow.hidden = !share;
      setFieldHtml('botShare', share
        ? '<span class="botshare"><span class="botshare__human" style="flex: ' + Number(share.human) + ' 1 0">' + local('人类', 'Human', '人間', '사람') + ' ' + esc(share.human) + '%</span>'
          + '<span class="botshare__bot" style="flex: ' + Number(share.bot) + ' 1 0">' + local('机器人', 'Bot', 'ボット', '봇') + ' ' + esc(share.bot) + '%</span></span>'
          + '<span class="geo__note botshare-note" title="' + esc(T('AS' + share.asn + ' 整体流量 · Cloudflare Radar 近 7 天', 'All AS' + share.asn + ' traffic · Cloudflare Radar, last 7 days')) + '">' + esc('AS' + share.asn + ' · Radar 7d') + '</span>'
        : '');
    }
    setFieldHtml('postalCode', info.postalCode && info.postalCode !== '—'
      ? '<span class="mono">' + esc(info.postalCode) + '</span>'
      : '<span class="geo__note">' + T('无邮编', 'No postcode') + '</span>');
    setFieldHtml('coords', '<span class="mono">' + (info.latitude !== null && info.longitude !== null ? esc(info.latitude + ', ' + info.longitude) : '—') + '</span>');
    setFieldHtml('timezone', '<span class="mono">' + esc(info.timezone) + '</span>' + (info.localTimeHm ? '<span class="dim"> · </span><span class="mono">' + esc(info.localTimeHm) + '</span>' : ''));
    setFieldText('continent', info.continentZh);

    if (Array.isArray(info.scenes)) {
      var scenesHtml = info.scenes.map(function (sc) {
        var scoreVal = typeof sc.score === 'number' ? Math.max(0, Math.min(100, sc.score)) : 0;
        var markerPos = Math.max(2, Math.min(98, scoreVal));
        var reasonsHtml = Array.isArray(sc.reasons) && sc.reasons.length > 0
          ? '<ul class="scene-card__reasons">' + sc.reasons.slice(0, 2).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>'
          : '<span class="scene-card__note">' + esc(sc.note) + '</span>';
        return '<div class="scene-card is-' + esc(sc.tone) + (sc.gated ? ' is-gated' : '') + '">' +
          '<div class="scene-card__top">' +
            '<span class="scene-card__name">' + esc(sc.label) + '</span>' +
            '<span class="scene-card__score-wrap">' +
              '<span class="scene-card__score mono is-' + esc(sc.tone) + '">' + esc(scoreVal) + '</span>' +
              '<span class="tag tag--' + esc(sc.tone) + '">' + esc(sc.status) + '</span>' +
            '</span>' +
          '</div>' +
          '<div class="scene-gauge" aria-hidden="true"><div class="scene-gauge__track"><span class="scene-gauge__marker" style="left:' + markerPos + '%"></span></div></div>' +
          '<div class="scene-card__mid">' + reasonsHtml + '</div>' +
        '</div>';
      }).join('');
      setFieldHtml('scenes', scenesHtml || '<p class="geo__note">' + T('数据不足，暂不提供用途判断', 'Insufficient data for use-case estimates') + '</p>');
    }

    if (Array.isArray(info.factors)) {
      var sign = function (d) { return d > 0 ? '+' + d : d < 0 ? '−' + Math.abs(d) : '0'; };
      var factorsHtml = '<div class="factor factor--fixed"><span class="factor__name">' + T('基础分', 'Base score') +
        '</span><span class="factor__delta mono">' + esc(info.scoreBase) + '</span></div>' +
        info.factors.map(function (f) {
          var rows = (f.evidence || []).map(function (e) {
            return '<div class="factor__ev"><span>' + esc(e.source) + '</span><span class="mono">' + esc(e.field) +
              '</span><span class="mono" data-mask-kind="text">' + esc(e.value) + '</span></div>';
          }).join('');
          var conflictTip = T('存在声明冲突或硬告警', 'Conflict or hard alert');
          var splitTip = T('多库分歧或样本不足', 'Sources split or sparse evidence');
          var badgeHtml = f.badge === 'conflict'
            ? '<span class="micro-badge micro-badge--conflict" tabindex="0" data-tip="' + esc(conflictTip) + '" aria-label="' + esc(conflictTip) + '">!</span>'
            : f.badge === 'uncertain'
              ? '<span class="micro-badge micro-badge--uncertain" tabindex="0" data-tip="' + esc(splitTip) + '" aria-label="' + esc(splitTip) + '">?</span>'
              : '';
          return '<details class="factor"><summary><span class="factor__name">' + esc(f.label) + badgeHtml + '</span>' +
            '<span class="tag tag--' + esc(f.tone) + '">' + esc(f.status) + '</span>' +
            '<span class="factor__delta mono' + (f.delta < 0 ? ' is-minus' : f.delta > 0 ? ' is-plus' : '') + '">' + sign(f.delta) + '</span></summary>' +
            '<div class="factor__body">' + (rows || '<p class="geo__note">' + T('这一项没有拿到原始数据', 'No raw data was returned for this item') + '</p>') + '</div></details>';
        }).join('') +
        '<div class="factor factor--fixed factor--total"><span class="factor__name">' + T('最终得分', 'Final score') + '</span>' +
        (info.score === null || info.score === undefined
          ? '<span class="factor__note">' + T('有数据源未返回，暂不出分', 'A data source did not respond, so no score is given') + '</span>'
          : '<span class="factor__delta mono">' + esc(info.score) + ' · ' + esc(info.grade) + '</span>') + '</div>';
      setFieldHtml('factors', factorsHtml);
    }

    if (Array.isArray(info.riskChecks)) {
      var tilesHtml = info.riskChecks.map(function (rc) {
        var hasPenalty = typeof rc.penalty === 'number' && rc.penalty < 0;
        var rcConflictTip = T('存在声明冲突或硬告警', 'Conflict or hard alert');
        var rcUncertainTip = T('未观测到记录或样本不足', 'Unobserved or sparse evidence');
        var badgeHtml = rc.badge === 'conflict'
          ? '<span class="micro-badge micro-badge--conflict" tabindex="0" data-tip="' + esc(rcConflictTip) + '" aria-label="' + esc(rcConflictTip) + '">!</span>'
          : rc.badge === 'uncertain'
            ? '<span class="micro-badge micro-badge--uncertain" tabindex="0" data-tip="' + esc(rcUncertainTip) + '" aria-label="' + esc(rcUncertainTip) + '">?</span>'
            : '';
        return '<div class="risk-tile is-' + esc(rc.tone) + (hasPenalty ? ' has-penalty' : '') + '"' + (rc.detail ? ' title="' + esc(rc.detail) + '"' : '') + '>' +
          (hasPenalty ? '<span class="risk-tile__penalty mono">' + esc(rc.penalty) + '</span>' : '') +
          '<div class="risk-tile__head"><span class="risk-tile__label">' + esc(rc.label) + '</span>' + badgeHtml + '</div>' +
          '<div class="risk-tile__val"><span class="tag tag--' + esc(rc.tone) + '">' + esc(rc.status) + '</span></div>' +
          (rc.detail ? '<p class="risk-tile__detail" data-mask-kind="text">' + esc(rc.detail) + '</p>' : '') +
        '</div>';
      }).join('');
      setFieldHtml('riskTiles', tilesHtml);

      var bgpCell = info.bgpPrefix && info.bgpPrefix !== '—'
        ? '<a class="asn-link mono" data-mask-kind="cidr" href="' + lp('/ip-calc') + '?q=' + encodeURIComponent(info.bgpPrefix) + '">' + esc(info.bgpPrefix) + '</a>'
        : '<span class="mono">—</span>';
      var rpkiTone = info.rpkiStatus === 'valid' ? 'ok' : info.rpkiStatus === 'invalid' ? 'leak' : 'muted';
      var portsCell = info.openPorts && info.openPorts.length > 0
        ? '<span class="mono">' + esc(info.openPorts.join(', ')) + '</span>'
        : '<span class="geo__note">' + (info.version !== 4 ? T('仅支持 IPv4', 'IPv4 only') : !info.portsKnown ? T('端口数据未取得', 'Port data unavailable') : T('已查来源未见开放端口', 'No open ports in checked source')) + '</span>';
      var rtHtml =
        '<div class="row"><span class="row__label">' + T('BGP 路由前缀', 'BGP prefix') + '</span><span class="row__value">' + bgpCell + '</span></div>' +
        '<div class="row"><span class="row__label">' + T('RPKI 路由授权', 'RPKI') + '</span><span class="row__value"><span class="tag tag--' + rpkiTone + '">' + esc(info.rpkiLabel) + '</span></span></div>' +
        '<div class="row"><span class="row__label">' + T('反向解析 (PTR)', 'Reverse DNS (PTR)') + '</span><span class="row__value">' + ptrCell(info) + '</span></div>' +
        '<div class="row"><span class="row__label">' + T('公网开放端口', 'Open ports') + '</span><span class="row__value">' + portsCell + '</span></div>';
      setFieldHtml('riskTech', rtHtml);
    }

    if (info.geoConsensus && info.geoConsensus.country) {
      setFieldText(
        'geoConsensus',
        T(
          '按库族去重：' + info.geoConsensus.familiesAgreed + '/' + info.geoConsensus.familiesTotal + ' 一致 (' + info.geoConsensus.country + ')',
          'By DB family: ' + info.geoConsensus.familiesAgreed + '/' + info.geoConsensus.familiesTotal + ' agree (' + info.geoConsensus.country + ')'
        )
      );
    }

    var subnetPanel = document.querySelector('[data-field="subnetRepPanel"]');
    if (subnetPanel) {
      var sm = !info.isBogon && info.version === 4 ? info.subnetMap : null;
      subnetPanel.hidden = !sm;
      if (sm) {
        var metaEl = subnetPanel.querySelector('[data-field="subnetRepMeta"]');
        var bodyEl = subnetPanel.querySelector('[data-field="subnetRepBody"]');
        if (metaEl) {
          metaEl.textContent = T(
            'IPsum 每日威胁索引 · 同段 ' + sm.neighbors + '/255 个邻居命中',
            'IPsum daily index · ' + sm.neighbors + '/255 neighbors listed'
          );
        }
        if (bodyEl) {
          var hitMap = {};
          (sm.hits || []).forEach(function (h) { hitMap[h.octet] = h.lists; });
          var prefix = String(sm.cidr || '').replace(/\.0\/24$/, '');
          var pct = ((sm.neighbors / 255) * 100).toFixed(1);
          var healthTone = sm.neighbors >= 10 ? 'danger' : sm.neighbors >= 3 ? 'amber' : sm.neighbors > 0 ? 'gray' : 'green';
          var healthLabel = sm.neighbors >= 10
            ? T('高危脏段 (' + sm.neighbors + '/255 · ' + pct + '%)', 'Dirty /24 (' + sm.neighbors + '/255 · ' + pct + '%)')
            : sm.neighbors >= 3
              ? T('轻度污染 (' + sm.neighbors + '/255 · ' + pct + '%)', 'Some dirty neighbors (' + sm.neighbors + '/255)')
              : sm.neighbors > 0
                ? T('偶发命中 (' + sm.neighbors + '/255)', 'Sparse hits (' + sm.neighbors + '/255)')
                : T('全段洁净 (0/255)', 'Clean /24 (0/255)');
          var cellsHtml = '';
          for (var oct = 0; oct < 256; oct++) {
            var lists = hitMap[oct] || 0;
            var isSelfCell = oct === sm.selfOctet;
            var sev = lists >= 6 ? 'sev-3' : lists >= 3 ? 'sev-2' : lists > 0 ? 'sev-1' : 'sev-0';
            var tip = isSelfCell
              ? T('.' + oct + ' · 当前 IP' + (lists ? '（命中 ' + lists + ' 库）' : '（未命中）'), '.' + oct + ' · Current IP' + (lists ? ' (' + lists + ' lists)' : ' (clean)'))
              : lists > 0
                ? T((isMasked() ? '*.*.*' : prefix) + '.' + oct + ' · 命中 ' + lists + ' 个威胁库', (isMasked() ? '*.*.*' : prefix) + '.' + oct + ' · listed on ' + lists + ' feeds')
                : '.' + oct + ' · ' + T('洁净', 'Clean');
            cellsHtml += '<span class="subnet-cell ' + sev + (isSelfCell ? ' is-self' : '') + '" title="' + esc(tip) + '"></span>';
          }
          var distHtml = sm.nearestDistance !== null && sm.nearestDistance !== undefined
            ? '<span class="subnet-rep__dist mono">' + T('最近脏邻居 ±' + sm.nearestDistance, 'Nearest hit ±' + sm.nearestDistance) + '</span>'
            : '';

          var hist = info.reputationHistorySummary || null;
          var histBadgeTone = hist && hist.currentLists > 0 ? 'danger' : hist && hist.status === 'listed' ? 'amber' : 'green';
          var histBadgeText = hist && hist.currentLists > 0
            ? T('今日命中 ' + hist.currentLists + ' 库', 'Listed today (' + hist.currentLists + ')')
            : hist && hist.status === 'listed'
              ? T('近期曾命中 (' + hist.lastSeen + ')', 'Listed ' + hist.lastSeen)
              : T('30 天持续洁净', 'Clean 30 days');
          var stripHtml = '';
          for (var dIdx = 0; dIdx < 30; dIdx++) {
            var dAgo = 29 - dIdx;
            var isToday = dAgo === 0;
            var isLastSeen = !!(hist && hist.status === 'listed' && typeof hist.daysAgo === 'number' && dAgo === hist.daysAgo);
            var isWake = !!(hist && hist.status === 'listed' && hist.currentLists === 0 && typeof hist.daysAgo === 'number' && dAgo < hist.daysAgo && dAgo >= Math.max(0, hist.daysAgo - 7));
            var barCls = isToday && hist && hist.currentLists > 0
              ? 'is-hit'
              : isLastSeen
                ? 'is-past'
                : isWake
                  ? 'is-wake'
                  : 'is-clean';
            stripHtml += '<span class="hist-strip__bar ' + barCls + '"></span>';
          }
          var verdictCls = hist && hist.currentLists > 0 ? 'is-bad' : hist && hist.status === 'listed' ? 'is-warn' : 'is-good';
          var verdictText = hist && hist.currentLists > 0
            ? T('当前正在 ' + hist.currentLists + ' 个 IPsum 威胁名单中，高概率触发登录/支付风控拦截。', 'Currently listed across ' + hist.currentLists + ' IPsum feeds; high risk of login or payment blocks.')
            : hist && hist.status === 'listed'
              ? (typeof hist.daysAgo === 'number' && hist.daysAgo <= 14
                ? T('近期刚摘帽：' + hist.daysAgo + ' 天前（' + hist.lastSeen + '）曾命中 ' + (hist.maxLists || 2) + ' 个威胁库，部分平台风控缓存仍可能残留。', 'Recently delisted: appeared on ' + (hist.maxLists || 2) + ' feeds ' + hist.daysAgo + 'd ago (' + hist.lastSeen + '); residual risk may remain.')
                : T('30 天内有历史记录：' + hist.lastSeen + ' 曾命中 ' + (hist.maxLists || 2) + ' 个威胁库，当前已移出，建议关键账号观察使用。', 'Historical hit on ' + hist.lastSeen + ' (' + (hist.maxLists || 2) + ' feeds); currently delisted, monitor for sensitive accounts.'))
              : T('近 30 天持续未出现在 IPsum 威胁库中，无近期摘帽余波风险。', 'No IPsum threat listings over the past 30 days and no delisting aftermath risk.');

          bodyEl.innerHTML =
            '<div class="subnet-rep__col subnet-rep__map-col">' +
              '<div class="subnet-rep__bar">' +
                '<span class="subnet-rep__cidr mono" data-mask-kind="cidr">' + esc(sm.cidr) + '</span>' +
                '<span class="badge badge--' + healthTone + '">' + esc(healthLabel) + '</span>' +
                distHtml +
              '</div>' +
              '<div class="subnet-grid" role="img" aria-label="' + esc(sm.cidr) + '">' + cellsHtml + '</div>' +
              '<div class="subnet-legend">' +
                '<span class="subnet-legend__item"><i class="subnet-cell is-self"></i>' + T('当前 IP (.' + sm.selfOctet + ')', 'This IP (.' + sm.selfOctet + ')') + '</span>' +
                '<span class="subnet-legend__item"><i class="subnet-cell sev-0"></i>' + T('洁净', 'Clean') + '</span>' +
                '<span class="subnet-legend__item"><i class="subnet-cell sev-1"></i>' + T('1–2 库', '1–2 feeds') + '</span>' +
                '<span class="subnet-legend__item"><i class="subnet-cell sev-2"></i>' + T('3–5 库', '3–5 feeds') + '</span>' +
                '<span class="subnet-legend__item"><i class="subnet-cell sev-3"></i>' + T('6+ 库', '6+ feeds') + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="subnet-rep__col subnet-rep__hist-col">' +
              '<div class="subnet-rep__bar">' +
                '<span class="subnet-rep__hist-title">' + T('近 30 天黑名单历史轨迹', '30-Day Blocklist Timeline') + '</span>' +
                '<span class="badge badge--' + histBadgeTone + '">' + esc(histBadgeText) + '</span>' +
              '</div>' +
              '<div class="hist-strip" aria-hidden="true">' + stripHtml + '</div>' +
              '<div class="hist-strip__axis mono"><span>' + T('30 天前', '30d ago') + '</span><span>' + T('15 天前', '15d ago') + '</span><span>' + T('今日', 'Today') + '</span></div>' +
              '<p class="hist-verdict ' + verdictCls + '">' + esc(verdictText) + '</p>' +
            '</div>';
        }
      }
    }

    var dnsblStrip = document.querySelector('[data-field="dnsblStrip"]');
    if (dnsblStrip) {
      var showStrip = info.version === 4 && Array.isArray(info.dnsblChecks) && info.dnsblChecks.length > 0 && !info.isBogon;
      dnsblStrip.hidden = !showStrip;
      if (showStrip) {
        var chips = info.dnsblChecks.map(function (c) {
          var icon = c.status === 'not_listed' ? '✓' : c.status === 'listed' ? '×' : '?';
          return '<span class="dnsbl-chip is-' + esc(c.status) + '"><span class="dnsbl-chip__icon">' + icon + '</span><span>' + esc(c.name) + '</span></span>';
        }).join('');
        dnsblStrip.innerHTML = '<span class="dnsbl-strip__label">' + T('黑名单实时核验', 'Live DNSBLs') + '</span><div class="dnsbl-strip__chips">' + chips + '</div>';
      }
    }

    var opts = reportOpts || {};
    if (isSelfMode && !opts.restored) {
      saveSelfSnapshot(initialVisitorIp || info.ip, info);
    }

    if (!info.isBogon && (!isSelfMode || opts.refreshMultiGeo)) {
      refreshMultiGeo(info.ip, !!opts.fresh);
    }

    var shareUrlBtn = document.getElementById('copy-share-link');
    if (shareUrlBtn) {
      var shareUrl = window.location.origin + lp('/?ip=' + encodeURIComponent(info.ip));
      shareUrlBtn.setAttribute('data-copy', shareUrl);
    }
    var maskedCardLink = document.getElementById('share-card-masked-link');
    if (maskedCardLink) {
      maskedCardLink.setAttribute('href', lp('/card?ip=' + encodeURIComponent(info.ip) + '&mask=1'));
    }

    if (window.JudgeMask && typeof window.JudgeMask.applyToDom === 'function') {
      window.JudgeMask.applyToDom();
    }

    var reportDetail = {
      info: info,
      isSelf: isSelfMode,
      restored: !!opts.restored,
      fresh: !!opts.fresh
    };
    try {
      window.dispatchEvent(new CustomEvent('judgeip:report', { detail: reportDetail }));
    } catch (e) {}
    window.__judgeipLastReport = {
      info: info,
      isSelf: isSelfMode,
      restored: !!opts.restored,
      fresh: !!opts.fresh,
      url: window.location.pathname + window.location.search
    };
  }

  window.JudgeApplyReport = applyReportToDom;
  window.JudgeRunLookup = runStreamQuery;

  function primeIdentityStrip(ip) {
    var clean = String(ip || '').trim();
    if (!clean) return;
    var currentIpEl = document.getElementById('current-ip');
    if (currentIpEl) {
      currentIpEl.setAttribute('data-mask-kind', 'ip');
      currentIpEl.setAttribute('data-mask-raw', clean);
      if (isMasked()) {
        currentIpEl.textContent = maskIp(clean);
        currentIpEl.setAttribute('data-copy-value', clean);
      } else {
        currentIpEl.textContent = clean;
        currentIpEl.removeAttribute('data-copy-value');
      }
    }
    setFieldText('protoVersion', clean.indexOf(':') !== -1 ? 'IPv6' : 'IPv4');
    heroBox.classList.remove('is-resolving-ip');
    if (resolvingLabel) resolvingLabel.hidden = true;
  }

  function updateAggProgressUi() {
    var total = aggStats.total > 0 ? aggStats.total : totalSources;
    var done = Math.min(total, aggStats.completed);
    var running = Math.max(0, total - done);
    var pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

    if (aggPct) aggPct.textContent = pct + '%';
    if (aggTrack) aggTrack.setAttribute('aria-valuenow', String(pct));
    if (aggBar) {
      if (done > 0) {
        aggBar.classList.add('is-determinate');
        aggBar.style.width = Math.max(8, pct) + '%';
      } else {
        aggBar.classList.remove('is-determinate');
        aggBar.style.width = '18%';
      }
    }
    if (aggDoneEl) {
      aggDoneEl.textContent = T('已完成 ' + done + '/' + total, done + '/' + total + ' done');
    }
    if (aggRunningEl) {
      aggRunningEl.textContent = T('进行中 ' + running, running + ' running');
      aggRunningEl.hidden = running === 0 && done > 0;
    }
    if (aggOkEl) {
      aggOkEl.textContent = T('成功 ' + aggStats.ok, aggStats.ok + ' ok');
    }
    if (aggFailEl) {
      aggFailEl.textContent = T('异常 ' + aggStats.fail, aggStats.fail + ' errors');
      aggFailEl.hidden = aggStats.fail === 0;
    }
    if (aggTitle) {
      aggTitle.textContent = done >= total && total > 0
        ? T('全部 ' + total + ' 个数据源已返回，正在生成报告…', 'All ' + total + ' sources returned, building verdict…')
        : T('正在并发聚合 ' + total + ' 个数据源…', 'Streaming ' + total + ' data sources…');
    }
  }

  function resetAggProgress(total) {
    aggStats = { total: total > 0 ? total : totalSources, completed: 0, ok: 0, skip: 0, fail: 0 };
    for (var i = 0; i < aggChips.length; i++) {
      aggChips[i].classList.remove('is-ok', 'is-skip', 'is-fail');
      var msEl = aggChips[i].querySelector('[data-agg-ms]');
      if (msEl) {
        msEl.textContent = '';
        msEl.hidden = true;
      }
    }
    updateAggProgressUi();
  }

  function enterLoading() {
    showError('');
    heroBox.classList.add('is-loading');
    form.classList.add('is-loading');
    if (searchBtn) searchBtn.disabled = true;
    if (refreshBtn) refreshBtn.disabled = true;

    resetAggProgress(totalSources);
    startElapsedTicker(Date.now());
  }

  function beginResolvingV4(opts) {
    var fresh = !!(opts && opts.fresh);
    if (v4WaitTimer) {
      window.clearTimeout(v4WaitTimer);
      v4WaitTimer = null;
    }
    awaitingV4Pending = true;
    showError('');
    heroBox.classList.add('is-loading');
    heroBox.classList.add('is-resolving-ip');
    heroBox.classList.remove('is-boot-loading');
    if (resolvingLabel) resolvingLabel.hidden = false;
    form.classList.add('is-loading');
    if (searchBtn) searchBtn.disabled = true;
    if (refreshBtn) refreshBtn.disabled = true;

    resetAggProgress(totalSources);
    startElapsedTicker(Date.now());

    v4WaitTimer = window.setTimeout(function () {
      v4WaitTimer = null;
      if (!awaitingV4Pending || !heroBox.isConnected) return;
      resolveSelfV4('', { fresh: fresh });
    }, 6500);
  }

  function resolveSelfV4(v4, resolveOpts) {
    if (!heroBox.isConnected) return;
    var cleanV4 = String(v4 || '').trim();
    var isFresh = !!(resolveOpts && resolveOpts.fresh);
    if (v4WaitTimer) {
      window.clearTimeout(v4WaitTimer);
      v4WaitTimer = null;
    }
    var isSelfNow = heroBox.getAttribute('data-is-self') === '1' && (!searchInput || !searchInput.value.trim());
    if (!isSelfNow) {
      awaitingV4Pending = false;
      return;
    }
    if (cleanV4 && /^\d{1,3}(\.\d{1,3}){3}$/.test(cleanV4)) {
      awaitingV4Pending = false;
      primeIdentityStrip(cleanV4);
      runStreamQuery(cleanV4, { forceSelf: true, fresh: isFresh, skipHistory: true, initial: false });
      return;
    }
    if (!awaitingV4Pending) return;
    awaitingV4Pending = false;
    heroBox.classList.remove('is-resolving-ip');
    runStreamQuery('me', { fresh: isFresh, skipHistory: true, initial: false });
  }

  window.JudgeResolveSelfV4 = resolveSelfV4;

  function exitLoading() {
    window.clearInterval(elapsedTimer);
    elapsedTimer = null;
    heroBox.classList.remove('is-loading');
    heroBox.classList.remove('is-boot-loading');
    heroBox.classList.remove('is-resolving-ip');
    if (resolvingLabel) resolvingLabel.hidden = true;
    form.classList.remove('is-loading');
    if (searchBtn) searchBtn.disabled = false;
    if (refreshBtn) refreshBtn.disabled = false;
  }

  function markSourceChip(id, status, completedCount, totalCount, meta) {
    var normalized = status === 'ok' ? 'ok' : status === 'skip' ? 'skip' : 'fail';
    var chip = heroBox.querySelector('[data-agg-source="' + id + '"]');
    if (chip) {
      chip.classList.remove('is-ok', 'is-skip', 'is-fail');
      chip.classList.add('is-' + normalized);
      var msEl = chip.querySelector('[data-agg-ms]');
      if (msEl && meta) {
        if (meta.cached && (!meta.ms || meta.ms < 5)) {
          msEl.textContent = 'cache';
          msEl.hidden = false;
        } else if (typeof meta.ms === 'number') {
          msEl.textContent = Math.round(meta.ms) + 'ms';
          msEl.hidden = false;
        }
      }
    }
    if (totalCount > 0) aggStats.total = totalCount;
    aggStats.completed = completedCount;
    if (normalized === 'ok') aggStats.ok++;
    else if (normalized === 'skip') aggStats.skip++;
    else aggStats.fail++;
    updateAggProgressUi();
  }

  function runStreamQuery(rawTarget, options) {
    var opts = options || {};
    var trimmed = String(rawTarget || '').trim();
    var isSelfMode = !!opts.forceSelf || trimmed === '' || trimmed.toLowerCase() === 'me';
    var streamTarget = (trimmed === '' || trimmed.toLowerCase() === 'me') ? 'me' : trimmed;
    var generation = ++queryGeneration;

    if (v4WaitTimer) {
      window.clearTimeout(v4WaitTimer);
      v4WaitTimer = null;
    }
    awaitingV4Pending = false;
    if (heroBox.classList.contains('is-resolving-ip')) {
      if (streamTarget !== 'me') primeIdentityStrip(streamTarget);
      heroBox.classList.remove('is-resolving-ip');
    }
    if (resolvingLabel) resolvingLabel.hidden = true;

    if (activeController) {
      try { activeController.abort(); } catch (e) {}
    }
    if (finishTimer) {
      window.clearTimeout(finishTimer);
      finishTimer = null;
    }
    activeController = window.AbortController ? new AbortController() : null;

    var startedAt = Date.now();
    resetStreamRecords();
    /* 公网地址的首屏 HTML 直接以加载骨架渲染（is-boot-loading，无 JS 时自动回退占位快照）：
       自动补全查询接管这块骨架——从现在开始跑秒表，把结果字段的隐藏权移交给 is-loading，
       避免闪烁出「暂未评分」的半成品内容。内网地址 SSR 已是完整判定，无需过场。 */
    var handoffBoot = heroBox.classList.contains('is-boot-loading');
    if (handoffBoot) {
      heroBox.classList.add('is-loading');
      heroBox.classList.remove('is-boot-loading');
    }
    if (!opts.initial) {
      enterLoading();
    } else if (handoffBoot) {
      form.classList.add('is-loading');
      if (searchBtn) searchBtn.disabled = true;
      if (refreshBtn) refreshBtn.disabled = true;
      resetAggProgress(totalSources);
      startElapsedTicker(startedAt);
    }

    var streamUrl = '/api/ipinfo/stream?ip=' + encodeURIComponent(streamTarget) +
      (isEn ? '&lang=en' : '') +
      (opts.fresh ? '&fresh=1' : '');

    window.fetch(streamUrl, {
      credentials: 'same-origin',
      headers: { Accept: 'application/x-ndjson, application/json' },
      signal: activeController ? activeController.signal : undefined
    }).then(function (resp) {
      if (!resp.ok) {
        return resp.json().catch(function () { return {}; }).then(function (errData) {
          throw { status: resp.status, data: errData };
        });
      }
      if (!resp.body || !resp.body.getReader) {
        return resp.text().then(function (txt) {
          var lines = txt.split('\n').filter(Boolean);
          var finalEvent = null;
          var doneCount = 0;
          lines.forEach(function (line) {
            try {
              var msg = JSON.parse(line);
              if (msg.type === 'source') {
                doneCount++;
                recordStreamSource(msg);
                markSourceChip(msg.id, msg.status, doneCount, totalSources, msg);
              } else if (msg.type === 'done') {
                finalEvent = msg;
              }
            } catch (e) {}
          });
          return finalEvent;
        });
      }

      var reader = resp.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var completed = 0;
      var total = totalSources;
      var finalPayload = null;

      function pump() {
        return reader.read().then(function (chunk) {
          if (chunk.done) {
            if (buffer.trim()) {
              try {
                var tail = JSON.parse(buffer.trim());
                if (tail.type === 'done') finalPayload = tail;
              } catch (e) {}
            }
            return finalPayload;
          }
          buffer += decoder.decode(chunk.value, { stream: true });
          var idx;
          while ((idx = buffer.indexOf('\n')) !== -1) {
            var line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line) continue;
            try {
              var msg = JSON.parse(line);
              if (msg.type === 'start' && msg.total) {
                total = msg.total;
                aggStats.total = total;
                updateAggProgressUi();
              } else if (msg.type === 'source') {
                completed++;
                recordStreamSource(msg);
                markSourceChip(msg.id, msg.status, completed, total, msg);
              } else if (msg.type === 'done') {
                finalPayload = msg;
              } else if (msg.type === 'error') {
                throw { status: 500, data: msg };
              }
            } catch (err) {
              if (err && err.status) throw err;
            }
          }
          return pump();
        });
      }
      return pump();
    }).then(function (finalMsg) {
      if (!finalMsg || !finalMsg.ok || !finalMsg.info) {
        throw { status: 500 };
      }
      // 超出查询预算时服务端没有请求上游，保留页面上现有的结果，只提示稍后再试
      if (finalMsg.info.lookupStatus === 'limited') {
        throw { status: 429, data: { retryAfter: finalMsg.info.retryAfter }, keepSnapshot: true };
      }
      // 命中节点内存缓存时（< 280ms），给 280ms 最小过场让全绿徽标与满格进度条平滑呈现，避免生硬闪烁
      var elapsed = Date.now() - startedAt;
      var waitMs = elapsed < 280 ? 280 - elapsed : 0;
      return new Promise(function (resolve) {
        if (!waitMs) {
          resolve(finalMsg.info);
          return;
        }
        finishTimer = window.setTimeout(function () {
          finishTimer = null;
          resolve(finalMsg.info);
        }, waitMs);
      });
    }).then(function (info) {
      if (generation !== queryGeneration || !heroBox.isConnected) return;
      heroBox.setAttribute('data-is-self', isSelfMode ? '1' : '0');
      var promoted = isSelfMode && initialVisitorIp && normalizeIpKey(info.ip) !== normalizeIpKey(initialVisitorIp);
      applyReportToDom(info, isSelfMode, { fresh: !!opts.fresh, refreshMultiGeo: !!promoted });
      saveBackSnapshot(isSelfMode ? 'me' : info.ip, isSelfMode, info);
      if (searchInput && !isSelfMode) searchInput.value = info.ip;
      if (!opts.skipHistory && window.history && window.history.pushState) {
        var nextUrl = isSelfMode ? lp('/') : lp('/?ip=' + encodeURIComponent(info.ip));
        if (window.location.pathname + window.location.search !== nextUrl) {
          if (window.JudgeSpa && typeof window.JudgeSpa.pushState === 'function') {
            window.JudgeSpa.pushState({ ip: isSelfMode ? '' : info.ip }, nextUrl);
          } else {
            window.history.pushState({ ip: isSelfMode ? '' : info.ip }, '', nextUrl);
          }
        }
      }
      exitLoading();
    }).catch(function (err) {
      if (err && err.name === 'AbortError') return;
      if (generation !== queryGeneration || !heroBox.isConnected) return;
      exitLoading();
      if (err && err.status === 400) {
        showError(
          isEn
            ? '"' + trimmed.slice(0, 60) + '" is not a valid IPv4 or IPv6 address.'
            : '「' + trimmed.slice(0, 60) + '」不是有效的 IPv4 或 IPv6 地址。'
        );
      } else if (err && err.status === 429) {
        var retry = err.data && Number(err.data.retryAfter);
        showError(retry > 0
          ? T('查询请求过于频繁，请在 ' + retry + ' 秒后再试。', 'Too many lookup requests. Try again in ' + retry + 's.')
          : T('查询请求过于频繁，请稍后再试。', 'Too many lookup requests. Please try again in a moment.'));
      } else {
        showError(T('聚合查询未完成，请点击重新聚合或稍后再试。', 'Lookup did not complete. Please retry in a moment.'));
      }
    });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var val = searchInput ? searchInput.value.trim() : '';
    if (!val && tryRestoreSelfByIp()) {
      var selfUrl = lp('/');
      if (window.history && window.history.pushState && window.location.pathname + window.location.search !== selfUrl) {
        if (window.JudgeSpa && typeof window.JudgeSpa.pushState === 'function') {
          window.JudgeSpa.pushState({ ip: '' }, selfUrl);
        } else {
          window.history.pushState({ ip: '' }, '', selfUrl);
        }
      }
      return;
    }
    runStreamQuery(val, { fresh: false, skipHistory: false });
  });

  if (refreshBtn) {
    refreshBtn.addEventListener('click', function () {
      var currentIpEl = document.getElementById('current-ip');
      var currentIp = currentIpEl ? (currentIpEl.getAttribute('data-mask-raw') || currentIpEl.getAttribute('data-copy-value') || currentIpEl.textContent || '').trim() : '';
      var isSelfNow = heroBox.getAttribute('data-is-self') === '1' && (!searchInput || !searchInput.value.trim());
      if (isSelfNow) {
        clearSelfSnapshot(initialVisitorIp);
        if (currentIp) clearSelfSnapshot(currentIp);
      }
      try {
        window.dispatchEvent(new CustomEvent('judgeip:manual-refresh', {
          detail: { ip: currentIp, visitorIp: initialVisitorIp, isSelf: isSelfNow }
        }));
      } catch (e) {}
      if (isSelfNow && heroBox.getAttribute('data-awaiting-v4') === '1') {
        beginResolvingV4({ fresh: true });
        return;
      }
      runStreamQuery(isSelfNow ? 'me' : currentIp, { fresh: true, skipHistory: true });
    });
  }

  var onMaskChangeTitle = function () {
    var currentIpEl = document.getElementById('current-ip');
    if (!currentIpEl) return;
    var rawIp = (currentIpEl.getAttribute('data-mask-raw') || currentIpEl.textContent || '').trim();
    if (!rawIp) return;
    document.title = (isMasked() ? maskIp(rawIp) : rawIp) + T(' 的 IP 归属与威胁情报查询 · JudgeIP', ': owner, network type and threat data · JudgeIP');
  };
  document.addEventListener('judgeip:mask-change', onMaskChangeTitle);

  function tryRestoreSelfByIp() {
    if (!initialVisitorIp) return false;
    var selfEntry = loadSelfSnapshot(initialVisitorIp);
    if (!selfEntry || !isCacheableReport(selfEntry.info)) return false;
    if (heroBox.getAttribute('data-awaiting-v4') === '1' && selfEntry.info.version !== 4) {
      return false;
    }
    var promoted = normalizeIpKey(selfEntry.info.ip) !== normalizeIpKey(initialVisitorIp);
    return restoreFromBackSnapshot(selfEntry, 'me', { refreshMultiGeo: promoted });
  }

  var onPopState = function (event) {
    if (!heroBox.isConnected) return;
    /* 只有回到首页路径（/ 或 /en）才由 ip-search.js 就地更新；跨路由后退交给 spa.js */
    var path = window.location.pathname;
    if (!/^\/(?:(?:en|ja|ko)\/?)?$/.test(path)) return;
    var params = new URLSearchParams(window.location.search);
    var q = (event.state && event.state.ip !== undefined)
      ? event.state.ip
      : (params.get('ip') || params.get('q') || '').trim();
    if (searchInput) searchInput.value = q;
    var isBack = !!(window.JudgeSpa && typeof window.JudgeSpa.consumeBackRestore === 'function' && window.JudgeSpa.consumeBackRestore());
    if (!q && tryRestoreSelfByIp()) {
      return;
    }
    if (isBack) {
      var cached = loadBackSnapshot(q || 'me', !q);
      if (cached && restoreFromBackSnapshot(cached, q || 'me')) {
        return;
      }
    }
    runStreamQuery(q || 'me', { fresh: false, skipHistory: true });
  };
  window.addEventListener('popstate', onPopState);

  var onBeforeSwap = function () {
    queryGeneration++;
    if (activeController) {
      try { activeController.abort(); } catch (e) {}
      activeController = null;
    }
    if (finishTimer) {
      window.clearTimeout(finishTimer);
      finishTimer = null;
    }
    if (v4WaitTimer) {
      window.clearTimeout(v4WaitTimer);
      v4WaitTimer = null;
    }
    awaitingV4Pending = false;
    if (window.JudgeResolveSelfV4 === resolveSelfV4) {
      try { delete window.JudgeResolveSelfV4; } catch (e) { window.JudgeResolveSelfV4 = undefined; }
    }
    if (window.JudgeRunLookup === runStreamQuery) {
      try { delete window.JudgeRunLookup; } catch (e) { window.JudgeRunLookup = undefined; }
    }
    if (elapsedTimer) {
      window.clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
    window.removeEventListener('popstate', onPopState);
    document.removeEventListener('judgeip:mask-change', onMaskChangeTitle);
    document.removeEventListener('judgeip:before-swap', onBeforeSwap);
  };
  document.addEventListener('judgeip:before-swap', onBeforeSwap);

  /* 首屏不再等待服务端完整聚合；HTML 到达后立即在浏览器中流式补全报告。
     本机首页若已检测过且当前访客 IP 未变，无论从站内哪一页返回，都直接恢复上次结果，不再触发重复检测；
     非本机查询页（/?ip=...、/ip/...）在浏览器后退时也直接复用后退快照。 */
  var initialParams = new URLSearchParams(window.location.search);
  var initialQuery = (initialParams.get('ip') || initialParams.get('q') || '').trim();
  if (!initialQuery) {
    var pathMatch = window.location.pathname.match(/^\/(?:(?:en|ja|ko)\/)?ip\/([^/]+)\/?$/);
    if (pathMatch) {
      try { initialQuery = decodeURIComponent(pathMatch[1]); } catch (e) { initialQuery = pathMatch[1]; }
    }
  }
  var initialIsBack = !!(window.JudgeSpa && typeof window.JudgeSpa.consumeBackRestore === 'function' && window.JudgeSpa.consumeBackRestore());
  if (!initialQuery && tryRestoreSelfByIp()) {
    return;
  }
  if (initialIsBack) {
    var cachedEntry = loadBackSnapshot(initialQuery || 'me', !initialQuery);
    if (cachedEntry && restoreFromBackSnapshot(cachedEntry, initialQuery || 'me')) {
      return;
    }
  }
  if (!initialQuery && heroBox.getAttribute('data-awaiting-v4') === '1') {
    beginResolvingV4({ fresh: false });
    if (window.__judgeipPendingSelfV4 !== undefined) {
      var pendingV4 = window.__judgeipPendingSelfV4;
      window.__judgeipPendingSelfV4 = undefined;
      resolveSelfV4(pendingV4, { fresh: false });
    }
    return;
  }
  runStreamQuery(initialQuery || 'me', { fresh: false, skipHistory: true, initial: true });
})();
