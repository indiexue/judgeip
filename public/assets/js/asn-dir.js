/* JudgeIP — ASN 目录搜索、分类筛选与直达跳转 (/asn) */
(function () {
  'use strict';

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };
  var root = document.getElementById('asn-dir');
  if (!root) return;

  var base = root.getAttribute('data-base') || '/asn/';
  var jumpForm = root.querySelector('[data-asn-jump]');
  var jumpInput = root.querySelector('[data-asn-jump-input]');
  var jumpErr = root.querySelector('[data-asn-jump-err]');
  var searchInput = root.querySelector('[data-asn-search]');
  var countEl = root.querySelector('[data-asn-count]');
  var emptyEl = root.querySelector('[data-asn-empty]');
  var tabs = Array.prototype.slice.call(root.querySelectorAll('[data-asn-cat]'));
  var items = Array.prototype.slice.call(root.querySelectorAll('[data-asn-item]'));

  var activeCat = 'all';
  var total = items.length;

  function applyFilter() {
    var q = (searchInput ? searchInput.value : '').trim().toLowerCase();
    var shown = 0;

    items.forEach(function (el) {
      var cat = el.getAttribute('data-cat') || '';
      var hay = el.getAttribute('data-q') || '';
      var okCat = activeCat === 'all' || cat === activeCat;
      var okQ = !q || hay.indexOf(q) !== -1;
      var visible = okCat && okQ;
      el.hidden = !visible;
      if (visible) shown += 1;
    });

    if (countEl) countEl.textContent = shown + ' / ' + total;
    if (emptyEl) emptyEl.hidden = shown > 0;
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      activeCat = tab.getAttribute('data-asn-cat') || 'all';
      tabs.forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      applyFilter();
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', applyFilter);
  }

  if (jumpForm && jumpInput) {
    jumpForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var raw = (jumpInput.value || '').trim();
      var m = raw.match(/^(?:as)?\s*(\d{1,10})$/i);
      if (!m) {
        if (jumpErr) {
          jumpErr.textContent = T('请输入有效的 ASN 编号，例如 AS15169 或 13335。', 'Enter a valid ASN number such as AS15169 or 13335.');
          jumpErr.hidden = false;
        }
        return;
      }
      var num = parseInt(m[1], 10);
      if (!Number.isInteger(num) || num < 1 || num > 4294967295) {
        if (jumpErr) {
          jumpErr.textContent = T('ASN 编号范围应为 1 – 4294967295。', 'ASN must be between 1 and 4294967295.');
          jumpErr.hidden = false;
        }
        return;
      }
      if (jumpErr) jumpErr.hidden = true;
      window.location.href = base + num;
    });
  }
})();
