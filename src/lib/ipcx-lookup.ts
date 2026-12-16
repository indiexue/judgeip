import { cachedUpstream } from './edge-cache';
import { readResultCache, writeResultCache } from './result-cache';
import { EMPTY_RANKINGS, lookupWithSample, type IpRankings } from './ip-rankings';
import { getAsnShieldStats, type AsnShieldSummary } from './asn-shield-stats';
import { assessServices } from './platforms';
import { AI_UNSUPPORTED_REGIONS } from './scenario-profiles';
import { recordLookupStat } from './site-stats';
import { recordSourceStats, type SourceObservation } from './source-stats';
import {
  classifyDeviceSharing,
  classifyIspAndAsn,
  computeAsnTrust,
  detectAsnSelfConflict,
  detectDualIsp,
  KNOWN_ASN_PROFILES,
  mapPeeringDbType,
  type AsnSelfConflict,
  type AsnTrustInfo,
  type DeviceSharingEstimate,
  type UsageType,
} from './asn-intelligence';
import { parseIp } from './ip-utils';
import { rateLimit } from './rate-limit';
import { checkPublicReputation, checkReputationHistory, type ReputationCheck, type SubnetHit } from './reputation-feeds';
import { checkRangeFeeds } from './range-feeds';
import { CACHE_COMPLETE_MINUTES, CACHE_PARTIAL_SECONDS, CACHE_MAX_ENTRIES } from './data-sources';
import {
  SCORE_BASE,
  SCORE_DELTAS,
  SCORE_GRADES,
  MANY_PORTS_THRESHOLD,
  COVERAGE_CAPS,
  REPUTATION_CAPS,
  NON_RESIDENTIAL_CAP,
  type ReputationCoverage,
  clampScore,
  type ScoreConfidence,
  type ScoreFactorKey,
} from './score-rules';

export interface SceneFitItem {
  key: string;
  label: string;
  status: string;
  tone: 'ok' | 'warn' | 'leak';
  note: string;
  /** 量化 0-100 适用分（由同源证据与硬门禁规则算出） */
  score?: number;
  /** Top 1-2 扣分/门禁原因 */
  reasons?: string[];
  /** 是否触发硬门禁上限（如地区不支持、Tor 出口、重度滥用） */
  gated?: boolean;
}

export interface RiskCheckItem {
  label: string;
  status: string;
  tone: 'ok' | 'warn' | 'leak' | 'muted';
  detail?: string;
  /** 对应评分扣分（负数），用于在风险卡片右上角显示 -N 扣分角标 */
  penalty?: number;
  /** 辅助角标：'conflict' 显示 !（自称冲突），'uncertain' 显示 ?（单一来源/弱证据） */
  badge?: 'conflict' | 'uncertain';
}

export interface TypeMixBreakdown {
  dcVotes: number;
  nonDcVotes: number;
  totalVotes: number;
  dcRatio: number;
  dcPct: number;
  resPct: number;
  split: boolean;
  label: string;
  labelEn: string;
  uncertain?: boolean;
}

export interface DnsblCheck {
  name: string;
  status: 'listed' | 'not_listed' | 'unknown';
  query?: string; // 实际查询的域名
  answer?: string; // 解析器的原始应答
}

export interface FactorEvidence {
  source: string;
  field: string;
  value: string;
}

export interface ScoreFactor {
  key: ScoreFactorKey;
  label: string;
  status: string;
  delta: number;
  tone: 'ok' | 'warn' | 'leak' | 'muted';
  evidence: FactorEvidence[];
  badge?: 'conflict' | 'uncertain';
}

/* 每项都可以填多个 Key，用逗号、空格或换行分开，见 splitKeys */
export interface OptionalIntelKeys {
  ipapiIsKey?: string;
  abuseIpdbKey?: string;
  proxycheckKey?: string;
  radarToken?: string;
  ip2locationKey?: string;
}

export interface LookupSourceEvent {
  id: string;
  label: string;
  status: 'ok' | 'skip' | 'fail';
  /* 失败原因，例如 HTTP 429、timeout、cooldown 或上游返回的错误信息 */
  detail?: string;
  /* 结果取自按 IP 的上游缓存，这次没有调用上游 */
  cached?: boolean;
  /* 单源耗时（毫秒） */
  ms?: number;
}

export interface LookupStreamOptions {
  bypassCache?: boolean;
  onSource?: (event: LookupSourceEvent) => void;
  /* 发起查询的访客 IP。设置后，未命中缓存的全量查询计入该访客的 lookup 预算，超出时只返回基础信息 */
  visitorIp?: string;
}

export interface GeoConsensusSummary {
  country: string;
  familiesAgreed: number;
  familiesTotal: number;
  familyVotes: Array<{ family: string; country: string; source: string }>;
}

// Country agreement is independent of the stricter scoring rule for CDNs and registrants.
export function classifyOrigin(rir: string, geo: string) {
  const rirCountry = rir.trim().toUpperCase();
  const geoCountry = geo.trim().toUpperCase();
  if (![rirCountry, geoCountry].every(cc => isRegionCode(cc) && !['ZZ', 'UN', 'QO'].includes(cc))) return null;
  return { status: rirCountry === geoCountry ? 'native' as const : 'broadcast' as const, rirCountry, geoCountry };
}

export function classifyIsp(asnType: string, companyType: string, datacenter: boolean | null) {
  const types = [asnType, companyType].map(value => value.trim().toLowerCase());
  if (types.some(type => !type || type === 'unknown' || type === 'n/a')) return null;
  const count = types.filter(type => type === 'isp').length;
  if (count === 2) return 'dual';
  if (count === 1) return 'single';
  return datacenter || types.includes('hosting') ? 'hosting' : null;
}

export interface HomeIpLookupResult extends IpRankings {
  ispClass?: ReturnType<typeof classifyIsp>;
  serviceEstimates?: ReturnType<typeof assessServices>;
  ipOrigin?: ReturnType<typeof classifyOrigin>;
  ip: string;
  version: 4 | 6;
  isBogon: boolean;
  bogonReason?: string;

  // Network Attributes
  ipTypeLabel: string;
  ipTypeTone: 'green' | 'amber' | 'danger' | 'gray';
  /* 与语言无关的网络类型，平台检测和场景评分按它判断 */
  usageType: UsageType | 'unknown';
  /* 双 ISP：ASN 与地址段登记机构均为电信/宽带运营商，且无代理与机房标记 */
  isDualIsp: boolean;
  /* 自称元数据（PeeringDB / 运营商名）与独立情报库机房/高 Bot 证据冲突 */
  asnConflict?: AsnSelfConflict | null;
  /* 高信誉运营商减免信息（仅减免纯数据库软标记，不减免硬威胁与直接观测） */
  asnTrust?: AsnTrustInfo | null;
  /* 多源网络类型投票占比，用于展示双色分歧胶囊与 ? 不确定角标 */
  typeMix?: TypeMixBreakdown | null;
  /* Proxycheck 设备数估算分级（区分 0 = 未见记录与独享） */
  deviceSharing?: DeviceSharingEstimate | null;
  /* 同 /24 网段在 IPsum 中命中的邻居 IP 数（不含自身） */
  subnetNeighbors?: number | null;
  subnetCidr?: string;
  /* 同 /24 网段 256 格热力图明细（零额外 API 调用，直接从本地 IPsum 二进制索引扫描） */
  subnetMap?: {
    cidr: string;
    selfOctet: number;
    neighbors: number;
    selfListed: boolean;
    nearestDistance: number | null;
    hits: SubnetHit[];
    updatedAt?: string;
  } | null;
  /* 近 30 天 IPsum 历史信誉时间轴摘要（含当前命中与摘帽余波天数） */
  reputationHistorySummary?: {
    status: 'listed' | 'not_listed' | 'unavailable';
    currentLists: number;
    lastSeen?: string;
    maxLists?: number;
    daysAgo?: number;
    updatedAt?: string;
  } | null;
  /* 按上游家族去重后的地理定位共识 */
  geoConsensus?: GeoConsensusSummary | null;
  /* 各上游源耗时与状态明细，用于在流式完成后折叠展示「查询详情」 */
  sourceDetails?: LookupSourceEvent[];
  /* 该 ASN 近 30 天 Cloudflare Turnstile 真实过盾率统计（匿名聚合，不存 IP） */
  asnShield?: AsnShieldSummary | null;
  isp: string;
  org: string;
  asn: number | null;
  asnCode: string;
  domain: string;
  rirName: string;
  rirCountry: string;
  registrantCountry?: string;
  isNative: boolean | null;
  isDatacenter: boolean | null;
  hasThreat: boolean | null;
  threatLabel: string;
  isProxy: boolean | null;
  proxyLabel: string;
  /* Tor 出口判定：至少一个来源明确标记为 true；没有任何安全类来源应答时为 null（未知） */
  isTor: boolean | null;
  /* 威胁记录严重度；shodan 与 IPsum 等主要来源都没应答时为 unknown */
  reputationSeverity: 'none' | 'mild' | 'moderate' | 'severe' | 'unknown';
  score: number | null;
  grade: string; // A+ / A / B / C / D / F
  scoreTone: 'good' | 'warn' | 'bad' | 'muted';
  scoreConfidence: ScoreConfidence;
  reputationCoverage: ReputationCoverage;
  reputationChecks: ReputationCheck[];
  scoringVersion: string;
  /* limited：访客查询过于频繁，本次没有请求上游，只有基础信息 */
  lookupStatus: 'complete' | 'partial' | 'unavailable' | 'limited';
  /* lookupStatus 为 limited 时，距离可以重新查询的秒数 */
  retryAfter?: number;
  portsKnown: boolean;
  scoreBase: number;
  factors: ScoreFactor[];

  // Technical & Routing Indicators
  bgpPrefix: string;
  rpkiStatus: 'valid' | 'invalid' | 'not_found' | 'unknown';
  rpkiLabel: string;
  ptrRecord: string;
  /* found：有反向解析；none：权威应答为不存在；failed：没拿到应答 */
  ptrStatus: 'found' | 'none' | 'failed';
  openPorts: number[];
  proxyPorts: number[];
  vulnsCount: number;
  dnsblListed: string[];
  dnsblTotal: number;
  dnsblChecks: DnsblCheck[];
  abuseEmail: string;

  // Scene Fit & Risk Breakdown
  scenes: SceneFitItem[];
  riskChecks: RiskCheckItem[];

  // Geo Attributes
  countryCode: string;
  countryZh: string;
  flagEmoji: string;
  region: string;
  city: string;
  regionEn: string;
  cityEn: string;
  /* 邮编只取给出所显示城市的那个来源，免得城市和邮编对不上 */
  postalCode: string;
  /* 只有配置了 Cloudflare Radar 密钥才有；是整个 ASN 的流量占比 */
  asnTraffic: AsnTrafficShare | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  localTimeHm: string;
  continentZh: string;
}

const SHORT_COUNTRY_ZH: Record<string, string> = {
  CN: '中国大陆',
  HK: '中国香港',
  MO: '中国澳门',
  TW: '中国台湾',
  US: '美国',
  JP: '日本',
  KR: '韩国',
  SG: '新加坡',
  GB: '英国',
  DE: '德国',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  IN: '印度',
  MY: '马来西亚',
  TH: '泰国',
  VN: '越南',
  ID: '印尼',
  PH: '菲律宾',
  BR: '巴西',
};

const CONTINENT_ZH: Record<string, string> = {
  AS: '亚洲',
  NA: '北美洲',
  EU: '欧洲',
  SA: '南美洲',
  OC: '大洋洲',
  AF: '非洲',
  AN: '南极洲',
};

const DNSBL_ZONES: Array<{ zone: string; name: string }> = [
  { zone: 'bl.spamcop.net', name: 'SpamCop' },
  { zone: 'dnsbl.dronebl.org', name: 'DroneBL' },
  { zone: 'b.barracudacentral.org', name: 'Barracuda' },
  { zone: 'dnsbl-1.uceprotect.net', name: 'UCEPROTECT' },
];

const WHOIS_EVIDENCE_KEYS = new Set(['inetnum', 'inet6num', 'netrange', 'cidr', 'netname', 'country', 'org-name', 'orgname', 'organization', 'source']);

/* 只保留代理软件专用的默认端口；8080、8888、2053、2083、2087 等也是常见的网页和面板端口，单凭它们不能判为代理 */
const PROXY_PORTS_SET = new Set([1080, 1081, 3128, 8118, 8388, 9050, 10808]);

export function isoToFlag(cc: string): string {
  if (!/^[A-Za-z]{2}$/.test(cc || '')) return '';
  const up = cc.toUpperCase();
  return String.fromCodePoint(0x1f1e6 + up.charCodeAt(0) - 65, 0x1f1e6 + up.charCodeAt(1) - 65);
}

export function countryCodeToZh(cc: string, fallback = ''): string {
  const up = (cc || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(up)) return fallback || '未知';
  if (SHORT_COUNTRY_ZH[up]) return SHORT_COUNTRY_ZH[up];
  try {
    const dn = new Intl.DisplayNames(['zh-CN'], { type: 'region' });
    return dn.of(up) || fallback || up;
  } catch {
    return fallback || up;
  }
}

let enRegionNameMap: Map<string, string> | null = null;
function countryNameToIsoCode(name: string): string {
  const clean = name.trim().toLowerCase();
  if (!clean) return '';
  if (!enRegionNameMap) {
    const map = new Map<string, string>([
      ['united states', 'US'],
      ['united states of america', 'US'],
      ['usa', 'US'],
      ['united kingdom', 'GB'],
      ['uk', 'GB'],
      ['great britain', 'GB'],
      ['south korea', 'KR'],
      ['korea, republic of', 'KR'],
      ['republic of korea', 'KR'],
      ['north korea', 'KP'],
      ['russia', 'RU'],
      ['russian federation', 'RU'],
      ['taiwan', 'TW'],
      ['hong kong', 'HK'],
      ['macao', 'MO'],
      ['macau', 'MO'],
      ['vietnam', 'VN'],
      ['viet nam', 'VN'],
      ['czech republic', 'CZ'],
      ['czechia', 'CZ'],
      ['turkey', 'TR'],
      ['türkiye', 'TR'],
      ['iran', 'IR'],
      ['syria', 'SY'],
      ['venezuela', 'VE'],
      ['moldova', 'MD'],
      ['tanzania', 'TZ'],
      ['bolivia', 'BO'],
      ['brunei', 'BN'],
      ['laos', 'LA'],
      ['palestine', 'PS'],
    ]);
    try {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' });
      for (let a = 65; a <= 90; a++) {
        for (let b = 65; b <= 90; b++) {
          const code = String.fromCharCode(a, b);
          const label = dn.of(code);
          if (label && label !== code) {
            const low = label.toLowerCase();
            if (!map.has(low)) map.set(low, code);
          }
        }
      }
    } catch { /* fallback aliases above remain available */ }
    enRegionNameMap = map;
  }
  return enRegionNameMap.get(clean) || '';
}

export function guessRirByContinentOrCountry(continentCode: string, countryCode: string): string {
  const cc = (countryCode || '').toUpperCase();
  const cont = (continentCode || '').toUpperCase();
  if (['US', 'CA'].includes(cc) || cont === 'NA') return 'ARIN';
  if (cont === 'EU' || ['RU', 'TR', 'IL', 'AE', 'SA', 'IR'].includes(cc)) return 'RIPE NCC';
  if (cont === 'SA') return 'LACNIC';
  if (cont === 'AF') return 'AFRINIC';
  return 'APNIC';
}

export function scoreToCleanGrade(score: number): string {
  return SCORE_GRADES.find((g) => score >= g.min)?.grade || 'F';
}

function formatLocalTime(tz: string): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz || 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return '';
  }
}

async function resolveOptionalKeys(explicit?: OptionalIntelKeys | null): Promise<OptionalIntelKeys> {
  if (explicit) return explicit;
  try {
    const mod = await import('cloudflare:workers');
    const e = mod.env || {};
    return {
      ipapiIsKey: e.IPAPI_IS_KEY,
      abuseIpdbKey: e.ABUSEIPDB_KEY,
      proxycheckKey: e.PROXYCHECK_KEY,
      radarToken: e.CF_RADAR_TOKEN,
      ip2locationKey: e.IP2LOCATION_KEY,
    };
  } catch {
    const p = typeof process !== 'undefined' && process.env ? process.env : {};
    return {
      ipapiIsKey: p.IPAPI_IS_KEY,
      abuseIpdbKey: p.ABUSEIPDB_KEY,
      proxycheckKey: p.PROXYCHECK_KEY,
      radarToken: p.CF_RADAR_TOKEN,
      ip2locationKey: p.IP2LOCATION_KEY,
    };
  }
}

/*
 * 免费上游的失败冷却，按主机名、在当前边缘节点内存里记录。
 * 对方返回 429 时按 Retry-After 暂停（最长 5 分钟）；连续 3 次超时、401/403 或 5xx 暂停 1 分钟；额度用尽暂停 15 分钟。
 * 冷却期间直接当作没查到，页面显示该来源未获取，不再继续消耗对方额度。
 */
const upstreamHealth = new Map<string, { failures: number; coolUntil: number; reason: string }>();
const COOLDOWN_FAILURES = 3;
const COOLDOWN_MS = 60 * 1000;
const MAX_COOLDOWN_MS = 5 * 60 * 1000;
/* 免费额度用完（proxycheck 返回 denied、ipapi.is 返回 limit）时暂停更久，额度一般按天或按月恢复 */
const QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
const PERSISTENT_QUOTA_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function shouldPersistQuotaCooldown(existing: { coolUntil: number } | undefined, now: number): boolean {
  return !existing || existing.coolUntil <= now;
}

async function persistentCooling(host: string): Promise<boolean> {
  if (!globalThis.caches) return false;
  try {
    const { getEdgeEnv } = await import('./edge-env');
    const until = await getEdgeEnv().CIRCUIT_CACHE?.get(`circuit:${host}`);
    return Number(until) > Date.now();
  } catch { return false; }
}

async function persistQuotaCooldown(host: string): Promise<void> {
  if (!globalThis.caches) return;
  try {
    const { getEdgeEnv } = await import('./edge-env');
    await getEdgeEnv().CIRCUIT_CACHE?.put(`circuit:${host}`, String(Date.now() + PERSISTENT_QUOTA_COOLDOWN_MS), { expirationTtl: 86400 });
  } catch { /* local cooldown still applies */ }
}

function upstreamCooling(host: string, now = Date.now()): boolean {
  return (upstreamHealth.get(host)?.coolUntil || 0) > now;
}

