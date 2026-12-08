export interface HomeScenarioLink {
  labelZh: string;
  labelEn: string;
  path: string;
}

export interface HomeScenarioItem {
  id: string;
  icon: 'ai' | 'video' | 'cart' | 'card' | 'tv' | 'social' | 'radar' | 'shield';
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  links: HomeScenarioLink[];
}

export interface MultiSourceCompareCard {
  kind: 'single' | 'multi';
  badgeZh: string;
  badgeEn: string;
  titleZh: string;
  titleEn: string;
  pointsZh: string[];
  pointsEn: string[];
}

export const MULTI_SOURCE_COMPARE: MultiSourceCompareCard[] = [
  {
    kind: 'single',
    badgeZh: '传统方式',
    badgeEn: 'Single-DB Lookup',
    titleZh: '单一数据库盲区多',
    titleEn: 'Blind spots in a single feed',
    pointsZh: [
      '各库更新周期差异大，广播 IP 极易被误判为原生家宽',
      '只给一个黑盒分数，看不到扣分原因与原始字段',
      '无法同时核验黑名单、同段 /24 污染、RPKI 与开放端口',
    ],
    pointsEn: [
      'Stale single-vendor feeds frequently misclassify geo-announced or hosting IPs',
      'Black-box risk scores hide which source flagged the address and why',
      'Misses live DNSBL hits, /24 neighbor abuse, RPKI status and open proxy ports',
    ],
  },
  {
    kind: 'multi',
    badgeZh: 'JudgeIP 多源交叉验证',
    badgeEn: 'JudgeIP Cross-Verification',
    titleZh: '并发聚合 · 逐项附原始证据',
    titleEn: 'Concurrent aggregation with raw evidence',
    pointsZh: [
      '实时并发聚合多库 GeoIP、RIR RDAP、ASN 画像、DNSBL、IPsum 与 Shodan',
      '全绿纯净 / 见红告警一目了然，每条扣分展开可见原始来源字段',
      '同步联动本机 WebRTC / DNS / 分流出口体检，排查 IP 与环境双重穿帮',
    ],
    pointsEn: [
      'Streams multi-DB GeoIP, RIR RDAP, ASN intelligence, DNSBLs, IPsum and Shodan in parallel',
      'Instant green-clean / red-risk signal matrix with expandable source evidence per deduction',
      'Pairs IP reputation with WebRTC, DNS and split-routing checks to catch local leaks too',
    ],
  },
];

