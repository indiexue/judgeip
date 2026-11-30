/* AI 订阅各区价格对比数据（Apple App Store 公开 IAP 标价 + 汇率折算）。
   数据口径说明：
   1) 所有地区当地价格均取自 Apple App Store 对应国家/地区公开应用页的 In-App Purchases 列表，
      最后核验日期见 PRICING_UPDATED_AT（2026-11-30）。
   2) 人民币折算由 FX_RATES_PER_USD（基准 USD=1，2026-11-30 open.er-api.com 汇率）实时计算，
      不再手写硬编码近似值，确保与基准汇率严格一致。
   3) App Store 内购价格可能与各服务商官网 Web 结算价略有差异（如含税或 19.99 vs 20.00），
      最终扣款以结账页实时显示为准。 */

export type CurrencyCode =
  | 'USD'
  | 'PHP'
  | 'PKR'
  | 'EGP'
  | 'IDR'
  | 'TRY'
  | 'BRL'
  | 'CAD'
  | 'JPY'
  | 'INR'
  | 'GBP'
  | 'EUR';

export interface AiPlanPrice {
  region: string;
  regionZh: string;
  flag: string;
  currency: CurrencyCode;
  /* 当地标价数值（与 priceText 严格一致，用于汇率自动换算） */
  localAmount: number;
  priceText: string;
  /* 人民币参考价（元，保留两位小数，由 FX_RATES_PER_USD 计算得出） */
  cnyApprox: number;
  /* 相对美国区价格的涨跌幅百分比，如 -21.6 表示比美区低 21.6% */
  vsUsPct: number;
  /* 相对本套餐最低价地区的溢价百分比，0 表示最低价 */
  vsLowestPct: number;
  /* appstore = Apple App Store 公开页实测 IAP 标价 */
  channel: 'appstore';
  /* 是否为美区基准行 */
  isBaseline?: boolean;
}

export interface AiPlan {
  id: string;
  /* 服务名（不含套餐后缀，避免标题重复拼接） */
  service: string;
  serviceZh: string;
  /* 套餐与周期说明 */
  plan: string;
  planZh: string;
  /* 厂商短说明 */
  vendor: string;
  /* Apple App Store 应用 ID，用于核验与直链 */
  appStoreId: string;
  /* 用于展示品牌小图标的官方域名 */
  faviconDomain: string;
  /* 两字母回退字标 */
  mark: string;
  /* 美国官网 Web 标价（用于对比 App Store 价格提示） */
  webUsPrice: string;
  prices: AiPlanPrice[];
}

interface RawPriceEntry {
  region: string;
  regionZh: string;
  flag: string;
  currency: CurrencyCode;
  localAmount: number;
  priceText: string;
  isBaseline?: boolean;
}

interface RawPlan {
  id: string;
  service: string;
  serviceZh: string;
  plan: string;
  planZh: string;
  vendor: string;
  appStoreId: string;
  faviconDomain: string;
  mark: string;
  webUsPrice: string;
  prices: RawPriceEntry[];
}

export const PRICING_UPDATED_AT = '2026-11-30';
export const FX_SOURCE_LABEL = 'open.er-api.com (USD=1)';

/* 2026-11-30 汇率（1 USD 对应各币种数额），用于将所有地区标价统一换算为 CNY */
export const FX_RATES_PER_USD: Record<CurrencyCode | 'CNY', number> = {
  USD: 1,
  CNY: 6.663913,
  PHP: 63.801722,
  PKR: 276.488833,
  EGP: 54.686418,
  IDR: 18341.963701,
  TRY: 50.794201,
  BRL: 5.542813,
  CAD: 1.425061,
  JPY: 159.541396,
  INR: 93.154575,
  GBP: 0.763443,
  EUR: 0.914315,
};

export function toCny(localAmount: number, currency: CurrencyCode): number {
  const perUsd = FX_RATES_PER_USD[currency];
  const cny = (localAmount / perUsd) * FX_RATES_PER_USD.CNY;
  return Math.round(cny * 100) / 100;
}

export function formatCny(amount: number): string {
  return `¥${amount.toFixed(2)}`;
}

export function formatDeltaPct(pct: number): string {
  const rounded = Math.round(pct);
  if (rounded === 0) return '0%';
  return rounded > 0 ? `+${rounded}%` : `${rounded}%`;
}