/* 401 / 403 / 429 / 5xx 和超时都算失败；其余 4xx（如 InternetDB 的 404）是正常答复 */
const FAILED_STATUS = new Set([401, 403, 429]);

function recordUpstream(host: string, res: Response | null, reason: string, now = Date.now()): void {
  if (res && !FAILED_STATUS.has(res.status) && res.status < 500) {
    upstreamHealth.delete(host);
    return;
  }
  const entry = upstreamHealth.get(host) || { failures: 0, coolUntil: 0, reason };
  entry.failures += 1;
  entry.reason = reason;
  if (host.includes('#') && (res?.status === 401 || res?.status === 403)) {
    // 带 Key 的请求被拒绝，多半是这个 Key 无效或被停用，直接冷却它，下次换别的 Key
    entry.coolUntil = now + QUOTA_COOLDOWN_MS;
    entry.failures = 0;
  } else if (res?.status === 429) {
    const retry = Number(res.headers.get('retry-after'));
    entry.coolUntil = now + Math.min(MAX_COOLDOWN_MS, Number.isFinite(retry) && retry > 0 ? retry * 1000 : COOLDOWN_MS);
  } else if (entry.failures >= COOLDOWN_FAILURES) {
    entry.coolUntil = now + COOLDOWN_MS;
    entry.failures = 0;
  }
  upstreamHealth.set(host, entry);
}

/* 上游以 200 返回额度用尽等错误时由调用方标记，按额度冷却处理。url 也可以直接传 healthId */
function pauseUpstream(url: string, reason: string, now = Date.now()): void {
  const host = healthIdOf(url);
  const existing = upstreamHealth.get(host);
  if (!shouldPersistQuotaCooldown(existing, now)) return;
  upstreamHealth.set(host, { failures: 0, coolUntil: now + PERSISTENT_QUOTA_COOLDOWN_MS, reason });
  void persistQuotaCooldown(host);
}

function healthIdOf(urlOrId: string): string {
  return /^https?:/.test(urlOrId) ? new URL(urlOrId).hostname : urlOrId;
}

/* 最近一次失败的原因，冷却中会标明，供流式进度和排查使用 */
function upstreamFailure(url: string, now = Date.now()): string {
  const entry = upstreamHealth.get(healthIdOf(url));
  if (!entry) return '';
  return entry.coolUntil > now ? `cooldown (${entry.reason})` : entry.reason;
}

const QUOTA_MESSAGE = /limit|exhaust|quota|denied|too many/i;

/* 同一个来源可以配多个 Key，用逗号、空格或换行分开。每次查询从下一个 Key 开始轮流用；
   某个 Key 被拒绝（401/403）或额度用完（429、denied）就单独冷却它，换下一个 Key 重试，最多试 3 个 */
export function splitKeys(raw?: string | null): string[] {
  return [...new Set(String(raw || '').split(/[\s,;]+/).map((k) => k.trim()).filter(Boolean))];
}

const keyRotation = new Map<string, number>();
const MAX_KEY_ATTEMPTS = 3;

/* 冷却表里不存原始 Key，只存主机名加 Key 的短哈希 */
function keyHealthId(host: string, key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return `${host}#${(h >>> 0).toString(36)}`;
}

async function withKeys<T>(host: string, rawKeys: string | undefined, attempt: (key: string, healthId: string) => Promise<T | null>): Promise<{ value: T | null; healthId: string }> {
  const keys = splitKeys(rawKeys);
  if (!keys.length) return { value: await attempt('', host), healthId: host };
  const start = keyRotation.get(host) || 0;
  keyRotation.set(host, (start + 1) % keys.length);
  let lastId = keyHealthId(host, keys[start % keys.length]);
  let tries = 0;
  for (let i = 0; i < keys.length && tries < MAX_KEY_ATTEMPTS; i++) {
    const key = keys[(start + i) % keys.length];
    const id = keyHealthId(host, key);
    if (upstreamCooling(id)) continue;
    tries += 1;
    lastId = id;
    const value = await attempt(key, id);
    if (value !== null) return { value, healthId: id };
    // 超时之类不是这个 Key 的问题，换 Key 也没用；只有这个 Key 进了冷却才换下一个
    if (!upstreamCooling(id)) break;
  }
  return { value: null, healthId: lastId };
}

/* 带冷却的上游请求；冷却中或请求失败返回 null。healthId 默认是主机名，带 Key 的请求按 Key 单独记录冷却 */
async function fetchUpstream(url: string, timeoutMs: number, extraHeaders?: Record<string, string>, healthId?: string): Promise<Response | null> {
  const host = healthId || new URL(url).hostname;
  if (upstreamCooling(host) || await persistentCooling(host)) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response | null = null;
  let reason = 'timeout';
  try {
    res = await fetch(url, {
      signal: ctl.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'JudgeIP/1.0 (+https://judgeip.com)',
        ...(extraHeaders || {}),
      },
    });
    reason = `HTTP ${res.status}`;
    return res;
  } catch (err) {
    if (!ctl.signal.aborted) reason = `network: ${String((err as Error)?.message || err).slice(0, 80)}`;
    return null;
  } finally {
    clearTimeout(timer);
    recordUpstream(host, res, reason);
  }
}

