import type { APIRoute } from 'astro';
import { GUIDE_BY_SLUG } from '../../lib/guides';
import { getLang, pick } from '../../lib/i18n';
import { MD_HEADERS, renderGuideMd } from '../../lib/geo-markdown';

import zhResidential from '../../snippets/guides/residential-vs-hosting.html?raw';
import enResidential from '../../snippets/en/guides/residential-vs-hosting.html?raw';
import zhClaudeBan from '../../snippets/guides/claude-ban-network-signals.html?raw';
import enClaudeBan from '../../snippets/en/guides/claude-ban-network-signals.html?raw';
import zhClaudeIp from '../../snippets/guides/claude-ban-ip.html?raw';
import enClaudeIp from '../../snippets/en/guides/claude-ban-ip.html?raw';
import zhWebrtcCheck from '../../snippets/guides/webrtc-leak-check.html?raw';
import enWebrtcCheck from '../../snippets/en/guides/webrtc-leak-check.html?raw';
import zhDnsCheck from '../../snippets/guides/dns-leak-check.html?raw';
import enDnsCheck from '../../snippets/en/guides/dns-leak-check.html?raw';
import zhRegion from '../../snippets/guides/chatgpt-gemini-region-not-supported.html?raw';
import enRegion from '../../snippets/en/guides/chatgpt-gemini-region-not-supported.html?raw';
import zhNative from '../../snippets/guides/native-vs-broadcast-ip.html?raw';
import enNative from '../../snippets/en/guides/native-vs-broadcast-ip.html?raw';
import zhLeak from '../../snippets/guides/webrtc-dns-leak-guide.html?raw';
import enLeak from '../../snippets/en/guides/webrtc-dns-leak-guide.html?raw';
import zhTz from '../../snippets/guides/ip-timezone-language-mismatch.html?raw';
import enTz from '../../snippets/en/guides/ip-timezone-language-mismatch.html?raw';
import zhSplitCli from '../../snippets/guides/proxy-split-routing-ai-cli.html?raw';
import enSplitCli from '../../snippets/en/guides/proxy-split-routing-ai-cli.html?raw';
import zhGeoDiv from '../../snippets/guides/geoip-database-divergence-measurement.html?raw';
import enGeoDiv from '../../snippets/en/guides/geoip-database-divergence-measurement.html?raw';
import zhRiskSignals from '../../snippets/guides/how-risk-engines-read-ip-signals.html?raw';
import enRiskSignals from '../../snippets/en/guides/how-risk-engines-read-ip-signals.html?raw';

import zhPurity from '../../snippets/guides/ip-purity.html?raw';
import enPurity from '../../snippets/en/guides/ip-purity.html?raw';
import zhResidentialCheck from '../../snippets/guides/residential-ip-check.html?raw';
import enResidentialCheck from '../../snippets/en/guides/residential-ip-check.html?raw';
import zhDatacenter from '../../snippets/guides/datacenter-vs-residential.html?raw';
import enDatacenter from '../../snippets/en/guides/datacenter-vs-residential.html?raw';
import zhClaudeEnv from '../../snippets/guides/claude-environment-check.html?raw';
import enClaudeEnv from '../../snippets/en/guides/claude-environment-check.html?raw';

