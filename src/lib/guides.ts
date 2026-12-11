export type GuideCategory = 'ai' | 'ip' | 'leak' | 'routing';

export interface GuideToolLink {
  path: string;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
}

export interface GuideMeta {
  slug: string;
  category: GuideCategory;
  titleZh: string;
  titleEn: string;
  shortLabelZh: string;
  shortLabelEn: string;
  descZh: string;
  descEn: string;
  readMin: number;
  keywordsZh?: string;
  keywordsEn?: string;
  faq?: { questionZh: string; questionEn: string; answerZh: string; answerEn: string }[];
  datePublished: string;
  dateModified: string;
  tools: GuideToolLink[];
  relatedSlugs: string[];
}

export const GUIDE_CATEGORIES: Array<{ key: 'all' | GuideCategory; zh: string; en: string }> = [
  { key: 'all', zh: '全部指南', en: 'All guides' },
  { key: 'ai', zh: 'AI 访问与风控', en: 'AI access & risk' },
  { key: 'ip', zh: 'IP 归属与纯净度', en: 'IP reputation' },
  { key: 'leak', zh: '隐私泄漏与指纹', en: 'Leaks & browser' },
  { key: 'routing', zh: '代理分流与 CLI', en: 'Split routing & CLI' },
];

export const GUIDES: GuideMeta[] = [
  {
    slug: 'ip-purity',
    category: 'ip',
    titleZh: "IP 纯净度是什么？看懂分数与扣分",
    titleEn: "What Is IP Purity? Read Scores and Deductions",
    shortLabelZh: "IP 纯净度是什么",
    shortLabelEn: "What Is IP Purity? Read Scores and Deductions",
    descZh: "读懂 JudgeIP 分数、等级和逐项扣分，核对原始证据与信誉覆盖。",
    descEn: "Read JudgeIP scores, grades, deductions and reputation coverage alongside the underlying evidence.",
    keywordsZh: "IP纯净度,IP评分,信誉覆盖",
    keywordsEn: "IP purity, IP score, reputation coverage",
    readMin: 3,
    datePublished: '2026-12-11',
    dateModified: '2026-12-11',
    tools: [
      { path: '/', labelZh: "IP 深度体检", labelEn: "IP evidence check", descZh: '', descEn: '' },
      { path: '/compare', labelZh: "多 IP 对比", labelEn: "Compare IPs", descZh: '', descEn: '' },
      { path: '/platforms', labelZh: "平台场景参考", labelEn: "Platform checks", descZh: '', descEn: '' },
      { path: '/scoring', labelZh: "评分规则", labelEn: "Scoring rules", descZh: '', descEn: '' },
    ],
    relatedSlugs: ["residential-ip-check","datacenter-vs-residential","claude-environment-check"],
    faq: [
      {
        questionZh: "为什么有时没有分数？",
        answerZh: "保留地址不适用。关键数据缺失时，先查看查询状态和已有证据。",
        questionEn: "Why is my score blank?",
        answerEn: "Reserved addresses are ineligible. When critical inputs are missing, review the lookup status and available evidence.",
      },
      {
        questionZh: "高分能预测平台是否接受吗？",
        answerZh: "分数汇总公开证据。平台按自己的资格和风控规则做决定。",
        questionEn: "Does a high score predict acceptance?",
        answerEn: "The score summarizes public evidence. Providers make decisions using their own eligibility and risk rules.",
      },
    ],
  },
  {
    slug: 'residential-ip-check',
    category: 'ip',
    titleZh: "住宅 IP 验货：购买前怎么核验",
    titleEn: "How to Verify a Residential IP Before Buying",
    shortLabelZh: "住宅 IP 验货",
    shortLabelEn: "How to Verify a Residential IP Before Buying",
    descZh: "从试用线路的实际出口入手，用 ASN、地址登记和多源类型证据识别疑似机房地址。",
    descEn: "Test your actual egress and check its ASN, address registration and independent hosting signals.",
    keywordsZh: "住宅IP验货,双ISP,ASN,住宅代理检测",
    keywordsEn: "residential IP verification, Dual ISP, ASN, residential IP check",
    readMin: 3,
    datePublished: '2026-12-11',
    dateModified: '2026-12-11',
    tools: [
      { path: '/', labelZh: "IP 深度体检", labelEn: "IP evidence check", descZh: '', descEn: '' },
      { path: '/compare', labelZh: "多 IP 对比", labelEn: "Compare IPs", descZh: '', descEn: '' },
      { path: '/residential-ip', labelZh: "住宅 IP 检测", labelEn: "Residential IP check", descZh: '', descEn: '' },
      { path: '/asn', labelZh: "ASN 目录", labelEn: "ASN directory", descZh: '', descEn: '' },
    ],
    relatedSlugs: ["ip-purity","datacenter-vs-residential","claude-environment-check"],
    faq: [
      {
        questionZh: "双 ISP 标签能证明是住宅 IP 吗？",
        answerZh: "它表示路由 ASN 和地址段登记机构都呈现运营商特征。还要核对机房、代理和登记证据。",
        questionEn: "Does Dual ISP prove residential use?",
        answerEn: "The label reflects operator evidence for the routing ASN and range registrant. Review hosting, proxy and registry evidence as well.",
      },
      {
        questionZh: "一个样本能代表整条线路吗？",
        answerZh: "它只代表查询当时的那个地址。用试用连接确认实际出口，再逐个核对轮换地址。",
        questionEn: "Can one sample represent the whole connection?",
        answerEn: "It describes one address at lookup time. Verify the egress on a trial connection and check each address you actually receive.",
      },
    ],
  },
  {
    slug: 'datacenter-vs-residential',
    category: 'ip',
    titleZh: "机房 IP 和住宅 IP 有什么区别？",
    titleEn: "Datacenter vs Residential IPs: What Is the Difference?",
    shortLabelZh: "机房 IP 和住宅 IP 有什么区别",
    shortLabelEn: "Datacenter vs Residential IPs",
    descZh: "从接入方式、ASN、登记信息和投票证据区分机房与住宅网络。",
    descEn: "Compare datacenter hosting and residential broadband using ASN, registration and independent classification evidence.",
    keywordsZh: "机房IP,住宅IP,数据中心IP,网络用途",
    keywordsEn: "datacenter IP, residential IP, hosting, network type",
    readMin: 3,
    datePublished: '2026-12-11',
    dateModified: '2026-12-11',
    tools: [
      { path: '/', labelZh: "IP 深度体检", labelEn: "IP evidence check", descZh: '', descEn: '' },
      { path: '/compare', labelZh: "多 IP 对比", labelEn: "Compare IPs", descZh: '', descEn: '' },
      { path: '/platforms', labelZh: "平台场景参考", labelEn: "Platform checks", descZh: '', descEn: '' },
      { path: '/scoring', labelZh: "评分规则", labelEn: "Scoring rules", descZh: '', descEn: '' },
    ],
    relatedSlugs: ["ip-purity","residential-ip-check","claude-environment-check"],
    faq: [
      {
        questionZh: "机房 IP 就是代理 IP 吗？",
        answerZh: "机房描述网络用途，代理是单独的使用信号。云主机和住宅连接都需要看具体证据。",
        questionEn: "Is a datacenter IP a proxy?",
        answerEn: "Datacenter describes network use. A proxy is a separate signal. Check the evidence for each connection.",
      },
      {
        questionZh: "原生 IP 就是住宅 IP 吗？",
        answerZh: "原生归属核对注册与定位国家。住宅是由 ASN、登记和独立来源支持的网络类型。",
        questionEn: "Is every native IP residential?",
        answerEn: "Native origin concerns registered and geolocated countries. Residential classification uses ASN, registry and independent type evidence.",
      },
    ],
  },
  {
    slug: 'claude-environment-check',
    category: 'ai',
    titleZh: "Claude 环境自查：时区、语言、字体和出口 IP",
    titleEn: "Claude Environment Check: Time Zone, Language, Fonts and IP",
    shortLabelZh: "Claude 环境自查",
    shortLabelEn: "Claude Environment Check",
    descZh: "了解 Claude 体检的浏览器与出口信号，核对真实设备配置及 Anthropic 服务政策。",
    descEn: "Review the browser and egress signals in the Claude check and understand Anthropic’s eligibility and policy requirements.",
    keywordsZh: "Claude环境自查,时区,浏览器语言,字体,出口IP",
    keywordsEn: "Claude environment check, time zone, browser language, fonts, egress IP",
    readMin: 3,
    datePublished: '2026-12-11',
    dateModified: '2026-12-11',
    tools: [
      { path: '/claude', labelZh: "Claude 环境体检", labelEn: "Claude environment check", descZh: '', descEn: '' },
      { path: '/', labelZh: "IP 深度体检", labelEn: "IP evidence check", descZh: '', descEn: '' },
      { path: '/platforms', labelZh: "平台场景参考", labelEn: "Platform checks", descZh: '', descEn: '' },
    ],
    relatedSlugs: ["ip-purity","residential-ip-check","datacenter-vs-residential"],
    faq: [
      {
        questionZh: "环境分与 IP 纯净度有什么区别？",
        answerZh: "环境分按 10 项浏览器信号加权。网络风险分是 100 减去 JudgeIP 的 IP 纯净度分。",
        questionEn: "How does the environment score differ from IP purity?",
        answerEn: "The environment score weights ten browser signals. The network risk score is 100 minus JudgeIP’s IP purity score.",
      },
      {
        questionZh: "体检能确认账号合规吗？",
        answerZh: "本检测用于环境自查和教育参考。请遵守 Anthropic 的使用条款及地区政策，账号状态以官方通知为准。",
        questionEn: "Can this check confirm eligibility?",
        answerEn: "Use this check for self-audit and education. Follow Anthropic’s terms and regional policies, and refer to its official notices for account status.",
      },
    ],
  },
  {
    slug: 'residential-vs-hosting',
    category: 'ip',
    titleZh: '住宅 IP 和机房 IP 到底差在哪：从技术原理到平台风控',
    titleEn: 'Residential vs Hosting IPs: What Actually Differs in Risk Engines',
    shortLabelZh: '住宅 vs 机房',
    shortLabelEn: 'Residential vs hosting',
    descZh: '为什么同一个操作换一种网络类型结果完全不同：ASN 分配、rDNS 特征、平台风控打分逻辑、广播段陷阱与分场景选择建议。',
    descEn: 'Why the same action passes on one network and triggers blocks on another: ASN ownership, rDNS patterns, risk scoring, broadcast-range traps and scenario advice.',
    readMin: 8,
    datePublished: '2026-11-28',
    dateModified: '2026-11-30',
    tools: [
      { path: '/', labelZh: 'IP 深度体检', labelEn: 'IP Deep Lookup', descZh: '查当前 IP 的 ASN、双 ISP 与 8 维纯净度评分', descEn: 'Inspect ASN, dual-ISP status and 8-factor reputation score' },
      { path: '/asn', labelZh: 'ASN 自治系统目录', labelEn: 'ASN Directory', descZh: '按住宅/机房/商业 VPN 检索全球高频 ASN', descEn: 'Browse curated residential, cloud and VPN ASNs' },
    ],
    relatedSlugs: ['native-vs-broadcast-ip', 'claude-ban-network-signals', 'ip-timezone-language-mismatch'],
  },
  {
    slug: 'claude-ban-network-signals',
    category: 'ai',
    titleZh: 'Claude 封号与风控排查：网络出口、IP 纯净度与浏览器信号全拆解',
    titleEn: 'Claude Account Bans & Risk Signals: Network Exit, IP & Browser Checklist',
    shortLabelZh: 'Claude 风控排查',
    shortLabelEn: 'Claude ban signals',
    descZh: '拆解 Claude Web、Console 与 Claude Code CLI 触发封号或手机验证的 6 类高危信号：不支持地区、多人复用机房 IP、出口飘移、IPv6 泄漏与环境不一致。',
    descEn: 'Breaks down the six highest-risk network and browser signals behind Claude Web, Console and Claude Code bans: denied regions, shared datacenter exits, IP drift, IPv6 leaks and locale mismatch.',
    readMin: 7,
    datePublished: '2026-11-30',
    dateModified: '2026-11-30',
    tools: [
      { path: '/claude', labelZh: 'Claude 10 项风控体检', labelEn: 'Claude 10-Signal Check', descZh: '逐项扫描出口地区、IP 纯净度、时区、语言与 WebRTC', descEn: 'Scores exit region, IP type, time zone, language and WebRTC' },
      { path: '/ai', labelZh: 'AI 解锁检测', labelEn: 'AI Access Check', descZh: '对比 claude.ai、console.anthropic.com 与 api.anthropic.com 出口是否一致', descEn: 'Verifies consistent exits across claude.ai and api.anthropic.com' },
      { path: '/check', labelZh: '环境体检（DNS / WebRTC 泄漏）', labelEn: 'Env Checkup (DNS / WebRTC)', descZh: '一次排查 WebRTC 真实 IP、国内 DNS 与时区语言泄漏', descEn: 'Detects WebRTC real IP, local DNS and locale leakage together' },
    ],
    relatedSlugs: ['ip-timezone-language-mismatch', 'proxy-split-routing-ai-cli', 'residential-vs-hosting'],
  },
  {
    slug: 'chatgpt-gemini-region-not-supported',
    category: 'ai',
    titleZh: 'ChatGPT / Gemini 提示地区不支持？出口、子域名与账号地区系统排查',
    titleEn: 'Fixing "Region Not Supported" on ChatGPT, Codex, Gemini & AI Studio',
    shortLabelZh: 'AI 地区不支持排查',
    shortLabelEn: 'AI region lockouts',
    descZh: '明明挂了海外节点，为什么依然报错「not available in your country」或 API 400 FAILED_PRECONDITION？逐一排查香港误踩、子域名漏分流、IPv6 GeoIP 偏移与 Google 账号关联地区。',
    descEn: 'Why ChatGPT or Gemini still says "not available in your country" or throws API 400 FAILED_PRECONDITION on an overseas proxy: Hong Kong nodes, missed subdomains, IPv6 GeoIP drift and Google account country.',
    readMin: 6,
    datePublished: '2026-11-30',
    dateModified: '2026-11-30',
    tools: [
      { path: '/gemini', labelZh: 'Gemini · AI Studio 检测', labelEn: 'Gemini · AI Studio Check', descZh: '直测 6 个 Google AI 入口可达性与海外出口地区', descEn: 'Tests 6 Google AI endpoints plus exit region and IPv6' },
      { path: '/gpt', labelZh: 'GPT · Codex 检测', labelEn: 'GPT · Codex Check', descZh: '分项核对 chatgpt.com、auth.openai.com 与 api.openai.com', descEn: 'Checks chatgpt.com, auth.openai.com and api.openai.com exits' },
      { path: '/ai', labelZh: 'AI 解锁检测', labelEn: 'AI Access Check', descZh: '一键横评 OpenAI / Anthropic / Google / xAI / Cursor 出口', descEn: 'Compares OpenAI, Anthropic, Google, xAI and Cursor exits' },
    ],
    relatedSlugs: ['proxy-split-routing-ai-cli', 'claude-ban-network-signals', 'native-vs-broadcast-ip'],
  },
  {
    slug: 'native-vs-broadcast-ip',
    category: 'ip',
    titleZh: '原生 IP 与广播 IP 怎么区分？RIR 注册地、BGP 宣告与流媒体/电商避坑',
    titleEn: 'Native vs Broadcast IPs: RIR Registration, BGP & Real-World Pitfalls',
    shortLabelZh: '原生 vs 广播 IP',
    shortLabelEn: 'Native vs broadcast IP',
    descZh: '什么是原生 IP，什么是跨国广播 IP？如何通过 RIR（ARIN/RIPE/APNIC）注册国家与实际 BGP 落地城市比对识别广播段，以及哪些场景真正需要原生 IP。',
    descEn: 'How to tell native IPs from re-announced (broadcast) subnets by comparing RIR registration country against live BGP location, and when native IPs actually matter for streaming, payments and AI.',
    readMin: 6,
    datePublished: '2026-11-30',
    dateModified: '2026-11-30',
    tools: [
      { path: '/', labelZh: 'IP 深度体检', labelEn: 'IP Deep Lookup', descZh: '自动比对 RIR 注册地与多源 GeoIP 落地点，标记广播 IP', descEn: 'Compares RIR country vs GeoIP consensus to flag broadcast ranges' },
      { path: '/asn', labelZh: 'ASN 自治系统目录', labelEn: 'ASN Directory', descZh: '核查所属 ASN 的注册国家与 BGP 宣告前缀', descEn: 'Inspects ASN registered country and BGP prefix footprint' },
      { path: '/whois', labelZh: 'WHOIS / RDAP 查询', labelEn: 'WHOIS / RDAP Lookup', descZh: '直接读取官方 RIR 网段注册记录', descEn: 'Reads authoritative RIR netblock registration records' },
    ],
    relatedSlugs: ['residential-vs-hosting', 'chatgpt-gemini-region-not-supported', 'claude-ban-network-signals'],
  },
  {
    slug: 'webrtc-dns-leak-guide',
    category: 'leak',
    titleZh: 'WebRTC 与 DNS 泄漏排查修复指南：挂了代理为什么仍暴露真实 IP',
    titleEn: 'WebRTC & DNS Leak Troubleshooting: Why Your Real IP Still Leaks',
    shortLabelZh: 'WebRTC 与 DNS 泄漏',
    shortLabelEn: 'WebRTC & DNS leaks',
    descZh: '用浏览器 STUN 候选地址与权威 DNS 回溯原理解释 WebRTC / DNS 泄漏成因，提供 Chrome、Firefox、macOS/Windows 与 Clash/Sing-box Fake-IP 的实操修复方案。',
    descEn: 'Explains how STUN ICE candidates and local recursive resolvers expose your real IP or ISP behind a proxy, with concrete fixes for Chrome, Firefox, OS resolvers and Clash/Sing-box Fake-IP.',
    readMin: 6,
    datePublished: '2026-11-30',
    dateModified: '2026-11-30',
    tools: [
      { path: '/dnsleak', labelZh: 'DNS 泄漏检测', labelEn: 'DNS Leak Test', descZh: '检测递归解析器归属地、ASN 与跨区泄漏', descEn: 'Probes recursive DNS resolver egress, ASN and region leaks' },
      { path: '/webrtc', labelZh: 'WebRTC 泄漏检测', labelEn: 'WebRTC Leak Test', descZh: '实测 STUN 反射公网 IP 与局域网候选地址', descEn: 'Probes STUN server-reflexive public and local ICE candidates' },
      { path: '/dns-tools', labelZh: 'DNS 记录查询', labelEn: 'DNS Lookup', descZh: '对比域名解析结果与 DoH 权威记录', descEn: 'Inspects A/AAAA/TXT records via DoH' },
    ],
    relatedSlugs: ['ip-timezone-language-mismatch', 'proxy-split-routing-ai-cli', 'claude-ban-network-signals'],
  },
  {
    slug: 'ip-timezone-language-mismatch',
    category: 'leak',
    titleZh: 'IP、浏览器时区与系统语言不一致：风控引擎怎么抓「伪装环境」',
    titleEn: 'IP, Time Zone & Language Mismatches: How Fraud Engines Spot Spoofed Browsers',
    shortLabelZh: '时区与语言不一致',
    shortLabelEn: 'Time-zone mismatch',
    descZh: '出口在洛杉矶，Intl 时区却是 Asia/Shanghai、Accept-Language 带 zh-CN？梳理常见浏览器一致性校验项与最小化修复清单，避免盲目安装反指纹插件反而更显眼。',
    descEn: 'US exit IP paired with Asia/Shanghai time zone and zh-CN headers is one of the cheapest cross-checks for risk engines. Learn which consistency signals matter and why aggressive spoofing extensions backfire.',
    readMin: 5,
    datePublished: '2026-11-30',
    dateModified: '2026-11-30',
    tools: [
      { path: '/fingerprint', labelZh: '浏览器指纹体检', labelEn: 'Browser Fingerprint', descZh: '检查时区、语言、Canvas/WebGL、字体与 UA 一致性', descEn: 'Checks time zone, locale, Canvas/WebGL, fonts and UA' },
      { path: '/headers', labelZh: 'HTTP 请求头与 TLS 指纹', labelEn: 'HTTP Headers & TLS', descZh: '查看服务器真实收到的 Accept-Language 与 Client Hints', descEn: 'Inspects live Accept-Language and Client Hints headers' },
      { path: '/claude', labelZh: 'Claude 风控体检', labelEn: 'Claude Risk Check', descZh: '自动对比出口地区与浏览器时区/语言偏差', descEn: 'Compares exit country against browser time zone and language' },
    ],
    relatedSlugs: ['webrtc-dns-leak-guide', 'claude-ban-network-signals', 'residential-vs-hosting'],
  },
  {
    slug: 'proxy-split-routing-ai-cli',
    category: 'routing',
    titleZh: '代理分流与终端 AI CLI 排障：解决网页能开但 Claude Code / Codex / Gemini CLI 不通',
    titleEn: 'Proxy Split Routing & Terminal AI CLI Guide: Claude Code, Codex & Gemini CLI',
    shortLabelZh: '分流与 AI CLI 排障',
    shortLabelEn: 'Split routing & AI CLI',
    descZh: '浏览器能打开 ChatGPT、Claude 和 Gemini，终端里跑 CLI 却超时或报 403？对比系统代理、HTTPS_PROXY 与 TUN 模式差异，附核心 AI 完整域名分流清单与 curl 验证命令。',
    descEn: 'ChatGPT, Claude and Gemini load fine in the browser, yet Claude Code, Codex CLI or Gemini CLI times out or returns 403. Compare system proxy, HTTPS_PROXY and TUN mode with complete AI domain lists and curl verification.',
    readMin: 7,
    datePublished: '2026-11-30',
    dateModified: '2026-11-30',
    tools: [
      { path: '/split', labelZh: '网站分流实测', labelEn: 'Split Routing Test', descZh: '检查国内直连与海外代理出口是否按预期分流', descEn: 'Verifies China-direct vs proxy exit separation' },
      { path: '/gpt', labelZh: 'GPT · Codex 检测', labelEn: 'GPT · Codex Check', descZh: '对比网页 chatgpt.com 与 api.openai.com 是否走同一节点', descEn: 'Checks chatgpt.com vs api.openai.com routing parity' },
      { path: '/gemini', labelZh: 'Gemini · AI Studio 检测', labelEn: 'Gemini · AI Studio Check', descZh: '检查 gemini.google.com 与 generativelanguage.googleapis.com', descEn: 'Checks gemini.google.com vs generativelanguage.googleapis.com' },
    ],
    relatedSlugs: ['chatgpt-gemini-region-not-supported', 'claude-ban-network-signals', 'webrtc-dns-leak-guide'],
  },
  {
    slug: 'geoip-database-divergence-measurement',
    category: 'ip',
    titleZh: '同一个 IP，三家数据库三个国家：GeoIP 分歧实测',
    titleEn: 'One IP, Three Databases, Three Countries: Measuring GeoIP Divergence',
    shortLabelZh: 'GeoIP 分歧实测',
    shortLabelEn: 'GeoIP divergence',
    descZh: '用 33 个真实查询和滚动 30 天的公开聚合数据，实测主流 GeoIP 库在多少地址上互相矛盾：保加利亚注册英国服役、南非注册美国落地、2 比 1 的脆弱多数，以及为什么「哪家最准」是个错误的问题。',
    descEn: 'Real lookups across 33 IPs plus a rolling 30-day public dataset measure how often mainstream GeoIP providers contradict each other: Bulgarian-registered blocks serving London, South-African ranges in Ohio, fragile 2-to-1 majorities — and why "which database is most accurate" is the wrong question.',
    readMin: 9,
    datePublished: '2026-12-04',
    dateModified: '2026-12-04',
    tools: [
      { path: '/data/sources', labelZh: '数据源开放观测', labelEn: 'Source Observability', descZh: '滚动 30 天各上游应答率与国家分歧率，JSON 可下载', descEn: 'Rolling 30-day answer and divergence rates per provider, JSON downloads' },
      { path: '/', labelZh: 'IP 深度体检', labelEn: 'IP Deep Lookup', descZh: '并行查询多家上游并展示逐源投票明细', descEn: 'Parallel multi-upstream lookup with per-source vote breakdown' },
      { path: '/compare', labelZh: '多 IP 对比', labelEn: 'Multi-IP Compare', descZh: '批量比较一组地址的跨源一致性', descEn: 'Batch-check cross-source consistency for a list of IPs' },
    ],
    relatedSlugs: ['how-risk-engines-read-ip-signals', 'native-vs-broadcast-ip', 'residential-vs-hosting'],
  },
  {
    slug: 'how-risk-engines-read-ip-signals',
    category: 'ip',
    titleZh: '从 92 分到 5 分：像风控引擎一样读网络信号',
    titleEn: 'From 92 to 5: Reading Network Signals Like a Risk Engine',
    shortLabelZh: '网络信号拆解',
    shortLabelEn: 'Signal anatomy',
    descZh: '33 个真实 IP 的解剖记录：为什么 8.8.8.8 只有 64 分、M247 和 Datacamp 的出口整齐停在 34 分、Tor 节点跌到个位数——网络类型、代理投票、端口指纹与黑名单如何复合成一个分数。',
    descEn: 'An autopsy of 33 real IPs: why 8.8.8.8 scores only 64, why M247 and Datacamp exits freeze at exactly 34, how Tor nodes sink to single digits — network type, proxy votes, port fingerprints and blocklists compounding into one score.',
    readMin: 8,
    datePublished: '2026-12-04',
    dateModified: '2026-12-04',
    tools: [
      { path: '/', labelZh: 'IP 深度体检', labelEn: 'IP Deep Lookup', descZh: '查看任意 IP 的完整加减分明细与证据来源', descEn: 'Full adjustment ledger with evidence sources for any IP' },
      { path: '/asn', labelZh: 'ASN 自治系统目录', labelEn: 'ASN Directory', descZh: '买 IP 前先查所属 ASN 是否被整体画像', descEn: 'Check whether an ASN is wholesale-profiled before buying' },
      { path: '/scoring', labelZh: '评分规则', labelEn: 'Scoring Rules', descZh: '每一项加减分的条件与幅度全部公开', descEn: 'Every scoring condition and weight documented' },
    ],
    relatedSlugs: ['geoip-database-divergence-measurement', 'residential-vs-hosting', 'native-vs-broadcast-ip'],
  },
];

export const GUIDE_BY_SLUG: Record<string, GuideMeta> = Object.fromEntries(
  GUIDES.map((g) => [g.slug, g]),
);
