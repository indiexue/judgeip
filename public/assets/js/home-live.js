/* JudgeIP — 首页两大实时交互能力：
   1. 切节点连拍雷达（Live Node Radar）：无需刷新，切换代理节点自动抓包评分并实时排榜；
   2. CF 真盾实测上首页（Live Cloudflare Turnstile Challenge）+ ASN 30 天历史过盾率。
   两块均按需激活、严格清理定时器与 AbortController，兼容 SPA 无刷新切换与全局 IP 脱敏。 */
(function () {
  'use strict';

  var heroBox = document.getElementById('ip-hero');
  if (!heroBox) return;

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };
  var lp = function (p) { return window.I18N ? window.I18N.path(p) : p; };
  var isEn = function () { return !!(window.I18N && window.I18N.lang === 'en'); };

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function applyMask(root) {
    if (window.JudgeMask && typeof window.JudgeMask.applyToDom === 'function') {
      window.JudgeMask.applyToDom(root);
    }
  }

  function displayIp(ip) {
    if (window.JudgeMask && window.JudgeMask.isMasked && window.JudgeMask.isMasked()) {
      return window.JudgeMask.maskIp(ip);
    }
    return ip;
  }

  function isPublicV4(ip) {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip || '')) return false;
    var p = ip.split('.').map(Number);
    if (p.some(function (n) { return n < 0 || n > 255; })) return false;
    if (p[0] === 0 || p[0] === 10 || p[0] === 127) return false;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return false;
    if (p[0] === 169 && p[1] === 254) return false;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false;
    if (p[0] === 192 && p[1] === 168) return false;
    if (p[0] >= 224) return false;
    return true;
  }

  function isBogonOrLocal(ip) {
    var s = String(ip || '').trim().toLowerCase();
    if (!s) return true;
    if (s === '::1' || s === '::' || s.indexOf('fe80:') === 0 || s.indexOf('fc') === 0 || s.indexOf('fd') === 0) return true;
    if (s.indexOf(':') !== -1) return false;
    return !isPublicV4(s);
  }

  function nowMs() {
    return window.performance && typeof window.performance.now === 'function'
      ? window.performance.now()
      : Date.now();
  }

  function getCurrentIpFromDom() {
    var el = document.getElementById('current-ip');
    if (!el) return '';
    var raw = (el.getAttribute('data-mask-raw') || el.getAttribute('data-copy-value') || el.textContent || '').trim();
    return raw.indexOf('*') === -1 ? raw : '';
  }

  /* ========================================================================
     Module 1: 切节点连拍雷达（Live Node Radar）
     ======================================================================== */
  var RADAR_STORE_KEY = 'judgeip_radar_session_v1';
  var RADAR_POLL_MS = 2500;
  var RADAR_MAX_NODES = 16;
  var V4_ECHO_URLS = [
    'https://api4.ipify.org',
    'https://ipv4.icanhazip.com/',
    'https://v4.ident.me/'
  ];

  var radarToggle = document.querySelector('[data-radar-toggle]');
  var radarToggleLabel = document.querySelector('[data-radar-toggle-label]');
  var radarToggleCount = document.querySelector('[data-radar-toggle-count]');
  var radarDock = document.querySelector('[data-radar-dock]');
  var radarStatus = radarDock ? radarDock.querySelector('[data-radar-status]') : null;
  var radarCurEl = radarDock ? radarDock.querySelector('[data-radar-current]') : null;
  var radarListEl = radarDock ? radarDock.querySelector('[data-radar-list]') : null;
  var radarEmptyEl = radarDock ? radarDock.querySelector('[data-radar-empty]') : null;
  var radarProbeBtn = radarDock ? radarDock.querySelector('[data-radar-probe]') : null;
  var radarClearBtn = radarDock ? radarDock.querySelector('[data-radar-clear]') : null;
  var radarCompareBtn = radarDock ? radarDock.querySelector('[data-radar-compare]') : null;
  var radarStopBtn = radarDock ? radarDock.querySelector('[data-radar-stop]') : null;

  var radarActive = false;
  var radarTimer = 0;
  var radarInFlight = false;
  var radarAbortCtrl = null;
  var radarCurrentExit = '';
  var radarCurrentMeta = { colo: '', rtt: null };
  var radarNodes = loadRadarSession();

  function loadRadarSession() {
    try {
      var raw = window.sessionStorage ? window.sessionStorage.getItem(RADAR_STORE_KEY) : '';
      if (!raw) return [];
      var list = JSON.parse(raw);
      return Array.isArray(list) ? list.filter(function (x) { return x && typeof x.ip === 'string'; }).slice(0, RADAR_MAX_NODES) : [];
    } catch (e) {
      return [];
    }
  }

  function saveRadarSession() {
    try {
      if (!window.sessionStorage) return;
      if (radarNodes.length) window.sessionStorage.setItem(RADAR_STORE_KEY, JSON.stringify(radarNodes.slice(0, RADAR_MAX_NODES)));
      else window.sessionStorage.removeItem(RADAR_STORE_KEY);
    } catch (e) {}
  }

  function findRadarNode(ip) {
    for (var i = 0; i < radarNodes.length; i++) {
      if (radarNodes[i].ip === ip) return radarNodes[i];
    }
    return null;
  }

  function sortRadarNodes(list) {
    return list.slice().sort(function (a, b) {
      var aScored = typeof a.score === 'number';
      var bScored = typeof b.score === 'number';
      if (aScored !== bScored) return aScored ? -1 : 1;
      if (aScored && bScored && a.score !== b.score) return b.score - a.score;
      if (a.isNative !== b.isNative) return a.isNative === true ? -1 : b.isNative === true ? 1 : 0;
      var aNb = typeof a.subnetNeighbors === 'number' ? a.subnetNeighbors : 999;
      var bNb = typeof b.subnetNeighbors === 'number' ? b.subnetNeighbors : 999;
      if (aNb !== bNb) return aNb - bNb;
      return (b.capturedAt || 0) - (a.capturedAt || 0);
    });
  }

  function upsertRadarFromReport(info) {
    if (!info || !info.ip || info.isBogon || info.lookupStatus === 'limited') return;
    var node = findRadarNode(info.ip);
    if (!node) {
      if (!radarActive) return;
      node = { ip: info.ip, capturedAt: Date.now(), note: '', shield: readShieldCache(info.ip) };
      radarNodes.unshift(node);
      if (radarNodes.length > RADAR_MAX_NODES) radarNodes = radarNodes.slice(0, RADAR_MAX_NODES);
    }
    node.status = 'done';
    node.score = typeof info.score === 'number' ? info.score : null;
    node.grade = info.grade || '—';
    node.scoreTone = info.scoreTone || 'muted';
    node.countryCode = info.countryCode || '';
    node.countryZh = info.countryZh || '';
    node.asnCode = info.asnCode || '—';
    node.ipTypeLabel = info.ipTypeLabel || '—';
    node.isNative = info.isNative === true ? true : info.isNative === false ? false : null;
    node.subnetNeighbors = typeof info.subnetNeighbors === 'number' ? info.subnetNeighbors : null;
    if (radarCurrentExit === info.ip) {
      if (radarCurrentMeta.colo) node.colo = radarCurrentMeta.colo;
      if (typeof radarCurrentMeta.rtt === 'number') node.rtt = radarCurrentMeta.rtt;
    }
    var cachedShield = readShieldCache(info.ip);
    if (cachedShield && !node.shield) node.shield = cachedShield;
    saveRadarSession();
    renderRadarDock();
  }

  function updateRadarToggleUi() {
    if (!radarToggle) return;
    radarToggle.setAttribute('aria-pressed', radarActive ? 'true' : 'false');
    radarToggle.classList.toggle('is-active', radarActive);
    if (radarToggleLabel) {
      radarToggleLabel.textContent = radarActive
        ? T('连拍监听中', 'Radar Live')
        : T('连拍选节点', 'Live Radar');
    }
    if (radarToggleCount) {
      radarToggleCount.hidden = radarNodes.length === 0;
      radarToggleCount.textContent = String(radarNodes.length);
    }
  }

  function setRadarStatusText(text) {
    if (radarStatus) radarStatus.textContent = text;
  }

  function renderRadarDock() {
    updateRadarToggleUi();
    if (!radarDock) return;
    radarDock.hidden = !radarActive && radarNodes.length === 0;
    radarDock.classList.toggle('is-live', radarActive);

    if (radarCurEl) {
      if (radarCurrentExit) {
        var curMeta = radarCurrentMeta.colo && radarCurrentMeta.colo !== 'LOCAL'
          ? ' · ' + radarCurrentMeta.colo + (typeof radarCurrentMeta.rtt === 'number' ? ' ' + radarCurrentMeta.rtt + 'ms' : '')
          : '';
        radarCurEl.hidden = false;
        radarCurEl.innerHTML = T('当前出口 ', 'Exit ') + '<span data-mask-kind="ip">' + esc(radarCurrentExit) + '</span>' + esc(curMeta);
        applyMask(radarCurEl);
      } else {
        radarCurEl.hidden = true;
      }
    }

    if (radarStopBtn) {
      radarStopBtn.textContent = radarActive ? T('停止连拍', 'Stop') : T('继续连拍', 'Resume');
    }

    var ranked = sortRadarNodes(radarNodes);
    var scored = ranked.filter(function (n) { return typeof n.score === 'number'; });

    if (radarCompareBtn) {
      radarCompareBtn.disabled = ranked.length < 2;
      radarCompareBtn.textContent = ranked.length >= 2
        ? T('一键对比 (' + Math.min(ranked.length, 6) + ')', 'Compare (' + Math.min(ranked.length, 6) + ')')
        : T('一键对比', 'Compare');
    }

    if (!radarListEl || !radarEmptyEl) return;
    if (ranked.length === 0) {
      radarEmptyEl.hidden = false;
      radarListEl.hidden = true;
      radarListEl.innerHTML = '';
      return;
    }

    radarEmptyEl.hidden = ranked.length >= 2;
    radarListEl.hidden = false;

    radarListEl.innerHTML = ranked.map(function (node, idx) {
      var isWinner = idx === 0 && scored.length >= 2 && typeof node.score === 'number';
      var isCurrent = radarCurrentExit && node.ip === radarCurrentExit;
      var tone = node.scoreTone === 'good' ? 'ok' : node.scoreTone === 'warn' ? 'warn' : node.scoreTone === 'bad' ? 'leak' : 'muted';
      var scoreHtml = node.status === 'probing'
        ? '<span class="tag tag--muted">' + T('评分中…', 'Scoring…') + '</span>'
        : typeof node.score === 'number'
          ? '<span class="tag tag--' + tone + ' mono">' + esc(node.score + ' · ' + node.grade) + '</span>'
          : '<span class="tag tag--muted">—</span>';

      var metaBits = [];
      if (node.countryCode) metaBits.push(node.countryCode);
      if (node.asnCode && node.asnCode !== '—') metaBits.push(node.asnCode);
      if (node.ipTypeLabel && node.ipTypeLabel !== '—') metaBits.push(node.ipTypeLabel);
      if (node.isNative === true) metaBits.push(T('原生', 'Native'));
      if (typeof node.subnetNeighbors === 'number') metaBits.push(T('/24 命中 ' + node.subnetNeighbors, '/24 hits ' + node.subnetNeighbors));
      if (node.colo && node.colo !== 'LOCAL') metaBits.push(node.colo + (typeof node.rtt === 'number' ? ' ' + node.rtt + 'ms' : ''));

      var shieldHtml = '';
      if (node.shield && node.shield.status === 'silent') {
        shieldHtml = '<span class="tag tag--ok mono">' + T('无感秒过', 'CF Silent') + (node.shield.ms ? ' ' + node.shield.ms + 'ms' : '') + '</span>';
      } else if (node.shield && node.shield.status === 'interactive') {
        shieldHtml = '<span class="tag tag--warn">' + T('需点选盾', 'CF Click') + '</span>';
      } else if (node.shield && node.shield.status === 'blocked') {
        shieldHtml = '<span class="tag tag--leak">' + T('被拦截', 'CF Blocked') + '</span>';
      }

      var noteBtnText = node.note ? esc(node.note) : T('+ 备注节点名', '+ Tag node');
      return (
        '<div class="radar-card' + (isWinner ? ' is-winner' : '') + (isCurrent ? ' is-current' : '') + (node.status === 'probing' ? ' is-probing' : '') + '" data-radar-ip="' + esc(node.ip) + '">' +
          '<div class="radar-card__top">' +
            '<span class="radar-card__rank mono">#' + (idx + 1) + (isWinner ? ' ' + T('最优', 'BEST') : '') + '</span>' +
            (isCurrent ? '<span class="radar-card__live">' + T('当前出口', 'LIVE') + '</span>' : '') +
            scoreHtml +
          '</div>' +
          '<div class="radar-card__iprow">' +
            '<a class="radar-card__ip mono" data-mask-kind="ip" href="' + lp('/?ip=' + encodeURIComponent(node.ip)) + '">' + esc(node.ip) + '</a>' +
            shieldHtml +
          '</div>' +
          '<div class="radar-card__meta">' + esc(metaBits.join(' · ') || T('等待聚合…', 'Aggregating…')) + '</div>' +
          '<div class="radar-card__foot">' +
            '<button type="button" class="radar-card__note' + (node.note ? '' : ' is-empty') + '" data-radar-note="' + esc(node.ip) + '">' + noteBtnText + '</button>' +
            '<a class="radar-card__link" href="' + lp('/card?ip=' + encodeURIComponent(node.ip) + '&mask=1') + '">' + T('验货单', 'Receipt') + '</a>' +
          '</div>' +
        '</div>'
      );
    }).join('');
    applyMask(radarListEl);
  }

  function fetchWithTimeout(url, signal, timeoutMs) {
    var ctrl = new AbortController();
    var timer = window.setTimeout(function () { ctrl.abort(); }, timeoutMs || 3500);
    var onOuterAbort = function () { ctrl.abort(); };
    if (signal) {
      if (signal.aborted) {
        window.clearTimeout(timer);
        ctrl.abort();
      } else {
        signal.addEventListener('abort', onOuterAbort, { once: true });
      }
    }
    return window.fetch(url, { cache: 'no-store', credentials: 'same-origin', signal: ctrl.signal })
      .finally(function () {
        window.clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onOuterAbort);
      });
  }

  function probeV4Fallback(signal, idx) {
    if (idx >= V4_ECHO_URLS.length) return Promise.resolve('');
    var ctrl = new AbortController();
    var timer = window.setTimeout(function () { ctrl.abort(); }, 2800);
    var onOuterAbort = function () { ctrl.abort(); };
    if (signal) {
      if (signal.aborted) {
        window.clearTimeout(timer);
        ctrl.abort();
      } else {
        signal.addEventListener('abort', onOuterAbort, { once: true });
      }
    }
    return window.fetch(V4_ECHO_URLS[idx], { mode: 'cors', cache: 'no-store', credentials: 'omit', signal: ctrl.signal })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (txt) {
        var ip = String(txt || '').trim();
        return isPublicV4(ip) ? ip : probeV4Fallback(signal, idx + 1);
      })
      .catch(function () {
        return signal && signal.aborted ? '' : probeV4Fallback(signal, idx + 1);
      })
      .finally(function () {
        window.clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onOuterAbort);
      });
  }

  function probeCurrentExit(signal) {
    return fetchWithTimeout('/api/v1/ping?t=' + Date.now(), signal, 3500)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        var ip = d && typeof d.ip === 'string' ? d.ip.trim() : '';
        var meta = {
          colo: d && typeof d.colo === 'string' ? d.colo : '',
          rtt: d && typeof d.clientTcpRtt === 'number' ? d.clientTcpRtt : null
        };
        if (isPublicV4(ip)) {
          return { ip: ip, meta: meta };
        }
        return probeV4Fallback(signal, 0).then(function (v4) {
          if (v4) return { ip: v4, meta: meta };
          return !isBogonOrLocal(ip) ? { ip: ip, meta: meta } : { ip: '', meta: meta };
        });
      })
      .catch(function () {
        return probeV4Fallback(signal, 0).then(function (v4) {
          return { ip: v4, meta: { colo: '', rtt: null } };
        });
      });
  }

  function handleDetectedExit(ip, meta) {
    if (!ip) return;
    radarCurrentMeta = meta || { colo: '', rtt: null };
    var changed = ip !== radarCurrentExit;
    radarCurrentExit = ip;

    var existing = findRadarNode(ip);
    if (existing) {
      if (radarCurrentMeta.colo && radarCurrentMeta.colo !== 'LOCAL') existing.colo = radarCurrentMeta.colo;
      if (typeof radarCurrentMeta.rtt === 'number') existing.rtt = radarCurrentMeta.rtt;
      saveRadarSession();
      if (changed) {
        var rankedIdx = sortRadarNodes(radarNodes).findIndex(function (x) { return x.ip === ip; });
        setRadarStatusText(T(
          '已切回 #' + (rankedIdx + 1) + ' 节点（' + displayIp(ip) + '），无需重复查询',
          'Switched back to #' + (rankedIdx + 1) + ' (' + displayIp(ip) + ') — reusing cached score'
        ));
      }
      renderRadarDock();
      return;
    }

    var freshNode = {
      ip: ip,
      status: 'probing',
      score: null,
      grade: '—',
      scoreTone: 'muted',
      countryCode: '',
      countryZh: '',
      asnCode: '—',
      ipTypeLabel: '—',
      isNative: null,
      subnetNeighbors: null,
      colo: radarCurrentMeta.colo || '',
      rtt: radarCurrentMeta.rtt,
      shield: readShieldCache(ip),
      note: '',
      capturedAt: Date.now()
    };
    radarNodes.unshift(freshNode);
    if (radarNodes.length > RADAR_MAX_NODES) radarNodes = radarNodes.slice(0, RADAR_MAX_NODES);
    saveRadarSession();
    setRadarStatusText(T(
      '捕获新节点 ' + displayIp(ip) + '，正在自动聚合评分…',
      'Captured new exit ' + displayIp(ip) + ' — scoring automatically…'
    ));
    renderRadarDock();

    if (typeof window.JudgeRunLookup === 'function') {
      window.JudgeRunLookup(ip, { forceSelf: true, skipHistory: true, fresh: false });
    }
  }

  function runRadarTick(manual) {
    if ((!radarActive && !manual) || radarInFlight || !heroBox.isConnected) return;
    if (document.hidden && !manual) {
      setRadarStatusText(T('标签页在后台 · 已自动暂停探测，切回页面即恢复', 'Tab hidden — polling paused automatically'));
      return;
    }
    radarInFlight = true;
    if (radarProbeBtn) radarProbeBtn.disabled = true;
    if (radarAbortCtrl) {
      try { radarAbortCtrl.abort(); } catch (e) {}
    }
    radarAbortCtrl = window.AbortController ? new AbortController() : null;
    probeCurrentExit(radarAbortCtrl ? radarAbortCtrl.signal : undefined)
      .then(function (res) {
        if (!heroBox.isConnected) return;
        if (res && res.ip) {
          var wasSame = res.ip === radarCurrentExit;
          handleDetectedExit(res.ip, res.meta);
          if (wasSame && radarActive) {
            setRadarStatusText(T(
              '监听中 · 每 2.5s 自动检测出口变化（已捕获 ' + radarNodes.length + ' 个节点）',
              'Watching every 2.5s for exit IP changes (' + radarNodes.length + ' captured)'
            ));
          }
        } else if (radarActive) {
          setRadarStatusText(T('暂未探测到公网出口（切换节点断网期间属正常现象，将自动重试）', 'No public exit reachable yet — retrying automatically…'));
        }
      })
      .finally(function () {
        radarInFlight = false;
        if (radarProbeBtn) radarProbeBtn.disabled = false;
      });
  }

  function startRadar() {
    if (radarActive) return;
    radarActive = true;
    /* 启动瞬间先收纳当前本机已完成的报告作为 #1 基准节点 */
    var last = window.__judgeipLastReport;
    if (last && last.info && last.isSelf && !last.info.isBogon) {
      radarCurrentExit = last.info.ip;
      upsertRadarFromReport(last.info);
    } else {
      var domIp = getCurrentIpFromDom();
      if (domIp && !isBogonOrLocal(domIp) && heroBox.getAttribute('data-is-self') === '1') {
        radarCurrentExit = domIp;
      }
    }
    setRadarStatusText(T('连拍监听已开启 · 直接在代理软件切节点，自动捕获评分排榜', 'Live Radar on — switch proxy nodes to auto-capture & rank'));
    renderRadarDock();
    runRadarTick(true);
    window.clearInterval(radarTimer);
    radarTimer = window.setInterval(function () { runRadarTick(false); }, RADAR_POLL_MS);
  }

  function stopRadar(hideIfEmpty) {
    radarActive = false;
    window.clearInterval(radarTimer);
    radarTimer = 0;
    if (radarAbortCtrl) {
      try { radarAbortCtrl.abort(); } catch (e) {}
      radarAbortCtrl = null;
    }
    setRadarStatusText(T('已暂停连拍监听 · 点「继续连拍」恢复自动捕获', 'Radar paused · click Resume to watch again'));
    if (hideIfEmpty && radarNodes.length === 0 && radarDock) {
      radarDock.hidden = true;
    }
    renderRadarDock();
  }

  if (radarToggle) {
    radarToggle.addEventListener('click', function () {
      if (radarActive) stopRadar(true);
      else startRadar();
    });
  }
  if (radarProbeBtn) {
    radarProbeBtn.addEventListener('click', function () { runRadarTick(true); });
  }
  if (radarClearBtn) {
    radarClearBtn.addEventListener('click', function () {
      radarNodes = [];
      saveRadarSession();
      if (radarActive) {
        var last = window.__judgeipLastReport;
        if (last && last.info && last.isSelf && !last.info.isBogon) {
          radarCurrentExit = last.info.ip;
          upsertRadarFromReport(last.info);
        }
      }
      renderRadarDock();
    });
  }
  if (radarStopBtn) {
    radarStopBtn.addEventListener('click', function () {
      if (radarActive) stopRadar(true);
      else startRadar();
    });
  }
  if (radarCompareBtn) {
    radarCompareBtn.addEventListener('click', function () {
      var topIps = sortRadarNodes(radarNodes).slice(0, 6).map(function (n) { return n.ip; });
      if (topIps.length >= 2) {
        window.location.href = lp('/compare?ips=' + encodeURIComponent(topIps.join(',')));
      }
    });
  }
  if (radarDock) {
    radarDock.addEventListener('click', function (e) {
      var noteBtn = e.target && e.target.closest ? e.target.closest('[data-radar-note]') : null;
      if (!noteBtn) return;
      var ip = noteBtn.getAttribute('data-radar-note');
      var node = findRadarNode(ip);
      if (!node) return;
      var next = window.prompt(T('为 ' + displayIp(ip) + ' 备注节点名称（如：日本软银 / 美西家宽）：', 'Tag node ' + displayIp(ip) + ' (e.g. JP SoftBank / US Resi):'), node.note || '');
      if (next === null) return;
      node.note = next.trim().slice(0, 24);
      saveRadarSession();
      renderRadarDock();
    });
  }

  var onVisibilityChange = function () {
    if (!radarActive) return;
    if (!document.hidden) runRadarTick(false);
    else setRadarStatusText(T('标签页在后台 · 已自动暂停探测，切回页面即恢复', 'Tab hidden — polling paused automatically'));
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  /* ========================================================================
     Module 2: 首页 CF 真盾实测 + ASN 30 天历史过盾率
     ======================================================================== */
  var SHIELD_CACHE_KEY = 'judgeip_shield_cache_v1';
  var TURNSTILE_API_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  var shieldBox = document.querySelector('[data-hero-shield]');
  var shieldCtrl = shieldBox ? shieldBox.querySelector('[data-shield-ctrl]') : null;
  var shieldVerdictEl = shieldBox ? shieldBox.querySelector('[data-shield-verdict]') : null;
  var shieldMountEl = shieldBox ? shieldBox.querySelector('[data-shield-mount]') : null;
  var shieldAsnEl = shieldBox ? shieldBox.querySelector('[data-shield-asn]') : null;

  var shieldSitekey = shieldBox ? (shieldBox.getAttribute('data-sitekey') || '') : '';
  var shieldAction = shieldBox ? (shieldBox.getAttribute('data-action') || 'cf-test-mg') : 'cf-test-mg';
  var shieldEndpoint = shieldBox ? (shieldBox.getAttribute('data-endpoint') || '/cloudflare/turnstile') : '/cloudflare/turnstile';
  var shieldStatsEndpoint = shieldBox ? (shieldBox.getAttribute('data-stats-endpoint') || '/api/shield-stats') : '/api/shield-stats';
  var shieldCfPage = shieldBox ? (shieldBox.getAttribute('data-cf-page') || lp('/cloudflare')) : lp('/cloudflare');

  var shieldWidgetId = null;
  var shieldRunId = 0;
  var shieldT0 = 0;
  var shieldInteractive = false;
  var shieldStallTimer = 0;
  var shieldCurrentIp = '';
  var shieldCurrentIsSelf = heroBox.getAttribute('data-is-self') === '1';
  var shieldCurrentAsn = null;

  function readShieldCacheMap() {
    try {
      var raw = window.sessionStorage ? window.sessionStorage.getItem(SHIELD_CACHE_KEY) : '';
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function readShieldCache(ip) {
    if (!ip) return null;
    var map = readShieldCacheMap();
    var entry = map[ip];
    if (!entry || !entry.status) return null;
    if (Date.now() - (entry.t || 0) > 30 * 60 * 1000) return null;
    return entry;
  }

  function saveShieldCache(ip, entry) {
    if (!ip || !entry) return;
    try {
      if (!window.sessionStorage) return;
      var map = readShieldCacheMap();
      map[ip] = {
        status: entry.status,
        ms: typeof entry.ms === 'number' ? entry.ms : null,
        verified: !!entry.verified,
        label: entry.label || '',
        note: entry.note || '',
        t: Date.now()
      };
      window.sessionStorage.setItem(SHIELD_CACHE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function pageTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function ensureTurnstileApi(cb) {
    if (window.turnstile && typeof window.turnstile.render === 'function') {
      cb(true);
      return;
    }
    var state = window.__judgeipTsLoader || (window.__judgeipTsLoader = { status: 'idle', waiters: [] });
    if (state.status === 'ready' && window.turnstile && typeof window.turnstile.render === 'function') {
      cb(true);
      return;
    }
    state.waiters.push(cb);
    if (state.status === 'loading') return;
    state.status = 'loading';

    var done = function (ok) {
      window.clearTimeout(timer);
      state.status = ok ? 'ready' : 'failed';
      var list = state.waiters.slice();
      state.waiters = [];
      list.forEach(function (fn) { fn(ok); });
    };
    var timer = window.setTimeout(function () {
      done(!!(window.turnstile && typeof window.turnstile.render === 'function'));
    }, 15000);

    var existing = document.querySelector('script[data-judgeip-turnstile]');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    var s = document.createElement('script');
    s.src = TURNSTILE_API_URL;
    s.async = true;
    s.setAttribute('data-judgeip-turnstile', '1');
    s.addEventListener('load', function () { done(!!(window.turnstile && typeof window.turnstile.render === 'function')); });
    s.addEventListener('error', function () { done(false); });
    document.head.appendChild(s);
  }

  function clearShieldWidget() {
    if (shieldStallTimer) {
      window.clearTimeout(shieldStallTimer);
      shieldStallTimer = 0;
    }
    if (shieldWidgetId !== null && window.turnstile && typeof window.turnstile.remove === 'function') {
      try { window.turnstile.remove(shieldWidgetId); } catch (e) {}
    }
    shieldWidgetId = null;
    if (shieldMountEl) {
      shieldMountEl.innerHTML = '';
      shieldMountEl.hidden = true;
    }
  }

  function renderShieldControls(running, hasVerdict) {
    if (!shieldCtrl) return;
    var btnHtml = '';
    if (shieldCurrentIsSelf) {
      btnHtml = '<button type="button" class="shield-btn' + (running ? ' is-running' : '') + '" data-shield-run' + (running ? ' disabled' : '') + '>' +
        (running ? T('质询中…', 'Testing…') : hasVerdict ? T('重测', 'Retest') : T('测是否弹盾', 'Run Challenge')) +
      '</button>';
    }
    shieldCtrl.innerHTML = btnHtml +
      '<a class="hero-shield__detail" href="' + esc(shieldCfPage) + '" title="' + esc(T('打开双模式 Turnstile 完整测试页', 'Open full dual-mode Turnstile test')) + '">' +
        T('双模式 ›', 'Details ›') +
      '</a>';
  }

  function renderShieldVerdict(tone, title, note) {
    if (!shieldVerdictEl) return;
    if (!title) {
      shieldVerdictEl.hidden = true;
      shieldVerdictEl.innerHTML = '';
      return;
    }
    shieldVerdictEl.hidden = false;
    shieldVerdictEl.className = 'hero-shield__verdict is-' + tone;
    shieldVerdictEl.innerHTML =
      '<span class="tag tag--' + (tone === 'good' ? 'ok' : tone === 'bad' ? 'leak' : tone === 'warn' ? 'warn' : 'muted') + '">' + esc(title) + '</span>' +
      (note ? '<span class="hero-shield__note">' + esc(note) + '</span>' : '');
  }

  function renderAsnShieldBar(stats, asnNum, isSelfMode) {
    if (!shieldAsnEl) return;
    if (stats && typeof stats.silentRate === 'number') {
      var rate = Math.max(0, Math.min(100, stats.silentRate));
      var barTone = rate >= 80 ? 'is-good' : rate >= 50 ? 'is-warn' : 'is-bad';
      var msBit = stats.avgMs ? ' · ' + T('均耗 ', 'avg ') + stats.avgMs + ' ms' : '';
      shieldAsnEl.innerHTML =
        '<div class="shield-asn">' +
          '<div class="shield-asn__meta">' +
            '<span>' + esc(T('AS' + stats.asn + ' 30天无感过盾率', 'AS' + stats.asn + ' 30d silent pass')) + '</span>' +
            '<span class="mono"><strong>' + rate.toFixed(1) + '%</strong> (' + esc(stats.total) + ' ' + T('次实测', 'runs') + esc(msBit) + ')</span>' +
          '</div>' +
          '<div class="shield-asn__track" aria-hidden="true">' +
            '<span class="shield-asn__fill ' + barTone + '" style="width:' + Math.max(4, rate) + '%"></span>' +
          '</div>' +
        '</div>';
      return;
    }
    if (stats && stats.total > 0) {
      shieldAsnEl.innerHTML = '<span class="shield-asn__hint">' +
        esc(T('AS' + stats.asn + ' 历史过盾样本积累中（' + stats.total + '/3 次）', 'AS' + stats.asn + ' pass-rate samples collecting (' + stats.total + '/3)')) +
      '</span>';
      return;
    }
    if (isSelfMode) {
      shieldAsnEl.innerHTML = '<span class="shield-asn__hint">' +
        esc(T('真实 Cloudflare Turnstile 托管质询，3 秒测当前节点是否弹五秒盾', 'Real Cloudflare Turnstile Managed challenge — see in 3s if this exit triggers a challenge')) +
      '</span>';
    } else if (asnNum) {
      shieldAsnEl.innerHTML = '<span class="shield-asn__hint">' +
        esc(T('AS' + asnNum + ' 暂无历史实测样本', 'No historical challenge runs for AS' + asnNum + ' yet')) +
      '</span>';
    } else {
      shieldAsnEl.innerHTML = '';
    }
  }

  function emitShieldOutcome(ip, status, ms) {
    if (!ip || !status) return;
    var rNode = findRadarNode(ip);
    if (rNode) {
      rNode.shield = { status: status, ms: typeof ms === 'number' ? ms : null };
      saveRadarSession();
      renderRadarDock();
    }
    try {
      window.dispatchEvent(new CustomEvent('judgeip:shield-result', {
        detail: { ip: ip, status: status, ms: typeof ms === 'number' ? ms : null }
      }));
    } catch (e) {}
  }

  function reportChallengeBlock(code) {
    if (!/^600\d{3}$/.test(String(code || ''))) return;
    window.fetch(shieldStatsEndpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: String(code) })
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && d.stats && heroBox.isConnected) {
          renderAsnShieldBar(d.stats, shieldCurrentAsn, shieldCurrentIsSelf);
        }
      })
      .catch(function () {});
  }

  function startShieldTest() {
    if (!shieldBox || !shieldSitekey || !shieldCurrentIsSelf) return;
    var runId = ++shieldRunId;
    var targetIp = shieldCurrentIp || getCurrentIpFromDom();
    shieldInteractive = false;
    shieldT0 = 0;
    clearShieldWidget();
    renderShieldControls(true, false);
    renderShieldVerdict('muted', T('连接 Cloudflare 质询…', 'Loading challenge…'), T('真实 Turnstile 托管验证执行中', 'Running live Turnstile Managed check'));

    ensureTurnstileApi(function (ok) {
      if (runId !== shieldRunId || !heroBox.isConnected) return;
      if (!ok) {
        renderShieldControls(false, true);
        renderShieldVerdict('warn', T('质询加载受阻', 'Challenge blocked to load'), T('challenges.cloudflare.com 加载失败，可能被代理规则或扩展拦截', 'Could not load challenges.cloudflare.com (blocked by proxy/extension or network)'));
        return;
      }

      if (shieldMountEl) {
        shieldMountEl.innerHTML = '';
        shieldMountEl.hidden = false;
      }
      shieldT0 = nowMs();
      shieldStallTimer = window.setTimeout(function () {
        if (runId !== shieldRunId || !heroBox.isConnected) return;
        renderShieldControls(false, true);
        renderShieldVerdict('warn', T('质询超时未完成', 'Challenge timed out'), T('30 秒内未收到判定，请检查到 Cloudflare 的链路后重测', 'No verdict within 30s — check connectivity to Cloudflare and retry'));
      }, 30000);

      try {
        shieldWidgetId = window.turnstile.render(shieldMountEl, {
          sitekey: shieldSitekey,
          action: shieldAction,
          theme: pageTheme(),
          language: isEn() ? 'en' : 'zh-cn',
          size: 'flexible',
          appearance: 'always',
          retry: 'never',
          'refresh-expired': 'manual',
          'refresh-timeout': 'manual',
          'response-field': false,
          'before-interactive-callback': function () {
            if (runId !== shieldRunId) return;
            window.clearTimeout(shieldStallTimer);
            shieldInteractive = true;
            if (shieldMountEl) shieldMountEl.hidden = false;
            renderShieldVerdict('warn', T('触发人工点选', 'Manual click triggered'), T('Cloudflare 未无感放行，请点击下方复选框确认是否最终通过', 'Cloudflare asked for interaction — click the box below to verify'));
          },
          callback: function (token) {
            if (runId !== shieldRunId) return;
            window.clearTimeout(shieldStallTimer);
            var elapsed = shieldT0 ? Math.max(1, Math.round(nowMs() - shieldT0)) : null;
            if (!shieldInteractive && shieldMountEl) shieldMountEl.hidden = true;
            renderShieldVerdict('muted', T('服务端复核中…', 'Verifying token…'), elapsed ? elapsed + ' ms' : '');

            var body = 'mode=mg&token=' + encodeURIComponent(String(token || '')) +
              '&action=' + encodeURIComponent(shieldAction) +
              '&interactive=' + (shieldInteractive ? '1' : '0') +
              (elapsed !== null ? '&elapsed_ms=' + encodeURIComponent(String(elapsed)) : '') +
              (isEn() ? '&lang=en' : '');

            window.fetch(shieldEndpoint, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: body
            })
              .then(function (r) {
                return r.json().catch(function () { return null; }).then(function (d) {
                  return { status: r.status, data: d };
                });
              })
              .catch(function () { return { status: 0, data: null }; })
              .then(function (res) {
                if (runId !== shieldRunId || !heroBox.isConnected) return;
                renderShieldControls(false, true);
                var d = res.data;
                var verifiedPass = !!(d && d.ok === true && d.pass === true);
                var verifiedFail = !!(d && d.ok === true && d.pass === false);

                if (d && d.asn_shield) {
                  renderAsnShieldBar(d.asn_shield, shieldCurrentAsn, shieldCurrentIsSelf);
                }

                if (verifiedFail) {
                  renderShieldVerdict('bad', T('服务端复核未通过', 'Server check failed'), d.message || '');
                  saveShieldCache(targetIp, { status: 'blocked', ms: elapsed, verified: true, label: T('服务端复核未通过', 'Server check failed'), note: d.message || '' });
                  emitShieldOutcome(targetIp, 'blocked', elapsed);
                  return;
                }

                if (shieldInteractive) {
                  var clickLabel = T('触发人工点选 · 点后通过', 'Passed after click') + (elapsed ? ' (' + (elapsed / 1000).toFixed(1) + 's)' : '');
                  var clickNote = verifiedPass
                    ? T('Cloudflare 未无感放行，点选确认后服务端复核通过', 'Required manual click; server verification passed')
                    : T('前端点选通过（当前环境未完成服务端复核）', 'Passed interactively in browser (server check skipped)');
                  renderShieldVerdict('warn', clickLabel, clickNote);
                  if (shieldMountEl) shieldMountEl.hidden = true;
                  saveShieldCache(targetIp, { status: 'interactive', ms: elapsed, verified: verifiedPass, label: clickLabel, note: clickNote });
                  emitShieldOutcome(targetIp, 'interactive', elapsed);
                } else {
                  var silentLabel = T('无感秒过', 'Silent Pass') + (elapsed ? ' · ' + elapsed + ' ms' : '');
                  var silentNote = verifiedPass
                    ? T('零交互直接放行，Cloudflare siteverify 服务端复核通过', 'Zero-click pass verified by Cloudflare siteverify')
                    : T('零交互通过（当前环境未配置或跳过服务端复核）', 'Zero-click pass in browser (server siteverify unavailable)');
                  renderShieldVerdict(verifiedPass ? 'good' : 'warn', silentLabel, silentNote);
                  saveShieldCache(targetIp, { status: 'silent', ms: elapsed, verified: verifiedPass, label: silentLabel, note: silentNote });
                  emitShieldOutcome(targetIp, 'silent', elapsed);
                }
              });
          },
          'error-callback': function (code) {
            if (runId !== shieldRunId) return true;
            window.clearTimeout(shieldStallTimer);
            renderShieldControls(false, true);
            var c = String(code || '');
            if (c === '110200') {
              renderShieldVerdict('warn', T('当前预览域名未授权', 'Domain not authorized'), T('Turnstile sitekey 仅绑定正式域名 judgeip.com（错误码 110200）', 'Widget sitekey is bound to judgeip.com (error 110200)'));
            } else if (/^600\d{3}$/.test(c)) {
              var blkLabel = T('被风控拦截', 'Blocked by CF') + ' (' + c + ')';
              var blkNote = T('Cloudflare 判定当前出口或浏览器环境高风险，直接拒绝放行', 'Cloudflare rejected this exit or browser environment as high-risk');
              renderShieldVerdict('bad', blkLabel, blkNote);
              saveShieldCache(targetIp, { status: 'blocked', ms: null, verified: true, label: blkLabel, note: blkNote });
              emitShieldOutcome(targetIp, 'blocked', null);
              reportChallengeBlock(c);
            } else if (/^11062\d$/.test(c)) {
              renderShieldVerdict('warn', T('点选超时', 'Interaction timed out'), T('触发人工点选但未在时限内完成', 'Manual confirmation was required and timed out'));
            } else {
              renderShieldVerdict('warn', T('质询异常', 'Challenge error') + (c ? ' (' + c + ')' : ''), T('可点「重测」或进入双模式详情页查看完整诊断', 'Click Retest or open Details for full diagnostics'));
            }
            return true;
          },
          'timeout-callback': function () {
            if (runId !== shieldRunId) return;
            window.clearTimeout(shieldStallTimer);
            renderShieldControls(false, true);
            renderShieldVerdict('warn', T('交互超时', 'Timed out'), T('触发人工点选但未在时限内点击确认', 'Manual click timed out before completion'));
          }
        });
      } catch (e) {
        window.clearTimeout(shieldStallTimer);
        renderShieldControls(false, true);
        renderShieldVerdict('warn', T('无法启动质询', 'Could not start widget'), e && e.message ? e.message : '');
      }
    });
  }

  function syncShieldForReport(info, isSelfMode) {
    if (!shieldBox) return;
    if (!info || info.isBogon) {
      shieldBox.hidden = true;
      clearShieldWidget();
      return;
    }
    var ipChanged = info.ip !== shieldCurrentIp || !!isSelfMode !== shieldCurrentIsSelf;
    shieldCurrentIp = info.ip;
    shieldCurrentIsSelf = !!isSelfMode;
    shieldCurrentAsn = info.asn || null;

    var hasAsnStats = !!(info.asnShield && info.asnShield.total > 0);
    shieldBox.hidden = !shieldCurrentIsSelf && !hasAsnStats;
    if (shieldBox.hidden) {
      clearShieldWidget();
      return;
    }

    renderAsnShieldBar(info.asnShield || null, info.asn || null, shieldCurrentIsSelf);

    if (ipChanged) {
      shieldRunId++;
      clearShieldWidget();
    }

    if (shieldCurrentIsSelf) {
      var cached = readShieldCache(info.ip);
      if (cached) {
        var tone = cached.status === 'silent' ? (cached.verified ? 'good' : 'warn') : cached.status === 'blocked' ? 'bad' : 'warn';
        renderShieldControls(false, true);
        renderShieldVerdict(tone, cached.label || T('已实测', 'Tested'), cached.note || '');
      } else {
        renderShieldControls(false, false);
        renderShieldVerdict('', '', '');
      }
    } else {
      renderShieldControls(false, false);
      renderShieldVerdict('', '', '');
    }
  }

  if (shieldBox) {
    shieldBox.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-shield-run]') : null;
      if (!btn || btn.disabled) return;
      startShieldTest();
    });
  }

  /* ========================================================================
     跨模块事件同步与 SPA 生命周期清理
     ======================================================================== */
  var onReport = function (ev) {
    var d = ev && ev.detail;
    if (!d || !d.info) return;
    syncShieldForReport(d.info, !!d.isSelf);
    if (d.isSelf) {
      if (radarActive || findRadarNode(d.info.ip)) {
        upsertRadarFromReport(d.info);
      }
    }
  };
  window.addEventListener('judgeip:report', onReport);

  var onManualRefresh = function (ev) {
    var d = ev && ev.detail ? ev.detail : {};
    if (d.ip) {
      try {
        var map = readShieldCacheMap();
        if (map[d.ip]) {
          delete map[d.ip];
          window.sessionStorage.setItem(SHIELD_CACHE_KEY, JSON.stringify(map));
        }
      } catch (e) {}
    }
    shieldRunId++;
    clearShieldWidget();
    renderShieldControls(false, false);
    renderShieldVerdict('', '', '');
  };
  window.addEventListener('judgeip:manual-refresh', onManualRefresh);

  var onMaskChange = function () {
    if (radarDock) applyMask(radarDock);
  };
  window.addEventListener('judgeip:mask-change', onMaskChange);

  var onBeforeSwap = function () {
    stopRadar(false);
    shieldRunId++;
    clearShieldWidget();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('judgeip:report', onReport);
    window.removeEventListener('judgeip:manual-refresh', onManualRefresh);
    window.removeEventListener('judgeip:mask-change', onMaskChange);
    document.removeEventListener('judgeip:before-swap', onBeforeSwap);
  };
  document.addEventListener('judgeip:before-swap', onBeforeSwap);

  /* 初始化：同步已有会话捕获条数与最近报告状态 */
  renderRadarDock();
  if (window.__judgeipLastReport && window.__judgeipLastReport.info &&
      window.__judgeipLastReport.url === (window.location.pathname + window.location.search)) {
    syncShieldForReport(window.__judgeipLastReport.info, !!window.__judgeipLastReport.isSelf);
  }
})();
