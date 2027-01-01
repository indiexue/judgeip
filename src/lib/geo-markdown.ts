/**
 * AI / GEO Markdown renderers backed by JudgeIP's live source-of-truth modules
 * (`score-rules.ts`, `data-sources.ts`, `guides.ts`, `mcp.ts`, `asn-intelligence.ts`).
 *
 * Every `.md` endpoint and `/llms.txt` stays synchronized automatically whenever
 * rules, sources, tools, guides or ASN counts change.
 */
import type { Lang } from './i18n';
import { localePath } from './i18n';
import { KNOWN_ASN_PROFILES } from './asn-intelligence';
import {
  CACHE_COMPLETE_MINUTES,
  CACHE_MAX_ENTRIES,
  CACHE_PARTIAL_SECONDS,
  GEO_SOURCES,
  REPORT_SOURCES,
} from './data-sources';
import { GUIDES, type GuideMeta } from './guides';
import { hasAsianLocales } from './seo-locales';
import { MCP_COMPARE_MAX, MCP_PROTOCOL_VERSIONS, MCP_TOOLS } from './mcp';
import { RATE_LIMITS } from './rate-limit';
import {
  COVERAGE_CAPS,
  MANY_PORTS_THRESHOLD,
  REPUTATION_CAPS,
  SCORE_BASE,
  SCORE_GRADES,
  SCORE_MAX,
  SCORE_MIN,
  SCORE_RULES,
  formatDelta,
} from './score-rules';

export const MD_HEADERS: Record<string, string> = {
  'Content-Type': 'text/markdown; charset=utf-8',
  'Cache-Control': 'public, max-age=3600',
  'Access-Control-Allow-Origin': '*',
};

const ORIGIN = 'https://judgeip.com';

function urlOf(path: string, lang: Lang): string {
  return `${ORIGIN}${localePath(path, lang)}`;
}

/**
 * Render `/llms-full.txt` with the complete site, guide, API and MCP reference.
 */
export function renderLlmsFullTxt(): string {
  const asnCount = Object.keys(KNOWN_ASN_PROFILES).length;
  const guideLines = GUIDES.map(
    (g) =>
      `- [${g.titleEn}](${ORIGIN}/en/guides/${g.slug}) ([中文](${ORIGIN}/guides/${g.slug}), [EN Markdown](${ORIGIN}/en/guides/${g.slug}.md), [中文 Markdown](${ORIGIN}/guides/${g.slug}.md)${hasAsianLocales('/guides/' + g.slug) ? `, [日本語](${ORIGIN}/ja/guides/${g.slug}), [한국어](${ORIGIN}/ko/guides/${g.slug})` : ''}): ${g.summaryEn ?? g.descEn}`,
  ).join('\n');

  return `# JudgeIP

> JudgeIP (https://judgeip.com) is an evidence-backed IP purity, geolocation, ASN, residential/native status, proxy/VPN/Tor, DNS/WebRTC leak, split-routing and AI access diagnostic platform. Every score deduction exposes the raw upstream fields that triggered it — no login, no API key required for the CLI, JSON API or remote MCP server at \`POST ${ORIGIN}/mcp\` (tools: ${MCP_TOOLS.map((tool) => `\`${tool.name}\``).join(', ')}) for AI agents.
> 中文简介：JudgeIP 是基于可核验原始证据的 IP 纯净度检测、多库定位、原生/住宅 IP 识别、AI 平台风控（Claude / ChatGPT / Gemini）、DNS/WebRTC 泄漏与分流诊断平台，支持免密钥 CLI、JSON API 与远程 MCP Server（\`POST ${ORIGIN}/mcp\`；工具：${MCP_TOOLS.map((tool) => `\`${tool.name}\``).join('、')}），供 AI Agent 调用。
> Short index: [llms.txt](${ORIGIN}/llms.txt)

## Key Facts & Citeable Definitions

