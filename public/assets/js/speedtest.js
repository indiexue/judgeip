/* JudgeIP — 轻量网络测速（浏览器直连 Cloudflare speed.cloudflare.com/__down & __up）。
   测量空闲延迟与抖动、自适应梯度下载、下载负载延迟、自适应梯度上传、上传负载延迟，
   无内联样式变更（进度与曲线均通过 SVG 属性渲染），支持 SPA 切换自动中止请求与导出报告。 */
(function () {
  'use strict';

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };

  function isFinitePos(v) {
    return typeof v === 'number' && isFinite(v) && v >= 0;
  }

  function median(list) {
    var nums = (list || []).filter(isFinitePos).sort(function (a, b) { return a - b; });
    if (!nums.length) return null;
    var mid = Math.floor(nums.length / 2);
    return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  }

  /* P90 或加权高分位，能更真实反映稳定饱和速率，避免首包慢启动拖低均速 */
  function percentile(list, p) {
    var nums = (list || []).filter(isFinitePos).sort(function (a, b) { return a - b; });
    if (!nums.length) return null;
    if (nums.length === 1) return nums[0];
    var idx = Math.min(nums.length - 1, Math.max(0, Math.round((nums.length - 1) * p)));
    return nums[idx];
  }

  /* RFC 3550 近似抖动：相邻延迟样本差值的平均绝对偏差 */
  function calcJitter(samples) {
    var nums = (samples || []).filter(isFinitePos);
    if (nums.length < 2) return 0;
    var sum = 0;
    for (var i = 1; i < nums.length; i++) {
      sum += Math.abs(nums[i] - nums[i - 1]);
    }
    return sum / (nums.length - 1);
  }

  function bytesToMbps(bytes, ms) {
    if (!isFinitePos(bytes) || !isFinitePos(ms) || ms <= 0) return 0;
    return (bytes * 8) / (ms * 1000);
  }

  function formatMbps(v) {
    if (!isFinitePos(v)) return '--';
    if (v >= 100) return v.toFixed(0);
    if (v >= 10) return v.toFixed(1);
    return v.toFixed(2);
  }

  function formatBytes(bytes) {
    if (!isFinitePos(bytes) || bytes === 0) return '0 B';
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
    if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return Math.round(bytes) + ' B';
  }

  /* 根据下载/上传/空闲延迟/抖动/负载延迟评估四个常见场景 */
  function evaluateSuitability(metrics) {
    var down = metrics.downMbps || 0;
    var up = metrics.upMbps || 0;
    var ping = isFinitePos(metrics.idlePing) ? metrics.idlePing : 999;
    var jitter = isFinitePos(metrics.jitter) ? metrics.jitter : 999;
    var loaded = isFinitePos(metrics.loadedPing) ? metrics.loadedPing : ping;
    var bloat = Math.max(0, loaded - ping);

    var browse;
    if (down >= 25 && ping <= 120) {
      browse = { level: 'good', badge: T('流畅', 'Great'), note: T('网页加载、图片渲染与云文档同步都很顺畅。', 'Fast page loads, media rendering and cloud docs.') };
    } else if (down >= 5 && ping <= 260) {
      browse = { level: 'ok', badge: T('可用', 'Good'), note: T('常规网页与办公足够，大图或大附件打开会稍慢。', 'Fine for everyday browsing; large assets may load slower.') };
    } else {
      browse = { level: 'bad', badge: T('偏慢', 'Slow'), note: T('带宽较低或延迟较高，打开复杂页面可能等待较久。', 'Low throughput or high RTT may cause noticeable page waits.') };
    }

    var stream;
    if (down >= 40) {
      stream = { level: 'good', badge: T('4K 无压力', '4K Ready'), note: T('可稳定支撑 4K HDR / 高码率流媒体与多设备同时播放。', 'Handles 4K HDR streaming smoothly, even across multiple devices.') };
    } else if (down >= 20) {
      stream = { level: 'ok', badge: T('支持 4K/1080p', '1080p / 4K'), note: T('单台设备 1080p 流畅，多数平台 4K 基本可播。', 'Smooth 1080p; single-device 4K works on most platforms.') };
    } else if (down >= 8) {
      stream = { level: 'warn', badge: T('建议 1080p', '1080p Only'), note: T('适合 720p–1080p，切 4K 容易出现缓冲。', 'Best at 720p–1080p; 4K streams are likely to buffer.') };
    } else {
      stream = { level: 'bad', badge: T('易缓冲', 'Buffering'), note: T('下载带宽不足 8 Mbps，高清视频可能频繁加载。', 'Below 8 Mbps; HD video may pause to buffer.') };
    }

    var call;
    if (down >= 10 && up >= 10 && ping <= 100 && jitter <= 20) {
      call = { level: 'good', badge: T('清晰稳定', 'Great'), note: T('高清双向视频会议与屏幕共享延迟低、画面稳。', 'HD two-way video calls and screen sharing stay crisp.') };
    } else if (down >= 5 && up >= 3 && ping <= 180 && jitter <= 45) {
      call = { level: 'ok', badge: T('基本流畅', 'Good'), note: T('语音和标清/720p 视频会议可用，高负载时偶有波动。', 'Voice and 720p calls work well; heavy traffic may cause hiccups.') };
    } else {
      call = { level: 'bad', badge: T('易卡顿', 'Unstable'), note: T('上传偏低或延迟/抖动偏高，会议中建议关闭高清视频。', 'Low upload or high latency/jitter; audio-only is safer.') };
    }

    var game;
    if (ping <= 55 && jitter <= 12 && bloat <= 40) {
      game = { level: 'good', badge: T('优秀', 'Great'), note: T('低延迟且满载不易抖动，适合竞技类实时联机。', 'Low RTT and minimal bufferbloat for responsive real-time play.') };
    } else if (ping <= 110 && jitter <= 25 && bloat <= 100) {
      game = { level: 'ok', badge: T('良好', 'Good'), note: T('多数联机游戏可正常游玩，满载下载时注意排队延迟。', 'Playable for most titles; avoid heavy background downloads.') };
    } else if (ping <= 180) {
      game = { level: 'warn', badge: T('一般', 'Fair'), note: T('延迟或负载膨胀偏高，动作/FPS 游戏手感会受影响。', 'Elevated ping or bufferbloat may affect fast-paced games.') };
    } else {
      game = { level: 'bad', badge: T('延迟过高', 'High Ping'), note: T('高延迟或明显丢包/抖动，不适合对实时性敏感的联机。', 'High RTT or jitter makes real-time gaming sluggish.') };
    }

    var summaryLevel = 'ok';
    var summaryTitle;
    var summaryNote;
    if (down >= 100 && up >= 20 && ping <= 60 && bloat <= 50) {
      summaryLevel = 'ok';
      summaryTitle = T('高速低延迟线路', 'Fast, Low-Latency Connection');
      summaryNote = T(
        '下载 ' + formatMbps(down) + ' Mbps、上传 ' + formatMbps(up) + ' Mbps、空闲延迟 ' + Math.round(ping) + ' ms，大流量与实时交互场景均可从容应对。',
        formatMbps(down) + ' Mbps down, ' + formatMbps(up) + ' Mbps up, ' + Math.round(ping) + ' ms idle RTT — ready for heavy downloads and real-time apps.'
      );
    } else if (down >= 25 && up >= 5 && ping <= 150) {
      summaryLevel = 'ok';
      summaryTitle = T('日常使用表现良好', 'Solid Everyday Connection');
      summaryNote = T(
        '下载 ' + formatMbps(down) + ' Mbps、上传 ' + formatMbps(up) + ' Mbps、空闲延迟 ' + Math.round(ping) + ' ms，满足 4K 播放与常规视频会议。',
        formatMbps(down) + ' Mbps down, ' + formatMbps(up) + ' Mbps up, ' + Math.round(ping) + ' ms idle RTT — well suited for streaming and calls.'
      );
    } else {
      summaryLevel = 'warn';
      summaryTitle = T('带宽或延迟存在瓶颈', 'Bandwidth or Latency Bottleneck');
      summaryNote = T(
        '下载 ' + formatMbps(down) + ' Mbps、上传 ' + formatMbps(up) + ' Mbps、空闲延迟 ' + Math.round(ping) + ' ms；如正经由代理，可切换更近节点再测。',
        formatMbps(down) + ' Mbps down, ' + formatMbps(up) + ' Mbps up, ' + Math.round(ping) + ' ms idle RTT. Try a closer node if using a proxy.'
      );
    }

    return {
      browse: browse,
      stream: stream,
      call: call,
      game: game,
      summary: { level: summaryLevel, title: summaryTitle, note: summaryNote }
    };
  }

  function buildPolylinePoints(values, width, height) {
    var pts = (values || []).filter(isFinitePos);
    if (!pts.length) return '';
    var maxVal = Math.max.apply(null, pts.concat([10]));
    if (pts.length === 1) {
      var ySingle = Math.round(height - 10 - (pts[0] / maxVal) * (height - 20));
      return '0,' + ySingle + ' ' + width + ',' + ySingle;
    }
    var step = width / (pts.length - 1);
    return pts.map(function (v, idx) {
      var x = Math.round(idx * step);
      var y = Math.round(height - 10 - (v / maxVal) * (height - 20));
      return x + ',' + y;
    }).join(' ');
  }

  function formatReport(state) {
    var lines = [];
    lines.push('JudgeIP Speed Test Report');
    lines.push('Download: ' + formatMbps(state.downMbps) + ' Mbps');
    lines.push('Upload: ' + formatMbps(state.upMbps) + ' Mbps');
    lines.push('Idle Latency: ' + (isFinitePos(state.idlePing) ? state.idlePing.toFixed(1) + ' ms' : 'N/A') + ' (Jitter ' + (isFinitePos(state.jitter) ? state.jitter.toFixed(1) + ' ms' : 'N/A') + ')');
    lines.push('Loaded Latency: Down ' + (isFinitePos(state.downLoadedPing) ? state.downLoadedPing.toFixed(1) + ' ms' : 'N/A') + ' / Up ' + (isFinitePos(state.upLoadedPing) ? state.upLoadedPing.toFixed(1) + ' ms' : 'N/A'));
    if (state.meta && state.meta.colo) {
      lines.push('Cloudflare Edge: ' + state.meta.colo + (state.meta.city ? ' (' + state.meta.city + ')' : ''));
    }
    if (state.meta && (state.meta.ip || state.meta.asn)) {
      lines.push('Observed Network: ' + [state.meta.ip, state.meta.asn ? 'AS' + state.meta.asn : ''].filter(Boolean).join(' · '));
    }
    lines.push('Transferred: ' + formatBytes(state.totalBytes) + ' in ' + ((state.elapsedMs || 0) / 1000).toFixed(1) + ' s');
    return lines.join('\n');
  }

  window.JudgeSpeedtest = {
    median: median,
    percentile: percentile,
    calcJitter: calcJitter,
    bytesToMbps: bytesToMbps,
    formatMbps: formatMbps,
    formatBytes: formatBytes,
    evaluateSuitability: evaluateSuitability,
    buildPolylinePoints: buildPolylinePoints,
    formatReport: formatReport
  };

  var root = document.getElementById('speedtest');
  if (!root) return;

  var DOWN_URL = root.getAttribute('data-down') || 'https://speed.cloudflare.com/__down';
  var UP_URL = root.getAttribute('data-up') || 'https://speed.cloudflare.com/__up';
  var P = window.IpcxProbe;

  var dotEl = root.querySelector('[data-spd-dot]');
  var phaseEl = root.querySelector('[data-spd-phase]');
  var startBtn = root.querySelector('[data-spd-start]');
  var stopBtn = root.querySelector('[data-spd-stop]');
  var copyBtn = root.querySelector('[data-spd-copy]');
  var barEl = root.querySelector('[data-spd-bar]');
  var downEl = root.querySelector('[data-spd-down]');
  var downSubEl = root.querySelector('[data-spd-down-sub]');
  var upEl = root.querySelector('[data-spd-up]');
  var upSubEl = root.querySelector('[data-spd-up-sub]');
  var pingEl = root.querySelector('[data-spd-ping]');
  var jitterEl = root.querySelector('[data-spd-jitter]');
  var loadedEl = root.querySelector('[data-spd-loaded]');
  var loadedSubEl = root.querySelector('[data-spd-loaded-sub]');
  var lineDownEl = root.querySelector('[data-spd-line-down]');
  var lineUpEl = root.querySelector('[data-spd-line-up]');
  var errorBox = root.querySelector('[data-spd-error]');
  var errorText = root.querySelector('[data-spd-error-text]');
  var verdictEl = root.querySelector('[data-spd-verdict]');
  var verdictTitle = root.querySelector('[data-spd-verdict-title]');
  var verdictNote = root.querySelector('[data-spd-verdict-note]');
  var coloEl = root.querySelector('[data-spd-colo]');
  var netEl = root.querySelector('[data-spd-net]');
  var latDetailEl = root.querySelector('[data-spd-lat-detail]');
  var transferEl = root.querySelector('[data-spd-transfer]');

  var activeRun = null;
  var lastState = null;

  function nowMs() {
    return window.performance && performance.now ? performance.now() : Date.now();
  }

  function setProgress(pct) {
    if (!barEl) return;
    var clamped = Math.max(0, Math.min(100, Math.round(pct)));
    barEl.setAttribute('width', String(clamped));
  }

  function setStatus(state, text) {
    if (dotEl) dotEl.setAttribute('data-state', state);
    if (phaseEl) phaseEl.textContent = text;
  }

  function showError(msg) {
    if (!errorBox || !errorText) return;
    errorText.textContent = msg;
    errorBox.hidden = !msg;
  }

  function updateChart(downSamples, upSamples) {
    if (lineDownEl) lineDownEl.setAttribute('points', buildPolylinePoints(downSamples, 600, 120));
    if (lineUpEl) lineUpEl.setAttribute('points', buildPolylinePoints(upSamples, 600, 120));
  }

  function extractCfMeta(headers, meta) {
    if (!headers || !headers.get) return;
    var colo = headers.get('cf-meta-colo');
    var ip = headers.get('cf-meta-ip');
    var asn = headers.get('cf-meta-asn');
    var city = headers.get('cf-meta-city');
    var country = headers.get('cf-meta-country');
    if (colo) meta.colo = colo;
    if (ip) meta.ip = ip;
    if (asn) meta.asn = asn;
    if (city) meta.city = city;
    if (country) meta.country = country;
  }

  function renderMeta(meta) {
    if (coloEl && meta.colo) {
      var cityLabel = meta.city || (P && P.coloCity ? P.coloCity(meta.colo) : '');
      var pieces = [meta.colo];
      if (cityLabel) pieces.push(cityLabel);
      if (meta.country) pieces.push(meta.country);
      coloEl.textContent = pieces.join(' · ');
    }
    if (netEl && (meta.ip || meta.asn)) {
      netEl.textContent = [meta.ip, meta.asn ? 'AS' + meta.asn : ''].filter(Boolean).join(' · ');
    }
  }

  function probeSingleLatency(signal, meta) {
    var t0 = nowMs();
    var url = DOWN_URL + '?bytes=0&measId=' + Math.random().toString(36).slice(2);
    return window.fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: signal
    }).then(function (res) {
      extractCfMeta(res.headers, meta);
      return res.arrayBuffer().then(function () {
        var rtt = nowMs() - t0;
        /* Server-Timing 里 cfRequestDuration 是机房内处理耗时，扣除后更接近真实网络 RTT */
        var st = res.headers.get('server-timing') || '';
        var m = /cfRequestDuration;dur=([\d.]+)/.exec(st);
        if (m) {
          var srv = parseFloat(m[1]);
          if (isFinite(srv) && srv > 0 && srv < rtt) rtt = Math.max(1, rtt - srv);
        }
        return rtt;
      });
    });
  }

  function runDownloadChunk(bytes, signal, meta) {
    var t0 = nowMs();
    var url = DOWN_URL + '?bytes=' + bytes + '&measId=' + Math.random().toString(36).slice(2);
    return window.fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: signal
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      extractCfMeta(res.headers, meta);
      var ttfb = nowMs();
      return res.arrayBuffer().then(function (buf) {
        var elapsed = Math.max(1, nowMs() - ttfb);
        var total = Math.max(1, nowMs() - t0);
        var actualBytes = buf.byteLength || bytes;
        /* 大块传输排除首字节等待更准确；极快返回时用总耗时防止除数过小虚高 */
        var effectiveMs = elapsed >= 40 ? elapsed : total;
        return { bytes: actualBytes, ms: effectiveMs, mbps: bytesToMbps(actualBytes, effectiveMs) };
      });
    });
  }

  function makePayload(bytes) {
    var arr = new Uint8Array(bytes);
    /* 填非零确定字节，避免中间压缩把纯 0 压成极小包导致上传虚高 */
    for (var i = 0; i < bytes; i += 257) {
      arr[i] = (i * 31 + 17) & 255;
    }
    return arr;
  }

  function runUploadChunk(bytes, signal) {
    var body = makePayload(bytes);
    var t0 = nowMs();
    var url = UP_URL + '?measId=' + Math.random().toString(36).slice(2);
    return window.fetch(url, {
      method: 'POST',
      body: body,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: signal
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text().then(function () {
        var elapsed = Math.max(1, nowMs() - t0);
        return { bytes: bytes, ms: elapsed, mbps: bytesToMbps(bytes, elapsed) };
      });
    });
  }

  function startLoadedPings(run, bucket) {
    var alive = true;
    function tick() {
      if (!alive || run.aborted) return;
      probeSingleLatency(run.controller.signal, run.meta).then(function (rtt) {
        if (!alive || run.aborted) return;
        bucket.push(rtt);
        window.setTimeout(tick, 320);
      }, function () {
        if (!alive || run.aborted) return;
        window.setTimeout(tick, 450);
      });
    }
    window.setTimeout(tick, 180);
    return function stop() { alive = false; };
  }

  function renderSuitability(fit) {
    var badgeClass = {
      good: 'tag tag--ok',
      ok: 'tag tag--ok',
      warn: 'tag tag--warn',
      bad: 'tag tag--bad'
    };
    ['browse', 'stream', 'call', 'game'].forEach(function (key) {
      var card = root.querySelector('[data-fit-key="' + key + '"]');
      if (!card || !fit[key]) return;
      var badge = card.querySelector('[data-fit-badge]');
      var note = card.querySelector('[data-fit-note]');
      if (badge) {
        badge.className = badgeClass[fit[key].level] || 'tag tag--muted';
        badge.textContent = fit[key].badge;
      }
      if (note) note.textContent = fit[key].note;
    });
    if (verdictEl && verdictTitle && verdictNote && fit.summary) {
      verdictEl.hidden = false;
      verdictEl.classList.remove('is-ok', 'is-warn');
      verdictEl.classList.add(fit.summary.level === 'ok' ? 'is-ok' : 'is-warn');
      verdictTitle.textContent = fit.summary.title;
      verdictNote.textContent = fit.summary.note;
    }
  }

  function resetUi() {
    showError('');
    if (verdictEl) verdictEl.hidden = true;
    if (copyBtn) copyBtn.hidden = true;
    if (downEl) downEl.textContent = '--';
    if (downSubEl) downSubEl.textContent = T('准备中…', 'Preparing…');
    if (upEl) upEl.textContent = '--';
    if (upSubEl) upSubEl.textContent = T('等待下载完成', 'Waiting for download');
    if (pingEl) pingEl.textContent = '--';
    if (jitterEl) jitterEl.textContent = T('抖动 -- ms', 'Jitter -- ms');
    if (loadedEl) loadedEl.textContent = '--';
    if (loadedSubEl) loadedSubEl.textContent = T('下载 -- / 上传 --', 'Down -- / Up --');
    if (latDetailEl) latDetailEl.textContent = T('测速中…', 'Measuring…');
    if (transferEl) transferEl.textContent = T('测速中…', 'Measuring…');
    updateChart([], []);
    setProgress(2);
  }

  function setBusy(busy) {
    if (startBtn) {
      startBtn.disabled = busy;
      startBtn.textContent = busy ? T('测速中…', 'Testing…') : (lastState ? T('重新测速', 'Test again') : T('开始测速', 'Start test'));
    }
    if (stopBtn) stopBtn.hidden = !busy;
  }

  function abortActive(quiet) {
    if (!activeRun) return;
    activeRun.aborted = true;
    try { activeRun.controller.abort(); } catch (e) { /* ignore */ }
    activeRun = null;
    setBusy(false);
    if (!quiet) {
      setStatus('idle', T('已中止测速', 'Test stopped'));
    }
  }

  async function runSpeedtest() {
    abortActive(true);
    resetUi();

    var run = {
      aborted: false,
      controller: window.AbortController ? new AbortController() : { signal: undefined, abort: function () {} },
      meta: {},
      startedAt: nowMs(),
      totalBytes: 0
    };
    activeRun = run;
    setBusy(true);

    var idleSamples = [];
    var downSamples = [];
    var upSamples = [];
    var downLoadedSamples = [];
    var upLoadedSamples = [];

    try {
      /* 阶段 1：空闲延迟 + 抖动（第 1 次热身建连不计入，取后 7 次） */
      setStatus('running', T('第 1/3 步 · 正在测量空闲延迟与抖动…', 'Step 1/3 · Measuring idle latency & jitter…'));
      await probeSingleLatency(run.controller.signal, run.meta);
      if (run.aborted) return;
      renderMeta(run.meta);

      for (var i = 0; i < 7; i++) {
        if (run.aborted) return;
        var rtt = await probeSingleLatency(run.controller.signal, run.meta);
        idleSamples.push(rtt);
        var curMed = median(idleSamples);
        var curJit = calcJitter(idleSamples);
        if (pingEl && curMed !== null) pingEl.textContent = curMed.toFixed(0);
        if (jitterEl) jitterEl.textContent = T('抖动 ' + curJit.toFixed(1) + ' ms', 'Jitter ' + curJit.toFixed(1) + ' ms');
        setProgress(5 + ((i + 1) / 7) * 15);
      }
      renderMeta(run.meta);

      var idlePing = median(idleSamples);
      var jitter = calcJitter(idleSamples);

      /* 阶段 2：自适应梯度下载 + 并发负载延迟 */
      setStatus('running', T('第 2/3 步 · 正在测量下载带宽与负载延迟…', 'Step 2/3 · Measuring download & loaded latency…'));
      var stopDownPings = startLoadedPings(run, downLoadedSamples);
      var downPlan = [250000, 1000000, 4000000, 8000000, 10000000, 10000000];
      var downStart = nowMs();

      try {
        for (var d = 0; d < downPlan.length; d++) {
          if (run.aborted) return;
          /* 慢速线路避免等待过久：下载阶段超过 9 秒直接收尾 */
          if (d >= 2 && nowMs() - downStart > 9000) break;
          var dRes = await runDownloadChunk(downPlan[d], run.controller.signal, run.meta);
          run.totalBytes += dRes.bytes;
          downSamples.push(dRes.mbps);
          var curDown = percentile(downSamples, 0.85);
          if (downEl) downEl.textContent = formatMbps(curDown);
          if (downSubEl) downSubEl.textContent = T('峰值 ' + formatMbps(Math.max.apply(null, downSamples)) + ' Mbps', 'Peak ' + formatMbps(Math.max.apply(null, downSamples)) + ' Mbps');
          var curDL = median(downLoadedSamples);
          if (curDL !== null && loadedEl) {
            loadedEl.textContent = curDL.toFixed(0);
            if (loadedSubEl) loadedSubEl.textContent = T('下载 ' + curDL.toFixed(0) + ' ms / 上传 --', 'Down ' + curDL.toFixed(0) + ' ms / Up --');
          }
          updateChart(downSamples, upSamples);
          setProgress(20 + ((d + 1) / downPlan.length) * 40);
          /* 如果 1MB 都跑了超过 2.5 秒，说明带宽 < 4 Mbps，不继续下 8MB/10MB */
          if (d === 1 && dRes.ms > 2500) break;
        }
      } finally {
        stopDownPings();
      }
      if (run.aborted) return;

      var downMbps = percentile(downSamples, 0.85) || 0;
      var downLoadedPing = median(downLoadedSamples);

      /* 阶段 3：自适应梯度上传 + 并发负载延迟 */
      setStatus('running', T('第 3/3 步 · 正在测量上传带宽与负载延迟…', 'Step 3/3 · Measuring upload & loaded latency…'));
      if (upSubEl) upSubEl.textContent = T('测试中…', 'Measuring…');
      var stopUpPings = startLoadedPings(run, upLoadedSamples);
      var upPlan = [150000, 500000, 1500000, 3000000, 4000000];
      var upStart = nowMs();

      try {
        for (var u = 0; u < upPlan.length; u++) {
          if (run.aborted) return;
          if (u >= 2 && nowMs() - upStart > 8500) break;
          var uRes = await runUploadChunk(upPlan[u], run.controller.signal);
          run.totalBytes += uRes.bytes;
          upSamples.push(uRes.mbps);
          var curUp = percentile(upSamples, 0.85);
          if (upEl) upEl.textContent = formatMbps(curUp);
          if (upSubEl) upSubEl.textContent = T('峰值 ' + formatMbps(Math.max.apply(null, upSamples)) + ' Mbps', 'Peak ' + formatMbps(Math.max.apply(null, upSamples)) + ' Mbps');
          var curUL = median(upLoadedSamples);
          if (loadedSubEl) {
            loadedSubEl.textContent = T(
              '下载 ' + (downLoadedPing !== null ? downLoadedPing.toFixed(0) + ' ms' : '--') + ' / 上传 ' + (curUL !== null ? curUL.toFixed(0) + ' ms' : '--'),
              'Down ' + (downLoadedPing !== null ? downLoadedPing.toFixed(0) + ' ms' : '--') + ' / Up ' + (curUL !== null ? curUL.toFixed(0) + ' ms' : '--')
            );
          }
          updateChart(downSamples, upSamples);
          setProgress(60 + ((u + 1) / upPlan.length) * 38);
          if (u === 1 && uRes.ms > 2500) break;
        }
      } finally {
        stopUpPings();
      }
      if (run.aborted) return;

      var upMbps = percentile(upSamples, 0.85) || 0;
      var upLoadedPing = median(upLoadedSamples);
      var worstLoaded = Math.max(downLoadedPing || 0, upLoadedPing || 0) || idlePing;
      var elapsedMs = nowMs() - run.startedAt;

      if (loadedEl && isFinitePos(worstLoaded)) loadedEl.textContent = worstLoaded.toFixed(0);
      if (latDetailEl) {
        latDetailEl.textContent = [
          T('空闲 ', 'Idle ') + (idlePing !== null ? idlePing.toFixed(1) + ' ms' : '--'),
          T('下载负载 ', 'Down ') + (downLoadedPing !== null ? downLoadedPing.toFixed(1) + ' ms' : '--'),
          T('上传负载 ', 'Up ') + (upLoadedPing !== null ? upLoadedPing.toFixed(1) + ' ms' : '--')
        ].join(' · ');
      }
      if (transferEl) {
        transferEl.textContent = formatBytes(run.totalBytes) + ' · ' + (elapsedMs / 1000).toFixed(1) + ' s';
      }

      lastState = {
        downMbps: downMbps,
        upMbps: upMbps,
        idlePing: idlePing,
        jitter: jitter,
        downLoadedPing: downLoadedPing,
        upLoadedPing: upLoadedPing,
        loadedPing: worstLoaded,
        meta: run.meta,
        totalBytes: run.totalBytes,
        elapsedMs: elapsedMs
      };

      renderSuitability(evaluateSuitability(lastState));
      setProgress(100);
      setStatus('done', T('测速完成 · 共耗时 ' + (elapsedMs / 1000).toFixed(1) + ' 秒', 'Finished in ' + (elapsedMs / 1000).toFixed(1) + ' s'));
      if (copyBtn) copyBtn.hidden = false;
    } catch (err) {
      if (run.aborted) return;
      setStatus('error', T('测速失败', 'Speed test failed'));
      showError(T(
        '无法连接到 speed.cloudflare.com（可能是网络受限、代理阻断或浏览器扩展拦截）。请检查网络后重试。',
        'Could not reach speed.cloudflare.com (blocked by network, proxy or extension). Check connectivity and try again.'
      ));
    } finally {
      if (activeRun === run) {
        activeRun = null;
        setBusy(false);
      }
    }
  }

  if (startBtn) startBtn.addEventListener('click', runSpeedtest);
  if (stopBtn) stopBtn.addEventListener('click', function () { abortActive(false); });
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      if (!lastState) return;
      var text = formatReport(lastState);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          copyBtn.textContent = T('已复制', 'Copied');
          window.setTimeout(function () { copyBtn.textContent = T('复制测速报告', 'Copy report'); }, 1600);
        }, function () {});
      }
    });
  }

  function onBeforeSwap() {
    abortActive(true);
    document.removeEventListener('judgeip:before-swap', onBeforeSwap);
  }
  document.addEventListener('judgeip:before-swap', onBeforeSwap);
})();
