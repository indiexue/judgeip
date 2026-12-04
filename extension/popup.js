/* JudgeIP 弹窗逻辑：调 /api/v1/verdict 检测当前出口 IP 并渲染评分与关键信号。
   零权限请求——只访问 judgeip.com 的公开 API，不读取任何浏览数据。 */
(function () {
  'use strict';

  var API = 'https://judgeip.com/api/v1/verdict?ip=me';
  var SITE = 'https://judgeip.com';

  // —— 极简 i18n：根据浏览器语言选中英 ——
  var zh = (navigator.language || 'zh').toLowerCase().indexOf('zh') === 0;
  var STR = {
    tagline: zh ? 'IP 纯净度检测' : 'IP Purity Check',
    loading: zh ? '正在多源聚合检测…' : 'Aggregating multiple sources…',
    errorFetch: zh ? '检测失败，请检查网络后重试' : 'Check failed. Check your network and retry.',
    retry: zh ? '重新检测' : 'Retry',
    refresh: zh ? '重新检测' : 'Re-check',
    fullReport: zh ? '查看完整报告 ›' : 'Full report ›',
    copyIp: zh ? '复制 IP' : 'Copy IP',
    copied: zh ? '已复制' : 'Copied',
    powered: zh ? '多源证据 · judgeip.com' : 'Multi-source evidence · judgeip.com',
    openSite: zh ? '打开网站' : 'Open site',
    riskLow: zh ? '低风险' : 'Low risk',
    riskWarn: zh ? '需谨慎' : 'Caution',
    riskHigh: zh ? '高风险' : 'High risk',
    riskUnknown: zh ? '覆盖有限' : 'Limited data',
    sigType: zh ? '网络类型' : 'Network type',
    sigProxy: zh ? '代理 / VPN' : 'Proxy / VPN',
    sigThreat: zh ? '信誉威胁' : 'Reputation threat',
    sigNative: zh ? '原生 / 广播' : 'Native / broadcast',
    typeDatacenter: zh ? '数据中心' : 'Datacenter',
    typeResidential: zh ? '住宅宽带' : 'Residential',
    typeBusiness: zh ? '商业网络' : 'Business',
    typeMobile: zh ? '移动网络' : 'Mobile',
    typeUnknown: zh ? '未知' : 'Unknown',
    yes: zh ? '是' : 'Yes',
    no: zh ? '否' : 'No',
    detected: zh ? '检测到' : 'Detected',
    notDetected: zh ? '未检测到' : 'Not detected',
    threatFound: zh ? '有威胁标记' : 'Threat flagged',
    threatClean: zh ? '未见威胁' : 'No threat',
    native: zh ? '原生 IP' : 'Native',
    broadcast: zh ? '广播/租用' : 'Broadcast/leased',
    unknown: zh ? '未知' : 'Unknown'
  };

  function t(key) { return STR[key] != null ? STR[key] : key; }

  // 应用静态文案
  function applyI18n() {
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }
    var titled = document.querySelectorAll('[data-i18n-title]');
    for (var j = 0; j < titled.length; j++) {
      titled[j].title = t(titled[j].getAttribute('data-i18n-title'));
    }
    document.title = 'JudgeIP';
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
  }

  function show(id) {
    var states = ['state-loading', 'state-error', 'state-result'];
    for (var i = 0; i < states.length; i++) {
      document.getElementById(states[i]).hidden = states[i] !== id;
    }
  }

  function scoreColor(score) {
    if (score == null) return 'var(--muted)';
    if (score >= 80) return 'var(--green-bright)';
    if (score >= 60) return 'var(--amber)';
    return 'var(--red)';
  }

  function riskMeta(level, score) {
    if (level === 'high') return { cls: 'badge-high', label: t('riskHigh') };
    if (level === 'low') return { cls: 'badge-low', label: t('riskLow') };
    if (level === 'unknown') return { cls: 'badge-unknown', label: t('riskUnknown') };
    // verdict API 只给 high/low/unknown；中等分用 warn
    if (score != null && score < 70) return { cls: 'badge-warn', label: t('riskWarn') };
    return { cls: 'badge-low', label: t('riskLow') };
  }

  function usageTypeLabel(usageType) {
    var u = (usageType || '').toLowerCase();
    if (u.indexOf('data') >= 0 || u.indexOf('hosting') >= 0 || u.indexOf('机房') >= 0) return t('typeDatacenter');
    if (u.indexOf('resident') >= 0 || u.indexOf('住宅') >= 0 || u.indexOf('家庭') >= 0) return t('typeResidential');
    if (u.indexOf('mobile') >= 0 || u.indexOf('移动') >= 0) return t('typeMobile');
    if (u.indexOf('business') >= 0 || u.indexOf('商业') >= 0 || u.indexOf('企业') >= 0) return t('typeBusiness');
    return usageType || t('typeUnknown');
  }

  function boolSig(test) {
    if (test === true) return { dot: 'sig-bad', val: t('detected') };
    if (test === false) return { dot: 'sig-ok', val: t('notDetected') };
    return { dot: 'sig-unknown', val: t('unknown') };
  }

  function render(report) {
    show('state-result');
    var score = report.score;
    var grade = report.grade || '';

    // 环
    var ring = document.getElementById('ring-val');
    var circumference = 226.2;
    var frac = score != null ? Math.max(0, Math.min(100, score)) / 100 : 0;
    // 重置动画
    ring.style.transition = 'none';
    ring.style.strokeDashoffset = circumference;
    ring.style.stroke = scoreColor(score);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        ring.style.transition = 'stroke-dashoffset 0.6s ease, stroke 0.3s';
        ring.style.strokeDashoffset = circumference * (1 - frac);
      });
    });

    document.getElementById('score').textContent = score != null ? score : '–';
    document.getElementById('grade').textContent = grade;
    document.getElementById('ip').textContent = report.ip || '–';

    var geo = report.geo || {};
    var net = report.network || {};
    var geoBits = [];
    if (geo.countryName || geo.countryCode) geoBits.push(geo.countryName || geo.countryCode);
    if (geo.region) geoBits.push(geo.region);
    if (geo.city) geoBits.push(geo.city);
    var netBits = [];
    if (net.asn) netBits.push(net.asn);
    if (net.isp) netBits.push(net.isp);
    document.getElementById('geo').textContent =
      (geoBits.join(' · ') || '') + (netBits.length ? (geoBits.length ? '  ·  ' : '') + netBits.join(' · ') : '') || '–';

    // 风险徽标
    var rm = riskMeta(report.riskLevel, score);
    document.getElementById('risk-badge').innerHTML =
      '<span class="badge ' + rm.cls + '">' + rm.label + '</span>';

    // 信号列表
    var sig = report.signals || {};
    var list = [];
    // 网络类型
    list.push({
      label: t('sigType'),
      dot: sig.isDatacenter === true ? 'sig-warn' : 'sig-ok',
      val: usageTypeLabel(net.usageType)
    });
    // 代理/VPN
    var p = boolSig(sig.isProxyOrVpn);
    list.push({ label: t('sigProxy'), dot: p.dot, val: p.val });
    // 信誉威胁
    var th;
    if (sig.isAbuserOrCrawler === true) th = { dot: 'sig-bad', val: t('threatFound') };
    else if (sig.isAbuserOrCrawler === false) th = { dot: 'sig-ok', val: t('threatClean') };
    else th = { dot: 'sig-unknown', val: t('unknown') };
    list.push({ label: t('sigThreat'), dot: th.dot, val: th.val });
    // 原生/广播
    var nb;
    if (net.nativeStatus === 'native') nb = { dot: 'sig-ok', val: t('native') };
    else if (net.nativeStatus === 'broadcast') nb = { dot: 'sig-warn', val: t('broadcast') };
    else nb = { dot: 'sig-unknown', val: t('unknown') };
    list.push({ label: t('sigNative'), dot: nb.dot, val: nb.val });

    var html = '';
    for (var i = 0; i < list.length; i++) {
      html += '<li><span class="sig-dot ' + list[i].dot + '"></span>' +
        '<span class="sig-label">' + list[i].label + '</span>' +
        '<span class="sig-val">' + list[i].val + '</span></li>';
    }
    document.getElementById('signals').innerHTML = html;

    // 完整报告链接（带 IP，定位到该 IP 报告页）
    document.getElementById('link-full').href = report.ip
      ? SITE + '/ip/' + encodeURIComponent(report.ip)
      : SITE;
  }

  function detect() {
    show('state-loading');
    fetch(API, { headers: { 'Accept': 'application/json' } })
      .then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.ok || !data.report) throw new Error('bad payload');
        render(data.report);
      })
      .catch(function () {
        show('state-error');
      });
  }

  function copyIp() {
    var ip = document.getElementById('ip').textContent;
    if (!ip || ip === '–') return;
    var done = function () {
      var btn = document.getElementById('btn-copy');
      var original = btn.title;
      btn.title = t('copied');
      setTimeout(function () { btn.title = original; }, 1200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ip).then(done, function () {});
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    applyI18n();
    document.getElementById('btn-retry').addEventListener('click', detect);
    document.getElementById('btn-refresh').addEventListener('click', detect);
    document.getElementById('btn-copy').addEventListener('click', copyIp);
    detect();
  });
})();
