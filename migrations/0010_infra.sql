-- Uso da Cloudflare e avisos de limite no painel Tooru (DEC-062).
-- Fotografias periódicas das métricas (GraphQL Analytics da Cloudflare + contadores próprios), avisos com chave única
-- por métrica/nível/período (um aviso só por vez) e contador diário de e-mails enviados (cota do provedor).
CREATE TABLE infra_snapshots (
 id TEXT PRIMARY KEY,
 taken_at INTEGER NOT NULL,
 ok INTEGER NOT NULL DEFAULT 1,
 data_json TEXT NOT NULL CHECK(length(data_json) <= 60000)
);
CREATE INDEX infra_snapshots_at ON infra_snapshots(taken_at);

CREATE TABLE infra_alerts (
 id TEXT PRIMARY KEY,
 dedupe_key TEXT NOT NULL UNIQUE,
 metric TEXT NOT NULL,
 level TEXT NOT NULL CHECK(level IN ('WARN','CRIT')),
 message TEXT NOT NULL CHECK(length(message) <= 500),
 value REAL,
 limit_value REAL,
 created_at INTEGER NOT NULL,
 seen_at INTEGER,
 seen_by TEXT
);
CREATE INDEX infra_alerts_open ON infra_alerts(seen_at, created_at);

CREATE TABLE infra_counters (
 day TEXT NOT NULL,
 key TEXT NOT NULL,
 n INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(day, key)
);

INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES
 ('infra_plan','free',0),
 ('infra_warn_pct','70',0),
 ('infra_crit_pct','90',0),
 ('infra_notify_email','1',0),
 ('infra_notify_push','1',0),
 ('infra_cycle_day','1',0),
 ('infra_email_day_limit','100',0),
 ('infra_email_month_limit','3000',0);