import zhPack0 from '../../snippets/guides/judgeip-vs-ipinfo.html?raw';
import enPack0 from '../../snippets/en/guides/judgeip-vs-ipinfo.html?raw';
import zhPack1 from '../../snippets/guides/judgeip-vs-ipqualityscore.html?raw';
import enPack1 from '../../snippets/en/guides/judgeip-vs-ipqualityscore.html?raw';
import zhPack2 from '../../snippets/guides/proxy-vpn-detection.html?raw';
import enPack2 from '../../snippets/en/guides/proxy-vpn-detection.html?raw';
import zhPack3 from '../../snippets/guides/tor-exit-node-check.html?raw';
import enPack3 from '../../snippets/en/guides/tor-exit-node-check.html?raw';
import zhPack4 from '../../snippets/guides/ip-blacklist-check.html?raw';
import enPack4 from '../../snippets/en/guides/ip-blacklist-check.html?raw';
import zhChatEnv from '../../snippets/guides/chatgpt-gemini-env-check.html?raw';
import enChatEnv from '../../snippets/en/guides/chatgpt-gemini-env-check.html?raw';
import zhStreaming from '../../snippets/guides/streaming-unlock-check.html?raw';
import enStreaming from '../../snippets/en/guides/streaming-unlock-check.html?raw';
import zhAsnType from '../../snippets/guides/asn-isp-type-guide.html?raw';
import enAsnType from '../../snippets/en/guides/asn-isp-type-guide.html?raw';
import zhIpv6 from '../../snippets/guides/ipv6-dual-stack-leak.html?raw';
import enIpv6 from '../../snippets/en/guides/ipv6-dual-stack-leak.html?raw';

const CONTENT: Record<string, { zh: string; en: string }> = {
  'judgeip-vs-ipinfo': { zh: zhPack0, en: enPack0 },
  'judgeip-vs-ipqualityscore': { zh: zhPack1, en: enPack1 },
  'proxy-vpn-detection': { zh: zhPack2, en: enPack2 },
  'tor-exit-node-check': { zh: zhPack3, en: enPack3 },
  'ip-blacklist-check': { zh: zhPack4, en: enPack4 },
  'chatgpt-gemini-env-check': { zh: zhChatEnv, en: enChatEnv },
  'streaming-unlock-check': { zh: zhStreaming, en: enStreaming },
  'asn-isp-type-guide': { zh: zhAsnType, en: enAsnType },
  'ipv6-dual-stack-leak': { zh: zhIpv6, en: enIpv6 },
  'ip-purity': { zh: zhPurity, en: enPurity },
  'residential-ip-check': { zh: zhResidentialCheck, en: enResidentialCheck },
  'datacenter-vs-residential': { zh: zhDatacenter, en: enDatacenter },
  'claude-environment-check': { zh: zhClaudeEnv, en: enClaudeEnv },
  'residential-vs-hosting': { zh: zhResidential, en: enResidential },
  'claude-ban-network-signals': { zh: zhClaudeBan, en: enClaudeBan },
  'claude-ban-ip': { zh: zhClaudeIp, en: enClaudeIp },
  'webrtc-leak-check': { zh: zhWebrtcCheck, en: enWebrtcCheck },
  'dns-leak-check': { zh: zhDnsCheck, en: enDnsCheck },
  'chatgpt-gemini-region-not-supported': { zh: zhRegion, en: enRegion },
  'native-vs-broadcast-ip': { zh: zhNative, en: enNative },
  'webrtc-dns-leak-guide': { zh: zhLeak, en: enLeak },
  'ip-timezone-language-mismatch': { zh: zhTz, en: enTz },
  'proxy-split-routing-ai-cli': { zh: zhSplitCli, en: enSplitCli },
  'geoip-database-divergence-measurement': { zh: zhGeoDiv, en: enGeoDiv },
  'how-risk-engines-read-ip-signals': { zh: zhRiskSignals, en: enRiskSignals },
};

export const GET: APIRoute = async ({ params, locals, url }) => {
  /* Astro 7 middleware next(path) 重写动态 endpoint 时传入的 params 可能仍是改写前的空对象，
     兜底从 url.pathname (/guides/<slug>.md 或 /en/guides/<slug>.md) 解析 slug */
  const slug =
    params.slug ||
    url.pathname.match(/\/guides\/([^/]+?)\.md$/)?.[1] ||
    '';
  const meta = GUIDE_BY_SLUG[slug];
  const body = CONTENT[slug];
  if (!meta || !body) {
    return new Response('Guide Not Found\n', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  const lang = getLang(locals);
  const md = renderGuideMd(meta, pick(lang, body.zh, body.en), lang);
  return new Response(md, { status: 200, headers: MD_HEADERS });
};
