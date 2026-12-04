/**
 * 数据源开放观测：把每次完整/部分查询里各上游的应答与分歧情况聚合成按天计数，
 * 供 /data/sources 页面与 /api/source-stats JSON 下载公开。
 *
 * 隐私模型与排名一致：只写按 (天, 源) 的 +1 计数器，不落 IP、哈希或访客信息，
 * 无法从计数反推任何单次查询。存储失败一律静默，绝不阻断检测主流程。
 */
import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';

const WINDOW_DAYS = 30;

export interface SourceObservation {
  /** 各数据源的应答状态，键为 STREAM_SOURCES 的 id */
  statuses: Array<{ id: string; status: 'ok' | 'skip' | 'fail' }>;
  /** GeoIP 家族投票：与最终国家不一致的家族 id 列表 */
  geoFamilies: Array<{ family: string; divergent: boolean }>;
  /** 参与网络类型投票的来源及其判定是否与最终类型一致（没有投票的来源不出现） */
  typeVotes?: Array<{ source: string; divergent: boolean }>;
  /** 风险/安全类来源的标记命中情况；answered=false 表示该源本次没有给出结论 */
  signals?: Array<{
    source: string;
    answered: boolean;
    proxy?: boolean;
    vpn?: boolean;
    datacenter?: boolean;
    threat?: boolean;
    tor?: boolean;
  }>;
}

interface CountableInfo {
  isBogon: boolean;
  lookupStatus: string;
}

async function resolveDatabase(database?: D1Database | null): Promise<D1Database | null | undefined> {
  if (database !== undefined) return database;
  try {
    const { env } = await import('cloudflare:workers');
    return env.RANKINGS_DB;
  } catch {
    return null;
  }
}

/**
 * 记录一次查询的各源观测。只有 complete/partial 的公网查询才计入，
 * 与站点统计口径一致。整体一个 batch（一个事务），失败静默。
 */
