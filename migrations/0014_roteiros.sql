-- Roteiros prontos de economia (DEC-064): combos de cupons por ocasião ("Noite de casal", "Família no fim de semana")
-- mostrados no Início do assinante. Criados à mão pelo admin ou sugeridos (IA da Cloudflare dentro da cota gratuita,
-- ou sugestão automática sem IA). Sugestão entra como rascunho: só aparece ao cliente depois de publicada pelo admin.
-- A economia exibida é sempre calculada pelo sistema (soma da economia de referência dos cupons), nunca escrita pela IA.
CREATE TABLE roteiros (
 id TEXT PRIMARY KEY,
 city_id TEXT NOT NULL REFERENCES cities(id),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 80),
 subtitle TEXT CHECK(subtitle IS NULL OR length(subtitle) <= 140),
 occasion TEXT NOT NULL DEFAULT 'outro' CHECK(occasion IN ('casal','familia','amigos','sozinho','fim_de_semana','outro')),
 status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PUBLISHED','ARCHIVED')),
 source TEXT NOT NULL DEFAULT 'MANUAL' CHECK(source IN ('MANUAL','IA','AUTO')),
 ai_model TEXT,
 sort INTEGER NOT NULL DEFAULT 100,
 created_by TEXT REFERENCES users(id),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 published_at INTEGER
);
CREATE INDEX roteiros_city ON roteiros(city_id, status, sort);

CREATE TABLE roteiro_offers (
 roteiro_id TEXT NOT NULL REFERENCES roteiros(id) ON DELETE CASCADE,
 offer_id TEXT NOT NULL REFERENCES offers(id),
 position INTEGER NOT NULL DEFAULT 0,
 note TEXT CHECK(note IS NULL OR length(note) <= 60),
 PRIMARY KEY(roteiro_id, offer_id)
);

-- Cota da IA: orçamento diário PRÓPRIO, abaixo dos 10.000 "neurons"/dia gratuitos da conta (homologação + produção somam).
-- O consumo é contado em infra_counters (key 'ai_neurons' e 'ai_calls', por dia UTC).
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES
 ('ai_enabled','1',0),
 ('ai_neurons_day_budget','3000',0);
