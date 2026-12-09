/**
 * 首页评分的全部规则。lookupIpFull 按这里的分值计分，/scoring 页面和 curl 文本报告也从这里取数，
 * 页面上公布的规则与实际计分因此是同一份，不会各说各话。
 */
export const SCORE_BASE = 98;
export const SCORE_MIN = 5;
export const SCORE_MAX = 99;

export const SCORE_DELTAS = {
  /* 机房全票时的扣分；赞成票占比低时按比例减轻，最少扣 40% */
  hosting: -40,
  hostingMinority: -12,
  asnConflict: -10,
  cdn: -25,
  business: -6,
  leased: -8,
  mobile: 2,
  nonNative: -6,
  proxy: -24,
  proxySingle: -12,
  reputation: -18,
  reputationModerate: -40,
  reputationSevere: -65,
  manyPorts: -5,
} as const;

/* 开放端口数超过这个值才扣分 */
export const MANY_PORTS_THRESHOLD = 6;

export type ScoreConfidence = 'high' | 'medium' | 'low' | 'none';

export const SCORE_GRADES: Array<{ grade: string; min: number }> = [
  { grade: 'A+', min: 90 },
  { grade: 'A', min: 80 },
  { grade: 'B', min: 68 },
  { grade: 'C', min: 50 },
  { grade: 'D', min: 30 },
  { grade: 'F', min: 0 },
];

export type ScoreFactorKey = 'network' | 'native' | 'proxy' | 'reputation' | 'ports' | 'coverage' | 'safety' | 'clamp';
export type ReputationCoverage = 'complete' | 'limited' | 'unavailable';
export const COVERAGE_CAPS = { complete: 99, limited: 79, unavailable: 59 } as const;
export const REPUTATION_CAPS = { none: 99, mild: 99, moderate: 49, severe: 29 } as const;
/* 商业/企业网络的总分保守上限。这类网络是平台风控的重点审查对象，而免费威胁源
 * （DNSBL/IPsum/Shodan/proxycheck risk）对它们的覆盖天然有限——看不到威胁不等于平台
 * 也看不到。因此即使威胁证据干净，也不给「优」，封顶在「良好」上沿。与 COVERAGE_CAPS.limited
 * 同值，语义自洽：非住宅网络的威胁覆盖视为天然有限。机房/数据中心网络已有 -40 重扣与风险
 * 上限，不在此列；住宅宽带与移动网络不受影响。 */
export const NON_RESIDENTIAL_CAP = 79;

export interface ScoreRuleRow {
  when: { zh: string; en: string };
  delta: number;
}

export interface ScoreRule {
  key: Exclude<ScoreFactorKey, 'clamp'>;
  label: { zh: string; en: string };
  rows: ScoreRuleRow[];
  basis: { zh: string; en: string };
  sources: Array<string | { zh: string; en: string }>;
}

