import type { APIRoute } from 'astro';
import { extractVisitorIp, parseIp } from '../lib/ip-utils';
import { lookupIpFull } from '../lib/ipcx-lookup';
import { localizeLookup } from '../lib/lookup-en';
import { getLang, pick } from '../lib/i18n';
import { cardText, ipFontSize } from '../lib/card-text';
import { buildAuditReceipt, maskIpForReceipt } from '../lib/audit-receipt';

function escXml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const GET: APIRoute = async ({ request, url, locals }) => {
  const lang = getLang(locals);
  const t = (zh: string, en: string) => pick(lang, zh, en);
  const visitorIp = extractVisitorIp(request);
  const rawIp = (url.searchParams.get('ip') || '').trim();
  const parsed = rawIp ? parseIp(rawIp) : null;
  if (rawIp && !parsed) {
    return new Response(t('IP 地址无效，请输入有效的 IPv4 或 IPv6 地址。', 'Invalid IP address. Enter a valid IPv4 or IPv6 address.'), {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const targetIp = parsed ? parsed.normalized : visitorIp;
  const masked = url.searchParams.get('mask') === '1';

  const cfMeta = (request as Request & { cf?: Record<string, unknown> }).cf || null;
  const info = localizeLookup(await lookupIpFull(targetIp, cfMeta, targetIp === visitorIp, null, { visitorIp }), lang);
  const receipt = buildAuditReceipt(info, lang, { masked });
  const displayIp = masked ? maskIpForReceipt(info.ip) : info.ip;

  const scoreColor = info.score === null ? '#a8a39a' : info.scoreTone === 'good' ? '#4ade80' : info.scoreTone === 'warn' ? '#fbbf24' : '#f87171';
  const stampBg = receipt.stamp === 'pass' ? '#0f6d43' : receipt.stamp === 'avoid' ? '#b92b27' : '#d97706';
  const stampFg = receipt.stamp === 'caution' ? '#1c1104' : '#fffdfa';
  const nativeText = info.isBogon ? t('保留地址', 'Reserved') : info.isNative === null ? t('未知', 'Unknown') : info.isNative ? t('原生 IP', 'Native IP') : t('广播 IP', 'Geo-announced');
  const loc = [info.countryZh, info.city !== '—' ? info.city : ''].filter(Boolean).join(' · ');
  const neighborsText = typeof info.subnetNeighbors === 'number'
    ? t(`同段 ${info.subnetNeighbors}/255`, `${info.subnetNeighbors}/255 /24 hits`)
    : '—';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="680" height="252" viewBox="0 0 680 252">
  <defs><clipPath id="card-meta-clip"><rect x="28" y="96" width="474" height="26"/></clipPath></defs>
  <rect width="680" height="252" rx="8" fill="#141311"/>
  <rect x="1" y="1" width="678" height="250" rx="7" fill="none" stroke="#2c2a26" stroke-width="2"/>
  <rect x="1" y="1" width="678" height="3" fill="#4c7bff"/>
  <text x="28" y="38" font-family="system-ui,-apple-system,sans-serif" font-size="19" font-weight="800" fill="#f4f1ea">Judge<tspan fill="#6b93ff">IP</tspan></text>
  <text x="118" y="37" font-family="ui-monospace,Menlo,monospace" font-size="11" fill="#b4ada1">${escXml(receipt.receiptId)}</text>
  <rect x="330" y="19" width="174" height="24" rx="3" fill="${stampBg}"/>
  <text x="417" y="35" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="700" fill="${stampFg}">${escXml(receipt.stampLabel)}</text>
  <text x="28" y="84" font-family="ui-monospace,Menlo,monospace" font-size="${ipFontSize(displayIp, 474, 26)}" font-weight="700" fill="#f7f4ec">${escXml(displayIp)}</text>
  <text x="28" y="112" clip-path="url(#card-meta-clip)" font-family="system-ui,-apple-system,sans-serif" font-size="13" fill="#d4cfc4"><title>${escXml(loc + ' · ' + info.asnCode + ' · ' + info.isp)}</title>${escXml(cardText(loc + ' · ' + info.asnCode + ' · ' + info.isp, 60))}</text>
  <rect x="524" y="24" width="128" height="90" rx="4" fill="#1f1e1b" stroke="${scoreColor}" stroke-opacity="0.45" stroke-width="1.2"/>
  <text x="588" y="46" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" fill="#b4ada1">${t('纯净度评分', 'IP score')}</text>
  <text x="588" y="82" text-anchor="middle" font-family="ui-monospace,monospace" font-size="30" font-weight="800" fill="${scoreColor}">${info.score ?? '—'}</text>
  <text x="588" y="102" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="700" fill="${scoreColor}">${info.score === null ? t('数据不足', 'Incomplete') : t('等级 ', 'Grade ') + escXml(info.grade)}</text>
  <line x1="28" y1="134" x2="652" y2="134" stroke="#2c2a26"/>
  <text x="28" y="164" font-family="system-ui,sans-serif" font-size="12.5" fill="#b4ada1">${t('类型：', 'Type: ')}<tspan fill="#f7f4ec" font-weight="600">${escXml(info.ipTypeLabel)} (${escXml(nativeText)})</tspan></text>
  <text x="28" y="192" font-family="system-ui,sans-serif" font-size="12.5" fill="#b4ada1">${t('邻居：', 'Neighbors: ')}<tspan fill="#f7f4ec" font-weight="600">${escXml(neighborsText)}</tspan></text>
  <text x="28" y="226" font-family="ui-monospace,monospace" font-size="11.5" fill="#d4cfc4">${escXml(cardText(t('路由：', 'Route: ') + info.bgpPrefix + ' · ' + info.rpkiLabel, 84))}</text>
  <text x="360" y="164" font-family="system-ui,sans-serif" font-size="12.5" fill="#b4ada1">${t('代理：', 'Proxy: ')}<tspan fill="${info.isProxy === null ? '#b4ada1' : info.isProxy ? '#fbbf24' : '#4ade80'}" font-weight="600">${escXml(info.proxyLabel)}</tspan></text>
  <text x="360" y="192" font-family="system-ui,sans-serif" font-size="12.5" fill="#b4ada1">${t('威胁：', 'Threats: ')}<tspan fill="${info.hasThreat === null ? '#b4ada1' : info.hasThreat ? '#f87171' : '#4ade80'}" font-weight="600">${escXml(info.threatLabel)}</tspan></text>
  <text x="652" y="226" text-anchor="end" font-family="ui-monospace,monospace" font-size="11" fill="#7a7368">${escXml(receipt.checkedAtIso.slice(0, 10))}</text>
</svg>`;

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': targetIp === visitorIp || info.lookupStatus === 'limited' ? 'private, no-store' : 'public, max-age=600',
    },
  });
};
