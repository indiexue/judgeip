import { KNOWN_ASN_PROFILES } from './asn-intelligence';

const COUNTRIES = {
  US: ['美国', 'United States'],
  CN: ['中国大陆', 'Mainland China'],
  JP: ['日本', 'Japan'],
  KR: ['韩国', 'South Korea'],
  DE: ['德国', 'Germany'],
  SG: ['新加坡', 'Singapore'],
} as const;

export const COUNTRY_PROFILES = Object.entries(COUNTRIES).flatMap(([code, [zh, en]]) => {
  const networks = Object.values(KNOWN_ASN_PROFILES)
    .filter((profile) => profile.registeredCountry === code && profile.type !== 'reserved')
    .sort((a, b) => a.asn - b.asn);
  return networks.length >= 3 ? [{ code, zh, en, networks }] : [];
});

export function countryProfile(code: string) {
  return COUNTRY_PROFILES.find((profile) => profile.code === code.toUpperCase());
}
