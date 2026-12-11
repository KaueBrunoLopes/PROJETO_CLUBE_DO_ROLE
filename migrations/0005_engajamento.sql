-- Engajamento (DEC-043..047, 10/12/2026): "Vale hoje", selo "Nova", notificações push, favoritos e "Sugira um lugar".
-- Migration aditiva: nada existente muda de significado.

-- A5 "Nova" (DEC-044): momento da PRIMEIRA publicação da oferta. Pausar e voltar não renova o selo.
ALTER TABLE offers ADD COLUMN published_at INTEGER;
UPDATE offers SET published_at = updated_at WHERE status = 'PUBLISHED' AND published_at IS NULL;
CREATE TRIGGER offers_first_publish_insert AFTER INSERT ON offers
WHEN NEW.status = 'PUBLISHED' AND NEW.published_at IS NULL
BEGIN UPDATE offers SET published_at = NEW.updated_at WHERE id = NEW.id; END;
CREATE TRIGGER offers_first_publish_update AFTER UPDATE OF status ON offers
WHEN NEW.status = 'PUBLISHED' AND NEW.published_at IS NULL
BEGIN UPDATE offers SET published_at = NEW.updated_at WHERE id = NEW.id; END;
-- Dias em que a oferta recém-publicada mostra o selo "Nova" (0 desliga). Editável no painel.
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('new_offer_days','15',0);

-- B4 Favoritos (DEC-046): guardados na conta, valem em qualquer aparelho.
CREATE TABLE favorites (
 user_id TEXT NOT NULL REFERENCES users(id),
 offer_id TEXT NOT NULL REFERENCES offers(id),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(user_id, offer_id)
);

-- B5 "Sugira um lugar" (DEC-047). normalized = nome sem acento/maiúscula, para agrupar pedidos iguais.
CREATE TABLE place_suggestions (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 city_id TEXT NOT NULL REFERENCES cities(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
 normalized TEXT NOT NULL CHECK(length(normalized) BETWEEN 1 AND 80),
 note TEXT CHECK(note IS NULL OR length(note) <= 300),
 archived_at INTEGER,
 created_at INTEGER NOT NULL
);
CREATE INDEX place_suggestions_city ON place_suggestions(city_id, archived_at, normalized);
CREATE INDEX place_suggestions_user ON place_suggestions(user_id, created_at);

-- B1 Notificações push (DEC-045): Web Push padrão do navegador, sem custo por envio.
-- Uma linha por aparelho que aceitou. O endpoint é do serviço de push do navegador (não é dado pessoal);
-- p256dh/auth são as chaves públicas do aparelho para cifrar a mensagem.
CREATE TABLE push_subscriptions (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 endpoint TEXT NOT NULL UNIQUE CHECK(length(endpoint) BETWEEN 20 AND 1000),
 p256dh TEXT NOT NULL CHECK(length(p256dh) BETWEEN 80 AND 100),
 auth TEXT NOT NULL CHECK(length(auth) BETWEEN 16 AND 30),
 origin TEXT NOT NULL CHECK(length(origin) <= 200),
 created_at INTEGER NOT NULL,
 last_ok_at INTEGER,
 failures INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);
-- Tipos automáticos ligáveis no painel. O aviso manual do admin é sempre possível.
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('push_new_offer','1',0);
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('push_expiry','1',0);
