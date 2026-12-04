-- 数据源开放观测：只存按 (UTC 日期, 数据源) 与 (UTC 日期, 上游家族) 聚合的计数器。
-- 绝不记录 IP、IP 哈希、访客身份或任何单条查询内容——每行的粒度最小也是一天。
-- 页面 /data/sources 与 /api/source-stats 读取这些计数器，对外公开各源的
-- 应答率、GeoIP 国家分歧率、类型判定分歧率与代理/VPN 标记率。

-- 每个数据源每天的应答计数：ok / fail / skip / 地理定位分歧 / 类型判定分歧。
CREATE TABLE source_daily (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  ok INTEGER NOT NULL DEFAULT 0,
  fail INTEGER NOT NULL DEFAULT 0,
  skip INTEGER NOT NULL DEFAULT 0,
  geo_divergent INTEGER NOT NULL DEFAULT 0,
  type_divergent INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source)
);

-- 风险与安全来源每天的观察计数：answered 为有明确结论的次数，
-- proxy/vpn/datacenter/threat/tor 为对应标记命中的次数（同一次查询可命中多个）。
CREATE TABLE signal_daily (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  answered INTEGER NOT NULL DEFAULT 0,
  proxy INTEGER NOT NULL DEFAULT 0,
  vpn INTEGER NOT NULL DEFAULT 0,
  datacenter INTEGER NOT NULL DEFAULT 0,
  threat INTEGER NOT NULL DEFAULT 0,
  tor INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source)
);

-- 聚合只保留滚动 30 天，由写入方顺手删除过期行。
CREATE INDEX source_daily_day ON source_daily(day);
CREATE INDEX signal_daily_day ON signal_daily(day);
