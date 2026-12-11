/* JudgeIP — Early first-paint theme & JS flag initializer */
(function () {
  var root = document.documentElement;
  root.classList.add('has-js');

  /* 中英文：页面语言由服务端写进 <html lang>，各脚本用 T('中文', 'English') 取当前语言的文案，
     站内链接用 I18N.path('/ai') 补上 /en 前缀。boot.js 同步加载，其余脚本都晚于它执行 */
  var lang = String(root.getAttribute('lang') || '').toLowerCase().indexOf('en') === 0 ? 'en' : 'zh';
  window.I18N = {
    lang: lang,
    locale: lang === 'en' ? 'en' : 'zh-CN',
    t: function (zh, en) {
      return lang === 'en' && en !== undefined ? en : zh;
    },
    path: function (p) {
      if (lang !== 'en') return p;
      return p === '/' ? '/en' : '/en' + p;
    }
  };
  window.T = window.I18N.t;

  var stored = null;
  try {
    stored = window.localStorage.getItem('judgeip-theme') || window.localStorage.getItem('ipcx-theme');
  } catch (e) {
    stored = null;
  }
  var theme = (stored === 'dark' || stored === 'light' || stored === 'liquidglass' || stored === 'pixel')
    ? stored
    : 'liquidglass';
  root.setAttribute('data-theme', theme);
  if (!document.querySelectorAll) return;

  var metas = document.querySelectorAll('meta[data-' + theme + ']');
  for (var i = 0; i < metas.length; i++) {
    metas[i].setAttribute('content', metas[i].getAttribute('data-' + theme));
  }
})();

/* Google Tag：整站是无刷新 SPA，站内切换页面不会重新加载文档，
   因此在每次换页完成后手动补发一条 page_view。
   after-swap 派发时地址栏与 document.title 均已更新到新页面，直接读取即可。 */
(function () {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  document.addEventListener('judgeip:after-swap', function () {
    if (!window.dataLayer) return;
    window.dataLayer.push({
      event: 'page_view',
      page_location: window.location.href,
      page_title: document.title
    });
  });
})();
