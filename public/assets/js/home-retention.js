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

  function networkLabel(entry) {
    var labels = {
      residential: ['家庭宽带', 'Residential', '住宅回線', '가정용'],
      mobile: ['移动网络', 'Mobile', 'モバイル', '모바일'],
      business: ['商业网络', 'Business', '法人回線', '기업용'],
      hosting: ['机房', 'Datacenter', 'データセンター', '데이터센터'],
      education: ['教育网', 'Education', '教育機関', '교육기관'],
      cdn: ['CDN', 'CDN', 'CDN', 'CDN'],
      unknown: ['未知', 'Unknown', '不明', '알 수 없음']
    };
    var index = ['zh', 'en', 'ja', 'ko'].indexOf(document.documentElement.lang.split('-')[0]);
    return labels[entry.usageType]?.[index] || entry.ipTypeLabel;
  }
  window.JudgeNetworkLabel = networkLabel;

  var selectedIps = {};
  var currentIp = '';
  var boardMasked = true;

  function renderBoard(panel, list) {
    var body = panel.querySelector('[data-node-board]');
    if (!body) return;
    panel.querySelector('[data-board-mask]').setAttribute('aria-pressed', String(boardMasked));
    body.replaceChildren();
    list.forEach(function (entry) {
      var row = body.insertRow();
      var ip = boardMasked ? (window.JudgeMask ? window.JudgeMask.maskIp(entry.ip) : '***') : entry.ip;
      if (entry.ip === currentIp) {
        row.setAttribute('aria-current', 'true');
        ip += ' · ' + body.dataset.current;
      }
      [ip, entry.asnCode, entry.countryCode, entry.score, networkLabel(entry), fmtTime(entry.t)].forEach(function (value) {
        row.insertCell().textContent = value == null || value === '' ? '—' : String(value);
      });
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'foot-act';
      remove.textContent = body.dataset.delete;
      remove.addEventListener('click', function () {
        delete selectedIps[entry.ip];
        writeHistory(readHistory().filter(function (item) { return item.ip !== entry.ip; }));
        renderHistoryPanel();
      });
      row.insertCell().appendChild(remove);
    });
  }

  function extractSceneScores(info) {
    var map = {};
    if (!info || !Array.isArray(info.scenes)) return map;
    info.scenes.forEach(function (sc) {
      if (sc && sc.key && typeof sc.score === 'number') {
        map[sc.key] = sc.score;
      }
    });
    return map;
  }

  function pickTopNode(scored, metricFn) {
    if (!scored.length) return null;
    var best = null;
    var bestVal = -Infinity;
    scored.forEach(function (item) {
      var val = metricFn(item);
      if (typeof val !== 'number' || isNaN(val)) return;
      if (!best || val > bestVal ||
        (val === bestVal && (item.score || 0) > (best.score || 0)) ||
        (val === bestVal && (item.score || 0) === (best.score || 0) && item.isNative === true && best.isNative !== true) ||
        (val === bestVal && (item.score || 0) === (best.score || 0) &&
          (typeof item.subnetNeighbors === 'number' ? item.subnetNeighbors : 999) <
          (typeof best.subnetNeighbors === 'number' ? best.subnetNeighbors : 999))) {
        best = item;
        bestVal = val;
      }
    });
    return best ? { item: best, val: Math.round(bestVal) } : null;
  }

  function recordLookup(info) {
    if (!info || !info.ip || info.isBogon || info.lookupStatus === 'limited') return;
    if (!['complete', 'partial'].includes(info.lookupStatus)) return;
    var list = readHistory();
    var existingNote = '';
    var existingShield = null;
    var filtered = list.filter(function (item) {
      if (item.ip === info.ip) {
        existingNote = item.note || '';
        existingShield = item.shield || null;
        return false;
      }
      return true;
    });
    filtered.unshift({
      ip: info.ip,
      score: typeof info.score === 'number' ? info.score : null,
      grade: info.grade === 'A+' ? 'S' : info.grade === 'F' ? 'D' : info.grade || '—',
      scoreTone: info.scoreTone || 'muted',
      usageType: info.usageType,
      ipTypeLabel: info.ipTypeLabel || '—',
      countryCode: info.countryCode || '',
      countryZh: info.countryZh || '',
      asnCode: info.asnCode || '—',
      isNative: info.ipOrigin ? info.ipOrigin.status === 'native' : null,
      subnetNeighbors: typeof info.subnetNeighbors === 'number' ? info.subnetNeighbors : null,
      sceneScores: extractSceneScores(info),
      shield: existingShield,
      note: existingNote,
      t: Date.now()
    });
    writeHistory(filtered.slice(0, MAX_ITEMS));
    renderHistoryPanel();
  }

  function renderHistoryPanel() {
    var panel = document.getElementById('ip-history-panel');
    if (!panel) return;
    var topEl = panel.querySelector('[data-ip-history-top]');
    var topCmpBtn = panel.querySelector('[data-ip-history-top-compare]');
    var listEl = panel.querySelector('[data-ip-history-list]');
    var cmpBtn = panel.querySelector('[data-ip-history-compare]');
    var clearBtn = panel.querySelector('[data-ip-history-clear]');
    if (!listEl) return;

    var list = readHistory();
    renderBoard(panel, list);
    panel.hidden = list.length === 0;
    if (!list.length) {
      listEl.textContent = '';
      if (topEl) topEl.textContent = '';
      return;
    }

    // 清理已不在列表中的选中状态
    var ipSet = {};
    list.forEach(function (item) { ipSet[item.ip] = true; });
    Object.keys(selectedIps).forEach(function (ip) { if (!ipSet[ip]) delete selectedIps[ip]; });

    // 本地已测节点场景选优 TOP 榜（≥ 2 条有评分记录时自动点亮）
    var scored = list.filter(function (item) { return typeof item.score === 'number'; });
    var topWinnerIps = {};
    if (topEl) {
      if (scored.length >= 2) {
        var overallBest = pickTopNode(scored, function (x) { return x.score; });
        var aiBest = pickTopNode(scored, function (x) {
          return x.sceneScores && typeof x.sceneScores.ai === 'number' ? x.sceneScores.ai : x.score;
        });
        var mediaBest = pickTopNode(scored, function (x) {
          var s = x.sceneScores || {};
          if (typeof s.streaming === 'number' && typeof s.social === 'number') return (s.streaming + s.social) / 2;
          if (typeof s.streaming === 'number') return s.streaming;
          if (typeof s.social === 'number') return s.social;
          return x.score;
        });

        var cards = [
          {
            key: 'overall',
            label: T('综合最干净', 'Best Overall'),
            pick: overallBest,
            metricLabel: overallBest ? (overallBest.val + ' · ' + overallBest.item.grade) : '—'
          },
          {
            key: 'ai',
            label: T('最适合 Claude / AI', 'Best for Claude / AI'),
            pick: aiBest,
            metricLabel: aiBest ? ('AI ' + aiBest.val) : '—'
          },
          {
            key: 'media',
            label: T('最适合流媒体 / 社媒', 'Best for Media / Social'),
            pick: mediaBest,
            metricLabel: mediaBest ? (T('适配 ', 'Fit ') + mediaBest.val) : '—'
          }
        ].filter(function (c) { return !!c.pick; });

        cards.forEach(function (c) { topWinnerIps[c.pick.item.ip] = true; });

        topEl.innerHTML = cards.map(function (c) {
          var it = c.pick.item;
          var subBits = [];
          if (it.note) subBits.push(it.note);
          if (it.countryCode) subBits.push(it.countryCode);
          if (it.isNative === true) subBits.push(T('原生', 'Native'));
          if (typeof it.subnetNeighbors === 'number') subBits.push(T(it.subnetNeighbors + ' 脏邻居', it.subnetNeighbors + ' hits'));
          return (
            '<a class="ip-top-card" href="' + lp('/?ip=' + encodeURIComponent(it.ip)) + '">' +
              '<div class="ip-top-card__head">' +
                '<span class="ip-top-card__cat">' + esc(c.label) + '</span>' +
                '<span class="ip-top-card__rank mono">#1</span>' +
              '</div>' +
              '<div class="ip-top-card__main">' +
                '<span class="ip-top-card__ip mono" data-mask-kind="ip">' + esc(it.ip) + '</span>' +
                '<span class="tag tag--ok mono">' + esc(c.metricLabel) + '</span>' +
              '</div>' +
              '<div class="ip-top-card__sub">' + esc(subBits.join(' · ') || it.ipTypeLabel) + '</div>' +
            '</a>'
          );
        }).join('');
        topEl.hidden = false;
        applyMask(topEl);
      } else {
        topEl.hidden = true;
        topEl.innerHTML = '';
      }
    }

    if (topCmpBtn) {
      if (scored.length >= 2) {
        var rankedIps = scored.slice().sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).slice(0, 6).map(function (x) { return x.ip; });
        topCmpBtn.hidden = false;
        topCmpBtn.setAttribute('data-top-ips', rankedIps.join(','));
        topCmpBtn.textContent = T('一键对比前 ' + rankedIps.length + ' 个', 'Compare top ' + rankedIps.length);
      } else {
        topCmpBtn.hidden = true;
      }
    }

    listEl.innerHTML = list.map(function (item) {
      var checked = selectedIps[item.ip] ? ' checked' : '';
      var tone = item.scoreTone === 'good' ? 'ok' : item.scoreTone === 'warn' ? 'warn' : item.scoreTone === 'bad' ? 'leak' : 'muted';
      var scoreStr = item.score !== null ? (item.score + ' · ' + item.grade) : '—';
      var topBadge = topWinnerIps[item.ip] && scored.length >= 2
        ? '<span class="ip-hist__crown mono">' + T('优选', 'TOP') + '</span>'
        : '';
      var shieldBadge = '';
      if (item.shield && item.shield.status === 'silent') {
        shieldBadge = '<span class="tag tag--ok mono">' + T('秒过', 'CF Pass') + (item.shield.ms ? ' ' + item.shield.ms + 'ms' : '') + '</span>';
      } else if (item.shield && item.shield.status === 'interactive') {
        shieldBadge = '<span class="tag tag--warn">' + T('需点选', 'CF Click') + '</span>';
      } else if (item.shield && item.shield.status === 'blocked') {
        shieldBadge = '<span class="tag tag--leak">' + T('被拦盾', 'CF Block') + '</span>';
      }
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
          topBadge +
          shieldBadge +
          '<span class="ip-hist__meta dim">' + esc(item.countryCode || item.countryZh || '—') + ' · ' + esc(item.asnCode) + ' · ' + esc(item.ipTypeLabel) + '</span>' +
          '<button type="button" class="ip-hist__note-btn" data-hist-edit-note="' + esc(item.ip) + '" title="' + T('点击编辑备注标签（如：美西家宽A）', 'Edit note tag') + '">' + noteHtml + '</button>' +
          '<a class="ip-hist__receipt" href="' + lp('/card?ip=' + encodeURIComponent(item.ip) + '&mask=1') + '" title="' + T('生成该节点的验货单', 'Open Audit Receipt') + '">' + T('验货单', 'Receipt') + '</a>' +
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
    var toggle = panel.querySelector('[data-board-mask]');
    if (toggle) toggle.addEventListener('click', function () {
      boardMasked = !boardMasked;
      renderBoard(panel, readHistory());
    });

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
      var topCmpBtn = e.target && e.target.closest ? e.target.closest('[data-ip-history-top-compare]') : null;
      if (topCmpBtn && !topCmpBtn.hidden) {
        var topIps = topCmpBtn.getAttribute('data-top-ips') || '';
        if (topIps) {
          window.location.href = lp('/compare?ips=' + encodeURIComponent(topIps));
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
    var probe = window.IpcxProbe;
    if (!probe || !probe.collectIce) return cb({ status: 'unsupported', ips: [] });
    probe.collectIce(['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'], 2500).then(function (result) {
      var ips = result.publics || [];
      var different = ips.filter(function (ip) { return probe.compareExit(ip, [exitIp]) === 'different'; });
      var matched = ips.filter(function (ip) { return probe.compareExit(ip, [exitIp]) === 'match'; });
      cb(different.length ? { status: 'leak', ips: different }
        : matched.length ? { status: 'match', ips: matched } : { status: 'unknown', ips: [] });
    });
  }

  /* ── 环境穿帮醒目提示：把体检面板里的不一致项提炼到评分区顶部。
     纯客户端信号（时区/语言/WebRTC/自动化标记），服务端不参与。 ── */
  var heroEnvState = { tzMismatch: false, langMismatch: false, webrtcLeak: null, checked: false };

  /* ── 复制 Markdown 报告：与服务端 src/lib/report-formats.ts 的 renderMarkdownReport 同步。
     纯前端从最近一次 judgeip:report 的 info 拼 Markdown，写进按钮的 data-copy，
     复用 app.js 的通用复制交互。重新查询/换 IP 时内容同步更新。 ── */
  var MD_SITE = 'https://judgeip.com';

  function mdIsEn() {
    return document.documentElement.lang === 'en' || /^\/en(\/|$)/.test(window.location.pathname);
  }

  function mdKnown(v) {
    return Boolean(v) && v !== '—' && v !== '未知' && v !== 'Unknown';
  }

  function mdFmtDelta(delta) {
    return delta > 0 ? '+' + delta : delta < 0 ? '−' + Math.abs(delta) : '0';
  }

  function mdOperator(info, en) {
    var isp = mdKnown(info.isp) ? info.isp : '';
    var asn = info.asnCode ? '(' + info.asnCode + ')' : '';
    return [isp, asn].filter(Boolean).join(' ') || (en ? 'Unknown' : '未知');
  }

  function mdLocation(info, en) {
    var parts = [];
    if (info.countryCode) parts.push((info.countryZh || info.countryCode) + ' (' + info.countryCode + ')');
    if (mdKnown(info.region)) parts.push(info.region);
    if (mdKnown(info.city)) parts.push(info.city);
    return parts.join(' · ') || (en ? 'Unknown' : '未知');
  }

  function mdNative(info, en) {
    if (info.ipOrigin !== undefined) {
      if (!info.ipOrigin) return en ? 'Unknown' : '未知';
      return (info.ipOrigin.status === 'native' ? (en ? 'Native' : '原生') : (en ? 'Broadcast' : '广播'))
        + ' · RIR ' + info.ipOrigin.rirCountry + ' / GeoIP ' + info.ipOrigin.geoCountry;
    }
    if (info.isNative === null || info.isNative === undefined) return en ? 'Unknown' : '未知';
    if (en) {
      return info.isNative
        ? 'Yes (registered ' + info.rirCountry + ', located ' + info.countryCode + ')'
        : 'No (registered ' + info.rirCountry + ', located ' + info.countryCode + ')';
    }
    return info.isNative
      ? '是（注册地 ' + info.rirCountry + '，定位 ' + info.countryCode + '）'
      : '否（注册地 ' + info.rirCountry + '，定位 ' + info.countryCode + '）';
  }

  function mdPorts(info, en) {
    if (info.openPorts && info.openPorts.length > 0) return info.openPorts.join(', ');
    if (info.version !== 4) return en ? 'IPv4 only' : '仅支持 IPv4';
    return info.portsKnown ? (en ? 'None in checked source' : '已查来源未见开放端口') : (en ? 'Unavailable' : '未取得');
  }

  function mdBlocklists(info, en) {
    if (info.version !== 4) return en ? 'IPv4 only' : '仅支持 IPv4';
    var sep = en ? ', ' : '、';
    if (info.dnsblListed && info.dnsblListed.length > 0) {
      return en ? 'Listed on ' + info.dnsblListed.join(sep) : '命中 ' + info.dnsblListed.join(sep);
    }
    var total = info.dnsblTotal || 0;
    var answered = (info.dnsblChecks || []).filter(function (c) { return c.status !== 'unknown'; }).length;
    if (answered === total) {
      return en ? 'Not listed on any of ' + total : total + ' 个均未列入';
    }
    return en ? answered + '/' + total + ' answered, none listed' : answered + '/' + total + ' 个有答复，均未列入';
  }

  function buildMarkdownReport(info) {
    var en = mdIsEn();
    var t = function (zh, enText) { return en ? enText : zh; };
    var prefix = en ? '/en' : '';
    var reportUrl = MD_SITE + prefix + '/ip/' + encodeURIComponent(info.ip);

    if (info.isBogon) {
      return [
        '### JudgeIP · `' + info.ip + '`',
        '',
        '- **' + t('类型', 'Type') + '**: ' + info.ipTypeLabel,
        '- **' + t('说明', 'Note') + '**: ' + (info.bogonReason || info.org || ''),
        '',
        '[' + t('完整报告', 'Full report') + '](' + reportUrl + ')'
      ].join('\n');
    }

    var lines = [];
    var scoreBit = info.score !== null && info.score !== undefined
      ? info.score + '/100 (' + info.grade + ')'
      : t('未出分', 'no score');
    lines.push('### JudgeIP · `' + info.ip + '` — ' + scoreBit);
    lines.push('');
    lines.push('| ' + t('项目', 'Item') + ' | ' + t('结果', 'Result') + ' |');
    lines.push('| --- | --- |');

    var typeParts = [info.ipTypeLabel];
    if (info.ispClass === 'dual') typeParts.push(t('双 ISP 住宅', 'Dual ISP residential'));
    if (info.ispClass === 'single') typeParts.push(t('单 ISP', 'Single ISP'));
    lines.push('| ' + t('网络类型', 'Network type') + ' | ' + typeParts.join(' · ') + ' |');
    lines.push('| ' + t('运营商', 'Operator') + ' | ' + mdOperator(info, en) + ' |');
    lines.push('| ' + t('位置', 'Location') + ' | ' + mdLocation(info, en) + ' |');
    if (mdKnown(info.timezone)) lines.push('| ' + t('时区', 'Time zone') + ' | ' + info.timezone + ' |');
    lines.push('| ' + t('原生 IP', 'Native IP') + ' | ' + mdNative(info, en) + ' |');
    lines.push('| ' + t('代理', 'Proxy') + ' | ' + info.proxyLabel + ' |');
    lines.push('| ' + t('威胁记录', 'Threats') + ' | ' + info.threatLabel + ' |');
    if (mdKnown(info.bgpPrefix)) lines.push('| ' + t('路由', 'Route') + ' | ' + info.bgpPrefix + ' · ' + info.rpkiLabel + ' |');
    lines.push('| ' + t('开放端口', 'Open ports') + ' | ' + mdPorts(info, en) + ' |');
    lines.push('| ' + t('黑名单', 'Blocklists') + ' | ' + mdBlocklists(info, en) + ' |');

    var changed = (info.factors || []).filter(function (f) { return f.delta !== 0; });
    if (changed.length > 0) {
      lines.push('');
      lines.push('**' + t('加减分', 'Adjustments') + '** (' + t('基础分', 'base') + ' ' + info.scoreBase + '):');
      for (var i = 0; i < changed.length; i++) {
        lines.push('- ' + changed[i].label + ' — ' + changed[i].status + ' (' + mdFmtDelta(changed[i].delta) + ')');
      }
    }

    lines.push('');
    lines.push('[' + t('完整报告', 'Full report') + '](' + reportUrl + ') · [' + t('评分规则', 'Scoring rules') + '](' + MD_SITE + prefix + '/scoring)');
    return lines.join('\n');
  }

  function updateCopyMarkdownButton(info) {
    var btn = document.getElementById('copy-markdown-report');
    if (!btn || !info) return;
    btn.setAttribute('data-copy', buildMarkdownReport(info));
  }

  var compactEnvSummary = {
    webrtc: null,
    tz: null,
    lang: null,
    egress: null
  };

  function updateEnvCompactPills() {
    var panel = document.getElementById('env-consistency');
    if (!panel) return;
    var pillsEl = panel.querySelector('[data-env-compact-pills]');
    if (!pillsEl) return;
    var parts = [];
    if (compactEnvSummary.webrtc) parts.push('<span class="tag tag--' + compactEnvSummary.webrtc.tone + '">' + esc(compactEnvSummary.webrtc.label) + '</span>');
    if (compactEnvSummary.tz) parts.push('<span class="tag tag--' + compactEnvSummary.tz.tone + '">' + esc(compactEnvSummary.tz.label) + '</span>');
    if (compactEnvSummary.lang) parts.push('<span class="tag tag--' + compactEnvSummary.lang.tone + '">' + esc(compactEnvSummary.lang.label) + '</span>');
    if (compactEnvSummary.egress) parts.push('<span class="tag tag--' + compactEnvSummary.egress.tone + '">' + esc(compactEnvSummary.egress.label) + '</span>');
    pillsEl.innerHTML = parts.length ? parts.join('') : '<span class="tag tag--muted">' + T('检测中…', 'Checking…') + '</span>';
  }

  function renderWebRtcResult(rtcRow, info, flags, res) {
    if (!rtcRow || !rtcRow.isConnected) return;
    rtcRow.dataset.status = res.status;
    if (res.status === 'leak') {
      rtcRow.innerHTML = '<span class="tag tag--leak">' + T('疑似泄露', 'Leak detected') + '</span> <span class="mono" data-mask-kind="text">' + esc((res.ips || []).join(', ')) + '</span>';
      compactEnvSummary.webrtc = { tone: 'leak', label: T('WebRTC 泄露', 'WebRTC leak') };
    } else if (res.status === 'match') {
      rtcRow.innerHTML = '<span class="tag tag--ok">' + T('与出口一致', 'Matches exit') + '</span> <span class="mono" data-mask-kind="ip">' + esc((res.ips || [])[0] || '') + '</span>';
      compactEnvSummary.webrtc = { tone: 'ok', label: T('WebRTC 正常', 'WebRTC OK') };
    } else if (res.status === 'hidden') {
      rtcRow.innerHTML = '<span class="tag tag--ok">' + T('未暴露公网 IP', 'No public IP exposed') + '</span>';
      compactEnvSummary.webrtc = { tone: 'ok', label: T('WebRTC 安全', 'WebRTC safe') };
    } else {
      rtcRow.innerHTML = '<span class="tag tag--muted">' + T('无法比较公网地址', 'No comparable public IP') + '</span>';
      compactEnvSummary.webrtc = { tone: 'muted', label: T('WebRTC 未知', 'WebRTC unknown') };
    }
    applyMask(rtcRow);
    heroEnvState.webrtcLeak = res.status === 'leak';
    updateEnvCompactPills();
    renderHeroEnvAlert(info, true);
    renderFixGuides(info, { tzMismatch: flags.tzMismatch, langMismatch: flags.langMismatch, webrtcLeak: res.status === 'leak' });
  }

  function detectAutomationFlags() {
    var flags = [];
    try {
      if (navigator.webdriver) flags.push('navigator.webdriver');
    } catch (e) {}
    try {
      var ua = navigator.userAgent || '';
      if (/HeadlessChrome/i.test(ua)) flags.push('HeadlessChrome UA');
    } catch (e) {}
    try {
      if (window.navigator && navigator.languages && navigator.languages.length === 0) flags.push('languages empty');
    } catch (e) {}
    return flags;
  }

  function renderHeroEnvAlert(info, isSelf) {
    var box = document.querySelector('[data-field="heroEnvAlert"]');
    if (!box) return;
    if (!isSelf || !info || info.isBogon) {
      box.hidden = true;
      return;
    }
    var items = [];
    var shortTags = [];
    if (heroEnvState.tzMismatch) {
      shortTags.push(T('时区不一致', 'Timezone'));
      items.push({
        cls: 'is-bad',
        text: T(
          '浏览器时区与出口 IP 跨区不一致（' + (info.timezone || '') + '），平台和风控一眼可辨',
          'Browser time zone mismatches the exit IP region (' + (info.timezone || '') + ') — trivially detectable by risk control'
        )
      });
    }
    if (heroEnvState.langMismatch) {
      shortTags.push(T('语言不符', 'Language'));
      items.push({
        cls: 'is-warn',
        text: T(
          '浏览器首选语言与 IP 归属地不符',
          'Browser preferred language does not match the IP location'
        )
      });
    }
    if (heroEnvState.webrtcLeak === true) {
      shortTags.push(T('WebRTC 泄露', 'WebRTC leak'));
      items.push({
        cls: 'is-bad',
        text: T(
          'WebRTC 暴露了代理之外的真实公网 IP',
          'WebRTC is leaking your real public IP past the proxy'
        )
      });
    }
    var automation = detectAutomationFlags();
    if (automation.length > 0) {
      shortTags.push(T('自动化标记', 'Automation'));
      items.push({
        cls: 'is-bad',
        text: T(
          '浏览器带自动化标记（' + automation.join('、') + '），风控系统会直接判为机器人',
          'Browser automation flags present (' + automation.join(', ') + ') — risk control reads this as a bot'
        )
      });
    }
    if (!items.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    var titleEl = box.querySelector('[data-env-alert-title]');
    if (titleEl) {
      var head = items.length >= 2
        ? T('检测到 ' + items.length + ' 处环境穿帮', items.length + ' environment exposures')
        : T('检测到环境穿帮', 'Environment exposure');
      titleEl.textContent = shortTags.length ? head + ' · ' + shortTags.join(' / ') : head;
    }
    var listEl = box.querySelector('[data-env-alert-list]');
    if (listEl) {
      listEl.innerHTML = items.map(function (it) {
        return '<li class="hero-env-alert__item ' + it.cls + '"><span class="hero-env-alert__dot"></span><span>' + esc(it.text) + '</span></li>';
      }).join('');
    }
  }

  var envRun = 0;
  function renderEnvCheck(info, isSelf, opts) {
    var run = ++envRun;
    var panel = document.getElementById('env-consistency');
    if (!panel) return;
    if (!isSelf || !info || info.isBogon) {
      panel.hidden = true;
      heroEnvState.tzMismatch = false;
      heroEnvState.langMismatch = false;
      heroEnvState.webrtcLeak = null;
      var staleAlert = document.querySelector('[data-field="heroEnvAlert"]');
      if (staleAlert) staleAlert.hidden = true;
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
    compactEnvSummary.webrtc = null;
    compactEnvSummary.egress = null;
    if (tzRow) {
      if (!ipTz || !browserTz) {
        tzRow.innerHTML = '<span class="tag tag--muted">' + T('无法比对', 'Unavailable') + '</span> <span class="mono dim">' + esc(browserTz || '—') + '</span>';
        compactEnvSummary.tz = null;
      } else if (browserTz === ipTz) {
        tzRow.innerHTML = '<span class="tag tag--ok">' + T('一致', 'Match') + '</span> <span class="mono">' + esc(browserTz) + '</span>';
        compactEnvSummary.tz = { tone: 'ok', label: T('时区一致', 'TZ match') };
      } else if (tzRegion(browserTz) === tzRegion(ipTz)) {
        tzRow.innerHTML = '<span class="tag tag--warn">' + T('同大区不同城', 'Same region') + '</span> <span class="mono">' + esc(browserTz) + ' ≠ ' + esc(ipTz) + '</span>';
        compactEnvSummary.tz = { tone: 'warn', label: T('时区偏移', 'TZ offset') };
      } else {
        tzMismatch = true;
        tzRow.innerHTML = '<span class="tag tag--leak">' + T('跨区不一致', 'Mismatch') + '</span> <span class="mono">' + esc(browserTz) + ' ≠ ' + esc(ipTz) + '</span>';
        compactEnvSummary.tz = { tone: 'leak', label: T('时区跨区', 'TZ mismatch') };
      }
    }
    heroEnvState.tzMismatch = tzMismatch;

    var browserLang = navigator.language || '';
    var langRow = panel.querySelector('[data-env-lang]');
    var langMismatch = false;
    if (langRow) {
      var match = langMatchesCountry(browserLang, info.countryCode);
      if (match === true) {
        langRow.innerHTML = '<span class="tag tag--ok">' + T('匹配', 'Match') + '</span> <span class="mono">' + esc(browserLang) + ' · ' + esc(info.countryCode) + '</span>';
        compactEnvSummary.lang = { tone: 'ok', label: T('语言匹配', 'Locale OK') };
      } else if (match === false) {
        langMismatch = true;
        langRow.innerHTML = '<span class="tag tag--warn">' + T('地区不符', 'Mismatch') + '</span> <span class="mono">' + esc(browserLang) + ' ≠ ' + esc(info.countryCode) + '</span>';
        compactEnvSummary.lang = { tone: 'warn', label: T('语言不符', 'Locale mismatch') };
      } else {
        langRow.innerHTML = '<span class="tag tag--muted">' + T('中性', 'Neutral') + '</span> <span class="mono">' + esc(browserLang || '—') + '</span>';
        compactEnvSummary.lang = null;
      }
    }
    updateEnvCompactPills();

    heroEnvState.langMismatch = langMismatch;
    renderHeroEnvAlert(info, isSelf);
    panel.dataset.browserTz = browserTz;
    panel.dataset.canCompareTz = String(!!(browserTz && ipTz));
    panel.dataset.canCompareLang = String(match != null);
    panel.dataset.tzMismatch = String(tzMismatch || !!(browserTz && ipTz && browserTz !== ipTz));
    panel.dataset.langMismatch = String(langMismatch);
    var envFlags = { tzMismatch: tzMismatch, langMismatch: langMismatch };
    var rtcRow = panel.querySelector('[data-env-webrtc]');
    if (rtcRow) {
      rtcRow.dataset.status = 'pending';
      if (cachedEnv && Date.now() - cachedEnv.savedAt < 60000 && ['match', 'leak'].includes(cachedEnv.webrtc?.status)) {
        renderWebRtcResult(rtcRow, info, envFlags, cachedEnv.webrtc);
      } else {
        rtcRow.innerHTML = '<span class="geo__note">' + T('STUN 探测中…', 'Probing STUN…') + '</span>';
        runWebRtcQuickCheck(info.ip, function (res) {
          if (run !== envRun || !rtcRow.isConnected) return;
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
        compactEnvSummary.egress = null;
      } else if (unsupportedCount > 0) {
        sumEl.innerHTML = '<span class="tag tag--leak">' + T('存在 AI 受限地区出口（' + unsupportedCount + ' 项）', 'AI-restricted exit detected (' + unsupportedCount + ')') + '</span>';
        compactEnvSummary.egress = { tone: 'leak', label: T('AI 出口受限', 'AI exit blocked') };
      } else if (mixedCount > 0) {
        sumEl.innerHTML = '<span class="tag tag--warn">' + T('检测到同服务多出口混流（Mixed），易触发会话风控', 'Mixed exits within same service — may trigger session checks') + '</span>';
        compactEnvSummary.egress = { tone: 'warn', label: T('同服务混流', 'Mixed exits') };
      } else if (routedCount > 0) {
        sumEl.innerHTML = '<span class="tag tag--info">' + T('已启用分流（Routed · 信息提示，不扣分）', 'Split-routed cleanly (informational, no penalty)') + '</span>';
        compactEnvSummary.egress = { tone: 'info', label: T('已分流', 'Split-routed') };
      } else {
        sumEl.innerHTML = '<span class="tag tag--ok">' + T('各站出口与当前 IP 一致', 'All reachable sites share this exit') + '</span>';
        compactEnvSummary.egress = { tone: 'ok', label: T('全站同出口', 'Single exit') };
      }
    }
    updateEnvCompactPills();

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
    currentIp = detail.info.ip;
    if (!detail.restored && !detail.info.isBogon && ['complete', 'partial'].includes(detail.info.lookupStatus)) {
      recordLookup(detail.info);
    } else renderHistoryPanel();
    updateCopyMarkdownButton(detail.info);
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
    heroEnvState.tzMismatch = false;
    heroEnvState.langMismatch = false;
    heroEnvState.webrtcLeak = null;
    var alertBox = document.querySelector('[data-field="heroEnvAlert"]');
    if (alertBox) alertBox.hidden = true;
  };
  window.addEventListener('judgeip:manual-refresh', onManualRefresh);

  var onShieldResult = function (ev) {
    var d = ev && ev.detail;
    if (!d || !d.ip || !d.status) return;
    var list = readHistory();
    var touched = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].ip === d.ip) {
        list[i].shield = { status: d.status, ms: typeof d.ms === 'number' ? d.ms : null };
        touched = true;
        break;
      }
    }
    if (touched) {
      writeHistory(list);
      renderHistoryPanel();
    }
  };
  window.addEventListener('judgeip:shield-result', onShieldResult);

  var onMaskChange = function (event) {
    boardMasked = !!event.detail.masked;
    renderHistoryPanel();
    applyMask(document.getElementById('ip-history-panel'));
    applyMask(document.getElementById('env-consistency'));
  };
  window.addEventListener('judgeip:mask-change', onMaskChange);

  var onAlertMoreClick = function (e) {
    var link = e.target && e.target.closest ? e.target.closest('[data-env-alert-more]') : null;
    if (!link) return;
    var fold = document.querySelector('#env-consistency .env-fold');
    if (fold) fold.open = true;
  };
  document.addEventListener('click', onAlertMoreClick);

  var onBeforeSwap = function () {
    if (egressAbortCtrl) {
      try { egressAbortCtrl.abort(); } catch (e) {}
      egressAbortCtrl = null;
    }
    document.removeEventListener('click', onAlertMoreClick);
    window.removeEventListener('judgeip:report', onReport);
    window.removeEventListener('judgeip:manual-refresh', onManualRefresh);
    window.removeEventListener('judgeip:mask-change', onMaskChange);
    window.removeEventListener('judgeip:shield-result', onShieldResult);
    document.removeEventListener('judgeip:before-swap', onBeforeSwap);
  };
  document.addEventListener('judgeip:before-swap', onBeforeSwap);

  /* 若 ip-search.js 在本脚本执行前已同步恢复了结果，立即补刷体检与修复建议（命中缓存时不重跑探测） */
  if (window.__judgeipLastReport && window.__judgeipLastReport.info &&
      window.__judgeipLastReport.url === (window.location.pathname + window.location.search)) {
    currentIp = window.__judgeipLastReport.info.ip;
    renderHistoryPanel();
    updateCopyMarkdownButton(window.__judgeipLastReport.info);
    renderEnvCheck(window.__judgeipLastReport.info, !!window.__judgeipLastReport.isSelf, {
      fresh: !!window.__judgeipLastReport.fresh
    });
  }
})();
