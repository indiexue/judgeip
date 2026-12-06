import type { Lang } from './i18n';
import type { HomeIpLookupResult } from './ipcx-lookup';

export type AuditTone = 'pass' | 'warn' | 'fail' | 'info';

export interface AuditRuling {
  key: 'network' | 'origin' | 'reputation' | 'scenes';
  title: string;
  verdict: string;
  tone: AuditTone;
}

export interface AuditReceiptSummary {
  stamp: 'pass' | 'caution' | 'avoid';
  stampLabel: string;
  receiptId: string;
  checkedAtIso: string;
  checkedAtShort: string;
  rulings: AuditRuling[];
  copyText: string;
}

function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h = Math.imul(h ^ input.charCodeAt(i), 0x01000193);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function maskIpForReceipt(ip: string): string {
  if (ip.includes(':')) {
    return `${ip.split(':').slice(0, 2).join(':')}:*:*`;
  }
  const parts = ip.split('.');
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : '*.*.*.*';
}

export function buildAuditReceipt(
  info: HomeIpLookupResult,
  lang: Lang,
  opts?: { masked?: boolean; now?: Date },
): AuditReceiptSummary {
  const en = lang === 'en';
  const t = (zh: string, enText: string) => (en ? enText : zh);
  const now = opts?.now || new Date();
  const checkedAtIso = now.toISOString();
  const checkedAtShort = `${checkedAtIso.slice(0, 10)} ${checkedAtIso.slice(11, 16)} UTC`;
  const displayIp = opts?.masked ? maskIpForReceipt(info.ip) : info.ip;
  const receiptId = `JIP-${fnv1aHex(`${info.ip}|${checkedAtIso.slice(0, 10)}|${info.score ?? 'na'}|${info.asn ?? 0}`)}`;

  // 1. Network authenticity (真假家宽 / 网络身份)
  let netTone: AuditTone = 'info';
  let netVerdict = info.ipTypeLabel;
  if (info.isBogon) {
    netTone = 'info';
    netVerdict = t('内网/保留地址，不参与公网验货', 'Private or reserved IP range');
  } else if (info.asnConflict) {
    netTone = 'fail';
    netVerdict = t(
      '疑似机房冒充住宅（ASN 自称与独立威胁库冲突）',
      'Suspected hosting masked as ISP (ASN conflict)',
    );
  } else if (info.isDatacenter) {
    netTone = 'warn';
    netVerdict = t(
      `机房 / 云服务器 IP（非家宽 · ${info.asnCode}）`,
      `Datacenter / hosting IP (non-residential · ${info.asnCode})`,
    );
  } else if (info.usageType === 'residential' && info.isDualIsp) {
    netTone = 'pass';
    netVerdict = t(
      `纯正家庭宽带 · 双 ISP 核验通过（${info.asnCode}）`,
      `Verified residential broadband · Dual ISP (${info.asnCode})`,
    );
  } else if (info.usageType === 'residential' || info.usageType === 'mobile') {
    netTone = 'pass';
    netVerdict = t(
      `${info.ipTypeLabel}（${info.asnCode} · ${info.isp}）`,
      `${info.ipTypeLabel} (${info.asnCode} · ${info.isp})`,
    );
  } else if (info.usageType === 'business') {
    netTone = 'info';
    netVerdict = t(
      `商业 / 企业宽带（${info.asnCode}）`,
      `Business / commercial ISP (${info.asnCode})`,
    );
  }

  // 2. Origin (原生 vs 广播)
  let origTone: AuditTone = 'info';
  let origVerdict = t('注册归属待核验', 'RIR registration unverified');
  if (info.isBogon) {
    origTone = 'info';
    origVerdict = t('保留地址不适用', 'Not applicable');
  } else if (info.isNative === true) {
    origTone = 'pass';
    origVerdict = t(
      `原生 IP · ${info.rirName || 'RIR'} 注册国 (${info.rirCountry || info.countryCode}) 与落地国一致`,
      `Native IP · ${info.rirName || 'RIR'} country (${info.rirCountry || info.countryCode}) matches geo`,
    );
  } else if (info.isNative === false) {
    origTone = 'warn';
    origVerdict = t(
      `广播 IP · ${info.rirName || 'RIR'} (${info.rirCountry || '—'}) 跨区广播至 ${info.countryCode || '—'}`,
      `Geo-announced · ${info.rirName || 'RIR'} (${info.rirCountry || '—'}) routed to ${info.countryCode || '—'}`,
    );
  }

  // 3. Reputation, 30d history & /24 neighbor health
  const neighbors = typeof info.subnetNeighbors === 'number' ? info.subnetNeighbors : null;
  const hist = info.reputationHistorySummary;
  let repTone: AuditTone = 'pass';
  let repVerdict = t('黑名单洁净 · 未见代理与威胁标记', 'Clean across blocklists, proxy & threat feeds');
  if (info.isBogon) {
    repTone = 'info';
    repVerdict = t('保留地址无威胁评分', 'Not scored');
  } else if (info.hasThreat === true || info.isProxy === true || info.isTor === true) {
    repTone = 'fail';
    const flags: string[] = [];
    if (info.isTor) flags.push('Tor');
    if (info.isProxy) flags.push(info.proxyLabel);
    if (info.hasThreat) flags.push(info.threatLabel);
    if (neighbors !== null && neighbors > 0) {
      flags.push(t(`同 /24 段 ${neighbors} 脏邻居`, `${neighbors} dirty /24 neighbors`));
    }
    repVerdict = flags.join(' · ');
  } else if (hist && hist.status === 'listed' && hist.currentLists === 0) {
    repTone = 'warn';
    repVerdict = t(
      `近期刚摘帽（${hist.lastSeen} 曾中 ${hist.maxLists || 2} 库）· 同 /24 段 ${neighbors ?? 0} 脏邻居`,
      `Recently delisted (${hist.lastSeen}, ${hist.maxLists || 2} feeds) · ${neighbors ?? 0} dirty /24 neighbors`,
    );
  } else if (neighbors !== null && neighbors >= 8) {
    repTone = 'warn';
    repVerdict = t(
      `本 IP 洁净，但同 /24 段有 ${neighbors} 个黑名单邻居（易受连坐）`,
      `IP clean, but ${neighbors} /24 neighbors are blocklisted`,
    );
  } else if (info.hasThreat === null && info.isProxy === null) {
    repTone = 'info';
    repVerdict = t('威胁情报数据不完整，建议重试核验', 'Threat intelligence incomplete; retry recommended');
  } else {
    repTone = 'pass';
    repVerdict = neighbors !== null
      ? t(
          `黑名单洁净 · 近 30 天无污点 · 同 /24 段 ${neighbors} 个脏邻居`,
          `Clean · 0 hits in 30d · ${neighbors} dirty /24 neighbors`,
        )
      : t('黑名单洁净 · 未见代理与威胁标记', 'Clean across blocklists & proxy feeds');
  }

  // 4. Scene recommendation / warning
  const scenes = Array.isArray(info.scenes) ? info.scenes : [];
  const goodScenes = scenes.filter((s) => (s.score ?? 0) >= 80 && !s.gated).map((s) => s.label);
  const badScenes = scenes.filter((s) => (s.score ?? 0) < 55 || s.gated).map((s) => s.label);
  let sceneTone: AuditTone = 'info';
  let sceneVerdict = t('数据不足，暂不提供场景推荐', 'Insufficient data for scene guidance');
  if (scenes.length > 0) {
    if (badScenes.length === 0 && goodScenes.length > 0) {
      sceneTone = 'pass';
      sceneVerdict = t(
        `全场景推荐：${goodScenes.slice(0, 4).join(' / ')}`,
        `Recommended: ${goodScenes.slice(0, 4).join(' / ')}`,
      );
    } else if (goodScenes.length > 0 && badScenes.length > 0) {
      sceneTone = 'warn';
      sceneVerdict = t(
        `适合 ${goodScenes.slice(0, 2).join('/')}；慎用于 ${badScenes.slice(0, 2).join('/')}`,
        `OK for ${goodScenes.slice(0, 2).join('/')}; caution on ${badScenes.slice(0, 2).join('/')}`,
      );
    } else if (badScenes.length > 0) {
      sceneTone = 'fail';
      sceneVerdict = t(
        `劝退场景：${badScenes.slice(0, 3).join(' / ')}`,
        `Avoid for: ${badScenes.slice(0, 3).join(' / ')}`,
      );
    } else {
      sceneTone = 'info';
      sceneVerdict = t('常规浏览可用，敏感账号建议观察', 'Suitable for general use; monitor for sensitive accounts');
    }
  }

  const rulings: AuditRuling[] = [
    { key: 'network', title: t('真假家宽', 'Network'), verdict: netVerdict, tone: netTone },
    { key: 'origin', title: t('原生归属', 'Origin'), verdict: origVerdict, tone: origTone },
    { key: 'reputation', title: t('黑底/邻居', 'Reputation'), verdict: repVerdict, tone: repTone },
    { key: 'scenes', title: t('场景建议', 'Use Case'), verdict: sceneVerdict, tone: sceneTone },
  ];

  // Overall stamp
  let stamp: 'pass' | 'caution' | 'avoid' = 'caution';
  if (
    info.score !== null &&
    info.score >= 82 &&
    !info.asnConflict &&
    !info.hasThreat &&
    !info.isProxy &&
    (neighbors === null || neighbors < 8)
  ) {
    stamp = 'pass';
  } else if (
    (info.score !== null && info.score < 55) ||
    Boolean(info.asnConflict) ||
    info.hasThreat === true ||
    info.isTor === true
  ) {
    stamp = 'avoid';
  }

  const stampLabel =
    stamp === 'pass'
      ? t('验货通过 · 推荐入手', 'PASS · RECOMMENDED')
      : stamp === 'avoid'
        ? t('风险偏高 · 建议避坑', 'AVOID · HIGH RISK')
        : t('存在瑕疵 · 谨慎观察', 'CAUTION · REVIEW');

  const verifyUrl = `https://judgeip.com${en ? '/en' : ''}/?ip=${encodeURIComponent(info.ip)}`;
  const copyLines = [
    t(`【JudgeIP 验货单】${displayIp} · ${info.score ?? '—'} 分 (${info.grade}) · ${stampLabel}`, `[JudgeIP Audit Receipt] ${displayIp} · Score ${info.score ?? '—'} (${info.grade}) · ${stampLabel}`),
    ...rulings.map((r) => `- ${r.title}${en ? ': ' : '：'}${r.verdict}`),
    t(`核验编号：${receiptId} · ${checkedAtShort}`, `Receipt ID: ${receiptId} · ${checkedAtShort}`),
    ...(opts?.masked ? [] : [t(`复验直链：${verifyUrl}`, `Verify: ${verifyUrl}`)]),
  ];

  return {
    stamp,
    stampLabel,
    receiptId,
    checkedAtIso,
    checkedAtShort,
    rulings,
    copyText: copyLines.join('\n'),
  };
}
