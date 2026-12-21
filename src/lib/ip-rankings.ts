import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import { parseIp } from './ip-utils';

export interface IpRankings {
  asnSample?: { count: number; average: number | null } | null;
  siteRanking: { rank: number; total: number } | null;
  percentileRanking: number | null;
  asRanking: { rank: number; total: number } | null;
}

interface RankedLookup {
  ip: string;
  asn: number | null;
  score: number | null;
  scoringVersion: string;
  isBogon: boolean;
  lookupStatus: string;
  countryCode?: string;
  usageType?: string;
  isNative?: boolean | null;
}

export interface RankingSignalRow {
  asn: number | null;
  score: number;
  countryCode: string | null;
  usageType: string | null;
  isNative: number | null;
  updatedAt: number;
}

interface RankingCounts {
  scope: number;
  total: number;
  higher: number;
  lower: number;
  points: number;
}

export const EMPTY_RANKINGS: IpRankings = { siteRanking: null, percentileRanking: null, asRanking: null };
export const RANKING_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
// 样本太少时排名没有参考意义：样本仍在记录，但全站有效样本超过该数量前不返回任何排名。
export const RANKING_MIN_SAMPLE_TOTAL = 100;

function normalizedSignal(info: RankedLookup) {
  const countryCode = typeof info.countryCode === 'string' && /^[A-Za-z]{2}$/.test(info.countryCode)
    ? info.countryCode.toUpperCase()
    : null;
  const usageType = typeof info.usageType === 'string' && /^[a-z]+$/.test(info.usageType)
    ? info.usageType
    : null;
  const isNative = info.isNative === true ? 1 : info.isNative === false ? 0 : null;
  return { countryCode, usageType, isNative };
}

async function writeRankingSignal(database: D1Database, hash: string, info: RankedLookup, now: number) {
  try {
    const { countryCode, usageType, isNative } = normalizedSignal(info);
    await database.prepare('DELETE FROM ranked_ip_signals WHERE updated_at <= ?').bind(now - RANKING_WINDOW_MS).run();
    await database.prepare(`INSERT INTO ranked_ip_signals (ip_hash, country_code, usage_type, is_native, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (ip_hash) DO UPDATE SET country_code = excluded.country_code,
        usage_type = excluded.usage_type, is_native = excluded.is_native, updated_at = excluded.updated_at
      WHERE excluded.updated_at >= ranked_ip_signals.updated_at`)
      .bind(hash, countryCode, usageType, isNative, now)
      .run();
  } catch {
    // Older databases may not have migration 0007 yet. Ranking must remain available.
  }
}

/** Read the rolling sample dimensions used by country pages. null means D1 is unavailable. */
export async function readRankingSignals(database?: D1Database | null, now = Date.now()): Promise<RankingSignalRow[] | null> {
  try {
    if (database === undefined) {
      const { env } = await import('cloudflare:workers');
      database = env.RANKINGS_DB;
    }
    if (!database) return null;
    const result = await database.prepare(`SELECT r.asn, r.score,
        s.country_code AS countryCode, s.usage_type AS usageType,
        s.is_native AS isNative, r.updated_at AS updatedAt
      FROM ranked_ips r
      LEFT JOIN ranked_ip_signals s ON s.ip_hash = r.ip_hash
      WHERE r.updated_at > ? AND r.score BETWEEN 0 AND 100`).bind(now - RANKING_WINDOW_MS).all<RankingSignalRow>();
    return result.results;
  } catch {
    return null;
  }
}

export function lookupWithSample(info: RankedLookup, record: boolean) {
  return lookupRankings(info, record, undefined, Date.now(), RANKING_MIN_SAMPLE_TOTAL, true);
}

export async function lookupRankings(
  info: RankedLookup,
  record: boolean,
  database?: D1Database | null,
  now = Date.now(),
  minTotal = RANKING_MIN_SAMPLE_TOTAL,
  includeSample = false,
): Promise<IpRankings> {
  const parsed = parseIp(info.ip);
  if (!parsed || parsed.isBogon || info.isBogon || info.score === null || !Number.isInteger(info.score)
    || info.score < 0 || info.score > 100 || !['complete', 'partial'].includes(info.lookupStatus)) return { ...EMPTY_RANKINGS };

  try {
    if (database === undefined) {
      const { env } = await import('cloudflare:workers');
      database = env.RANKINGS_DB;
    }
    if (!database) return { ...EMPTY_RANKINGS };
    // 密钥保存在私有数据库中，避免能枚举 IPv4 的无盐哈希；不保存原始 IP 或访客身份。
    const setting = await database.prepare("SELECT value FROM ranking_settings WHERE name = 'hash_key'").first<{ value: string }>();
    if (!setting?.value) return { ...EMPTY_RANKINGS };
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(setting.value), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(parsed.normalized));
    const hash = Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
    const asn = Number.isInteger(info.asn) && info.asn! > 0 ? info.asn : null;
    const statements: D1PreparedStatement[] = [database.prepare('DELETE FROM ranked_ips WHERE updated_at <= ?').bind(now - RANKING_WINDOW_MS)];
    if (record) {
      statements.push(database.prepare(`INSERT INTO ranked_ips (ip_hash, asn, score, scoring_version, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (ip_hash) DO UPDATE SET asn = excluded.asn, score = excluded.score,
          scoring_version = excluded.scoring_version, updated_at = excluded.updated_at
        WHERE excluded.updated_at >= ranked_ips.updated_at`).bind(hash, asn, info.score, info.scoringVersion, now));
    }
    statements.push(database.prepare(`SELECT scope, SUM(count) AS total, SUM(score * count) AS points,
        SUM(CASE WHEN score > ? THEN count ELSE 0 END) AS higher,
        SUM(CASE WHEN score < ? THEN count ELSE 0 END) AS lower
      FROM ranking_counts WHERE scope IN (0, ?) AND scoring_version = ?
        AND EXISTS (SELECT 1 FROM ranked_ips WHERE ip_hash = ? AND score = ? AND scoring_version = ? AND asn IS ?)
      GROUP BY scope`).bind(info.score, info.score, asn, info.scoringVersion, hash, info.score, info.scoringVersion, asn));
    // D1 batch 是一个事务；计数由触发器维护，查询只读最多两组 101 个分数桶，不扫描全库。
    const results = await database.batch<RankingCounts>(statements);
    if (record) await writeRankingSignal(database, hash, info, now);
    const counts = results[results.length - 1].results;
    const site = counts.find((row) => row.scope === 0);
    const network = counts.find((row) => row.scope === asn);
    const sample = includeSample ? { asnSample: network && network.total > 0 ? {
      count: network.total,
      average: network.total >= 3 ? Math.round(network.points * 10 / network.total) / 10 : null,
    } : null } : {};
    if (!site || site.total < 1 || site.total <= minTotal) return { ...EMPTY_RANKINGS, ...sample };
    return {
      ...sample,
      siteRanking: { rank: site.higher + 1, total: site.total },
      // 排除当前 IP；同分不算优于，样本只有一个时不显示百分比。
      percentileRanking: site.total > 1 ? Math.round(site.lower / (site.total - 1) * 1000) / 10 : null,
      asRanking: network ? { rank: network.higher + 1, total: network.total } : null,
    };
  } catch {
    // 数据库未绑定、迁移未应用或服务故障都不阻断原有检测，更不能返回虚构排名。
    return { ...EMPTY_RANKINGS };
  }
}
