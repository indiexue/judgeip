/* JudgeIP — Claude 环境体检。
   独立文件而非内联，是为了让 CSP 里不必出现 'unsafe-inline'。

   信号清单、权重与打分规则来自开源项目 FuckClaude（MIT，© LinXiaoTao）
   https://github.com/LinXiaoTao/FuckClaude —— 原项目是 TypeScript + Astro，
   这里按本站「无构建、无框架」的约定重写成一段 ES5。
   权重由双语页面的 data-weight 提供。

   指纹值和报告留在浏览器。IP 查询和地区计数各自发起请求，均不附带报告内容。 */
(function () {
  'use strict';

  var T = window.T || function (zh) { return zh; };

  var root = document.getElementById('claude');
  if (!root) return;
  var probe = window.IpcxProbe;

  /* 逐项点亮的节奏：每一项至少停这么久，快得像一闪而过就看不出分数是从哪几项涨起来的 */
  var STEP_MS = 320;
  var WEBRTC_TIMEOUT = 2500;

  /* 原有单项命中阈值、强命中阈值和环境分档 */
  var HIT = 0.25;
  var STRONG = 0.6;
  var BAND_LOW = 30;
  var BAND_MEDIUM = 60;
  var EXTREME_RISK = 80;
  var COUNT_URL = '/api/env-check/count';

  var visibleIp = (root.getAttribute('data-visible-ip') || '').trim();
  var stunUrls = (root.getAttribute('data-stun') || '').split(' ').filter(Boolean);

  var runButton = root.querySelector('[data-claude-run]');
  var history = window.JudgeHistory ? window.JudgeHistory.mount(document.querySelector('[data-history]')) : null;
  var HISTORY_TONE = { green: 'ok', amber: 'warn', red: 'leak' };
  var progress = root.querySelector('[data-claude-progress]');
  var scoreCell = root.querySelector('[data-claude-score]');
  var bandCell = root.querySelector('[data-claude-band]');
  var networkCell = root.querySelector('[data-claude-network]');
  var hitsCell = root.querySelector('[data-claude-hits]');
  var guidance = root.querySelector('[data-claude-guidance]');
  var guidanceList = root.querySelector('[data-claude-guidance-list]');
  var share = root.querySelector('[data-claude-share]');
  var downloadButton = root.querySelector('[data-claude-download]');
  var copyButton = root.querySelector('[data-claude-copy]');
  var shareStatus = root.querySelector('[data-claude-share-status]');
  var count = root.querySelector('[data-claude-count]');
  var regions = root.querySelector('[data-claude-regions]');
  var regionList = root.querySelector('[data-claude-region-list]');
  var rows = Array.prototype.slice.call(root.querySelectorAll('[data-signal]'));
  var report = null;
  var statsRequest = 0;

  /* ---------------------------------------------------------------- 数据表 */

  var CN_TIMEZONES = ['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin', 'Asia/Kashgar'];
  /* 港澳在 Anthropic 的受限名单里，计部分风险；台湾不在，Asia/Taipei 不计分 */
  var GREATER_CN_TIMEZONES = ['Asia/Hong_Kong', 'Asia/Macau'];

  var FONTS_SC = [
    'Microsoft YaHei', 'Microsoft YaHei UI', 'SimSun', 'NSimSun', 'SimHei', 'KaiTi', 'FangSong', 'DengXian',
    'PingFang SC', 'Hiragino Sans GB', 'STHeiti', 'STSong', 'Songti SC',
    'Source Han Sans CN', 'Source Han Sans SC', 'Noto Sans CJK SC', 'Noto Serif CJK SC',
    'WenQuanYi Micro Hei', 'WenQuanYi Zen Hei'
  ];
  var FONTS_TC = [
    'Microsoft JhengHei', 'PMingLiU', 'MingLiU', 'DFKai-SB', 'PingFang TC', 'PingFang HK',
    'Source Han Sans TW', 'Noto Sans CJK TC'
  ];
  /* 国产厂商随系统预装、或国产软件顺手装上的字体（WPS 带方正 FZ*），境外环境几乎不会有 */
  var FONTS_CN_VENDOR = [
    'MiSans', 'MIUI', 'HarmonyOS Sans SC', 'HarmonyOS Sans', 'HONOR Sans', 'OPPO Sans', 'vivo Sans',
    'Alibaba PuHuiTi', 'Alibaba Sans', 'DingTalk JinBuTi', 'Douyin Sans', 'HYQiHei',
    'FZShuSong-Z01S', 'FZKai-Z03S', 'FZHei-B01S', 'FZFangSong-Z02S'
  ];

  /* 国产浏览器与应用内 WebView，同时匹配 UA 与 UA-CH brands */
  var CN_BROWSERS = [
    [/micromessenger|wxwork/i, T('微信', 'WeChat')],
    [/mqqbrowser|qqbrowser|\bqq\//i, T('QQ 浏览器', 'QQ Browser')],
    [/quark/i, T('夸克', 'Quark')],
    [/ucbrowser|ucweb/i, T('UC 浏览器', 'UC Browser')],
    [/baiduboxapp|bidubrowser|baidubrowser/i, T('百度', 'Baidu')],
    [/miuibrowser|xiaomi\/|mibrowser/i, T('小米浏览器', 'Xiaomi Browser')],
    [/huaweibrowser/i, T('华为浏览器', 'Huawei Browser')],
    [/heytapbrowser|oppobrowser/i, T('HeyTap（OPPO）', 'HeyTap (OPPO)')],
    [/vivobrowser/i, T('vivo 浏览器', 'vivo Browser')],
    [/sogoumobilebrowser|\bmetasr\b|\bse 2\.x\b/i, T('搜狗', 'Sogou')],
    [/maxthon/i, T('傲游', 'Maxthon')],
    [/360se|360ee|qihoobrowser|\bqhbrowser\b/i, T('360 浏览器', '360 Browser')],
    [/2345explorer|2345browser/i, '2345'],
    [/lbbrowser/i, T('猎豹', 'Cheetah Browser')],
    [/theworld/i, T('世界之窗', 'TheWorld')],
    [/aweme|bytedancewebview|newsarticle|toutiaomicroapp/i, T('抖音 / 头条', 'Douyin / Toutiao')],
    [/alipayclient/i, T('支付宝', 'Alipay')],
    [/dingtalk/i, T('钉钉', 'DingTalk')],
    [/weibo/i, T('微博', 'Weibo')],
    [/xiaohongshu|xhsminiapp/i, T('小红书', 'Xiaohongshu')],
    [/\bbilibili\b/i, 'Bilibili']
  ];

  /* 国产品牌设备。鸿蒙是决定性的；在海外也卖的品牌打低一点 */
  var CN_DEVICES = [
    [/harmonyos|openharmony/i, 'HarmonyOS', 1],
    [/huawei|\bhonor\b/i, T('华为 / 荣耀', 'Huawei / Honor'), 0.8],
    [/meizu/i, T('魅族', 'Meizu'), 0.8],
    [/nubia|\bzte\b/i, T('中兴 / 努比亚', 'ZTE / nubia'), 0.7],
    [/xiaomi|redmi|\bpoco\b|\bm2\d{3}[a-z0-9]+\b/i, T('小米', 'Xiaomi'), 0.6],
    [/oppo|\bpd[a-z]m\d{2}\b/i, 'OPPO', 0.6],
    [/vivo|\bv2\d{3}[a-z]{1,2}\b/i, 'vivo', 0.6],
    [/realme|\brmx\d{4}\b/i, 'realme', 0.6],
    [/oneplus/i, T('一加', 'OnePlus'), 0.6],
    [/\blenovo\b|\bzuk\b/i, T('联想', 'Lenovo'), 0.5]
  ];

  /* ---------------------------------------------------------------- 工具 */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* 结果格子里可能已经有上一轮的内容，整格换掉而不是往后追加 */
  function fill(cell, nodes) {
    cell.textContent = '';
    for (var i = 0; i < nodes.length; i++) cell.appendChild(nodes[i]);
  }

  function outcome(raw, score) {
    return { raw: raw, score: Math.max(0, Math.min(1, score)) };
  }

  function now() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }

  function timezoneName() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (e) {
      return '';
    }
  }

  /* UA-CH 的 brands 是 UA 缩减之后仅剩的、还能看出国产壳的地方 */
  function uaProbe() {
    var brands = '';
    var data = navigator.userAgentData;
    if (data && data.brands && data.brands.length) {
      brands = data.brands.map(function (b) { return b.brand; }).join(' ');
    }
    return (navigator.userAgent || '') + ' ' + brands;
  }

  /* ---------------------------------------------------------------- 探测函数 */

  /* 每个函数返回 { raw, score }：raw 是给人看的检测值，score 是 0–1 的「中国相似度」。
     可以同步返回，也可以返回 Promise；异常由主流程兜住，这里不必自己 try。 */

  function detectTimezone() {
    var tz = timezoneName();
    var score = CN_TIMEZONES.indexOf(tz) !== -1 ? 1
              : GREATER_CN_TIMEZONES.indexOf(tz) !== -1 ? 0.6
              : 0;
    return outcome(tz || T('未知', 'Unknown'), score);
  }

  function detectTimezoneOffset() {
    var offset = new Date().getTimezoneOffset();
    var hours = -offset / 60;
    var raw = 'UTC' + (hours >= 0 ? '+' : '-') + Math.abs(hours);
    return outcome(raw, offset === -480 ? 0.7 : 0);
  }

  /* 语言列表的打分。zh-TW 是台湾，Anthropic 完全支持，不计分——连它后面浏览器自动补上的
     那个裸 "zh" 也一并忽略（"zh-TW, zh, en" 里的 zh 只是回退，不是偏好）；
     zh-HK / zh-MO 属受限地区，保留一半风险。 */
  function scoreLanguages(langs) {
    var list = [];
    var i;
    for (i = 0; i < langs.length; i++) {
      var l = (langs[i] || '').toLowerCase();
      if (l) list.push(l);
    }

    function isTW(l) { return l.indexOf('zh-tw') === 0 || (l.indexOf('hant') !== -1 && l.indexOf('tw') !== -1); }
    function isHKMO(l) { return l.indexOf('zh-hk') === 0 || l.indexOf('zh-mo') === 0; }
    function isTrad(l) { return isTW(l) || isHKMO(l) || l.indexOf('hant') !== -1; }

    var firstTrad = -1;
    for (i = 0; i < list.length; i++) {
      if (isTrad(list[i])) { firstTrad = i; break; }
    }

    /* 裸 "zh" 只有在它不是繁体偏好后面的回退项时才算简体 / 大陆 */
    function isHansCN(l, index) {
      return l.indexOf('zh-cn') === 0 || l.indexOf('hans') !== -1 ||
             (l === 'zh' && (firstTrad === -1 || index < firstTrad));
    }

    var kept = [];
    for (i = 0; i < list.length; i++) {
      if (isTW(list[i])) continue;
      if (list[i] === 'zh' && firstTrad !== -1 && i > firstTrad) continue;
      kept.push({ l: list[i], i: i });
    }

    if (!kept.length) return 0;
    if (isHansCN(kept[0].l, kept[0].i)) return 1;
    if (isHKMO(kept[0].l) || kept[0].l.indexOf('hant') !== -1) return 0.5;
    for (i = 0; i < kept.length; i++) {
      if (isHansCN(kept[i].l, kept[i].i)) return 0.7;
    }
    for (i = 0; i < kept.length; i++) {
      if (kept[i].l.indexOf('zh') === 0) return 0.4;
    }
    return 0;
  }

  function detectLanguage() {
    var langs = (navigator.languages && navigator.languages.length)
      ? Array.prototype.slice.call(navigator.languages)
      : [navigator.language];
    return outcome(langs.join(', ') || T('未知', 'Unknown'), scoreLanguages(langs));
  }

  function detectIntlLocale() {
    var locale = '';
    try {
      locale = Intl.DateTimeFormat().resolvedOptions().locale || '';
    } catch (e) { /* 老浏览器没有 resolvedOptions，当作未知 */ }

    var l = locale.toLowerCase();
    var score = 0;
    if (l.indexOf('zh-cn') === 0 || l.indexOf('hans') !== -1 || l === 'zh') score = 1;
    else if (l.indexOf('zh') === 0 && l.indexOf('zh-tw') !== 0) score = 0.5;
    return outcome(locale || T('未知', 'Unknown'), score);
  }

  /* canvas 量字宽：指定字体画出来的宽度和回退字体不一样，说明这个字体真的装着 */
  function fontContext() {
    var canvas = document.createElement('canvas');
    return canvas.getContext ? canvas.getContext('2d') : null;
  }

  function hasFont(ctx, font) {
    var text = '中文字体检测ABCabc012';
    var bases = ['monospace', 'sans-serif', 'serif'];
    for (var i = 0; i < bases.length; i++) {
      ctx.font = '72px ' + bases[i];
      var base = ctx.measureText(text).width;
      ctx.font = '72px "' + font + '", ' + bases[i];
      if (Math.abs(ctx.measureText(text).width - base) > 0.5) return true;
    }
    return false;
  }

  function probeFonts(ctx, list) {
    return list.filter(function (font) { return hasFont(ctx, font); });
  }

  function summarize(hit, limit) {
    return hit.slice(0, limit).join(', ') + (hit.length > limit ? T('…（共 ', '… (') + hit.length + T(' 种）', ' total)') : '');
  }

  function detectFonts() {
    var ctx = fontContext();
    if (!ctx) return outcome(T('canvas 不可用', 'Canvas unavailable'), 0);

    var sc = probeFonts(ctx, FONTS_SC);
    var tc = probeFonts(ctx, FONTS_TC);

    var score = 0;
    if (sc.length) score = Math.min(1, 0.75 + 0.08 * sc.length);
    /* 只有繁体字体是台湾环境的典型形态，又分不清台湾与港澳——压在命中线以下 */
    else if (tc.length) score = 0.2;

    var hit = sc.concat(tc);
    return outcome(hit.length ? summarize(hit, 4) : T('未检出', 'None detected'), score);
  }

  function detectVendorFonts() {
    var ctx = fontContext();
    if (!ctx) return outcome(T('canvas 不可用', 'Canvas unavailable'), 0);

    var hit = probeFonts(ctx, FONTS_CN_VENDOR);
    /* 一种厂商字体就几乎定案，两种以上不再有疑问 */
    var score = hit.length >= 2 ? 1 : hit.length === 1 ? 0.8 : 0;
    return outcome(hit.length ? summarize(hit, 3) : T('未检出', 'None detected'), score);
  }

  function detectCnBrowser() {
    var probe = uaProbe();
    for (var i = 0; i < CN_BROWSERS.length; i++) {
      if (CN_BROWSERS[i][0].test(probe)) return outcome(CN_BROWSERS[i][1], 1);
    }
    return outcome(T('未检出', 'None detected'), 0);
  }

  /* UA 缩减之后 Android 的机型只剩 "K"，真正的型号要向 UA-CH 要高熵值；拿不到就退回纯 UA */
  function detectDeviceVendor() {
    var data = navigator.userAgentData;
    var extra = Promise.resolve('');

    if (data && typeof data.getHighEntropyValues === 'function') {
      extra = data.getHighEntropyValues(['model', 'platform', 'platformVersion']).then(function (high) {
        return ' ' + String(high.model || '') + ' ' + String(high.platform || '');
      }, function () {
        return '';
      });
    }

    return extra.then(function (more) {
      var probe = (navigator.userAgent || '') + more;
      for (var i = 0; i < CN_DEVICES.length; i++) {
        if (CN_DEVICES[i][0].test(probe)) return outcome(CN_DEVICES[i][1], CN_DEVICES[i][2]);
      }
      return outcome(T('未检出', 'None detected'), 0);
    });
  }

  /* emoji 由操作系统渲染，猜的是厂商。Apple 用户在海外占比更高、Linux 桌面在国内开发者里更常见，
     但这只是统计上的弱相关，所以权重只有 3 */
  function detectEmoji() {
    var p = ((navigator.platform || '') + ' ' + (navigator.userAgent || '')).toLowerCase();
    var vendor = /iphone|ipad|ipod|mac/.test(p) ? 'Apple'
               : /android/.test(p) ? 'Google'
               : /win/.test(p) ? 'Microsoft'
               : /cros/.test(p) ? 'Google'
               : /linux/.test(p) ? 'Linux'
               : '';
    var SCORES = { 'Apple': 0.25, 'Google': 0.35, 'Microsoft': 0.4, 'Linux': 0.5, '': 0.4 };
    var label = vendor === 'Linux' ? T('Linux / 其他', 'Linux / other') : vendor || T('未知', 'Unknown');
    return outcome(label + T(' 风格', ' style'), SCORES[vendor]);
  }

  function sameFamily(a, b) {
    return (a.indexOf(':') !== -1) === (b.indexOf(':') !== -1);
  }

  /* WebRTC：一次 ICE 收集，看浏览器会不会交出地址。
     与 /webrtc 那一页同一个判据——探到的公网地址 ≠ 本站在 HTTP 层看到的地址，才是真的漏了（记满分）；
     地址一致或只探到内网地址，是「这条旁路通着」（原项目的口径，记一半）；
     .local 结尾的是 mDNS 混淆，那是浏览器的保护生效了，不算地址。 */
  function detectWebrtc() {
    return new Promise(function (resolve) {
      var PeerConnection = window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection;
      if (!PeerConnection || !stunUrls.length) {
        resolve(outcome(T('浏览器不支持 WebRTC', 'WebRTC not supported by this browser'), 0));
        return;
      }

      var publics = [];
      var locals = [];
      var settled = false;
      var pc;
      var timer;

      function finish() {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        try { pc.close(); } catch (e) { /* 已经关了就算了 */ }

        var comparable = publics.filter(function (a) { return visibleIp !== '' && sameFamily(a, visibleIp); });
        var leaked = comparable.filter(function (a) { return a !== visibleIp; });

        if (leaked.length) {
          resolve(outcome(T('公网地址 ', 'Public address ') + leaked.join(T('、', ', ')) + T(' 与本站看到的 ', ' does not match ') + visibleIp + T(' 不一致', ' seen by this site'), 1));
        } else if (publics.length) {
          resolve(outcome(T('探到公网地址 ', 'Found public address ') + publics.join(T('、', ', ')) + (comparable.length ? T('，与本站看到的一致', ', same as this site sees') : ''), 0.5));
        } else if (locals.length) {
          resolve(outcome(T('探到内网地址 ', 'Found local address ') + locals.join(T('、', ', ')), 0.5));
        } else {
          resolve(outcome(T('未探到任何地址', 'No address found'), 0));
        }
      }

      try {
        pc = new PeerConnection({ iceServers: [{ urls: stunUrls }] });
      } catch (e) {
        resolve(outcome(T('无法建立探测连接', 'Could not open a probe connection'), 0));
        return;
      }

      pc.onicecandidate = function (event) {
        /* candidate 为 null 是收集结束的信号，不是一条地址 */
        if (!event.candidate || !event.candidate.candidate) {
          finish();
          return;
        }

        var candidate = event.candidate;
        var address = candidate.address || '';
        var type = candidate.type || '';

        if (!address || !type) {
          var parts = (candidate.candidate || '').split(' ');
          if (parts.length >= 8) {
            if (!address) address = parts[4];
            if (!type) type = parts[7];
          }
        }

        if (!address || /\.local$/i.test(address)) return;

        var bucket = (type === 'srflx' || type === 'prflx' || type === 'relay') ? publics : locals;
        if (bucket.indexOf(address) === -1) bucket.push(address);
      };

      pc.onicegatheringstatechange = function () {
        if (pc.iceGatheringState === 'complete') finish();
      };

      /* 没有数据通道就没有媒体需求，ICE 不会启动 */
      try {
        pc.createDataChannel('ipcx-claude');
      } catch (e) {
        finish();
        return;
      }

      pc.createOffer()
        .then(function (offer) { return pc.setLocalDescription(offer); })
        .catch(function () { finish(); });

      timer = window.setTimeout(finish, WEBRTC_TIMEOUT);
    });
  }

  var DETECTORS = {
    timezone: detectTimezone,
    language: detectLanguage,
    fonts: detectFonts,
    vendorFonts: detectVendorFonts,
    webrtcLeak: detectWebrtc,
    cnBrowser: detectCnBrowser,
    deviceVendor: detectDeviceVendor,
    intlLocale: detectIntlLocale,
    timezoneOffset: detectTimezoneOffset,
    emoji: detectEmoji
  };

  /* ---------------------------------------------------------------- 渲染 */

  /* 三档与页面其他检测共用同一套标签色：绿 = 不像、琥珀 = 命中、红 = 强命中 */
  function tone(score) {
    return score >= STRONG ? 'leak' : score >= HIT ? 'warn' : 'ok';
  }

  var BANDS = {
    low: { badge: 'green', score: 'good', name: T('低风险', 'Low risk') },
    medium: { badge: 'amber', score: 'warn', name: T('中等风险', 'Medium risk') },
    high: { badge: 'red', score: 'bad', name: T('高风险', 'High risk') }
  };

  var GUIDANCE = {
    timezone: T('核对系统时区与实际所在地是否一致，纠正手动设置错误。', 'Check that the system time zone matches your location and correct any manual setting errors.'),
    language: T('在浏览器语言设置中，把自己实际使用的首选语言移到列表顶部。', 'Move the language you actually prefer to the top of your browser’s language list.'),
    fonts: T('如需隔离工作字体，请在独立系统账户或沙箱中使用受管的字体集合。', 'Use a separate OS account or sandbox with a controlled font set if you need to isolate work fonts.'),
    vendorFonts: T('检查厂商软件附带的字体，只保留工作所需的字体或在独立环境中使用它们。', 'Review fonts bundled with vendor software and keep those you use, or isolate them in a separate environment.'),
    webrtcLeak: T('检查浏览器的 WebRTC 地址披露设置，调整后用 WebRTC 测试复查。', 'Review your browser’s WebRTC address exposure settings and rerun the WebRTC check after any changes.'),
    cnBrowser: T('如应用内浏览器的隐私设置受限，请换用可管理权限的独立浏览器。', 'If an in-app browser gives you limited privacy controls, use a standalone browser with configurable permissions.'),
    deviceVendor: T('检查设备型号是否经 UA 或 UA-CH 暴露，并使用浏览器提供的隐私控制。', 'Check whether UA or UA-CH exposes your device model and use the privacy controls your browser provides.'),
    intlLocale: T('核对系统区域与日期、数字格式，修正与日常使用习惯不符的设置。', 'Review your system region and date and number formats, and correct settings that differ from your preferences.'),
    timezoneOffset: T('启用自动时间与时区设置，修正与所在地或夏令时不符的 UTC 偏移。', 'Use automatic time and time zone settings to correct an offset that differs from your local time or daylight saving time.'),
    emoji: T('更新浏览器与操作系统，避免安装不需要的第三方 Emoji 字体。', 'Keep your browser and OS updated and remove any third-party emoji fonts you no longer need.')
  };

  function bandOf(total) {
    return total <= BAND_LOW ? BANDS.low : total <= BAND_MEDIUM ? BANDS.medium : BANDS.high;
  }

  function combinedBand(environment, network) {
    if (network === null) return null;
    // Both 0–100 risk scores carry 50%. Round the mean, with a medium-risk
    // floor when either input reaches 80. Missing network evidence has no combined band.
    var mean = Math.round((environment + network) / 2);
    if (Math.max(environment, network) >= EXTREME_RISK) mean = Math.max(mean, BAND_LOW + 1);
    return bandOf(mean);
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';

  function svg(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    for (var key in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, String(attrs[key]));
    }
    return node;
  }

  /* 和首页 IP 评分同一个组件（View::scoreBar）：进度用 <rect width> 表达，
     CSP 里 style-src 只有 'self'，行内 style 会被整条丢掉；表现属性不受约束，宽度即分数。 */
  function scoreNode(total) {
    var band = bandOf(total);
    var wrap = el('span', 'score score--' + band.score);
    var bar = svg('svg', { 'class': 'score__bar', viewBox: '0 0 100 6', role: 'img',
                           'aria-label': T('风险分 ', 'Risk score ') + total + T(' 分，满分 100 分', ' out of 100') });
    bar.appendChild(svg('rect', { 'class': 'score__track', x: 0, y: 0, width: 100, height: 6, rx: 3 }));
    if (total > 0) {
      bar.appendChild(svg('rect', { 'class': 'score__fill', x: 0, y: 0, width: total, height: 6, rx: 3 }));
    }
    wrap.appendChild(bar);

    var num = el('span', 'score__num mono', String(total));
    num.appendChild(el('span', 'score__total', '/100'));
    wrap.appendChild(num);
    return wrap;
  }

  function renderRow(cell, result, points) {
    var t = tone(result.score);
    fill(cell, [
      el('span', 'tag tag--' + t + ' sig__value', result.raw),
      el('span', 'sig__points mono' + (t === 'ok' ? '' : ' sig__points--' + t), '+' + points)
    ]);
  }

  function hitsNode(hits) {
    var tags = el('span', 'tags');
    hits.forEach(function (hit) {
      tags.appendChild(el('span', 'tag tag--' + tone(hit.score), hit.name + ' +' + hit.points));
    });
    return tags;
  }

  function readJson(url, timeout) {
    return probe.text(url, { headers: { Accept: 'application/json' } }, timeout).then(function (result) {
      if (!result.response.ok) throw new Error('HTTP ' + result.response.status);
      return JSON.parse(result.text);
    });
  }

  function lookupNetworkRisk() {
    if (!visibleIp) return Promise.resolve(null);
    return readJson('/api/ipinfo?ip=' + encodeURIComponent(visibleIp), 10000).then(function (data) {
      var info = data && data.ok && data.info;
      if (!info || info.isBogon || ['complete', 'partial'].indexOf(info.lookupStatus) === -1) return null;
      var purity = info.score;
      return typeof purity === 'number' && purity >= 0 && purity <= 100 ? Math.round(100 - purity) : null;
    }).catch(function () { return null; });
  }

  function regionName(code) {
    try { return new Intl.DisplayNames([document.documentElement.lang], { type: 'region' }).of(code); }
    catch (e) { return code; }
  }

  function refreshStats() {
    var requestId = ++statsRequest;
    return readJson(COUNT_URL, 5000).then(function (data) {
      if (!data || !data.ok || !Number.isSafeInteger(data.total) || !Array.isArray(data.regions)) {
        throw new Error('Invalid count response');
      }
      if (requestId !== statsRequest || !root.isConnected) return;
      var formatter = new Intl.NumberFormat(document.documentElement.lang);
      count.textContent = T('今日已检测 ', 'Checks today: ') + formatter.format(data.total) + T(' 次', '');
      fill(regionList, data.regions.map(function (row) {
        return el('li', '', regionName(row.country) + ' · ' + formatter.format(row.count));
      }));
      regions.hidden = !data.regions.length;
    }).catch(function () {
      if (requestId !== statsRequest || !root.isConnected) return;
      count.textContent = T('今日检测统计暂不可用。', 'Today’s check count is temporarily unavailable.');
      regions.hidden = true;
    });
  }

  function recordCheck() {
    // A bodyless request records only a regional count. A timed-out increment is never retried.
    return probe.request(COUNT_URL, { method: 'POST', keepalive: true }, 5000)
      .catch(function () {})
      .then(function () {
        if (root.isConnected) return refreshStats();
      });
  }

  function reportLines(result) {
    return [
      T('综合判定', 'Combined assessment') + ' · ' + (result.band ? result.band.name : T('暂缺网络分', 'Network score unavailable')),
      T('环境分', 'Environment score') + ' · ' + result.environment + '/100',
      T('网络分', 'Network score') + ' · ' + (result.network === null ? T('暂不可用', 'Unavailable') : result.network + '/100')
    ];
  }

  function signalLabel(signal) {
    return signal.name + ' +' + signal.points;
  }

  function shareSummary(result) {
    return [T('Claude 环境体检', 'Claude environment check')]
      .concat(reportLines(result), [
        T('贡献最高的信号', 'Top contributing signals') + ' · ' +
          (result.top.length ? result.top.map(signalLabel).join(T('、', ', ')) : T('无', 'None')),
        'judgeip.com'
      ]).join('\n');
  }

  function drawCard(canvas, result, theme, styles) {
    canvas.width = 640;
    canvas.height = 420;
    var ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    var pixel = theme === 'pixel';
    var glass = theme === 'liquidglass';
    var font = styles.getPropertyValue('--font-ui').trim();
    var heading = pixel ? styles.getPropertyValue('--font-pixel-heading').trim() || font : font;
    function color(token) { return styles.getPropertyValue(token).trim(); }
    function label(text, weight, size, family, paint, x, y) {
      ctx.font = weight + ' ' + size + 'px ' + family;
      ctx.fillStyle = color(paint);
      ctx.fillText(text, x, y, 536);
    }

    ctx.fillStyle = color('--bg');
    ctx.fillRect(0, 0, 640, 420);
    ctx.fillStyle = color('--surface');
    ctx.strokeStyle = color('--border-strong');
    ctx.lineWidth = pixel ? 3 : 1;
    ctx.shadowColor = color(pixel ? '--text' : '--scrim');
    ctx.shadowOffsetX = pixel ? 4 : 0;
    ctx.shadowOffsetY = pixel ? 4 : 5;
    ctx.shadowBlur = pixel ? 0 : 18;
    var radius = pixel ? 0 : glass ? 22 : 8;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(24, 20, 592, 376, radius);
    else ctx.rect(24, 20, 592, 376);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.stroke();
    ctx.fillStyle = color('--accent');
    ctx.fillRect(52, 48, 48, 4);

    label(T('Claude 环境体检', 'Claude environment check'), 700, 28, heading, '--text', 52, 88);
    reportLines(result).forEach(function (line, index) {
      var ink = index === 0 && result.band ? '--badge-' + result.band.badge + '-fg' : '--text';
      label(line, 600, 23, font, ink, 52, 133 + 35 * index);
    });
    label(T('贡献最高的信号', 'Top contributing signals'), 600, 19, font, '--text-dim', 52, 246);
    var signals = result.top.length ? result.top.map(signalLabel) : [T('无', 'None')];
    signals.forEach(function (signal, index) {
      label(signal, 400, 18, font, '--text', 52, 276 + 26 * index);
    });
    label('judgeip.com', 700, 19, heading, '--accent-text', 52, 374);
  }

  function downloadReport() {
    if (!report || downloadButton.disabled) return;
    var result = report;
    var theme = document.documentElement.getAttribute('data-theme');
    var canvas = el('canvas');
    downloadButton.disabled = true;
    shareStatus.textContent = '';
    var ready = theme === 'pixel' && document.fonts
      ? document.fonts.load('700 28px Silkscreen').catch(function () {})
      : Promise.resolve();

    ready.then(function () {
      var html = document.documentElement;
      drawCard(canvas, result, html.getAttribute('data-theme'), window.getComputedStyle(html));
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('PNG unavailable'));
        }, 'image/png');
      });
    }).then(function (blob) {
      if (report !== result || !root.isConnected) return;
      var url = URL.createObjectURL(blob);
      var link = el('a');
      link.href = url;
      link.download = 'judgeip-claude-environment.png';
      document.body.appendChild(link);
      try { link.click(); }
      finally {
        link.remove();
        window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      }
    }).catch(function () {
      if (report === result) shareStatus.textContent = T('无法生成 PNG，可复制文字摘要。', 'Unable to generate a PNG. You can copy the text summary.');
    }).finally(function () {
      downloadButton.disabled = false;
    });
  }

  function finalize(total, hits, contributing, network) {
    var band = bandOf(total);
    var combined = combinedBand(total, network);

    fill(scoreCell, [scoreNode(total)]);
    fill(bandCell, [combined
      ? el('span', 'badge badge--' + combined.badge, combined.name)
      : el('span', 'dim', T('暂缺网络分', 'Network score unavailable'))]);
    fill(networkCell, [network === null
      ? el('span', 'dim', T('网络分暂不可用，环境分可单独参考。', 'Network score unavailable. The environment score is available on its own.'))
      : scoreNode(network)]);
    contributing.sort(function (a, b) { return b.weight - a.weight; });
    fill(hitsCell, contributing.length ? [hitsNode(contributing)] : [el('span', 'tag tag--ok', T('无', 'None'))]);
    fill(guidanceList, contributing.map(function (signal) {
      var item = el('li');
      item.appendChild(el('strong', '', signalLabel(signal)));
      item.appendChild(el('span', '', ' · ' + GUIDANCE[signal.id]));
      return item;
    }));
    guidance.hidden = !contributing.length;
    var top = contributing.slice().sort(function (a, b) { return b.points - a.points; }).slice(0, 3);
    report = { environment: total, network: network, band: combined, top: top };
    copyButton.setAttribute('data-copy', shareSummary(report));
    share.hidden = false;

    if (history) {
      history.add({
        kind: 'claude',
        score: total,
        band: band === BANDS.low ? 'low' : band === BANDS.medium ? 'medium' : 'high',
        tone: HISTORY_TONE[band.badge] || 'muted',
        signals: hits.map(function (hit) { return hit.id; })
      });
    }

    progress.textContent = T('检测完成。', 'Check complete.');
    runButton.disabled = false;
    runButton.textContent = T('重新检测', 'Run again');
    recordCheck();
  }

  /* ---------------------------------------------------------------- 主流程 */

  function run() {
    if (runButton.disabled) return;
    runButton.disabled = true;
    report = null;
    guidance.hidden = true;
    share.hidden = true;
    shareStatus.textContent = '';
    copyButton.removeAttribute('data-copy');
    var networkRisk = lookupNetworkRisk();

    rows.forEach(function (row) {
      row.classList.remove('is-active', 'is-done');
      fill(row.querySelector('[data-sig-result]'), [el('span', 'dim', T('待检测', 'Pending'))]);
    });
    fill(scoreCell, [scoreNode(0)]);
    fill(bandCell, [el('span', 'dim', T('检测中…', 'Checking…'))]);
    fill(networkCell, [el('span', 'dim', T('查询中…', 'Looking up IP…'))]);
    fill(hitsCell, [el('span', 'dim', T('检测中…', 'Checking…'))]);

    var total = 0;
    var hits = [];
    var contributing = [];
    var index = 0;

    /* 串行逐项：分数是一项一项涨上去的，读者要能看到它从哪几项上涨起来 */
    function next() {
      if (!root.isConnected) return;
      if (index >= rows.length) {
        progress.textContent = T('浏览器检测完成，正在汇总报告…', 'Browser checks complete. Preparing the report…');
        networkRisk.then(function (network) {
          if (root.isConnected) finalize(total, hits, contributing, network);
        });
        return;
      }

      var row = rows[index];
      var id = row.getAttribute('data-signal');
      var name = row.getAttribute('data-name') || id;
      var weight = parseInt(row.getAttribute('data-weight'), 10) || 0;
      var cell = row.querySelector('[data-sig-result]');
      var detector = DETECTORS[id];
      var started = now();

      row.classList.add('is-active');
      fill(cell, [el('span', 'dim', T('检测中…', 'Checking…'))]);
      progress.textContent = T('正在检测第 ', 'Checking ') + (index + 1) + ' / ' + rows.length + T(' 项：', ': ') + name + '…';

      Promise.resolve()
        .then(function () { return detector ? detector() : outcome(T('未实现', 'Not implemented'), 0); })
        .catch(function () { return outcome(T('检测失败', 'Check failed'), 0); })
        .then(function (result) {
          /* 探测本身几毫秒就完，补足到 STEP_MS 再落地，节奏才看得见 */
          window.setTimeout(function () {
            var points = Math.round(result.score * weight);
            total = Math.min(100, total + points);
            if (result.score >= HIT) hits.push({ id: id, name: name, points: points, score: result.score });
            if (points > 0) contributing.push({ id: id, name: name, weight: weight, points: points, score: result.score });

            row.classList.remove('is-active');
            row.classList.add('is-done');
            renderRow(cell, result, points);
            fill(scoreCell, [scoreNode(total)]);

            index += 1;
            next();
          }, Math.max(0, STEP_MS - (now() - started)));
        });
    }

    next();
  }

  runButton.addEventListener('click', run);
  downloadButton.addEventListener('click', downloadReport);
  refreshStats();
})();