async function fetchJson<T>(url: string, timeoutMs = 2400, extraHeaders?: Record<string, string>, healthId?: string): Promise<T | null> {
  const res = await fetchUpstream(url, timeoutMs, extraHeaders, healthId);
  if (!res?.ok) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/* InternetDB 对没有扫描记录的 IP 返回 404，这是明确答复，按空记录处理；超时和其他状态码才算没查到 */
async function fetchShodan<T>(ipv4: string): Promise<T | null> {
  const res = await fetchUpstream(`https://internetdb.shodan.io/${encodeURIComponent(ipv4)}`, 3500);
  if (res?.status === 404) return { ports: [], tags: [], vulns: [], hostnames: [], noRecord: true } as T;
  if (!res?.ok) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/* Cloudflare Radar：这个 ASN 发往 Cloudflare 的 HTTP 请求里人类与机器流量的占比（近 7 天）。
   这是整个 ASN 的统计，不是单个 IP 的数据；只在配置了 CF_RADAR_TOKEN 时查询，按 ASN 缓存 24 小时 */
export interface AsnTrafficShare { asn: number; human: number; bot: number; dateRange: string }
const radarCache = new Map<number, { exp: number; share: AsnTrafficShare | null }>();

const pendingRadar = new Map<number, Promise<AsnTrafficShare | null>>();

function fetchRadarBotShare(asn: number, tokens: string): Promise<AsnTrafficShare | null> {
  const pending = pendingRadar.get(asn);
  if (pending) return pending;
  const task = readRadarShare(asn, tokens).finally(() => pendingRadar.delete(asn));
  pendingRadar.set(asn, task);
  return task;
}

async function readRadarShare(asn: number, tokens: string): Promise<AsnTrafficShare | null> {
  const hit = radarCache.get(asn);
  if (hit && hit.exp > Date.now()) return hit.share;
  const key = 'radar:bot-class:7d:' + asn;
  let kv;
  try {
    const { getEdgeEnv } = await import('./edge-env');
    kv = getEdgeEnv().IP_CACHE;
    const cached = await kv?.get<{ share: AsnTrafficShare | null }>(key, 'json');
    if (cached && (cached.share === null || cached.share?.asn === asn)) return cached.share;
  } catch { /* KV unavailable, still use the upstream circuit breaker. */ }
  const share = await requestRadarShare(asn, tokens);
  const ttl = share ? 24 * 3600 : 300;
  if (radarCache.size >= 600) {
    const first = radarCache.keys().next().value;
    if (first !== undefined) radarCache.delete(first);
  }
  radarCache.set(asn, { exp: Date.now() + ttl * 1000, share });
  if (share) {
    try { await kv?.put(key, JSON.stringify({ share }), { expirationTtl: ttl }); } catch { /* best effort */ }
  }
  return share;
}

async function requestRadarShare(asn: number, tokens: string): Promise<AsnTrafficShare | null> {
  type RadarResp = { success?: boolean; result?: { summary_0?: { human?: string | number; bot?: string | number } } };
  const { value: resp } = await withKeys('api.cloudflare.com', tokens, (token, id) => fetchJson<RadarResp>(
    `https://api.cloudflare.com/client/v4/radar/http/summary/bot_class?asn=${asn}&dateRange=7d&format=json`,
    2000,
    { Authorization: `Bearer ${token}` },
    id,
  ));
  const summary = resp?.result?.summary_0;
  if (!resp?.success || !summary || ![summary.human, summary.bot].every(value =>
    typeof value === 'number' || (typeof value === 'string' && value.trim().length > 0))) return null;
  const human = Number(summary.human);
  const bot = Number(summary.bot);
  if (![human, bot].every(value => value >= 0 && value <= 100) || Math.abs(human + bot - 100) > 1) return null;
  return { asn, human: Math.round(human * 10) / 10, bot: Math.round(bot * 10) / 10, dateRange: '7d' };
}

/* PeeringDB 按 ASN 缓存（节点内 6 小时有效，避免重复请求） */
type PeeringDbNetwork = { infoType: string; name: string } | 'not_listed';
const peeringDbCache = new Map<number, { exp: number; network: PeeringDbNetwork }>();

async function fetchPeeringDbType(asn: number): Promise<PeeringDbNetwork | null> {
  const hit = peeringDbCache.get(asn);
  if (hit && hit.exp > Date.now()) return hit.network;
  const res = await fetchUpstream(`https://www.peeringdb.com/api/net?asn=${asn}`, 1600);
  if (!res || (!res.ok && res.status !== 404)) return null;
  let body: { data?: Array<{ name?: string; info_type?: string }>; meta?: { error?: string } } | null;
  try {
    body = await res.json();
  } catch {
    return null;
  }
  if (!Array.isArray(body?.data)) return null;
  const net = body.data[0];
  const notListed = body.data.length === 0 && (res.ok || body.meta?.error === 'Entity not found');
  const network = notListed ? 'not_listed' : res.ok && net
    ? { infoType: String(net.info_type || '').trim(), name: String(net.name || '').trim() }
    : null;
  if (!network) return null;
  if (peeringDbCache.size > 600) {
    const first = peeringDbCache.keys().next().value;
    if (first !== undefined) peeringDbCache.delete(first);
  }
  peeringDbCache.set(asn, { exp: Date.now() + (network === 'not_listed' ? 1 : 6) * 3600 * 1000, network });
  return network;
}

/* ASN 的 RDAP 登记方与注册日期，按 ASN 缓存 6 小时。从 RIPE 入口查，别家的 ASN 会被转到对应 RIR */
const asnHolderCache = new Map<number, { exp: number; holder: AsnHolder | null }>();

export interface AsnHolder { name: string; country: string; registeredAt: string }

async function fetchAsnHolder(asn: number | null): Promise<AsnHolder | null> {
  if (!asn || KNOWN_ASN_PROFILES[asn]) return null;
  const hit = asnHolderCache.get(asn);
  if (hit && hit.exp > Date.now()) return hit.holder;
  const rdap = await fetchJson<{ entities?: RdapEntity[]; events?: Array<{ eventAction?: string; eventDate?: string }> }>(
    `https://rdap.db.ripe.net/autnum/${asn}`,
    2400,
  );
  if (!rdap) return null;
  const party = rdapRegistrant(rdap);
  const holder = party ? { ...party, registeredAt: rdapRegisteredAt(rdap) } : null;
  if (asnHolderCache.size > 600) {
    const first = asnHolderCache.keys().next().value;
    if (first !== undefined) asnHolderCache.delete(first);
  }
  asnHolderCache.set(asn, { exp: Date.now() + 6 * 3600 * 1000, holder });
  return holder;
}

const ARIN_COUNTRY_NAMES: Record<string, string> = {
  'UNITED STATES': 'US',
  USA: 'US',
  CANADA: 'CA',
  'PUERTO RICO': 'PR',
  'VIRGIN ISLANDS': 'VI',
  BERMUDA: 'BM',
  BAHAMAS: 'BS',
  JAMAICA: 'JM',
  'CAYMAN ISLANDS': 'KY',
  BARBADOS: 'BB',
};

function parseRdapFallback(rdap: {
  country?: string;
  port43?: string;
  name?: string;
  startAddress?: string;
  endAddress?: string;
  entities?: Array<{ vcardArray?: [string, Array<[string, Record<string, unknown>, string, unknown]>] }>;
} | null): { rirName: string; rirCountry: string; lines: FactorEvidence[] } {
  if (!rdap || typeof rdap !== 'object') return { rirName: '', rirCountry: '', lines: [] };
  const p43 = String(rdap.port43 || '').toLowerCase();
  const rirName = p43.includes('arin') ? 'ARIN'
    : p43.includes('apnic') ? 'APNIC'
      : p43.includes('ripe') ? 'RIPE NCC'
        : p43.includes('lacnic') ? 'LACNIC'
          : p43.includes('afrinic') ? 'AFRINIC' : '';

  let rirCountry = '';
  const topCountry = String(rdap.country || '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(topCountry) && topCountry !== 'EU') {
    rirCountry = topCountry;
  } else if (Array.isArray(rdap.entities)) {
    for (const ent of rdap.entities) {
      for (const prop of ent?.vcardArray?.[1] || []) {
        if (prop[0] !== 'adr') continue;
        const label = String((prop[1] as { label?: string })?.label || '').trim();
        const lastLine = label.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop()?.toUpperCase() || '';
        if (/^[A-Z]{2}$/.test(lastLine) && lastLine !== 'EU') {
          rirCountry = lastLine;
          break;
        }
        if (ARIN_COUNTRY_NAMES[lastLine]) {
          rirCountry = ARIN_COUNTRY_NAMES[lastLine];
          break;
        }
      }
      if (rirCountry) break;
    }
  }

  const lines: FactorEvidence[] = [];
  if (rdap.startAddress && rdap.endAddress) {
    lines.push({ source: 'RDAP', field: 'range', value: `${rdap.startAddress} - ${rdap.endAddress}` });
  }
  if (rdap.name) {
    lines.push({ source: 'RDAP', field: 'name', value: String(rdap.name).slice(0, 120) });
  }
  if (rirCountry) {
    lines.push({ source: 'RDAP', field: 'country', value: rirCountry });
  }
  return { rirName, rirCountry, lines };
}

/* 各 RIR 的 RDAP 入口；查到别家的资源时对方会 301/303 转过去，fetch 自动跟随 */
const RDAP_BASES: Record<string, string> = {
  'RIPE NCC': 'https://rdap.db.ripe.net',
  ARIN: 'https://rdap.arin.net/registry',
  APNIC: 'https://rdap.apnic.net',
  LACNIC: 'https://rdap.lacnic.net/rdap',
  AFRINIC: 'https://rdap.afrinic.net/rdap',
};

type RdapEntity = {
  roles?: string[];
  vcardArray?: [string, Array<[string, Record<string, unknown>, string, unknown]>];
};

export interface RegistryParty {
  name: string;
  country: string;
}

let regionNames: Intl.DisplayNames | null = null;
let countryNameIndex: Map<string, string> | null = null;

function isRegionCode(code: string): boolean {
  if (!/^[A-Z]{2}$/.test(code) || code === 'EU') return false;
  try {
    regionNames ||= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(code) !== code;
  } catch {
    return false;
  }
}

/* 英文国家名 → ISO 代码，用 Intl 现生成，不另外维护名单 */
function countryFromName(text: string): string {
  if (!countryNameIndex) {
    countryNameIndex = new Map(Object.entries(ARIN_COUNTRY_NAMES));
    for (let a = 65; a <= 90; a += 1) {
      for (let b = 65; b <= 90; b += 1) {
        const code = String.fromCharCode(a, b);
        if (isRegionCode(code)) countryNameIndex.set(String(regionNames?.of(code)).toUpperCase(), code);
      }
    }
    countryNameIndex.set('UNITED STATES OF AMERICA', 'US');
    countryNameIndex.set('RUSSIAN FEDERATION', 'RU');
    countryNameIndex.set('UK', 'GB');
  }
  return countryNameIndex.get(text.trim().toUpperCase()) || '';
}

/* 从 vCard 地址里认国家：cc 参数、最后一行的国家名或两位代码、欧洲常见的「LV-2010」式邮编前缀 */
function vcardCountry(entity: RdapEntity): string {
  for (const prop of entity.vcardArray?.[1] || []) {
    if (prop[0] !== 'adr') continue;
    const params = prop[1] || {};
    const cc = String(params.cc || '').trim().toUpperCase();
    if (isRegionCode(cc)) return cc;
    const label = String(params.label || '');
    const last = label.split(/\r?\n|,/).map((l) => l.trim()).filter(Boolean).pop() || '';
    if (isRegionCode(last.toUpperCase()) && last.length === 2) return last.toUpperCase();
    const byName = countryFromName(last);
    if (byName) return byName;
    const postal = label.match(/\b([A-Z]{2})-\d{3,6}\b/);
    if (postal && isRegionCode(postal[1])) return postal[1];
  }
  return '';
}

function vcardText(entity: RdapEntity, key: string): string {
  const prop = (entity.vcardArray?.[1] || []).find((p) => p[0] === key);
  return typeof prop?.[3] === 'string' ? prop[3].trim() : '';
}

/* 取 RDAP 对象的登记机构：优先 kind=org 的 registrant，名字取 fn */
export function rdapRegistrant(rdap: { entities?: RdapEntity[] } | null): RegistryParty | null {
  const registrants = (rdap?.entities || []).filter((e) => e?.roles?.includes('registrant') && vcardText(e, 'fn'));
  // RIPE 记录里 mnt-by 等维护者也挂在 registrant 下（kind=individual），只认机构；没有 kind 时按机构看
  const entity = registrants.find((e) => vcardText(e, 'kind') === 'org') || registrants.find((e) => !vcardText(e, 'kind'));
  if (!entity) return null;
  return { name: vcardText(entity, 'fn').slice(0, 120), country: vcardCountry(entity) };
}

function rdapRegisteredAt(rdap: { events?: Array<{ eventAction?: string; eventDate?: string }> } | null): string {
  const date = rdap?.events?.find((e) => e?.eventAction === 'registration')?.eventDate || '';
  return Number.isFinite(Date.parse(date)) ? new Date(date).toISOString().slice(0, 10) : '';
}

/* 机构名里不区分身份的通用词，比较地址段登记方和 ASN 持有方是否同一家时去掉 */
const GENERIC_ORG_WORDS = new Set([
  'inc', 'llc', 'ltd', 'limited', 'co', 'corp', 'corporation', 'company', 'gmbh', 'ag', 'sa', 'sas', 'srl', 'bv', 'oy', 'ab', 'as', 'sia', 'uab', 'ooo', 'plc', 'pte', 'pty', 'kk', 'the', 'of', 'and', 'de', 'la', 'le', 'du', 'del', 'di', 'da', 'und', 'et', 'y',
  'telecom', 'telecommunications', 'telecommunication', 'telekom', 'communications', 'communication', 'network', 'networks', 'net', 'internet', 'services', 'service', 'solutions', 'group', 'holding', 'holdings', 'global', 'international', 'technologies', 'technology', 'tech', 'digital', 'data', 'cloud', 'online', 'ip', 'isp', 'broadband', 'cable', 'systems', 'media', 'mobile', 'wireless',
]);

function orgTokens(name: string): Set<string> {
  return new Set(name.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ').split(' ')
    .filter((w) => w.length >= 2 && !GENERIC_ORG_WORDS.has(w) && !/^as\d+$/.test(w)));
}

/* 两个机构名有共同的特征词即视为同一家；任一方没有特征词时无法判断，返回 null */
export function sameOrganization(a: string, b: string): boolean | null {
  const ta = orgTokens(a);
  const tb = orgTokens(b);
  if (!ta.size || !tb.size) return null;
  for (const w of ta) if (tb.has(w)) return true;
  return false;
}

async function fetchRirAndRouting(
  ip: string,
  onSource?: (ev: LookupSourceEvent) => void,
): Promise<{
  rirName?: string;
  rirCountry?: string;
  bgpPrefix?: string;
  bgpAsn?: number;
  originAsn?: number;
  rpkiStatus?: 'valid' | 'invalid' | 'not_found' | 'unknown';
  ptrRecord?: string;
  ptrStatus?: 'found' | 'none' | 'failed';
  abuseEmail?: string;
  registrant?: RegistryParty | null;
  whoisLines: FactorEvidence[];
}> {
  interface RipeWhois {
    data?: {
      authorities?: string[];
      records?: Array<Array<{ key?: string; value?: string }>>;
    };
  }
  interface RipeRir {
    data?: {
      rirs?: Array<{ rir?: string; country?: string; resource?: string }>;
    };
  }
  interface RipeNetInfo {
    data?: {
      asns?: string[];
      prefix?: string;
    };
  }
  interface RipeReverseDns {
    data?: {
      result?: string[] | null;
      error?: string;
    };
  }
  interface RipeRpki {
    data?: {
      status?: string;
    };
  }

  const tBgp = Date.now();
  const tRir = Date.now();
  const [whoisResp, netResp, rdnsResp] = await Promise.allSettled([
    fetchJson<RipeWhois>(`https://stat.ripe.net/data/whois/data.json?resource=${encodeURIComponent(ip)}`, 4500, undefined, 'stat.ripe.net/whois'),
    fetchJson<RipeNetInfo>(`https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(ip)}`, 4000, undefined, 'stat.ripe.net/network-info').then((r) => {
      onSource?.({ id: 'bgp', label: 'RIPEstat BGP', status: r?.data ? 'ok' : 'fail', ms: Date.now() - tBgp, ...(r?.data ? {} : { detail: upstreamFailure('stat.ripe.net/network-info') }) });
      return r;
    }),
    fetchJson<RipeReverseDns>(`https://stat.ripe.net/data/reverse-dns-ip/data.json?resource=${encodeURIComponent(ip)}`, 3500, undefined, 'stat.ripe.net/reverse-dns-ip'),
  ]);
  const whoisData = whoisResp.status === 'fulfilled' ? whoisResp.value : null;
  const netData = netResp.status === 'fulfilled' ? netResp.value : null;
  const rdnsData = rdnsResp.status === 'fulfilled' ? rdnsResp.value : null;

  let rirName = '';
  const auth = whoisData?.data?.authorities?.[0]?.toUpperCase() || '';
  if (auth === 'RIPE') rirName = 'RIPE NCC';
  else if (auth) rirName = auth;

  let rirCountry = '';
  let abuseEmail = '';
  const whoisLines: FactorEvidence[] = [];
  for (const group of whoisData?.data?.records || []) {
    for (const item of group) {
      const k = (item.key || '').toLowerCase();
      const v = (item.value || '').trim();
      if (v && WHOIS_EVIDENCE_KEYS.has(k) && whoisLines.length < 10 && !whoisLines.some((l) => l.field === item.key && l.value === v)) {
        whoisLines.push({ source: 'RIPEstat whois', field: item.key || k, value: v.slice(0, 120) });
      }
      if (!rirCountry && k === 'country' && /^[a-zA-Z]{2}$/.test(v) && v.toUpperCase() !== 'EU') {
        rirCountry = v.toUpperCase();
      }
      if (!rirName && k === 'source' && v) {
        const up = v.toUpperCase();
        rirName = up === 'RIPE' ? 'RIPE NCC' : up;
      }
      if (!abuseEmail && (k === 'abuse-mailbox' || k === 'orgabuseemail' || k === 'e-mail') && v.includes('@')) {
        abuseEmail = v;
      }
    }
  }

  const bgpPrefix = netData?.data?.prefix || '';
  const bgpAsns = [...new Set((netData?.data?.asns || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
  const bgpAsn = bgpAsns[0];
  const originAsn = bgpAsns.length === 1 ? bgpAsn : undefined;

  // 第二轮并发：地址段的 RDAP 记录（取登记机构和所在国家）、RPKI，以及当 whois 未给国家时并发查 RIPEstat RIR 分配表，
  // 避免 whois 超时后再串行叠加两轮超时。
  const rdapBase = RDAP_BASES[rirName] || RDAP_BASES['RIPE NCC'];
  type RdapIp = Parameters<typeof parseRdapFallback>[0] & { entities?: RdapEntity[] };
  const tRpki = Date.now();
  const [rdapRaw, rpkiResp, rirAllocPrefetch] = await Promise.all([
    fetchJson<RdapIp>(`${rdapBase}/ip/${encodeURIComponent(ip)}`, 4000),
    bgpPrefix && bgpAsn
      ? fetchJson<RipeRpki>(`https://stat.ripe.net/data/rpki-validation/data.json?resource=${bgpAsn}&prefix=${encodeURIComponent(bgpPrefix)}`, 3500, undefined, 'stat.ripe.net/rpki-validation')
      : Promise.resolve(null),
    !rirCountry
      ? fetchJson<RipeRir>(`https://stat.ripe.net/data/rir/data.json?resource=${encodeURIComponent(ip)}&lod=2`, 3500, undefined, 'stat.ripe.net/rir')
      : Promise.resolve(null),
  ]);

  let effectiveRdap = rdapRaw;
  let registrant = rdapRegistrant(effectiveRdap);
  if (registrant && whoisLines.length < 12) {
    whoisLines.push({ source: 'RDAP', field: 'registrant', value: `${registrant.name}${registrant.country ? ` (${registrant.country})` : ''}` });
  }

  if (!rirCountry) {
    const fromRdap = parseRdapFallback(effectiveRdap);
    if (fromRdap.rirCountry) {
      rirCountry = fromRdap.rirCountry;
      if (!rirName && fromRdap.rirName) rirName = fromRdap.rirName;
      for (const line of fromRdap.lines) {
        if (whoisLines.length < 12) whoisLines.push(line);
      }
    } else {
      const alloc = rirAllocPrefetch?.data?.rirs?.find((r) => r?.country && /^[a-zA-Z]{2}$/.test(r.country) && r.country.toUpperCase() !== 'EU');
      if (alloc?.country) {
        rirCountry = alloc.country.toUpperCase();
        if (!rirName && alloc.rir) rirName = alloc.rir === 'RIPE' ? 'RIPE NCC' : alloc.rir;
        if (alloc.resource && whoisLines.length < 12) {
          whoisLines.push({ source: 'RIPEstat rir', field: 'resource', value: alloc.resource });
        }
        if (whoisLines.length < 12) {
          whoisLines.push({ source: 'RIPEstat rir', field: 'country', value: rirCountry });
        }
      } else if (!effectiveRdap && !RDAP_BASES[rirName]) {
        // RIPEstat whois、RIPE RDAP 与 RIR 分配表都失败时，最后兜底 IANA rdap.org 引导
        const bootRdap = await fetchJson<RdapIp>(`https://rdap.org/ip/${encodeURIComponent(ip)}`, 4000);
        if (bootRdap) {
          effectiveRdap = bootRdap;
          if (!registrant) {
            registrant = rdapRegistrant(bootRdap);
            if (registrant && whoisLines.length < 12) {
              whoisLines.push({ source: 'RDAP', field: 'registrant', value: `${registrant.name}${registrant.country ? ` (${registrant.country})` : ''}` });
            }
          }
          const fromBoot = parseRdapFallback(bootRdap);
          if (fromBoot.rirCountry) {
            rirCountry = fromBoot.rirCountry;
            if (!rirName && fromBoot.rirName) rirName = fromBoot.rirName;
            for (const line of fromBoot.lines) {
              if (whoisLines.length < 12) whoisLines.push(line);
            }
          }
        }
      }
    }
  }
  const rirOk = Boolean(rirCountry || rirName);
  onSource?.({
    id: 'rir',
    label: 'RIR / RDAP',
    status: rirOk ? 'ok' : 'fail',
    ms: Date.now() - tRir,
    ...(rirOk ? {} : { detail: upstreamFailure('stat.ripe.net/whois') || upstreamFailure(rdapBase) || upstreamFailure('stat.ripe.net/rir') }),
  });

  const ptrRecord = rdnsData?.data?.result?.[0] || '';
  // RIPEstat 把 DNS 应答码写在 error 里：NXDOMAIN 或无应答记录才算没设置，超时、SERVFAIL 等算查询失败
  const rdnsError = rdnsData?.data?.error || '';
  const ptrStatus = ptrRecord ? 'found'
    : rdnsData?.data && (/NXDOMAIN|no answer|does not contain an answer/i.test(rdnsError) || (!rdnsError && Array.isArray(rdnsData.data.result))) ? 'none'
    : 'failed';

  let rpkiStatus: 'valid' | 'invalid' | 'not_found' | 'unknown' = 'unknown';
  if (bgpPrefix && bgpAsn) {
    const st = (rpkiResp?.data?.status || '').toLowerCase();
    if (st === 'valid') rpkiStatus = 'valid';
    else if (st.startsWith('invalid')) rpkiStatus = 'invalid';
    else if (st === 'unknown') rpkiStatus = 'not_found';
    onSource?.({
      id: 'rpki',
      label: 'RPKI ROA',
      status: rpkiStatus !== 'unknown' ? 'ok' : 'fail',
      ms: Date.now() - tRpki,
      ...(rpkiStatus !== 'unknown' ? {} : { detail: upstreamFailure('stat.ripe.net/rpki-validation') }),
    });
  } else {
    onSource?.({ id: 'rpki', label: 'RPKI ROA', status: 'skip', ms: 0 });
  }

  return { rirName, rirCountry, bgpPrefix, bgpAsn, originAsn, rpkiStatus, ptrRecord, ptrStatus, abuseEmail, registrant, whoisLines };
}

const DNS_RCODES: Record<number, string> = { 0: 'NOERROR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 5: 'REFUSED' };

export async function checkIpv4Dnsbl(
  ipv4: string,
  onZone?: (name: string, status: 'listed' | 'not_listed' | 'unknown') => void,
): Promise<DnsblCheck[]> {
  const parsed = parseIp(ipv4);
  if (!parsed || parsed.version !== 4 || parsed.isBogon) {
    return DNSBL_ZONES.map(({ name }) => ({ name, status: 'unknown' }));
  }
  const reversed = parsed.normalized.split('.').reverse().join('.');
  return Promise.all(DNSBL_ZONES.map(async ({ zone, name }): Promise<DnsblCheck> => {
    const query = `${reversed}.${zone}`;
    type DohJson = {
      Status?: number;
      Answer?: Array<{ type?: number; data?: string }>;
      Authority?: Array<{ type?: number }>;
    };
    const encodedQuery = encodeURIComponent(query);
    let res = await fetchJson<DohJson>(`https://1.1.1.1/dns-query?name=${encodedQuery}&type=A`, 3200, { Accept: 'application/dns-json' });
    if (!res) {
      res = await fetchJson<DohJson>(`https://cloudflare-dns.com/dns-query?name=${encodedQuery}&type=A`, 3000, { Accept: 'application/dns-json' });
    }
    const answers = Array.isArray(res?.Answer) ? res.Answer.filter((a) => a?.type === 1).map((a) => String(a.data || '')) : [];
    const rcode = typeof res?.Status === 'number' ? DNS_RCODES[res.Status] || `RCODE ${res.Status}` : '';
    const answer = answers.length ? `A ${answers.slice(0, 4).join(', ')}` : rcode || undefined;
    // Public-resolver refusals and provider error codes are not clean results.
    if (res?.Status === 0 && answers.length) {
      const st = answers.some((a) => /^127\.0\.0\.[1-9]\d{0,2}$/.test(a)) ? 'listed' : 'unknown';
      onZone?.(name, st);
      return { name, status: st, query, answer };
    }
    if (res?.Answer && !Array.isArray(res.Answer)) {
      onZone?.(name, 'unknown');
      return { name, status: 'unknown', query, answer };
    }
    const authoritativeNegative = (res?.Status === 3 || res?.Status === 0)
      && answers.length === 0 && Array.isArray(res?.Authority) && res.Authority.some((a) => a?.type === 6);
    const finalSt = authoritativeNegative ? 'not_listed' : 'unknown';
    onZone?.(name, finalSt);
    return { name, status: finalSt, query, answer };
  }));
}


/**
 * Upstream Geo-DB family map for deduplicating geographic consensus.
 * Sources sharing an upstream data vendor (e.g. MaxMind GeoLite2 / DB-IP / IPinfo / ip-api)
 * are collapsed to a single vote per family (keeping the highest-weight entry).
 */
export const GEO_FAMILY: Record<string, { family: string; weight: number }> = {
  cloudflare: { family: 'maxmind', weight: 1.0 },
  geojs: { family: 'maxmind', weight: 0.85 },
  maxmind: { family: 'maxmind', weight: 1.0 },
  ipquery: { family: 'ipquery', weight: 0.85 },
  proxycheck: { family: 'proxycheck', weight: 0.8 },
  ipapi_is: { family: 'ipapi', weight: 0.9 },
  ip2location: { family: 'ip2location', weight: 0.9 },
  dbip: { family: 'dbip', weight: 0.85 },
  ipinfo: { family: 'ipinfo', weight: 0.95 },
};

export function computeGeoConsensus(
  entries: Array<{ source: string; country?: string | null }>,
): GeoConsensusSummary | null {
  const byFamily = new Map<string, { family: string; country: string; source: string; weight: number }>();
  for (const item of entries) {
    const cc = String(item.country || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) continue;
    const meta = GEO_FAMILY[item.source] || { family: item.source, weight: 0.7 };
    const prev = byFamily.get(meta.family);
    if (!prev || meta.weight > prev.weight) {
      byFamily.set(meta.family, { family: meta.family, country: cc, source: item.source, weight: meta.weight });
    }
  }
  const familyVotes = [...byFamily.values()].map(({ family, country, source }) => ({ family, country, source }));
  if (!familyVotes.length) return null;
  const tally = new Map<string, number>();
  for (const v of familyVotes) {
    tally.set(v.country, (tally.get(v.country) || 0) + 1);
  }
  const sorted = [...tally.entries()].sort((a, b) => b[1] - a[1]);
  return {
    country: sorted[0][0],
    familiesAgreed: sorted[0][1],
    familiesTotal: familyVotes.length,
    familyVotes,
  };
}

/**
 * Weighted voting E = H / (H + N):
 * - Null/undefined votes are excluded from both numerator H and denominator (H + N).
 * - Direct observations (e.g. open proxy ports, Shodan tags, curated range lists) are boosted by w / (1 - w) (w <= 0.95).
 */
export function weightedEvidence(
  votes: Array<{ value: boolean | null | undefined; weight?: number; direct?: boolean }>,
): { ratio: number; hitWeight: number; missWeight: number; count: number } {
  let h = 0;
  let n = 0;
  let count = 0;
  for (const v of votes) {
    if (typeof v.value !== 'boolean') continue;
    const baseW = Math.max(0.05, Math.min(0.95, v.weight ?? 1));
    const w = v.direct ? baseW / Math.max(0.05, 1 - baseW) : baseW;
    if (v.value) h += w;
    else n += w;
    count += 1;
  }
  const total = h + n;
  return {
    ratio: total > 0 ? Number((h / total).toFixed(4)) : 0,
    hitWeight: Number(h.toFixed(3)),
    missWeight: Number(n.toFixed(3)),
    count,
  };
}

interface SceneInput {
  usage: UsageType | 'unknown';
  isTor: boolean;
  isVpn: boolean;
  isProxy: boolean | null;
  isNative: boolean | null;
  reputationSeverity: 'none' | 'mild' | 'moderate' | 'severe';
  reputationComplete: boolean;
  countryCode: string;
  asnConflict?: AsnSelfConflict | null;
  subnetNeighbors?: number | null;
}

type SceneTone = SceneFitItem['tone'];
const SCENE_STATUS: Record<SceneTone, string> = { ok: '适合', warn: '需注意', leak: '不建议' };

const SCENE_LIST: Array<[string, string]> = [
  ['ecommerce', '跨境电商'],
  ['payment', '跨境支付'],
  ['ai', 'AI 应用'],
  ['social', '社媒运营'],
  ['ads', '广告投放'],
  ['streaming', '流媒体解锁'],
  ['gaming', '游戏联机'],
  ['crypto', '加密货币'],
];

/*
 * 量化场景适配评估（0–100）：按网络类型、代理、原生 IP、信誉严重度、ASN 自称冲突与硬门禁规则逐场景打分。
 * 分段：>= 75 适合（ok），50–74 需注意（warn），< 50 不建议（leak）。
 * 规则是对常见平台风控做法的归纳，不是平台实测或成功率。
 */
function buildSceneFitMatrix(input: SceneInput): SceneFitItem[] {
  const {
    usage,
    isTor,
    isVpn,
    isProxy,
    isNative,
    reputationSeverity,
    reputationComplete,
    countryCode,
    asnConflict,
    subnetNeighbors,
  } = input;
  const hosting = usage === 'hosting' || usage === 'cdn';
  const consumer = usage === 'residential' || usage === 'mobile' || usage === 'education';
  const proxied = isProxy === true;
  const badConflict = asnConflict?.severity === 'bad';

  const evaluate = (key: string): { score: number; tone: SceneTone; note: string; reasons: string[]; gated: boolean } => {
    const strict = key === 'ecommerce' || key === 'payment' || key === 'ads' || key === 'social';
    let score = 100;
    let gated = false;
    const deductions: Array<{ weight: number; text: string }> = [];
    const pushDeduction = (delta: number, text: string) => {
      if (delta <= 0) return;
      score -= delta;
      deductions.push({ weight: delta, text });
    };

    // 1. Hard-cap gates (exact behavioral invariants preserved)
    if (isTor) {
      const cap = key === 'gaming' ? 10 : 5;
      return {
        score: cap,
        tone: 'leak',
        note: 'Tor 出口普遍被拦截或要求验证',
        reasons: [`Tor 出口（门禁上限 ${cap}）`],
        gated: true,
      };
    }
    if (reputationSeverity === 'severe') {
      return {
        score: 12,
        tone: 'leak',
        note: '有较重的滥用记录',
        reasons: ['重度滥用 / 威胁记录（门禁上限 12）'],
        gated: true,
      };
    }
    if (key === 'ai' && AI_UNSUPPORTED_REGIONS.has(countryCode)) {
      return {
        score: 0,
        tone: 'leak',
        note: '所在地区不在官方支持范围',
        reasons: [`地区 ${countryCode} 不在 AI 官方支持范围（门禁上限 0）`],
        gated: true,
      };
    }

    // 2. Network & proxy deductions per scenario
    let primaryNote = '';
    if (reputationSeverity === 'moderate') {
      const pen = strict ? 58 : 38;
      pushDeduction(pen, '有滥用或扫描记录');
      primaryNote = '有滥用或扫描记录';
    }

    if (usage === 'unknown') {
      pushDeduction(32, '网络类型未知');
      if (!primaryNote) primaryNote = '网络类型未知';
    } else if (key === 'gaming') {
      if (isVpn) {
        pushDeduction(32, 'VPN 出口可能被反作弊限制');
        if (!primaryNote) primaryNote = 'VPN 出口可能被反作弊限制';
      } else {
        if (hosting) pushDeduction(12, '机房网络（偶有地区限制）');
        else if (usage === 'business') pushDeduction(8, '商业网络');
        if (!primaryNote) primaryNote = '网络类型对联机影响不大';
      }
    } else if (proxied) {
      const pen = key === 'ai' || key === 'streaming' ? 36 : 58;
      const msg = key === 'ai' || key === 'streaming' ? '代理 / VPN 出口，可能被识别' : '代理 / VPN 出口，容易触发风控';
      pushDeduction(pen, msg);
      if (!primaryNote) primaryNote = msg;
    } else if (hosting) {
      if (key === 'ai') {
        pushDeduction(34, '机房 IP，网页端可能频繁验证');
        if (!primaryNote) primaryNote = '机房 IP，网页端可能频繁验证';
      } else if (key === 'payment' || key === 'crypto') {
        pushDeduction(36, '机房 IP，可能需要额外验证');
        if (!primaryNote) primaryNote = '机房 IP，可能需要额外验证';
      } else if (key === 'streaming') {
        pushDeduction(62, '机房 IP，多数平台限制或只给自制内容');
        if (!primaryNote) primaryNote = '机房 IP，多数平台限制或只给自制内容';
      } else {
        pushDeduction(60, '机房 IP，容易触发风控');
        if (!primaryNote) primaryNote = '机房 IP，容易触发风控';
      }
    } else if (usage === 'business') {
      pushDeduction(30, '商业网络，平台对其判断不一');
      if (!primaryNote) primaryNote = '商业网络，平台对其判断不一';
    } else if (consumer && isNative === false) {
      pushDeduction(30, '注册地与定位不一致，可能被识别为其他地区');
      if (!primaryNote) primaryNote = '注册地与定位不一致，可能被识别为其他地区';
    } else if (consumer && isNative === true) {
      if (!primaryNote) primaryNote = '原生家宽或移动网络';
    } else {
      pushDeduction(28, '原生状态未知');
      if (!primaryNote) primaryNote = '原生状态未知';
    }

    // Secondary signals (mild reputation, ASN self-conflict, busy /24 IPsum neighborhood)
    if (reputationSeverity === 'mild') {
      const pen = strict ? 28 : 26;
      pushDeduction(pen, '有黑名单或漏洞记录');
      if (score >= 50 && primaryNote === '原生家宽或移动网络') primaryNote = '有黑名单或漏洞记录';
    }
    if (badConflict && key !== 'gaming') {
      pushDeduction(14, 'ASN 自称类型与独立情报库冲突');
    }
    if (typeof subnetNeighbors === 'number' && subnetNeighbors >= 8 && key !== 'gaming') {
      pushDeduction(6, `同 /24 段有 ${subnetNeighbors} 个黑名单邻居`);
    }

    // Clamp moderate reputation to exact tier boundaries so strict scenes are leak (<50) and non-strict are warn (50-74) unless already worse
    if (reputationSeverity === 'moderate') {
      if (strict && score >= 50) score = 42;
      if (!strict && score >= 75) score = 62;
    }

    score = Math.max(0, Math.min(100, Math.round(score)));

    // Incomplete reputation cannot render as ok (>= 75)
    if (score >= 75 && !reputationComplete) {
      score = 68;
      gated = true;
      primaryNote = '信誉数据不完整，建议实测';
      deductions.unshift({ weight: 10, text: '信誉数据不完整，上限 68' });
    }

    const tone: SceneTone = score >= 75 ? 'ok' : score >= 50 ? 'warn' : 'leak';
    if (tone === 'warn' && primaryNote === '原生家宽或移动网络') {
      primaryNote = deductions[0]?.text || '存在次要风险信号';
    }
    const reasons = deductions
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 2)
      .map((d) => d.text);

    return { score, tone, note: primaryNote, reasons, gated };
  };

  return SCENE_LIST.map(([key, label]) => {
    const res = evaluate(key);
    return {
      key,
      label,
      status: SCENE_STATUS[res.tone],
      tone: res.tone,
      note: res.note,
      score: res.score,
      reasons: res.reasons,
      gated: res.gated,
    };
  });
}

const memCache = new Map<string, { exp: number; data: HomeIpLookupResult }>();
/* 同一个 IP 正在查询时，后来的请求共享这次结果，不重复请求上游 */
const inflight = new Map<string, Promise<HomeIpLookupResult>>();

const LIMITED_LABEL = '查询过于频繁，稍后重试';

/* 访客超出 lookup 预算时的结果：不请求任何上游，只给出 IP 本身和（查看本机时）Cloudflare 随请求附带的归属，其余项明确为未获取 */
function limitedLookup(parsed: NonNullable<ReturnType<typeof parseIp>>, cf: Record<string, unknown> | null, retryAfter: number): HomeIpLookupResult {
  const countryCode = String(cf?.country || '').toUpperCase();
  const asn = cf?.asn ? Number(cf.asn) || null : null;
  const isp = (cf?.asOrganization as string) || '—';
  const timezone = (cf?.timezone as string) || '—';
  const city = (cf?.city as string) || '—';
  const region = (cf?.region as string) || '—';
  return {
    ip: parsed.normalized,
    version: parsed.version,
    isBogon: false,
    ipTypeLabel: '未知',
    ipTypeTone: 'gray',
    usageType: 'unknown',
    isDualIsp: false,
    isp,
    org: isp,
    asn,
    asnCode: asn ? `AS${asn}` : '—',
    domain: '—',
    rirName: '—',
    rirCountry: '',
    isNative: null,
    isDatacenter: null,
    hasThreat: null,
    threatLabel: LIMITED_LABEL,
    isProxy: null,
    proxyLabel: LIMITED_LABEL,
    isTor: null,
    reputationSeverity: 'unknown',
    score: null,
    grade: '—',
    scoreTone: 'muted',
    scoreConfidence: 'none',
    reputationCoverage: 'unavailable',
    reputationChecks: [],
    scoringVersion: '2026-12-02',
    lookupStatus: 'limited',
    retryAfter,
    portsKnown: false,
    scoreBase: SCORE_BASE,
    factors: [],
    bgpPrefix: '—',
    rpkiStatus: 'unknown',
    rpkiLabel: 'RPKI 状态未知',
    ptrRecord: '—',
    ptrStatus: 'failed',
    openPorts: [],
    proxyPorts: [],
    vulnsCount: 0,
    dnsblListed: [],
    dnsblTotal: DNSBL_ZONES.length,
    dnsblChecks: [],
    abuseEmail: '—',
    scenes: [],
    riskChecks: [],
    ...EMPTY_RANKINGS,
    countryCode,
    countryZh: countryCode ? countryCodeToZh(countryCode, countryCode) : '未知',
    flagEmoji: isoToFlag(countryCode),
    region,
    city,
    regionEn: region,
    cityEn: city,
    postalCode: (cf?.postalCode as string) || '—',
    asnTraffic: null,
    latitude: null,
    longitude: null,
    timezone,
    localTimeHm: formatLocalTime(timezone),
    continentZh: CONTINENT_ZH[String(cf?.continent || '').toUpperCase()] || '未知',
  };
}

export const STREAM_SOURCES: Array<{ id: string; label: string }> = [
  { id: 'ipapi_is', label: 'ipapi.is' },
  { id: 'ipquery', label: 'ipquery.io' },
  { id: 'proxycheck', label: 'proxycheck.io' },
  { id: 'rir', label: 'RIR / RDAP' },
  { id: 'bgp', label: 'RIPEstat BGP' },
  { id: 'rpki', label: 'RPKI ROA' },
  { id: 'shodan', label: 'Shodan InternetDB' },
  { id: 'dnsbl', label: '4× DNSBL' },
  { id: 'peeringdb', label: 'PeeringDB / ASN' },
  { id: 'ipsum', label: 'IPsum' },
  { id: 'ip2location', label: 'IP2Location.io' },
  { id: 'ranges', label: 'X4B / DROP / FireHOL' },
];

/**
 * Returns a no-network first-paint snapshot for the visitor homepage.
 * The complete report is fetched by the browser through the NDJSON endpoint,
 * so the initial HTML never waits for third-party intelligence feeds.
 */
export function lookupIpBasic(rawIp: string, cfMeta?: Record<string, unknown> | null): HomeIpLookupResult {
  const parsed = parseIp(rawIp);
  if (!parsed) throw new Error('无效的 IP 地址');
  const base = limitedLookup(parsed, cfMeta || null, 0);
  if (parsed.isBogon) {
    return {
      ...base,
      isBogon: true,
      lookupStatus: 'unavailable',
      retryAfter: undefined,
      ipTypeLabel: '保留地址',
      ipTypeTone: 'gray',
      usageType: 'reserved',
      isp: parsed.bogonReason || 'IANA Reserved',
      org: '本地 / 内网保留网段',
      threatLabel: '不适用',
      proxyLabel: '不适用',
    };
  }
  return { ...base, lookupStatus: 'unavailable', retryAfter: undefined, threatLabel: '查询中…', proxyLabel: '查询中…' };
}

export async function lookupIpFull(
  rawIp: string,
  cfMeta?: Record<string, unknown> | null,
  isSelf = false,
  optionalKeys?: OptionalIntelKeys | null,
  streamOpts?: LookupStreamOptions,
): Promise<HomeIpLookupResult> {
  // 访客自己的查询带有 Cloudflare 信息，流式查询要逐源回报进度，这两类不合流
  const parsed = parseIp(rawIp);
  const shareable = parsed && !parsed.isBogon && !isSelf && !optionalKeys && !streamOpts?.onSource && !streamOpts?.bypassCache;
  if (!shareable) return runLookup(rawIp, cfMeta, isSelf, optionalKeys, streamOpts);
  const pending = inflight.get(parsed.normalized);
  if (pending) {
    const shared = await pending;
    // 发起者超出了自己的预算，不代表后来者也超出
    return shared.lookupStatus === 'limited' ? runLookup(rawIp, cfMeta, isSelf, optionalKeys, streamOpts) : shared;
  }
  const task = runLookup(rawIp, cfMeta, isSelf, optionalKeys, streamOpts).finally(() => inflight.delete(parsed.normalized));
  inflight.set(parsed.normalized, task);
  return task;
}

async function runLookup(
  rawIp: string,
  cfMeta?: Record<string, unknown> | null,
  isSelf = false,
  optionalKeys?: OptionalIntelKeys | null,
  streamOpts?: LookupStreamOptions,
): Promise<HomeIpLookupResult> {
  const parsed = parseIp(rawIp);
  if (!parsed) {
    throw new Error('无效的 IP 地址');
  }

  if (parsed.isBogon) {
    return {
      ip: parsed.normalized,
      version: parsed.version,
      isBogon: true,
      bogonReason: parsed.bogonReason,
      ipTypeLabel: '保留地址',
      ipTypeTone: 'gray',
      usageType: 'reserved',
      isDualIsp: false,
      isp: parsed.bogonReason || 'IANA Reserved',
      org: '本地 / 内网保留网段',
      asn: null,
      asnCode: '—',
      domain: '—',
      rirName: 'IANA',
      rirCountry: '',
      isNative: null,
      isDatacenter: null,
      hasThreat: null,
      threatLabel: '不适用',
      isProxy: null,
      proxyLabel: '不适用',
      isTor: null,
      reputationSeverity: 'unknown',
      score: null,
      grade: '—',
      scoreTone: 'muted',
      scoreConfidence: 'none',
      reputationCoverage: 'unavailable',
      reputationChecks: [],
      scoringVersion: '2026-11-23',
      lookupStatus: 'unavailable',
      portsKnown: false,
      scoreBase: SCORE_BASE,
      factors: [],
      bgpPrefix: '—',
      rpkiStatus: 'unknown',
      rpkiLabel: '不适用',
      ptrRecord: '—',
      ptrStatus: 'none',
      openPorts: [],
      proxyPorts: [],
      vulnsCount: 0,
      dnsblListed: [],
      dnsblTotal: DNSBL_ZONES.length,
      dnsblChecks: [],
      abuseEmail: '—',
      scenes: [],
      riskChecks: [],
      siteRanking: null,
      percentileRanking: null,
      asRanking: null,
      countryCode: '',
      countryZh: '内网 / 保留地址',
      flagEmoji: '',
      region: '—',
      city: '—',
      regionEn: '—',
      cityEn: '—',
      postalCode: '—',
      asnTraffic: null,
      latitude: null,
      longitude: null,
      timezone: '—',
      localTimeHm: '',
      continentZh: '—',
    };
  }

  const cacheKey = parsed.normalized;
  const edgeCached = await readResultCache(cacheKey);
  if (edgeCached && edgeCached.lookupStatus === 'complete' && !isSelf && !streamOpts?.bypassCache) {
    const rankings = await lookupWithSample(edgeCached, false);
    return { ...edgeCached, asnSample: null, ...rankings, sourceDetails: edgeCached.sourceDetails?.map((source) => ({ ...source, cached: true, ms: 0 })) };
  }
  const cached = memCache.get(cacheKey);
  if (cached && cached.exp > Date.now() && !isSelf && !streamOpts?.bypassCache) {
    const cachedSources: LookupSourceEvent[] = cached.data.sourceDetails?.length
      ? cached.data.sourceDetails.map((s) => ({ ...s, cached: true, ms: 0 }))
      : STREAM_SOURCES.map((src) => {
          const publicCheck = cached.data.reputationChecks.find((check) => check.source === 'IPsum');
          const status = src.id === 'ipsum' && (!publicCheck || publicCheck.status === 'unavailable') ? 'fail' : 'ok';
          return { id: src.id, label: src.label, status, cached: true, ms: 0 };
        });
    if (streamOpts?.onSource) {
      for (const ev of cachedSources) streamOpts.onSource(ev);
    }
    const [cachedRankings, cachedAsnShield] = await Promise.all([
      lookupWithSample(cached.data, false),
      getAsnShieldStats(cached.data.asn),
    ]);
    return {
      ...cached.data,
      sourceDetails: cachedSources,
      ...cachedRankings,
      asnShield: cachedAsnShield,
      localTimeHm: formatLocalTime(cached.data.timezone),
    };
  }

  if (streamOpts?.visitorIp) {
    const rate = rateLimit('lookup', streamOpts.visitorIp);
    if (!rate.ok) {
      for (const src of STREAM_SOURCES) streamOpts.onSource?.({ id: src.id, label: src.label, status: 'skip', ms: 0 });
      return limitedLookup(parsed, isSelf ? cfMeta || null : null, rate.resetIn);
    }
  }

  const keys = await resolveOptionalKeys(optionalKeys);

  interface IpQueryResp {
    ip?: string;
    isp?: { asn?: string; org?: string; isp?: string };
    location?: {
      country?: string;
      country_code?: string;
      city?: string;
      state?: string;
      zipcode?: string;
      latitude?: number;
      longitude?: number;
      timezone?: string;
    };
    risk?: {
      is_mobile?: boolean;
      is_vpn?: boolean;
      is_tor?: boolean;
      is_proxy?: boolean;
      is_datacenter?: boolean;
      risk_score?: number;
    };
  }

  interface ProxyCheckEntry {
    asn?: string;
    provider?: string;
    organisation?: string;
    country?: string;
    isocode?: string;
    region?: string;
    city?: string;
    postcode?: string;
    timezone?: string;
    latitude?: number;
    longitude?: number;
    proxy?: string; // "yes" | "no"
    type?: string;  // "VPN" | "TOR" | "Hosting" | "Business" | "ISP" | "Wireless" | "Residential"
    risk?: number;  // 0 - 100
    device_estimate?: { address?: number | string; subnet?: number | string };
  }

  interface IpapiIsResp {
    ip?: string;
    is_mobile?: boolean;
    is_datacenter?: boolean;
    is_tor?: boolean;
    is_proxy?: boolean;
    is_vpn?: boolean;
    is_abuser?: boolean;
    company?: { name?: string; domain?: string; type?: string; abuser_score?: string };
    asn?: { asn?: number; org?: string; domain?: string; type?: string; country?: string; abuser_score?: string };
    location?: {
      country?: string;
      country_code?: string;
      continent?: string;
      state?: string;
      city?: string;
      zip?: string;
      timezone?: string;
      latitude?: number;
      longitude?: number;
    };
  }

  /* 兼容 ipapi.is 两种响应形态：带 IPAPI_IS_KEY 返回嵌套完整对象，无 Key 免费层返回扁平字段 */
  const normalizeIpapiIsResp = (raw: unknown): IpapiIsResp | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    if (obj.error) return null;

    let asnObj: IpapiIsResp['asn'] | undefined;
    if (obj.asn && typeof obj.asn === 'object' && !Array.isArray(obj.asn)) {
      const a = obj.asn as Record<string, unknown>;
      const num = typeof a.asn === 'number' ? a.asn : Number((String(a.asn || '').match(/(\d+)/) || [])[1]) || undefined;
      asnObj = {
        asn: num,
        org: typeof a.org === 'string' ? a.org : undefined,
        domain: typeof a.domain === 'string' ? a.domain : undefined,
        type: typeof a.type === 'string' ? a.type : undefined,
        country: typeof a.country === 'string' ? a.country : undefined,
        abuser_score: typeof a.abuser_score === 'string' ? a.abuser_score : undefined,
      };
    } else if (typeof obj.asn === 'string') {
      const m = obj.asn.trim().match(/^AS(\d+)\s*(.*)$/i);
      if (m) {
        asnObj = { asn: Number(m[1]) || undefined, org: m[2]?.trim() || undefined };
      }
    }

    let companyObj: IpapiIsResp['company'] | undefined;
    if (obj.company && typeof obj.company === 'object' && !Array.isArray(obj.company)) {
      const c = obj.company as Record<string, unknown>;
      companyObj = {
        name: typeof c.name === 'string' ? c.name : undefined,
        domain: typeof c.domain === 'string' ? c.domain : undefined,
        type: typeof c.type === 'string' ? c.type : undefined,
        abuser_score: typeof c.abuser_score === 'string' ? c.abuser_score : undefined,
      };
    } else if (typeof obj.company === 'string' && obj.company.trim()) {
      companyObj = { name: obj.company.trim() };
    }

    let locObj: IpapiIsResp['location'] | undefined;
    if (obj.location && typeof obj.location === 'object' && !Array.isArray(obj.location)) {
      const l = obj.location as Record<string, unknown>;
      locObj = {
        country: typeof l.country === 'string' ? l.country : undefined,
        country_code: typeof l.country_code === 'string' ? l.country_code : undefined,
        continent: typeof l.continent === 'string' ? l.continent : undefined,
        state: typeof l.state === 'string' ? l.state : undefined,
        city: typeof l.city === 'string' ? l.city : undefined,
        zip: typeof l.zip === 'string' ? l.zip : undefined,
        timezone: typeof l.timezone === 'string' ? l.timezone : undefined,
        latitude: typeof l.latitude === 'number' ? l.latitude : undefined,
        longitude: typeof l.longitude === 'number' ? l.longitude : undefined,
      };
    } else if (obj.country || obj.city || obj.region || obj.timezone) {
      const countryStr = typeof obj.country === 'string' ? obj.country.trim() : '';
      const cc = /^[A-Za-z]{2}$/.test(countryStr) ? countryStr.toUpperCase() : countryNameToIsoCode(countryStr);
      locObj = {
        country: countryStr || undefined,
        country_code: cc || undefined,
        state: typeof obj.region === 'string' ? obj.region : undefined,
        city: typeof obj.city === 'string' ? obj.city : undefined,
        timezone: typeof obj.timezone === 'string' ? obj.timezone : undefined,
        latitude: typeof obj.lat === 'number' ? obj.lat : undefined,
        longitude: typeof obj.lon === 'number' ? obj.lon : undefined,
      };
    }

    const hasSignal = Boolean(
      asnObj || companyObj || locObj
      || typeof obj.is_datacenter === 'boolean'
      || typeof obj.is_proxy === 'boolean'
      || typeof obj.is_vpn === 'boolean'
      || typeof obj.is_tor === 'boolean'
      || typeof obj.is_abuser === 'boolean',
    );
    if (!hasSignal) return null;

    return {
      ip: typeof obj.ip === 'string' ? obj.ip : undefined,
      is_mobile: typeof obj.is_mobile === 'boolean' ? obj.is_mobile : undefined,
      is_datacenter: typeof obj.is_datacenter === 'boolean' ? obj.is_datacenter : undefined,
      is_tor: typeof obj.is_tor === 'boolean' ? obj.is_tor : undefined,
      is_proxy: typeof obj.is_proxy === 'boolean' ? obj.is_proxy : undefined,
      is_vpn: typeof obj.is_vpn === 'boolean' ? obj.is_vpn : undefined,
      is_abuser: typeof obj.is_abuser === 'boolean' ? obj.is_abuser : undefined,
      company: companyObj,
      asn: asnObj,
      location: locObj,
    };
  };

  interface Ip2LocationResp {
    country_code?: string;
    region_name?: string;
    city_name?: string;
    latitude?: number;
    longitude?: number;
    zip_code?: string;
    is_proxy?: boolean;
    error?: { error_code?: number; error_message?: string };
  }

  interface AbuseIpdbResp {
    data?: {
      abuseConfidenceScore?: number;
      totalReports?: number;
      usageType?: string;
      isp?: string;
      domain?: string;
      isTor?: boolean;
    };
  }

  interface ShodanResp {
    ports?: number[];
    hostnames?: string[];
    tags?: string[];
    vulns?: string[];
    noRecord?: boolean;
  }

  const proxyCheckUrl = (key: string) => `https://proxycheck.io/v2/${encodeURIComponent(parsed.normalized)}?vpn=1&asn=1&risk=1${
    key ? `&key=${encodeURIComponent(key)}` : ''
  }`;

  const ipQueryUrl = `https://api.ipquery.io/${encodeURIComponent(parsed.normalized)}?format=json`;
  const sourceDetailsMap = new Map<string, LookupSourceEvent>();
  const recordSource = (ev: LookupSourceEvent) => {
    sourceDetailsMap.set(ev.id, ev);
    streamOpts?.onSource?.(ev);
  };
  const onSrc = recordSource;
  const tStart = Date.now();
  const elapsed = (t0: number) => Math.max(0, Date.now() - t0);
  // 重新聚合只跳过整份报告的缓存，不重复消耗限额上游的额度。
  const [ipapiIsRaw, ipQueryRaw, pcEntry, shodanRaw, routing, dnsblChecks, abuseRaw, [publicReputation, reputationHistory], rangeChecks, ip2lRaw] = await Promise.all([
    (async () => {
      let message = '';
      let healthId = 'api.ipapi.is';
      const { value: r, hit } = await cachedUpstream('ipapi-is', parsed.normalized, async () => {
        const out = await withKeys('api.ipapi.is', keys.ipapiIsKey, async (key, id) => {
          const url = `https://api.ipapi.is/?q=${encodeURIComponent(parsed.normalized)}${key ? `&key=${encodeURIComponent(key)}` : ''}`;
          const res = await fetchJson<Record<string, unknown>>(url, 4000, undefined, id);
          const errMsg = String(res?.error || res?.message || '');
          const normalized = normalizeIpapiIsResp(res);
          if (!normalized && errMsg) {
            message = errMsg;
            if (QUOTA_MESSAGE.test(errMsg)) pauseUpstream(id, errMsg.slice(0, 80));
          }
          return normalized;
        });
        healthId = out.healthId;
        return out.value;
      });
      onSrc({
        id: 'ipapi_is',
        label: 'ipapi.is',
        status: r ? 'ok' : 'fail',
        ms: elapsed(tStart),
        ...(hit ? { cached: true } : {}),
        ...(r ? {} : { detail: message.slice(0, 120) || upstreamFailure(healthId) }),
      });
      return r;
    })(),
    (async () => {
      const { value: r, hit } = await cachedUpstream('ipquery', parsed.normalized, async () => {
        const res = await fetchJson<IpQueryResp>(ipQueryUrl, 4000);
        return res && res.ip && (res.isp || res.risk || res.location) ? res : null;
      });
      onSrc({ id: 'ipquery', label: 'ipquery.io', status: r ? 'ok' : 'fail', ms: elapsed(tStart), ...(hit ? { cached: true } : {}), ...(r ? {} : { detail: upstreamFailure(ipQueryUrl) }) });
      return r;
    })(),
    (async () => {
      let message = '';
      let healthId = 'proxycheck.io';
      const { value: r, hit } = await cachedUpstream('proxycheck', parsed.normalized, async () => {
        const out = await withKeys('proxycheck.io', keys.proxycheckKey, async (key, id) => {
          const res = await fetchJson<Record<string, unknown>>(proxyCheckUrl(key), 4000, undefined, id);
          const entry = res?.[parsed.normalized];
          const ok = (res?.status === 'ok' || res?.status === 'warning') && entry && typeof entry === 'object' && !Array.isArray(entry) && Object.keys(entry).length > 0;
          message = res && !ok ? `${String(res.status || '')}: ${String(res.message || '')}` : '';
          if (!ok && (res?.status === 'denied' || QUOTA_MESSAGE.test(String(res?.message || '')))) pauseUpstream(id, message.slice(0, 80));
          return ok ? entry as ProxyCheckEntry : null;
        });
        healthId = out.healthId;
        return out.value;
      });
      onSrc({ id: 'proxycheck', label: 'proxycheck.io', status: r ? 'ok' : 'fail', ms: elapsed(tStart), ...(hit ? { cached: true } : {}), ...(r ? {} : { detail: message.slice(0, 120) || upstreamFailure(healthId) }) });
      return r;
    })(),
    parsed.version === 4
      ? fetchShodan<ShodanResp>(parsed.normalized).then((r) => {
          onSrc({ id: 'shodan', label: 'Shodan InternetDB', status: r ? 'ok' : 'fail', ms: elapsed(tStart), ...(r ? {} : { detail: upstreamFailure('internetdb.shodan.io') }) });
          return r;
        })
      : Promise.resolve(null).then((r) => {
          onSrc({ id: 'shodan', label: 'Shodan InternetDB', status: 'skip', ms: 0, detail: 'IPv4 only' });
          return r;
        }),
    fetchRirAndRouting(parsed.normalized, onSrc),
    parsed.version === 4
      ? checkIpv4Dnsbl(parsed.normalized).then((checks) => {
          const okCount = checks.filter((c) => c.status !== 'unknown').length;
          onSrc({ id: 'dnsbl', label: '4× DNSBL', status: okCount >= 2 ? 'ok' : 'fail', ms: elapsed(tStart), ...(okCount < 4 ? { detail: `${okCount}/4 answered` } : {}) });
          return checks;
        })
      : Promise.resolve([] as DnsblCheck[]).then((checks) => {
          onSrc({ id: 'dnsbl', label: '4× DNSBL', status: 'skip', ms: 0, detail: 'IPv4 only' });
          return checks;
        }),
    // 方案 B 可选增强源：配置了 AbuseIPDB Key 时并发接入
    keys.abuseIpdbKey
      ? cachedUpstream('abuseipdb', parsed.normalized, () => withKeys('api.abuseipdb.com', keys.abuseIpdbKey, (key, id) => fetchJson<AbuseIpdbResp>(
          `https://api.abuseipdb.com/api/v2/check?ipAddress=${encodeURIComponent(parsed.normalized)}&maxAgeInDays=90`,
          4000,
          { Key: key },
          id,
        )).then((r) => (typeof r.value?.data?.abuseConfidenceScore === 'number' ? r.value : null))).then((r) => r.value)
      : Promise.resolve(null),
    Promise.all([checkPublicReputation(parsed.normalized), checkReputationHistory(parsed.normalized)]).then((checks) => {
      onSrc({ id: 'ipsum', label: 'IPsum', status: checks[0].status === 'unavailable' ? 'fail' : 'ok', ms: elapsed(tStart) });
      return checks;
    }),
    checkRangeFeeds(parsed.normalized).then((checks) => {
      onSrc({ id: 'ranges', label: 'X4B / DROP / FireHOL', status: parsed.version !== 4 ? 'skip' : checks.some((c) => c.status === 'unavailable') ? 'fail' : 'ok', ms: parsed.version !== 4 ? 0 : elapsed(tStart), ...(parsed.version !== 4 ? { detail: 'IPv4 only' } : {}) });
      return checks;
    }),
    // IP2Location.io 免费账号：城市、邮编和公开代理标记。只在配了 IP2LOCATION_KEY 时查询，不用无 Key 的共享额度
    keys.ip2locationKey
      ? (async () => {
          let message = '';
          let healthId = 'api.ip2location.io';
          const { value, hit } = await cachedUpstream('ip2location', parsed.normalized, async () => {
            const out = await withKeys('api.ip2location.io', keys.ip2locationKey, async (key, id) => {
              const res = await fetchJson<Ip2LocationResp>(`https://api.ip2location.io/?key=${encodeURIComponent(key)}&ip=${encodeURIComponent(parsed.normalized)}&format=json`, 4000, undefined, id);
              message = String(res?.error?.error_message || '');
              if (message && /key|limit|quota|exceed|credit/i.test(message)) pauseUpstream(id, message.slice(0, 80));
              return res && res.country_code ? res : null;
            });
            healthId = out.healthId;
            return out.value;
          });
          onSrc({ id: 'ip2location', label: 'IP2Location.io', status: value ? 'ok' : 'fail', ms: elapsed(tStart), ...(hit ? { cached: true } : {}), ...(value ? {} : { detail: message.slice(0, 120) || upstreamFailure(healthId) }) });
          return value;
        })()
      : Promise.resolve(null).then((r) => {
          onSrc({ id: 'ip2location', label: 'IP2Location.io', status: 'skip', ms: 0, detail: 'no key' });
          return r;
        }),
  ]);

  // 严格校验各上游返回：空对象（如测试桩默认返回）或错误状态不采信
  const ipapiIs = ipapiIsRaw;
  const ipQuery = ipQueryRaw && ipQueryRaw.ip && (ipQueryRaw.isp || ipQueryRaw.risk || ipQueryRaw.location) ? ipQueryRaw : null;
  // 邮编为 "-" 表示该来源没有
  const ip2l = ip2lRaw ? { ...ip2lRaw, zip_code: ip2lRaw.zip_code && ip2lRaw.zip_code !== '-' ? ip2lRaw.zip_code : undefined } : null;
  const abuseData = abuseRaw && typeof abuseRaw.data?.abuseConfidenceScore === 'number'
    && Number.isFinite(abuseRaw.data.abuseConfidenceScore) && abuseRaw.data.abuseConfidenceScore >= 0
    && abuseRaw.data.abuseConfidenceScore <= 100 ? abuseRaw.data : null;

  const shodan = shodanRaw && Array.isArray(shodanRaw.ports) && Array.isArray(shodanRaw.tags)
    && Array.isArray(shodanRaw.vulns) ? shodanRaw : null;
  const dnsblAnswered = dnsblChecks.filter((c) => c.status !== 'unknown').length;
  const dnsblListed = dnsblChecks.filter((c) => c.status === 'listed').map((c) => c.name);
  const dnsblComplete = parsed.version === 4 && dnsblChecks.length === DNSBL_ZONES.length
    && dnsblAnswered === DNSBL_ZONES.length;

  const cf = isSelf && cfMeta ? cfMeta : null;
  const countryCode = (
    (cf?.country as string)
    || ipapiIs?.location?.country_code
    || ipQuery?.location?.country_code
    || pcEntry?.isocode
    || ip2l?.country_code
    || ''
  ).toUpperCase();
  const continentCode = ((cf?.continent as string) || ipapiIs?.location?.continent || '').toUpperCase();
  const countryZh = countryCodeToZh(countryCode, ipapiIs?.location?.country || ipQuery?.location?.country || pcEntry?.country || countryCode);
  const flagEmoji = isoToFlag(countryCode);
  const region = ipapiIs?.location?.state || ipQuery?.location?.state || pcEntry?.region || ip2l?.region_name || (cf?.region as string) || '—';
  const city = ipapiIs?.location?.city || ipQuery?.location?.city || pcEntry?.city || ip2l?.city_name || (cf?.city as string) || '—';
  const postalCode = ([
    [ipapiIs?.location?.city, ipapiIs?.location?.zip],
    [ipQuery?.location?.city, ipQuery?.location?.zipcode],
    [pcEntry?.city, pcEntry?.postcode],
    [ip2l?.city_name, ip2l?.zip_code],
    // 只有查访客自己的出口时才有 Cloudflare 的 request.cf
    [cf?.city as string | undefined, cf?.postalCode as string | undefined],
  ] as Array<[string | undefined, string | undefined]>).find(([c, zip]) => c === city && zip && /^[\w -]{2,12}$/.test(zip.trim()))?.[1]?.trim() || '—';
  const englishPlace = (...values: unknown[]) => values.find((v): v is string => typeof v === 'string' && Boolean(v) && !/[\p{Script=Han}]/u.test(v)) || '—';
  const regionEn = englishPlace(ipapiIs?.location?.state, ipQuery?.location?.state, pcEntry?.region, ip2l?.region_name, cf?.region);
  const cityEn = englishPlace(ipapiIs?.location?.city, ipQuery?.location?.city, pcEntry?.city, ip2l?.city_name, cf?.city);
  const latitude = ipapiIs?.location?.latitude ?? ipQuery?.location?.latitude ?? pcEntry?.latitude ?? ip2l?.latitude ?? (cf?.latitude ? Number(cf.latitude) : null);
  const longitude = ipapiIs?.location?.longitude ?? ipQuery?.location?.longitude ?? pcEntry?.longitude ?? ip2l?.longitude ?? (cf?.longitude ? Number(cf.longitude) : null);
  const timezone = ipapiIs?.location?.timezone || ipQuery?.location?.timezone || pcEntry?.timezone || (cf?.timezone as string) || '—';

  const parseAsnStr = (s?: string) => (s ? Number((s.match(/(\d+)/) || [])[1]) || null : null);
  // BGP 只有一个源 ASN 时以它为准：上游库的 ASN 可能还是转租前的旧记录
  const asn = routing.originAsn
    || (cf?.asn ? Number(cf.asn) : null)
    || ipapiIs?.asn?.asn
    || parseAsnStr(ipQuery?.isp?.asn)
    || parseAsnStr(pcEntry?.asn)
    || routing.bgpAsn
    || null;
  const profile = asn ? KNOWN_ASN_PROFILES[asn] : undefined;

  // 若 ASN 不在内置表里，顺手查一次带 6h 缓存的 PeeringDB 拿到真实登记类型，同时查 ASN 的 RDAP 登记方
  // PeeringDB 返回 'not_listed' 表示确认未登记，null 表示没查到结果（超时或报错），两者不能混用
  const tPeeringStart = Date.now();
  const radarShare = asn && keys.radarToken ? fetchRadarBotShare(asn, keys.radarToken) : Promise.resolve(null);
  const [peeringDbResult, asnHolder] = asn && !profile ? await Promise.all([fetchPeeringDbType(asn), fetchAsnHolder(asn)]) : [null, null];
  const asnTraffic = await radarShare;
  const peeringDb = peeringDbResult && peeringDbResult !== 'not_listed' && peeringDbResult.infoType ? peeringDbResult : null;
  onSrc({
    id: 'peeringdb',
    label: 'PeeringDB / ASN',
    status: profile || peeringDbResult ? 'ok' : asn ? 'fail' : 'skip',
    ms: profile ? 0 : elapsed(tPeeringStart),
    ...(profile ? { cached: true, detail: 'local ASN table' } : {}),
  });

  // P2: Geo consensus deduplicated by upstream database family (MaxMind / DB-IP / IPinfo / ipapi / etc.)
  const geoConsensus = computeGeoConsensus([
    { source: 'cloudflare', country: cf?.country as string | undefined },
    { source: 'ipapi_is', country: ipapiIs?.location?.country_code },
    { source: 'ipquery', country: ipQuery?.location?.country_code },
    { source: 'proxycheck', country: pcEntry?.isocode },
    { source: 'ip2location', country: ip2l?.country_code },
  ]);

  // P0: Proxycheck device_estimate sharing tier (explicitly distinguishing address===0 unobserved from dedicated)
  const deviceSharing = classifyDeviceSharing(pcEntry?.device_estimate);
  const subnetNeighbors = typeof publicReputation.subnetNeighbors === 'number' ? publicReputation.subnetNeighbors : null;
  const subnetCidr = publicReputation.subnet || undefined;
  const subnetHits = Array.isArray(publicReputation.subnetHits) ? publicReputation.subnetHits : null;
  const selfOctet = typeof publicReputation.selfOctet === 'number' ? publicReputation.selfOctet : null;
  const subnetMap = subnetCidr && subnetNeighbors !== null && selfOctet !== null && subnetHits
    ? (() => {
        let nearest: number | null = null;
        for (const h of subnetHits) {
          if (h.octet === selfOctet) continue;
          const dist = Math.abs(h.octet - selfOctet);
          if (nearest === null || dist < nearest) nearest = dist;
        }
        return {
          cidr: subnetCidr,
          selfOctet,
          neighbors: subnetNeighbors,
          selfListed: publicReputation.status === 'listed',
          nearestDistance: nearest,
          hits: subnetHits,
          updatedAt: publicReputation.updatedAt,
        };
      })()
    : null;
  const reputationHistorySummary = parsed.version === 4
    ? (() => {
        const currentLists = publicReputation.status === 'listed' ? (publicReputation.count || 1) : 0;
        const lastSeen = reputationHistory.lastSeen;
        const daysAgo = lastSeen
          ? Math.max(0, Math.floor((Date.now() - Date.parse(`${lastSeen}T00:00:00Z`)) / (24 * 3600 * 1000)))
          : undefined;
        return {
          status: reputationHistory.status === 'listed'
            ? 'listed' as const
            : reputationHistory.status === 'not_listed'
              ? 'not_listed' as const
              : 'unavailable' as const,
          currentLists,
          ...(lastSeen ? { lastSeen } : {}),
          ...(typeof reputationHistory.maxLists === 'number' ? { maxLists: reputationHistory.maxLists } : {}),
          ...(typeof daysAgo === 'number' && Number.isFinite(daysAgo) ? { daysAgo } : {}),
          ...(reputationHistory.updatedAt || publicReputation.updatedAt ? { updatedAt: reputationHistory.updatedAt || publicReputation.updatedAt } : {}),
        };
      })()
    : null;

  const isp = ipapiIs?.company?.name
    || ipQuery?.isp?.isp
    || pcEntry?.provider
    || abuseData?.isp
    || (cf?.asOrganization as string)
    || profile?.name
    || peeringDb?.name
    || '未知';
  const org = ipapiIs?.asn?.org
    || ipQuery?.isp?.org
    || pcEntry?.organisation
    || (cf?.asOrganization as string)
    || isp;

  let domain = ipapiIs?.company?.domain || ipapiIs?.asn?.domain || abuseData?.domain || '';
  if (!domain && org) {
    if (/tencent/i.test(isp + org)) domain = 'tencent.com';
    else if (/alibaba|aliyun/i.test(isp + org)) domain = 'alibabacloud.com';
    else if (/cloudflare/i.test(isp + org)) domain = 'cloudflare.com';
    else if (/google/i.test(isp + org)) domain = 'google.com';
    else if (/amazon|aws/i.test(isp + org)) domain = 'amazonaws.com';
    else if (/comcast/i.test(isp + org)) domain = 'comcast.com';
    else if (/chunghwa|hinet/i.test(isp + org)) domain = 'hinet.net';
    else if (asn) domain = `as${asn}.net`;
  }

  const pcTypeLow = String(pcEntry?.type || '').trim().toLowerCase();
  const ipapiCompanyType = ipapiIs?.company?.type || '';
  const ipapiAsnType = ipapiIs?.asn?.type || '';

  // 是否机房按来源加权投票：每家只算一票，缺省/null 不计入 H 或 N。
  // 独立第三方 IP 库投票单独保留，供 ASN 自报/实测冲突检测使用（不混入 PeeringDB 自填项）。
  const pdbUsage = mapPeeringDbType(peeringDb?.infoType, `${isp} ${org}`);
  const ipapiHostingVote: boolean | null = typeof ipapiIs?.is_datacenter === 'boolean'
    ? (ipapiIs.is_datacenter === true || ipapiCompanyType.toLowerCase() === 'hosting')
    : ipapiCompanyType
      ? ipapiCompanyType.toLowerCase() === 'hosting'
      : null;
  const dbHostingVotes: Array<{ source: string; vote: boolean | null; weight: number }> = [
    { source: 'ipapi.is', vote: ipapiHostingVote, weight: 1.2 },
    { source: 'ipquery.io', vote: typeof ipQuery?.risk?.is_datacenter === 'boolean' ? ipQuery.risk.is_datacenter : null, weight: 1.0 },
    { source: 'proxycheck.io', vote: pcTypeLow === 'hosting' ? true : ['isp', 'residential', 'business', 'wireless', 'education'].includes(pcTypeLow) ? false : null, weight: 1.0 },
  ];
  const hostingVoteItems = [
    { value: profile ? profile.type === 'hosting' || profile.type === 'cdn' : null, weight: 0.9 },
    ...dbHostingVotes.map((v) => ({ value: v.vote, weight: Math.min(0.9, v.weight) })),
    { value: pdbUsage ? pdbUsage === 'hosting' || pdbUsage === 'cdn' : null, weight: 0.7 },
  ];
  const hostingVotes = hostingVoteItems.map((v) => v.value).filter((v): v is boolean => typeof v === 'boolean');
  const hostingYes = hostingVotes.filter(Boolean).length;
  const hostingEvidence = weightedEvidence(hostingVoteItems);
  const hostingShare = hostingVotes.length ? hostingYes / hostingVotes.length : 0;
  const upstreamHosting = hostingYes >= 2 || (hostingYes === 1 && hostingShare >= 0.5);
  const upstreamMobile = Boolean(
    ipQuery?.risk?.is_mobile
    || ipapiIs?.is_mobile
    || pcTypeLow === 'wireless'
  );
  const upstreamTypeHint = ipapiCompanyType || ipapiAsnType
    || (pcTypeLow === 'isp' || pcTypeLow === 'residential' ? 'isp' : pcTypeLow === 'business' ? 'business' : '');

  // P0: ASN 自报类型 vs 独立第三方实测证据冲突检测
  const independentDbVotes = dbHostingVotes.map((v) => v.vote).filter((v): v is boolean => typeof v === 'boolean');
  const asnConflict = detectAsnSelfConflict({
    asn,
    isp,
    org,
    peeringDbType: peeringDb?.infoType,
    independentHostingVotes: independentDbVotes,
    radarBotPct: asnTraffic?.bot ?? null,
  });

  // P1: 多源网络类型分歧比例（用于界面双色渐进条与来源计数）
  const typeMix: TypeMixBreakdown | null = hostingVotes.length >= 2
    ? (() => {
        const dcVotes = hostingYes;
        const nonDcVotes = hostingVotes.length - hostingYes;
        const totalVotes = hostingVotes.length;
        const dcRatio = Number((dcVotes / totalVotes).toFixed(3));
        const dcPct = Math.round(dcRatio * 100);
        const resPct = 100 - dcPct;
        const split = dcVotes > 0 && nonDcVotes > 0;
        const label = split
          ? `分歧 (${nonDcVotes} 家非机房 / ${dcVotes} 家机房)`
          : dcVotes > 0
            ? `${dcVotes}/${totalVotes} 家一致判定机房`
            : `${nonDcVotes}/${totalVotes} 家一致判定非机房`;
        const labelEn = split
          ? `Split (${nonDcVotes} non-DC / ${dcVotes} DC)`
          : dcVotes > 0
            ? `${dcVotes}/${totalVotes} agree: hosting`
            : `${nonDcVotes}/${totalVotes} agree: non-hosting`;
        return { dcVotes, nonDcVotes, totalVotes, dcRatio, dcPct, resPct, split, label, labelEn, uncertain: split };
      })()
    : null;

  // 租用地址段：地址段登记方和宣告它的 ASN 不是同一家，且 ASN 注册不满两年或没有 PeeringDB 登记。
  // 这类段多是转租给代理、VPN 或机房使用的，不能凭运营商名字里的 Telecom 判成家庭宽带。内置 ASN 表里的运营商不做这项判断。
  const registrant = routing.registrant || null;
  const asnAgeDays = asnHolder?.registeredAt ? (Date.now() - Date.parse(asnHolder.registeredAt)) / 86400000 : null;
  const youngAsn = asnAgeDays !== null && asnAgeDays < 730;
  const leasedRange = !profile && Boolean(registrant && asnHolder)
    && sameOrganization(registrant?.name || '', asnHolder?.name || '') === false && (youngAsn || peeringDbResult === 'not_listed');

  const hasOperatorIdentity = Boolean(asn || (isp !== '未知' && isp !== '—'));
  const classified: UsageType | 'unknown' = hasOperatorIdentity
    ? classifyIspAndAsn(asn, `${isp} ${org}`, upstreamHosting, upstreamMobile, peeringDb?.infoType, upstreamTypeHint)
    : 'unknown';

  // 画像矛盾收紧（零成本）：ASN 级画像把整条 ASN 划为住宅/移动，但 proxycheck 的 IP 级
  // 精确归属明确标为 commercial business（企业/政府机构）。ASN 级表是粗粒度（如 AS5650
  // 同时承载 Verizon Business 批发段与 Frontier 住宅段），无法区分同 ASN 下的企业子段；
  // IP 级 type 是逐地址实测，粒度更细。仅当 IP 级证据"明确否定住宅"（business）且无反向
  // 肯定证据时才覆盖，真住宅（pcType=Residential）与证据缺失（null）均不动。
  //
  // 豁免只看 ipapi 的 company.type（IP 级组织归属）：它是 isp 说明 proxycheck 与 ipapi 两个
  // IP 级证据互相矛盾，保守不起不降级。不看 asn.type —— 那是 ASN 级粗标注（ipapi 把整条
  // AS5650 标为 isp），和 JudgeIP 自己的 ASN 画像表一样粗，不能用粗证据否定更细的 IP 级证据。
  // 对本案例 company.type=government（明确非住宅），不仅不豁免，更是正向收紧证据。
  const ipapiCompanyAffirmsIsp = String(ipapiCompanyType || '').toLowerCase() === 'isp';
  const profileContradiction = Boolean(
    (classified === 'residential' || classified === 'mobile')
    && pcTypeLow === 'business'
    && !ipapiCompanyAffirmsIsp
  );
  const usage: UsageType | 'unknown' =
    (leasedRange || profileContradiction) && (classified === 'residential' || classified === 'mobile')
      ? 'business'
      : classified;

  const networkKnown = usage !== 'unknown' && hasOperatorIdentity;
  const isDatacenter = networkKnown ? usage === 'hosting' || usage === 'cdn' : null;

  let ipTypeLabel = '家庭宽带';
  let ipTypeTone: 'green' | 'amber' | 'danger' | 'gray' = 'green';
  if (usage === 'hosting') {
    ipTypeLabel = '数据中心';
    ipTypeTone = 'danger';
  } else if (usage === 'cdn') {
    ipTypeLabel = 'CDN / 任播';
    ipTypeTone = 'amber';
  } else if (usage === 'mobile') {
    ipTypeLabel = '移动网络';
    ipTypeTone = 'green';
  } else if (usage === 'education') {
    ipTypeLabel = '教育网';
    ipTypeTone = 'green';
  } else if (usage === 'business') {
    ipTypeLabel = '商业网络';
    ipTypeTone = 'gray';
  }
  if (!networkKnown) {
    ipTypeLabel = '未知';
    ipTypeTone = 'gray';
  }

  const rirName = routing.rirName || '—';
  const ipOrigin = classifyOrigin(routing.rirCountry || '', countryCode);
  const rirCountry = (routing.rirCountry || ipapiIs?.asn?.country || '').toUpperCase();
  // 广播 IP：地址段的国家字段写成了定位国家，但登记机构在别国（如拉脱维亚公司登记、标成美国的段）。
  // 内置 ASN 表里的家宽和移动运营商不做这项判断，跨国运营商的子公司段常由总部登记。
  const verifiedCarrier = profile?.type === 'residential' || profile?.type === 'mobile';
  const registrantAbroad = !verifiedCarrier && Boolean(registrant?.country && countryCode) && registrant?.country !== countryCode;
  const isNative = countryCode && rirCountry ? usage !== 'cdn' && rirCountry === countryCode && !registrantAbroad : null;

  const tags = (shodan?.tags || []).map((t) => t.toLowerCase());
  const vulnsCount = shodan?.vulns?.length || 0;
  const openPorts = (shodan?.ports || []).slice(0, 16);
  const proxyPorts = openPorts.filter((p) => PROXY_PORTS_SET.has(p));
  const ptrRecord = routing.ptrRecord || shodan?.hostnames?.[0] || '—';
  const ptrStatus = ptrRecord !== '—' ? 'found' : routing.ptrStatus || 'failed';

  const torFlag = Boolean(
    ipapiIs?.is_tor
    || ipQuery?.risk?.is_tor
    || abuseData?.isTor
    || pcTypeLow === 'tor'
    || tags.includes('tor')
  );
  // proxycheck 的免费接口会把大量云主机整段标成 VPN。机房地址只有它一家这样标时不采信，
  // 机房本身已按网络类型扣分；家宽、移动等网络上的同一标记仍然有效（多为住宅代理）。
  const hostingNetwork = usage === 'hosting' || usage === 'cdn';
  const pcFlag = pcEntry?.proxy === 'yes' && !hostingNetwork;
  // 网段名单：VPN 出口段按 VPN 计；Spamhaus DROP 是被劫持或犯罪团伙控制的网段，按重度；FireHOL level1 按中度
  const rangeVpn = rangeChecks.filter((c) => c.kind === 'vpn' && c.status === 'listed');
  const rangeAbuse = rangeChecks.filter((c) => c.kind === 'abuse' && c.status === 'listed');
  const dropListed = rangeAbuse.some((c) => c.source === 'Spamhaus DROP');
  const isVpn = Boolean(
    ipapiIs?.is_vpn
    || ipQuery?.risk?.is_vpn
    || (pcFlag && pcTypeLow === 'vpn')
    || tags.includes('vpn')
    || (profile && profile.riskModifier <= -60)
    || rangeVpn.length > 0
  );
  const proxyFound = Boolean(
    torFlag
    || isVpn
    || ipapiIs?.is_proxy
    || ipQuery?.risk?.is_proxy
    || ip2l?.is_proxy === true
    || pcFlag
    || (proxyPorts.length > 0 && usage !== 'cdn')
  );
  const securityKnown = Boolean(
    (ipapiIs && typeof ipapiIs.is_proxy === 'boolean')
    || (ipQuery?.risk && typeof ipQuery.risk.is_proxy === 'boolean')
    || (pcEntry && (pcEntry.proxy === 'yes' || pcEntry.proxy === 'no'))
    || typeof ip2l?.is_proxy === 'boolean'
  );
  const isProxy = proxyFound ? true : securityKnown ? false : null;
  // P2: 加权证据投票 E = H / (H + N)，排除 null/缺省，直接观测项按 w/(1-w) 提权
  const proxyEvidence = weightedEvidence([
    { value: ipapiIs && typeof ipapiIs.is_proxy === 'boolean' ? Boolean(ipapiIs.is_proxy || ipapiIs.is_vpn || ipapiIs.is_tor) : null, weight: 0.8 },
    { value: ipQuery?.risk && typeof ipQuery.risk.is_proxy === 'boolean' ? Boolean(ipQuery.risk.is_proxy || ipQuery.risk.is_vpn || ipQuery.risk.is_tor) : null, weight: 0.7 },
    { value: typeof ip2l?.is_proxy === 'boolean' ? ip2l.is_proxy : null, weight: 0.7 },
    { value: pcEntry && (pcEntry.proxy === 'yes' || pcEntry.proxy === 'no') && !hostingNetwork ? pcEntry.proxy === 'yes' : null, weight: 0.7 },
    { value: rangeVpn.length > 0 ? true : null, weight: 0.9, direct: true },
    { value: proxyPorts.length > 0 && usage !== 'cdn' ? true : null, weight: 0.85, direct: true },
    { value: tags.includes('vpn') || tags.includes('tor') ? true : null, weight: 0.85, direct: true },
    { value: abuseData?.isTor ? true : null, weight: 0.9, direct: true },
  ]);
  const torEvidence = weightedEvidence([
    { value: typeof ipapiIs?.is_tor === 'boolean' ? ipapiIs.is_tor : null, weight: 0.8 },
    { value: typeof ipQuery?.risk?.is_tor === 'boolean' ? ipQuery.risk.is_tor : null, weight: 0.7 },
    { value: pcTypeLow ? pcTypeLow === 'tor' : null, weight: 0.7 },
    { value: tags.includes('tor') ? true : null, weight: 0.95, direct: true },
    { value: abuseData?.isTor ? true : null, weight: 0.9, direct: true },
  ]);
  // 只有一家来源标记、且不是 Tor、VPN 出口段或 VPN 专用 ASN 时，按单一来源减半扣分
  const proxySources = [
    ipapiIs && (ipapiIs.is_proxy || ipapiIs.is_vpn || ipapiIs.is_tor),
    ipQuery?.risk && (ipQuery.risk.is_proxy || ipQuery.risk.is_vpn || ipQuery.risk.is_tor),
    ip2l?.is_proxy === true,
    pcFlag,
    tags.includes('vpn') || tags.includes('tor'),
    proxyPorts.length > 0 && usage !== 'cdn',
    abuseData?.isTor,
  ].filter(Boolean).length;
  const proxyCertain = torFlag || rangeVpn.length > 0 || Boolean(profile && profile.riskModifier <= -60) || proxySources >= 2;
  const proxyLabel = torFlag ? 'Tor 出口' : isVpn ? 'VPN 节点' : isProxy === true ? '公开代理'
    : isProxy === false ? '已查来源未见代理' : '代理状态未知';

  // P0: 高可信 ASN 软标记减免（仅作用于纯 DB 软标记，绝不减免直接实测/确认威胁）
  const cleanOpposingProxyVotes = [
    ipapiIs && typeof ipapiIs.is_proxy === 'boolean' ? !(ipapiIs.is_proxy || ipapiIs.is_vpn || ipapiIs.is_tor) : null,
    ipQuery?.risk && typeof ipQuery.risk.is_proxy === 'boolean' ? !(ipQuery.risk.is_proxy || ipQuery.risk.is_vpn || ipQuery.risk.is_tor) : null,
    typeof ip2l?.is_proxy === 'boolean' ? !ip2l.is_proxy : null,
    pcEntry && (pcEntry.proxy === 'yes' || pcEntry.proxy === 'no') ? pcEntry.proxy === 'no' : null,
  ].filter((v) => v === true).length;
  const asnTrust = computeAsnTrust({
    asn,
    usage,
    leasedRange,
    hasConflict: asnConflict?.severity === 'bad',
    asnAgeDays,
    radarBotPct: asnTraffic?.bot ?? null,
    opposingCleanVotes: cleanOpposingProxyVotes,
  });

  // 存在 ASN 自报与实测严重冲突（伪装家宽/双 ISP）时，取消双 ISP 徽标认证
  const isDualIsp = asnConflict?.severity === 'bad' ? false : detectDualIsp({
    usage,
    asn,
    isp,
    org,
    isDatacenter,
    isProxy,
    ipapiCompanyType,
    ipapiAsnType,
    peeringDbType: peeringDb?.infoType,
  });

  const hasScanner = tags.includes('scanner');
  const hasCompromised = tags.includes('compromised') || tags.includes('malware');
  const abuseScore = abuseData?.abuseConfidenceScore ?? -1;
  const queryRisk = typeof ipQuery?.risk?.risk_score === 'number' && ipQuery.risk.risk_score >= 0 && ipQuery.risk.risk_score <= 100 ? ipQuery.risk.risk_score : -1;
  const proxyRisk = typeof pcEntry?.risk === 'number' && pcEntry.risk >= 0 && pcEntry.risk <= 100 ? pcEntry.risk : -1;
  const aggregateCount = publicReputation.status === 'listed' ? publicReputation.count || 1 : 0;
  // 当天不在名单里、但近 30 天曾被 ≥2 个名单收录：比当天命中低一档，≥5 个名单按中度，其余按轻度
  const pastLists = aggregateCount === 0 && reputationHistory.status === 'listed' ? reputationHistory.maxLists || 2 : 0;
  // P2: 欺诈风险分与代理/Tor/机房重叠折减，防止已被判定 VPN/Tor/机房的地址在纯 DB 风险分上重复叠加扣分；
  // 硬威胁（DROP / FireHOL / IPsum / DNSBL / Shodan 失陷/扫描/CVE）永不折减。
  const riskOverlapK = Number((1 - 0.4 * Math.max(proxyEvidence.ratio, torEvidence.ratio, 0.5 * hostingEvidence.ratio)).toFixed(3));
  const effectiveQueryRisk = queryRisk >= 0 ? Math.round(queryRisk * riskOverlapK) : -1;
  const effectiveProxyRisk = proxyRisk >= 0 ? Math.round(proxyRisk * riskOverlapK) : -1;
  const effectiveAbuseScore = abuseScore >= 0 ? Math.round(abuseScore * riskOverlapK) : -1;
  const severeRisk = dropListed || hasCompromised || effectiveAbuseScore >= 75 || effectiveQueryRisk >= 90 || effectiveProxyRisk >= 90 || aggregateCount >= 5;
  const moderateRisk = rangeAbuse.length > 0 || hasScanner || effectiveAbuseScore >= 25 || ipapiIs?.is_abuser === true || effectiveQueryRisk >= 65 || effectiveProxyRisk >= 75 || aggregateCount >= 3 || pastLists >= 5;
  const mildRisk = vulnsCount > 0 || dnsblListed.length > 0 || aggregateCount > 0 || pastLists > 0;
  const severityLevel: 'none' | 'mild' | 'moderate' | 'severe' = severeRisk ? 'severe' : moderateRisk ? 'moderate' : mildRisk ? 'mild' : 'none';
  const threatFound = severityLevel !== 'none';
  const publicKnown = publicReputation.status === 'listed' || publicReputation.status === 'not_listed';
  const abuseKnown = Boolean(abuseData || (ipapiIs && typeof ipapiIs.is_abuser === 'boolean'));
  const riskScoreKnown = queryRisk >= 0 || proxyRisk >= 0;
  // 免费来源齐全即视为信誉证据齐全：IPv4 需 IPsum、四个 DNSBL、Shodan 都有答复，外加至少一个风险分；
  // IPv6 没有这类公开名单，只能做到「有限」。AbuseIPDB / ipapi.is 只在配置了密钥时作为补充，不是必需项。
  const freeReputationKnown = parsed.version === 4 && publicKnown && dnsblComplete && Boolean(shodan) && riskScoreKnown;
  const reputationCoverage: ReputationCoverage = freeReputationKnown || (publicKnown && abuseKnown) ? 'complete'
    : publicKnown || abuseKnown || riskScoreKnown || dnsblAnswered > 0 ? 'limited' : 'unavailable';
  const checkedAt = new Date().toISOString();
  const reputationChecks: ReputationCheck[] = [
    publicReputation,
    ...(parsed.version === 4 && reputationHistory.status !== 'unavailable' ? [reputationHistory] : []),
    ...(parsed.version === 4 ? [
      { source: 'DNSBL ×4', checkedAt, status: dnsblListed.length ? 'listed' : dnsblComplete ? 'not_listed' : 'unavailable' } as ReputationCheck,
      { source: 'Shodan InternetDB', checkedAt, status: !shodan ? 'unavailable' : hasCompromised || hasScanner ? 'listed' : 'not_listed' } as ReputationCheck,
    ] : []),
    { source: 'proxycheck.io / ipquery.io risk', checkedAt, status: !riskScoreKnown ? 'unavailable' : Math.max(effectiveQueryRisk, effectiveProxyRisk) >= 65 ? 'listed' : 'not_listed' },
    ...(parsed.version === 4 ? rangeChecks : []),
    ...(keys.abuseIpdbKey ? [{ source: 'AbuseIPDB', checkedAt, status: !abuseData ? 'unavailable' : effectiveAbuseScore >= 25 ? 'listed' : 'not_listed' } as ReputationCheck] : []),
    ...(keys.ipapiIsKey ? [{ source: 'ipapi.is', checkedAt, status: !ipapiIs || typeof ipapiIs.is_abuser !== 'boolean' ? 'unavailable' : ipapiIs.is_abuser ? 'listed' : 'not_listed' } as ReputationCheck] : []),
  ];
  const hasThreat = threatFound ? true : reputationCoverage === 'complete' && Boolean(shodan) && dnsblComplete ? false : null;

  const threatLabel = dnsblListed.length
    ? `命中黑名单 (${dnsblListed.join(', ')})`
    : dropListed ? 'Spamhaus DROP 网段'
    : rangeAbuse.length > 0 ? 'FireHOL 攻击来源网段'
    : aggregateCount > 0 ? '公开信誉名单命中'
      : pastLists > 0 ? `近 30 天曾被 ${pastLists} 个名单收录`
      : effectiveAbuseScore >= 25 ? `滥用举报 (${abuseScore}%)`
        : hasScanner ? '扫描活动记录'
          : hasCompromised || moderateRisk || severeRisk ? '存在风险记录'
            : vulnsCount > 0 ? `${vulnsCount} 个历史 CVE`
              : hasThreat === false ? '已查来源未见威胁' : '威胁数据不完整';

  // 分值都在 score-rules.ts；每一项连同它依据的原始数据记进 factors，页面上可以逐项展开核对
  const flag = (v: unknown) => (typeof v === 'boolean' ? String(v) : '');
  const ev = (source: string, field: string, value: unknown): FactorEvidence[] => {
    const text = value === null || value === undefined ? '' : String(value).trim();
    return text ? [{ source, field, value: text.slice(0, 160) }] : [];
  };
  const shodanEmpty = shodan?.noRecord ? ev('Shodan InternetDB', 'HTTP 404', 'No information available') : null;
  const shodanTags = shodanEmpty || (shodan ? ev('Shodan InternetDB', 'tags', tags.join(', ') || '[]') : []);

  // 机房扣分按赞成票占比在 40%–100% 之间缩放；没有任何来源投票（只凭 ASN 名称判定）时按全额
  const hostingWeight = hostingVotes.length ? 0.4 + 0.6 * hostingShare : 1;
  const minorityHosting = networkKnown && usage !== 'hosting' && usage !== 'cdn' && hostingYes > 0;
  const asnConflictPenalty = asnConflict?.severity === 'bad' ? SCORE_DELTAS.asnConflict : 0;
  const rawMinorityDelta = minorityHosting ? SCORE_DELTAS.hostingMinority : 0;
  // 高可信 ASN 减免只作用于「少数来源标机房」与「单一非直测 DB 代理软标记」
  const minorityDelta = rawMinorityDelta && asnTrust.relief > 0
    ? Math.round(rawMinorityDelta * (1 - asnTrust.relief))
    : rawMinorityDelta;
  const networkDelta = !networkKnown ? 0
    : usage === 'hosting' ? Math.round(SCORE_DELTAS.hosting * hostingWeight) + asnConflictPenalty
      : minorityHosting ? minorityDelta + (usage === 'business' ? SCORE_DELTAS.business + (leasedRange ? SCORE_DELTAS.leased : 0) : 0) + asnConflictPenalty
      : usage === 'cdn' ? SCORE_DELTAS.cdn + asnConflictPenalty
        : usage === 'business' ? SCORE_DELTAS.business + (leasedRange ? SCORE_DELTAS.leased : 0) + asnConflictPenalty
          : usage === 'mobile' ? SCORE_DELTAS.mobile + asnConflictPenalty : asnConflictPenalty;
  const nativeDelta = isNative === false && usage !== 'cdn' ? SCORE_DELTAS.nonNative : 0;
  const isDirectProxyHit = torFlag || rangeVpn.length > 0 || tags.includes('vpn') || tags.includes('tor') || (proxyPorts.length > 0 && usage !== 'cdn') || Boolean(profile && profile.riskModifier <= -60);
  const rawProxyDelta = isProxy ? (proxyCertain ? SCORE_DELTAS.proxy : SCORE_DELTAS.proxySingle) : 0;
  const proxyDelta = rawProxyDelta && !proxyCertain && !isDirectProxyHit && asnTrust.relief > 0
    ? Math.round(rawProxyDelta * (1 - asnTrust.relief))
    : rawProxyDelta;
  const reputationDelta = severeRisk ? SCORE_DELTAS.reputationSevere : moderateRisk ? SCORE_DELTAS.reputationModerate : mildRisk ? SCORE_DELTAS.reputation : 0;
  const portsDelta = openPorts.length > MANY_PORTS_THRESHOLD ? SCORE_DELTAS.manyPorts : 0;

  const networkBadge: ScoreFactor['badge'] = asnConflict?.severity === 'bad'
    ? 'conflict'
    : typeMix?.split || minorityHosting
      ? 'uncertain'
      : undefined;
  const proxyBadge: ScoreFactor['badge'] = isProxy && !proxyCertain ? 'uncertain' : undefined;

  const factors: ScoreFactor[] = [
    {
      key: 'network',
      label: '网络类型',
      status: asnConflict?.severity === 'bad'
        ? `${ipTypeLabel}（自报与实测冲突）`
        : profileContradiction
          ? '商业网络（IP 级归属与 ASN 画像冲突）'
          : leasedRange && usage === 'business'
            ? '商业网络（租用地址段）'
            : minorityHosting
              ? `${ipTypeLabel}（少数来源标记机房）`
              : ipTypeLabel,
      delta: networkDelta,
      tone: !networkKnown ? 'muted' : usage === 'hosting' || asnConflict?.severity === 'bad' ? 'leak' : usage === 'cdn' || usage === 'business' || minorityHosting ? 'warn' : 'ok',
      ...(networkBadge ? { badge: networkBadge } : {}),
      evidence: [
        ...ev('Cloudflare', 'request.cf.asn', cf?.asn),
        ...ev('ipapi.is', 'asn', ipapiIs?.asn?.asn),
        ...ev('ipapi.is', 'company.name', ipapiIs?.company?.name),
        ...((ipapiCompanyType || ipapiAsnType) ? ev('ipapi.is', 'company.type / asn.type', `${ipapiCompanyType || '—'} / ${ipapiAsnType || '—'}`) : []),
        ...ev('ipapi.is', 'is_datacenter', flag(ipapiIs?.is_datacenter)),
        ...ev('ipquery.io', 'risk.is_datacenter', flag(ipQuery?.risk?.is_datacenter)),
        ...ev('proxycheck.io', 'type', pcEntry?.type),
        ...(peeringDb ? ev('PeeringDB', 'info_type', `${peeringDb.infoType} (${peeringDb.name})`) : []),
        ...(hostingVotes.length ? ev('JudgeIP', 'hosting votes', `${hostingYes} / ${hostingVotes.length}`) : []),
        ...(hostingVotes.length ? ev('JudgeIP', 'hosting evidence', `E=${hostingEvidence.ratio.toFixed(2)}`) : []),
        ...(asnConflict ? ev('JudgeIP', 'ASN conflict', asnConflict.summary) : []),
        ...(asnTrust.relief > 0 && minorityDelta !== rawMinorityDelta ? ev('JudgeIP', 'ASN trust relief', `-${Math.round(asnTrust.relief * 100)}% (${asnTrust.basis})`) : []),
        ...(profile ? ev('JudgeIP ASN 表', `AS${profile.asn}`, `${profile.type} · ${profile.name}`) : []),
        ...(profileContradiction ? ev('JudgeIP', '画像矛盾', `ASN 画像为${classified === 'mobile' ? '移动网络' : '住宅宽带'}，但 IP 级归属为 commercial business（proxycheck type=business），IP 级证据优先`) : []),
        ...(leasedRange ? ev('RDAP', 'registrant / ASN holder', `${registrant?.name} ≠ ${asnHolder?.name}${youngAsn ? ` · ASN registered ${asnHolder?.registeredAt}` : ' · not in PeeringDB'}`) : []),
      ],
    },
    {
      key: 'native',
      label: '原生 IP',
      status: isNative === null ? '查询未完成' : usage === 'cdn' ? 'CDN 不计此项' : isNative ? '注册地与定位一致'
        : registrantAbroad && rirCountry === countryCode ? `登记机构在 ${registrant?.country}，与定位不一致` : '注册地与定位不一致',
      delta: nativeDelta,
      tone: isNative === null || usage === 'cdn' ? 'muted' : isNative ? 'ok' : 'warn',
      evidence: [
        ...(ipOrigin ? ev('JudgeIP', 'RIR / GeoIP', ipOrigin.rirCountry + ' / ' + ipOrigin.geoCountry + ' · ' + ipOrigin.status) : []),
        ...routing.whoisLines,
        ...ev('Cloudflare', 'request.cf.country', cf?.country),
        ...ev('ipapi.is', 'location.country_code', ipapiIs?.location?.country_code),
        ...ev('ipquery.io', 'location.country_code', ipQuery?.location?.country_code),
        ...(geoConsensus && geoConsensus.familiesTotal >= 2 ? ev('JudgeIP', 'geo families', `${geoConsensus.familyVotes.map((v) => `${v.family}:${v.country}`).join(', ')} (${geoConsensus.familiesAgreed}/${geoConsensus.familiesTotal})`) : []),
        ...(asnHolder && asn ? ev('RDAP', `AS${asn} registrant`, `${asnHolder.name}${asnHolder.country ? ` (${asnHolder.country})` : ''}${asnHolder.registeredAt ? ` · registered ${asnHolder.registeredAt}` : ''}`) : []),
      ],
    },
    {
      key: 'proxy',
      label: '代理 / VPN / Tor',
      status: proxyLabel,
      delta: proxyDelta,
      tone: isProxy === null ? 'muted' : isProxy ? 'leak' : 'ok',
      ...(proxyBadge ? { badge: proxyBadge } : {}),
      evidence: [
        ...(ipapiIs && (typeof ipapiIs.is_vpn === 'boolean' || typeof ipapiIs.is_proxy === 'boolean' || typeof ipapiIs.is_tor === 'boolean')
          ? ev('ipapi.is', 'is_vpn / is_proxy / is_tor', `${Boolean(ipapiIs.is_vpn)} / ${Boolean(ipapiIs.is_proxy)} / ${Boolean(ipapiIs.is_tor)}`)
          : []),
        ...ev('ipquery.io', 'risk.is_vpn / is_proxy', ipQuery?.risk ? `${Boolean(ipQuery.risk.is_vpn)} / ${Boolean(ipQuery.risk.is_proxy)}` : ''),
        ...ev('proxycheck.io', 'proxy / type', pcEntry ? `${pcEntry.proxy || 'no'}${pcEntry.type ? ` (${pcEntry.type})` : ''}` : ''),
        ...(deviceSharing ? ev('proxycheck.io', 'device_estimate', `${deviceSharing.label} (${deviceSharing.note})`) : []),
        ...(typeof ip2l?.is_proxy === 'boolean' ? ev('IP2Location.io', 'is_proxy', String(ip2l.is_proxy)) : []),
        ...shodanTags,
        ...(shodan && !shodanEmpty ? ev('Shodan InternetDB', '代理特征端口', proxyPorts.join(', ') || '[]') : []),
        ...(profile && profile.riskModifier <= -60 ? ev('JudgeIP ASN 表', `AS${profile.asn}`, profile.note) : []),
        ...rangeVpn.flatMap((c) => ev(c.source, 'range', c.range)),
        ...(asnTrust.relief > 0 && proxyDelta !== rawProxyDelta ? ev('JudgeIP', 'ASN trust relief', `-${Math.round(asnTrust.relief * 100)}% (${asnTrust.basis})`) : []),
      ],
    },
    {
      key: 'reputation',
      label: '黑名单与威胁记录',
      status: threatLabel,
      delta: reputationDelta,
      tone: hasThreat === null && !threatFound ? 'muted' : threatFound ? 'leak' : 'ok',
      evidence: [
        ...dnsblChecks.flatMap((c) => (c.query ? ev(c.name, c.query, c.answer || '无响应') : [])),
        ...ev('IPsum', 'status / aggregate count', `${publicReputation.status} / ${aggregateCount}`),
        ...(subnetCidr && subnetNeighbors !== null ? ev('IPsum', `${subnetCidr} neighbors`, `${subnetNeighbors} listed in /24`) : []),
        ...ev('IPsum', 'updatedAt', publicReputation.updatedAt),
        ...rangeAbuse.flatMap((c) => ev(c.source, 'range', c.range)),
        ...(reputationHistory.status === 'listed'
          ? ev('IPsum 30-day history', 'last_seen / max_lists', `${reputationHistory.lastSeen} / ${reputationHistory.maxLists}`)
          : []),
        ...(typeof pcEntry?.risk === 'number' ? ev('proxycheck.io', 'risk', `${pcEntry.risk} / 100${riskOverlapK < 1 ? ` (×${riskOverlapK} → ${effectiveProxyRisk})` : ''}`) : []),
        ...(typeof ipQuery?.risk?.risk_score === 'number' ? ev('ipquery.io', 'risk_score', `${ipQuery.risk.risk_score} / 100${riskOverlapK < 1 ? ` (×${riskOverlapK} → ${effectiveQueryRisk})` : ''}`) : []),
        ...(abuseData ? ev('AbuseIPDB', 'abuseConfidenceScore', `${abuseData.abuseConfidenceScore}% (${abuseData.totalReports || 0} reports)${riskOverlapK < 1 ? ` (×${riskOverlapK} → ${effectiveAbuseScore}%)` : ''}`) : []),
        ...(ipapiIs?.company?.abuser_score ? ev('ipapi.is', 'abuser_score', ipapiIs.company.abuser_score) : []),
        ...shodanTags,
        ...(shodan && !shodanEmpty ? ev('Shodan InternetDB', 'vulns', (shodan.vulns || []).slice(0, 8).join(', ') || '[]') : []),
      ],
    },
    {
      key: 'ports',
      label: '开放端口数量',
      status: parsed.version === 6 ? '仅支持 IPv4' : !shodan ? '查询未完成' : `${openPorts.length} 个开放端口`,
      delta: portsDelta,
      tone: !shodan ? 'muted' : portsDelta ? 'warn' : 'ok',
      evidence: shodanEmpty || (shodan ? ev('Shodan InternetDB', 'ports', openPorts.join(', ') || '[]') : []),
    },
  ];

  const preliminaryScore = SCORE_BASE + factors.reduce((sum, f) => sum + f.delta, 0);
  const hasBasicEvidence = networkKnown && Boolean(countryCode) && isProxy !== null;
  const baseChecksComplete = parsed.version === 4 && isNative !== null && Boolean(shodan) && dnsblComplete;
  // 非住宅网络（商业/企业专线）的总分保守上限：这类网络是平台风控的重点审查对象，
  // 而免费威胁源对它们的覆盖天然有限——查不到威胁不等于平台也查不到。因此即使威胁
  // 证据干净，也不给「优」，封顶在「良好」上沿。机房/数据中心已有 -40 重扣与风险上限，
  // 不在此列；住宅宽带与移动网络不受影响。
  const usageCap = usage === 'business' ? NON_RESIDENTIAL_CAP : 99;
  const coverageCap = Math.min(COVERAGE_CAPS[reputationCoverage], baseChecksComplete ? 99 : 79, usageCap);
  const coverageDelta = hasBasicEvidence ? Math.min(0, coverageCap - preliminaryScore) : 0;
  // 只有当商业网络上限是三个 cap 中最严格的那个、且确实把分数压下来时，才算它在起作用
  const nonResidentialCapped = usage === 'business' && coverageCap === NON_RESIDENTIAL_CAP && coverageDelta < 0
    && NON_RESIDENTIAL_CAP <= COVERAGE_CAPS[reputationCoverage] && NON_RESIDENTIAL_CAP <= (baseChecksComplete ? 99 : 79);
  factors.push({
    key: 'coverage', label: '信誉证据覆盖',
    status: nonResidentialCapped
      ? '非住宅网络，覆盖有限保守计分'
      : reputationCoverage === 'complete' ? !baseChecksComplete ? '基础检查不完整' : '已查信誉来源齐备' : reputationCoverage === 'limited' ? '信誉覆盖有限' : '关键信誉数据缺失',
    delta: coverageDelta, tone: nonResidentialCapped ? 'warn' : reputationCoverage === 'complete' ? 'ok' : 'muted',
    evidence: reputationChecks.flatMap((check) => [
      { source: check.source, field: 'status', value: check.status === 'listed' ? '风险命中' : check.status === 'not_listed' ? '未列入（仅该源）' : check.status === 'not_configured' ? '未配置' : '未获取' },
      { source: check.source, field: 'checkedAt', value: check.checkedAt },
      ...(check.updatedAt ? [{ source: check.source, field: 'updatedAt', value: check.updatedAt }] : []),
      ...(check.url ? [{ source: check.source, field: 'url', value: check.url }] : []),
    ]),
  });
  const safetyCap = REPUTATION_CAPS[severityLevel];
  factors.push({
    key: 'safety', label: '风险安全上限',
    status: severeRisk ? '重度风险上限 29' : moderateRisk ? '中度风险上限 49' : '未触发风险上限',
    delta: Math.min(0, safetyCap - preliminaryScore - coverageDelta), tone: severeRisk || moderateRisk ? 'leak' : 'muted',
    evidence: threatFound ? [{ source: 'JudgeIP', field: 'severity', value: severityLevel }] : [],
  });
  const rawScore = SCORE_BASE + factors.reduce((sum, f) => sum + f.delta, 0);
  const computedScore = clampScore(rawScore);
  if (computedScore !== rawScore) {
    factors.push({ key: 'clamp', label: '分数上下限', status: '限制在 5–99 之间', delta: computedScore - rawScore, tone: 'muted', evidence: [] });
  }

  // Coverage measures available evidence, not statistical prediction accuracy.
  const ipapiRiskKnown = Boolean(ipapiIs && typeof ipapiIs.is_abuser === 'boolean');
  const fullIpv4Evidence = parsed.version === 4 && networkKnown && Boolean(countryCode) && isNative !== null
    && isProxy !== null && Boolean(shodan) && dnsblComplete;
  const mediumEvidence = networkKnown && Boolean(countryCode) && isProxy !== null && (
    parsed.version === 6
      ? isNative !== null || Boolean(ipQuery || pcEntry || ipapiRiskKnown)
      : (dnsblAnswered >= 2 && Boolean(shodan || ipQuery || pcEntry)) || (dnsblComplete && !shodan && Boolean(ipQuery || pcEntry))
  );
  const lowEvidence = networkKnown && Boolean(countryCode) && isProxy !== null && Boolean(ipQuery || pcEntry || ipapiRiskKnown);

  const scoreConfidence: ScoreConfidence = fullIpv4Evidence && reputationCoverage === 'complete'
    ? 'high'
    : (mediumEvidence || fullIpv4Evidence) && reputationCoverage !== 'unavailable'
      ? 'medium'
      : lowEvidence || mediumEvidence || fullIpv4Evidence
        ? 'low'
        : 'none';

  const score = scoreConfidence !== 'none' ? computedScore : null;
  const scoreTone = score === null ? 'muted' : score >= 78 ? 'good' : score >= 50 ? 'warn' : 'bad';
  const grade = score === null ? '—' : scoreToCleanGrade(score);
  const lookupStatus = fullIpv4Evidence && reputationCoverage === 'complete'
    ? 'complete'
    : score !== null || networkKnown || countryCode || routing.bgpPrefix || shodan || dnsblComplete
      ? 'partial'
      : 'unavailable';

  const rpkiStatus = routing.rpkiStatus || 'unknown';
  const rpkiLabel = rpkiStatus === 'valid' ? 'RPKI 有效 (Valid)' : rpkiStatus === 'invalid' ? 'RPKI 异常 (Invalid)' : rpkiStatus === 'not_found' ? '未签发 ROA' : 'RPKI 状态未知';

  const scenes = score !== null
    ? buildSceneFitMatrix({
        usage,
          isTor: torFlag,
        isVpn,
        isProxy,
        isNative,
        reputationSeverity: severityLevel,
        reputationComplete: reputationCoverage === 'complete',
        countryCode,
        asnConflict,
        subnetNeighbors,
      })
    : [];

  const riskChecks: RiskCheckItem[] = [
    {
      label: '代理 / VPN 隧道',
      status: isProxy === null ? '查询未完成' : isVpn ? '命中 VPN' : isProxy ? '疑似代理' : '未发现',
      tone: isProxy === null ? 'muted' : isProxy ? 'leak' : 'ok',
      ...(proxyDelta < 0 && !torFlag ? { penalty: proxyDelta } : {}),
      ...(isProxy && !proxyCertain ? { badge: 'uncertain' as const } : {}),
    },
    {
      label: 'Tor 匿名节点',
      status: torFlag ? 'Tor 出口' : !securityKnown ? '查询未完成' : '未发现',
      tone: torFlag ? 'leak' : !securityKnown ? 'muted' : 'ok',
      ...(torFlag && proxyDelta < 0 ? { penalty: proxyDelta } : {}),
    },
    {
      label: '代理特征端口',
      status: parsed.version === 6 ? '仅支持 IPv4' : !shodan ? '查询未完成' : proxyPorts.length > 0 ? `暴露 (${proxyPorts.join(', ')})` : '无暴露',
      tone: parsed.version === 6 || !shodan ? 'muted' : proxyPorts.length > 0 ? 'leak' : 'ok',
      ...(proxyPorts.length > 0 && usage !== 'cdn' && proxyDelta < 0 ? { penalty: proxyDelta } : {}),
    },
    {
      label: 'DNSBL 邮件/垃圾黑名单',
      status:
        parsed.version === 6
          ? '仅支持 IPv4'
          : dnsblListed.length > 0
            ? `命中 ${dnsblListed.length}/${DNSBL_ZONES.length} (${dnsblListed.join(', ')})`
            : !dnsblComplete ? '查询未完成' : `0/${DNSBL_ZONES.length} 全部通过`,
      tone: dnsblListed.length > 0 ? 'leak' : parsed.version === 6 || !dnsblComplete ? 'muted' : 'ok',
      ...(dnsblListed.length > 0 && reputationDelta < 0 ? { penalty: reputationDelta } : {}),
    },
    {
      label: '扫描器与自动化标记',
      status: parsed.version === 6 ? '仅支持 IPv4' : !shodan ? '查询未完成' : hasScanner ? '存在扫描行为' : '无记录',
      tone: parsed.version === 6 || !shodan ? 'muted' : hasScanner ? 'warn' : 'ok',
      ...(hasScanner && reputationDelta < 0 ? { penalty: reputationDelta } : {}),
    },
    {
      label: '失陷主机 / 漏洞暴露',
      status: parsed.version === 6 ? '仅支持 IPv4' : !shodan ? '查询未完成' : hasCompromised ? '失陷标记' : vulnsCount > 0 ? `${vulnsCount} 个历史 CVE` : '正常',
      tone: parsed.version === 6 || !shodan ? 'muted' : hasCompromised ? 'leak' : vulnsCount > 0 ? 'warn' : 'ok',
      ...((hasCompromised || vulnsCount > 0) && reputationDelta < 0 ? { penalty: reputationDelta } : {}),
    },
  ];

  const sourceDetails: LookupSourceEvent[] = STREAM_SOURCES.map((src) => sourceDetailsMap.get(src.id) || {
    id: src.id,
    label: src.label,
    status: 'skip',
    ms: 0,
  });

  const result: HomeIpLookupResult = {
    ip: parsed.normalized,
    version: parsed.version,
    isBogon: false,
    ipTypeLabel,
    ipTypeTone,
    usageType: networkKnown ? usage : 'unknown',
    isDualIsp,
    ispClass: classifyIsp(ipapiAsnType, ipapiCompanyType, isDatacenter),
    asnConflict,
    asnTrust: asnTrust.relief > 0 ? asnTrust : null,
    typeMix,
    deviceSharing,
    subnetNeighbors,
    subnetCidr,
    subnetMap,
    reputationHistorySummary,
    geoConsensus,
    sourceDetails,
    isp,
    org,
    asn,
    asnCode: asn ? `AS${asn}` : '—',
    domain: domain || '—',
    rirName,
    rirCountry,
    ipOrigin,
    registrantCountry: registrant?.country || undefined,
    isNative,
    isDatacenter,
    hasThreat,
    threatLabel,
    isProxy,
    proxyLabel,
    isTor: securityKnown ? torFlag : null,
    reputationSeverity: reputationCoverage === 'unavailable' ? 'unknown' : severityLevel,
    score,
    grade,
    scoreTone,
    scoreConfidence,
    reputationCoverage,
    reputationChecks,
    scoringVersion: '2026-12-02',
    lookupStatus,
    portsKnown: Boolean(shodan),
    scoreBase: SCORE_BASE,
    factors,
    bgpPrefix: routing.bgpPrefix || '—',
    rpkiStatus,
    rpkiLabel,
    ptrRecord,
    ptrStatus,
    openPorts,
    proxyPorts,
    vulnsCount,
    dnsblListed,
    dnsblTotal: DNSBL_ZONES.length,
    dnsblChecks,
    abuseEmail: routing.abuseEmail || '—',
    scenes,
    riskChecks,
    ...EMPTY_RANKINGS,
    countryCode,
    countryZh,
    flagEmoji,
    region,
    city,
    regionEn,
    cityEn,
    postalCode,
    asnTraffic,
    latitude: latitude !== null && !Number.isNaN(latitude) ? Number(latitude.toFixed(3)) : null,
    longitude: longitude !== null && !Number.isNaN(longitude) ? Number(longitude.toFixed(3)) : null,
    timezone,
    localTimeHm: formatLocalTime(timezone),
    continentZh: CONTINENT_ZH[continentCode] || '未知',
  };

  result.serviceEstimates = assessServices(result);

  if (memCache.size > CACHE_MAX_ENTRIES) {
    const first = memCache.keys().next().value;
    if (first) memCache.delete(first);
  }
  const cacheTtlMs = score !== null ? CACHE_COMPLETE_MINUTES * 60 * 1000 : CACHE_PARTIAL_SECONDS * 1000;
  memCache.set(cacheKey, { exp: Date.now() + cacheTtlMs, data: result });

  /* 数据源开放观测：应答状态、GeoIP 家族分歧、类型投票分歧与风险标记聚合成按天计数。
     只写计数器不落 IP，失败静默。详见 /data/sources 与 src/lib/source-stats.ts。 */
  const finalHosting = usage === 'hosting' || usage === 'cdn';
  const sourceObs: SourceObservation = {
    statuses: sourceDetails.map((s) => ({ id: s.id, status: s.status })),
    geoFamilies: (geoConsensus?.familyVotes || []).map((v) => ({
      family: v.family,
      divergent: Boolean(countryCode) && v.country !== countryCode,
    })),
    typeVotes: dbHostingVotes
      .filter((v): v is { source: string; vote: boolean; weight: number } => typeof v.vote === 'boolean')
      .map((v) => ({ source: v.source, divergent: networkKnown ? v.vote !== finalHosting : false })),
    signals: [
      { source: 'ipapi_is', answered: Boolean(ipapiIs && typeof ipapiIs.is_proxy === 'boolean'), proxy: Boolean(ipapiIs?.is_proxy), vpn: Boolean(ipapiIs?.is_vpn), datacenter: Boolean(ipapiIs?.is_datacenter), threat: ipapiIs?.is_abuser === true, tor: Boolean(ipapiIs?.is_tor) },
      { source: 'ipquery', answered: Boolean(ipQuery?.risk && typeof ipQuery.risk.is_proxy === 'boolean'), proxy: Boolean(ipQuery?.risk?.is_proxy), vpn: Boolean(ipQuery?.risk?.is_vpn), datacenter: Boolean(ipQuery?.risk?.is_datacenter), tor: Boolean(ipQuery?.risk?.is_tor) },
      { source: 'proxycheck', answered: Boolean(pcEntry && (pcEntry.proxy === 'yes' || pcEntry.proxy === 'no')), proxy: pcEntry?.proxy === 'yes', vpn: pcTypeLow === 'vpn', datacenter: pcTypeLow === 'hosting', tor: pcTypeLow === 'tor' },
      { source: 'ip2location', answered: typeof ip2l?.is_proxy === 'boolean', proxy: ip2l?.is_proxy === true },
      { source: 'ipsum', answered: publicReputation.status === 'listed' || publicReputation.status === 'not_listed', threat: publicReputation.status === 'listed' },
      { source: 'dnsbl', answered: dnsblAnswered > 0, threat: dnsblListed.length > 0 },
      { source: 'shodan', answered: Boolean(shodan), threat: hasScanner || hasCompromised || vulnsCount > 0, proxy: tags.includes('vpn') || tags.includes('tor'), tor: tags.includes('tor') },
      { source: 'ranges', answered: rangeChecks.length > 0, vpn: rangeVpn.length > 0, threat: rangeAbuse.length > 0 },
      ...(keys.abuseIpdbKey ? [{ source: 'abuseipdb', answered: Boolean(abuseData), threat: effectiveAbuseScore >= 25, tor: Boolean(abuseData?.isTor) }] : []),
    ],
  };

  const [rankings, asnShield] = await Promise.all([
    lookupWithSample(result, true),
    getAsnShieldStats(result.asn),
    recordLookupStat(result),
    recordSourceStats(result, sourceObs),
  ]);
  const finalResult = { ...result, ...rankings, asnShield };
  if (finalResult.lookupStatus === 'complete' && !isSelf) await writeResultCache(cacheKey, finalResult);
  return finalResult;
}
