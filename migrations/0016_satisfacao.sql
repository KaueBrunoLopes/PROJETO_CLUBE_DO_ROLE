-- Pesquisa rápida pós-resgate e tela de economia (11/12/2026).
-- Migration aditiva. Número 0016: 0013 a 0015 ficam para frentes paralelas (cortesias, roteiros, parceiro).

-- Uma resposta por resgate, só do próprio assinante: nota de 1 a 5 (um toque) e, se quiser, marcas e um comentário curto.
-- partner_id, city_id e edition_id são copiados do resgate para o painel filtrar sem juntar tabelas grandes.
CREATE TABLE redemption_feedback (
 redemption_id TEXT PRIMARY KEY REFERENCES redemptions(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 partner_id TEXT NOT NULL REFERENCES partners(id),
 offer_id TEXT NOT NULL REFERENCES offers(id),
 city_id TEXT NOT NULL REFERENCES cities(id),
 edition_id TEXT NOT NULL REFERENCES editions(id),
 rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
 tags TEXT CHECK(tags IS NULL OR length(tags) <= 200),
 comment TEXT CHECK(comment IS NULL OR length(comment) <= 280),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX redemption_feedback_city ON redemption_feedback(city_id, created_at);
CREATE INDEX redemption_feedback_partner ON redemption_feedback(partner_id, created_at);

-- Pesquisa ligada/desligada no painel (Tooru > Satisfação).
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('survey_enabled','1',0);
-- Níveis da tela de economia: "Nome:valor em reais" separados por ";" (editável no painel). O primeiro começa em 0.
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('savings_levels','Estreante:0;Rolezeiro:50;De Rolê:150;Rei do Rolê:300;Lenda do Rolê:600',0);
-- Card "a galera do clube já economizou" na tela de economia (soma da cidade). 1 = mostra.
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('savings_show_community','1',0);
