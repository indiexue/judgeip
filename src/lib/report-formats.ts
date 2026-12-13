/**
 * 报告的另外两种分发形态：
 *  - renderAnsiReport：curl 终端里的 ANSI 着色版，宽度和对齐沿用 text-report 的显示宽算法。
 *  - renderMarkdownReport：一键复制的 Markdown 报告，贴进 issue / 群聊 / 工单即带格式，
 *    末尾带完整报告链接——传播钩子的本体。
 * 两者都不重新算分，全部取自查询结果。
 */
import type { HomeIpLookupResult } from './ipcx-lookup';
import type { Lang } from './i18n';
import { SCORE_MAX, formatDelta } from './score-rules';
import { scoreText, operatorText, locationText, nativeText, portsText, blocklistText, ispText, type Tr } from './text-report';

const SITE = 'https://judgeip.com';

/* 汉字和全角符号在终端里占两列 */
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/;

function width(text: string): number {
  let n = 0;
  for (const ch of text) n += WIDE.test(ch) ? 2 : 1;
  return n;
}

function pad(text: string, cols: number): string {
  return text + ' '.repeat(Math.max(1, cols - width(text)));
}

function padStart(text: string, cols: number): string {
  return ' '.repeat(Math.max(0, cols - width(text))) + text;
}

const known = (value: string) => Boolean(value) && value !== '—' && value !== '未知' && value !== 'Unknown';

/* ANSI 转义。管道场景下 curl 用户仍可用 ?format=text 拿纯文本。 */
const ESC = '';
const ansi = {
  reset: `${ESC}[0m`,
  bold: `${ESC}[1m`,
  dim: `${ESC}[2m`,
  red: `${ESC}[31m`,
  green: `${ESC}[32m`,
  yellow: `${ESC}[33m`,
  cyan: `${ESC}[36m`,
  gray: `${ESC}[90m`,
  magenta: `${ESC}[35m`,
};

function scoreTone(score: number | null): string {
  if (score === null) return ansi.gray;
  if (score >= 80) return ansi.green;
  if (score >= 68) return ansi.cyan;
  if (score >= 50) return ansi.yellow;
  return ansi.red;
}

function paint(text: string, color: string): string {
  return color ? `${color}${text}${ansi.reset}` : text;
}

export function renderAnsiReport(info: HomeIpLookupResult, lang: Lang): string {
  const en = lang === 'en';
  const t: Tr = (zh, enText) => (en ? enText : zh);
  const sep = en ? ', ' : '、';
  /* 每行：label（纯文本，参与对齐）+ value（纯文本）+ value 颜色。上色在最后一步做，
     保证转义序列永远不参与宽度计算。 */
  const rows: Array<[string, string, string]> = [];
  const add = (label: string, value: string, color = '') => rows.push([label, value, color]);

  if (info.isBogon) {
    add(t('类型', 'Type'), info.ipTypeLabel, ansi.yellow);
    add(t('说明', 'Note'), info.bogonReason || info.org);
  } else {
    add(t('评分', 'Score'), scoreText(info, t), ansi.bold + scoreTone(info.score));
    const typeParts = [info.ipTypeLabel];
    if (ispText(info, t)) typeParts.push(ispText(info, t));
    if (info.asnConflict) typeParts.push(t('! ASN 自声明冲突', '! ASN self-declaration conflict'));
    if (info.asnTrust && info.asnTrust.relief > 0) typeParts.push(t(`高信誉 ASN 减免 ${Math.round(info.asnTrust.relief * 100)}%`, `Trusted ASN relief ${Math.round(info.asnTrust.relief * 100)}%`));
    const typeColor = /机房|hosting|data center/i.test(info.ipTypeLabel) ? ansi.yellow : /住宅|移动|residential|mobile/i.test(info.ipTypeLabel) ? ansi.green : '';
    add(t('网络类型', 'Network type'), typeParts.join(' · '), typeColor);
    add(t('运营商', 'Operator'), operatorText(info, t));
    add(t('位置', 'Location'), locationText(info, t));
    if (known(info.timezone)) add(t('时区', 'Time zone'), info.timezone);
    add(t('原生 IP', 'Native IP'), nativeText(info, t), info.isNative === true ? ansi.green : info.isNative === false ? ansi.yellow : '');
    const proxyBad = /proxy|vpn|tor|代理/i.test(info.proxyLabel) && !/非|not|no /i.test(info.proxyLabel);
    add(t('代理', 'Proxy'), info.proxyLabel, proxyBad ? ansi.red : ansi.green);
    if (info.deviceSharing) {
      add(t('共享活跃度', 'Device sharing'), `${info.deviceSharing.label} (${info.deviceSharing.note})`);
    }
    if (typeof info.subnetNeighbors === 'number' && info.subnetNeighbors > 0) {
      const cidr = info.subnetCidr || '/24';
      add(t('/24 邻域命中', '/24 neighbors'), t(`${cidr} 命中 ${info.subnetNeighbors} 个 IPsum 地址`, `${info.subnetNeighbors} IPsum hits in ${cidr}`), info.subnetNeighbors >= 8 ? ansi.red : ansi.yellow);
    }
    add(t('威胁记录', 'Threats'), info.threatLabel, info.hasThreat === true ? ansi.red : ansi.green);
    if (known(info.bgpPrefix)) add(t('路由', 'Route'), `${info.bgpPrefix} · ${info.rpkiLabel}`, info.rpkiStatus === 'invalid' ? ansi.red : '');
    if (known(info.ptrRecord)) add('PTR', info.ptrRecord);
    add(t('开放端口', 'Open ports'), portsText(info, t), info.openPorts.length > 3 ? ansi.yellow : '');
    add(t('黑名单', 'Blocklists'), blocklistText(info, t, sep), info.dnsblListed.length > 0 ? ansi.red : ansi.green);
  }

  const labelCols = Math.max(...rows.map(([label]) => width(label))) + 2;
  const lines = [
    `${ansi.bold}${ansi.cyan}JudgeIP${ansi.reset} ${ansi.dim}·${ansi.reset} ${ansi.bold}${info.ip}${ansi.reset}`,
    '',
  ];

  for (const [label, value, color] of rows) {
    lines.push(pad(label, labelCols) + paint(value, color));
  }

  if (!info.isBogon && info.factors.length > 0) {
    const nameCols = Math.max(width(t('基础分', 'Base score')), width(t('最终得分', 'Final score')), ...info.factors.map((f) => width(f.label))) + 2;
    const statusCols = Math.max(0, ...info.factors.map((f) => width(f.status))) + 2;
    const line = (name: string, status: string, value: string, color = '') => {
      const text = `  ${pad(name, nameCols)}${pad(status, statusCols)}${padStart(value, 4)}`;
      return paint(text, color);
    };
    lines.push('', paint(t('评分明细', 'Score breakdown'), ansi.bold + ansi.magenta));
    lines.push(line(t('基础分', 'Base score'), '', String(info.scoreBase)));
    for (const f of info.factors) {
      const color = f.delta < 0 ? ansi.red : f.delta > 0 ? ansi.green : ansi.gray;
      lines.push(line(f.label, f.status, formatDelta(f.delta), color));
    }
    lines.push(line(t('最终得分', 'Final score'), info.score === null ? t('未出分', 'No score') : info.grade, info.score === null ? '—' : String(info.score), ansi.bold + scoreTone(info.score)));
  }

  const prefix = en ? '/en' : '';
  lines.push(
    '',
    `${ansi.dim}${pad(t('完整报告', 'Full report'), en ? 14 : 10)}${ansi.reset}${ansi.cyan}${SITE}${prefix}/ip/${info.ip}${ansi.reset}`,
  );
  if (!info.isBogon) {
    lines.push(`${ansi.dim}${pad(t('评分规则', 'Scoring rules'), en ? 14 : 10)}${ansi.reset}${ansi.cyan}${SITE}${prefix}/scoring${ansi.reset}`);
  }

  return `${lines.join('\n')}\n`;
}