function buildPlan(raw: RawPlan): AiPlan {
  const withCny = raw.prices.map((entry) => ({
    ...entry,
    cnyApprox: toCny(entry.localAmount, entry.currency),
    channel: 'appstore' as const,
  }));

  const usEntry = withCny.find((p) => p.isBaseline) ?? withCny.find((p) => p.region === 'United States');
  const usCny = usEntry ? usEntry.cnyApprox : withCny[0].cnyApprox;
  const lowestCny = Math.min(...withCny.map((p) => p.cnyApprox));

  const sorted: AiPlanPrice[] = withCny
    .map((p) => ({
      ...p,
      vsUsPct: Math.round(((p.cnyApprox - usCny) / usCny) * 1000) / 10,
      vsLowestPct: Math.round(((p.cnyApprox - lowestCny) / lowestCny) * 1000) / 10,
    }))
    .sort((a, b) => a.cnyApprox - b.cnyApprox);

  return {
    id: raw.id,
    service: raw.service,
    serviceZh: raw.serviceZh,
    plan: raw.plan,
    planZh: raw.planZh,
    vendor: raw.vendor,
    appStoreId: raw.appStoreId,
    faviconDomain: raw.faviconDomain,
    mark: raw.mark,
    webUsPrice: raw.webUsPrice,
    prices: sorted,
  };
}

