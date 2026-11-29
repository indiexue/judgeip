/* AI 订阅价格对比数据。
   诚实性约束：只有美国官方定价是可以稳定验证的事实；各地区价格随汇率与厂商定价策略频繁变动，
   且多数服务商不公开分地区价目表（通常需要对应地区的支付方式才能看到）。
   因此本表只收录「有公开报道且量级可信」的参考价，页面必须明确标注：
   1) 数据为参考性质，不是实时报价；2) 最后人工核对日期；3) 以官网实际结算为准。 */

export interface AiPlanPrice {
  region: string;
  regionZh: string;
  flag: string;
  currency: string;
  priceText: string;
  /* 人民币参考价（按近期汇率折算的近似值，仅用于横向比较量级） */
  cnyApprox: number;
  /* official = 官网公开定价；reported = 公开报道/用户实测，可能存在出入 */
  confidence: 'official' | 'reported';
}

export interface AiPlan {
  id: string;
  service: string;
  serviceZh: string;
  plan: string;
  planZh: string;
  icon: string;
  prices: AiPlanPrice[];
}

export const PRICING_UPDATED_AT = '2026-11-28';

export const AI_PLANS: AiPlan[] = [
  {
    id: 'chatgpt-plus',
    service: 'ChatGPT Plus',
    serviceZh: 'ChatGPT Plus',
    plan: 'Plus · Monthly',
    planZh: 'Plus · 月付',
    icon: 'openai',
    prices: [
      { region: 'US', regionZh: '美国', flag: '🇺🇸', currency: 'USD', priceText: '$20', cnyApprox: 145, confidence: 'official' },
      { region: 'TR', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', priceText: '≈₺800', cnyApprox: 133, confidence: 'reported' },
      { region: 'IN', regionZh: '印度', flag: '🇮🇳', currency: 'INR', priceText: '≈₹1,999', cnyApprox: 168, confidence: 'reported' },
      { region: 'PH', regionZh: '菲律宾', flag: '🇵🇭', currency: 'PHP', priceText: '≈₱1,100', cnyApprox: 133, confidence: 'reported' },
      { region: 'JP', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', priceText: '≈¥3,000', cnyApprox: 141, confidence: 'reported' },
      { region: 'GB', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', priceText: '≈£20', cnyApprox: 186, confidence: 'reported' },
      { region: 'EU', regionZh: '欧元区', flag: '🇪🇺', currency: 'EUR', priceText: '≈€23', cnyApprox: 178, confidence: 'reported' },
    ],
  },
  {
    id: 'claude-pro',
    service: 'Claude Pro',
    serviceZh: 'Claude Pro',
    plan: 'Pro · Monthly',
    planZh: 'Pro · 月付',
    icon: 'anthropic',
    prices: [
      { region: 'US', regionZh: '美国', flag: '🇺🇸', currency: 'USD', priceText: '$20', cnyApprox: 145, confidence: 'official' },
      { region: 'TR', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', priceText: '≈₺800', cnyApprox: 133, confidence: 'reported' },
      { region: 'IN', regionZh: '印度', flag: '🇮🇳', currency: 'INR', priceText: '≈₹1,999', cnyApprox: 168, confidence: 'reported' },
      { region: 'PH', regionZh: '菲律宾', flag: '🇵🇭', currency: 'PHP', priceText: '≈₱1,150', cnyApprox: 139, confidence: 'reported' },
      { region: 'JP', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', priceText: '≈¥2,900', cnyApprox: 136, confidence: 'reported' },
      { region: 'GB', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', priceText: '≈£18', cnyApprox: 167, confidence: 'reported' },
      { region: 'EU', regionZh: '欧元区', flag: '🇪🇺', currency: 'EUR', priceText: '≈€22', cnyApprox: 170, confidence: 'reported' },
    ],
  },
  {
    id: 'gemini-advanced',
    service: 'Google AI Pro',
    serviceZh: 'Google AI Pro（Gemini）',
    plan: 'AI Pro · Monthly',
    planZh: 'AI Pro · 月付',
    icon: 'google',
    prices: [
      { region: 'US', regionZh: '美国', flag: '🇺🇸', currency: 'USD', priceText: '$19.99', cnyApprox: 145, confidence: 'official' },
      { region: 'TR', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', priceText: '≈₺720', cnyApprox: 120, confidence: 'reported' },
      { region: 'IN', regionZh: '印度', flag: '🇮🇳', currency: 'INR', priceText: '≈₹1,950', cnyApprox: 164, confidence: 'reported' },
      { region: 'ID', regionZh: '印度尼西亚', flag: '🇮🇩', currency: 'IDR', priceText: '≈Rp309,000', cnyApprox: 137, confidence: 'reported' },
      { region: 'JP', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', priceText: '≈¥2,900', cnyApprox: 136, confidence: 'reported' },
      { region: 'GB', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', priceText: '≈£19', cnyApprox: 177, confidence: 'reported' },
    ],
  },
  {
    id: 'grok-super',
    service: 'SuperGrok',
    serviceZh: 'SuperGrok（X）',
    plan: 'SuperGrok · Monthly',
    planZh: 'SuperGrok · 月付',
    icon: 'xai',
    prices: [
      { region: 'US', regionZh: '美国', flag: '🇺🇸', currency: 'USD', priceText: '$30', cnyApprox: 217, confidence: 'official' },
      { region: 'TR', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', priceText: '≈₺1,150', cnyApprox: 191, confidence: 'reported' },
      { region: 'IN', regionZh: '印度', flag: '🇮🇳', currency: 'INR', priceText: '≈₹3,000', cnyApprox: 252, confidence: 'reported' },
      { region: 'JP', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', priceText: '≈¥4,400', cnyApprox: 207, confidence: 'reported' },
      { region: 'GB', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', priceText: '≈£28', cnyApprox: 261, confidence: 'reported' },
      { region: 'EU', regionZh: '欧元区', flag: '🇪🇺', currency: 'EUR', priceText: '≈€33', cnyApprox: 256, confidence: 'reported' },
    ],
  },
  {
    id: 'perplexity-pro',
    service: 'Perplexity Pro',
    serviceZh: 'Perplexity Pro',
    plan: 'Pro · Monthly',
    planZh: 'Pro · 月付',
    icon: 'perplexity',
    prices: [
      { region: 'US', regionZh: '美国', flag: '🇺🇸', currency: 'USD', priceText: '$20', cnyApprox: 145, confidence: 'official' },
      { region: 'TR', regionZh: '土耳其', flag: '🇹🇷', currency: 'TRY', priceText: '≈₺800', cnyApprox: 133, confidence: 'reported' },
      { region: 'IN', regionZh: '印度', flag: '🇮🇳', currency: 'INR', priceText: '≈₹2,000', cnyApprox: 168, confidence: 'reported' },
      { region: 'CA', regionZh: '加拿大', flag: '🇨🇦', currency: 'CAD', priceText: '≈C$27', cnyApprox: 137, confidence: 'reported' },
      { region: 'JP', regionZh: '日本', flag: '🇯🇵', currency: 'JPY', priceText: '≈¥2,950', cnyApprox: 139, confidence: 'reported' },
      { region: 'GB', regionZh: '英国', flag: '🇬🇧', currency: 'GBP', priceText: '≈£20', cnyApprox: 186, confidence: 'reported' },
    ],
  },
];

/* 找出一个套餐里人民币参考价最低的地区（量级对比，非精确排名） */
export function cheapestRegion(plan: AiPlan): AiPlanPrice | null {
  if (!plan.prices.length) return null;
  return plan.prices.reduce((min, p) => (p.cnyApprox < min.cnyApprox ? p : min), plan.prices[0]);
}