- **Scoring scale**: ${SCORE_MIN}–${SCORE_MAX} (base score ${SCORE_BASE}, grades A+ ≥ 90, A ≥ 80, B ≥ 68, C ≥ 50, D ≥ 30, F < 30).
- **Evidence-first model**: Every deduction in \`factors[]\` carries \`evidence[]\` listing the exact upstream \`source\`, \`field\`, and raw \`value\`. Missing or timed-out upstream feeds are never treated as "clean"; incomplete reputation coverage caps the maximum score (${COVERAGE_CAPS.limited} when limited, ${COVERAGE_CAPS.unavailable} when unavailable).
- **Native IP vs Geo-announced (Broadcast) IP**: JudgeIP classifies an IP as Native when the RIR WHOIS/RDAP registered country matches the multi-source geolocated country *and* the RDAP netblock registrant address resides in the same country (CDN networks are neutral).
- **Residential vs Hosting classification**: Cross-validated across ${asnCount}+ curated ASN profiles, PeeringDB network type, operator keywords, and weighted voting across ipapi.is, ipquery.io, and proxycheck.io. Self-declared ISP claims that conflict with independent hosting/bot signals trigger an explicit ASN Conflict flag.
- **Bilingual URLs**: Default language is Simplified Chinese (\`/\`); English pages live under \`/en\` (e.g., \`https://judgeip.com/en/scoring\`).

## Citation Caveats

- A high JudgeIP score (or zero blocklist hits) means no deductions appeared in the queried public feeds; it does **not** guarantee acceptance by any third-party platform (Anthropic, OpenAI, Google, TikTok, PayPal, Stripe, etc.).
- IPv4-only feeds (Shodan InternetDB, SpamCop, DroneBL, Barracuda, UCEPROTECT, IPsum) do not cover IPv6 addresses; IPv6 reports omit a composite score when IPv4-only inputs are missing.
- Live IP lookups at \`/ip/<ip>\` and \`/api/ipinfo\` reflect real-time upstream responses and should not be cited as permanent facts for dynamic residential ranges.

## Plain-Markdown Documentation (AI-Friendly)

- [Scoring Rules (Markdown)](${ORIGIN}/scoring.md) · [English](${ORIGIN}/en/scoring.md)
- [Data Sources & Freshness (Markdown)](${ORIGIN}/data.md) · [English](${ORIGIN}/en/data.md)
- [CLI, JSON API & MCP Reference (Markdown)](${ORIGIN}/api-docs.md) · [English](${ORIGIN}/en/api-docs.md)
- [Troubleshooting Guides Index (Markdown)](${ORIGIN}/guides.md) · [English](${ORIGIN}/en/guides.md)

## Quick CLI, JSON API & MCP Usage

- Visitor IP (plain text): \`curl -sL https://judgeip.com\` or \`curl -s https://judgeip.com/ip\`
- Edge metadata JSON (no upstream lookup): \`curl -s https://judgeip.com/json\`
- Plain-text full IP report: \`curl -sL https://judgeip.com/8.8.8.8\` (English: \`curl -sL https://judgeip.com/en/8.8.8.8\`)
- Full JSON IP report: \`GET https://judgeip.com/api/ipinfo?ip=8.8.8.8&lang=en\`
- Public aggregate JSON: \`GET /api/stats\`, \`GET /api/env-check/count\`, and \`GET /api/source-stats\`.
- [OpenAPI 3.1](${ORIGIN}/openapi.json) · [APIs.json](${ORIGIN}/apis.json) · [API documentation](${ORIGIN}/api-docs)
- Streamable HTTP MCP server: \`POST https://judgeip.com/mcp\` (tools: ${MCP_TOOLS.map((m) => `\`${m.name}\``).join(', ')}; protocol versions: ${MCP_PROTOCOL_VERSIONS.join(', ')})

## Core Diagnostics & IP Tools

- [IP Purity & Evidence Check](${ORIGIN}/) ([EN](${ORIGIN}/en)): Instant IP lookup with 5–99 purity score, ASN, Dual-ISP, RIR origin, multi-DB geolocation, BGP/RPKI and DNSBL evidence.
- [My Egress (9-Channel Summary)](${ORIGIN}/egress) ([EN](${ORIGIN}/en/egress)): China direct, international, IPv4/IPv6, WebRTC, DNS and AI exit summary.
- [Platform IP Check](${ORIGIN}/platforms) ([EN](${ORIGIN}/en/platforms)): JudgeIP's evidence-based guidance for services such as PayPal, Stripe, TikTok and Amazon.
- [Environment Checkup (6-Point Audit)](${ORIGIN}/check) ([EN](${ORIGIN}/en/check)): IP type, WebRTC, DNS region, timezone/language, automation flags and AI reachability.
- [Compare Up to 6 IPs](${ORIGIN}/compare) ([EN](${ORIGIN}/en/compare)): Side-by-side purity score and factor diff.
- [Native IP Check](${ORIGIN}/native-ip) ([EN](${ORIGIN}/en/native-ip), [日本語](${ORIGIN}/ja/native-ip), [한국어](${ORIGIN}/ko/native-ip)): RIR registry country vs geolocation country scoring.
- [Residential IP Check](${ORIGIN}/residential-ip) ([EN](${ORIGIN}/en/residential-ip), [日本語](${ORIGIN}/ja/residential-ip), [한국어](${ORIGIN}/ko/residential-ip)): ISP/residential vs hosting/VPS verification.
- [TikTok IP Check](${ORIGIN}/tiktok-ip) ([EN](${ORIGIN}/en/tiktok-ip), [日本語](${ORIGIN}/ja/tiktok-ip), [한국어](${ORIGIN}/ko/tiktok-ip)): Residential native weight plus browser timezone and language comparison.

