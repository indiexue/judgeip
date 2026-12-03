/* JudgeIP — 首页/结果页：本地查询历史 + 备注标签 + 多节点对比 + 环境一致性体检 + 异常修复建议。
   全部数据仅存于本机 localStorage（不上传服务端），监听 judgeip:report 事件实时更新。 */
(function () {
  'use strict';

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };
  var lp = function (p) { return window.I18N ? window.I18N.path(p) : p; };
  var STORE_KEY = 'judgeip_ip_history_v1';
  var MAX_ITEMS = 12;
  var ENV_CACHE_KEY = 'judgeip_env_probes_cache_v1';
  var ENV_CACHE_MAX = 4;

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

  function getEnvStorage() {
    try { if (window.localStorage) return window.localStorage; } catch (e) {}
    try { if (window.sessionStorage) return window.sessionStorage; } catch (e) {}
    return null;
  }

  function readEnvCacheMap() {
    var store = getEnvStorage();
    if (!store) return {};
    try {
      var raw = store.getItem(ENV_CACHE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeEnvCacheMap(map) {
    var store = getEnvStorage();
    if (!store) return;
    try {
      store.setItem(ENV_CACHE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function loadEnvCache(ip) {
    var key = normalizeIpKey(ip);
    if (!key) return null;
    var map = readEnvCacheMap();
    return map[key] && typeof map[key] === 'object' ? map[key] : null;
  }

  function saveEnvCache(ip, patch) {
    var key = normalizeIpKey(ip);
    if (!key) return;
    var map = readEnvCacheMap();
    var prev = map[key] && typeof map[key] === 'object' ? map[key] : {};
    map[key] = {
      webrtc: patch.webrtc !== undefined ? patch.webrtc : (prev.webrtc || null),
      egress: patch.egress !== undefined ? patch.egress : (prev.egress || null),
      savedAt: Date.now()
    };
    var keys = Object.keys(map).filter(function (k) { return map[k] && typeof map[k].savedAt === 'number'; });
    keys.sort(function (a, b) { return (map[b].savedAt || 0) - (map[a].savedAt || 0); });
    var trimmed = {};
    for (var i = 0; i < Math.min(keys.length, ENV_CACHE_MAX); i++) {
      trimmed[keys[i]] = map[keys[i]];
    }
    writeEnvCacheMap(trimmed);
  }

  function clearEnvCache(ip) {
    var map = readEnvCacheMap();
    var key = normalizeIpKey(ip);
    if (key) {
      if (map[key]) {
        delete map[key];
        writeEnvCacheMap(map);
      }
      return;
    }
    writeEnvCacheMap({});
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

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function readHistory() {
    try {
      var list = JSON.parse(window.localStorage.getItem(STORE_KEY) || '[]');
      return Array.isArray(list) ? list.filter(function (x) { return x && typeof x.ip === 'string'; }).slice(0, MAX_ITEMS) : [];
    } catch (e) {
      return [];
    }
  }

  function writeHistory(list) {
    try {
      if (list.length) window.localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, MAX_ITEMS)));
      else window.localStorage.removeItem(STORE_KEY);
    } catch (e) {}
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(ts) {
    var d = new Date(ts);
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  var selectedIps = {};

  function recordLookup(info) {
    if (!info || !info.ip || info.isBogon || info.lookupStatus === 'limited') return;
    var list = readHistory();
    var existingNote = '';
    var filtered = list.filter(function (item) {
      if (item.ip === info.ip) {
        existingNote = item.note || '';
        return false;
      }
      return true;
    });
    filtered.unshift({
      ip: info.ip,
      score: typeof info.score === 'number' ? info.score : null,
      grade: info.grade || '—',
      scoreTone: info.scoreTone || 'muted',
      ipTypeLabel: info.ipTypeLabel || '—',
      countryCode: info.countryCode || '',
      countryZh: info.countryZh || '',
      asnCode: info.asnCode || '—',
      note: existingNote,
      t: Date.now()
    });
    writeHistory(filtered.slice(0, MAX_ITEMS));
    renderHistoryPanel();
  }

  function renderHistoryPanel() {
    var panel = document.getElementById('ip-history-panel');
    if (!panel) return;
    var listEl = panel.querySelector('[data-ip-history-list]');
    var cmpBtn = panel.querySelector('[data-ip-history-compare]');
    var clearBtn = panel.querySelector('[data-ip-history-clear]');
    if (!listEl) return;

    var list = readHistory();
    panel.hidden = list.length === 0;
    if (!list.length) return;

    // 清理已不在列表中的选中状态
    var ipSet = {};
    list.forEach(function (item) { ipSet[item.ip] = true; });
    Object.keys(selectedIps).forEach(function (ip) { if (!ipSet[ip]) delete selectedIps[ip]; });

    listEl.innerHTML = list.map(function (item) {
      var checked = selectedIps[item.ip] ? ' checked' : '';
      var tone = item.scoreTone === 'good' ? 'ok' : item.scoreTone === 'warn' ? 'warn' : item.scoreTone === 'bad' ? 'leak' : 'muted';
      var scoreStr = item.score !== null ? (item.score + ' · ' + item.grade) : '—';
      var noteHtml = item.note
        ? '<span class="ip-hist__note">' + esc(item.note) + '</span>'
        : '<span class="ip-hist__note is-empty">' + T('添加备注', 'Add note') + '</span>';
      return (
        '<div class="ip-hist__item" data-hist-ip="' + esc(item.ip) + '">' +
          '<label class="ip-hist__check" title="' + T('勾选用于多节点对比', 'Select to compare') + '">' +
            '<input type="checkbox" data-hist-select="' + esc(item.ip) + '"' + checked + ' />' +
          '</label>' +
          '<a class="ip-hist__ip mono" data-mask-kind="ip" href="' + lp('/?ip=' + encodeURIComponent(item.ip)) + '">' + esc(item.ip) + '</a>' +
          '<span class="tag tag--' + tone + '">' + esc(scoreStr) + '</span>' +
          '<span class="ip-hist__meta dim">' + esc(item.countryCode || item.countryZh || '—') + ' · ' + esc(item.asnCode) + ' · ' + esc(item.ipTypeLabel) + '</span>' +
          '<button type="button" class="ip-hist__note-btn" data-hist-edit-note="' + esc(item.ip) + '" title="' + T('点击编辑备注标签（如：美西家宽A）', 'Edit note tag') + '">' + noteHtml + '</button>' +
          '<span class="ip-hist__time mono dim">' + fmtTime(item.t) + '</span>' +
        '</div>'
      );
    }).join('');
    applyMask(listEl);

    var picked = Object.keys(selectedIps);
    if (cmpBtn) {
      cmpBtn.disabled = picked.length < 2;
      cmpBtn.textContent = picked.length >= 2
        ? T('对比已选 (' + picked.length + ')', 'Compare selected (' + picked.length + ')')
        : T('勾选 2~6 条对比', 'Select 2–6 to compare');
    }
    if (clearBtn && !clearBtn.dataset.bound) {
      clearBtn.dataset.bound = '1';
      clearBtn.addEventListener('click', function () {
        selectedIps = {};
        writeHistory([]);
        renderHistoryPanel();
      });
    }
  }

  function bindHistoryEvents() {
    var panel = document.getElementById('ip-history-panel');
    if (!panel || panel.dataset.bound) return;
    panel.dataset.bound = '1';

    panel.addEventListener('change', function (e) {
      var input = e.target;
      if (!input || !input.getAttribute) return;
      var ip = input.getAttribute('data-hist-select');
      if (!ip) return;
      if (input.checked) {
        if (Object.keys(selectedIps).length >= 6) {
          input.checked = false;
          return;
        }
        selectedIps[ip] = true;
      } else {
        delete selectedIps[ip];
      }
      renderHistoryPanel();
    });

    panel.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-hist-edit-note]') : null;
      if (btn) {
        var ip = btn.getAttribute('data-hist-edit-note');
        var list = readHistory();
        var item = list.find(function (x) { return x.ip === ip; });
        var cur = item ? (item.note || '') : '';
        var next = window.prompt(T('为 ' + displayIp(ip) + ' 设置备注标签（如：美西家宽A，留空清除）：', 'Set a note tag for ' + displayIp(ip) + ' (leave blank to clear):'), cur);
        if (next === null) return;
        if (item) {
          item.note = next.trim().slice(0, 24);
          writeHistory(list);
          renderHistoryPanel();
        }
        return;
      }
      var cmpBtn = e.target && e.target.closest ? e.target.closest('[data-ip-history-compare]') : null;
      if (cmpBtn && !cmpBtn.disabled) {
        var ips = Object.keys(selectedIps);
        if (ips.length >= 2) {
          window.location.href = lp('/compare?ips=' + encodeURIComponent(ips.join(',')));
        }
      }
    });
  }

  /* ── 首页环境一致性体检（WebRTC 泄露 + 时区匹配 + 语言匹配） ── */
  function tzRegion(tz) {
    if (!tz) return '';
    return String(tz).split('/')[0] || '';
  }

  function langMatchesCountry(browserLang, countryCode) {
    if (!browserLang || !countryCode) return null;
    var parts = String(browserLang).toUpperCase().split(/[-_]/);
    var region = parts.length > 1 ? parts[parts.length - 1] : '';
    var cc = String(countryCode).toUpperCase();
    if (region && region.length === 2) return region === cc;
    var map = { ZH: ['CN', 'TW', 'HK', 'MO', 'SG'], JA: ['JP'], KO: ['KR'], DE: ['DE', 'AT', 'CH'], FR: ['FR', 'BE', 'CH', 'CA'], ES: ['ES', 'MX', 'AR', 'CO', 'CL'], PT: ['BR', 'PT'], RU: ['RU', 'BY', 'KZ'], EN: ['US', 'GB', 'CA', 'AU', 'NZ', 'IE', 'SG'] };
    var allowed = map[parts[0]];
    return allowed ? allowed.indexOf(cc) !== -1 : null;
  }

  function runWebRtcQuickCheck(exitIp, cb) {
    var RTCPeer = window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection;
    if (!RTCPeer) {
      cb({ status: 'unsupported', ips: [] });
      return;
    }
    var found = {};
    var done = false;
    var pc;
    try {
      pc = new RTCPeer({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }] });
      pc.createDataChannel('j');
      pc.onicecandidate = function (ev) {
        if (!ev || !ev.candidate || !ev.candidate.candidate) return;
        var m = ev.candidate.candidate.match(/(\d{1,3}(?:\.\d{1,3}){3}|[a-f0-9:]{6,})/i);
        if (m && m[1] && !/\.local$/i.test(m[1])) {
          found[m[1]] = true;
        }
      };
      pc.createOffer().then(function (offer) { return pc.setLocalDescription(offer); }).catch(function () {});
    } catch (e) {
      cb({ status: 'blocked', ips: [] });
      return;
    }
    window.setTimeout(function () {
      if (done) return;
      done = true;
      try { pc.close(); } catch (e) {}
      var ips = Object.keys(found);
      var publicIps = ips.filter(function (ip) {
        return !/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fe80:|fc|fd|::1$)/i.test(ip);
      });
      var leaked = publicIps.filter(function (ip) { return exitIp && ip !== exitIp; });
      if (leaked.length > 0) cb({ status: 'leak', ips: leaked });
      else if (publicIps.length > 0) cb({ status: 'match', ips: publicIps });
      else cb({ status: 'hidden', ips: ips });
    }, 1800);
  }

  function renderWebRtcResult(rtcRow, info, flags, res) {
    if (!rtcRow || !rtcRow.isConnected) return;
    if (res.status === 'leak') {
      rtcRow.innerHTML = '<span class="tag tag--leak">' + T('疑似泄露', 'Leak detected') + '</span> <span class="mono" data-mask-kind="text">' + esc((res.ips || []).join(', ')) + '</span>';
    } else if (res.status === 'match') {
      rtcRow.innerHTML = '<span class="tag tag--ok">' + T('与出口一致', 'Matches exit') + '</span> <span class="mono" data-mask-kind="ip">' + esc((res.ips || [])[0] || '') + '</span>';
    } else if (res.status === 'hidden') {
      rtcRow.innerHTML = '<span class="tag tag--ok">' + T('未暴露公网 IP', 'No public IP exposed') + '</span>';
    } else {
      rtcRow.innerHTML = '<span class="tag tag--muted">' + T('已禁用 / 不支持', 'Disabled / N/A') + '</span>';
    }
    applyMask(rtcRow);
    renderFixGuides(info, { tzMismatch: flags.tzMismatch, langMismatch: flags.langMismatch, webrtcLeak: res.status === 'leak' });
  }

  function renderEnvCheck(info, isSelf, opts) {
    var panel = document.getElementById('env-consistency');
    if (!panel) return;
    if (!isSelf || !info || info.isBogon) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    var forceFresh = !!(opts && opts.fresh);
    if (forceFresh) {
      clearEnvCache(info.ip);
      lastEgressProbeIp = '';
    }
    var cachedEnv = !forceFresh ? loadEnvCache(info.ip) : null;

    var browserTz = '';
    try { browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    var ipTz = info.timezone && info.timezone !== '—' ? info.timezone : '';
    var tzRow = panel.querySelector('[data-env-tz]');
    var tzMismatch = false;
    if (tzRow) {
      if (!ipTz || !browserTz) {
        tzRow.innerHTML = '<span class="tag tag--muted">' + T('无法比对', 'Unavailable') + '</span> <span class="mono dim">' + esc(browserTz || '—') + '</span>';
      } else if (browserTz === ipTz) {
        tzRow.innerHTML = '<span class="tag tag--ok">' + T('一致', 'Match') + '</span> <span class="mono">' + esc(browserTz) + '</span>';
      } else if (tzRegion(browserTz) === tzRegion(ipTz)) {
        tzRow.innerHTML = '<span class="tag tag--warn">' + T('同大区不同城', 'Same region') + '</span> <span class="mono">' + esc(browserTz) + ' ≠ ' + esc(ipTz) + '</span>';
      } else {
        tzMismatch = true;
        tzRow.innerHTML = '<span class="tag tag--leak">' + T('跨区不一致', 'Mismatch') + '</span> <span class="mono">' + esc(browserTz) + ' ≠ ' + esc(ipTz) + '</span>';
      }
    }

    var browserLang = navigator.language || '';
    var langRow = panel.querySelector('[data-env-lang]');
    var langMismatch = false;
    if (langRow) {
      var match = langMatchesCountry(browserLang, info.countryCode);
      if (match === true) {
        langRow.innerHTML = '<span class="tag tag--ok">' + T('匹配', 'Match') + '</span> <span class="mono">' + esc(browserLang) + ' · ' + esc(info.countryCode) + '</span>';
      } else if (match === false) {
        langMismatch = true;
        langRow.innerHTML = '<span class="tag tag--warn">' + T('地区不符', 'Mismatch') + '</span> <span class="mono">' + esc(browserLang) + ' ≠ ' + esc(info.countryCode) + '</span>';
      } else {
        langRow.innerHTML = '<span class="tag tag--muted">' + T('中性', 'Neutral') + '</span> <span class="mono">' + esc(browserLang || '—') + '</span>';
      }
    }

    var envFlags = { tzMismatch: tzMismatch, langMismatch: langMismatch };
    var rtcRow = panel.querySelector('[data-env-webrtc]');
    if (rtcRow) {
      if (cachedEnv && cachedEnv.webrtc && cachedEnv.webrtc.status) {
        renderWebRtcResult(rtcRow, info, envFlags, cachedEnv.webrtc);
      } else {
        rtcRow.innerHTML = '<span class="geo__note">' + T('STUN 探测中…', 'Probing STUN…') + '</span>';
        runWebRtcQuickCheck(info.ip, function (res) {
          if (!rtcRow.isConnected) return;
          saveEnvCache(info.ip, { webrtc: res });
          renderWebRtcResult(rtcRow, info, envFlags, res);
        });
      }
    }

    runPerSiteEgressProbes(panel, info, { fresh: forceFresh, cachedResults: cachedEnv && Array.isArray(cachedEnv.egress) ? cachedEnv.egress : null });
    if (!(cachedEnv && cachedEnv.webrtc && cachedEnv.webrtc.status)) {
      renderFixGuides(info, { tzMismatch: tzMismatch, langMismatch: langMismatch, webrtcLeak: false });
    }
  }

  /* ── P1: 纯前端按站出口分流探测（仅在自检模式触发，不走后端代理） ── */
  var AI_UNSUPPORTED_REGIONS = {
    CN: true, HK: true, MO: true, RU: true, BY: true, KP: true, IR: true, CU: true, SY: true, VE: true
  };
  var egressAbortCtrl = null;
  var lastEgressProbeIp = '';

  function parseCfTrace(text) {
    var out = {};
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var idx = line.indexOf('=');
      if (idx > 0) {
        out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    });
    return out;
  }

  function fetchWithTimeout(url, signal, timeoutMs) {
    var ctrl = new AbortController();
    var timer = window.setTimeout(function () { ctrl.abort(); }, timeoutMs || 4500);
    var onOuterAbort = function () { ctrl.abort(); };
    if (signal) {
      if (signal.aborted) {
        window.clearTimeout(timer);
        ctrl.abort();
      } else {
        signal.addEventListener('abort', onOuterAbort, { once: true });
      }
    }
    return fetch(url, { mode: 'cors', cache: 'no-store', credentials: 'omit', signal: ctrl.signal })
      .finally(function () {
        window.clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onOuterAbort);
      });
  }

  function probeCfTraceSite(def, signal) {
    var t0 = Date.now();
    return fetchWithTimeout(def.url, signal, 4500)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      })
      .then(function (text) {
        var kv = parseCfTrace(text);
        if (!kv.ip) throw new Error('no ip');
        return {
          id: def.id,
          label: def.label,
          family: def.family,
          isAi: !!def.isAi,
          ok: true,
          ip: kv.ip,
          country: (kv.loc || '').toUpperCase(),
          colo: kv.colo || '',
          ms: Date.now() - t0
        };
      })
      .catch(function () {
        return { id: def.id, label: def.label, family: def.family, isAi: !!def.isAi, ok: false, ip: '', country: '', colo: '', ms: Date.now() - t0 };
      });
  }

  function probeGoogleEcs(signal) {
    var t0 = Date.now();
    return fetchWithTimeout('https://dns.google/resolve?name=o-o.myaddr.l.google.com&type=TXT', signal, 4500)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        var answers = (d && Array.isArray(d.Answer)) ? d.Answer : [];
        var ecs = '';
        var resolverIp = '';
        answers.forEach(function (a) {
          var raw = String(a && a.data || '').replace(/^"|"$/g, '');
          var m = raw.match(/edns0-client-subnet\s+([^\s"]+)/i);
          if (m && m[1]) ecs = m[1];
          else if (!resolverIp && /^(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]+)$/i.test(raw)) resolverIp = raw;
        });
        var ip = ecs ? ecs.split('/')[0] : resolverIp;
        if (!ip) throw new Error('no ecs');
        return {
          id: 'google-dns',
          label: 'Google DNS',
          family: 'google',
          isAi: false,
          ok: true,
          ip: ip,
          subnet: ecs || '',
          country: '',
          colo: ecs ? 'ECS' : 'DNS',
          ms: Date.now() - t0
        };
      })
      .catch(function () {
        return { id: 'google-dns', label: 'Google DNS', family: 'google', isAi: false, ok: false, ip: '', country: '', colo: '', ms: Date.now() - t0 };
      });
  }

  function probeFastNetflix(signal) {
    var t0 = Date.now();
    var url = 'https://api.fast.com/netflix/speedtest/v2?https=true&token=YXNkZmFzZGxmbnNkYWZoYXNkZmhrYWxm&urlCount=1';
    return fetchWithTimeout(url, signal, 4800)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        var client = d && d.client ? d.client : null;
        var ip = client && client.ip ? String(client.ip) : '';
        var cc = client && client.location && client.location.country ? String(client.location.country).toUpperCase() : '';
        if (!ip) throw new Error('no fast ip');
        return {
          id: 'netflix',
          label: 'Netflix',
          family: 'streaming',
          isAi: false,
          ok: true,
          ip: ip,
          country: cc,
          colo: client && client.location && client.location.city ? String(client.location.city) : '',
          ms: Date.now() - t0
        };
      })
      .catch(function () {
        return { id: 'netflix', label: 'Netflix', family: 'streaming', isAi: false, ok: false, ip: '', country: '', colo: '', ms: Date.now() - t0 };
      });
  }

  function probeIpipDomestic(signal) {
    var t0 = Date.now();
    return fetchWithTimeout('https://myip.ipip.net/json', signal, 4500)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        var data = d && d.data ? d.data : null;
        var ip = data && data.ip ? String(data.ip) : '';
        var loc = data && Array.isArray(data.location) ? data.location : [];
        if (!ip) throw new Error('no ipip ip');
        var cc = loc[0] === '中国' ? 'CN' : (loc[0] || '');
        return {
          id: 'domestic',
          label: T('国内分流 (IPIP)', 'Domestic (IPIP)'),
          family: 'domestic',
          isAi: false,
          ok: true,
          ip: ip,
          country: cc,
          colo: loc[1] || '',
          ms: Date.now() - t0
        };
      })
      .catch(function () {
        return { id: 'domestic', label: T('国内分流 (IPIP)', 'Domestic (IPIP)'), family: 'domestic', isAi: false, ok: false, ip: '', country: '', colo: '', ms: Date.now() - t0 };
      });
  }

  function getEgressLabel(r) {
    if (r && r.id === 'domestic') return T('国内分流 (IPIP)', 'Domestic (IPIP)');
    return (r && r.label) || '';
  }

  function renderEgressResults(box, sumEl, gridEl, info, results) {
    var baseIp = info.ip;
    var baseCc = (info.countryCode || '').toUpperCase();
    box.hidden = false;

    /* 同一服务家族内出口分叉检测（如 ChatGPT Web vs OpenAI API 或 Claude Web vs Anthropic API） */
    var familyMap = {};
    results.forEach(function (r) {
      if (!r || !r.ok || !r.family) return;
      if (!familyMap[r.family]) familyMap[r.family] = [];
      familyMap[r.family].push(r);
    });
    var mixedFamilies = {};
    Object.keys(familyMap).forEach(function (fam) {
      var list = familyMap[fam];
      if (list.length < 2) return;
      var ips = {};
      var ccs = {};
      list.forEach(function (item) {
        if (item.ip) ips[item.ip] = true;
        if (item.country) ccs[item.country] = true;
      });
      if (Object.keys(ips).length > 1 || Object.keys(ccs).length > 1) {
        mixedFamilies[fam] = true;
      }
    });

    var okCount = 0;
    var routedCount = 0;
    var mixedCount = 0;
    var unsupportedCount = 0;

    gridEl.innerHTML = results.map(function (r) {
      var label = getEgressLabel(r);
      if (!r || !r.ok) {
        return (
          '<div class="egress-card is-fail">' +
            '<div class="egress-card__head">' +
              '<span class="egress-card__name">' + esc(label) + '</span>' +
              '<span class="tag tag--muted">' + T('不可达', 'Unreachable') + '</span>' +
            '</div>' +
            '<div class="egress-card__ip mono dim">—</div>' +
          '</div>'
        );
      }
      okCount++;
      var isAiUnsupported = r.isAi && r.country && AI_UNSUPPORTED_REGIONS[r.country];
      var isMixed = !!mixedFamilies[r.family];
      var isDifferent = r.ip !== baseIp && (!r.subnet || r.ip !== baseIp.split('.').slice(0, 3).join('.') + '.0');
      var statusCls = 'is-match';
      var badgeCls = 'tag--ok';
      var badgeText = T('同出口', 'Same exit');

      if (isAiUnsupported) {
        unsupportedCount++;
        statusCls = 'is-unsupported';
        badgeCls = 'tag--leak';
        badgeText = T('AI 不支持地区', 'AI Unsupported');
      } else if (isMixed) {
        mixedCount++;
        statusCls = 'is-mixed';
        badgeCls = 'tag--warn';
        badgeText = T('同服务分叉', 'Mixed');
      } else if (isDifferent) {
        routedCount++;
        statusCls = 'is-routed';
        badgeCls = 'tag--info';
        badgeText = T('已分流', 'Routed');
      }

      var metaParts = [];
      if (r.country) metaParts.push(r.country);
      if (r.colo) metaParts.push(r.colo);
      if (r.ms) metaParts.push(r.ms + 'ms');

      var ipDisplay = r.subnet || r.ip;
      var maskKind = r.subnet ? 'cidr' : 'ip';
      return (
        '<div class="egress-card ' + statusCls + '">' +
          '<div class="egress-card__head">' +
            '<span class="egress-card__name">' + esc(label) + '</span>' +
            '<span class="tag ' + badgeCls + '">' + esc(badgeText) + '</span>' +
          '</div>' +
          '<div class="egress-card__ip mono" data-mask-kind="' + maskKind + '">' + esc(ipDisplay) + '</div>' +
          '<div class="egress-card__meta dim mono">' + esc(metaParts.join(' · ') || baseCc || '—') + '</div>' +
        '</div>'
      );
    }).join('');

    if (sumEl) {
      if (okCount === 0) {
        sumEl.innerHTML = '<span class="tag tag--muted">' + T('浏览器拦截或均不可达（不影响评分）', 'Blocked or unreachable from browser') + '</span>';
      } else if (unsupportedCount > 0) {
        sumEl.innerHTML = '<span class="tag tag--leak">' + T('存在 AI 受限地区出口（' + unsupportedCount + ' 项）', 'AI-restricted exit detected (' + unsupportedCount + ')') + '</span>';
      } else if (mixedCount > 0) {
        sumEl.innerHTML = '<span class="tag tag--warn">' + T('检测到同服务多出口混流（Mixed），易触发会话风控', 'Mixed exits within same service — may trigger session checks') + '</span>';
      } else if (routedCount > 0) {
        sumEl.innerHTML = '<span class="tag tag--info">' + T('已启用分流（Routed · 信息提示，不扣分）', 'Split-routed cleanly (informational, no penalty)') + '</span>';
      } else {
        sumEl.innerHTML = '<span class="tag tag--ok">' + T('各站出口与当前 IP 一致', 'All reachable sites share this exit') + '</span>';
      }
    }

    applyMask(gridEl);
  }

  function runPerSiteEgressProbes(panel, info, opts) {
    var options = opts || {};
    var forceFresh = !!options.fresh;
    var cachedResults = !forceFresh && Array.isArray(options.cachedResults) && options.cachedResults.length ? options.cachedResults : null;
    var box = panel.querySelector('[data-egress-split]');
    var sumEl = panel.querySelector('[data-egress-summary]');
    var gridEl = panel.querySelector('[data-egress-grid]');
    if (!box || !gridEl || !info || !info.ip) return;

    if (!forceFresh && lastEgressProbeIp === info.ip && !box.hidden && gridEl.children.length > 0) return;

    if (egressAbortCtrl) {
      try { egressAbortCtrl.abort(); } catch (e) {}
      egressAbortCtrl = null;
    }

    if (cachedResults) {
      lastEgressProbeIp = info.ip;
      renderEgressResults(box, sumEl, gridEl, info, cachedResults);
      return;
    }

    lastEgressProbeIp = info.ip;
    egressAbortCtrl = new AbortController();
    var signal = egressAbortCtrl.signal;

    box.hidden = false;
    if (sumEl) {
      sumEl.innerHTML = '<span class="tag tag--muted">' + T('并行探测 7 个站点出口中…', 'Probing 7 site exits…') + '</span>';
    }

    var cfDefs = [
      { id: 'chatgpt', label: 'ChatGPT', family: 'openai', isAi: true, url: 'https://chatgpt.com/cdn-cgi/trace' },
      { id: 'openai-api', label: 'OpenAI API', family: 'openai', isAi: true, url: 'https://api.openai.com/cdn-cgi/trace' },
      { id: 'claude', label: 'Claude', family: 'anthropic', isAi: true, url: 'https://claude.ai/cdn-cgi/trace' },
      { id: 'anthropic-api', label: 'Anthropic API', family: 'anthropic', isAi: true, url: 'https://api.anthropic.com/cdn-cgi/trace' }
    ];

    var placeholders = cfDefs.map(function (d) { return { id: d.id, label: d.label }; }).concat([
      { id: 'google-dns', label: 'Google DNS' },
      { id: 'netflix', label: 'Netflix' },
      { id: 'domestic', label: T('国内分流 (IPIP)', 'Domestic (IPIP)') }
    ]);

    gridEl.innerHTML = placeholders.map(function (p) {
      return (
        '<div class="egress-card is-loading" data-egress-id="' + esc(p.id) + '">' +
          '<div class="egress-card__head"><span class="egress-card__name">' + esc(p.label) + '</span><span class="tag tag--muted">…</span></div>' +
          '<div class="egress-card__ip mono dim">' + T('探测中', 'Probing') + '</div>' +
        '</div>'
      );
    }).join('');

    var promises = cfDefs.map(function (d) { return probeCfTraceSite(d, signal); }).concat([
      probeGoogleEcs(signal),
      probeFastNetflix(signal),
      probeIpipDomestic(signal)
    ]);

    Promise.all(promises).then(function (results) {
      if (signal.aborted || !gridEl.isConnected) return;
      saveEnvCache(info.ip, { egress: results });
      renderEgressResults(box, sumEl, gridEl, info, results);
    });
  }

  /* ── 场景化异常修复建议（折叠式排障手册） ── */
  function renderFixGuides(info, envFlags) {
    var panel = document.getElementById('fix-guides-panel');
    if (!panel) return;
    var listEl = panel.querySelector('[data-fix-guides-list]');
    if (!listEl || !info || info.isBogon) {
      panel.hidden = true;
      return;
    }

    var items = [];
    if (info.isDatacenter) {
      items.push({
        badge: 'warn',
        title: T('机房 / IDC IP（Hosting）容易触发风控验证码', 'Datacenter / Hosting IP triggers stricter checks'),
        steps: T(
          '1. 注册或登录 AI / 社媒 / 支付账号时，优先切换为住宅宽带（ISP / Residential）出口。<br>2. 若仅用于日常浏览，可保留当前节点，但避免频繁切换多国 IP。',
          '1. Switch to a residential/ISP exit when registering or logging into AI, social, or payment accounts.<br>2. For general browsing, avoid rapid multi-country IP hopping.'
        )
      });
    }
    if (info.isProxy) {
      items.push({
        badge: 'warn',
        title: T('命中公开代理 / VPN 标记', 'Flagged as public proxy / VPN'),
        steps: T(
          '1. 共享机场或公共 VPN 出口容易被 Cloudflare、OpenAI、TikTok 拦截。<br>2. 建议更换独享静态住宅 IP，或将目标域名分流至更干净的落地节点。',
          '1. Shared VPN/proxy exits are frequently challenged by Cloudflare, OpenAI, and TikTok.<br>2. Use a dedicated static residential IP or split-route sensitive domains to a cleaner exit.'
        )
      });
    }
    if (info.hasThreat || (Array.isArray(info.dnsblListed) && info.dnsblListed.length > 0)) {
      items.push({
        badge: 'leak',
        title: T('存在黑名单或近期滥用记录', 'Listed on blocklists or recent abuse feeds'),
        steps: T(
          '1. 若为自建 VPS，检查服务器是否被植入发信木马或开放了无认证代理端口。<br>2. 若为购买的代理 IP，可点击上方「截图分享卡」保存脱敏凭证联系服务商更换。',
          '1. On a self-hosted VPS, check for open proxies or unauthorized outbound mail.<br>2. For a purchased proxy, use "Share Card" above to export a masked proof image and request a replacement.'
        )
      });
    }
    if (envFlags && envFlags.webrtcLeak) {
      items.push({
        badge: 'leak',
        title: T('如何关闭浏览器 WebRTC 真实 IP 泄露', 'How to prevent WebRTC IP leaks'),
        steps: T(
          '1. Chrome / Edge：安装 WebRTC Leak Prevent 扩展，或将代理客户端切换为 TUN 全局模式。<br>2. Firefox：在地址栏输入 <code>about:config</code>，将 <code>media.peerconnection.enabled</code> 设为 <code>false</code>。',
          '1. Chrome / Edge: enable TUN mode in your proxy client or install a WebRTC leak control extension.<br>2. Firefox: open <code>about:config</code> and set <code>media.peerconnection.enabled</code> to <code>false</code>.'
        )
      });
    }
    if (envFlags && envFlags.tzMismatch) {
      items.push({
        badge: 'warn',
        title: T('浏览器时区与 IP 归属地跨区不一致', 'Browser time zone does not match IP location'),
        steps: T(
          '1. 跨境电商 / 社媒矩阵账号建议将系统时区或指纹浏览器时区校准为与出口 IP 一致（' + esc(info.timezone || '') + '）。<br>2. 校准后刷新本页即可确认状态变为「一致」。',
          '1. Align your OS or profile time zone with the exit IP time zone (' + esc(info.timezone || '') + ').<br>2. Reload this page to confirm the status turns green.'
        )
      });
    }

    panel.hidden = items.length === 0;
    if (!items.length) return;

    listEl.innerHTML = items.map(function (it) {
      return (
        '<details class="fix-guide">' +
          '<summary class="fix-guide__sum">' +
            '<span class="tag tag--' + it.badge + '">' + (it.badge === 'leak' ? T('高优先', 'High') : T('建议', 'Tip')) + '</span>' +
            '<span class="fix-guide__title">' + esc(it.title) + '</span>' +
          '</summary>' +
          '<div class="fix-guide__body">' + it.steps + '</div>' +
        '</details>'
      );
    }).join('');
  }

  bindHistoryEvents();
  renderHistoryPanel();

  var onReport = function (ev) {
    var detail = ev && ev.detail;
    if (!detail || !detail.info) return;
    if (!detail.restored) {
      recordLookup(detail.info);
    }
    renderEnvCheck(detail.info, !!detail.isSelf, { fresh: !!detail.fresh });
  };
  window.addEventListener('judgeip:report', onReport);

  var onManualRefresh = function (ev) {
    var detail = ev && ev.detail ? ev.detail : {};
    if (egressAbortCtrl) {
      try { egressAbortCtrl.abort(); } catch (e) {}
      egressAbortCtrl = null;
    }
    lastEgressProbeIp = '';
    if (detail.ip) clearEnvCache(detail.ip);
    if (detail.visitorIp) clearEnvCache(detail.visitorIp);
  };
  window.addEventListener('judgeip:manual-refresh', onManualRefresh);

  var onMaskChange = function () {
    applyMask(document.getElementById('ip-history-panel'));
    applyMask(document.getElementById('env-consistency'));
  };
  window.addEventListener('judgeip:mask-change', onMaskChange);

  var onBeforeSwap = function () {
    if (egressAbortCtrl) {
      try { egressAbortCtrl.abort(); } catch (e) {}
      egressAbortCtrl = null;
    }
    window.removeEventListener('judgeip:report', onReport);
    window.removeEventListener('judgeip:manual-refresh', onManualRefresh);
    window.removeEventListener('judgeip:mask-change', onMaskChange);
    document.removeEventListener('judgeip:before-swap', onBeforeSwap);
  };
  document.addEventListener('judgeip:before-swap', onBeforeSwap);

  /* 若 ip-search.js 在本脚本执行前已同步恢复了结果，立即补刷体检与修复建议（命中缓存时不重跑探测） */
  if (window.__judgeipLastReport && window.__judgeipLastReport.info &&
      window.__judgeipLastReport.url === (window.location.pathname + window.location.search)) {
    renderEnvCheck(window.__judgeipLastReport.info, !!window.__judgeipLastReport.isSelf, {
      fresh: !!window.__judgeipLastReport.fresh
    });
  }
})();
