/* JudgeIP — DNS 污染与域名封锁检测（Cloudflare/Google DoH 干净基线 + Globalping 多地区 DNS/HTTPS 实测）。
   纯浏览器端直连公共接口，零服务端代理成本；导出 window.JudgeDnsCheck 供单测覆盖。 */
(function () {
  'use strict';

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };

  /* 常见被注入/投毒的黑洞或高频伪造 IPv4（不含正常大型站点常用公网段，仅列入明确异常特征地址） */
  var KNOWN_POISON_IPV4 = {
    '0.0.0.0': true,
    '127.0.0.1': true,
    '127.0.0.2': true,
    '198.18.0.1': true,
    '243.185.187.39': true,
    '46.82.174.68': true,
    '93.46.8.89': true,
    '37.61.54.158': true,
    '59.24.3.173': true,
    '8.7.198.45': true,
    '203.98.7.65': true,
    '78.16.49.15': true,
    '159.106.121.75': true,
    '199.59.148.20': true,
    '31.13.73.1': true
  };

  function normalizeDomain(raw) {
    if (typeof raw !== 'string') return '';
    var s = raw.trim().toLowerCase();
    s = s.replace(/^[a-z]+:\/\//i, '');
    s = s.replace(/[/?#].*$/, '');
    s = s.replace(/:\d+$/, '');
    s = s.replace(/\.+$/, '');
    if (!s || s.length > 253) return '';
    /* 排除纯数字 IPv4（如 1.1.1.1），仅接受含字母 TLD 的合法域名 */
    if (/^\d+(?:\.\d+)+$/.test(s)) return '';
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(s)) {
      return '';
    }
    var tld = s.split('.').pop();
    if (!/^(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})$/.test(tld)) return '';
    return s;
  }

  function isPrivateOrBogonIp(ip) {
    if (!ip || typeof ip !== 'string') return false;
    var s = ip.trim().toLowerCase();
    if (s.indexOf(':') !== -1) {
      return s === '::' || s === '::1' || s.indexOf('fe80:') === 0 || s.indexOf('fc') === 0 || s.indexOf('fd') === 0 || s.indexOf('::ffff:127.') === 0 || s.indexOf('::ffff:0.0.0.0') === 0;
    }
    var parts = s.split('.');
    if (parts.length !== 4) return false;
    var a = parseInt(parts[0], 10);
    var b = parseInt(parts[1], 10);
    if (isNaN(a) || isNaN(b)) return false;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }

  function isKnownPoisonIp(ip) {
    if (!ip) return false;
    return !!KNOWN_POISON_IPV4[ip.trim().toLowerCase()];
  }

  function ipPrefix(ip) {
    if (!ip) return '';
    if (ip.indexOf(':') !== -1) {
      return ip.toLowerCase().split(':').slice(0, 3).join(':');
    }
    var parts = ip.split('.');
    return parts.length === 4 ? parts[0] + '.' + parts[1] : ip;
  }

  function extractDohIps(json, qtype) {
    var wantType = qtype === 'AAAA' ? 28 : 1;
    var answers = (json && Array.isArray(json.Answer)) ? json.Answer : [];
    var ips = [];
    for (var i = 0; i < answers.length; i++) {
      var ans = answers[i];
      if (ans && ans.type === wantType && ans.data && ips.indexOf(ans.data) === -1) {
        ips.push(String(ans.data).trim());
      }
    }
    return ips;
  }

  function extractGlobalpingIps(result, qtype) {
    var want = qtype === 'AAAA' ? 'AAAA' : 'A';
    var answers = (result && Array.isArray(result.answers)) ? result.answers : [];
    var ips = [];
    for (var i = 0; i < answers.length; i++) {
      var ans = answers[i];
      if (ans && ans.type === want && ans.value && ips.indexOf(ans.value) === -1) {
        ips.push(String(ans.value).trim());
      }
    }
    return ips;
  }

  /* 对单个探针的 DNS 解析结果分类：clean / geo-diff / poisoned / failed / empty */
  function classifyProbeResult(probeEntry, baselineIps) {
    var baseSet = {};
    var basePrefixes = {};
    (baselineIps || []).forEach(function (ip) {
      baseSet[ip] = true;
      basePrefixes[ipPrefix(ip)] = true;
    });

    if (probeEntry.status !== 'finished') {
      return {
        code: 'failed',
        severity: 'warn',
        label: T('查询超时/失败', 'Lookup failed'),
        reason: probeEntry.statusCodeName || T('节点未能完成 DNS 查询', 'Probe could not finish DNS query')
      };
    }

    var ips = probeEntry.ips || [];
    if (!ips.length) {
      if (baselineIps && baselineIps.length) {
        return {
          code: 'empty',
          severity: 'warn',
          label: T('无记录 / ' + (probeEntry.statusCodeName || 'NOANSWER'), 'No answer / ' + (probeEntry.statusCodeName || 'EMPTY')),
          reason: T('海外基线存在有效记录，而该节点返回空记录或 NXDOMAIN。', 'Clean baseline returned records, while this probe returned none.')
        };
      }
      return {
        code: 'clean',
        severity: 'ok',
        label: T('与基线一致（无记录）', 'Matches baseline (empty)'),
        reason: T('该记录类型在干净基线与探针均无返回。', 'Neither baseline nor this probe returned records for this type.')
      };
    }

    var bogon = ips.filter(isPrivateOrBogonIp);
    if (bogon.length) {
      return {
        code: 'poisoned',
        severity: 'bad',
        label: T('疑似污染（保留/私网 IP）', 'Likely poisoned (bogon IP)'),
        reason: T('返回了不可路由/私网保留地址：' + bogon.join(', '), 'Returned private/bogon address: ' + bogon.join(', '))
      };
    }

    var knownPoison = ips.filter(isKnownPoisonIp);
    if (knownPoison.length) {
      return {
        code: 'poisoned',
        severity: 'bad',
        label: T('命中常见投毒 IP', 'Known forged IP'),
        reason: T('返回地址命中历史高频 DNS 投毒黑洞：' + knownPoison.join(', '), 'Matched known forged/sinkhole IP: ' + knownPoison.join(', '))
      };
    }

    if (!baselineIps || !baselineIps.length) {
      return {
        code: 'clean',
        severity: 'ok',
        label: T('已返回公网 IP', 'Public IP returned'),
        reason: T('基线未返回该记录，探针返回公网地址。', 'Baseline had no records; probe returned public IP.')
      };
    }

    var exactMatch = ips.some(function (ip) { return !!baseSet[ip]; });
    if (exactMatch) {
      return {
        code: 'clean',
        severity: 'ok',
        label: T('与基线一致', 'Matches baseline'),
        reason: T('解析 IP 与海外干净 DoH 基线直接匹配。', 'Resolved IP directly matches clean DoH baseline.')
      };
    }

    var prefixMatch = ips.some(function (ip) { return !!basePrefixes[ipPrefix(ip)]; });
    if (prefixMatch) {
      return {
        code: 'clean',
        severity: 'ok',
        label: T('同网段一致（GeoDNS）', 'Same prefix (GeoDNS)'),
        reason: T('解析 IP 属于同一 /16（或 IPv6 前缀），属正常就近调度。', 'IP falls within the same /16 (or IPv6 prefix) — normal GeoDNS.')
      };
    }

    /* 既不命中已知投毒，也跨了 /16 网段：可能是正常全球 CDN（如 Akamai/Cloudflare/阿里），也可能是未知投毒，需要结合区域与 HTTPS 进一步判断 */
    return {
      code: 'geo-diff',
      severity: 'warn',
      label: T('跨网段差异', 'Different prefix'),
      reason: T('与海外基线不在同一网段；可能是区域 CDN，也可能是 DNS 劫持/投毒，建议结合 HTTPS 可达性确认。', 'Different prefix from clean baseline — could be regional CDN or DNS tampering; check HTTPS reachability.')
    };
  }

  /* 汇总全部探针 + HTTPS 结果，输出整体 verdict */
  function summarizeCheck(domain, baselineIps, dnsProbes, httpProbes) {
    var cnDns = dnsProbes.filter(function (p) { return p.country === 'CN'; });
    var globalDns = dnsProbes.filter(function (p) { return p.country !== 'CN'; });

    var cnPoisoned = cnDns.filter(function (p) { return p.verdict.code === 'poisoned'; });
    var cnDiff = cnDns.filter(function (p) { return p.verdict.code === 'geo-diff' || p.verdict.code === 'empty' || p.verdict.code === 'failed'; });
    var globalPoisoned = globalDns.filter(function (p) { return p.verdict.code === 'poisoned'; });

    var cnHttp = (httpProbes || []).filter(function (p) { return p.country === 'CN'; });
    var globalHttp = (httpProbes || []).filter(function (p) { return p.country !== 'CN'; });
    var cnHttpFail = cnHttp.filter(function (p) { return !p.ok; });
    var globalHttpOk = globalHttp.filter(function (p) { return p.ok; });

    if (cnPoisoned.length > 0 || globalPoisoned.length > 0) {
      return {
        level: 'warn',
        title: T('检测到明确的 DNS 污染 / 异常注入特征', 'Clear DNS Poisoning Signals Detected'),
        note: T(
          domain + ' 在 ' + (cnPoisoned.length + globalPoisoned.length) + ' 个探针返回了保留/私网 IP 或已知投毒黑洞地址，与海外干净 DoH 基线严重不符。',
          domain + ' returned bogon/private or known forged IPs on ' + (cnPoisoned.length + globalPoisoned.length) + ' probe(s), contradicting clean DoH baselines.'
        )
      };
    }

    if (cnDns.length > 0 && cnDiff.length === cnDns.length && cnHttp.length > 0 && cnHttpFail.length === cnHttp.length && globalHttpOk.length > 0) {
      return {
        level: 'warn',
        title: T('中国大陆解析偏离基线且 HTTPS 均不可达', 'Mainland CN DNS Mismatch & HTTPS Unreachable'),
        note: T(
          '所有大陆探针的解析网段均与海外基线不同，且大陆 HTTPS 抽检全部失败、海外节点可正常访问，高度疑似 DNS 污染或域名封锁。',
          'All mainland CN probes resolved to non-baseline prefixes and failed HTTPS reachability while global probes succeeded — strong sign of poisoning or blocking.'
        )
      };
    }

    if (cnHttp.length > 0 && cnHttpFail.length === cnHttp.length && globalHttpOk.length > 0) {
      return {
        level: 'warn',
        title: T('DNS 解析看似正常，但中国大陆 HTTPS 阻断/超时', 'DNS Looks Clean, but Mainland CN HTTPS Blocked'),
        note: T(
          '大陆节点 DNS 结果未见明显投毒特征，但 HTTPS 握手全部失败而海外正常，可能是 SNI 阻断、TLS 重置或目标 IP 不可达。',
          'DNS answers did not show obvious forgery, yet all mainland CN HTTPS probes failed while global probes succeeded — likely SNI/TLS or IP-level blocking.'
        )
      };
    }

    if (cnDiff.length > 0 && cnHttp.length > 0 && cnHttpFail.length === 0) {
      return {
        level: 'ok',
        title: T('未发现封锁，地区 IP 差异属于正常 CDN 调度', 'No Blocking Found (Normal Regional CDN / GeoDNS)'),
        note: T(
          '部分地区返回了与海外基线不同的公网网段，但 HTTPS 抽检均正常连通，符合全球 CDN 就近解析特征。',
          'Regional probes returned different public prefixes from baseline, and HTTPS checks succeeded — consistent with normal GeoDNS / CDN routing.'
        )
      };
    }

    if (!baselineIps.length && !dnsProbes.length) {
      return {
        level: 'warn',
        title: T('未获取到足够样本', 'Insufficient Probe Data'),
        note: T('未能从 DoH 基线或 Globalping 探针拿到有效解析数据，请稍后重试。', 'Could not obtain enough samples from DoH or Globalping probes; please retry.')
      };
    }

    return {
      level: 'ok',
      title: T('未检测到明显 DNS 污染或区域封锁', 'No Obvious DNS Poisoning or Blocking Detected'),
      note: T(
        domain + ' 的多地区 DNS 解析与海外 DoH 基线基本一致' + (httpProbes && httpProbes.length ? '，且 HTTPS 抽检可正常连通。' : '。'),
        'Multi-region DNS answers for ' + domain + ' align with clean DoH baselines' + (httpProbes && httpProbes.length ? ', and HTTPS spot-checks succeeded.' : '.')
      )
    };
  }

  function formatReport(domain, qtype, baselines, dnsProbes, httpProbes, summary) {
    var lines = [];
    lines.push('JudgeIP DNS Poisoning & Block Check');
    lines.push('Domain: ' + domain + ' (' + qtype + ')');
    lines.push('Verdict: ' + summary.title);
    lines.push('--- Clean DoH Baselines ---');
    baselines.forEach(function (b) {
      lines.push(b.name + ': ' + (b.ips.length ? b.ips.join(', ') : (b.error || 'No records')) + (b.ms ? ' (' + Math.round(b.ms) + ' ms)' : ''));
    });
    lines.push('--- Multi-Region DNS Probes ---');
    dnsProbes.forEach(function (p) {
      lines.push('[' + p.country + '] ' + p.location + ' (' + p.network + '): ' + (p.ips.length ? p.ips.join(', ') : p.statusCodeName || 'Failed') + ' -> ' + p.verdict.label);
    });
    if (httpProbes && httpProbes.length) {
      lines.push('--- HTTPS Reachability ---');
      httpProbes.forEach(function (h) {
        lines.push('[' + h.country + '] ' + h.location + ': ' + (h.ok ? 'HTTP ' + h.statusCode + ' (' + h.ms + ' ms)' : (h.failure || 'Failed')) + (h.resolvedAddress ? ' via ' + h.resolvedAddress : ''));
      });
    }
    return lines.join('\n');
  }

  window.JudgeDnsCheck = {
    normalizeDomain: normalizeDomain,
    isPrivateOrBogonIp: isPrivateOrBogonIp,
    isKnownPoisonIp: isKnownPoisonIp,
    ipPrefix: ipPrefix,
    extractDohIps: extractDohIps,
    extractGlobalpingIps: extractGlobalpingIps,
    classifyProbeResult: classifyProbeResult,
    summarizeCheck: summarizeCheck,
    formatReport: formatReport
  };

  var root = document.getElementById('dns-check');
  if (!root) return;

  var GP_URL = root.getAttribute('data-gp') || 'https://api.globalping.io/v1/measurements';
  var CF_DOH = root.getAttribute('data-cf-doh') || 'https://cloudflare-dns.com/dns-query';
  var GG_DOH = root.getAttribute('data-gg-doh') || 'https://dns.google/resolve';
  var P = window.IpcxProbe;

  var form = root.querySelector('[data-dnsc-form]');
  var inputEl = root.querySelector('[data-dnsc-input]');
  var qtypeEl = root.querySelector('[data-dnsc-qtype]');
  var submitBtn = root.querySelector('[data-dnsc-submit]');
  var httpToggle = root.querySelector('[data-dnsc-http]');
  var errorBox = root.querySelector('[data-dnsc-error]');
  var errorText = root.querySelector('[data-dnsc-error-text]');
  var statusBox = root.querySelector('[data-dnsc-status]');
  var statusText = root.querySelector('[data-dnsc-status-text]');
  var resultsBox = root.querySelector('[data-dnsc-results]');
  var targetLabel = root.querySelector('[data-dnsc-target-label]');
  var copyBtn = root.querySelector('[data-dnsc-copy]');
  var verdictEl = root.querySelector('[data-dnsc-verdict]');
  var verdictTitle = root.querySelector('[data-dnsc-verdict-title]');
  var verdictNote = root.querySelector('[data-dnsc-verdict-note]');
  var kpiBase = root.querySelector('[data-dnsc-kpi-base]');
  var kpiBaseSub = root.querySelector('[data-dnsc-kpi-base-sub]');
  var kpiCn = root.querySelector('[data-dnsc-kpi-cn]');
  var kpiCnSub = root.querySelector('[data-dnsc-kpi-cn-sub]');
  var kpiGlobal = root.querySelector('[data-dnsc-kpi-global]');
  var kpiGlobalSub = root.querySelector('[data-dnsc-kpi-global-sub]');
  var kpiHttp = root.querySelector('[data-dnsc-kpi-http]');
  var kpiHttpSub = root.querySelector('[data-dnsc-kpi-http-sub]');
  var baselineRows = root.querySelector('[data-dnsc-baseline-rows]');
  var probeBody = root.querySelector('[data-dnsc-probe-body]');
  var httpGroup = root.querySelector('[data-dnsc-http-group]');
  var httpBody = root.querySelector('[data-dnsc-http-body]');

  var activeRun = null;
  var lastReportText = '';

  function nowMs() {
    return window.performance && performance.now ? performance.now() : Date.now();
  }

  function showError(msg) {
    if (!errorBox || !errorText) return;
    errorText.textContent = msg;
    errorBox.hidden = !msg;
  }

  function setStatus(msg) {
    if (!statusBox || !statusText) return;
    statusText.textContent = msg || '';
    statusBox.hidden = !msg;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function fetchDoh(name, url, qtype, signal) {
    var t0 = nowMs();
    return window.fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/dns-json' },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: signal
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (json) {
      return {
        name: name,
        ips: extractDohIps(json, qtype),
        ms: nowMs() - t0,
        status: json && typeof json.Status === 'number' ? json.Status : 0,
        error: ''
      };
    }, function (err) {
      return {
        name: name,
        ips: [],
        ms: nowMs() - t0,
        status: -1,
        error: err && err.message ? err.message : T('请求失败', 'Request failed')
      };
    });
  }

  function sleepAbortable(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) { reject(new Error('aborted')); return; }
      var id = window.setTimeout(function () {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      function onAbort() {
        window.clearTimeout(id);
        reject(new Error('aborted'));
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function runGlobalpingMeasurement(payload, signal) {
    var createRes = await window.fetch(GP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: signal
    });

    if (createRes.status === 429) {
      var err429 = new Error('RATE_LIMIT');
      err429.code = 429;
      throw err429;
    }
    if (!createRes.ok) {
      var txt = '';
      try { txt = await createRes.text(); } catch (e) { /* ignore */ }
      throw new Error('Globalping HTTP ' + createRes.status + (txt ? ': ' + txt.slice(0, 120) : ''));
    }
    var created = await createRes.json();
    var id = created && created.id;
    if (!id) throw new Error('Missing Globalping measurement id');

    var deadline = Date.now() + 26000;
    var pollUrl = GP_URL + '/' + encodeURIComponent(id);
    while (Date.now() < deadline) {
      await sleepAbortable(900, signal);
      var pollRes = await window.fetch(pollUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: signal
      });
      if (!pollRes.ok) continue;
      var data = await pollRes.json();
      if (data && data.status !== 'in-progress') return data;
    }
    throw new Error('Globalping timeout');
  }

  function probeLabel(probe) {
    if (!probe) return T('未知节点', 'Unknown probe');
    var flag = P && P.flag && probe.country ? P.flag(probe.country) + ' ' : '';
    var place = [probe.city, probe.country].filter(Boolean).join(', ');
    return flag + (place || 'Unknown');
  }

  function renderBaselines(baselines) {
    if (!baselineRows) return;
    baselineRows.textContent = '';
    baselines.forEach(function (b) {
      var row = el('div', 'row');
      row.appendChild(el('div', 'row__label', b.name));
      var val = el('div', 'row__value mono');
      if (b.error) {
        val.appendChild(el('span', 'tag tag--warn', T('请求受限', 'Failed')));
        val.appendChild(document.createTextNode(' ' + b.error));
      } else if (b.ips.length) {
        val.textContent = b.ips.join(', ') + ' · ' + Math.round(b.ms) + ' ms';
      } else {
        val.textContent = T('无记录（RCODE ' + b.status + '）', 'No records (RCODE ' + b.status + ')');
      }
      row.appendChild(val);
      baselineRows.appendChild(row);
    });
  }

  function renderDnsTable(dnsProbes) {
    if (!probeBody) return;
    probeBody.textContent = '';
    if (!dnsProbes.length) {
      var emptyRow = document.createElement('tr');
      var emptyTd = el('td', 'dim', T('未获取到 Globalping DNS 探针结果。', 'No Globalping DNS probe results returned.'));
      emptyTd.colSpan = 4;
      emptyRow.appendChild(emptyTd);
      probeBody.appendChild(emptyRow);
      return;
    }
    var tagMap = { ok: 'tag tag--ok', warn: 'tag tag--warn', bad: 'tag tag--bad' };
    dnsProbes.forEach(function (p) {
      var tr = document.createElement('tr');

      var tdLoc = document.createElement('td');
      tdLoc.appendChild(el('span', '', p.location));
      tdLoc.appendChild(el('span', 'dnsc-probe-net mono', [p.network, p.asn ? 'AS' + p.asn : ''].filter(Boolean).join(' · ')));
      tr.appendChild(tdLoc);

      var tdIps = document.createElement('td');
      var ipBox = el('div', 'dnsc-ips');
      if (p.ips.length) {
        p.ips.forEach(function (ip) { ipBox.appendChild(el('span', '', ip)); });
      } else {
        ipBox.appendChild(el('span', 'dim', p.statusCodeName || T('无返回', 'No answer')));
      }
      tdIps.appendChild(ipBox);
      tr.appendChild(tdIps);

      tr.appendChild(el('td', 'mono', p.ms !== null ? Math.round(p.ms) + ' ms' : '--'));

      var tdVerdict = document.createElement('td');
      tdVerdict.appendChild(el('span', tagMap[p.verdict.severity] || 'tag tag--muted', p.verdict.label));
      tdVerdict.appendChild(el('span', 'dnsc-note-sm', p.verdict.reason));
      tr.appendChild(tdVerdict);

      probeBody.appendChild(tr);
    });
  }

  function renderHttpTable(httpProbes) {
    if (!httpGroup || !httpBody) return;
    if (!httpProbes || !httpProbes.length) {
      httpGroup.hidden = true;
      return;
    }
    httpGroup.hidden = false;
    httpBody.textContent = '';
    httpProbes.forEach(function (h) {
      var tr = document.createElement('tr');

      var tdLoc = document.createElement('td');
      tdLoc.appendChild(el('span', '', h.location));
      tdLoc.appendChild(el('span', 'dnsc-probe-net mono', h.network || ''));
      tr.appendChild(tdLoc);

      tr.appendChild(el('td', 'mono', h.resolvedAddress || '--'));
      tr.appendChild(el('td', 'mono', h.ok ? ('HTTP ' + h.statusCode + ' · ' + h.ms + ' ms') : (h.failure || T('连接失败', 'Failed'))));

      var tdRes = document.createElement('td');
      tdRes.appendChild(el('span', h.ok ? 'tag tag--ok' : 'tag tag--bad', h.ok ? T('可达', 'Reachable') : T('不可达', 'Blocked / Failed')));
      tr.appendChild(tdRes);

      httpBody.appendChild(tr);
    });
  }

  function abortActive() {
    if (!activeRun) return;
    activeRun.aborted = true;
    try { activeRun.controller.abort(); } catch (e) { /* ignore */ }
    activeRun = null;
    if (submitBtn) submitBtn.disabled = false;
  }

  async function runCheck(rawDomain) {
    var domain = normalizeDomain(rawDomain);
    if (!domain) {
      showError(T('请输入有效的域名（如 github.com 或 openai.com），不要输入纯 IP 或路径。', 'Please enter a valid domain name (e.g. github.com or openai.com).'));
      return;
    }

    abortActive();
    showError('');
    if (inputEl) inputEl.value = domain;
    var qtype = (qtypeEl && qtypeEl.value === 'AAAA') ? 'AAAA' : 'A';
    var includeHttp = !!(httpToggle && httpToggle.checked);

    var run = {
      aborted: false,
      controller: window.AbortController ? new AbortController() : { signal: undefined, abort: function () {} }
    };
    activeRun = run;
    if (submitBtn) submitBtn.disabled = true;
    if (resultsBox) resultsBox.hidden = true;
    setStatus(T('正在并行拉取海外干净 DoH 基线与 Globalping 多地区 DNS 探针…', 'Querying clean DoH baselines and Globalping multi-region DNS probes…'));

    try {
      var cfUrl = CF_DOH + '?name=' + encodeURIComponent(domain) + '&type=' + encodeURIComponent(qtype);
      var ggUrl = GG_DOH + '?name=' + encodeURIComponent(domain) + '&type=' + encodeURIComponent(qtype);

      /* 探针编排：中国大陆 3 节点 + 香港/日本/新加坡/美国/德国参考节点 */
      var dnsLocations = [
        { country: 'CN', limit: 3 },
        { country: 'HK', limit: 1 },
        { country: 'JP', limit: 1 },
        { country: 'SG', limit: 1 },
        { country: 'US', limit: 1 },
        { country: 'DE', limit: 1 }
      ];

      var httpLocations = [
        { country: 'CN', limit: 2 },
        { country: 'HK', limit: 1 },
        { country: 'US', limit: 1 }
      ];

      var tasks = [
        fetchDoh('Cloudflare DoH (1.1.1.1)', cfUrl, qtype, run.controller.signal),
        fetchDoh('Google DoH (8.8.8.8)', ggUrl, qtype, run.controller.signal),
        runGlobalpingMeasurement({
          type: 'dns',
          target: domain,
          locations: dnsLocations,
          measurementOptions: { query: { type: qtype } }
        }, run.controller.signal)
      ];

      if (includeHttp) {
        tasks.push(runGlobalpingMeasurement({
          type: 'http',
          target: domain,
          locations: httpLocations,
          measurementOptions: {
            protocol: 'HTTPS',
            request: { method: 'HEAD', path: '/' }
          }
        }, run.controller.signal).catch(function () { return null; }));
      }

      var settled = await Promise.all(tasks);
      if (run.aborted) return;

      var cfRes = settled[0];
      var ggRes = settled[1];
      var gpDns = settled[2];
      var gpHttp = includeHttp ? settled[3] : null;

      var baselines = [cfRes, ggRes];
      var baselineIps = [];
      baselines.forEach(function (b) {
        b.ips.forEach(function (ip) {
          if (baselineIps.indexOf(ip) === -1) baselineIps.push(ip);
        });
      });

      var dnsProbes = ((gpDns && gpDns.results) || []).map(function (item) {
        var pr = item.probe || {};
        var res = item.result || {};
        var entry = {
          country: pr.country || '??',
          location: probeLabel(pr),
          network: pr.network || '',
          asn: pr.asn || 0,
          status: res.status || 'failed',
          statusCodeName: res.statusCodeName || '',
          ms: res.timings && typeof res.timings.total === 'number' ? res.timings.total : null,
          ips: extractGlobalpingIps(res, qtype)
        };
        entry.verdict = classifyProbeResult(entry, baselineIps);
        return entry;
      });

      /* 大陆探针排前面，方便一眼对比 */
      dnsProbes.sort(function (a, b) {
        if (a.country === 'CN' && b.country !== 'CN') return -1;
        if (a.country !== 'CN' && b.country === 'CN') return 1;
        return a.country.localeCompare(b.country);
      });

      var httpProbes = ((gpHttp && gpHttp.results) || []).map(function (item) {
        var pr = item.probe || {};
        var res = item.result || {};
        var ok = res.status === 'finished' && typeof res.statusCode === 'number' && res.statusCode > 0;
        var failure = '';
        if (!ok) {
          if (res.failureSource) failure = res.failureSource;
          else if (res.rawOutput) failure = String(res.rawOutput).trim().split('\n')[0].slice(0, 80);
          else failure = T('连接超时或重置', 'Connection failed');
        }
        return {
          country: pr.country || '??',
          location: probeLabel(pr),
          network: pr.network || '',
          resolvedAddress: res.resolvedAddress || '',
          ok: ok,
          statusCode: res.statusCode || 0,
          ms: res.timings && typeof res.timings.total === 'number' ? Math.round(res.timings.total) : 0,
          failure: failure
        };
      });
      httpProbes.sort(function (a, b) {
        if (a.country === 'CN' && b.country !== 'CN') return -1;
        if (a.country !== 'CN' && b.country === 'CN') return 1;
        return a.country.localeCompare(b.country);
      });

      var summary = summarizeCheck(domain, baselineIps, dnsProbes, httpProbes);
      lastReportText = formatReport(domain, qtype, baselines, dnsProbes, httpProbes, summary);

      setStatus('');
      if (resultsBox) resultsBox.hidden = false;
      if (targetLabel) targetLabel.textContent = domain + ' · ' + qtype;

      if (verdictEl && verdictTitle && verdictNote) {
        verdictEl.hidden = false;
        verdictEl.classList.remove('is-ok', 'is-warn');
        verdictEl.classList.add(summary.level === 'ok' ? 'is-ok' : 'is-warn');
        verdictTitle.textContent = summary.title;
        verdictNote.textContent = summary.note;
      }

      var cnList = dnsProbes.filter(function (p) { return p.country === 'CN'; });
      var cnBad = cnList.filter(function (p) { return p.verdict.code !== 'clean'; });
      var glList = dnsProbes.filter(function (p) { return p.country !== 'CN'; });
      var glClean = glList.filter(function (p) { return p.verdict.code === 'clean'; });
      var cnHttpList = httpProbes.filter(function (h) { return h.country === 'CN'; });
      var cnHttpOk = cnHttpList.filter(function (h) { return h.ok; });
      var glHttpList = httpProbes.filter(function (h) { return h.country !== 'CN'; });
      var glHttpOk = glHttpList.filter(function (h) { return h.ok; });

      if (kpiBase) kpiBase.textContent = baselineIps.length ? baselineIps[0] : T('无记录', 'None');
      if (kpiBaseSub) kpiBaseSub.textContent = baselineIps.length ? T('共 ' + baselineIps.length + ' 个基线 IP', baselineIps.length + ' unique baseline IP(s)') : T('DoH 未返回记录', 'No DoH answers');

      if (kpiCn) kpiCn.textContent = cnList.length ? (cnBad.length + ' / ' + cnList.length) : T('无在线节点', 'No CN probe');
      if (kpiCnSub) kpiCnSub.textContent = cnList.length ? (cnBad.length ? T('发现差异或污染信号', 'Mismatch / anomaly') : T('全部与基线一致', 'All matched baseline')) : T('Globalping 暂无可用大陆节点', 'No CN probe online');

      if (kpiGlobal) kpiGlobal.textContent = glList.length ? (glClean.length + ' / ' + glList.length) : '--';
      if (kpiGlobalSub) kpiGlobalSub.textContent = T('海外节点与基线一致', 'Global probes matched');

      if (kpiHttp) {
        if (!includeHttp) kpiHttp.textContent = T('已跳过', 'Skipped');
        else if (!httpProbes.length) kpiHttp.textContent = '--';
        else kpiHttp.textContent = 'CN ' + cnHttpOk.length + '/' + cnHttpList.length + ' · GL ' + glHttpOk.length + '/' + glHttpList.length;
      }
      if (kpiHttpSub) {
        kpiHttpSub.textContent = includeHttp ? T('大陆可达 / 海外可达', 'CN reachable / Global reachable') : T('未勾选 HTTPS 抽检', 'HTTPS check disabled');
      }

      renderBaselines(baselines);
      renderDnsTable(dnsProbes);
      renderHttpTable(httpProbes);
    } catch (err) {
      if (run.aborted) return;
      setStatus('');
      if (err && err.code === 429) {
        showError(T('Globalping 公共探针请求过于频繁（HTTP 429），请等待约 30 秒后重试。', 'Globalping community probe rate limit reached (HTTP 429). Please retry in ~30 seconds.'));
      } else {
        showError(T('检测请求失败，请检查网络连接或稍后重试。', 'Check failed. Please verify your network connection and retry.'));
      }
    } finally {
      if (activeRun === run) {
        activeRun = null;
        if (submitBtn) submitBtn.disabled = false;
      }
    }
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      runCheck(inputEl ? inputEl.value : '');
    });
  }

  root.querySelectorAll('[data-dnsc-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-dnsc-preset') || '';
      if (inputEl) inputEl.value = target;
      runCheck(target);
    });
  });

  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      if (!lastReportText) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(lastReportText).then(function () {
          copyBtn.textContent = T('已复制', 'Copied');
          window.setTimeout(function () { copyBtn.textContent = T('复制检测报告', 'Copy report'); }, 1600);
        }, function () {});
      }
    });
  }

  /* 支持 URL 参数 ?domain=example.com 直接触发（配合 Cmd+K 与跨页直达） */
  try {
    var params = new URLSearchParams(window.location.search || '');
    var qDomain = params.get('domain') || params.get('q') || '';
    if (qDomain && normalizeDomain(qDomain)) {
      if (inputEl) inputEl.value = normalizeDomain(qDomain);
      runCheck(qDomain);
    }
  } catch (e) { /* ignore */ }

  function onBeforeSwap() {
    abortActive();
    document.removeEventListener('judgeip:before-swap', onBeforeSwap);
  }
  document.addEventListener('judgeip:before-swap', onBeforeSwap);
})();
