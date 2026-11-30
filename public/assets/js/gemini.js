/* JudgeIP — Google Gemini · AI Studio 专项检测（/gemini）。
   独立文件而非内联，遵守严格 CSP，且每次 SPA 切入都能干净重新挂载。

   设计原则（诚实与准确）：
   Google 域名不经 Cloudflare，浏览器无法通过 /cdn-cgi/trace 直接读取 Google 看到的出口 IP。
   本页同时执行两类检测：
   1. 直连探测 6 个 Google/Gemini 核心入口 + 1 个国内参照（DeepSeek），测 3 轮延迟取中位数，
      精准区分「网页能开、API/CLI 不通」「账号登录不通」「AI Studio 单独超时」等半通故障；
   2. 向 Cloudflare 国际边缘（one.one.one.one/cdn-cgi/trace）读取当前默认国际出口 IP 与国家，
      结合 Google Gemini 官方不支持地区名单、IPv6 出口状态与浏览器时区/语言，给出清晰诊断。
   所有探测均在浏览器本地发起，结果不回传本站；历史仅存于本机 localStorage。 */
(function () {
  'use strict';

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };
  var SEP = T('、', ', ');

  var root = document.getElementById('gemini');
  var P = window.IpcxProbe;
  if (!root || !P) return;

  function parseJson(name, fallback) {
    try { return JSON.parse(root.getAttribute(name) || '') || fallback; } catch (e) { return fallback; }
  }

  var deniedCountries = parseJson('data-denied', ['CN', 'HK', 'MO', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU']);
  var tzTable = parseJson('data-tz', {});
  var iataUrl = root.getAttribute('data-iata') || '/assets/data/iata.json';
  var visibleIp = (root.getAttribute('data-visible-ip') || '').trim();
  var LANES = parseInt(root.getAttribute('data-lanes') || '4', 10);
  var TRACE_TIMEOUT = parseInt(root.getAttribute('data-trace-timeout') || '7000', 10);
  var TIMING_TIMEOUT = parseInt(root.getAttribute('data-timing-timeout') || '6000', 10);
  var ROUNDS = parseInt(root.getAttribute('data-rounds') || '3', 10);
  var FAST_MS = parseInt(root.getAttribute('data-fast') || '250', 10);
  var SLOW_MS = parseInt(root.getAttribute('data-slow') || '550', 10);

  var runButton = root.querySelector('[data-gem-run]');
  var progress = root.querySelector('[data-gem-progress]');
  var verdict = root.querySelector('[data-gem-verdict]');
  var verdictTitle = root.querySelector('[data-gem-verdict-title]');
  var verdictNotes = root.querySelector('[data-gem-verdict-notes]');
  var v6Box = root.querySelector('[data-gem-v6]');
  var v6Note = root.querySelector('[data-gem-v6-note]');
  var sumExit = root.querySelector('[data-gem-sum-exit]');
  var sumSelf = root.querySelector('[data-gem-sum-self]');
  var sumRegion = root.querySelector('[data-gem-sum-region]');
  var sumTz = root.querySelector('[data-gem-sum-tz]');
  var sumLang = root.querySelector('[data-gem-sum-lang]');
  var historyBox = root.querySelector('[data-history]');
  var history = window.JudgeHistory && historyBox ? window.JudgeHistory.mount(historyBox) : null;

  var rows = Array.prototype.map.call(root.querySelectorAll('[data-gem-row]'), function (node) {
    return {
      node: node,
      key: node.getAttribute('data-gem-row'),
      name: node.getAttribute('data-name') || '',
      role: node.getAttribute('data-role') || 'google',
      trace: node.getAttribute('data-trace') || '',
      timing: node.getAttribute('data-timing') || '',
      ipCell: node.querySelector('[data-gem-ip]'),
      coloCell: node.querySelector('[data-gem-colo]'),
      latCell: node.querySelector('[data-gem-lat]'),
      regionCell: node.querySelector('[data-gem-region]'),
      stateCell: node.querySelector('[data-gem-state]')
    };
  });

  if (!runButton || !progress || !rows.length) return;

  var running = false;

  function fill(cell, nodes) {
    if (!cell) return;
    cell.textContent = '';
    nodes.forEach(function (n) { if (n) cell.appendChild(n); });
  }

  function dim(text) {
    return P.el('span', 'dim', text);
  }

  function tag(text, cls) {
    return P.el('span', 'tag ' + cls, text);
  }

  function nameOf(code) {
    return code ? P.countryName(code) : T('未知地区', 'Unknown region');
  }

  function countryLabel(code) {
    if (!code) return T('未知地区', 'Unknown region');
    var flag = P.flag(code);
    return (flag ? flag + ' ' : '') + nameOf(code);
  }

  function regionStatus(code) {
    if (!code) return { level: 'unknown', label: T('待核对', 'Unknown'), tagCls: 'tag--muted' };
    if (deniedCountries.indexOf(code) !== -1) {
      return { level: 'bad', label: T('不支持', 'Not supported'), tagCls: 'tag--bad' };
    }
    return { level: 'ok', label: T('支持', 'Supported'), tagCls: 'tag--ok' };
  }

  function timezoneName() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
  }

  function localOffset() {
    return -new Date().getTimezoneOffset();
  }

  function offsetText(min) {
    var sign = min >= 0 ? '+' : '-';
    var abs = Math.abs(min);
    var h = Math.floor(abs / 60);
    var m = abs % 60;
    return 'UTC' + sign + h + (m ? ':' + (m < 10 ? '0' : '') + m : '');
  }

  function tzCheck(code) {
    var off = localOffset();
    var range = code && tzTable[code];
    if (!range) return { level: 'unknown', off: off };
    if (off >= range[0] && off <= range[1]) return { level: 'ok', off: off };
    return { level: 'mismatch', off: off };
  }

  function languages() {
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
    return Array.prototype.filter.call(list, Boolean);
  }

  function speedClass(ms) {
    if (ms < FAST_MS) return 'is-fast';
    if (ms < SLOW_MS) return 'is-mid';
    return 'is-slow';
  }

  function listNames(items) {
    return items.map(function (r) { return r.row.name; }).join(SEP);
  }

  function measure(url) {
    var samples = [];
    var failKind = 'error';
    var chain = Promise.resolve();
    var i;

    for (i = 0; i < ROUNDS; i += 1) {
      chain = chain.then(function () {
        return P.timing(url, null, TIMING_TIMEOUT).then(function (r) {
          if (r.ok) samples.push(r.ms);
          else failKind = r.kind || failKind;
        });
      });
    }

    return chain.then(function () {
      if (!samples.length) return { ok: false, kind: failKind };
      return { ok: true, ms: P.median(samples), samples: samples };
    });
  }

  function probeRow(row) {
    if (row.trace) {
      return P.trace(row.trace, TRACE_TIMEOUT).then(function (res) {
        var exit = res.info && res.info.ip ? {
          ip: res.info.ip,
          loc: (res.info.loc || '').toUpperCase(),
          colo: (res.info.colo || '').toUpperCase()
        } : null;
        return measure(row.timing).then(function (t) {
          return {
            row: row,
            reachable: true,
            ms: t.ok ? t.ms : res.ms,
            exit: exit,
            region: exit ? regionStatus(exit.loc) : { level: 'unknown', label: '—', tagCls: 'tag--muted' }
          };
        });
      }, function (err) {
        return measure(row.timing).then(function (t) {
          return {
            row: row,
            reachable: t.ok,
            ms: t.ok ? t.ms : null,
            kind: t.ok ? null : (err && err.kind) || t.kind || 'error',
            exit: null,
            region: { level: 'unknown', label: '—', tagCls: 'tag--muted' }
          };
        });
      });
    }

    return measure(row.timing).then(function (t) {
      return {
        row: row,
        reachable: t.ok,
        ms: t.ok ? t.ms : null,
        kind: t.ok ? null : t.kind || 'error',
        exit: null,
        region: { level: 'unknown', label: '—', tagCls: 'tag--muted' }
      };
    });
  }

  function renderRow(result, coloMap, refExit) {
    var row = result.row;
    row.node.classList.remove('is-active');

    if (!result.reachable) {
      row.node.classList.add('is-down');
      fill(row.ipCell, [dim('—')]);
      fill(row.coloCell, [dim('—')]);
      fill(row.latCell, [dim('—')]);
      fill(row.regionCell, [dim('—')]);
      fill(row.stateCell, [tag(P.failureText(result.kind), 'tag--bad')]);
      return;
    }

    if (result.exit) {
      var addr = P.el('span', 'mono airow__addr', P.compactIp(result.exit.ip));
      addr.title = result.exit.ip;
      var fam = P.el('span', 'airow__fam', P.isIPv6(result.exit.ip) ? 'IPv6' : 'IPv4');
      var where = P.el('span', 'airow__where', countryLabel(result.exit.loc));
      fill(row.ipCell, [addr, fam, where]);

      var coloText = result.exit.colo || '—';
      if (result.exit.colo && coloMap && coloMap[result.exit.colo]) {
        coloText = result.exit.colo + ' · ' + coloMap[result.exit.colo];
      }
      fill(row.coloCell, [P.el('span', 'mono', coloText)]);
      fill(row.regionCell, [tag(result.region.label, result.region.tagCls)]);
    } else if (row.role === 'reference') {
      fill(row.ipCell, [dim(T('国内参照', 'China ref'))]);
      fill(row.coloCell, [dim('—')]);
      fill(row.regionCell, [tag(T('参照', 'Ref'), 'tag--muted')]);
    } else {
      fill(row.ipCell, [dim(T('Google 节点（不返回 trace）', 'Google edge (no trace)'))]);
      fill(row.coloCell, [dim(T('Google 自建', 'Google edge'))]);
      if (refExit && refExit.loc) {
        var r = regionStatus(refExit.loc);
        fill(row.regionCell, [tag(r.level === 'ok' ? T('按出口支持', 'Likely OK') : T('按出口受限', 'Likely blocked'), r.tagCls)]);
      } else {
        fill(row.regionCell, [dim(T('仅测可达', 'Reachable'))]);
      }
    }

    if (result.ms !== null) {
      var latNode = P.el('span', 'mono ailat ' + speedClass(result.ms), result.ms + ' ms');
      fill(row.latCell, [latNode]);
    } else {
      fill(row.latCell, [dim('—')]);
    }

    fill(row.stateCell, [tag(T('可访问', 'Reachable'), 'tag--ok')]);
  }

  function showVerdict(tone, title, notes) {
    verdict.classList.remove('is-good', 'is-warn', 'is-bad');
    verdict.classList.add(tone);
    verdictTitle.textContent = title;
    verdictNotes.textContent = '';
    notes.forEach(function (text) {
      verdictNotes.appendChild(P.el('p', 'verdict__note', text));
    });
    verdict.hidden = false;
  }

  function finalize(results, coloMap) {
    var traceRow = results.filter(function (r) { return r.row.role === 'exit-probe'; })[0];
    var refExit = traceRow && traceRow.exit ? traceRow.exit : null;

    var googleRows = results.filter(function (r) { return r.row.role === 'google'; });
    var refRows = results.filter(function (r) { return r.row.role === 'reference'; });

    /* 拿到国际出口后，回填 Google 各行的地区参考标签 */
    if (refExit) {
      googleRows.forEach(function (r) {
        if (r.reachable) renderRow(r, coloMap, refExit);
      });
    }

    var up = googleRows.filter(function (r) { return r.reachable; });
    var down = googleRows.filter(function (r) { return !r.reachable; });
    var refUp = refRows.some(function (r) { return r.reachable; });

    var byKey = {};
    results.forEach(function (r) { byKey[r.row.key] = r; });

    var loc = refExit ? refExit.loc : '';
    var reg = regionStatus(loc);
    var tzName = timezoneName();
    var tz = tzCheck(loc);
    var langs = languages();

    if (refExit) {
      var ipSpan = P.el('span', 'mono', refExit.ip);
      var famTag = tag(P.isIPv6(refExit.ip) ? 'IPv6' : 'IPv4', P.isIPv6(refExit.ip) ? 'tag--warn' : 'tag--muted');
      var locTag = tag(countryLabel(loc), reg.tagCls);
      fill(sumExit, [ipSpan, famTag, locTag]);

      if (sumRegion) {
        fill(sumRegion, [
          tag(reg.label, reg.tagCls),
          P.el('span', 'dim', reg.level === 'bad'
            ? T('该地区位于 Google Gemini 官方未开放名单内', 'This country is on Google Gemini\'s unsupported region list')
            : T('位于 Gemini / AI Studio 官方支持地区内（假设 Google 走同一国际出口）', 'Inside Gemini / AI Studio supported regions (assuming Google uses the same international exit)'))
        ]);
      }

      if (sumSelf && visibleIp) {
        var same = P.exitKey(refExit.ip) === P.exitKey(visibleIp);
        fill(sumSelf, [tag(same ? T('与当前出口一致', 'Matches exit') : T('与当前国际出口不同', 'Differs from international exit'), same ? 'tag--ok' : 'tag--warn')]);
      }
    } else {
      fill(sumExit, [dim(T('未读到国际出口 trace', 'Could not read international exit trace'))]);
      if (sumRegion) fill(sumRegion, [dim(T('需先连通国际出口', 'Requires reachable international exit'))]);
    }

    fill(sumTz, [
      P.el('span', 'mono', tzName || T('未知', 'Unknown')),
      P.el('span', 'dim', T('（', ' (') + offsetText(tz.off) + T('）', ')')),
      tz.level === 'mismatch'
        ? tag(T('与出口地区不符', 'Mismatch'), 'tag--warn')
        : (tz.level === 'ok' ? tag(T('与出口地区一致', 'Matches exit'), 'tag--ok') : null)
    ]);

    fill(sumLang, [
      P.el('span', 'mono', langs.slice(0, 3).join(', ') || T('未知', 'Unknown'))
    ]);

    /* IPv6 提示：Google 对 IPv6 优先回退，代理机房 IPv6 段常被判异常或地区偏移 */
    if (v6Box && v6Note) {
      if (refExit && P.isIPv6(refExit.ip)) {
        v6Box.hidden = false;
        v6Note.textContent = T(
          '当前国际出口是 IPv6（' + P.compactIp(refExit.ip) + '）。Google 全系服务默认优先走 IPv6，但代理节点的 IPv6 段经常被 Google GeoIP 识别到错误国家，或整段归类为机房导致 Gemini 提示地区不支持、频繁触发 reCAPTCHA。建议在代理客户端对 google.com / googleapis.com / gemini.google.com 关闭 IPv6 或优先 IPv4。',
          'Your international exit uses IPv6 (' + P.compactIp(refExit.ip) + '). Google services prefer IPv6 by default, yet proxy IPv6 subnets are frequently mis-geolocated or flagged as hosting ranges, causing Gemini region lockouts or CAPTCHA loops. Disable IPv6 for google.com / googleapis.com / gemini.google.com or prefer IPv4.'
        );
      } else {
        v6Box.hidden = true;
      }
    }

    var tone;
    var title;
    var notes = [];
    var conclusionKey = 'consistent';

    if (!up.length) {
      tone = 'is-bad';
      conclusionKey = 'unreachable';
      title = T('Google Gemini 核心入口全部无法访问', 'All Google Gemini endpoints are unreachable');
      notes.push(refUp
        ? T('国内参照 DeepSeek 可访问，说明本地网络正常，但 Google / Gemini 相关域名未被代理接管或线路不通。请确认代理规则覆盖 gemini.google.com、aistudio.google.com 与 generativelanguage.googleapis.com。',
          'The China reference (DeepSeek) is reachable, so your base network works, but Google/Gemini domains are not routed through a working proxy. Ensure your rules cover gemini.google.com, aistudio.google.com and generativelanguage.googleapis.com.')
        : T('连国内参照 DeepSeek 也未能连接，请先排查基础网络连接。',
          'Even the China reference (DeepSeek) failed to connect. Check your basic internet connection first.'));
    } else if (refExit && reg.level === 'bad') {
      tone = 'is-bad';
      conclusionKey = 'unsupported';
      title = T('当前国际出口位于' + nameOf(loc) + '，不在 Gemini 官方支持地区',
        'International exit is in ' + nameOf(loc) + ', not a Gemini supported region');
      notes.push(T('即使 Gemini 网页与 API 能连上，Google 仍会在账号/接口层返回「Gemini isn\'t supported in your country」或 400 FAILED_PRECONDITION（User location is not supported）。尤其是香港、澳门节点，虽然能打开 Google 搜索，但依然被 Gemini 与 AI Studio 封锁。请将 Google AI 相关域名分流到美国、日本、新加坡或台湾等支持地区节点。',
        'Even if Gemini web and API respond, Google blocks requests from ' + nameOf(loc) + ' with "Gemini isn\'t supported in your country" or API error 400 FAILED_PRECONDITION (User location is not supported). Hong Kong and Macau nodes in particular can open Google Search while still being blocked by Gemini and AI Studio. Route Google AI domains to US, Japan, Singapore or Taiwan.'));
    } else if (down.length) {
      tone = 'is-warn';
      conclusionKey = 'restricted';
      title = T('部分 Gemini 入口不可达（' + up.length + ' / ' + googleRows.length + ' 通）',
        'Some Gemini endpoints are unreachable (' + up.length + ' / ' + googleRows.length + ' up)');
      notes.push(T('不可达入口：' + listNames(down) + '。通常是代理规则漏写了某些子域名，导致网页版与 API / NotebookLM 半通。',
        'Unreachable: ' + listNames(down) + '. This usually means your proxy rule list misses one of the Google AI subdomains.'));
    } else if (!refExit) {
      tone = 'is-warn';
      conclusionKey = 'no_trace';
      title = T('6 个 Gemini 入口均可访问，但未读到国际出口地区',
        'All 6 Gemini endpoints are reachable, but international exit region could not be read');
      notes.push(T('Gemini 网页、AI Studio、API 与 NotebookLM 都能连通；因无法读取 Cloudflare 参照出口，请用首页或「网站分流测试」确认 Google 流量所走国家。',
        'Gemini web, AI Studio, API and NotebookLM all connected, but the reference exit trace failed. Use the home lookup or Split routing test to verify your exit country.'));
    } else if (tz.level === 'mismatch') {
      tone = 'is-warn';
      conclusionKey = 'timezone';
      title = T('Gemini 入口全通且出口支持，但浏览器时区与出口地区不符',
        'Gemini endpoints are reachable from a supported exit, but browser time zone mismatches');
      notes.push(T('当前参照出口位于 ' + countryLabel(loc) + '，浏览器时区为 ' + (tzName || '未知') + '（' + offsetText(tz.off) + '）。通常不影响 API 调用，但在新号注册或订阅 Google One AI Pro 时可能增加风控校验。',
        'Reference exit is in ' + countryLabel(loc) + ' while your browser time zone is ' + (tzName || 'unknown') + ' (' + offsetText(tz.off) + '). API calls usually still work, but new signups or Google One AI Pro billing may trigger extra verification.'));
    } else {
      tone = 'is-good';
      conclusionKey = 'consistent';
      title = T('Gemini 全系入口可达，当前出口位于' + nameOf(loc) + '（官方支持地区）',
        'All Gemini endpoints are reachable; exit is in ' + nameOf(loc) + ' (supported region)');
      notes.push(T('Gemini 网页版、AI Studio、Gemini API、NotebookLM 与账号登录入口均正常响应。若仍提示地区不可用，通常是 Google 账号关联地区（Google Play / 付款资料）或代理单独给 googleapis.com 分流到了香港等受限节点。',
        'Gemini web, AI Studio, Gemini API, NotebookLM and Google Accounts all responded. If you still see a region error, check your Google Account country association or whether googleapis.com is routed to a different restricted node (such as Hong Kong).'));
    }

    /* 专门提醒「网页通但 API 不通」与「账号登录不通」两类高频故障 */
    var web = byKey['gemini-web'];
    var api = byKey['gemini-api'];
    var studio = byKey['aistudio'];
    var auth = byKey['google-auth'];

    if (web && api && web.reachable && !api.reachable) {
      notes.push(T('gemini.google.com 可达但 generativelanguage.googleapis.com 不通：网页版能聊，但 Gemini CLI、SDK 与第三方客户端调用 API 会超时。请把 googleapis.com 加入同一代理规则。',
        'gemini.google.com is reachable while generativelanguage.googleapis.com is not: web chat works, but Gemini CLI, SDKs and API clients will time out. Add googleapis.com to the same proxy rule.'));
    } else if (web && api && !web.reachable && api.reachable) {
      notes.push(T('Gemini API 可达但 gemini.google.com 打不开：API 调用正常，网页对话无法加载。',
        'Gemini API connects while gemini.google.com fails: API calls work, but the web app cannot load.'));
    }
    if (studio && !studio.reachable && up.length) {
      notes.push(T('aistudio.google.com 不可达：无法在 Google AI Studio 申请或管理 API Key，也无法使用免费额度调试模型。',
        'aistudio.google.com is unreachable: you cannot create or manage Gemini API keys in Google AI Studio.'));
    }
    if (auth && !auth.reachable && up.length) {
      notes.push(T('accounts.google.com 不可达：即使 Gemini 首页能打开，也会卡在 Google 账号登录跳转。',
        'accounts.google.com is unreachable: sign-in redirects will hang even if Gemini loads.'));
    }

    showVerdict(tone, title, notes);

    if (history) {
      var toneMap = { 'is-good': 'ok', 'is-warn': 'warn', 'is-bad': 'leak' };
      history.add({
        kind: 'ai',
        conclusion: conclusionKey,
        ips: refExit ? [refExit.ip] : [],
        countries: loc ? [loc] : [],
        key: refExit ? P.exitKey(refExit.ip) : '',
        tone: toneMap[tone] || 'warn'
      });
    }

    progress.textContent = T(
      '检测完成：' + googleRows.length + ' 个 Google / Gemini 入口中可访问 ' + up.length + ' 个' + (refExit ? '，参照国际出口 ' + refExit.ip + '（' + nameOf(loc) + '）。' : '。'),
      'Done: ' + up.length + ' / ' + googleRows.length + ' Google / Gemini endpoints reachable' + (refExit ? ', reference exit ' + refExit.ip + ' (' + nameOf(loc) + ').' : '.')
    );
  }

  function reset() {
    verdict.hidden = true;
    if (v6Box) v6Box.hidden = true;
    rows.forEach(function (row) {
      row.node.classList.remove('is-active', 'is-down', 'is-noexit');
      fill(row.ipCell, [dim(T('等待中', 'Waiting'))]);
      fill(row.coloCell, [dim('—')]);
      fill(row.latCell, [dim('—')]);
      fill(row.regionCell, [dim('—')]);
      fill(row.stateCell, [dim(T('排队中', 'Queued'))]);
    });
    fill(sumExit, [dim(T('检测中…', 'Checking…'))]);
    if (sumRegion) fill(sumRegion, [dim(T('检测中…', 'Checking…'))]);
    if (sumSelf) fill(sumSelf, []);
    fill(sumTz, [P.el('span', 'mono', timezoneName() || T('未知', 'Unknown')), P.el('span', 'dim', T('（', ' (') + offsetText(localOffset()) + T('）', ')'))]);
    fill(sumLang, [P.el('span', 'mono', languages().slice(0, 3).join(', ') || T('未知', 'Unknown'))]);
  }

  function run() {
    if (running) return;
    running = true;
    runButton.disabled = true;
    runButton.textContent = T('检测中…', 'Checking…');
    reset();
    progress.textContent = T('正在检测：已完成 0 / ' + rows.length + ' 项…', 'Checking: 0 / ' + rows.length + ' items done…');

    var colos = P.iata(iataUrl);
    var queue = P.queue(LANES);
    var done = 0;

    var jobs = rows.map(function (row) {
      return queue.add(function () {
        row.node.classList.add('is-active');
        fill(row.stateCell, [dim(T('检测中…', 'Checking…'))]);
        return probeRow(row);
      }).then(function (result) {
        return colos.then(function (map) {
          renderRow(result, map, null);
          done += 1;
          progress.textContent = T('正在检测：已完成 ', 'Checking: ') + done + ' / ' + rows.length + T(' 项…', ' items done…');
          return result;
        });
      });
    });

    Promise.all([Promise.all(jobs), colos]).then(function (pair) {
      finalize(pair[0], pair[1]);
    }).catch(function () {
      showVerdict('is-warn', T('检测没有正常完成', 'The check did not finish'), [T('页面脚本出错，请刷新后重试。', 'The page script failed. Reload and try again.')]);
      progress.textContent = T('检测中断。', 'Check interrupted.');
    }).then(function () {
      running = false;
      runButton.disabled = false;
      runButton.textContent = T('重新检测', 'Run again');
    });
  }

  runButton.addEventListener('click', run);
  run();
})();
