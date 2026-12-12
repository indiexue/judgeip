import type { FaqItem } from './home-faq';

export const TOOL_FAQS: Record<string, FaqItem> = {
  '/claude': {"questionZh":"环境分和网络分怎么区别？","answerZh":"环境分来自浏览器信号。网络风险分为 100 减 IP 纯净度分。","questionEn":"How do environment and network scores differ?","answerEn":"The environment score uses browser signals. Network risk is 100 minus the IP purity score."},
  '/compare': {"questionZh":"能比较 IPv4 和 IPv6 吗？","answerZh":"可以混合输入 IPv4 和 IPv6。比较时请核对各地址的数据覆盖。","questionEn":"Can I mix IPv4 and IPv6?","answerEn":"Yes. Review the available evidence for each address because coverage can differ."},
  '/platforms': {"questionZh":"达标是否表示平台会接受？","answerZh":"这是 JudgeIP 根据可见网络证据给出的参考。平台有自己的规则。","questionEn":"Does meeting the threshold guarantee acceptance?","answerEn":"The result summarizes evidence under JudgeIP’s rules. Platforms apply their own policies."},
  '/api-docs': {"questionZh":"需要 API 密钥吗？","answerZh":"公开 API、CLI 和 MCP 免密钥。部分查询有限流。","questionEn":"Do I need an API key?","answerEn":"The public API, CLI and MCP are keyless. Rate limits apply to some lookups."},
  '/card': {"questionZh":"可以隐去地址再分享吗？","answerZh":"验货单支持脱敏显示和 PNG 导出。","questionEn":"Can I mask the IP before sharing?","answerEn":"The receipt supports masked display and PNG export."},
  '/check': {"questionZh":"检测是否能确认平台资格？","answerZh":"页面呈现可观察的浏览器和出口信号。平台资格由其官方政策决定。","questionEn":"Can the check confirm service eligibility?","answerEn":"It presents observable browser and network signals. Eligibility depends on the platform’s policy."},
  '/webrtc': {"questionZh":"WebRTC 会显示哪些地址？","answerZh":"页面会列出浏览器返回的候选地址。地址类型取决于浏览器策略与网络。","questionEn":"What does WebRTC show?","answerEn":"It reports candidates exposed by the browser. Candidate types depend on browser policy and network conditions."},
  '/dnsleak': {"questionZh":"DNS 出口与网页出口为何不同？","answerZh":"递归解析服务器与 HTTP 请求可经过不同网络。","questionEn":"Why can DNS and browser egress differ?","answerEn":"Recursive lookup traffic and HTTP requests can take different paths."},
  '/fingerprint': {"questionZh":"指纹检查会列出什么？","answerZh":"页面显示当前浏览器可观察的时区、语言、字体、Canvas 与 WebGL 信号。","questionEn":"What does the fingerprint check show?","answerEn":"It reports observable time zone, language, fonts, Canvas and WebGL signals."},
  '/headers': {"questionZh":"这些请求头是谁看到的？","answerZh":"页面显示 JudgeIP 接入节点收到的请求元数据。其他服务的观察结果可能不同。","questionEn":"Who sees the displayed request headers?","answerEn":"The page reports metadata received at the JudgeIP edge. Other services may observe different values."},
  '/ip-calc': {"questionZh":"能处理 IPv6 吗？","answerZh":"可用地址或 CIDR 核对对应地址范围。","questionEn":"Can I calculate IPv6 ranges?","answerEn":"The calculator supports IPv6 addresses and CIDR ranges."},
  '/whois': {"questionZh":"注册数据能证明出口位置吗？","answerZh":"注册数据描述地址分配和登记组织。请另行核对定位库结果。","questionEn":"Does registry data prove the exit location?","answerEn":"Registry data identifies address allocation and registration. Check geolocation evidence separately."},
};
