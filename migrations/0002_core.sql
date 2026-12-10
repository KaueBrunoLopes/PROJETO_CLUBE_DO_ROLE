-- Clube do Rolê — núcleo do MVP (spec aprovada em 10/12/2026).
-- Valores em centavos; datas em epoch ms UTC; calendário de oferta no fuso IANA da cidade.
-- Regras comerciais (datas, preços, limites) são dados configuráveis, nunca constantes de código.

-- Substitui as tabelas de laboratório do kit de fundação (nada foi implantado com elas).
DROP TABLE IF EXISTS foundation_sessions;
DROP TABLE IF EXISTS asaas_event_inbox;

CREATE TABLE settings (
 key TEXT PRIMARY KEY CHECK(length(key) BETWEEN 1 AND 64),
 value TEXT NOT NULL CHECK(length(value) <= 4000),
 updated_at INTEGER NOT NULL
);
INSERT INTO settings(key,value,updated_at) VALUES ('terms_version','rascunho-2026-12',0);

CREATE TABLE cities (
 id TEXT PRIMARY KEY,
 slug TEXT NOT NULL UNIQUE CHECK(slug GLOB '[a-z0-9-]*' AND length(slug) BETWEEN 2 AND 60),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
 uf TEXT NOT NULL CHECK(length(uf)=2),
 timezone TEXT NOT NULL CHECK(length(timezone) BETWEEN 3 AND 64),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_at INTEGER NOT NULL
);

CREATE TABLE editions (
 id TEXT PRIMARY KEY,
 city_id TEXT NOT NULL REFERENCES cities(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
 sale_starts_at INTEGER NOT NULL,
 sale_ends_at INTEGER NOT NULL,
 valid_from INTEGER NOT NULL,
 valid_until INTEGER NOT NULL,
 price_cents INTEGER NOT NULL CHECK(price_cents BETWEEN 100 AND 10000000),
 max_installments INTEGER NOT NULL DEFAULT 1 CHECK(max_installments BETWEEN 1 AND 21),
 status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PUBLISHED','ARCHIVED')),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK(sale_starts_at < sale_ends_at),
 CHECK(valid_from < valid_until),
 CHECK(sale_ends_at <= valid_until)
);
CREATE INDEX editions_city ON editions(city_id,status);

CREATE TABLE users (
 id TEXT PRIMARY KEY,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK(length(email) BETWEEN 3 AND 254),
 name TEXT CHECK(name IS NULL OR length(name) <= 120),
 created_at INTEGER NOT NULL,
 blocked_at INTEGER,
 asaas_customer_id TEXT
);

CREATE TABLE identities (
 provider TEXT NOT NULL CHECK(provider IN ('google')),
 subject TEXT NOT NULL CHECK(length(subject) BETWEEN 1 AND 255),
 user_id TEXT NOT NULL REFERENCES users(id),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(provider,subject)
);

CREATE TABLE login_codes (
 id TEXT PRIMARY KEY,
 email TEXT NOT NULL COLLATE NOCASE,
 code_hash TEXT NOT NULL CHECK(length(code_hash)=64),
 expires_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,
 consumed_at INTEGER,
 created_at INTEGER NOT NULL
);
CREATE INDEX login_codes_email ON login_codes(email,created_at);

CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64),
 user_id TEXT NOT NULL REFERENCES users(id),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 revoked_at INTEGER,
 mfa_at INTEGER
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE user_roles (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 role TEXT NOT NULL CHECK(role IN ('ADMIN','OPERATOR')),
 location_id TEXT REFERENCES locations(id),
 granted_by TEXT,
 granted_at INTEGER NOT NULL,
 revoked_at INTEGER,
 CHECK((role='OPERATOR' AND location_id IS NOT NULL) OR (role='ADMIN' AND location_id IS NULL))
);
CREATE UNIQUE INDEX user_roles_active ON user_roles(user_id,role,ifnull(location_id,'')) WHERE revoked_at IS NULL;

CREATE TABLE admin_mfa (
 user_id TEXT PRIMARY KEY REFERENCES users(id),
 secret_enc TEXT NOT NULL,
 enabled_at INTEGER,
 last_step INTEGER
);

CREATE TABLE terms_acceptances (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 version TEXT NOT NULL,
 adult_declared INTEGER NOT NULL CHECK(adult_declared=1),
 accepted_at INTEGER NOT NULL,
 UNIQUE(user_id,version)
);