/* ── Markdown 报告：贴到 issue / 工单 / 群聊即带格式的传播单元 ── */

export function renderMarkdownReport(info: HomeIpLookupResult, lang: Lang): string {
  const en = lang === 'en';
  const t: Tr = (zh, enText) => (en ? enText : zh);
  const sep = en ? ', ' : '、';
  const prefix = en ? '/en' : '';
  const reportUrl = `${SITE}${prefix}/ip/${info.ip}`;

  if (info.isBogon) {
    return [
      `### JudgeIP · \`${info.ip}\``,
      '',
      `- **${t('类型', 'Type')}**: ${info.ipTypeLabel}`,
      `- **${t('说明', 'Note')}**: ${info.bogonReason || info.org}`,
      '',
      `[${t('完整报告', 'Full report')}](${reportUrl})`,
    ].join('\n');
  }

  const lines: string[] = [];
  lines.push(`### JudgeIP · \`${info.ip}\` — ${info.score !== null ? `${info.score}/${SCORE_MAX} (${info.grade})` : t('未出分', 'no score')}`);
  lines.push('');
  lines.push(`| ${t('项目', 'Item')} | ${t('结果', 'Result')} |`);
  lines.push('| --- | --- |');

  const typeParts = [info.ipTypeLabel];
  if (ispText(info, t)) typeParts.push(ispText(info, t));
  lines.push(`| ${t('网络类型', 'Network type')} | ${typeParts.join(' · ')} |`);
  lines.push(`| ${t('运营商', 'Operator')} | ${operatorText(info, t)} |`);
  lines.push(`| ${t('位置', 'Location')} | ${locationText(info, t)} |`);
  if (known(info.timezone)) lines.push(`| ${t('时区', 'Time zone')} | ${info.timezone} |`);
  lines.push(`| ${t('原生 IP', 'Native IP')} | ${nativeText(info, t)} |`);
  lines.push(`| ${t('代理', 'Proxy')} | ${info.proxyLabel} |`);
  lines.push(`| ${t('威胁记录', 'Threats')} | ${info.threatLabel} |`);
  if (known(info.bgpPrefix)) lines.push(`| ${t('路由', 'Route')} | ${info.bgpPrefix} · ${info.rpkiLabel} |`);
  lines.push(`| ${t('开放端口', 'Open ports')} | ${portsText(info, t)} |`);
  lines.push(`| ${t('黑名单', 'Blocklists')} | ${blocklistText(info, t, sep)} |`);

  const changed = info.factors.filter((f) => f.delta !== 0);
  if (changed.length > 0) {
    lines.push('');
    lines.push(`**${t('加减分', 'Adjustments')}** (${t('基础分', 'base')} ${info.scoreBase}):`);
    for (const f of changed) {
      lines.push(`- ${f.label} — ${f.status} (${formatDelta(f.delta)})`);
    }
  }

  lines.push('');
  lines.push(`[${t('完整报告', 'Full report')}](${reportUrl}) · [${t('评分规则', 'Scoring rules')}](${SITE}${prefix}/scoring)`);
  return lines.join('\n');
}
