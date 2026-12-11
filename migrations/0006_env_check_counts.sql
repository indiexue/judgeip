-- One aggregate per UTC day and Cloudflare country code. XX represents unknown.
CREATE TABLE env_check_counts (
  day TEXT NOT NULL,
  country TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, country)
);