const RAW_PLANS: RawPlan[] = [
  {
    id: 'chatgpt-plus',
    service: 'ChatGPT',
    serviceZh: 'ChatGPT',
    plan: 'Plus · Monthly',
    planZh: 'Plus · 月付',
    vendor: 'OpenAI',
    appStoreId: '6448311069',
    faviconDomain: 'chatgpt.com',
    mark: 'OA',
    webUsPrice: '$20/mo',
    prices: [
      { region: 'Philippines', regionZh: '菲律宾', flag: '🇵🇭', currency: 'PHP', localAmount: 999, priceText: '₱999.00' },
      { region: 'Canada', regionZh: '加拿大', flag: '🇨🇦', currency: 'CAD', localAmount: 24.99, priceText: 'C$24.99' },
      { region: 'Brazil', regionZh: '巴西', flag: '🇧🇷', currency: 'BRL', localAmount: 99.9, priceText: 'R$99.90' },
      { region: 'Pakistan', regionZh: '巴基斯坦', flag: '🇵🇰', currency: 'PKR', localAmount: 4900, priceText: 'Rs 4,900' },
      { region: 'Egypt', regionZh: '埃及', flag: '🇪🇬', currency: 'EGP', localAmount: 999.99, priceText: 'EGP 999.99' },
      { region: 'Japan', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', localAmount: 3000, priceText: '¥3,000' },
      { region: 'Indonesia', regionZh: '印度尼西亚', flag: '🇮🇩', currency: 'IDR', localAmount: 349000, priceText: 'Rp 349,000' },
      { region: 'Türkiye', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', localAmount: 999.99, priceText: '₺999.99' },
      { region: 'United States', regionZh: '美国', flag: '🇺🇸', currency: 'USD', localAmount: 19.99, priceText: '$19.99', isBaseline: true },
      { region: 'India', regionZh: '印度', flag: '🇮🇳', currency: 'INR', localAmount: 1999, priceText: '₹1,999' },
      { region: 'Eurozone (DE)', regionZh: '欧元区（德）', flag: '🇪🇺', currency: 'EUR', localAmount: 22.99, priceText: '€22.99' },
      { region: 'United Kingdom', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', localAmount: 19.99, priceText: '£19.99' },
    ],
  },
  {
    id: 'claude-pro',
    service: 'Claude',
    serviceZh: 'Claude',
    plan: 'Pro · Monthly',
    planZh: 'Pro · 月付',
    vendor: 'Anthropic',
    appStoreId: '6473753684',
    faviconDomain: 'claude.ai',
    mark: 'CL',
    webUsPrice: '$20/mo',
    prices: [
      { region: 'Pakistan', regionZh: '巴基斯坦', flag: '🇵🇰', currency: 'PKR', localAmount: 4900, priceText: 'Rs 4,900' },
      { region: 'Egypt', regionZh: '埃及', flag: '🇪🇬', currency: 'EGP', localAmount: 999.99, priceText: 'EGP 999.99' },
      { region: 'Japan', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', localAmount: 3000, priceText: '¥3,000' },
      { region: 'Indonesia', regionZh: '印度尼西亚', flag: '🇮🇩', currency: 'IDR', localAmount: 349000, priceText: 'Rp 349,000' },
      { region: 'Canada', regionZh: '加拿大', flag: '🇨🇦', currency: 'CAD', localAmount: 28, priceText: 'C$28.00' },
      { region: 'Türkiye', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', localAmount: 999.99, priceText: '₺999.99' },
      { region: 'United States', regionZh: '美国', flag: '🇺🇸', currency: 'USD', localAmount: 20, priceText: '$20.00', isBaseline: true },
      { region: 'Philippines', regionZh: '菲律宾', flag: '🇵🇭', currency: 'PHP', localAmount: 1290, priceText: '₱1,290.00' },
      { region: 'India', regionZh: '印度', flag: '🇮🇳', currency: 'INR', localAmount: 1999, priceText: '₹1,999' },
      { region: 'Brazil', regionZh: '巴西', flag: '🇧🇷', currency: 'BRL', localAmount: 129.9, priceText: 'R$129.90' },
      { region: 'Eurozone (DE)', regionZh: '欧元区（德）', flag: '🇪🇺', currency: 'EUR', localAmount: 22, priceText: '€22.00' },
      { region: 'United Kingdom', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', localAmount: 20, priceText: '£20.00' },
    ],
  },
  {
    id: 'gemini-advanced',
    service: 'Google Gemini',
    serviceZh: 'Google Gemini',
    plan: 'AI Pro · Monthly',
    planZh: 'AI Pro · 月付',
    vendor: 'Google',
    appStoreId: '6477489729',
    faviconDomain: 'gemini.google.com',
    mark: 'GG',
    webUsPrice: '$19.99/mo',
    prices: [
      { region: 'Indonesia', regionZh: '印度尼西亚', flag: '🇮🇩', currency: 'IDR', localAmount: 309000, priceText: 'Rp 309,000' },
      { region: 'Brazil', regionZh: '巴西', flag: '🇧🇷', currency: 'BRL', localAmount: 96.9, priceText: 'R$96.90' },
      { region: 'Egypt', regionZh: '埃及', flag: '🇪🇬', currency: 'EGP', localAmount: 939.99, priceText: 'EGP 939.99' },
      { region: 'Türkiye', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', localAmount: 869.99, priceText: '₺869.99' },
      { region: 'Philippines', regionZh: '菲律宾', flag: '🇵🇭', currency: 'PHP', localAmount: 1100, priceText: '₱1,100.00' },
      { region: 'Japan', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', localAmount: 2900, priceText: '¥2,900' },
      { region: 'Canada', regionZh: '加拿大', flag: '🇨🇦', currency: 'CAD', localAmount: 26.99, priceText: 'C$26.99' },
      { region: 'United States', regionZh: '美国', flag: '🇺🇸', currency: 'USD', localAmount: 19.99, priceText: '$19.99', isBaseline: true },
      { region: 'Pakistan', regionZh: '巴基斯坦', flag: '🇵🇰', currency: 'PKR', localAmount: 5600, priceText: 'Rs 5,600' },
      { region: 'India', regionZh: '印度', flag: '🇮🇳', currency: 'INR', localAmount: 1950, priceText: '₹1,950' },
      { region: 'Eurozone (DE)', regionZh: '欧元区（德）', flag: '🇪🇺', currency: 'EUR', localAmount: 21.99, priceText: '€21.99' },
      { region: 'United Kingdom', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', localAmount: 18.99, priceText: '£18.99' },
    ],
  },
  {
    id: 'grok-super',
    service: 'Grok',
    serviceZh: 'Grok',
    plan: 'SuperGrok · Monthly',
    planZh: 'SuperGrok · 月付',
    vendor: 'xAI',
    appStoreId: '6670324846',
    faviconDomain: 'grok.com',
    mark: 'GK',
    webUsPrice: '$30/mo',
    prices: [
      { region: 'Türkiye', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', localAmount: 1299.99, priceText: '₺1,299.99' },
      { region: 'Brazil', regionZh: '巴西', flag: '🇧🇷', currency: 'BRL', localAmount: 149.9, priceText: 'R$149.90' },
      { region: 'Indonesia', regionZh: '印度尼西亚', flag: '🇮🇩', currency: 'IDR', localAmount: 499000, priceText: 'Rp 499,000' },
      { region: 'Egypt', regionZh: '埃及', flag: '🇪🇬', currency: 'EGP', localAmount: 1499.99, priceText: 'EGP 1,499.99' },
      { region: 'Canada', regionZh: '加拿大', flag: '🇨🇦', currency: 'CAD', localAmount: 40, priceText: 'C$40.00' },
      { region: 'Philippines', regionZh: '菲律宾', flag: '🇵🇭', currency: 'PHP', localAmount: 1790, priceText: '₱1,790.00' },
      { region: 'Pakistan', regionZh: '巴基斯坦', flag: '🇵🇰', currency: 'PKR', localAmount: 7900, priceText: 'Rs 7,900' },
      { region: 'United States', regionZh: '美国', flag: '🇺🇸', currency: 'USD', localAmount: 30, priceText: '$30.00', isBaseline: true },
      { region: 'Japan', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', localAmount: 5000, priceText: '¥5,000' },
      { region: 'India', regionZh: '印度', flag: '🇮🇳', currency: 'INR', localAmount: 2900, priceText: '₹2,900' },
      { region: 'Eurozone (DE)', regionZh: '欧元区（德）', flag: '🇪🇺', currency: 'EUR', localAmount: 35, priceText: '€35.00' },
      { region: 'United Kingdom', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', localAmount: 30, priceText: '£30.00' },
    ],
  },
  {
    id: 'perplexity-pro',
    service: 'Perplexity',
    serviceZh: 'Perplexity',
    plan: 'Pro · Monthly',
    planZh: 'Pro · 月付',
    vendor: 'Perplexity AI',
    appStoreId: '1668000334',
    faviconDomain: 'perplexity.ai',
    mark: 'PX',
    webUsPrice: '$20/mo',
    prices: [
      { region: 'Canada', regionZh: '加拿大', flag: '🇨🇦', currency: 'CAD', localAmount: 25, priceText: 'C$25.00' },
      { region: 'Pakistan', regionZh: '巴基斯坦', flag: '🇵🇰', currency: 'PKR', localAmount: 4900, priceText: 'Rs 4,900' },
      { region: 'Egypt', regionZh: '埃及', flag: '🇪🇬', currency: 'EGP', localAmount: 999.99, priceText: 'EGP 999.99' },
      { region: 'Japan', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', localAmount: 3000, priceText: '¥3,000' },
      { region: 'Indonesia', regionZh: '印度尼西亚', flag: '🇮🇩', currency: 'IDR', localAmount: 349000, priceText: 'Rp 349,000' },
      { region: 'Türkiye', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', localAmount: 999.99, priceText: '₺999.99' },
      { region: 'United States', regionZh: '美国', flag: '🇺🇸', currency: 'USD', localAmount: 20, priceText: '$20.00', isBaseline: true },
      { region: 'Philippines', regionZh: '菲律宾', flag: '🇵🇭', currency: 'PHP', localAmount: 1290, priceText: '₱1,290.00' },
      { region: 'India', regionZh: '印度', flag: '🇮🇳', currency: 'INR', localAmount: 1999, priceText: '₹1,999' },
      { region: 'Brazil', regionZh: '巴西', flag: '🇧🇷', currency: 'BRL', localAmount: 129.9, priceText: 'R$129.90' },
      { region: 'Eurozone (DE)', regionZh: '欧元区（德）', flag: '🇪🇺', currency: 'EUR', localAmount: 22, priceText: '€22.00' },
      { region: 'United Kingdom', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', localAmount: 20, priceText: '£20.00' },
    ],
  },
];

export const AI_PLANS: AiPlan[] = RAW_PLANS.map(buildPlan);

export function cheapestRegion(plan: AiPlan): AiPlanPrice | null {
  if (!plan.prices.length) return null;
  return plan.prices.reduce((min, p) => (p.cnyApprox < min.cnyApprox ? p : min), plan.prices[0]);
}

export function usBaseline(plan: AiPlan): AiPlanPrice | null {
  return plan.prices.find((p) => p.isBaseline) ?? null;
}

export function highestRegion(plan: AiPlan): AiPlanPrice | null {
  if (!plan.prices.length) return null;
  return plan.prices.reduce((max, p) => (p.cnyApprox > max.cnyApprox ? p : max), plan.prices[0]);
}
