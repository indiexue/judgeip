import { readRankingSignals, type RankingSignalRow } from './ip-rankings';

export const COUNTRY_SAMPLE_MIN = 10;

export interface CountryStats {
  countryCode: string;
  sampleCount: number;
  averageScore: number | null;
  typeCounts: Record<string, number>;
  nativeCount: number;
  broadcastCount: number;
  topAsns: Array<{ asn: number; count: number }>;
  updatedAt: number | null;
}

function average(values: number[]) {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) * 10 / values.length) / 10 : null;
}

export function aggregateCountryStats(rows: RankingSignalRow[], code: string): CountryStats {
  const countryCode = code.toUpperCase();
  const matching = rows.filter((row) => row.countryCode?.toUpperCase() === countryCode);
  const typeCounts: Record<string, number> = {};
  const scores: number[] = [];
  const asnCounts = new Map<number, number>();
  let nativeCount = 0;
  let broadcastCount = 0;
  let updatedAt: number | null = null;
  for (const row of matching) {
    scores.push(row.score);
    if (row.usageType) typeCounts[row.usageType] = (typeCounts[row.usageType] || 0) + 1;
    if (row.isNative === 1) nativeCount += 1;
    if (row.isNative === 0) broadcastCount += 1;
    if (row.asn !== null && Number.isInteger(row.asn) && row.asn > 0) asnCounts.set(row.asn, (asnCounts.get(row.asn) || 0) + 1);
    updatedAt = updatedAt === null ? row.updatedAt : Math.max(updatedAt, row.updatedAt);
  }
  return {
    countryCode,
    sampleCount: matching.length,
    averageScore: average(scores),
    typeCounts,
    nativeCount,
    broadcastCount,
    topAsns: [...asnCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 5).map(([asn, count]) => ({ asn, count })),
    updatedAt,
  };
}

export async function countryStats(code: string): Promise<CountryStats | null> {
  const rows = await readRankingSignals();
  return rows ? aggregateCountryStats(rows, code) : null;
}

export function hasEnoughCountrySample(stats: CountryStats | null | undefined) {
  return Boolean(stats && stats.sampleCount >= COUNTRY_SAMPLE_MIN);
}

export function formatStatsDate(timestamp: number | null, locale: 'zh' | 'en' | 'ja' | 'ko') {
  if (!timestamp) return '';
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(timestamp));
}
