/* JudgeIP — /batch 批量 IP 风险筛查与 CSV 导出（纯前端并发调用 /api/compare，最多 20 条） */
(function () {
  'use strict';

  var textarea = document.getElementById('batch-textarea');
  var runBtn = document.getElementById('batch-run-btn');
  var sampleBtn = document.getElementById('batch-sample-btn');
  var statusEl = document.getElementById('batch-status');
  var copyCleanBtn = document.getElementById('batch-copy-clean');
  var exportCsvBtn = document.getElementById('batch-export-csv');
  var wrapEl = document.getElementById('batch-results-wrap');
  var tbody = document.getElementById('batch-tbody');
  if (!textarea || !runBtn || !tbody) return;

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };
  var lp = function (p) { return window.I18N ? window.I18N.path(p) : p; };
  var isEn = !!(window.I18N && window.I18N.lang === 'en');
  var MAX_IPS = 20;
  var CONCURRENCY = 3;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function parseInputIps(raw) {
    var tokens = String(raw || '')
      .split(/[\s,;]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    var seen = {};
    var out = [];
    for (var i = 0; i < tokens.length && out.length < MAX_IPS; i++) {
      var ip = tokens[i];
      if (!seen[ip]) {
        seen[ip] = true;
        out.push(ip);
      }
    }
    return out;
  }

  var results = [];
  var running = false;

  function renderTable() {
    wrapEl.hidden = results.length === 0;
    tbody.innerHTML = results.map(function (r) {
      if (r.state === 'loading') {
        return '<tr><td class="mono">' + esc(r.ip) + '</td><td colspan="6" class="dim">' + T('查询中…', 'Querying…') + '</td></tr>';
      }
      if (r.state === 'error' || !r.data) {
        return '<tr><td class="mono">' + esc(r.ip) + '</td><td colspan="6" class="dim">' + esc(r.error || T('查询失败或格式无效', 'Failed or invalid IP')) + '</td></tr>';
      }
      var d = r.data;
      var loc = [d.countryZh, d.city && d.city !== '—' ? d.city : ''].filter(Boolean).join(' · ') || '—';
      var asnIsp = (d.asnCode && d.asnCode !== '—' ? d.asnCode + ' · ' : '') + (d.isp || '—');
      var tone = d.scoreTone === 'good' ? 'ok' : d.scoreTone === 'warn' ? 'warn' : d.scoreTone === 'bad' ? 'leak' : 'muted';
      var scoreText = typeof d.score === 'number' ? (d.score + ' · ' + (d.grade || '')) : '—';
      var flags = [];
      if (d.isProxy) flags.push('<span class="tag tag--warn">' + esc(d.proxyLabel || T('代理', 'Proxy')) + '</span>');
      if (d.hasThreat) flags.push('<span class="tag tag--leak">' + T('有威胁记录', 'Threat') + '</span>');
      if (!flags.length) flags.push('<span class="tag tag--ok">' + T('正常', 'Clean') + '</span>');
      return (
        '<tr>' +
          '<td class="mono">' + esc(d.ip) + '</td>' +
          '<td>' + esc(loc) + '</td>' +
          '<td><span class="batch-asn">' + esc(asnIsp) + '</span></td>' +
          '<td>' + esc(d.ipTypeLabel || '—') + '</td>' +
          '<td>' + flags.join(' ') + '</td>' +
          '<td><span class="tag tag--' + tone + '">' + esc(scoreText) + '</span></td>' +
          '<td><a href="' + lp('/?ip=' + encodeURIComponent(d.ip)) + '">' + T('详情 ›', 'Report ›') + '</a></td>' +
        '</tr>'
      );
    }).join('');

    var doneRows = results.filter(function (r) { return r.state === 'done' && r.data; });
    var cleanRows = doneRows.filter(function (r) { return typeof r.data.score === 'number' && r.data.score >= 70 && !r.data.hasThreat; });
    exportCsvBtn.disabled = doneRows.length === 0;
    copyCleanBtn.disabled = cleanRows.length === 0;
    copyCleanBtn.textContent = T('复制低风险 IP (' + cleanRows.length + ')', 'Copy Clean IPs (' + cleanRows.length + ')');
  }

  function queryOne(ip) {
    var url = '/api/compare?ip=' + encodeURIComponent(ip) + (isEn ? '&lang=en' : '');
    return window.fetch(url, { credentials: 'same-origin' }).then(function (resp) {
      return resp.json().then(function (json) {
        if (!resp.ok || !json || json.error) {
          throw new Error((json && json.error) || ('HTTP ' + resp.status));
        }
        return json;
      });
    });
  }

  function startBatch() {
    if (running) return;
    var ips = parseInputIps(textarea.value);
    if (!ips.length) {
      statusEl.textContent = T('请先输入至少 1 个 IP 地址', 'Enter at least 1 IP address');
      return;
    }
    running = true;
    runBtn.disabled = true;
    results = ips.map(function (ip) { return { ip: ip, state: 'loading', data: null, error: '' }; });
    renderTable();

    var completed = 0;
    var cursor = 0;
    statusEl.textContent = T('正在筛查 0 / ' + ips.length + '…', 'Screening 0 / ' + ips.length + '…');

    function next() {
      if (cursor >= ips.length) return Promise.resolve();
      var idx = cursor++;
      var ip = ips[idx];
      return queryOne(ip).then(function (data) {
        results[idx] = { ip: ip, state: 'done', data: data, error: '' };
      }).catch(function (err) {
        results[idx] = { ip: ip, state: 'error', data: null, error: err && err.message ? err.message : T('查询失败', 'Failed') };
      }).then(function () {
        completed++;
        statusEl.textContent = T('已完成 ' + completed + ' / ' + ips.length, 'Completed ' + completed + ' / ' + ips.length);
        renderTable();
        return next();
      });
    }

    var workers = [];
    for (var w = 0; w < Math.min(CONCURRENCY, ips.length); w++) {
      workers.push(next());
    }
    Promise.all(workers).then(function () {
      running = false;
      runBtn.disabled = false;
    });
  }

  runBtn.addEventListener('click', startBatch);

  if (sampleBtn) {
    sampleBtn.addEventListener('click', function () {
      textarea.value = '1.1.1.1\n8.8.8.8\n9.9.9.9\n208.67.222.222';
      textarea.focus();
    });
  }

  copyCleanBtn.addEventListener('click', function () {
    var clean = results
      .filter(function (r) { return r.state === 'done' && r.data && typeof r.data.score === 'number' && r.data.score >= 70 && !r.data.hasThreat; })
      .map(function (r) { return r.data.ip; });
    if (!clean.length) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(clean.join('\n')).then(function () {
        var old = copyCleanBtn.textContent;
        copyCleanBtn.textContent = T('已复制 ' + clean.length + ' 条', 'Copied ' + clean.length + ' IPs');
        window.setTimeout(function () { copyCleanBtn.textContent = old; }, 1800);
      }).catch(function () {});
    }
  });

  exportCsvBtn.addEventListener('click', function () {
    var header = ['IP', 'Country', 'City', 'ASN', 'ISP', 'Type', 'Proxy', 'Threat', 'Score', 'Grade'];
    var lines = [header.join(',')];
    results.forEach(function (r) {
      if (r.state !== 'done' || !r.data) return;
      var d = r.data;
      lines.push([
        d.ip, d.countryZh || '', d.city || '', d.asnCode || '', d.isp || '',
        d.ipTypeLabel || '', d.isProxy ? (d.proxyLabel || 'yes') : 'no',
        d.hasThreat ? 'yes' : 'no', d.score != null ? d.score : '', d.grade || ''
      ].map(csvCell).join(','));
    });
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'judgeip-batch-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });
})();