## AI Access & Risk Diagnostics

- [Claude Environment Check](${ORIGIN}/claude) ([EN](${ORIGIN}/en/claude), [日本語](${ORIGIN}/ja/claude), [한국어](${ORIGIN}/ko/claude)): Educational self-audit with 10 browser signals and a separate IP network score.
- [GPT · Codex Check](${ORIGIN}/gpt) ([EN](${ORIGIN}/en/gpt)): Separate exit checks for chatgpt.com, auth.openai.com and api.openai.com.
- [Gemini · AI Studio Check](${ORIGIN}/gemini) ([EN](${ORIGIN}/en/gemini)): Tests Gemini Web, AI Studio, Gemini API, NotebookLM and Google Labs exits.
- [AI Access Check](${ORIGIN}/ai) ([EN](${ORIGIN}/en/ai)): Multi-provider exit check for OpenAI, Anthropic, Google, xAI and Cursor.
- [AI Subscription Pricing Comparison](${ORIGIN}/pricing) ([EN](${ORIGIN}/en/pricing)): Regional pricing comparison for major AI plans.

## Leak, Routing & Network Tools

- [Split Routing Test (34 Sites)](${ORIGIN}/split) ([EN](${ORIGIN}/en/split)): Actual egress IP seen by 34 China and international websites.
- [Connectivity Latency (44 Sites)](${ORIGIN}/connectivity) ([EN](${ORIGIN}/en/connectivity)): China direct vs global and AI site reachability and RTT.
- [WebRTC Leak Test](${ORIGIN}/webrtc) ([EN](${ORIGIN}/en/webrtc), [日本語](${ORIGIN}/ja/webrtc), [한국어](${ORIGIN}/ko/webrtc)): STUN ICE candidate public and local IP exposure.
- [DNS Leak Test](${ORIGIN}/dnsleak) ([EN](${ORIGIN}/en/dnsleak), [日本語](${ORIGIN}/ja/dnsleak), [한국어](${ORIGIN}/ko/dnsleak)): Authoritative recursive DNS resolver ownership and region.
- [DNS Poisoning Check](${ORIGIN}/dns-check) ([EN](${ORIGIN}/en/dns-check)): DoH baseline vs multi-region DNS resolution.
- [Browser Fingerprint](${ORIGIN}/fingerprint) ([EN](${ORIGIN}/en/fingerprint)): Canvas, WebGL, timezone, fonts and consistency signals.
- [HTTP Headers & TLS](${ORIGIN}/headers) ([EN](${ORIGIN}/en/headers)): Raw request headers, Client Hints and proxy header inspection.
- [Cloudflare Edge & WARP](${ORIGIN}/cloudflare) ([EN](${ORIGIN}/en/cloudflare)): Edge colo, Turnstile and WARP check.
- [CDN Hit Nodes](${ORIGIN}/cdn) ([EN](${ORIGIN}/en/cdn)): Edge node hits across major global CDNs.
- [Global Ping](${ORIGIN}/ping) ([EN](${ORIGIN}/en/ping)) · [Global MTR](${ORIGIN}/mtr) ([EN](${ORIGIN}/en/mtr)) · [Speed Test](${ORIGIN}/speedtest) ([EN](${ORIGIN}/en/speedtest))
- [Whois / RDAP](${ORIGIN}/whois) ([EN](${ORIGIN}/en/whois)) · [ASN Directory (${asnCount}+ ASNs)](${ORIGIN}/asn) ([EN](${ORIGIN}/en/asn)) · [DNS & DNSBL](${ORIGIN}/dns-tools) ([EN](${ORIGIN}/en/dns-tools)) · [CIDR Calculator](${ORIGIN}/ip-calc) ([EN](${ORIGIN}/en/ip-calc))
- [IP Share Card](${ORIGIN}/card) ([EN](${ORIGIN}/en/card)) · [Video Spec Check](${ORIGIN}/video-check) ([EN](${ORIGIN}/en/video-check)) · [Service Status](${ORIGIN}/status) ([EN](${ORIGIN}/en/status)) · [All Tools](${ORIGIN}/tools) ([EN](${ORIGIN}/en/tools))

