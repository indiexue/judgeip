-- ASN 真实过盾率聚合观测：只按 (UTC 日期, ASN) 累加 Cloudflare Turnstile 真实质询结果。
-- 绝不记录 IP、IP 哈希、访客身份或任何单次挑战令牌，无法反推任何个人或单个地址。
-- 数据仅在服务端通过 siteverify 真实验证（或 600xxx 硬拦截限流上报）后写入，滚动保留 30 天。

CREATE TABLE asn_shield_daily (
  day TEXT NOT NULL,
  asn INTEGER NOT NULL,
  silent_pass INTEGER NOT NULL DEFAULT 0,
  interactive_pass INTEGER NOT NULL DEFAULT 0,
  challenge_fail INTEGER NOT NULL DEFAULT 0,
  total_ms INTEGER NOT NULL DEFAULT 0,
  ms_samples INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, asn)
);

CREATE INDEX asn_shield_daily_asn ON asn_shield_daily(asn, day);
CREATE INDEX asn_shield_daily_day ON asn_shield_daily(day);