CREATE TABLE promo_codes (
 id TEXT PRIMARY KEY,
 code TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK(code GLOB '[A-Za-z0-9_-]*' AND length(code) BETWEEN 3 AND 32),
 kind TEXT NOT NULL CHECK(kind IN ('PERCENT','FIXED')),
 value INTEGER NOT NULL CHECK(value > 0),
 edition_id TEXT REFERENCES editions(id),
 valid_from INTEGER NOT NULL,
 valid_until INTEGER NOT NULL,
 max_uses INTEGER NOT NULL CHECK(max_uses > 0),
 used_count INTEGER NOT NULL DEFAULT 0,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 CHECK(kind <> 'PERCENT' OR value <= 100),
 CHECK(used_count <= max_uses)
);

CREATE TABLE purchases (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 edition_id TEXT NOT NULL REFERENCES editions(id),
 kind TEXT NOT NULL CHECK(kind IN ('SELF','GIFT')),
 original_cents INTEGER NOT NULL,
 discount_cents INTEGER NOT NULL DEFAULT 0,
 amount_cents INTEGER NOT NULL CHECK(amount_cents >= 100),
 max_installments INTEGER NOT NULL,
 promo_code_id TEXT REFERENCES promo_codes(id),
 status TEXT NOT NULL CHECK(status IN ('CREATED','PENDING','CONFIRMED','FAILED','EXPIRED','CANCELLED','REFUNDED','REVIEW')),
 external_reference TEXT NOT NULL UNIQUE,
 asaas_checkout_id TEXT UNIQUE,
 checkout_url TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 confirmed_at INTEGER,
 cancel_requested_at INTEGER,
 cancel_reason TEXT,
 review_reason TEXT,
 CHECK(amount_cents = original_cents - discount_cents)
);
CREATE INDEX purchases_user ON purchases(user_id,created_at);
CREATE INDEX purchases_status ON purchases(status,updated_at);

CREATE TABLE purchase_payments (
 asaas_payment_id TEXT PRIMARY KEY,
 purchase_id TEXT NOT NULL REFERENCES purchases(id),
 status TEXT NOT NULL,
 value_cents INTEGER NOT NULL,
 billing_type TEXT,
 updated_at INTEGER NOT NULL
);
CREATE INDEX purchase_payments_purchase ON purchase_payments(purchase_id);

CREATE TABLE entitlements (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 edition_id TEXT NOT NULL REFERENCES editions(id),
 city_id TEXT NOT NULL REFERENCES cities(id),
 source TEXT NOT NULL CHECK(source IN ('PURCHASE','GIFT','COURTESY')),
 purchase_id TEXT REFERENCES purchases(id),
 granted_by TEXT,
 reason TEXT,
 status TEXT NOT NULL CHECK(status IN ('ACTIVE','SUSPENDED','REVOKED')),
 valid_from INTEGER NOT NULL,
 valid_until INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE(user_id,edition_id)
);

CREATE TABLE gift_codes (
 id TEXT PRIMARY KEY,
 purchase_id TEXT NOT NULL UNIQUE REFERENCES purchases(id),
 edition_id TEXT NOT NULL REFERENCES editions(id),
 code_hash TEXT NOT NULL UNIQUE CHECK(length(code_hash)=64),
 code_enc TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PENDING','ISSUED','REDEEMED','REVOKED')),
 redeemed_by TEXT REFERENCES users(id),
 redeemed_at INTEGER,
 created_at INTEGER NOT NULL
);

