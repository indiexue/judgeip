/* JudgeIP — 深度指南目录分类筛选 (/guides) */
(function () {
  'use strict';

  var root = document.getElementById('guides-index');
  if (!root) return;

  var tabs = Array.prototype.slice.call(root.querySelectorAll('[data-guide-cat]'));
  var cards = Array.prototype.slice.call(root.querySelectorAll('[data-guide-card]'));
  var countEl = root.querySelector('[data-guide-count]');
  var total = cards.length;

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var cat = tab.getAttribute('data-guide-cat') || 'all';
      var shown = 0;

      tabs.forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });

      cards.forEach(function (card) {
        var ok = cat === 'all' || card.getAttribute('data-cat') === cat;
        card.hidden = !ok;
        if (ok) shown += 1;
      });

      if (countEl) countEl.textContent = shown + ' / ' + total;
    });
  });
})();