export const SCORE_RULES: ScoreRule[] = [
  {
    key: 'network',
    label: { zh: '网络类型', en: 'Network type' },
    rows: [
      { when: { zh: '数据中心 / 云主机（按标记机房的来源占比，最少扣 40%）', en: 'Data center / cloud hosting (scaled by the share of sources that say so, at least 40%)' }, delta: SCORE_DELTAS.hosting },
      { when: { zh: '只有少数来源标记为机房', en: 'Only a minority of sources say data center' }, delta: SCORE_DELTAS.hostingMinority },
      { when: { zh: 'ASN 自称与独立证据冲突（另加，抑制双 ISP）', en: 'ASN self-declared vs independent evidence conflict (additional, suppresses Dual ISP)' }, delta: SCORE_DELTAS.asnConflict },
      { when: { zh: 'CDN / 任播网络', en: 'CDN / anycast network' }, delta: SCORE_DELTAS.cdn },
      { when: { zh: '商业网络 / 企业专线', en: 'Business / commercial transit' }, delta: SCORE_DELTAS.business },
      { when: { zh: `商业 / 企业网络即使威胁证据干净，总分也不超过 ${NON_RESIDENTIAL_CAP}（免费源覆盖有限，保守计分）`, en: `Business / commercial networks are capped at ${NON_RESIDENTIAL_CAP} even with clean threat evidence (free-source coverage is limited; conservative scoring)` }, delta: 0 },
      { when: { zh: '租用地址段（另加）', en: 'Leased range (additional)' }, delta: SCORE_DELTAS.leased },
      { when: { zh: '移动网络', en: 'Mobile network' }, delta: SCORE_DELTAS.mobile },
      { when: { zh: '家庭宽带、教育网', en: 'Residential broadband, education' }, delta: 0 },
    ],
    basis: {
      zh: '综合本站 ASN 库、PeeringDB 自治系统登记类型、运营商名称关键词，以及 ipapi.is、ipquery.io、proxycheck.io 的多源标记交叉判定。是否机房按来源加权投票 E = H / (H + N)，缺失值不计入分母：至少两家、或唯一回答的一家标记为机房才判成机房，扣分随赞成票占比加重；只有一家标记、其余都说不是时只轻扣分。当 PeeringDB 或运营商自称家宽/企业而独立情报库或 Radar 机器人占比强烈指向机房时，标记「!」自称冲突并额外扣分、同时取消双 ISP。相反，经低机器人占比或多源佐证的高信誉消费级 ASN，对纯数据库型轻扣分给予最多 25% 减免（不影响硬实测与黑名单）。地址段的 RDAP 登记方与宣告它的 ASN 不是同一家，且该 ASN 注册不满两年或没有 PeeringDB 登记时，视为租用地址段：按商业网络计，另扣分，不显示家庭宽带或双 ISP。内置 ASN 表里的运营商不做这项判断。',
      en: 'Cross-classified from the curated ASN table, PeeringDB network type, operator keywords, and hosting / mobile flags from ipapi.is, ipquery.io and proxycheck.io. Data center status uses weighted voting E = H / (H + N) with missing values excluded from both numerator and denominator: it takes two sources, or the only source that answered, to call it a data center, and the deduction scales with agreement; a lone dissenting flag only costs a small deduction. When self-declared metadata (PeeringDB or org name) claims residential/ISP/enterprise while independent DBs or Radar bot share point to hosting, a "!" conflict badge and extra penalty apply and Dual ISP is suppressed. Conversely, reputable consumer ASNs corroborated by low Radar bot share or clean opposing sources receive up to 25% relief on DB-only soft flags (never on hard observations or blocklists). When the RDAP registrant and announcing ASN differ and the ASN is under two years old or absent from PeeringDB, the range counts as leased: scored as business with an extra deduction and never residential or Dual ISP.',
    },
    sources: [{ zh: 'JudgeIP ASN 表', en: 'JudgeIP ASN table' }, 'PeeringDB', 'RDAP', 'ipapi.is', 'ipquery.io', 'proxycheck.io'],
  },
  {
    key: 'native',
    label: { zh: '原生 IP', en: 'Native IP' },
    rows: [
      { when: { zh: '注册国家与定位国家不一致，或地址段登记机构位于别国（广播 IP）', en: 'Registered country differs from geolocated country, or the range registrant is based in another country (geo-announced IP)' }, delta: SCORE_DELTAS.nonNative },
      { when: { zh: '两者一致，或网络类型为 CDN', en: 'Both match, or the network is a CDN' }, delta: 0 },
    ],
    basis: {
      zh: '注册国家取自 RIR WHOIS / RDAP 记录里的国家字段，定位国家取自多源地理库。两者相同，且 RDAP 里地址段登记机构的地址也在同一国家，记为原生 IP。国家字段可以由持有方随意填写，登记机构的地址更难改，所以两者都要对得上。内置 ASN 表里的家宽和移动运营商只看国家字段。',
      en: 'The registered country comes from RIR WHOIS / RDAP records; the geolocated country comes from geolocation databases. An IP counts as native when both match and the range registrant\'s RDAP address is in the same country. Holders can set the country field freely, while the registrant address is harder to change, so both have to agree. Residential and mobile carriers in the curated ASN table are judged on the country field only.',
    },
    sources: ['RIPEstat whois', 'RDAP', 'ipapi.is', 'ipquery.io'],
  },
  {
    key: 'proxy',
    label: { zh: '代理 / VPN / Tor', en: 'Proxy / VPN / Tor' },
    rows: [
      { when: { zh: 'Tor、VPN 出口段或 VPN 专用 ASN，或至少两家来源标记为代理 / VPN', en: 'Tor, a VPN exit range or VPN ASN, or at least two sources flag proxy / VPN' }, delta: SCORE_DELTAS.proxy },
      { when: { zh: '只有一家来源标记，或只开放了代理软件专用端口（机房地址仅 proxycheck 一家标记时不计）', en: 'A single source flags it, or only a proxy-software port is open (a proxycheck-only flag on a data center address is not counted)' }, delta: SCORE_DELTAS.proxySingle },
    ],
    basis: {
      zh: '综合 ipapi.is、ipquery.io、proxycheck.io 的 proxy / vpn / tor 标记、Shodan 的 vpn / tor 标签、是否开放 1080、3128、9050 等代理软件专用端口，以及 ASN 是否属于商业 VPN 骨干网。',
      en: 'Combines proxy / vpn / tor flags from ipapi.is, ipquery.io and proxycheck.io, Shodan vpn / tor tags, open proxy-software ports such as 1080, 3128 and 9050, and commercial VPN ASNs.',
    },
    sources: ['ipapi.is', 'ipquery.io', 'proxycheck.io', 'Shodan InternetDB'],
  },
  {
    key: 'reputation',
    label: { zh: '黑名单与威胁记录', en: 'Blocklists and threat records' },
    rows: [
      { when: { zh: '单项 DNSBL、低强度聚合名单命中、近 30 天曾被 2–4 份 IPsum 名单收录或历史 CVE', en: 'A DNSBL hit, low-strength aggregate listing, 2–4 IPsum lists within the last 30 days, or historical CVEs' }, delta: SCORE_DELTAS.reputation },
      { when: { zh: '扫描/滥用标记、当天 IPsum 至少 3 份底层名单、近 30 天曾被至少 5 份收录或风险分达到中度阈值', en: 'Scanner/abuser flag, same-day IPsum count at least 3, at least 5 lists within the last 30 days, or moderate risk threshold' }, delta: SCORE_DELTAS.reputationModerate },
      { when: { zh: '失陷/恶意软件标记、当天 IPsum 至少 5 份底层名单或严重风险阈值', en: 'Compromise/malware tag, same-day IPsum count at least 5, or severe risk threshold' }, delta: SCORE_DELTAS.reputationSevere },
    ],
    basis: {
      zh: '四个 DNSBL、IPsum 聚合名单（含同 /24 邻居命中数）、Shodan 与可选 AbuseIPDB/ipapi.is 分级取最严重一档，不把相关名单逐项累加。AbuseIPDB ≥25/75、ipquery ≥65/90、proxycheck ≥75/90 分别为中度/重度；当代理/机房维度已扣分时，纯数据库风险分应用重叠折扣 1 − 0.4·max(代理权重, Tor 权重, 0.5·机房权重) 避免重复扣分（硬黑名单与实测漏洞不打折）。中度最高 49，重度最高 29。IPsum 的底层名单数不是独立来源票数；规则未经标注样本校准。',
      en: 'Takes the strongest tier across four DNSBLs, the IPsum aggregate (plus same-/24 neighbor count), Shodan and optional AbuseIPDB/ipapi.is, without stacking correlated hits. Moderate/severe thresholds: AbuseIPDB 25/75, ipquery 65/90, proxycheck 75/90; DB-only risk scores apply an overlap discount 1 − 0.4·max(anonE, torE, 0.5·hostingE) when proxy/hosting already penalized the IP (hard blocklists and CVEs are never discounted). Moderate caps at 49, severe at 29. IPsum counts are not independent votes. These rules are not calibrated against labeled outcomes.',
    },
    sources: ['SpamCop', 'DroneBL', 'Barracuda', 'UCEPROTECT', 'IPsum', 'Shodan InternetDB', 'proxycheck.io', 'ipquery.io', 'AbuseIPDB (optional)', 'ipapi.is (optional)'],
  },
  {
    key: 'ports',
    label: { zh: '开放端口数量', en: 'Open ports' },
    rows: [
      { when: { zh: `开放端口超过 ${MANY_PORTS_THRESHOLD} 个`, en: `More than ${MANY_PORTS_THRESHOLD} open ports` }, delta: SCORE_DELTAS.manyPorts },
    ],
    basis: {
      zh: '端口数据来自 Shodan InternetDB 的历史扫描结果，不是实时探测，仅支持 IPv4（IPv6 地址此项记 0 分并标注为中置信度）。',
      en: 'Port data comes from past scans in Shodan InternetDB, not a live probe, and covers IPv4 only (IPv6 addresses skip this item with medium confidence).',
    },
    sources: ['Shodan InternetDB'],
  },
];

export function clampScore(raw: number): number {
  return Math.max(SCORE_MIN, Math.min(SCORE_MAX, Math.round(raw)));
}

export function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : delta < 0 ? `−${Math.abs(delta)}` : '0';
}
