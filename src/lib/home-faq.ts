import type { SiteLang } from './i18n';
import { SCORE_BASE, SCORE_MAX, SCORE_MIN } from './score-rules';

export interface FaqItem {
  questionZh: string;
  questionEn: string;
  answerZh: string;
  answerEn: string;
  questionJa?: string;
  answerJa?: string;
  questionKo?: string;
  answerKo?: string;
}

export const HOME_FAQS: FaqItem[] = [
  {
    questionZh: 'JudgeIP 的 IP 纯净度评分是如何计算的？',
    questionEn: 'How does JudgeIP calculate the IP purity score?',
    answerZh: `评分从 ${SCORE_BASE} 分起算，按网络类型（住宅、移动、企业、机房/CDN）、是否原生 IP、代理与 VPN 标记、公开黑名单与威胁情报、以及开放端口数量逐项扣分，最终钳制在 ${SCORE_MIN}–${SCORE_MAX} 分区间。每一项加减分和背后的数据源都直接列在结果页与评分规则页中，任何缺失或超时的信誉源不会被默许为安全。`,
    answerEn: `Scoring starts at ${SCORE_BASE} and applies published deductions for network type (residential, mobile, business, datacenter/CDN), native vs geo-announced status, proxy/VPN flags, blocklist and threat feeds, and open ports, clamped to ${SCORE_MIN}–${SCORE_MAX}. Every point and source is shown transparently on the page and in the scoring rules; failed or missing reputation feeds are never treated as clean evidence.`,
  },
  {
    questionZh: '住宅 IP、原生 IP 和机房 IP 有什么区别？',
    questionEn: 'What is the difference between residential, native, and datacenter IPs?',
    answerZh:
      '住宅 IP 属于家庭宽带或移动蜂窝运营商的 ASN，机房 IP 属于云服务商与托管机房；原生 IP 指 RIR（ARIN/RIPE/APNIC 等）注册国家与实际 GeoIP 落地国家一致的地址，广播 IP 则是跨国重新宣告的网段。原生和住宅是两个独立维度：机房段也可以是原生 IP，住宅段也可能被跨区广播。',
    answerEn:
      'Residential IPs belong to consumer broadband or mobile carrier ASNs, whereas datacenter IPs belong to cloud and hosting providers. Native IPs are announced in the same country where their RIR (ARIN/RIPE/APNIC) registered the block, while broadcast (geo-announced) IPs are announced from a different country. Native and residential are independent dimensions.',
  },
  {
    questionZh: '为什么代理已切换到海外，Claude、ChatGPT 或 Gemini 仍提示地区不支持或触发风控？',
    questionEn: 'Why do Claude, ChatGPT, or Gemini still block or flag my session on an overseas proxy?',
    answerZh:
      '常见原因包括：出口落在香港/澳门等不支持地区、多人复用的商业机房或 VPN 段、网页端与 API/登录子域名走了不同节点、IPv6 或 WebRTC STUN 暴露真实公网 IP、本地递归 DNS 落回国内，以及浏览器时区/语言与出口地明显冲突。可在 JudgeIP 使用 Claude 检测、GPT/Gemini 检测与 6 项环境体检逐一核对。',
    answerEn:
      'Common causes include unsupported regions such as Hong Kong or Macau, shared datacenter or commercial VPN subnets, split routing where web and API/auth subdomains exit through different nodes, IPv6 or WebRTC STUN leaks, domestic DNS resolvers, and browser time zone or language mismatches. You can verify each signal with the Claude, GPT/Gemini, and 6-point environment checkup tools.',
  },
  {
    questionZh: 'JudgeIP 是否提供免密钥的终端 CLI、JSON API 或 AI Agent MCP 接口？',
    questionEn: 'Does JudgeIP offer a keyless CLI, JSON API, or MCP server for AI agents?',
    answerZh:
      '提供。终端可直接运行 curl -sL judgeip.com 或 curl -sL judgeip.com/8.8.8.8 获取纯文本报告；程序调用可请求 /api/ipinfo?ip=8.8.8.8 获取完整 JSON，也可通过 /mcp 接入 Streamable HTTP MCP 服务供 Claude、Cursor 等 Agent 直接调用，无需 API Key。',
    answerEn:
      'Yes. Run curl -sL judgeip.com or curl -sL judgeip.com/8.8.8.8 for a plain-text terminal report, call /api/ipinfo?ip=8.8.8.8 for structured JSON, or connect AI clients such as Claude and Cursor to the keyless Streamable HTTP MCP endpoint at /mcp.',
  },
  {
    questionZh: '查询结果里的数据来自哪里？为什么不同 IP 库显示的归属城市不一致？',
    questionEn: 'Where does JudgeIP get its data, and why do geolocation databases disagree on cities?',
    answerZh:
      'JudgeIP 实时聚合 Cloudflare 边缘元数据、官方 RIR RDAP、RIPEstat BGP、ipinfo、IPAPI.is、Spamhaus/DNSBL、Shodan InternetDB 等多路公开数据源，并列明每一路的状态与耗时。不同定位库更新节奏和路由采集点不同，城市级偏差属正常现象，因此 JudgeIP 同时展示多库定位对比与权威 RIR 注册国供交叉核验。',
    answerEn:
      'JudgeIP aggregates Cloudflare edge metadata, authoritative RIR RDAP, RIPEstat BGP, ipinfo, IPAPI.is, Spamhaus/DNSBL, and Shodan InternetDB in real time and reports every source status. Because geolocation vendors refresh at different cadences, city-level disagreements are common—JudgeIP surfaces multi-database geo comparisons alongside authoritative RIR registration data.',
  },
];

export function faqForLang(item: FaqItem, lang: SiteLang): { question: string; answer: string } {
  if (lang === 'zh') return { question: item.questionZh, answer: item.answerZh };
  if (lang === 'ja' && item.questionJa && item.answerJa) {
    return { question: item.questionJa, answer: item.answerJa };
  }
  if (lang === 'ko' && item.questionKo && item.answerKo) {
    return { question: item.questionKo, answer: item.answerKo };
  }
  return { question: item.questionEn, answer: item.answerEn };
}

export function buildFaqLd(items: FaqItem[], lang: SiteLang, pageUrl: string): Record<string, unknown> {
  return {
    '@type': 'FAQPage',
    '@id': `${pageUrl}#faq`,
    mainEntity: items.map((item) => {
      const { question, answer } = faqForLang(item, lang);
      return {
        '@type': 'Question',
        name: question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: answer,
        },
      };
    }),
  };
}
