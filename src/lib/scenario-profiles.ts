/**
 * 原生 IP、住宅 IP、TikTok IP 三个检测页与 /t/ 系列场景页共用的打分表。
 * 每个场景只看和它有关的几项，权重加起来是 100；页面上公布的权重和实际打分用的是同一份。
 * 权重是 JudgeIP 自己定的经验值，和首页的综合评分是两套数，不是任何平台的官方规则。
 */
import type { HomeIpLookupResult } from './ipcx-lookup';
import type { Lang } from './i18n';
import { MANY_PORTS_THRESHOLD } from './score-rules';

export type ScenarioId =
  | 'native-ip' | 'residential-ip' | 'tiktok-ip'
  | 'chatgpt' | 'claude' | 'gemini' | 'paypal' | 'stripe' | 'wise'
  | 'tiktok-shop' | 'amazon' | 'ebay' | 'netflix' | 'disney' | 'reddit' | 'x';
export type ScenarioCheck =
  | 'registry' | 'notCdn' | 'residential' | 'native' | 'noProxy' | 'clean' | 'fewPorts'
  | 'noTor' | 'notBusiness' | 'noSevere' | 'supportedRegion' | 'quietSubnet';
export type ScenarioStatus = 'pass' | 'partial' | 'fail' | 'unknown';
export type ScenarioLevel = 'pass' | 'warn' | 'fail' | 'unknown';

type Text = { zh: string; en: string };

export interface ScenarioItem {
  check: ScenarioCheck;
  weight: number;
}

export interface Scenario {
  id: ScenarioId;
  path: string;
  name: Text;
  items: ScenarioItem[];
}

export interface ScenarioItemResult extends ScenarioItem {
  status: ScenarioStatus;
  earned: number;
  detail: Text;
}

/* 总分低于这个数记为不符合；全部通过才记为符合 */
export const SCENARIO_FAIL_BELOW = 60;

