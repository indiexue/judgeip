-- Anonymous dimensions for country landing-page aggregates.
-- ranked_ips remains unchanged so the ranking hash table keeps its existing contract.
CREATE TABLE ranked_ip_signals (
  ip_hash TEXT PRIMARY KEY,
  country_code TEXT,
  usage_type TEXT,
  is_native INTEGER,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (ip_hash) REFERENCES ranked_ips(ip_hash) ON DELETE CASCADE
);

CREATE INDEX ranked_ip_signals_country ON ranked_ip_signals(country_code, updated_at);