## Engineering Guides (${GUIDES.length} Bilingual Guides)

- [Guide Index](${ORIGIN}/guides) ([EN](${ORIGIN}/en/guides))
- Japanese: [IP tools](${ORIGIN}/ja) · [Claude](${ORIGIN}/ja/claude) · [Compare](${ORIGIN}/ja/compare) · [Guides](${ORIGIN}/ja/guides)
- Korean: [IP tools](${ORIGIN}/ko) · [Claude](${ORIGIN}/ko/claude) · [Compare](${ORIGIN}/ko/compare) · [Guides](${ORIGIN}/ko/guides)

${guideLines}

## Reference & Policies

- [Scoring Rules](${ORIGIN}/scoring) ([EN](${ORIGIN}/en/scoring))
- [Data Sources & Freshness](${ORIGIN}/data) ([EN](${ORIGIN}/en/data))
- [API, CLI & MCP Docs](${ORIGIN}/api-docs) ([EN](${ORIGIN}/en/api-docs))
- [About](${ORIGIN}/about) · [Contact (hi@judgeip.com)](${ORIGIN}/contact) · [Privacy](${ORIGIN}/privacy) · [Terms](${ORIGIN}/terms)
- [XML Sitemap](${ORIGIN}/sitemap.xml)
`;
}

/** Render the short discovery index and link to the complete reference. */
export function renderLlmsTxt(): string {
  return `# JudgeIP

> JudgeIP provides evidence-backed IP purity checks, geolocation, ASN, residential/native status, proxy/VPN, blocklist and DNS/WebRTC leak diagnostics in Chinese, English, Japanese and Korean. Keyless JSON API and remote MCP server (${MCP_TOOLS.map((tool) => `\`${tool.name}\``).join(', ')}) are available for AI agents.

## Full reference

- [Complete site, guide, API and MCP reference](${ORIGIN}/llms-full.txt)

## Main pages

- [IP Check](${ORIGIN}/) · [English](${ORIGIN}/en)
- [Guides](${ORIGIN}/guides) · [English](${ORIGIN}/en/guides)
- [Scoring rules](${ORIGIN}/scoring) · [Data sources](${ORIGIN}/data) · [API documentation](${ORIGIN}/api-docs)

## Long-tail diagnostics

- [WebRTC leak test](${ORIGIN}/webrtc) · [EN](${ORIGIN}/en/webrtc) · [日本語](${ORIGIN}/ja/webrtc) · [한국어](${ORIGIN}/ko/webrtc)
- [DNS leak test](${ORIGIN}/dnsleak) · [EN](${ORIGIN}/en/dnsleak) · [日本語](${ORIGIN}/ja/dnsleak) · [한국어](${ORIGIN}/ko/dnsleak)
- [Residential IP check](${ORIGIN}/residential-ip) · [EN](${ORIGIN}/en/residential-ip) · [日本語](${ORIGIN}/ja/residential-ip) · [한국어](${ORIGIN}/ko/residential-ip)
- [Native IP check](${ORIGIN}/native-ip) · [EN](${ORIGIN}/en/native-ip) · [日本語](${ORIGIN}/ja/native-ip) · [한국어](${ORIGIN}/ko/native-ip)
- [TikTok IP check](${ORIGIN}/tiktok-ip) · [EN](${ORIGIN}/en/tiktok-ip) · [日本語](${ORIGIN}/ja/tiktok-ip) · [한국어](${ORIGIN}/ko/tiktok-ip)
- [Claude environment check](${ORIGIN}/claude) · [EN](${ORIGIN}/en/claude) · [日本語](${ORIGIN}/ja/claude) · [한국어](${ORIGIN}/ko/claude)

## API and MCP

