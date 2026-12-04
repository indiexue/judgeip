/**
 * JudgeIP 变现框架配置 —— 默认完全关闭。
 *
 * 设计原则（与 about / privacy / terms 的公开承诺一致）：
 * 1. 默认 enabled=false，全站不渲染任何推广内容，行为与今天完全一致。
 * 2. 启用任何槽位前，必须先把 about.html / terms.html 的「如何赚钱」段落
 *    更新为真实合作说明 —— 代码里 assertMonetizationDisclosure() 会检查，
 *    未更新声明时构建期直接失败。
 * 3. 所有推广内容必须带明显「推广 / Sponsored」标识，不得伪装成检测结果；
 *    佣金关系必须在文案旁公开，文案不得夸大（对标 ipok.io 的自律做法）。
 * 4. 推广内容永远不参与评分计算，不影响任何检测结论。
 *
 * 启用步骤（当真的接到合作时）：
 *   a. 在 slots 中填写合作方信息与链接（带 rel="sponsored nofollow"）；
 *   b. 更新 about.html / en/about.html 与 terms 的商业化段落；
 *   c. 把 enabled 置为 true，逐槽位开启；
 *   d. 跑 pnpm test —— tests/monetization.test.mjs 会校验披露与标识完整性。
 */

export interface SponsorSlot {
  /** 槽位标识，例如 report-sidebar / result-footer */
  id: string;
  /** 是否启用该槽位（总开关 enabled=false 时一律视为关闭） */
  enabled: boolean;
  /** 合作方名称（公开显示） */
  sponsorName: string;
  /** 推广链接，渲染时强制附加 rel="sponsored nofollow" */
  href: string;
  /** 中文文案（必须诚实、不夸大） */
  copyZh: string;
  /** 英文文案 */
  copyEn: string;
  /** 佣金关系披露（必填，显示在文案旁） */
  disclosureZh: string;
  disclosureEn: string;
}

export interface MonetizationConfig {
  /** 总开关。false = 全站零推广（当前状态）。 */
  enabled: boolean;
  slots: SponsorSlot[];
}

export const MONETIZATION: MonetizationConfig = {
  enabled: false,
  slots: [],
};

/** 当前启用的槽位列表（总开关关闭时恒为空数组）。 */
export function activeSponsorSlots(): SponsorSlot[] {
  if (!MONETIZATION.enabled) return [];
  return MONETIZATION.slots.filter((s) => s.enabled);
}

/**
 * 构建期自检：任何槽位启用时，about 页面必须已更新商业化声明。
 * 由 tests/monetization.test.mjs 调用；保持纯函数便于测试。
 */
export function assertMonetizationDisclosure(aboutZh: string, aboutEn: string): void {
  if (!MONETIZATION.enabled) return;
  // 「目前不赚钱」是未商业化状态的声明；启用推广后这句话必须被改写。
  if (aboutZh.includes('目前不赚钱')) {
    throw new Error('monetization enabled but zh about.html still claims 目前不赚钱 — update the disclosure first');
  }
  if (aboutEn.includes('It does not, currently')) {
    throw new Error('monetization enabled but en/about.html still claims "It does not, currently" — update the disclosure first');
  }
  for (const slot of activeSponsorSlots()) {
    if (!slot.disclosureZh || !slot.disclosureEn) {
      throw new Error(`sponsor slot ${slot.id} missing commission disclosure text`);
    }
    if (!slot.sponsorName || !slot.href) {
      throw new Error(`sponsor slot ${slot.id} missing sponsorName or href`);
    }
  }
}