/* AI 服务官方不支持的地区（以 OpenAI、Anthropic 公布的支持地区为准取交集）；/t/ 的 AI 场景用这个集合 */
export const AI_UNSUPPORTED_REGIONS = new Set(['CN', 'HK', 'MO', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU']);

export const SCENARIOS: Scenario[] = [
  {
    id: 'native-ip',
    path: '/native-ip',
    name: { zh: '原生 IP', en: 'Native IP' },
    items: [
      { check: 'registry', weight: 60 },
      { check: 'notCdn', weight: 25 },
      { check: 'noProxy', weight: 15 },
    ],
  },
  {
    id: 'residential-ip',
    path: '/residential-ip',
    name: { zh: '住宅 IP', en: 'Residential IP' },
    items: [
      { check: 'residential', weight: 60 },
      { check: 'noProxy', weight: 20 },
      { check: 'clean', weight: 10 },
      { check: 'fewPorts', weight: 10 },
    ],
  },
  {
    id: 'tiktok-ip',
    path: '/tiktok-ip',
    name: { zh: 'TikTok IP', en: 'TikTok IP' },
    items: [
      { check: 'residential', weight: 45 },
      { check: 'native', weight: 25 },
      { check: 'noProxy', weight: 20 },
      { check: 'clean', weight: 10 },
    ],
  },

  /* ── /t/ 场景页：AI 服务、支付、电商、流媒体与社区 ── */
  {
    id: 'chatgpt',
    path: '/t/chatgpt-ip',
    name: { zh: 'ChatGPT 可用网络', en: 'ChatGPT-ready network' },
    items: [
      { check: 'supportedRegion', weight: 30 },
      { check: 'noProxy', weight: 25 },
      { check: 'noTor', weight: 15 },
      { check: 'clean', weight: 15 },
      { check: 'native', weight: 15 },
    ],
  },
  {
    id: 'claude',
    path: '/t/claude-ip',
    name: { zh: 'Claude 可用网络', en: 'Claude-ready network' },
    items: [
      { check: 'supportedRegion', weight: 35 },
      { check: 'residential', weight: 25 },
      { check: 'noProxy', weight: 20 },
      { check: 'clean', weight: 20 },
    ],
  },
  {
    id: 'gemini',
    path: '/t/gemini-ip',
    name: { zh: 'Gemini 可用网络', en: 'Gemini-ready network' },
    items: [
      { check: 'supportedRegion', weight: 30 },
      { check: 'noProxy', weight: 25 },
      { check: 'noTor', weight: 15 },
      { check: 'clean', weight: 15 },
      { check: 'native', weight: 15 },
    ],
  },
  {
    id: 'paypal',
    path: '/t/paypal-ip',
    name: { zh: 'PayPal 收款网络', en: 'PayPal-ready network' },
    items: [
      { check: 'residential', weight: 35 },
      { check: 'native', weight: 25 },
      { check: 'noProxy', weight: 20 },
      { check: 'clean', weight: 20 },
    ],
  },
  {
    id: 'stripe',
    path: '/t/stripe-ip',
    name: { zh: 'Stripe 收款网络', en: 'Stripe-ready network' },
    items: [
      { check: 'native', weight: 30 },
      { check: 'noProxy', weight: 25 },
      { check: 'clean', weight: 25 },
      { check: 'residential', weight: 20 },
    ],
  },
  {
    id: 'wise',
    path: '/t/wise-ip',
    name: { zh: 'Wise 收款网络', en: 'Wise-ready network' },
    items: [
      { check: 'native', weight: 30 },
      { check: 'noProxy', weight: 25 },
      { check: 'clean', weight: 25 },
      { check: 'residential', weight: 20 },
    ],
  },
  {
    id: 'tiktok-shop',
    path: '/t/tiktok-shop-ip',
    name: { zh: 'TikTok Shop 运营网络', en: 'TikTok Shop-ready network' },
    items: [
      { check: 'residential', weight: 40 },
      { check: 'native', weight: 25 },
      { check: 'noProxy', weight: 20 },
      { check: 'clean', weight: 15 },
    ],
  },
  {
    id: 'amazon',
    path: '/t/amazon-ip',
    name: { zh: '亚马逊店铺网络', en: 'Amazon seller-ready network' },
    items: [
      { check: 'residential', weight: 35 },
      { check: 'native', weight: 25 },
      { check: 'noProxy', weight: 20 },
      { check: 'clean', weight: 10 },
      { check: 'quietSubnet', weight: 10 },
    ],
  },
  {
    id: 'ebay',
    path: '/t/ebay-ip',
    name: { zh: 'eBay 卖家网络', en: 'eBay seller-ready network' },
    items: [
      { check: 'residential', weight: 35 },
      { check: 'noProxy', weight: 25 },
      { check: 'clean', weight: 20 },
      { check: 'native', weight: 20 },
    ],
  },
  {
    id: 'netflix',
    path: '/t/netflix-ip',
    name: { zh: 'Netflix 解锁网络', en: 'Netflix-unlocking network' },
    items: [
      { check: 'residential', weight: 45 },
      { check: 'native', weight: 35 },
      { check: 'notBusiness', weight: 20 },
    ],
  },
  {
    id: 'disney',
    path: '/t/disney-ip',
    name: { zh: 'Disney+ 解锁网络', en: 'Disney+-unlocking network' },
    items: [
      { check: 'residential', weight: 45 },
      { check: 'native', weight: 35 },
      { check: 'notBusiness', weight: 20 },
    ],
  },
  {
    id: 'reddit',
    path: '/t/reddit-ip',
    name: { zh: 'Reddit 运营网络', en: 'Reddit-ready network' },
    items: [
      { check: 'noSevere', weight: 30 },
      { check: 'clean', weight: 25 },
      { check: 'noProxy', weight: 25 },
      { check: 'fewPorts', weight: 20 },
    ],
  },
  {
    id: 'x',
    path: '/t/x-ip',
    name: { zh: 'X（Twitter）运营网络', en: 'X (Twitter)-ready network' },
    items: [
      { check: 'clean', weight: 30 },
      { check: 'noProxy', weight: 30 },
      { check: 'noTor', weight: 20 },
      { check: 'fewPorts', weight: 20 },
    ],
  },
];

export const CHECK_LABELS: Record<ScenarioCheck, Text> = {
  registry: { zh: '注册国家与定位国家一致', en: 'Registry country matches location' },
  notCdn: { zh: '不是 CDN / 任播地址', en: 'Not a CDN / anycast address' },
  residential: { zh: '住宅或移动网络', en: 'Residential or mobile network' },
  native: { zh: '原生 IP', en: 'Native IP' },
  noProxy: { zh: '无代理标记', en: 'No proxy flag' },
  clean: { zh: '无黑名单或威胁记录', en: 'No blocklist or threat records' },
  fewPorts: { zh: `开放端口不超过 ${MANY_PORTS_THRESHOLD} 个`, en: `No more than ${MANY_PORTS_THRESHOLD} open ports` },
  noTor: { zh: '无 Tor 出口标记', en: 'No Tor exit flag' },
  notBusiness: { zh: '不是商业网络', en: 'Not a business network' },
  noSevere: { zh: '无重度威胁记录', en: 'No severe threat records' },
  supportedRegion: { zh: '定位地区受官方支持', en: 'Located in an officially supported region' },
  quietSubnet: { zh: '同 /24 段黑名单邻居少于 8 个', en: 'Fewer than 8 blocklisted /24 neighbors' },
};

export const CHECK_BASIS: Record<ScenarioCheck, Text> = {
  registry: { zh: 'RIR whois 登记的国家，对比定位库给出的国家', en: 'Country in the RIR whois record against the country from geolocation' },
  notCdn: { zh: '按 ASN 和运营商名称归类的网络类型', en: 'Network type classified from the ASN and operator name' },
  residential: { zh: '按 ASN 和运营商名称归类的网络类型', en: 'Network type classified from the ASN and operator name' },
  native: { zh: '注册国家与定位国家一致，且不是 CDN / 任播', en: 'Registry country matches location and the address is not CDN / anycast' },
  noProxy: { zh: '定位库的 proxy / vpn / tor 标记，加上 Shodan 的标签和代理端口', en: 'Proxy / VPN / Tor flags from geolocation data, plus Shodan tags and proxy ports' },
  clean: { zh: '四个 DNSBL 黑名单，加上 Shodan 的扫描、失陷标签和 CVE', en: 'Four DNSBL blocklists, plus Shodan scanner and compromise tags and CVEs' },
  fewPorts: { zh: 'Shodan InternetDB 历史扫描到的开放端口', en: 'Open ports seen in past Shodan InternetDB scans' },
  noTor: { zh: '定位库的 tor 标记与 Shodan 的 tor 标签', en: 'Tor flags from geolocation data and Shodan tags' },
  notBusiness: { zh: '按 ASN 和运营商名称归类的网络类型', en: 'Network type classified from the ASN and operator name' },
  noSevere: { zh: 'IPsum 聚合计数、Spamhaus DROP / FireHOL 网段命中与 AbuseIPDB 高置信度记录', en: 'IPsum aggregate count, Spamhaus DROP / FireHOL range hits and high-confidence AbuseIPDB records' },
  supportedRegion: { zh: '定位国家对比 AI 服务官方支持地区清单', en: "Geolocation country compared against the AI services' official supported-region lists" },
  quietSubnet: { zh: 'IPsum 名单在同 /24 网段内的命中数', en: 'Number of IPsum-listed addresses in the same /24' },
};

export const STATUS_LABELS: Record<ScenarioStatus, Text> = {
  pass: { zh: '通过', en: 'Pass' },
  partial: { zh: '部分', en: 'Partial' },
  fail: { zh: '未通过', en: 'Fail' },
  unknown: { zh: '缺数据', en: 'No data' },
};

export const SCENARIO_LEVEL_LABELS: Record<ScenarioLevel, Text> = {
  pass: { zh: '符合', en: 'Meets it' },
  warn: { zh: '部分符合', en: 'Partly meets it' },
  fail: { zh: '不符合', en: 'Does not meet it' },
  unknown: { zh: '无法判断', en: 'Undetermined' },
};

type Facts = Pick<
  HomeIpLookupResult,
  | 'isBogon' | 'usageType' | 'isNative' | 'rirCountry' | 'countryCode' | 'isProxy' | 'hasThreat' | 'portsKnown' | 'openPorts'
  | 'isTor' | 'reputationSeverity' | 'subnetNeighbors'
>;

type Outcome = { status: ScenarioStatus; detail: Text };

const out = (status: ScenarioStatus, zh: string, en: string): Outcome => ({ status, detail: { zh, en } });

/** 单项的判定。缺数据时是 unknown，不当作通过。 */
function judgeCheck(check: ScenarioCheck, info: Facts): Outcome {
  if (check === 'registry') {
    if (!info.rirCountry || !info.countryCode) return out('unknown', '注册国家或定位国家缺失', 'Registry or location country missing');
    return info.rirCountry === info.countryCode
      ? out('pass', `注册 ${info.rirCountry}，定位 ${info.countryCode}`, `Registered ${info.rirCountry}, located ${info.countryCode}`)
      : out('fail', `注册 ${info.rirCountry}，定位 ${info.countryCode}，是广播 IP`, `Registered ${info.rirCountry}, located ${info.countryCode}: geo-announced`);
  }
  if (check === 'notCdn') {
    if (info.usageType === 'unknown') return out('unknown', '网络类型未知', 'Network type unknown');
    return info.usageType === 'cdn'
      ? out('fail', 'CDN / 任播地址，没有固定位置', 'CDN / anycast address with no fixed location')
      : out('pass', '不是 CDN / 任播', 'Not CDN / anycast');
  }
  if (check === 'residential') {
    if (info.usageType === 'unknown') return out('unknown', '网络类型未知', 'Network type unknown');
    if (info.usageType === 'residential') return out('pass', '家庭宽带', 'Residential broadband');
    if (info.usageType === 'mobile') return out('pass', '移动网络', 'Mobile network');
    if (info.usageType === 'hosting') return out('fail', '数据中心 IP', 'Data center IP');
    if (info.usageType === 'cdn') return out('fail', 'CDN / 任播 IP', 'CDN / anycast IP');
    if (info.usageType === 'reserved') return out('fail', '保留地址', 'Reserved address');
    return out('partial', '企业或教育网络，不是住宅', 'Business or education network, not residential');
  }
  if (check === 'native') {
    if (info.isNative === null) return out('unknown', '注册国家或定位国家缺失', 'Registry or location country missing');
    if (info.isNative) return out('pass', `注册 ${info.rirCountry}，定位 ${info.countryCode}`, `Registered ${info.rirCountry}, located ${info.countryCode}`);
    return info.usageType === 'cdn'
      ? out('fail', 'CDN / 任播地址，不算原生', 'CDN / anycast address, not counted as native')
      : out('fail', `注册 ${info.rirCountry}，定位 ${info.countryCode}，是广播 IP`, `Registered ${info.rirCountry}, located ${info.countryCode}: geo-announced`);
  }
  if (check === 'noProxy') {
    if (info.isProxy === null) return out('unknown', '代理标记没查到', 'Proxy flag unavailable');
    return info.isProxy
      ? out('fail', '被标记为代理 / VPN / Tor', 'Flagged as proxy / VPN / Tor')
      : out('pass', '没有代理标记', 'No proxy flag');
  }
  if (check === 'clean') {
    if (info.hasThreat === null) return out('unknown', '黑名单没查全', 'Blocklist check incomplete');
    return info.hasThreat
      ? out('fail', '命中黑名单或威胁记录', 'Blocklisted or has threat records')
      : out('pass', '没有记录', 'No records');
  }
  if (check === 'fewPorts') {
    if (!info.portsKnown) return out('unknown', '端口数据没取到', 'Port data unavailable');
    const n = info.openPorts.length;
    return n > MANY_PORTS_THRESHOLD
      ? out('fail', `${n} 个开放端口`, `${n} open ports`)
      : out('pass', n === 0 ? '没有开放端口记录' : `${n} 个开放端口`, n === 0 ? 'No open ports on record' : `${n} open port${n === 1 ? '' : 's'}`);
  }
  if (check === 'noTor') {
    if (info.isTor === null) return out('unknown', 'Tor 标记没查到', 'Tor flag unavailable');
    return info.isTor
      ? out('fail', '被标记为 Tor 出口', 'Flagged as a Tor exit')
      : out('pass', '没有 Tor 标记', 'No Tor flag');
  }
  if (check === 'notBusiness') {
    if (info.usageType === 'unknown') return out('unknown', '网络类型未知', 'Network type unknown');
    return info.usageType === 'business'
      ? out('partial', '商业网络，平台对其判断不一', 'Business network, treated inconsistently across platforms')
      : out('pass', '不是商业网络', 'Not a business network');
  }
  if (check === 'noSevere') {
    if (!info.reputationSeverity || info.reputationSeverity === 'unknown') return out('unknown', '威胁数据没查全', 'Threat data incomplete');
    if (info.reputationSeverity === 'severe') return out('fail', '有重度滥用或威胁记录', 'Severe abuse or threat records');
    return info.reputationSeverity === 'moderate'
      ? out('partial', '有中度滥用或扫描记录', 'Moderate abuse or scanning records')
      : out('pass', '没有重度威胁记录', 'No severe threat records');
  }
  if (check === 'supportedRegion') {
    if (!info.countryCode) return out('unknown', '定位国家缺失', 'Location country missing');
    return AI_UNSUPPORTED_REGIONS.has(info.countryCode)
      ? out('fail', `定位 ${info.countryCode}，不在官方支持地区`, `Located ${info.countryCode}, not an officially supported region`)
      : out('pass', `定位 ${info.countryCode}，在支持范围内`, `Located ${info.countryCode}, within supported regions`);
  }
  if (typeof info.subnetNeighbors !== 'number') return out('unknown', '邻域数据没取到', 'Neighborhood data unavailable');
  return info.subnetNeighbors >= 8
    ? out('fail', `同 /24 段有 ${info.subnetNeighbors} 个黑名单邻居`, `${info.subnetNeighbors} blocklisted neighbors in the same /24`)
    : out('pass', info.subnetNeighbors === 0 ? '同 /24 段没有黑名单邻居' : `同 /24 段有 ${info.subnetNeighbors} 个黑名单邻居`, info.subnetNeighbors === 0 ? 'No blocklisted neighbors in the same /24' : `${info.subnetNeighbors} blocklisted neighbor${info.subnetNeighbors === 1 ? '' : 's'} in the same /24`);
}

/**
 * 按一个 IP 的查询结果给某个场景打分。通过拿满该项权重，部分拿一半，未通过不得分。
 * 有一项缺数据就不出总分，缺的数据不当作通过；缺的项全算通过也到不了及格线时，仍记为不符合。
 */
export function evaluateScenario(scenario: Scenario, info: Facts): { items: ScenarioItemResult[]; total: number | null; level: ScenarioLevel } {
  if (info.isBogon) {
    const detail = { zh: '保留地址，不是公网出口', en: 'Reserved address, not a public egress' };
    return { items: scenario.items.map((item) => ({ ...item, status: 'unknown' as const, earned: 0, detail })), total: null, level: 'unknown' };
  }

  const items = scenario.items.map((item) => {
    const { status, detail } = judgeCheck(item.check, info);
    const earned = status === 'pass' ? item.weight : status === 'partial' ? Math.round(item.weight / 2) : 0;
    return { ...item, status, earned, detail };
  });

  const total = items.reduce((n, item) => n + item.earned, 0);
  if (items.some((item) => item.status === 'unknown')) {
    const best = items.reduce((n, item) => n + (item.status === 'unknown' ? item.weight : item.earned), 0);
    return { items, total: null, level: best < SCENARIO_FAIL_BELOW ? 'fail' : 'unknown' };
  }
  const level = total < SCENARIO_FAIL_BELOW ? 'fail' : items.every((item) => item.status === 'pass') ? 'pass' : 'warn';
  return { items, total, level };
}

export function scenarioById(id: ScenarioId): Scenario {
  return SCENARIOS.find((s) => s.id === id)!;
}

/** 页面用的结果：标签和说明已经按语言取好。 */
export function scoreScenario(id: ScenarioId, info: Facts, lang: Lang) {
  const scenario = scenarioById(id);
  const result = evaluateScenario(scenario, info);
  return {
    total: result.total,
    level: result.level,
    label: SCENARIO_LEVEL_LABELS[result.level][lang],
    items: result.items.map((item) => ({
      check: item.check,
      weight: item.weight,
      earned: item.earned,
      status: item.status,
      label: CHECK_LABELS[item.check][lang],
      basis: CHECK_BASIS[item.check][lang],
      statusLabel: STATUS_LABELS[item.status][lang],
      detail: item.detail[lang],
    })),
  };
}