export async function recordSourceStats(
  info: CountableInfo,
  obs: SourceObservation,
  database?: D1Database | null,
  now = Date.now(),
): Promise<void> {
  if (info.isBogon || !['complete', 'partial'].includes(info.lookupStatus)) return;
  try {
    const db = await resolveDatabase(database);
    if (!db) return;
    const day = new Date(now).toISOString().slice(0, 10);
    const cutoff = new Date(now - WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const statements: D1PreparedStatement[] = [
      db.prepare('DELETE FROM source_daily WHERE day < ?').bind(cutoff),
      db.prepare('DELETE FROM signal_daily WHERE day < ?').bind(cutoff),
    ];

    const upsertSource = `INSERT INTO source_daily (day, source, ok, fail, skip, geo_divergent, type_divergent)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (day, source) DO UPDATE SET
        ok = ok + excluded.ok,
        fail = fail + excluded.fail,
        skip = skip + excluded.skip,
        geo_divergent = geo_divergent + excluded.geo_divergent,
        type_divergent = type_divergent + excluded.type_divergent`;

    /* 应答状态：每个源每天 ok/fail/skip 三桶累加 */
    for (const s of obs.statuses) {
      statements.push(
        db.prepare(upsertSource).bind(
          day,
          s.id,
          s.status === 'ok' ? 1 : 0,
          s.status === 'fail' ? 1 : 0,
          s.status === 'skip' ? 1 : 0,
          0,
          0,
        ),
      );
    }

    /* GeoIP 家族分歧：ok 桶复用为「该家族参与投票的次数」作为分母，
       geo_divergent 是其中与最终国家不一致的次数 */
    for (const v of obs.geoFamilies) {
      statements.push(
        db.prepare(upsertSource).bind(day, `geo:${v.family}`, 1, 0, 0, v.divergent ? 1 : 0, 0),
      );
    }

    /* 类型判定分歧：同上，ok 桶为参与投票次数，type_divergent 为分歧次数 */
    for (const v of obs.typeVotes || []) {
      statements.push(
        db.prepare(upsertSource).bind(day, `type:${v.source}`, 1, 0, 0, 0, v.divergent ? 1 : 0),
      );
    }

    /* 风险标记：answered 是 denominator，各标记是分子 */
    const upsertSignal = `INSERT INTO signal_daily (day, source, answered, proxy, vpn, datacenter, threat, tor)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (day, source) DO UPDATE SET
        answered = answered + excluded.answered,
        proxy = proxy + excluded.proxy,
        vpn = vpn + excluded.vpn,
        datacenter = datacenter + excluded.datacenter,
        threat = threat + excluded.threat,
        tor = tor + excluded.tor`;
    for (const sig of obs.signals || []) {
      if (!sig.answered) continue;
      statements.push(
        db.prepare(upsertSignal).bind(
          day,
          sig.source,
          1,
          sig.proxy ? 1 : 0,
          sig.vpn ? 1 : 0,
          sig.datacenter ? 1 : 0,
          sig.threat ? 1 : 0,
          sig.tor ? 1 : 0,
        ),
      );
    }

    if (statements.length > 2) await db.batch(statements);
  } catch {
    // 观测统计是附属功能，任何存储故障都不影响检测主流程。
  }
}

/* ── 读取侧：供页面与 JSON 下载使用 ── */

export interface SourceDayRow {
  day: string;
  source: string;
  ok: number;
  fail: number;
  skip: number;
  geo_divergent: number;
  type_divergent: number;
}

export interface SignalDayRow {
  day: string;
  source: string;
  answered: number;
  proxy: number;
  vpn: number;
  datacenter: number;
  threat: number;
  tor: number;
}

export interface SourceStatsReport {
  windowDays: number;
  since: string;
  until: string;
  sources: Array<{
    id: string;
    ok: number;
    fail: number;
    skip: number;
    total: number;
    /** ok / (ok + fail)；skip 表示本次查询本来就不适用该源，不计入分母 */
    answerRate: number | null;
  }>;
  geoFamilies: Array<{
    family: string;
    votes: number;
    divergent: number;
    divergenceRate: number | null;
  }>;
  typeVotes: Array<{
    source: string;
    votes: number;
    divergent: number;
    divergenceRate: number | null;
  }>;
  signals: Array<{
    source: string;
    answered: number;
    proxy: number;
    vpn: number;
    datacenter: number;
    threat: number;
    tor: number;
  }>;
  daily: Array<{ day: string; ok: number; fail: number; total: number }>;
}

export async function getSourceStats(
  database?: D1Database | null,
  now = Date.now(),
): Promise<SourceStatsReport | null> {
  try {
    const db = await resolveDatabase(database);
    if (!db) return null;
    const cutoff = new Date(now - WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const today = new Date(now).toISOString().slice(0, 10);

    const rows = await db.batch<SourceDayRow | SignalDayRow | { day: string; ok: number; fail: number }>([
      db.prepare('SELECT * FROM source_daily WHERE day >= ?').bind(cutoff),
      db.prepare('SELECT * FROM signal_daily WHERE day >= ?').bind(cutoff),
      db.prepare('SELECT day, SUM(ok) AS ok, SUM(fail) AS fail FROM source_daily WHERE day >= ? AND source NOT LIKE \'geo:%\' AND source NOT LIKE \'type:%\' GROUP BY day ORDER BY day').bind(cutoff),
    ]);

    const sourceRows = (rows[0].results || []) as SourceDayRow[];
    const signalRows = (rows[1].results || []) as SignalDayRow[];
    const dailyRows = (rows[2].results || []) as Array<{ day: string; ok: number; fail: number }>;

    if (!sourceRows.length) return null;

    const byId = new Map<string, { ok: number; fail: number; skip: number }>();
    const geoByFamily = new Map<string, { votes: number; divergent: number }>();
    const typeBySource = new Map<string, { votes: number; divergent: number }>();

    for (const r of sourceRows) {
      if (r.source.startsWith('geo:')) {
        const fam = r.source.slice(4);
        /* 写入时把每次投票记进 ok 桶，因此 ok 之和就是投票总数（分母） */
        const cur = geoByFamily.get(fam) || { votes: 0, divergent: 0 };
        cur.votes += r.ok;
        cur.divergent += r.geo_divergent;
        geoByFamily.set(fam, cur);
      } else if (r.source.startsWith('type:')) {
        const src = r.source.slice(5);
        const cur = typeBySource.get(src) || { votes: 0, divergent: 0 };
        cur.votes += r.ok;
        cur.divergent += r.type_divergent;
        typeBySource.set(src, cur);
      } else {
        const cur = byId.get(r.source) || { ok: 0, fail: 0, skip: 0 };
        cur.ok += r.ok;
        cur.fail += r.fail;
        cur.skip += r.skip;
        byId.set(r.source, cur);
      }
    }

    const signalsById = new Map<string, { answered: number; proxy: number; vpn: number; datacenter: number; threat: number; tor: number }>();
    for (const r of signalRows) {
      const cur = signalsById.get(r.source) || { answered: 0, proxy: 0, vpn: 0, datacenter: 0, threat: 0, tor: 0 };
      cur.answered += r.answered;
      cur.proxy += r.proxy;
      cur.vpn += r.vpn;
      cur.datacenter += r.datacenter;
      cur.threat += r.threat;
      cur.tor += r.tor;
      signalsById.set(r.source, cur);
    }

    return {
      windowDays: WINDOW_DAYS,
      since: cutoff,
      until: today,
      sources: [...byId.entries()]
        .map(([id, v]) => {
          const answered = v.ok + v.fail;
          return {
            id,
            ok: v.ok,
            fail: v.fail,
            skip: v.skip,
            total: v.ok + v.fail + v.skip,
            answerRate: answered > 0 ? Math.round((v.ok / answered) * 1000) / 10 : null,
          };
        })
        .sort((a, b) => b.total - a.total),
      geoFamilies: [...geoByFamily.entries()]
        .map(([family, v]) => ({
          family,
          votes: v.votes,
          divergent: v.divergent,
          divergenceRate: v.votes > 0 ? Math.round((v.divergent / v.votes) * 1000) / 10 : null,
        }))
        .sort((a, b) => b.votes - a.votes),
      typeVotes: [...typeBySource.entries()]
        .map(([source, v]) => ({
          source,
          votes: v.votes,
          divergent: v.divergent,
          divergenceRate: v.votes > 0 ? Math.round((v.divergent / v.votes) * 1000) / 10 : null,
        }))
        .sort((a, b) => b.votes - a.votes),
      signals: [...signalsById.entries()].map(([source, v]) => ({ source, ...v })).sort((a, b) => b.answered - a.answered),
      daily: dailyRows.map((r) => ({ day: r.day, ok: r.ok, fail: r.fail, total: r.ok + r.fail })),
    };
  } catch {
    return null;
  }
}