- JSON IP lookup: \`GET ${ORIGIN}/api/ipinfo?ip=8.8.8.8&lang=en\`
- MCP endpoint: \`POST ${ORIGIN}/mcp\` · Tools: ${MCP_TOOLS.map((tool) => `\`${tool.name}\``).join(', ')}
- [OpenAPI](${ORIGIN}/openapi.json) · [XML sitemap](${ORIGIN}/sitemap.xml)

## Japanese and Korean

- [日本語トップ](${ORIGIN}/ja) · [日本語ガイド](${ORIGIN}/ja/guides)
- [한국어 홈](${ORIGIN}/ko) · [한국어 가이드](${ORIGIN}/ko/guides)
`;
}

export function renderScoringMd(lang: Lang): string {
  const en = lang === 'en';
  const lines: string[] = [
    en ? '# JudgeIP IP Scoring Rules' : '# JudgeIP IP 评分规则',
    '',
    en
      ? `> Canonical page: ${urlOf('/scoring', lang)}`
      : `> 正式页面：${urlOf('/scoring', lang)}`,
    '',
    en
      ? `Every public IP starts at **${SCORE_BASE}**. Rules below add or subtract points before coverage and severity caps, clamped to **${SCORE_MIN}–${SCORE_MAX}**. Every factor in a report includes the exact upstream \`evidence[]\` records that triggered it.`
      : `每个公网 IP 从 **${SCORE_BASE} 分**起算，按下列规则加减并应用证据覆盖与严重度上限，最终分数限制在 **${SCORE_MIN}–${SCORE_MAX}**。每项评分因子均附带可核对的上游原始 \`evidence[]\`。`,
    '',
    en ? '## Score Factors' : '## 加减分项',
  ];

  for (const rule of SCORE_RULES) {
    lines.push('', `### ${rule.label[lang]} (\`${rule.key}\`)`, '');
    lines.push(en ? '| Condition | Points |' : '| 条件 | 分值 |');
    lines.push('| --- | ---: |');
    for (const row of rule.rows) {
      lines.push(`| ${row.when[lang]} | ${formatDelta(row.delta)} |`);
    }
    lines.push(
      '',
      `${en ? '**Basis**: ' : '**判断依据**：'}${rule.basis[lang]}`,
      `${en ? '**Sources**: ' : '**数据来源**：'}${rule.sources.map((s) => (typeof s === 'string' ? s : s[lang])).join(en ? ', ' : '、')}`,
    );
  }

  lines.push(
    '',
    en ? '## Grades & Caps' : '## 等级与上限',
    '',
    en ? '| Grade | Score Range |' : '| 等级 | 分数区间 |',
    '| --- | --- |',
  );
  SCORE_GRADES.forEach((g, i) => {
    const hi = i === 0 ? SCORE_MAX : SCORE_GRADES[i - 1].min - 1;
    const lo = Math.max(g.min, SCORE_MIN);
    lines.push(`| ${g.grade} | ${lo}–${hi} |`);
  });

  lines.push(
    '',
    en
      ? `- **Reputation coverage caps**: complete ≤ ${COVERAGE_CAPS.complete}, limited ≤ ${COVERAGE_CAPS.limited}, unavailable ≤ ${COVERAGE_CAPS.unavailable}.`
      : `- **信誉证据覆盖上限**：完整 ≤ ${COVERAGE_CAPS.complete}，部分缺失 ≤ ${COVERAGE_CAPS.limited}，信誉源不可用 ≤ ${COVERAGE_CAPS.unavailable}。`,
    en
      ? `- **Severity caps**: moderate abuse ≤ ${REPUTATION_CAPS.moderate}, severe abuse ≤ ${REPUTATION_CAPS.severe}.`
      : `- **严重度上限**：中度风险 ≤ ${REPUTATION_CAPS.moderate}，重度风险 ≤ ${REPUTATION_CAPS.severe}。`,
    en
      ? `- **Open ports threshold**: > ${MANY_PORTS_THRESHOLD} open ports in Shodan InternetDB.`
      : `- **多开放端口阈值**：Shodan InternetDB 记录超过 ${MANY_PORTS_THRESHOLD} 个开放端口。`,
    '',
  );

  return lines.join('\n');
}

