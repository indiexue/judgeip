/**
 * ASN 真实过盾率聚合统计（Cloudflare Turnstile 实测样本）：
 * - 仅按 (UTC 日期, ASN) 聚合计数，不保存 IP、IP 哈希或任何访客身份；
 * - 滚动保留 30 天，读取单条 ASN 仅扫描该 ASN 的最多 30 行索引记录；
 * - 任何 D1 未绑定、表未迁移或网络异常一律静默降级，绝不阻断验证或查询主流程。
 */
import type { D1Database } from '@cloudflare/workers-types';

export type ShieldOutcome = 'silent_pass' | 'interactive_pass' | 'challenge_fail';

export interface AsnShieldSummary {
  asn: number;
  total: number;
  silentPass: number;
  interactivePass: number;
  challengeFail: number;
  /** 近 30 天无感秒过率（0–100，保留 1 位小数）；样本低于门槛时为 null */
  silentRate: number | null;
  /** 无感秒过的平均耗时（ms）；无有效耗时样本时为 null */
  avgMs: number | null;
  windowDays: number;
}

export const SHIELD_WINDOW_DAYS = 30;
/** 单 ASN 至少累积 3 次实测才对外展示百分比，避免 1 次偶然样本误导判断 */
export const SHIELD_MIN_SAMPLES = 3;

interface ShieldAggRow {
  silent_pass: number | null;
  interactive_pass: number | null;
  challenge_fail: number | null;
  total_ms: number | null;
  ms_samples: number | null;
}

export function normalizeAsn(value: unknown): number | null {
  const num = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN;
  if (!Number.isInteger(num) || num <= 0 || num > 4294967295) return null;
  return num;
}

export function extractRequestAsn(request: Request): number | null {
  const cf = (request as Request & { cf?: Record<string, unknown> }).cf;
  return normalizeAsn(cf?.asn);
}

async function resolveDatabase(database?: D1Database | null): Promise<D1Database | null | undefined> {
  if (database !== undefined) return database;
  try {
    const { env } = await import('cloudflare:workers');
    return (env as { RANKINGS_DB?: D1Database }).RANKINGS_DB;
  } catch {
    return null;
  }
}

export interface RecordShieldInput {
  asn: number | null | undefined;
  outcome: ShieldOutcome;
  elapsedMs?: number | null;
}

export async function recordAsnShieldOutcome(
  input: RecordShieldInput,
  database?: D1Database | null,
  now = Date.now(),
): Promise<boolean> {
  const asn = normalizeAsn(input.asn);
  if (!asn) return false;
  if (input.outcome !== 'silent_pass' && input.outcome !== 'interactive_pass' && input.outcome !== 'challenge_fail') {
    return false;
  }
  try {
    const db = await resolveDatabase(database);
    if (!db) return false;

    const day = new Date(now).toISOString().slice(0, 10);
    const cutoff = new Date(now - SHIELD_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const rawMs = typeof input.elapsedMs === 'number' && Number.isFinite(input.elapsedMs) ? Math.round(input.elapsedMs) : null;
    /* 仅统计无感通过的耗时均值，避免人工点击等待时间拉偏均值 */
    const validMs = input.outcome === 'silent_pass' && rawMs !== null && rawMs > 0 && rawMs <= 60000 ? rawMs : 0;
    const msSample = validMs > 0 ? 1 : 0;

    await db.batch([
      db.prepare('DELETE FROM asn_shield_daily WHERE day < ?').bind(cutoff),
      db.prepare(`INSERT INTO asn_shield_daily (day, asn, silent_pass, interactive_pass, challenge_fail, total_ms, ms_samples)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (day, asn) DO UPDATE SET
          silent_pass = silent_pass + excluded.silent_pass,
          interactive_pass = interactive_pass + excluded.interactive_pass,
          challenge_fail = challenge_fail + excluded.challenge_fail,
          total_ms = total_ms + excluded.total_ms,
          ms_samples = ms_samples + excluded.ms_samples`).bind(
        day,
        asn,
        input.outcome === 'silent_pass' ? 1 : 0,
        input.outcome === 'interactive_pass' ? 1 : 0,
        input.outcome === 'challenge_fail' ? 1 : 0,
        validMs,
        msSample,
      ),
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function getAsnShieldStats(
  asnInput: number | string | null | undefined,
  database?: D1Database | null,
  now = Date.now(),
  minSamples = SHIELD_MIN_SAMPLES,
): Promise<AsnShieldSummary | null> {
  const asn = normalizeAsn(asnInput);
  if (!asn) return null;
  try {
    const db = await resolveDatabase(database);
    if (!db) return null;
    const cutoff = new Date(now - SHIELD_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const row = await db.prepare(`SELECT
        SUM(silent_pass) AS silent_pass,
        SUM(interactive_pass) AS interactive_pass,
        SUM(challenge_fail) AS challenge_fail,
        SUM(total_ms) AS total_ms,
        SUM(ms_samples) AS ms_samples
      FROM asn_shield_daily
      WHERE asn = ? AND day >= ?`).bind(asn, cutoff).first<ShieldAggRow>();

    if (!row) return null;
    const silentPass = Number(row.silent_pass || 0);
    const interactivePass = Number(row.interactive_pass || 0);
    const challengeFail = Number(row.challenge_fail || 0);
    const total = silentPass + interactivePass + challengeFail;
    if (total <= 0) return null;

    const totalMs = Number(row.total_ms || 0);
    const msSamples = Number(row.ms_samples || 0);
    return {
      asn,
      total,
      silentPass,
      interactivePass,
      challengeFail,
      silentRate: total >= minSamples ? Math.round((silentPass / total) * 1000) / 10 : null,
      avgMs: msSamples > 0 ? Math.round(totalMs / msSamples) : null,
      windowDays: SHIELD_WINDOW_DAYS,
    };
  } catch {
    return null;
  }
}
