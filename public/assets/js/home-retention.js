/* JudgeIP — 首页/结果页：本地查询历史 + 备注标签 + 多节点对比 + 环境一致性体检 + 异常修复建议。
   全部数据仅存于本机 localStorage（不上传服务端），监听 judgeip:report 事件实时更新。 */
(function () {
  'use strict';

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };
  var lp = function (p) { return window.I18N ? window.I18N.path(p) : p; };
  var STORE_KEY = 'judgeip_ip_history_v1';
  var MAX_ITEMS = 12;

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
          '<a class="ip-hist__ip mono" href="' + lp('/?ip=' + encodeURIComponent(item.ip)) + '">' + esc(item.ip) + '</a>' +
          '<span class="tag tag--' + tone + '">' + esc(scoreStr) + '</span>' +
          '<span class="ip-hist__meta dim">' + esc(item.countryCode || item.countryZh || '—') + ' · ' + esc(item.asnCode) + ' · ' + esc(item.ipTypeLabel) + '</span>' +
          '<button type="button" class="ip-hist__note-btn" data-hist-edit-note="' + esc(item.ip) + '" title="' + T('点击编辑备注标签（如：美西家宽A）', 'Edit note tag') + '">' + noteHtml + '</button>' +
          '<span class="ip-hist__time mono dim">' + fmtTime(item.t) + '</span>' +
        '</div>'
      );
    }).join('');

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
        var next = window.prompt(T('为 ' + ip + ' 设置备注标签（如：美西家宽A，留空清除）：', 'Set a note tag for ' + ip + ' (leave blank to clear):'), cur);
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

  function renderEnvCheck(info, isSelf) {
    var panel = document.getElementById('env-consistency');
    if (!panel) return;
    if (!isSelf || !info || info.isBogon) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;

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

    var rtcRow = panel.querySelector('[data-env-webrtc]');
    if (rtcRow) {
      rtcRow.innerHTML = '<span class="geo__note">' + T('STUN 探测中…', 'Probing STUN…') + '</span>';
      runWebRtcQuickCheck(info.ip, function (res) {
        if (!rtcRow.isConnected) return;
        if (res.status === 'leak') {
          rtcRow.innerHTML = '<span class="tag tag--leak">' + T('疑似泄露', 'Leak detected') + '</span> <span class="mono">' + esc(res.ips.join(', ')) + '</span>';
        } else if (res.status === 'match') {
          rtcRow.innerHTML = '<span class="tag tag--ok">' + T('与出口一致', 'Matches exit') + '</span> <span class="mono">' + esc(res.ips[0]) + '</span>';
        } else if (res.status === 'hidden') {
          rtcRow.innerHTML = '<span class="tag tag--ok">' + T('未暴露公网 IP', 'No public IP exposed') + '</span>';
        } else {
          rtcRow.innerHTML = '<span class="tag tag--muted">' + T('已禁用 / 不支持', 'Disabled / N/A') + '</span>';
        }
        renderFixGuides(info, { tzMismatch: tzMismatch, langMismatch: langMismatch, webrtcLeak: res.status === 'leak' });
      });
    }

    renderFixGuides(info, { tzMismatch: tzMismatch, langMismatch: langMismatch, webrtcLeak: false });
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
    recordLookup(detail.info);
    renderEnvCheck(detail.info, !!detail.isSelf);
  };
  window.addEventListener('judgeip:report', onReport);

  var onBeforeSwap = function () {
    window.removeEventListener('judgeip:report', onReport);
    document.removeEventListener('judgeip:before-swap', onBeforeSwap);
  };
  document.addEventListener('judgeip:before-swap', onBeforeSwap);

  /* 若 ip-search.js 在本脚本执行前已通过浏览器后退同步恢复了结果，立即补刷历史、体检与修复建议 */
  if (window.__judgeipLastReport && window.__judgeipLastReport.info &&
      window.__judgeipLastReport.url === (window.location.pathname + window.location.search)) {
    renderEnvCheck(window.__judgeipLastReport.info, !!window.__judgeipLastReport.isSelf);
  }
})();