export const HOME_SCENARIOS: HomeScenarioItem[] = [
  {
    id: 'ai',
    icon: 'ai',
    titleZh: 'AI 大模型访问',
    titleEn: 'AI Platforms & Coding Agents',
    descZh: '排查 Claude、ChatGPT、Codex 与 Gemini 的地区支持、云机房风控与出口一致性，减少封号与弹盾。',
    descEn: 'Check region eligibility, hosting flags and exit consistency for Claude, ChatGPT, Codex and Gemini.',
    links: [
      { labelZh: 'Claude 检测', labelEn: 'Claude Check', path: '/claude' },
      { labelZh: 'ChatGPT IP', labelEn: 'ChatGPT IP', path: '/t/chatgpt-ip' },
      { labelZh: '24 平台判定', labelEn: '24 Platforms', path: '/platforms' },
    ],
  },
  {
    id: 'tiktok',
    icon: 'video',
    titleZh: 'TikTok 运营与直播矩阵',
    titleEn: 'TikTok & Short-Video Ops',
    descZh: '核验出口是否为目标区原生住宅 IP、双 ISP 与同 /24 网段洁净度，降低限流、0 播放与风控概率。',
    descEn: 'Verify native residential status, dual-ISP registration and /24 neighbor cleanliness before scaling accounts.',
    links: [
      { labelZh: 'TikTok IP 核验', labelEn: 'TikTok IP', path: '/tiktok-ip' },
      { labelZh: 'TikTok Shop', labelEn: 'TikTok Shop', path: '/t/tiktok-shop-ip' },
      { labelZh: '住宅 IP 识别', labelEn: 'Residential IP', path: '/residential-ip' },
    ],
  },
  {
    id: 'ecommerce',
    icon: 'cart',
    titleZh: '跨境电商防关联',
    titleEn: 'Cross-Border E-Commerce',
    descZh: '为 Amazon、eBay 等店铺登录筛选独享低共享、无近期黑名单摘帽余波的稳定网络环境。',
    descEn: 'Screen dedicated, low-sharing exits free of recent blocklist history for Amazon and eBay stores.',
    links: [
      { labelZh: 'Amazon 店铺 IP', labelEn: 'Amazon IP', path: '/t/amazon-ip' },
      { labelZh: 'eBay 店铺 IP', labelEn: 'eBay IP', path: '/t/ebay-ip' },
    ],
  },
  {
    id: 'payments',
    icon: 'card',
    titleZh: '跨境收款与金融注册',
    titleEn: 'Payments & Fintech Signups',
    descZh: '在注册或登录 PayPal、Stripe、Wise 前核对高危代理标记、机房属性与时区语言一致性。',
    descEn: 'Check proxy/VPN flags, datacenter tags and timezone/language alignment before PayPal, Stripe or Wise logins.',
    links: [
      { labelZh: 'PayPal IP', labelEn: 'PayPal IP', path: '/t/paypal-ip' },
      { labelZh: 'Stripe IP', labelEn: 'Stripe IP', path: '/t/stripe-ip' },
      { labelZh: 'Wise IP', labelEn: 'Wise IP', path: '/t/wise-ip' },
    ],
  },
  {
    id: 'streaming',
    icon: 'tv',
    titleZh: '流媒体与原生归属核验',
    titleEn: 'Streaming & Native Origin',
    descZh: '交叉比对 RIR 注册国家与多库 GeoIP 共识，判断是否为本地原生 IP，辅助排查 Netflix / Disney+ 锁区。',
    descEn: 'Cross-check RIR registry country against multi-DB GeoIP consensus to separate native IPs from geo-announced ranges.',
    links: [
      { labelZh: '原生 IP 核验', labelEn: 'Native IP', path: '/native-ip' },
      { labelZh: 'Netflix IP', labelEn: 'Netflix IP', path: '/t/netflix-ip' },
      { labelZh: 'Disney+ IP', labelEn: 'Disney+ IP', path: '/t/disney-ip' },
    ],
  },
  {
    id: 'social',
    icon: 'social',
    titleZh: '海外社媒登录与养号',
    titleEn: 'Social Media Risk Checks',
    descZh: '评估 X、Reddit 等社媒平台对当前出口的验证码与封禁倾向，避开高污染公共代理池。',
    descEn: 'Spot high-friction proxy pools and dirty ASN ranges before logging into X or Reddit accounts.',
    links: [
      { labelZh: 'X / Twitter IP', labelEn: 'X IP', path: '/t/x-ip' },
      { labelZh: 'Reddit IP', labelEn: 'Reddit IP', path: '/t/reddit-ip' },
      { labelZh: '住宅 IP 标准', labelEn: 'Residential IP', path: '/residential-ip' },
    ],
  },
  {
    id: 'proxy-audit',
    icon: 'radar',
    titleZh: '节点筛选与家宽验货',
    titleEn: 'Node Screening & Audits',
    descZh: '支持连拍选节点、多 IP 并排对比、脱敏验货单分享与本机 6 项环境体检，快速淘汰脏节点。',
    descEn: 'Compare multiple candidate exits side by side, generate masked audit receipts and run 6-point leak checkups.',
    links: [
      { labelZh: '多 IP 对比', labelEn: 'Compare IPs', path: '/compare' },
      { labelZh: '环境体检', labelEn: 'Env Checkup', path: '/check' },
      { labelZh: '我的出口', labelEn: 'My Egress', path: '/egress' },
    ],
  },
  {
    id: 'secops',
    icon: 'shield',
    titleZh: '安全溯源与网络排障',
    titleEn: 'SecOps & Network Diagnostics',
    descZh: '一键查看 ASN 档案、Whois/RDAP 原始记录、BGP/RPKI 路由授权及 DNS/WebRTC 泄漏链路。',
    descEn: 'Inspect ASN profiles, raw Whois/RDAP records, BGP/RPKI status and DNS or WebRTC leak paths.',
    links: [
      { labelZh: 'ASN 目录', labelEn: 'ASN Directory', path: '/asn' },
      { labelZh: 'Whois / RDAP', labelEn: 'Whois / RDAP', path: '/whois' },
      { labelZh: 'DNS 泄漏', labelEn: 'DNS Leak', path: '/dnsleak' },
      { labelZh: 'WebRTC 泄漏', labelEn: 'WebRTC Leak', path: '/webrtc' },
    ],
  },
];
