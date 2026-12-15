export const CORE_LOCALIZED_PATHS = ['/', '/claude', '/compare', '/platforms', '/api-docs', '/guides'];
export const LOCALIZED_GUIDES = [
  'ip-purity', 'residential-ip-check', 'datacenter-vs-residential', 'claude-environment-check',
  'judgeip-vs-ipinfo', 'judgeip-vs-ipqualityscore', 'proxy-vpn-detection',
  'tor-exit-node-check', 'ip-blacklist-check', 'claude-ban-ip',
  'webrtc-leak-check', 'dns-leak-check', 'native-vs-broadcast-ip',
];

export function hasAsianLocales(path: string) {
  return /^\/ip\/[0-9a-fA-F:.]+$/.test(path) || CORE_LOCALIZED_PATHS.includes(path) ||
    (path.startsWith('/guides/') && LOCALIZED_GUIDES.includes(path.slice('/guides/'.length)));
}
