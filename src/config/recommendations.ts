export type RecommendationSide = 'left' | 'right';

export interface Recommendation {
  id: string;
  side: RecommendationSide;
  href: string;
  headline: { zh: string; en: string; ja: string; ko: string };
  detail: { zh: string; en: string; ja: string; ko: string };
  action: { zh: string; en: string; ja: string; ko: string };
}

export const recommendations: Recommendation[] = [
  {
    id: 'niva-residential',
    side: 'right',
    href: 'https://niva.sh/r/9jk7',
    headline: {
      zh: '需要海外住宅 IP？Niva 多地区家宽 ¥8.8/月起',
      en: 'Need a residential IP abroad? Niva offers residential IPs in multiple regions from ¥8.8/month (CNY).',
      ja: '海外の住宅用 IP が必要ですか？Niva は複数地域の家庭用回線を月額 8.8 元から提供しています。',
      ko: '해외 가정용 IP가 필요하신가요? Niva는 여러 지역의 가정용 회선을 월 8.8위안부터 제공합니다.',
    },
    detail: {
      zh: '提供多个地区的家宽节点，可选不限时流量包，价格以官网为准。',
      en: 'Data packs with no expiration date are also available. Check Niva’s website for current prices.',
      ja: '有効期限のないデータパックも選べます。最新の料金は Niva 公式サイトでご確認ください。',
      ko: '사용 기한이 없는 데이터 팩도 선택할 수 있습니다. 최신 요금은 Niva 공식 사이트에서 확인하세요.',
    },
    action: {
      zh: '查看 Niva 套餐',
      en: 'View Niva plans',
      ja: 'Niva のプランを見る',
      ko: 'Niva 요금제 보기',
    },
  },
];
