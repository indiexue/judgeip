
## 源码核对结论（2026-12-10）

- T1：`src/lib/edge-env.ts` 已声明 `IP_CACHE`，`wrangler.toml` 原先只有注释绑定。原有上游结果使用 Cloudflare Cache API，未使用 KV。完整检测共享入口是 `lookupIpFull`，其余页面和 API 均调用它。
- T2：实际共享入口覆盖 `/card`、`/platforms`、`/api/ipinfo`、`/api/compare`、`/api/platforms`、`/api/v1/verdict`、MCP 及流式接口的非流式路径。`compare` 浏览器端逐 IP 调 API。原有内存完整结果缓存 TTL 由 `src/lib/data-sources.ts` 控制，成功评分结果 6 小时，降级结果短 TTL。评分版本在 `lookupIpFull` 结果中为 `2026-12-02`。本次新增 KV 结果缓存仅写入 `complete`，TTL 12 小时，缓存故障按 MISS 处理。
- T3：`ipcx-lookup.ts` 已有实例内 `Map` 冷却。HTTP 429 使用 `Retry-After`，上限 5 分钟，额度消息正则匹配 `limit|exhaust|quota|denied|too many`，proxycheck 还识别 `status=denied`，ipapi.is 识别错误消息。原逻辑的额度冷却为 15 分钟且不持久化。本次增加 `CIRCUIT_CACHE` 的 24 小时状态写入和读取。两个 KV ID 仍需部署方提供。
- T4：RIPEstat 实际调用五项为 `whois`、`network-info`、`reverse-dns-ip`、`rpki-validation`、`rir`。前三项首轮并行，后两项在取得 ASN/前缀后并行。失败结果由现有解析降级。本次把首轮改为 `Promise.allSettled` 语义，单项异常不会取消同轮结果。
- T5：百分位使用 `ranking_counts` 的 0/ASN scope 与 0–100 分桶，并用目标哈希存在性校验，未扫 `ranked_ips` 来计算分布。`lookupRankings` 每次检测调用一次，缓存报告命中时仍会刷新排名读取。`asn-profile.ts` 的实时统计会读最新 `ranked_ips` 版本后按 ASN 桶查询。新增迁移清除非正桶，现有触发器会在滚动删除时清理零桶。当前查询计划和线上读行数仍需真实 D1 环境验证。
- T6：未核对、未实施，WAF 未改。