export function renderDataMd(lang: Lang): string {
  const en = lang === 'en';
  const asnCount = Object.keys(KNOWN_ASN_PROFILES).length;
  const lines: string[] = [
    en ? '# JudgeIP Data Sources & Freshness' : '# JudgeIP 数据来源与更新频率',
    '',
    en ? `> Canonical page: ${urlOf('/data', lang)}` : `> 正式页面：${urlOf('/data', lang)}`,
    '',
    en
      ? `JudgeIP aggregates public registry, routing, geolocation and threat intelligence sources on demand without maintaining a proprietary closed IP database. The shipped curated ASN table currently covers **${asnCount} ASNs** across major cloud providers, CDNs, residential ISPs, mobile carriers and commercial VPNs.`
      : `JudgeIP 不维护封闭私有 IP 库，而是实时聚合公开注册局、路由、多源地理库与威胁情报。随代码发布的精选 ASN 表目前覆盖 **${asnCount} 个高频 ASN**（大厂云机房、CDN、家宽运营商、移动蜂窝与商业 VPN）。`,
    '',
    en ? '## IP Report Upstream Sources' : '## IP 报告上游数据源',
    '',
    en
      ? '| Source | Provides | Coverage | Freshness | Timeout |'
      : '| 来源 | 提供字段 | 覆盖范围 | 更新频率 | 超时 |',
    '| --- | --- | --- | --- | ---: |',
  ];

  for (const s of REPORT_SOURCES) {
    const tmo = s.timeoutMs > 0 ? `${(s.timeoutMs / 1000).toFixed(1)}s` : '—';
    lines.push(`| [${s.name}](${s.url}) | ${s.provides[lang]} | ${s.scope[lang]} | ${s.freshness[lang]} | ${tmo} |`);
  }

  lines.push(
    '',
    en ? '## Multi-Database Geolocation Comparison' : '## 多库地理定位对比源',
    '',
    ...GEO_SOURCES.map((g) => `- [${g.name}](${g.url})`),
    '',
    en ? '## Caching Policy' : '## 缓存策略',
    '',
    en
      ? `- Complete lookups: cached up to **${CACHE_COMPLETE_MINUTES} minutes** per edge isolate (max ${CACHE_MAX_ENTRIES} entries).`
      : `- 完整查询结果：单边缘节点最多缓存 **${CACHE_COMPLETE_MINUTES} 分钟**（上限 ${CACHE_MAX_ENTRIES} 条）。`,
    en
      ? `- Partial lookups (some upstreams timed out): cached **${CACHE_PARTIAL_SECONDS} seconds** so retries recover quickly.`
      : `- 部分缺失结果（有上游超时）：仅缓存 **${CACHE_PARTIAL_SECONDS} 秒**，便于迅速重试补全。`,
    '',
  );

  return lines.join('\n');
}

