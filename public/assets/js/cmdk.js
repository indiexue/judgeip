/* JudgeIP — 全站快捷命令面板（Cmd/Ctrl + K）。
   常驻脚本（注册于 spa.js PERSISTENT_JS）：支持中英文模糊检索 40+ 工具/指南、
   输入合法 IPv4/IPv6 直接跳转到 IP 详情页，输入 ASN（如 AS15169）直达 ASN 详情页，
   输入域名支持直达 Ping / MTR / Whois / DNS，键盘 ↑/↓/Enter/Esc 全流程控制，CSP 安全。 */
(function () {
  'use strict';

  /* 超时后的旧请求可能晚于重试执行，不能覆盖已挂载的 API 或重复绑定。 */
  if (window.JudgeCmdk && typeof window.JudgeCmdk.open === 'function') return;

  var SVG_NS = 'http://www.w3.org/2000/svg';

  /* 全站页面与工具目录（中英文标题、说明、搜索关键词与分组） */
  var CATALOG = [
    { path: '/', group: 'core', zh: '我的 IP / 首页', en: 'My IP / Home', zhDesc: '当前出口 IP、纯净度评分、ASN 与地理位置', enDesc: 'Current egress IP, purity score, ASN & geo', kw: 'home myip ip score lookup 查询 本机 首页 纯净度' },
    { path: '/check', group: 'core', zh: '环境体检', en: 'Environment Checkup', zhDesc: '综合检测 IP 纯净度、WebRTC、DNS、时区与语言一致性', enDesc: 'All-in-one check for IP purity, WebRTC, DNS, timezone & locale', kw: 'checkup audit 体检 综合 环境 伪装 一致性' },
    { path: '/egress', group: 'core', zh: '我的出口', en: 'My Egress IPs', zhDesc: '国内、国外、IPv6、WebRTC 通道实际出口对比', enDesc: 'Compare egress IPs across China, global, IPv6 & WebRTC', kw: 'egress exit 出口 国内 国外 ipv6 webrtc' },
    { path: '/platforms', group: 'core', zh: '平台解锁检测', en: 'Platform Check', zhDesc: '流媒体与主流平台地区可用性批量检查', enDesc: 'Streaming and major platform region unlock check', kw: 'platforms netflix disney streaming 平台 解锁 流媒体' },
    { path: '/claude', group: 'core', zh: 'Claude 检测', en: 'Claude Check', zhDesc: 'Anthropic / Claude 可用性与出口风控信号', enDesc: 'Anthropic / Claude reachability & egress risk signals', kw: 'claude anthropic ai 封号 风控' },
    { path: '/gpt', group: 'core', zh: 'GPT · Codex 检测', en: 'GPT · Codex Check', zhDesc: 'OpenAI / ChatGPT / Codex 出口可用性与风险评估', enDesc: 'OpenAI / ChatGPT / Codex egress availability & risk', kw: 'gpt chatgpt openai codex ai 降智' },
    { path: '/gemini', group: 'core', zh: 'Gemini · AI Studio 检测', en: 'Gemini · AI Studio Check', zhDesc: 'Gemini 网页、AI Studio、Gemini API、NotebookLM 与 Labs 专项探测', enDesc: 'Gemini Web, Google AI Studio, Gemini API, NotebookLM & Labs check', kw: 'gemini google aistudio notebooklm labs generativelanguage cli 谷歌 ai 地区' },
    { path: '/ai', group: 'core', zh: 'AI 解锁检测', en: 'AI Access Check', zhDesc: 'ChatGPT、Claude、Gemini 等主流 AI 出口与地区支持', enDesc: 'ChatGPT, Claude, Gemini availability & region check', kw: 'ai gemini openai claude chatgpt perplexity 解锁' },

    { path: '/split', group: 'net', zh: '网站分流测试', en: 'Split Routing Test', zhDesc: '检测国内外与 AI 网站各自看到的实际出口 IP，支持自定义站点', enDesc: 'Check egress IP seen by China, global & AI sites + custom domains', kw: 'split routing proxy clash rule 分流 代理 规则 节点' },
    { path: '/status', group: 'net', zh: '服务状态', en: 'Service Status', zhDesc: '主流 AI、云服务与开发平台官方状态汇总', enDesc: 'Official status pages for AI, cloud & dev services', kw: 'status outage incident 状态 故障 宕机' },

    { path: '/webrtc', group: 'privacy', zh: 'WebRTC 泄漏检测', en: 'WebRTC Leak Test', zhDesc: '检查 STUN 候选公网与内网地址是否暴露真实 IP', enDesc: 'Check STUN candidates for exposed public or local IPs', kw: 'webrtc stun leak 泄露 泄漏 真实ip' },
    { path: '/dnsleak', group: 'privacy', zh: 'DNS 泄漏检测', en: 'DNS Leak Test', zhDesc: '检查递归解析器归属、运营商与是否跨区泄漏', enDesc: 'Inspect recursive DNS resolvers for leak or mismatch', kw: 'dns leak resolver doh dot 解析 泄露 泄漏' },
    { path: '/fingerprint', group: 'privacy', zh: '浏览器指纹', en: 'Browser Fingerprint', zhDesc: 'Canvas、WebGL、字体、时区与硬件指纹一致性', enDesc: 'Canvas, WebGL, fonts, timezone & hardware signals', kw: 'fingerprint canvas webgl browser 指纹 浏览器 环境' },
    { path: '/headers', group: 'privacy', zh: 'HTTP 请求头 / UA', en: 'HTTP Headers & UA', zhDesc: '查看边缘收到的原始请求头、代理头与 TLS 信息', enDesc: 'Inspect raw request headers, proxy headers & TLS info', kw: 'headers user-agent ua tls http 请求头 代理头' },

    { path: '/compare', group: 'lookup', zh: '多 IP 对比', en: 'Compare IPs', zhDesc: '最多 6 个 IP 并排对比评分、类型与加减分项', enDesc: 'Side-by-side comparison for up to 6 IPs', kw: 'compare diff batch 对比 比较 批量 多个ip' },
    { path: '/card', group: 'lookup', zh: 'IP 验货单', en: 'IP Audit Receipt', zhDesc: '四项核心验货裁决与可脱敏 PNG / Markdown 核验卡', enDesc: 'Four-point IP audit verdict card with PNG & masking', kw: 'card receipt audit badge svg png markdown 验货单 卡片 签名 分享' },
    { path: '/whois', group: 'lookup', zh: 'Whois / RDAP 查询', en: 'Whois / RDAP', zhDesc: '直连注册局 RDAP 查询域名、IP 网段与 ASN 归属', enDesc: 'Live RIR & domain RDAP lookup for IP, ASN & domains', kw: 'whois rdap rir arin ripe apnic 注册 归属 网段' },
    { path: '/asn', group: 'lookup', zh: 'ASN 自治系统目录', en: 'ASN Directory', zhDesc: '搜索筛选 240+ 住宅宽带、云机房、移动网络与 VPN ASN 档案', enDesc: 'Browse & filter 240+ residential ISP, hosting, mobile & VPN ASNs', kw: 'asn directory isp datacenter vpn cloudflare aws google comcast 自治系统 运营商 目录' },
    { path: '/ip-calc', group: 'lookup', zh: 'IP / CIDR 子网计算器', en: 'IP / CIDR Calculator', zhDesc: '计算 IPv4/IPv6 子网掩码、反掩码与可用地址范围', enDesc: 'Calculate IPv4/IPv6 netmask, wildcard & usable range', kw: 'cidr subnet calc mask netmask ipv4 ipv6 子网 掩码 计算器' },
    { path: '/tools', group: 'lookup', zh: '核心工具目录', en: 'Core Tools Directory', zhDesc: '浏览 JudgeIP 核心 IP 核验、隐私与出口工具', enDesc: 'Browse the focused directory of JudgeIP tools', kw: 'tools directory all 工具 目录 全部' },

    { path: '/api-docs', group: 'docs', zh: 'CLI / API / MCP 文档', en: 'CLI / API / MCP Docs', zhDesc: '免密钥 curl 终端查询、JSON API 与 MCP 接入指南', enDesc: 'Keyless curl CLI, JSON API & MCP server documentation', kw: 'api cli curl json mcp docs 接口 文档 终端' },
    { path: '/scoring', group: 'docs', zh: '评分规则', en: 'Scoring Rules', zhDesc: '公开透明的 IP 纯净度加减分项与证据来源', enDesc: 'Published IP purity scoring factors & evidence rules', kw: 'scoring rules formula 评分 规则 算法 纯净度' },
    { path: '/data', group: 'docs', zh: '数据来源与说明', en: 'Data Sources', zhDesc: '了解 JudgeIP 所用的地理库、ASN 分类与威胁情报源', enDesc: 'Geolocation, ASN intelligence & threat feed sources', kw: 'data sources geoip maxmind 数据 来源 说明' },
    { path: '/guides', group: 'docs', zh: '深度指南', en: 'Guides', zhDesc: '住宅 IP、原生 IP、AI 风控、泄露防护与代理分流指南', enDesc: 'Guides on residential/native IPs, AI risk, leaks & proxy routing', kw: 'guides docs blog 指南 教程 文章 科普' },
    { path: '/guides/residential-vs-hosting', group: 'docs', zh: '指南：住宅 IP 与机房 IP 区别', en: 'Guide: Residential vs Hosting IP', zhDesc: '深入拆解住宅宽带、双 ISP 与数据中心 IP 识别特征', enDesc: 'How platforms distinguish residential ISP vs hosting IPs', kw: 'residential hosting isp guide 住宅 机房 区别 双isp' },
    { path: '/guides/ip-purity', group: 'docs', zh: '指南：IP 纯净度与扣分', en: 'Guide: IP Purity and Deductions', zhDesc: '解读分项、等级和信誉覆盖', enDesc: 'Read factors, grades and reputation coverage', kw: 'ip purity score deduction 纯净度 扣分' },
    { path: '/guides/judgeip-vs-ipinfo', group: 'docs', zh: "JudgeIP 与 IPinfo 对比", en: "JudgeIP vs IPinfo", zhDesc: "按定位、免费用量、IP 纯净度及 MCP 选择工具。", enDesc: "Compare geolocation, free access, explainable IP purity and MCP.", kw: 'judgeip vs ipinfo' },
    { path: '/guides/judgeip-vs-ipqualityscore', group: 'docs', zh: "JudgeIP 与 IPQualityScore 对比", en: "JudgeIP vs IPQualityScore", zhDesc: "比较定位、免费用量、风险分含义和 MCP 接入。", enDesc: "Compare location fields, free access, risk scores and MCP.", kw: 'judgeip vs ipqualityscore' },
    { path: '/guides/proxy-vpn-detection', group: 'docs', zh: "代理与 VPN IP 怎么检测？", en: "How to Detect Proxy and VPN IPs", zhDesc: "了解代理归属、开放端口和独立来源的证据与局限。", enDesc: "Understand proxy flags, port evidence and coverage limits.", kw: 'proxy vpn detection' },
    { path: '/guides/tor-exit-node-check', group: 'docs', zh: "Tor 出口节点怎么查询？", en: "How to Check a Tor Exit IP", zhDesc: "从报告的 Tor 标记和证据判断出口地址。", enDesc: "Read Tor flags and supporting evidence for an exit IP.", kw: 'tor exit node check' },
    { path: '/guides/ip-blacklist-check', group: 'docs', zh: "IP 黑名单查询与处理", en: "How to Check IP Blocklists and Respond", zhDesc: "读懂 DNSBL、IPsum、来源覆盖和移除流程。", enDesc: "Read DNSBL and IPsum evidence and follow the listing operator’s remediation process.", kw: 'ip blacklist check' },
    { path: '/guides/claude-ban-ip', group: 'docs', zh: '指南：Claude 封号与 IP', en: 'Guide: Claude Bans and IP Signals', zhDesc: '了解共享出口和网络环境信号的局限', enDesc: 'Review shared egress and network signal limitations', kw: 'claude ban ip shared hosting network' },
    { path: '/guides/webrtc-leak-check', group: 'docs', zh: '指南：WebRTC 泄露检测', en: 'Guide: WebRTC Leak Check', zhDesc: '解读 ICE 候选地址并检查 UDP 隧道', enDesc: 'Read ICE candidates and check UDP tunnel routing', kw: 'webrtc leak check ice stun udp' },
    { path: '/guides/dns-leak-check', group: 'docs', zh: '指南：DNS 泄露检测', en: 'Guide: DNS Leak Check', zhDesc: '核对递归解析器和代理 DNS 路径', enDesc: 'Check recursive resolvers and proxy DNS routing', kw: 'dns leak resolver proxy doh' },
    { path: '/guides/residential-ip-check', group: 'docs', zh: '指南：购买前核验住宅 IP', en: 'Guide: Verify a Residential IP Before Buying', zhDesc: '核对实际出口、ASN 和登记信息', enDesc: 'Check the live egress, ASN and registration', kw: 'residential ip verification dual isp 住宅 验货' },
    { path: '/guides/datacenter-vs-residential', group: 'docs', zh: '指南：机房和住宅网络用途', en: 'Guide: Datacenter vs Residential Networks', zhDesc: '从登记和多源分类证据区分网络类型', enDesc: 'Compare network types using independent evidence', kw: 'datacenter hosting residential classification 机房 住宅' },
    { path: '/guides/claude-environment-check', group: 'docs', zh: '指南：Claude 环境自查', en: 'Guide: Claude Environment Check', zhDesc: '解读时区、语言、字体和实际出口', enDesc: 'Read time zone, language, font and egress signals', kw: 'claude environment timezone browser fonts 环境 时区 字体' },
    { path: '/guides/claude-ban-network-signals', group: 'docs', zh: '指南：Claude 封号常见网络与环境信号', en: 'Guide: Why Claude Flags Accounts', zhDesc: '共享机房 IP、多号同出口、时区语言偏差与 API/网页分流清单', enDesc: 'Shared hosting IPs, timezone mismatch & Anthropic subdomain checks', kw: 'claude ban risk anthropic guide 封号 风控 指南' },
    { path: '/guides/chatgpt-gemini-region-not-supported', group: 'docs', zh: '指南：ChatGPT 与 Gemini 地区不支持排查', en: 'Guide: ChatGPT & Gemini Region Not Supported', zhDesc: '为什么切换节点仍报地区受限：IPv6 泄露、HK 误判与分流遗漏', enDesc: 'Fix region errors caused by IPv6 drift, HK nodes & missing domains', kw: 'chatgpt gemini region blocked not supported guide 地区 不支持 排查' },
    { path: '/guides/native-vs-broadcast-ip', group: 'docs', zh: '指南：原生 IP 与广播 IP 的区别', en: 'Guide: Native vs Broadcast IP', zhDesc: 'RIR 注册国与地理定位库错配对流媒体、TikTok 与 AI 平台的影响', enDesc: 'How RIR registry vs geolocation mismatch affects streaming, TikTok & AI', kw: 'native broadcast rir geoip guide 原生 广播 ip 区别' },
    { path: '/guides/webrtc-dns-leak-guide', group: 'docs', zh: '指南：WebRTC 与 DNS 泄漏排查修复', en: 'Guide: WebRTC & DNS Leak Fix', zhDesc: 'STUN UDP 绕过与系统递归 DNS 泄露的成因与修复步骤', enDesc: 'Why STUN UDP and local recursive DNS bypass proxies and how to fix them', kw: 'webrtc dns leak stun doh fix guide 泄露 泄漏 修复' },
    { path: '/guides/ip-timezone-language-mismatch', group: 'docs', zh: '指南：IP、时区与语言不一致的风控影响', en: 'Guide: IP, Time Zone & Language Mismatch', zhDesc: '为什么乱装防指纹插件反而更显眼，以及最小化环境对齐建议', enDesc: 'Why aggressive anti-fingerprint extensions backfire & minimal alignment tips', kw: 'timezone language fingerprint mismatch guide 时区 语言 指纹 不一致' },
    { path: '/guides/proxy-split-routing-ai-cli', group: 'docs', zh: '指南：代理分流与终端 AI CLI 排障', en: 'Guide: Proxy Split Routing & AI CLI', zhDesc: '解决浏览器能开但 Claude Code / Codex / Gemini CLI 不通的完整方案', enDesc: 'Fix Claude Code, Codex & Gemini CLI timeouts with TUN, env vars & rules', kw: 'proxy split routing tun claude code codex gemini cli 终端 代理 分流 排障' },
    { path: '/guides/geoip-database-divergence-measurement', group: 'docs', zh: '指南：GeoIP 数据库分歧实测', en: 'Guide: GeoIP Database Divergence Measured', zhDesc: '同一个 IP 三家数据库三个国家：33 个真实查询拆解分歧成因与正确用法', enDesc: 'One IP, three databases, three countries: measuring divergence with real queries', kw: 'geoip database divergence maxmind ipapi disagreement guide 数据库 分歧 不一致 实测' },
    { path: '/guides/how-risk-engines-read-ip-signals', group: 'docs', zh: '指南：像风控引擎一样读网络信号', en: 'Guide: How Risk Engines Read IP Signals', zhDesc: '从 92 分到 5 分：33 个真实 IP 的类型、代理标记、端口与黑名单证据链拆解', enDesc: 'From 92 to 5: how network type, proxy flags, ports & blocklists combine into a score', kw: 'risk engine scoring signals fraud detection guide 风控 评分 信号 证据 拆解' },
    { path: '/guides/chatgpt-gemini-env-check', group: 'docs', zh: '指南：ChatGPT / Gemini 环境自查', en: 'Guide: ChatGPT / Gemini Environment Self-Check', zhDesc: '核对出口 IP、地区、时区、语言与共享 IP 风险', enDesc: 'Check egress, region, time zone, language and shared-IP context', kw: 'chatgpt gemini environment check timezone language shared ip' },
    { path: '/guides/streaming-unlock-check', group: 'docs', zh: '指南：流媒体地区与 IP 信号', en: 'Guide: Streaming Region Checks and IP Signals', zhDesc: '解释地区判定与机房 IP 背景，不提供解锁教程', enDesc: 'Understand region signals and hosting context without unlocking tutorials', kw: 'streaming region ip hosting geoip' },
    { path: '/guides/asn-isp-type-guide', group: 'docs', zh: '指南：ASN 与 ISP 类型判定', en: 'Guide: ASN and ISP Type', zhDesc: '理解 hosting、residential、mobile、business 与 ispClass', enDesc: 'Understand hosting, residential, mobile, business and ispClass', kw: 'asn isp type hosting residential mobile business' },
    { path: '/guides/ipv6-dual-stack-leak', group: 'docs', zh: '指南：IPv6 双栈泄露自查', en: 'Guide: IPv6 Dual-Stack Leak Check', zhDesc: '区分 IPv6、WebRTC 与 DNS 泄露的不同路径', enDesc: 'Separate IPv6, WebRTC and DNS leak paths', kw: 'ipv6 dual stack leak webrtc dns' },
    { path: '/about', group: 'docs', zh: '关于 JudgeIP', en: 'About JudgeIP', zhDesc: '项目定位、透明原则与架构说明', enDesc: 'About JudgeIP, design principles & architecture', kw: 'about 关于 介绍' },
    { path: '/contact', group: 'docs', zh: '联系与反馈 · hi@judgeip.com', en: 'Contact · hi@judgeip.com', zhDesc: '发邮件至 hi@judgeip.com 反馈误报、建议功能或商务合作', enDesc: 'Email hi@judgeip.com to report false positives, suggest features or partner', kw: 'contact feedback email mail hi@judgeip.com 联系 反馈 纠错 邮箱 邮件' }
  ];

  var GROUP_TITLES = {
    direct: { zh: '快捷操作', en: 'Direct Actions' },
    core:   { zh: '核心检测', en: 'Core Checks' },
    net:    { zh: '网络与路由', en: 'Network & Routing' },
    privacy:{ zh: '隐私与泄漏', en: 'Privacy & Leaks' },
    lookup: { zh: '查询与工具', en: 'Lookup & Tools' },
    docs:   { zh: '文档与说明', en: 'Docs & Guides' }
  };

  function isEn() {
    if (window.I18N && window.I18N.lang) return window.I18N.lang === 'en';
    return /^\/en(?:\/|$)/.test(location.pathname);
  }

  function T(zh, en) {
    return isEn() ? en : zh;
  }

  function isValidIPv4(s) {
    var parts = String(s || '').split('.');
    if (parts.length !== 4) return false;
    for (var i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i]) || Number(parts[i]) > 255) return false;
      if (parts[i].length > 1 && parts[i].charAt(0) === '0') return false;
    }
    return true;
  }

  function isValidIPv6(s) {
    var v = String(s || '').replace(/^\[|\]$/g, '');
    if (v.indexOf(':') === -1 || !/^[0-9a-f:.]+$/i.test(v)) return false;
    var tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (tail) {
      if (!isValidIPv4(tail[1])) return false;
      v = v.slice(0, v.length - tail[1].length) + '0:0';
    }
    var halves = v.split('::');
    if (halves.length > 2) return false;
    var head = halves[0] ? halves[0].split(':') : [];
    var rest = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
    var groups = head.concat(rest);
    if (!groups.length && halves.length === 1) return false;
    for (var i = 0; i < groups.length; i++) {
      if (!/^[0-9a-f]{1,4}$/i.test(groups[i])) return false;
    }
    return halves.length === 1 ? groups.length === 8 : groups.length <= 7;
  }

  function parseAsnQuery(raw) {
    var m = /^as\s*(\d{1,10})$/i.exec(String(raw || '').trim());
    if (!m) return null;
    var n = Number(m[1]);
    if (!Number.isInteger(n) || n < 1 || n > 4294967295) return null;
    return n;
  }

  function parseDomainQuery(raw) {
    var s = String(raw || '').trim().toLowerCase();
    s = s.replace(/^https?:\/\//, '').split('/')[0].replace(/:\d+$/, '').replace(/\.$/, '');
    if (!s || s.length > 253 || s.indexOf('.') === -1) return null;
    if (isValidIPv4(s) || isValidIPv6(s)) return null;
    var labels = s.split('.');
    if (labels.length < 2) return null;
    for (var i = 0; i < labels.length; i++) {
      var lb = labels[i];
      if (!lb || lb.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(lb)) return null;
    }
    if (!/^[a-z]{2,24}$/.test(labels[labels.length - 1])) return null;
    return s;
  }

  /* 计算单条目录项与搜索词的相关度（支持空格分词与子序列模糊匹配） */
  function scoreEntry(entry, tokens, fullQuery) {
    var zh = entry.zh.toLowerCase();
    var en = entry.en.toLowerCase();
    var path = entry.path.toLowerCase();
    var desc = (entry.zhDesc + ' ' + entry.enDesc).toLowerCase();
    var kw = entry.kw.toLowerCase();
    var hay = zh + ' ' + en + ' ' + path + ' ' + kw + ' ' + desc;

    var total = 0;
    for (var i = 0; i < tokens.length; i++) {
      var tk = tokens[i];
      if (zh === tk || en === tk || path === '/' + tk || path === tk) {
        total += 120;
      } else if (zh.indexOf(tk) === 0 || en.indexOf(tk) === 0) {
        total += 90;
      } else if (zh.indexOf(tk) !== -1 || en.indexOf(tk) !== -1 || path.indexOf(tk) !== -1) {
        total += 65;
      } else if (kw.indexOf(tk) !== -1) {
        total += 45;
      } else if (desc.indexOf(tk) !== -1) {
        total += 25;
      } else {
        /* 简单顺序子序列容错（如 "trcr" 匹配 "traceroute"） */
        var pos = 0;
        var ok = true;
        for (var j = 0; j < tk.length; j++) {
          var next = hay.indexOf(tk.charAt(j), pos);
          if (next === -1) { ok = false; break; }
          pos = next + 1;
        }
        if (!ok) return 0;
        total += 10;
      }
    }
    if (fullQuery && (zh.indexOf(fullQuery) !== -1 || en.indexOf(fullQuery) !== -1)) {
      total += 30;
    }
    return total;
  }

  /* 给定搜索字符串，返回包含快捷直达（IP/ASN/域名）和匹配工具项的有序列表 */
  function searchCommands(rawQuery, langOverride) {
    var useEn = typeof langOverride === 'boolean'
      ? langOverride
      : (typeof langOverride === 'string' ? langOverride.toLowerCase().indexOf('en') === 0 : isEn());
    var tLocal = function (zh, en) { return useEn ? en : zh; };
    var pLocal = function (p) {
      if (!useEn) return p;
      return p === '/' ? '/en' : (p.indexOf('/en/') === 0 || p === '/en' ? p : '/en' + p);
    };

    var q = String(rawQuery || '').trim();
    var results = [];

    if (q) {
      var cleanIp = q.replace(/^\[|\]$/g, '');
      if (isValidIPv4(cleanIp) || isValidIPv6(cleanIp)) {
        var ipVal = cleanIp.toLowerCase();
        results.push({
          group: 'direct',
          title: tLocal('查询 IP：' + ipVal, 'Lookup IP: ' + ipVal),
          desc: tLocal('查看纯净度评分、归属地、ASN 与黑名单记录', 'Inspect purity score, geo, ASN & blocklists'),
          meta: 'IP',
          href: pLocal('/ip/' + encodeURIComponent(ipVal))
        });
        results.push({
          group: 'direct',
          title: tLocal('全球 MTR 追踪：' + ipVal, 'Global MTR: ' + ipVal),
          desc: tLocal('从多地区探针追踪此 IP 的去程路由与丢包', 'Trace multi-region hops & carrier routes to this IP'),
          meta: 'MTR',
          href: pLocal('/mtr') + '#host=' + encodeURIComponent(ipVal)
        });
        results.push({
          group: 'direct',
          title: tLocal('全球 Ping 测试：' + ipVal, 'Global Ping: ' + ipVal),
          desc: tLocal('从 13 个地区探针并发测延迟与丢包', 'Measure latency & loss from 13 global regions'),
          meta: 'Ping',
          href: pLocal('/ping') + '#host=' + encodeURIComponent(ipVal)
        });
        results.push({
          group: 'direct',
          title: tLocal('Whois / RDAP：' + ipVal, 'Whois / RDAP: ' + ipVal),
          desc: tLocal('直连注册局查看该 IP 所属网段与分配机构', 'Query live RIR RDAP allocation for this IP'),
          meta: 'RDAP',
          href: pLocal('/whois') + '?q=' + encodeURIComponent(ipVal)
        });
      } else {
        var asn = parseAsnQuery(q);
        if (asn !== null) {
          results.push({
            group: 'direct',
            title: tLocal('查看 ASN：AS' + asn, 'Inspect ASN: AS' + asn),
            desc: tLocal('查看自治系统类型、归属组织与网络画像', 'View autonomous system type, org & network profile'),
            meta: 'ASN',
            href: pLocal('/asn/' + asn)
          });
          results.push({
            group: 'direct',
            title: tLocal('Whois / RDAP：AS' + asn, 'Whois / RDAP: AS' + asn),
            desc: tLocal('直连注册局查看 AS' + asn + ' 原始 RDAP 记录', 'Query live RIR RDAP record for AS' + asn),
            meta: 'RDAP',
            href: pLocal('/whois') + '?q=AS' + asn
          });
        } else {
          var domain = parseDomainQuery(q);
          if (domain) {
            results.push({
              group: 'direct',
              title: tLocal('全球 MTR 追踪：' + domain, 'Global MTR: ' + domain),
              desc: tLocal('从全球多地区探针追踪到该域名的每一跳路由', 'Run multi-region traceroute to this domain'),
              meta: 'MTR',
              href: pLocal('/mtr') + '#host=' + encodeURIComponent(domain)
            });
            results.push({
              group: 'direct',
              title: tLocal('全球 Ping 测试：' + domain, 'Global Ping: ' + domain),
              desc: tLocal('从 13 个地区并发测延迟与丢包', 'Ping this domain from 13 global regions'),
              meta: 'Ping',
              href: pLocal('/ping') + '#host=' + encodeURIComponent(domain)
            });
            results.push({
              group: 'direct',
              title: tLocal('DNS 污染检测：' + domain, 'DNS Poisoning Check: ' + domain),
              desc: tLocal('对比 DoH 干净基线与大陆/海外多节点解析结果', 'Compare DoH baselines against China & overseas DNS probes'),
              meta: 'DNS',
              href: pLocal('/dns-check') + '?domain=' + encodeURIComponent(domain)
            });
            results.push({
              group: 'direct',
              title: tLocal('Whois / RDAP：' + domain, 'Whois / RDAP: ' + domain),
              desc: tLocal('查询该域名的注册商、状态与到期时间', 'Query domain registrar, status & expiry via RDAP'),
              meta: 'RDAP',
              href: pLocal('/whois') + '?q=' + encodeURIComponent(domain)
            });
          }
        }
      }
    }

    if (!q) {
      CATALOG.forEach(function (entry) {
        results.push({
          group: entry.group,
          title: useEn ? entry.en : entry.zh,
          desc: useEn ? entry.enDesc : entry.zhDesc,
          meta: entry.path,
          href: pLocal(entry.path)
        });
      });
      return results;
    }

    var low = q.toLowerCase();
    var tokens = low.split(/\s+/).filter(Boolean);
    var scored = [];
    for (var i = 0; i < CATALOG.length; i++) {
      var item = CATALOG[i];
      var sc = scoreEntry(item, tokens, low);
      if (sc > 0) scored.push({ entry: item, score: sc });
    }
    scored.sort(function (a, b) { return b.score - a.score; });

    scored.forEach(function (row) {
      results.push({
        group: row.entry.group,
        title: useEn ? row.entry.en : row.entry.zh,
        desc: useEn ? row.entry.enDesc : row.entry.zhDesc,
        meta: row.entry.path,
        href: pLocal(row.entry.path)
      });
    });

    return results;
  }

  /* 暴露纯函数便于单元测试与外部调用 */
  window.JudgeCmdk = {
    CATALOG: CATALOG,
    isValidIPv4: isValidIPv4,
    isValidIPv6: isValidIPv6,
    parseAsnQuery: parseAsnQuery,
    parseDomainQuery: parseDomainQuery,
    searchCommands: searchCommands
  };

  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;

  /* 避免重复挂载 */
  if (document.querySelector('[data-cmdk-root]')) return;

  var isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');

  function syncTriggerLabels() {
    var triggers = document.querySelectorAll('[data-cmdk-open]');
    for (var i = 0; i < triggers.length; i++) {
      var kbd = triggers[i].querySelector('.cmdk-trigger__kbd');
      if (kbd) kbd.textContent = isMac ? '⌘K' : 'Ctrl K';
    }
  }

  /* 构建模态 DOM（纯 DOM API，零内联样式与事件） */
  var backdrop = document.createElement('div');
  backdrop.className = 'cmdk-backdrop';
  backdrop.hidden = true;
  backdrop.setAttribute('data-cmdk-root', '');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', T('快捷命令面板', 'Quick command palette'));

  var panel = document.createElement('div');
  panel.className = 'cmdk-panel';

  var head = document.createElement('div');
  head.className = 'cmdk-head';

  var icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('class', 'cmdk-head__icon');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '2');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.setAttribute('aria-hidden', 'true');
  var circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '11');
  circle.setAttribute('cy', '11');
  circle.setAttribute('r', '7');
  var line = document.createElementNS(SVG_NS, 'path');
  line.setAttribute('d', 'm20 20-3.5-3.5');
  icon.appendChild(circle);
  icon.appendChild(line);

  var input = document.createElement('input');
  input.type = 'search';
  input.className = 'cmdk-input';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'cmdk-listbox');
  input.setAttribute('aria-autocomplete', 'list');

  var escBtn = document.createElement('button');
  escBtn.type = 'button';
  escBtn.className = 'cmdk-esc';
  escBtn.textContent = 'ESC';

  head.appendChild(icon);
  head.appendChild(input);
  head.appendChild(escBtn);

  var list = document.createElement('div');
  list.className = 'cmdk-list';
  list.id = 'cmdk-listbox';
  list.setAttribute('role', 'listbox');

  var foot = document.createElement('div');
  foot.className = 'cmdk-foot';
  var footHints = document.createElement('div');
  footHints.className = 'cmdk-foot__hints';
  var footTip = document.createElement('span');
  foot.appendChild(footHints);
  foot.appendChild(footTip);

  panel.appendChild(head);
  panel.appendChild(list);
  panel.appendChild(foot);
  backdrop.appendChild(panel);
  document.body.appendChild(backdrop);

  var items = [];
  var activeIdx = 0;
  var prevFocus = null;
  var isOpen = false;

  function updateChromeText() {
    backdrop.setAttribute('aria-label', T('快捷命令面板', 'Quick command palette'));
    input.placeholder = T('搜索工具、页面，或直接输入 IP / AS号 / 域名…', 'Search tools & pages, or type an IP / ASN / domain…');
    footHints.textContent = '';
    var h1 = document.createElement('span');
    var k1 = document.createElement('kbd'); k1.textContent = '↑↓';
    h1.appendChild(k1);
    h1.appendChild(document.createTextNode(' ' + T('选择', 'Navigate')));
    var h2 = document.createElement('span');
    var k2 = document.createElement('kbd'); k2.textContent = 'Enter';
    h2.appendChild(k2);
    h2.appendChild(document.createTextNode(' ' + T('跳转', 'Open')));
    var h3 = document.createElement('span');
    var k3 = document.createElement('kbd'); k3.textContent = 'Esc';
    h3.appendChild(k3);
    h3.appendChild(document.createTextNode(' ' + T('关闭', 'Close')));
    footHints.appendChild(h1);
    footHints.appendChild(h2);
    footHints.appendChild(h3);
    footTip.textContent = T('支持直接输入 IPv4/IPv6 或 AS15169', 'Supports direct IPv4/IPv6 or AS15169');
  }

  function renderList() {
    items = searchCommands(input.value);
    activeIdx = 0;
    list.textContent = '';

    if (!items.length) {
      var empty = document.createElement('div');
      empty.className = 'cmdk-empty';
      empty.textContent = T('没有找到匹配的工具或页面，试试输入 IP 地址、AS 号或英文关键词。', 'No matching tools or pages. Try an IP address, ASN, or another keyword.');
      list.appendChild(empty);
      return;
    }

    var lastGroup = '';
    var itemNodes = [];

    items.forEach(function (item, idx) {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        var gInfo = GROUP_TITLES[item.group] || { zh: item.group, en: item.group };
        var gEl = document.createElement('div');
        gEl.className = 'cmdk-group';
        gEl.textContent = T(gInfo.zh, gInfo.en);
        list.appendChild(gEl);
      }

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmdk-item' + (idx === activeIdx ? ' is-active' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', idx === activeIdx ? 'true' : 'false');
      btn.setAttribute('data-cmdk-idx', String(idx));

      var main = document.createElement('span');
      main.className = 'cmdk-item__main';
      var title = document.createElement('span');
      title.className = 'cmdk-item__title';
      title.textContent = item.title;
      var desc = document.createElement('span');
      desc.className = 'cmdk-item__desc';
      desc.textContent = item.desc;
      main.appendChild(title);
      main.appendChild(desc);

      var meta = document.createElement('span');
      meta.className = 'cmdk-item__meta';
      meta.textContent = item.meta;

      btn.appendChild(main);
      btn.appendChild(meta);

      btn.addEventListener('mouseenter', function () {
        setActive(idx, false);
      });
      btn.addEventListener('click', function () {
        selectIndex(idx);
      });

      list.appendChild(btn);
      itemNodes.push(btn);
    });
  }

  function setActive(idx, scroll) {
    if (!items.length) return;
    var next = (idx + items.length) % items.length;
    activeIdx = next;
    var nodes = list.querySelectorAll('.cmdk-item');
    for (var i = 0; i < nodes.length; i++) {
      var on = i === activeIdx;
      nodes[i].classList.toggle('is-active', on);
      nodes[i].setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && scroll && nodes[i].scrollIntoView) {
        nodes[i].scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function navigateTo(href) {
    close();
    if (!href) return;
    if (window.JudgeSpa && typeof window.JudgeSpa.navigate === 'function') {
      try {
        var u = new URL(href, location.origin);
        window.JudgeSpa.navigate(u.href);
        return;
      } catch (e) { /* fallback */ }
    }
    location.href = href;
  }

  function selectIndex(idx) {
    var chosen = items[idx];
    if (!chosen) return;
    navigateTo(chosen.href);
  }

  function open(prefill) {
    if (isOpen) {
      input.focus();
      input.select();
      return;
    }
    prevFocus = document.activeElement;
    isOpen = true;
    var openNav = document.querySelector('[data-navbar].is-open');
    if (openNav) {
      openNav.classList.remove('is-open');
      var navToggle = openNav.querySelector('[data-nav-toggle]');
      if (navToggle) navToggle.setAttribute('aria-expanded', 'false');
    }
    updateChromeText();
    if (typeof prefill === 'string') input.value = prefill;
    else input.value = '';
    backdrop.hidden = false;
    renderList();
    window.requestAnimationFrame(function () {
      input.focus();
    });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    backdrop.hidden = true;
    if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) {
      try { prevFocus.focus(); } catch (e) { /* ignore */ }
    }
    prevFocus = null;
  }

  window.JudgeCmdk.open = open;
  window.JudgeCmdk.close = close;

  input.addEventListener('input', renderList);
  escBtn.addEventListener('click', close);

  backdrop.addEventListener('click', function (e) {
    if (e.target === backdrop) close();
  });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(activeIdx + 1, true);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(activeIdx - 1, true);
    } else if (e.key === 'Enter') {
      if (e.isComposing) return;
      e.preventDefault();
      selectIndex(activeIdx);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });

  document.addEventListener('keydown', function (e) {
    var key = (e.key || '').toLowerCase();
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && key === 'k') {
      e.preventDefault();
      if (isOpen) close();
      else open();
      return;
    }
    if (key === 'escape' && isOpen) {
      e.preventDefault();
      close();
    }
  });

  /* 委托监听顶栏（或页面内任意）[data-cmdk-open] 触发按钮，兼容 SPA 导航 */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-cmdk-open]') : null;
    if (!btn) return;
    e.preventDefault();
    open();
  });

  document.addEventListener('judgeip:after-swap', function () {
    syncTriggerLabels();
    if (isOpen) close();
  });

  syncTriggerLabels();
})();
