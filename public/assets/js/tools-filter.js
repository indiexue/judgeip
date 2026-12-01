/* Lightweight client-side filter for the bilingual tools directory. */
(function () {
  'use strict';

  var filter = document.querySelector('[data-tools-filter]');
  var list = document.querySelector('[data-tools-list]');
  var input = filter && filter.querySelector('[data-tools-query]');
  if (!filter || !list || !input) return;

  var groups = Array.prototype.slice.call(list.querySelectorAll('.group'));
  var entries = [];
  groups.forEach(function (group) {
    Array.prototype.forEach.call(group.querySelectorAll('.toollist__item'), function (item) {
      entries.push({ item: item, group: group, text: item.textContent.toLocaleLowerCase() });
    });
  });

  var count = filter.querySelector('[data-tools-count]');
  var empty = filter.querySelector('[data-tools-empty]');
  var lang = document.documentElement.lang.toLowerCase().indexOf('en') === 0 ? 'en' : 'zh';
  var buttons = Array.prototype.slice.call(filter.querySelectorAll('[data-tools-category]'));
  var reset = filter.querySelector('[data-tools-reset]');
  var category = 'all';
  if (filter.getAttribute('data-filter-ready') === '1') return;
  filter.setAttribute('data-filter-ready', '1');
  filter.hidden = false;

  function render() {
    var query = input.value.trim().toLocaleLowerCase();
    var visible = 0;
    entries.forEach(function (entry) {
      var match = (category === 'all' || entry.group.id === category) && (!query || entry.text.indexOf(query) !== -1);
      entry.item.hidden = !match;
      if (match) visible++;
    });
    groups.forEach(function (group) {
      group.hidden = !group.querySelector('.toollist__item:not([hidden])');
    });
    buttons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-tools-category') === category));
    });
    count.textContent = lang === 'en' ? visible + ' tools' : visible + ' 个工具';
    empty.hidden = visible > 0;
    if (reset) reset.hidden = !query && category === 'all';
  }

  function onClick(event) {
    var button = event.target.closest('[data-tools-category], [data-tools-reset]');
    if (!button || !filter.contains(button)) return;
    if (button.hasAttribute('data-tools-reset')) {
      category = 'all';
      input.value = '';
      input.focus();
    } else {
      category = button.getAttribute('data-tools-category');
    }
    render();
  }

  function cleanup() {
    input.removeEventListener('input', render);
    filter.removeEventListener('click', onClick);
    document.removeEventListener('judgeip:before-swap', cleanup);
    filter.removeAttribute('data-filter-ready');
  }
  input.addEventListener('input', render);
  filter.addEventListener('click', onClick);
  document.addEventListener('judgeip:before-swap', cleanup);
  render();
})();