export function renderApiDocsMd(lang: Lang): string {
  const en = lang === 'en';
  const lines: string[] = [
    en ? '# JudgeIP CLI, JSON API & MCP Reference' : '# JudgeIP CLI、JSON API 与 MCP 接入文档',
    '',
    en ? `> Canonical page: ${urlOf('/api-docs', lang)}` : `> 正式页面：${urlOf('/api-docs', lang)}`,
    '',
    en
      ? 'All endpoints below are free and keyless. Rate limits apply per client IP.'
      : '以下接口全部免费且无需注册或 API Key，按客户端 IP 限流。',
    '',
    en ? '## HTTP & CLI Endpoints' : '## HTTP 与 CLI 端点',
    '',
    en ? '| Endpoint | Format | Purpose |' : '| 端点 | 返回格式 | 说明 |',
    '| --- | --- | --- |',
    `| \`GET /\` (CLI UA) | text/plain | ${en ? 'Visitor egress IP (`curl -sL judgeip.com`)' : '命令行客户端直接返回本机出口 IP（`curl -sL judgeip.com`）'} |`,
    `| \`GET /ip\` | text/plain | ${en ? 'Visitor IP for any client (CORS enabled)' : '任意客户端返回纯文本出口 IP（支持 CORS）'} |`,
    `| \`GET /json\` | application/json | ${en ? 'Visitor IP + Cloudflare edge ASN/country/city/timezone (no upstream lookup)' : '本机 IP 与边缘 ASN/国家/城市/时区（不请求外部上游）'} |`,
    `| \`GET /<ip>\` (CLI UA) | text/plain | ${en ? 'Full plain-text report for `<ip>` (`/en/<ip>` for English)' : '指定 IP 的纯文本深度报告与加减分明细（英文用 `/en/<ip>`）'} |`,
    `| \`GET /api/ipinfo?ip=<ip>&lang=en\` | application/json | ${en ? 'Full structured report matching the web UI (`score`, `grade`, `factors[]`, `evidence[]`)' : '与网页端一致的完整 JSON 报告（含 `score`、`grade`、`factors[]`、`evidence[]`）'} |`,
    `| \`GET /api/compare?ips=1.1.1.1,8.8.8.8\` | application/json | ${en ? 'Side-by-side comparison for multiple IPs' : '多 IP 并排评分与因子对比'} |`,
    `| \`POST /mcp\` | JSON-RPC 2.0 | ${en ? `Stateless Streamable HTTP MCP server (${MCP_PROTOCOL_VERSIONS.join(', ')})` : `无状态 Streamable HTTP MCP 服务（协议版本 ${MCP_PROTOCOL_VERSIONS.join(' / ')}）`} |`,
    '',
    en ? '## MCP Tools (`POST https://judgeip.com/mcp`)' : '## MCP 工具清单（`POST https://judgeip.com/mcp`）',
    '',
  ];

  for (const tool of MCP_TOOLS) {
    lines.push(`### \`${tool.name}\` — ${tool.title}`, '', tool.description, '');
  }

  lines.push(
    en ? '## Rate Limits' : '## 限流配额',
    '',
    en ? '| Bucket | Limit | Window |' : '| 桶 | 上限 | 窗口 |',
    '| --- | ---: | ---: |',
    ...Object.entries(RATE_LIMITS).map(([k, limit]) => `| \`${k}\` | ${limit} | 60s |`),
    '',
    en
      ? `MCP \`compare_ips\` accepts 2–${MCP_COMPARE_MAX} IP addresses per request.`
      : `MCP \`compare_ips\` 单次支持 2–${MCP_COMPARE_MAX} 个 IP 地址。`,
    '',
  );

  return lines.join('\n');
}

export function renderGuidesIndexMd(lang: Lang): string {
  const en = lang === 'en';
  const lines: string[] = [
    en ? '# JudgeIP Troubleshooting Guides' : '# JudgeIP 深度排障指南',
    '',
    en ? `> Canonical page: ${urlOf('/guides', lang)}` : `> 正式页面：${urlOf('/guides', lang)}`,
    '',
    en
      ? 'Verifiable network engineering guides covering IP reputation, native vs broadcast ranges, AI region risk signals, WebRTC/DNS leaks and terminal AI CLI split routing.'
      : '可亲自用工具复现与验证的网络工程指南：住宅/机房 IP、原生/广播段、Claude/ChatGPT/Gemini 风控排查、WebRTC/DNS 泄漏与终端 AI CLI 分流。',
    '',
  ];

  for (const g of GUIDES) {
    const title = en ? g.titleEn : g.titleZh;
    const desc = en ? g.descEn : g.descZh;
    const mdUrl = `${ORIGIN}${localePath(`/guides/${g.slug}.md`, lang)}`;
    const htmlUrl = urlOf(`/guides/${g.slug}`, lang);
    lines.push(
      `## [${title}](${htmlUrl})`,
      '',
      `- ${en ? 'Markdown' : '纯文本 Markdown'}：${mdUrl}`,
      `- ${en ? 'Published / Updated' : '发布 / 更新'}：${g.datePublished} / ${g.dateModified} · ${en ? `${g.readMin} min read` : `约 ${g.readMin} 分钟阅读`}`,
      '',
      desc,
      '',
    );
  }

  return lines.join('\n');
}

/**
 * Lightweight, deterministic HTML-to-Markdown converter tailored for JudgeIP's
 * structured guide snippets (h1-h3, p, ul/ol/li, pre/code, table, blockquote, a, strong).
 */