CREATE TABLE categories (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK(length(name) BETWEEN 2 AND 60),
 sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE partners (
 id TEXT PRIMARY KEY,
 ext_ref TEXT UNIQUE,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
 category_id TEXT NOT NULL REFERENCES categories(id),
 description TEXT CHECK(description IS NULL OR length(description) <= 300),
 instagram TEXT,
 site TEXT,
 contact_name TEXT,
 contact_phone TEXT,
 contact_email TEXT,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);

CREATE TABLE locations (
 id TEXT PRIMARY KEY,
 partner_id TEXT NOT NULL REFERENCES partners(id),
 ext_ref TEXT UNIQUE,
 city_id TEXT NOT NULL REFERENCES cities(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 address TEXT NOT NULL CHECK(length(address) BETWEEN 3 AND 200),
 district TEXT,
 phone TEXT,
 hours TEXT,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX locations_partner ON locations(partner_id);

-- Oferta = família estável (o limite de uso pertence a ela, não à versão).
CREATE TABLE offers (
 id TEXT PRIMARY KEY,
 partner_id TEXT NOT NULL REFERENCES partners(id),
 city_id TEXT NOT NULL REFERENCES cities(id),
 ext_ref TEXT UNIQUE,
 status TEXT NOT NULL CHECK(status IN ('DRAFT','PUBLISHED','PAUSED','ENDED')),
 current_version_id TEXT,
 replaced_by_offer_id TEXT REFERENCES offers(id),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX offers_city ON offers(city_id,status);

CREATE TABLE offer_versions (
 id TEXT PRIMARY KEY,
 offer_id TEXT NOT NULL REFERENCES offers(id),
 version INTEGER NOT NULL CHECK(version >= 1),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 80),
 type TEXT NOT NULL CHECK(type IN ('2POR1','PERCENTUAL','VALOR_FIXO','COMBO')),
 value INTEGER,
 cap_cents INTEGER,
 eligible_items TEXT,
 excluded_items TEXT,
 days_mask INTEGER NOT NULL DEFAULT 127 CHECK(days_mask BETWEEN 1 AND 127),
 start_min INTEGER CHECK(start_min IS NULL OR start_min BETWEEN 0 AND 1439),
 end_min INTEGER CHECK(end_min IS NULL OR end_min BETWEEN 1 AND 1440),
 min_people INTEGER CHECK(min_people IS NULL OR min_people BETWEEN 1 AND 50),
 usage_limit INTEGER NOT NULL DEFAULT 1 CHECK(usage_limit BETWEEN 1 AND 100),
 ref_value_cents INTEGER CHECK(ref_value_cents IS NULL OR ref_value_cents >= 0),
 rules_text TEXT CHECK(rules_text IS NULL OR length(rules_text) <= 2000),
 created_by TEXT,
 created_at INTEGER NOT NULL,
 UNIQUE(offer_id,version),
 CHECK(type <> '2POR1' OR value IS NULL),
 CHECK(type = '2POR1' OR value > 0),
 CHECK(type <> 'PERCENTUAL' OR value <= 100),
 CHECK((start_min IS NULL) = (end_min IS NULL))
);
-- Versão publicada é imutável.
CREATE TRIGGER offer_versions_immutable BEFORE UPDATE ON offer_versions
BEGIN SELECT RAISE(ABORT,'OFFER_VERSION_IMMUTABLE'); END;

CREATE TABLE offer_locations (
 offer_id TEXT NOT NULL REFERENCES offers(id),
 location_id TEXT NOT NULL REFERENCES locations(id),
 PRIMARY KEY(offer_id,location_id)
);

CREATE TABLE redemption_challenges (
 id TEXT PRIMARY KEY,
 token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64),
 short_code TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id),
 entitlement_id TEXT NOT NULL REFERENCES entitlements(id),
 offer_id TEXT NOT NULL REFERENCES offers(id),
 offer_version_id TEXT NOT NULL REFERENCES offer_versions(id),
 status TEXT NOT NULL CHECK(status IN ('ISSUED','USED','EXPIRED','INVALIDATED')),
 nonce TEXT,
 expires_at INTEGER NOT NULL,
 used_at INTEGER,
 created_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX challenges_short_code_open ON redemption_challenges(short_code) WHERE status='ISSUED';
CREATE INDEX challenges_user ON redemption_challenges(user_id,status);

CREATE TABLE redemptions (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 entitlement_id TEXT NOT NULL REFERENCES entitlements(id),
 edition_id TEXT NOT NULL REFERENCES editions(id),
 offer_id TEXT NOT NULL REFERENCES offers(id),
 offer_version_id TEXT NOT NULL REFERENCES offer_versions(id),
 location_id TEXT NOT NULL REFERENCES locations(id),
 operator_user_id TEXT NOT NULL REFERENCES users(id),
 challenge_id TEXT NOT NULL UNIQUE REFERENCES redemption_challenges(id),
 challenge_nonce TEXT NOT NULL,
 usage_limit INTEGER NOT NULL,
 use_number INTEGER NOT NULL CHECK(use_number >= 1),
 idempotency_key TEXT NOT NULL UNIQUE CHECK(length(idempotency_key) BETWEEN 16 AND 100),
 request_hash TEXT NOT NULL,
 receipt_code TEXT NOT NULL UNIQUE,
 snapshot_json TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 reversed_at INTEGER,
 reversed_by TEXT,
 reversal_reason TEXT,
 UNIQUE(user_id,offer_id,edition_id,use_number)
);
CREATE INDEX redemptions_location ON redemptions(location_id,created_at);
CREATE INDEX redemptions_user ON redemptions(user_id,created_at);

-- Guardas transacionais do resgate: qualquer falha aborta o batch inteiro (desafio volta a ISSUED).
CREATE TRIGGER redemptions_guard BEFORE INSERT ON redemptions
BEGIN
 SELECT RAISE(ABORT,'CHALLENGE_NOT_CONSUMED') WHERE NOT EXISTS (
  SELECT 1 FROM redemption_challenges c WHERE c.id=NEW.challenge_id AND c.status='USED' AND c.nonce=NEW.challenge_nonce
   AND c.user_id=NEW.user_id AND c.offer_id=NEW.offer_id AND c.entitlement_id=NEW.entitlement_id);
 SELECT RAISE(ABORT,'ENTITLEMENT_INACTIVE') WHERE NOT EXISTS (
  SELECT 1 FROM entitlements e WHERE e.id=NEW.entitlement_id AND e.user_id=NEW.user_id AND e.edition_id=NEW.edition_id
   AND e.status='ACTIVE' AND e.valid_from<=NEW.created_at AND NEW.created_at<e.valid_until);
 SELECT RAISE(ABORT,'USAGE_LIMIT') WHERE (
  SELECT COUNT(*) FROM redemptions r WHERE r.user_id=NEW.user_id AND r.offer_id=NEW.offer_id AND r.edition_id=NEW.edition_id AND r.reversed_at IS NULL
 ) >= NEW.usage_limit;
 SELECT RAISE(ABORT,'LOCATION_NOT_ALLOWED') WHERE NOT EXISTS (
  SELECT 1 FROM offer_locations ol WHERE ol.offer_id=NEW.offer_id AND ol.location_id=NEW.location_id);
 SELECT RAISE(ABORT,'OPERATOR_NOT_ALLOWED') WHERE NOT EXISTS (
  SELECT 1 FROM user_roles ur WHERE ur.user_id=NEW.operator_user_id AND ur.role='OPERATOR' AND ur.location_id=NEW.location_id AND ur.revoked_at IS NULL);
END;
CREATE TRIGGER redemptions_no_delete BEFORE DELETE ON redemptions
BEGIN SELECT RAISE(ABORT,'REDEMPTION_IMMUTABLE'); END;
CREATE TRIGGER redemptions_only_reversal BEFORE UPDATE ON redemptions
WHEN OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NULL
 OR NEW.id<>OLD.id OR NEW.user_id<>OLD.user_id OR NEW.offer_id<>OLD.offer_id OR NEW.edition_id<>OLD.edition_id
 OR NEW.use_number<>OLD.use_number OR NEW.created_at<>OLD.created_at OR NEW.snapshot_json<>OLD.snapshot_json
BEGIN SELECT RAISE(ABORT,'REDEMPTION_IMMUTABLE'); END;

CREATE TABLE asaas_events (
 event_id TEXT PRIMARY KEY CHECK(length(event_id) BETWEEN 1 AND 200),
 event_type TEXT NOT NULL,
 object_id TEXT NOT NULL,
 environment TEXT NOT NULL,
 received_at INTEGER NOT NULL,
 processed_at INTEGER,
 state TEXT NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','PROCESSED','IGNORED','REVIEW','RETRY')),
 attempts INTEGER NOT NULL DEFAULT 0,
 note TEXT
);
CREATE INDEX asaas_events_pending ON asaas_events(state,received_at);

CREATE TABLE outbox (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL,
 dedupe_key TEXT UNIQUE,
 payload_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENT','FAILED')),
 attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 sent_at INTEGER,
 last_error TEXT
);
CREATE INDEX outbox_due ON outbox(status,next_attempt_at);

CREATE TABLE import_batches (
 id TEXT PRIMARY KEY,
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 summary_json TEXT NOT NULL
);

CREATE TABLE audit_events (
 id TEXT PRIMARY KEY,
 at INTEGER NOT NULL,
 actor_user_id TEXT,
 action TEXT NOT NULL,
 entity TEXT NOT NULL,
 entity_id TEXT,
 data_json TEXT
);
CREATE INDEX audit_entity ON audit_events(entity,entity_id);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT,'AUDIT_IMMUTABLE'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT,'AUDIT_IMMUTABLE'); END;

CREATE TABLE rate_limits (
 key TEXT PRIMARY KEY,
 window_start INTEGER NOT NULL,
 count INTEGER NOT NULL
);

INSERT INTO categories(id,name,sort) VALUES
 ('cat_gastronomia','Gastronomia',1),('cat_bares','Bares e pubs',2),('cat_cafes','Cafés e docerias',3),
 ('cat_lazer','Lazer e entretenimento',4),('cat_beleza','Beleza e estética',5),('cat_saude','Saúde e bem-estar',6),
 ('cat_servicos','Serviços',7),('cat_varejo','Varejo',8),('cat_outros','Outros',9);
