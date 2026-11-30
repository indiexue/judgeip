/* JudgeIP — 全球多点 MTR / 路由追踪（浏览器直连 Globalping API，零后端成本，CSP 安全）。
   支持多地区探针勾选、ICMP/TCP/UDP 切换、逐跳 IP/rDNS/ASN/运营商线路标记、丢包与 RTT 条形图、
   隐私安全的 #host= 片段分享与纯文本路由报告复制。 */
(function () {
  'use strict';

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };
  var SVG_NS = 'http://www.w3.org/2000/svg';

  /* 常见回国精品骨干与国际 Tier-1 / 边缘网络 ASN 识别表 */
  var CARRIER_MAP = {
    4809:  { zh: '电信 CN2',       en: 'CT CN2',       tier: 'premium' },
    9929:  { zh: '联通 9929',      en: 'CUII 9929',    tier: 'premium' },
    58807: { zh: '移动 CMIN2',     en: 'CMIN2',        tier: 'premium' },
    4134:  { zh: '电信 163',       en: 'CT 163',       tier: 'std' },
    4837:  { zh: '联通 169',       en: 'CU 169',       tier: 'std' },
    58453: { zh: '移动 CMI',       en: 'CMI',          tier: 'std' },
    9808:  { zh: '中国移动',       en: 'China Mobile', tier: 'std' },
    4538:  { zh: '教育网 CERNET',  en: 'CERNET',       tier: 'std' },
    7497:  { zh: '科技网 CSTNET',  en: 'CSTNET',       tier: 'std' },
    1299:  { zh: 'Arelion/Telia',  en: 'Arelion',      tier: 'tier1' },
    2914:  { zh: 'NTT',            en: 'NTT',          tier: 'tier1' },
    174:   { zh: 'Cogent',         en: 'Cogent',       tier: 'tier1' },
    3257:  { zh: 'GTT',            en: 'GTT',          tier: 'tier1' },
    3356:  { zh: 'Lumen',          en: 'Lumen',        tier: 'tier1' },
    3491:  { zh: 'PCCW',           en: 'PCCW',         tier: 'tier1' },
    6939:  { zh: 'HE.net',         en: 'HE.net',       tier: 'tier1' },
    6453:  { zh: 'TATA',           en: 'TATA',         tier: 'tier1' },
    6762:  { zh: 'Sparkle',        en: 'Sparkle',      tier: 'tier1' },
    7018:  { zh: 'AT&T',           en: 'AT&T',         tier: 'tier1' },
    13335: { zh: 'Cloudflare',     en: 'Cloudflare',   tier: 'tier1' },
    15169: { zh: 'Google',         en: 'Google',       tier: 'tier1' },
    16509: { zh: 'AWS',            en: 'AWS',          tier: 'tier1' },
    8075:  { zh: 'Microsoft',      en: 'Microsoft',    tier: 'tier1' },
    24940: { zh: 'Hetzner',        en: 'Hetzner',      tier: 'tier1' },
    16276: { zh: 'OVHcloud',       en: 'OVHcloud',     tier: 'tier1' },
    45102: { zh: '阿里云国际',     en: 'Alibaba Cloud', tier: 'tier1' },
    132203:{ zh: '腾讯云国际',     en: 'Tencent Cloud', tier: 'tier1' }
  };

  function isPrivateOrSpecialIPv4(ip) {
    var parts = ip.split('.').map(Number);
    if (parts.length !== 4) return false;
    var a = parts[0], b = parts[1];
    return a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224;
  }

  function isIPv4(text) {
    var parts = String(text || '').split('.');
    if (parts.length !== 4) return false;
    for (var i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i]) || Number(parts[i]) > 255) return false;
      if (parts[i].length > 1 && parts[i].charAt(0) === '0') return false;
    }
    return true;
  }

  function isIPv6(text) {
    var s = String(text || '');
    if (s.indexOf(':') === -1 || !/^[0-9a-f:.]+$/i.test(s)) return false;
    var tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (tail) {
      if (!isIPv4(tail[1])) return false;
      s = s.slice(0, s.length - tail[1].length) + '0:0';
    }
    var halves = s.split('::');
    if (halves.length > 2) return false;
    var head = halves[0] ? halves[0].split(':') : [];
    var rest = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
    var groups = head.concat(rest);
    for (var i = 0; i < groups.length; i++) {
      if (!/^[0-9a-f]{1,4}$/i.test(groups[i])) return false;
    }
    return halves.length === 1 ? groups.length === 8 : groups.length <= 7;
  }

  function isPrivateIPv6(ip) {
    var low = String(ip || '').toLowerCase();
    return low === '::' || low === '::1' ||
      /^f[cd][0-9a-f]{2}:/.test(low) ||
      /^fe[89ab][0-9a-f]:/.test(low);
  }

  function isPublicIp(ip) {
    if (!ip) return false;
    if (isIPv4(ip)) return !isPrivateOrSpecialIPv4(ip);
    if (isIPv6(ip)) return !isPrivateIPv6(ip);
    return false;
  }

  /* 根据单跳的 ASN、IP 前缀与 rDNS 识别骨干线路特征 */
  function detectHopCarrier(hop) {
    var ip = (hop && hop.resolvedAddress) || '';
    var host = String((hop && hop.resolvedHostname) || '').toLowerCase();
    var asns = (hop && Array.isArray(hop.asn)) ? hop.asn : [];

    if (/^59\.43\./.test(ip)) {
      return { key: 'cn2-gia', label: T('电信 CN2 GIA', 'CT CN2 GIA'), tier: 'premium' };
    }
    if (asns.indexOf(58807) !== -1) {
      return { key: 'as58807', label: T('移动 CMIN2', 'CMIN2'), tier: 'premium' };
    }
    if (/^202\.97\./.test(ip)) {
      return { key: 'ct-163', label: T('电信 163', 'CT 163'), tier: 'std' };
    }
    if (/^219\.158\./.test(ip)) {
      return { key: 'cu-169', label: T('联通 169', 'CU 169'), tier: 'std' };
    }
    if (/^223\.120\./.test(ip) || /^221\.183\./.test(ip)) {
      return { key: 'cmi', label: T('移动 CMI', 'CMI'), tier: 'std' };
    }

    for (var i = 0; i < asns.length; i++) {
      var asn = Number(asns[i]);
      var hit = CARRIER_MAP[asn];
      if (hit) {
        return { key: 'as' + asn, label: T(hit.zh, hit.en), tier: hit.tier };
      }
    }

    if (host.indexOf('arelion') !== -1 || host.indexOf('telia') !== -1) {
      return { key: 'as1299', label: 'Arelion', tier: 'tier1' };
    }
    if (host.indexOf('ntt.net') !== -1) {
      return { key: 'as2914', label: 'NTT', tier: 'tier1' };
    }
    if (host.indexOf('cogentco') !== -1) {
      return { key: 'as174', label: 'Cogent', tier: 'tier1' };
    }
    if (host.indexOf('pccwbtn') !== -1) {
      return { key: 'as3491', label: 'PCCW', tier: 'tier1' };
    }
    return null;
  }

  /* 汇总多跳的骨干线路标签（去重，优先展示国内精品/骨干再展示国际 Tier-1） */
  function collectCarriers(hops) {
    var seen = {};
    var list = [];
    (hops || []).forEach(function (hop) {
      var c = detectHopCarrier(hop);
      if (c && !seen[c.key]) {
        seen[c.key] = true;
        list.push(c);
      }
    });
    var order = { premium: 1, std: 2, tier1: 3 };
    list.sort(function (a, b) { return (order[a.tier] || 9) - (order[b.tier] || 9); });
    return list;
  }

  function normalizeTarget(raw) {
    var s = String(raw || '').trim();
    if (!s) return { ok: false, message: T('请输入要追踪的 IP 地址或域名。', 'Enter an IP address or domain to trace.') };

    /* 允许粘贴整条 URL：提取其中的主机部分 */
    if (/^[a-z][a-z0-9+.\-]*:\/\//i.test(s) || s.indexOf('/') !== -1) {
      try {
        var parsed = new URL(/^[a-z][a-z0-9+.\-]*:\/\//i.test(s) ? s : 'https://' + s);
        s = parsed.hostname || '';
      } catch (e) {
        return { ok: false, message: T('无法解析输入的主机名，请直接输入 IP 或域名。', 'Could not parse hostname; enter an IP or domain directly.') };
      }
    }

    s = s.replace(/\.$/, '').trim();
    var bracketedV6 = /^\[([0-9a-f:.]+)\](?::\d+)?$/i.exec(s);
    if (bracketedV6) {
      s = bracketedV6[1];
    } else if (/:\d+$/.test(s) && s.indexOf(':') === s.lastIndexOf(':')) {
      s = s.replace(/:\d+$/, '');
    }

    if (isIPv4(s)) {
      if (isPrivateOrSpecialIPv4(s)) {
        return { ok: false, message: T('私网或保留地址无法从公网探针追踪。', 'Private or reserved IPv4 addresses cannot be traced from public probes.') };
      }
      return { ok: true, value: s, kind: 'ipv4' };
    }

    if (isIPv6(s)) {
      if (isPrivateIPv6(s)) {
        return { ok: false, message: T('本地或私网 IPv6 地址无法从公网探针追踪。', 'Local or private IPv6 addresses cannot be traced from public probes.') };
      }
      return { ok: true, value: s.toLowerCase(), kind: 'ipv6' };
    }

    var host = s.toLowerCase();
    if (host.length > 253 || host.indexOf('.') === -1) {
      return { ok: false, message: T('请输入合法的公网 IP 或完整域名（如 cloudflare.com）。', 'Enter a valid public IP or domain name (e.g. cloudflare.com).') };
    }
    var labels = host.split('.');
    for (var i = 0; i < labels.length; i++) {
      var lb = labels[i];
      if (!lb || lb.length > 63 || !/^[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?$/.test(lb)) {
        return { ok: false, message: T('域名格式不合法，请检查拼写。', 'Invalid domain format; check spelling.') };
      }
    }
    if (/^\d+$/.test(labels[labels.length - 1])) {
      return { ok: false, message: T('顶级域名不能为纯数字。', 'Top-level domain cannot be numeric.') };
    }
    return { ok: true, value: host, kind: 'host' };
  }

  function formatReport(target, protocol, entries) {
    var lines = [
      'JudgeIP Global MTR Report',
      'Target: ' + target + ' (' + protocol + ')',
      ''
    ];
    (entries || []).forEach(function (item) {
      var probe = item.probe || {};
      var res = item.result || {};
      var loc = [probe.city, probe.country].filter(Boolean).join(', ');
      var net = probe.network ? ' · ' + probe.network : '';
      var asn = probe.asn ? ' (AS' + probe.asn + ')' : '';
      lines.push('=== ' + (item.label || loc || 'Probe') + ' [' + loc + net + asn + '] ===');
      var hops = Array.isArray(res.hops) ? res.hops : [];
      if (!hops.length) {
        lines.push('  (no hops returned)');
      } else {
        hops.forEach(function (hop, idx) {
          var st = hop.stats || {};
          var addr = hop.resolvedAddress || '*';
          var rdns = hop.resolvedHostname && hop.resolvedHostname !== addr ? ' (' + hop.resolvedHostname + ')' : '';
          var hopAsn = hop.asn && hop.asn.length ? ' AS' + hop.asn[0] : '';
          var carrier = detectHopCarrier(hop);
          var cTag = carrier ? ' [' + carrier.label + ']' : '';
          var loss = typeof st.loss === 'number' ? st.loss.toFixed(0) + '%' : '-';
          var avg = typeof st.avg === 'number' && st.rcv > 0 ? st.avg.toFixed(1) + 'ms' : '*';
          lines.push('  ' + String(idx + 1).padStart(2, ' ') + '. ' + addr + rdns + hopAsn + cTag + '  loss=' + loss + '  avg=' + avg);
        });
      }
      lines.push('');
    });
    return lines.join('\n').trim();
  }

  /* 暴露纯函数便于单元测试直接校验 */
  window.JudgeMtr = {
    normalizeTarget: normalizeTarget,
    detectHopCarrier: detectHopCarrier,
    collectCarriers: collectCarriers,
    formatReport: formatReport,
    isPublicIp: isPublicIp
  };

  var root = document.getElementById('mtr');
  if (!root || !window.IpcxProbe) return;

  var P = window.IpcxProbe;
  var el = P.el;

  var API = root.getAttribute('data-api') || 'https://api.globalping.io/v1/measurements';
  var PACKETS = parseInt(root.getAttribute('data-packets') || '3', 10) || 3;
  var PORT = parseInt(root.getAttribute('data-port') || '443', 10) || 443;
  var POLL_MS = parseInt(root.getAttribute('data-poll-ms') || '1200', 10) || 1200;
  var POLL_MAX = parseInt(root.getAttribute('data-poll-max') || '35', 10) || 35;
  var CREATE_TIMEOUT = 10000;
  var POLL_TIMEOUT = 8000;
  var POLL_FAIL_MAX = 4;

  var form = root.querySelector('[data-mtr-form]');
  var input = root.querySelector('[data-mtr-input]');
  var protoSelect = root.querySelector('[data-mtr-proto]');
  var runBtn = root.querySelector('[data-mtr-run]');
  var probeChecks = Array.prototype.slice.call(root.querySelectorAll('[data-mtr-probes] input[type="checkbox"]'));
  var presetBtns = Array.prototype.slice.call(root.querySelectorAll('[data-mtr-preset]'));
  var errorBox = root.querySelector('[data-mtr-error]');
  var errorText = root.querySelector('[data-mtr-error-text]');
  var progress = root.querySelector('[data-mtr-progress]');
  var verdict = root.querySelector('[data-mtr-verdict]');
  var verdictTitle = root.querySelector('[data-mtr-verdict-title]');
  var verdictNote = root.querySelector('[data-mtr-verdict-note]');
  var targetCell = root.querySelector('[data-mtr-target]');
  var modeCell = root.querySelector('[data-mtr-mode]');
  var carriersCell = root.querySelector('[data-mtr-carriers]');
  var statusCell = root.querySelector('[data-mtr-status]');
  var resultsSection = root.querySelector('[data-mtr-results-section]');
  var cardsBox = root.querySelector('[data-mtr-cards]');
  var copyBtn = root.querySelector('[data-mtr-copy]');

  if (!form || !input || !runBtn) return;

  var running = false;
  var token = 0;
  var lastReportText = '';

  var PRESETS = {
    'default': ['hk', 'jp', 'sg', 'us-west', 'de'],
    'asia': ['hk', 'jp', 'sg', 'tw', 'kr', 'cn'],
    'all': probeChecks.map(function (c) { return c.value; })
  };

  function isNum(v) { return typeof v === 'number' && !isNaN(v); }
  function localePrefix() { return window.I18N && window.I18N.lang === 'en' ? '/en' : ''; }

  function fill(node, children) {
    if (!node) return;
    node.textContent = '';
    for (var i = 0; i < children.length; i++) {
      if (children[i]) node.appendChild(children[i]);
    }
  }

  function dim(text) { return el('span', 'dim', text); }

  function showError(msg) {
    if (!errorBox || !errorText) return;
    errorText.textContent = msg || '';
    errorBox.hidden = !msg;
  }

  function setProgress(msg) {
    if (progress) progress.textContent = msg;
  }

  function selectedProbes() {
    var out = [];
    probeChecks.forEach(function (box) {
      if (!box.checked) return;
      try {
        var filter = JSON.parse(box.getAttribute('data-filter') || '{}');
        out.push({
          id: box.value,
          label: box.getAttribute('data-label') || box.value,
          filter: filter
        });
      } catch (e) { /* skip invalid */ }
    });
    return out;
  }

  function updateProbeHint() {
    if (running) return;
    var count = selectedProbes().length;
    setProgress(T(
      '已选 ' + count + ' 个地区。每个探针独立发起 MTR（每跳 ' + PACKETS + ' 个探测包），一般 8–18 秒返回完整路径。由浏览器直连 Globalping，每选 1 个探针消耗 1 次匿名额度（按访客 IP 每小时约 250 次）。',
      count + ' region(s) selected. Each probe runs MTR independently (' + PACKETS + ' packets/hop) and typically completes in 8–18 seconds via Globalping (~250 anonymous probe-runs/hour per visitor IP).'
    ));
  }

  function setRunning(busy) {
    running = busy;
    runBtn.disabled = busy;
    runBtn.textContent = busy ? T('追踪中…', 'Tracing…') : T('开始追踪', 'Trace');
    if (protoSelect) protoSelect.disabled = busy;
    probeChecks.forEach(function (c) { c.disabled = busy; });
    presetBtns.forEach(function (b) { b.disabled = busy; });
  }

  function rememberTarget(host) {
    try {
      var hash = host ? '#host=' + encodeURIComponent(host) : '';
      var next = location.pathname + hash;
      if (window.history && history.replaceState) {
        history.replaceState(null, '', next);
      }
    } catch (e) { /* ignore */ }
  }

  function parseJson(text) {
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  function seconds(ms) {
    return (Math.max(100, ms) / 1000).toFixed(1) + ' s';
  }

  function rttTone(ms) {
    if (!isNum(ms)) return 'good';
    if (ms < 100) return 'good';
    if (ms < 200) return 'ok';
    if (ms < 350) return 'slow';
    return 'bad';
  }

  function makeBarSvg(ms, maxRtt) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'mtrbar');
    svg.setAttribute('viewBox', '0 0 68 7');
    svg.setAttribute('aria-hidden', 'true');

    var track = document.createElementNS(SVG_NS, 'rect');
    track.setAttribute('class', 'mtrbar__track');
    track.setAttribute('x', '0');
    track.setAttribute('y', '0');
    track.setAttribute('width', '68');
    track.setAttribute('height', '7');
    track.setAttribute('rx', '3.5');
    svg.appendChild(track);

    if (isNum(ms) && ms >= 0) {
      var scale = Math.max(maxRtt || 200, 50);
      var w = Math.max(4, Math.min(68, Math.round((ms / scale) * 68)));
      var fillRect = document.createElementNS(SVG_NS, 'rect');
      fillRect.setAttribute('class', 'mtrbar__fill--' + rttTone(ms));
      fillRect.setAttribute('x', '0');
      fillRect.setAttribute('y', '0');
      fillRect.setAttribute('width', String(w));
      fillRect.setAttribute('height', '7');
      fillRect.setAttribute('rx', '3.5');
      svg.appendChild(fillRect);
    }
    return svg;
  }

  function rawLink(id) {
    var a = el('a', 'mono', T('原始测量', 'Raw JSON'));
    a.href = API + '/' + encodeURIComponent(id);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }

  function matchProbeLabel(probe, selected) {
    if (!probe) return '';
    for (var i = 0; i < selected.length; i++) {
      var f = selected[i].filter;
      if (f.country && f.country === probe.country) {
        if (!f.city || String(probe.city || '').toLowerCase() === f.city.toLowerCase()) {
          return selected[i].label;
        }
      }
    }
    var flag = probe.country ? P.flag(probe.country) : '';
    var city = probe.city || (probe.country ? P.countryName(probe.country) : T('未知地区', 'Unknown'));
    return (flag ? flag + ' ' : '') + city;
  }

  function renderCard(item, selected, targetValue) {
    var probe = item.probe || {};
    var res = item.result || {};
    var hops = Array.isArray(res.hops) ? res.hops : [];
    var label = matchProbeLabel(probe, selected);
    var carriers = collectCarriers(hops);

    var card = el('article', 'mtrcard');
    var head = el('div', 'mtrcard__head');
    var who = el('div', 'mtrcard__who');

    var title = el('div', 'mtrcard__title');
    title.appendChild(el('span', '', label));
    if (res.status === 'in-progress') {
      title.appendChild(el('span', 'tag tag--muted', T('追踪中…', 'Tracing…')));
    } else if (res.status === 'failed') {
      title.appendChild(el('span', 'tag tag--warn', T('失败', 'Failed')));
    } else if (hops.length) {
      var lastHop = hops[hops.length - 1];
      var lastStats = lastHop && lastHop.stats;
      var lastAvg = lastStats && lastStats.rcv > 0 && isNum(lastStats.avg) ? lastStats.avg : null;
      title.appendChild(el('span', 'tag tag--ok mono', hops.length + T(' 跳', ' hops') + (lastAvg !== null ? ' · ' + lastAvg.toFixed(1) + ' ms' : '')));
    }
    who.appendChild(title);

    var subParts = [];
    if (probe.city || probe.country) subParts.push([probe.city, probe.country].filter(Boolean).join(', '));
    if (probe.network) subParts.push(probe.network);
    if (probe.asn) subParts.push('AS' + probe.asn);
    if (res.resolvedAddress && res.resolvedAddress !== targetValue) {
      subParts.push(T('解析到 ', 'Resolved ') + res.resolvedAddress);
    }
    if (subParts.length) who.appendChild(el('div', 'mtrcard__sub mono', subParts.join(' · ')));
    head.appendChild(who);

    if (carriers.length) {
      var meta = el('div', 'mtrcard__meta');
      carriers.slice(0, 4).forEach(function (c) {
        meta.appendChild(el('span', 'mtrtag mtrtag--' + c.tier, c.label));
      });
      head.appendChild(meta);
    }
    card.appendChild(head);

    if (res.status === 'in-progress' && !hops.length) {
      card.appendChild(el('div', 'mtrcard__empty', T('探针已接收任务，正在逐跳探测中…', 'Probe accepted the job and is tracing hops…')));
      return card;
    }

    if (!hops.length) {
      var errMsg = (res.rawOutput && String(res.rawOutput).trim().slice(0, 180)) || T('探针未返回路由跳点数据。', 'No hop data returned by this probe.');
      card.appendChild(el('div', 'mtrcard__empty', errMsg));
      return card;
    }

    var maxRtt = 0;
    hops.forEach(function (h) {
      var a = h && h.stats && h.stats.rcv > 0 ? h.stats.avg : 0;
      if (isNum(a) && a > maxRtt) maxRtt = a;
    });

    var wrap = el('div', 'mtrtable-wrap');
    var table = el('table', 'mtrtable');
    var thead = document.createElement('thead');
    var trHead = document.createElement('tr');
    [
      { text: '#', cls: 'mtr-col-hop' },
      { text: T('跳点 IP / 反向解析 (rDNS)', 'Hop IP / rDNS'), cls: '' },
      { text: T('ASN / 线路特征', 'ASN / Backbone'), cls: '' },
      { text: T('丢包', 'Loss'), cls: 'mtr-col-num' },
      { text: T('平均', 'Avg'), cls: 'mtr-col-num' },
      { text: T('最小 / 最大', 'Min / Max'), cls: 'mtr-col-num mtr-col-minmax' },
      { text: T('延迟分布', 'RTT'), cls: 'mtr-col-bar' }
    ].forEach(function (col) {
      var th = el('th', col.cls, col.text);
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    var prefix = localePrefix();

    hops.forEach(function (hop, idx) {
      var tr = document.createElement('tr');
      var addr = hop.resolvedAddress || '';
      var isDest = !!addr && (addr === res.resolvedAddress || addr === targetValue);
      if (isDest) tr.className = 'is-dest';

      var st = hop.stats || {};
      var rcv = isNum(st.rcv) ? st.rcv : 0;
      var loss = isNum(st.loss) ? st.loss : (addr ? 0 : 100);

      tr.appendChild(el('td', 'mtr-col-hop mono', String(idx + 1)));

      /* 地址与 rDNS */
      var tdAddr = document.createElement('td');
      var addrWrap = el('div', 'mtrhop__addr');
      if (!addr) {
        addrWrap.appendChild(el('span', 'dim mono', '* (' + T('无响应 / 限速', 'No reply') + ')'));
      } else {
        if (isPublicIp(addr)) {
          var ipLink = el('a', 'mtrhop__ip mono', addr);
          ipLink.href = prefix + '/ip/' + encodeURIComponent(addr);
          ipLink.title = T('查看此跳点 IP 的归属与纯净度详情', 'Inspect this hop IP on JudgeIP');
          addrWrap.appendChild(ipLink);
        } else {
          addrWrap.appendChild(el('span', 'mtrhop__ip mono', addr));
        }
        if (hop.resolvedHostname && hop.resolvedHostname !== addr) {
          addrWrap.appendChild(el('span', 'mtrhop__host mono', hop.resolvedHostname));
        }
      }
      tdAddr.appendChild(addrWrap);
      tr.appendChild(tdAddr);

      /* ASN 与运营商线路标签 */
      var tdAsn = document.createElement('td');
      var asnWrap = el('div', 'mtrhop__asn');
      var asns = Array.isArray(hop.asn) ? hop.asn : [];
      var carrier = detectHopCarrier(hop);
      if (asns.length) {
        var asnNum = asns[0];
        var asnLink = el('a', 'mtrhop__asnlink mono', 'AS' + asnNum);
        asnLink.href = prefix + '/asn/' + encodeURIComponent(String(asnNum));
        asnLink.title = T('查看 AS' + asnNum + ' 自治系统详情', 'Inspect AS' + asnNum + ' details');
        asnWrap.appendChild(asnLink);
      }
      if (carrier) {
        asnWrap.appendChild(el('span', 'mtrtag mtrtag--' + carrier.tier, carrier.label));
      }
      if (!asns.length && !carrier) {
        asnWrap.appendChild(dim('—'));
      }
      tdAsn.appendChild(asnWrap);
      tr.appendChild(tdAsn);

      /* 丢包 */
      var tdLoss = el('td', 'mtr-col-num mono');
      if (!addr && rcv === 0) {
        tdLoss.appendChild(dim('100%'));
      } else if (loss >= 50) {
        tdLoss.appendChild(el('span', 'mtrtag mtrtag--loss-bad', loss.toFixed(0) + '%'));
      } else if (loss > 0) {
        tdLoss.appendChild(el('span', 'mtrtag mtrtag--loss-warn', loss.toFixed(0) + '%'));
      } else {
        tdLoss.textContent = '0%';
      }
      tr.appendChild(tdLoss);

      /* 平均 RTT */
      var tdAvg = el('td', 'mtr-col-num mono');
      tdAvg.textContent = rcv > 0 && isNum(st.avg) ? st.avg.toFixed(1) + ' ms' : '—';
      tr.appendChild(tdAvg);

      /* 最小 / 最大 RTT */
      var tdMinMax = el('td', 'mtr-col-num mtr-col-minmax mono');
      if (rcv > 0 && isNum(st.min) && isNum(st.max)) {
        tdMinMax.textContent = st.min.toFixed(1) + ' / ' + st.max.toFixed(1);
      } else {
        tdMinMax.appendChild(dim('—'));
      }
      tr.appendChild(tdMinMax);

      /* SVG 延迟条 */
      var tdBar = el('td', 'mtr-col-bar');
      if (rcv > 0 && isNum(st.avg)) {
        tdBar.appendChild(makeBarSvg(st.avg, maxRtt));
      } else {
        tdBar.appendChild(dim('—'));
      }
      tr.appendChild(tdBar);

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    wrap.appendChild(table);
    card.appendChild(wrap);

    if (res.rawOutput) {
      var details = el('details', 'mtrcard__raw');
      details.appendChild(el('summary', '', T('查看原始 MTR 文本输出', 'View raw MTR output')));
      details.appendChild(el('pre', '', String(res.rawOutput).trim()));
      card.appendChild(details);
    }

    return card;
  }

  function showVerdict(tone, title, note) {
    if (!verdict || !verdictTitle || !verdictNote) return;
    verdict.classList.remove('is-good', 'is-ok', 'is-warn', 'is-bad');
    verdict.classList.add('is-' + tone);
    verdictTitle.textContent = title;
    verdictNote.textContent = note;
    verdict.hidden = false;
  }

  function fail(state, title, note) {
    if (state.token !== token) return;
    showVerdict('bad', title, note);
    fill(statusCell, [el('span', 'tag tag--warn', T('失败', 'Failed'))]);
    setProgress(title + T('。', '.'));
    setRunning(false);
  }

  function networkFailure(state, failure, during) {
    var kind = failure && failure.kind;
    if (kind === 'csp') {
      fail(state, T('浏览器拦下了对 Globalping 的请求', 'Browser blocked Globalping request'),
        T('页面内容安全策略（CSP）未放行 api.globalping.io。', 'Content Security Policy does not allow api.globalping.io.'));
    } else if (kind === 'timeout') {
      fail(state, T('连接 Globalping 超时', 'Connection to Globalping timed out'),
        during + T('等待超时，请稍后重试。', ' timed out; please retry later.'));
    } else {
      fail(state, T('无法连接 Globalping', 'Cannot connect to Globalping'),
        during + T('失败，请求未到达 api.globalping.io（请检查代理规则或网络连通性）。', ' failed to reach api.globalping.io (check proxy rules or connectivity).'));
    }
  }

  function createFailure(state, status, data) {
    var err = (data && data.error) || {};
    var detail = err.message ? String(err.message).slice(0, 140) : '';
    if (status === 429) {
      fail(state, T('本小时 Globalping 匿名额度已用完', 'Hourly Globalping quota reached'),
        T('Globalping 按访客出口 IP 限制每小时约 250 次探针测量。请减少探针数或稍后再试。', 'Globalping allows ~250 anonymous probe-runs/hour per visitor IP. Select fewer probes or retry later.'));
    } else if (status === 400 || status === 422) {
      fail(state, T('Globalping 无法执行该测量', 'Globalping rejected this measurement'),
        (detail || T('目标无效或所选地区暂无可用探针。', 'Invalid target or no available probes in the selected regions.')));
    } else {
      fail(state, T('Globalping 服务异常', 'Globalping error'),
        'HTTP ' + status + (detail ? ': ' + detail : ''));
    }
  }

  function updateView(state, data) {
    var results = Array.isArray(data.results) ? data.results : [];
    var allHops = [];
    var done = 0;

    if (resultsSection) resultsSection.hidden = false;
    if (cardsBox) {
      cardsBox.textContent = '';
      results.forEach(function (item) {
        if (item.result && item.result.status !== 'in-progress') done++;
        if (item.result && Array.isArray(item.result.hops)) {
          allHops = allHops.concat(item.result.hops);
        }
        cardsBox.appendChild(renderCard(item, state.selected, state.target.value));
      });
    }

    var carriers = collectCarriers(allHops);
    if (carriers.length) {
      var wrap = el('span', 'mtrcarriers');
      carriers.forEach(function (c) {
        wrap.appendChild(el('span', 'mtrtag mtrtag--' + c.tier, c.label));
      });
      fill(carriersCell, [wrap]);
    } else {
      fill(carriersCell, [dim(T('未命中常见骨干标记', 'No well-known backbone tag matched'))]);
    }

    fill(statusCell, [dim(T('追踪中：', 'Tracing: ') + done + ' / ' + results.length + ' · '), rawLink(state.id)]);
    setProgress(T('正在追踪路由：', 'Tracing route: ') + done + ' / ' + results.length + T(' 个探针已完成…', ' probes finished…'));
  }

  function finish(state, timedOut) {
    if (state.token !== token) return;
    var results = (state.last && Array.isArray(state.last.results)) ? state.last.results : [];
    var elapsed = seconds(P.now() - state.started);
    var finishedCount = 0;
    var bestAvg = Infinity;
    var bestLabel = '';
    var reachedCount = 0;

    var reportEntries = results.map(function (item) {
      var res = item.result || {};
      var hops = Array.isArray(res.hops) ? res.hops : [];
      var label = matchProbeLabel(item.probe, state.selected);
      if (res.status === 'finished') finishedCount++;
      if (hops.length) {
        var last = hops[hops.length - 1];
        var st = last && last.stats;
        if (st && st.rcv > 0 && isNum(st.avg)) {
          reachedCount++;
          if (st.avg < bestAvg) {
            bestAvg = st.avg;
            bestLabel = label;
          }
        }
      }
      return { label: label, probe: item.probe, result: res };
    });

    lastReportText = formatReport(state.target.value, state.protocol, reportEntries);
    if (copyBtn) copyBtn.hidden = !results.length;

    fill(statusCell, [document.createTextNode(finishedCount + ' / ' + results.length + T(' 个探针完成 · 用时 ', ' probes done · ') + elapsed + ' · '), rawLink(state.id)]);

    if (reachedCount > 0) {
      var tone = bestAvg < 100 ? 'good' : bestAvg < 220 ? 'ok' : 'warn';
      showVerdict(
        tone,
        T(reachedCount + ' / ' + results.length + ' 个探针追踪到达终点，最低终点延迟 ' + bestAvg.toFixed(1) + ' ms（' + bestLabel + '）',
          reachedCount + ' / ' + results.length + ' probes reached destination · lowest final RTT ' + bestAvg.toFixed(1) + ' ms (' + bestLabel + ')'),
        timedOut
          ? T('部分探针在超时前未完成，下方已展示已返回的路径。点击任意公网跳点 IP 可直接查纯净度。', 'Some probes timed out; partial routes are shown below. Click any public hop IP to inspect it on JudgeIP.')
          : T('下方按探针逐跳列出 IP、rDNS、ASN 与骨干线路特征；点击任意公网跳点 IP 可直接跳转到 JudgeIP 详情页。', 'Per-probe hop tables are listed below with IP, rDNS, ASN, and carrier tags. Click any public hop IP to inspect it on JudgeIP.')
      );
    } else {
      showVerdict(
        'warn',
        T('探针未能收到目标终点回包', 'No probe received a reply from the destination'),
        T('目标可能禁用了 ' + state.protocol + ' 回应，可切换为 TCP 443 重试；中间跳路由仍列在下方供排查。', 'The target may block ' + state.protocol + ' probes; try switching to TCP 443. Intermediate hops are still shown below.')
      );
    }

    setProgress(T('追踪完成，用时 ', 'Completed in ') + elapsed + T('。本轮消耗 ', '. Used ') + state.selected.length + T(' 次 Globalping 额度', ' Globalping quota units')
      + (isNum(state.remaining) && state.remaining >= 0 ? T('，本小时约剩 ', ', ~') + state.remaining + T(' 次。', ' left this hour.') : T('。', '.')));
    setRunning(false);
  }

  function poll(state) {
    if (state.token !== token) return;
    state.polls++;

    P.text(API + '/' + encodeURIComponent(state.id), {}, POLL_TIMEOUT).then(function (res) {
      if (!res.response.ok) return Promise.reject({ kind: 'http', status: res.response.status });
      var data = parseJson(res.text);
      return data && Array.isArray(data.results) ? data : Promise.reject({ kind: 'parse' });
    }).then(function (data) {
      if (state.token !== token) return;
      state.fails = 0;
      state.last = data;
      updateView(state, data);
      if (data.status === 'finished') {
        finish(state, false);
      } else if (state.polls >= POLL_MAX) {
        finish(state, true);
      } else {
        window.setTimeout(function () { poll(state); }, POLL_MS);
      }
    }, function (failure) {
      if (state.token !== token) return;
      state.fails++;
      var gone = failure && failure.kind === 'http' && failure.status === 404;
      if (gone || state.fails >= POLL_FAIL_MAX || state.polls >= POLL_MAX) {
        if (state.last) {
          finish(state, true);
        } else {
          networkFailure(state, failure, T('读取追踪进度', 'Reading trace progress'));
        }
        return;
      }
      window.setTimeout(function () { poll(state); }, POLL_MS);
    });
  }

  function start(target, protocol, selected) {
    token++;
    var state = {
      token: token,
      target: target,
      protocol: protocol,
      selected: selected,
      id: '',
      polls: 0,
      fails: 0,
      last: null,
      remaining: NaN,
      started: P.now()
    };

    setRunning(true);
    showError('');
    if (verdict) verdict.hidden = true;
    if (copyBtn) copyBtn.hidden = true;
    lastReportText = '';

    fill(targetCell, [el('span', 'mono', target.value)]);
    fill(modeCell, [document.createTextNode(
      protocol + (protocol === 'TCP' ? ' ' + PORT : '') + ' · ' + selected.length + T(' 个探针 · 每跳 ', ' probes · ') + PACKETS + T(' 包', ' packets/hop')
    )]);
    fill(carriersCell, [dim(T('追踪中…', 'Tracing…'))]);
    fill(statusCell, [dim(T('正在提交', 'Submitting'))]);
    setProgress(T('正在向 Globalping 提交 MTR 测量…', 'Submitting MTR measurement to Globalping…'));

    if (resultsSection) resultsSection.hidden = false;
    if (cardsBox) {
      cardsBox.textContent = '';
      selected.forEach(function (p) {
        var placeholder = el('article', 'mtrcard');
        var head = el('div', 'mtrcard__head');
        var title = el('div', 'mtrcard__title');
        title.appendChild(el('span', '', p.label));
        title.appendChild(el('span', 'tag tag--muted', T('排队中', 'Queued')));
        head.appendChild(title);
        placeholder.appendChild(head);
        placeholder.appendChild(el('div', 'mtrcard__empty', T('等待分配探针…', 'Waiting for probe assignment…')));
        cardsBox.appendChild(placeholder);
      });
    }

    rememberTarget(target.value);

    var locations = selected.map(function (p) {
      var loc = {};
      for (var k in p.filter) loc[k] = p.filter[k];
      loc.limit = 1;
      return loc;
    });

    var options = { packets: PACKETS, protocol: protocol };
    if (protocol === 'TCP') options.port = PORT;

    P.text(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'mtr',
        target: target.value,
        locations: locations,
        measurementOptions: options
      })
    }, CREATE_TIMEOUT).then(function (res) {
      return { status: res.response.status, data: parseJson(res.text), headers: res.response.headers };
    }).then(function (reply) {
      if (state.token !== token) return;
      var id = reply.data && reply.data.id;
      if (reply.status >= 200 && reply.status < 300 && typeof id === 'string' && /^[A-Za-z0-9_\-]{1,64}$/.test(id)) {
        state.id = id;
        try { state.remaining = parseInt(reply.headers.get('X-RateLimit-Remaining') || '', 10); } catch (e) { state.remaining = NaN; }
        var count = isNum(reply.data.probesCount) ? reply.data.probesCount : selected.length;
        setProgress(T('已分配 ', 'Assigned ') + count + T(' 台探针，正在逐跳追踪…', ' probes, tracing hops…'));
        fill(statusCell, [dim(T('追踪中：0 / ', 'Tracing: 0 / ') + count)]);
        window.setTimeout(function () { poll(state); }, Math.min(POLL_MS, 900));
        return;
      }
      createFailure(state, reply.status, reply.data);
    }, function (failure) {
      networkFailure(state, failure, T('提交测量', 'Submitting measurement'));
    });
  }

  /* ---------------------------------------------------------------- 事件绑定 */

  probeChecks.forEach(function (box) {
    box.addEventListener('change', updateProbeHint);
  });

  presetBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (running) return;
      var name = btn.getAttribute('data-mtr-preset') || 'default';
      var set = PRESETS[name] || PRESETS['default'];
      probeChecks.forEach(function (box) {
        box.checked = set.indexOf(box.value) !== -1;
      });
      updateProbeHint();
    });
  });

  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      if (!lastReportText) return;
      var done = function () {
        var orig = copyBtn.textContent;
        copyBtn.textContent = T('已复制报告', 'Report copied');
        window.setTimeout(function () { copyBtn.textContent = orig; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(lastReportText).then(done, function () { /* fallback */ });
      }
    });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (running) return;

    var target = normalizeTarget(input.value);
    if (!target.ok) {
      showError(target.message);
      input.focus();
      return;
    }

    var selected = selectedProbes();
    if (!selected.length) {
      showError(T('请至少勾选 1 个探针地区。', 'Select at least one probe region.'));
      return;
    }

    input.value = target.value;
    var protocol = (protoSelect && protoSelect.value) || 'ICMP';
    start(target, protocol, selected);
  });

  input.addEventListener('input', function () {
    if (errorBox && !errorBox.hidden) showError('');
  });

  function readPreset() {
    var match = /(?:^#|&)host=([^&]*)/.exec(location.hash || '');
    var legacy = false;
    if (!match) {
      match = /[?&]host=([^&#]*)/.exec(location.search || '');
      legacy = !!match;
    }
    if (!match) return null;
    var value = '';
    try { value = decodeURIComponent(match[1].replace(/\+/g, ' ')).trim().slice(0, 255); } catch (e) { value = ''; }
    return { value: value, legacy: legacy };
  }

  function applyPreset() {
    var preset = readPreset();
    if (!preset) return;
    if (preset.legacy) rememberTarget(preset.value);
    if (!preset.value) return;
    input.value = preset.value;
    showError('');
    setProgress(T('已预填目标 ', 'Pre-filled target ') + preset.value + T('，确认探针地区后点「开始追踪」。', '. Confirm probe regions and click "Trace".'));
  }

  applyPreset();

  var onHashChange = function () {
    if (!input.isConnected) {
      window.removeEventListener('hashchange', onHashChange);
      return;
    }
    if (!running) applyPreset();
  };
  window.addEventListener('hashchange', onHashChange);

  /* SPA 离页时递增 token 中止未完成的轮询，并卸载事件监听 */
  document.addEventListener('judgeip:before-swap', function onLeave() {
    token++;
    window.removeEventListener('hashchange', onHashChange);
    document.removeEventListener('judgeip:before-swap', onLeave);
  });
})();