export function htmlSnippetToMarkdown(html: string): string {
  const decode = (s: string) =>
    s
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ');

  /* 关键顺序：所有实体解码推迟到 htmlSnippetToMarkdown 管线的最末端统一执行。
     在处理中途，占位符始终维持 &lt;port&gt; 的实体形态，因此任何 `.replace(/<[^>]+>/g,'')`
     （不论是这里内层的内容清理，还是末尾的兜底剥离）都不会把它误当真实标签删掉；
     只有在全部结构转换完成后才一次性 decode 还原成 <port>。inline 本身不再解码。 */
  const inline = (s: string) =>
    s
      .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, text: string) => {
        const abs = href.startsWith('/') ? `${ORIGIN}${href}` : href;
        return `[${text.replace(/<[^>]+>/g, '').trim()}](${abs})`;
      })
      .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, c: string) => `\`${c.replace(/<[^>]+>/g, '').trim()}\``)
      .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_m, c: string) => `**${c.replace(/<[^>]+>/g, '').trim()}**`)
      .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_m, c: string) => `*${c.replace(/<[^>]+>/g, '').trim()}*`)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim();

  // Convert tables first so nested cells don't get mangled
  let out = html.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, tbl: string) => {
    const rows: string[][] = [];
    for (const rm of tbl.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells: string[] = [];
      for (const cm of rm[1].matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)) {
        cells.push(inline(cm[1]).replace(/\|/g, '\\|'));
      }
      if (cells.length) rows.push(cells);
    }
    if (!rows.length) return '';
    const [head, ...body] = rows;
    const sep = head.map(() => '---');
    return `\n\n| ${head.join(' | ')} |\n| ${sep.join(' | ')} |\n${body.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n\n`;
  });

  // Code blocks — 保持实体形态，解码留给末尾统一进行
  out = out.replace(/<pre\b[^>]*>(?:<code\b[^>]*>)?([\s\S]*?)(?:<\/code>)?<\/pre>/gi, (_m, code: string) => {
    return `\n\n\`\`\`\n${code.replace(/<[^>]+>/g, '').trim()}\n\`\`\`\n\n`;
  });

  // Headings
  out = out
    .replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, (_m, c: string) => `\n\n# ${inline(c)}\n\n`)
    .replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, (_m, c: string) => `\n\n## ${inline(c)}\n\n`)
    .replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi, (_m, c: string) => `\n\n### ${inline(c)}\n\n`)
    .replace(/<h4\b[^>]*>([\s\S]*?)<\/h4>/gi, (_m, c: string) => `\n\n#### ${inline(c)}\n\n`);

  // Blockquotes
  out = out.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, c: string) => {
    const text = inline(c);
    return `\n\n${text.split('\n').map((l) => `> ${l}`).join('\n')}\n\n`;
  });

  // Lists
  out = out.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_m, body: string) => {
    let idx = 0;
    const items = [...body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => `${++idx}. ${inline(m[1])}`);
    return `\n\n${items.join('\n')}\n\n`;
  });
  out = out.replace(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi, (_m, body: string) => {
    const items = [...body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => `- ${inline(m[1])}`);
    return `\n\n${items.join('\n')}\n\n`;
  });

  // Paragraphs & remaining tags — 最后的兜底剥离仍作用于实体形态文本，
  // 不会碰到占位符；全部结构转换结束后才统一 decode，把 &lt;port&gt; 还原成 <port>。
  out = out
    .replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_m, c: string) => `\n\n${inline(c)}\n\n`)
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return `${decode(out)}\n`;
}

export function renderGuideMd(meta: GuideMeta, html: string, lang: Lang): string {
  const en = lang === 'en';
  const header = [
    `> ${en ? 'Canonical' : '原文链接'}: ${urlOf(`/guides/${meta.slug}`, lang)}`,
    `> ${en ? 'Published' : '发布日期'}: ${meta.datePublished} · ${en ? 'Updated' : '最近更新'}: ${meta.dateModified}`,
    '',
  ].join('\n');

  const body = htmlSnippetToMarkdown(html);
  const summary = en ? meta.summaryEn : meta.summaryZh;
  const faq = meta.faq?.length
    ? ['\n', en ? '## Frequently asked questions' : '## 常见问题', '',
        ...meta.faq.flatMap((item) => [
          `### ${en ? item.questionEn : item.questionZh}`, '', en ? item.answerEn : item.answerZh, '',
        ]),
      ].join('\n')
    : '';
  const tools = meta.tools.length
    ? [
        '',
        en ? '## Live Verification Tools' : '## 配套在线验证工具',
        '',
        ...meta.tools.map((tool) => `- [${en ? tool.labelEn : tool.labelZh}](${urlOf(tool.path, lang)}): ${en ? tool.descEn : tool.descZh}`),
        '',
      ].join('\n')
    : '';

  return `${header}${summary ? `\n${en ? 'TL;DR' : '结论'}: ${summary}\n\n` : ''}${body}${faq}${tools}`;
}
