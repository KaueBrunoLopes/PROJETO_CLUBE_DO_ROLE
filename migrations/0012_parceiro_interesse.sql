-- Rodapé da página de vendas (11/12/2026): botão "Quero ser parceiro".
-- Estabelecimento interessado deixa um contato; o admin vê a lista no painel e retorna.
-- Migration aditiva. Número 0012: 0009 a 0011 são de outras frentes (clientes, infra, repasse).
CREATE TABLE partner_leads (
 id TEXT PRIMARY KEY,
 city_id TEXT NOT NULL REFERENCES cities(id),
 business TEXT NOT NULL CHECK(length(business) BETWEEN 2 AND 120),
 contact_name TEXT NOT NULL CHECK(length(contact_name) BETWEEN 2 AND 120),
 phone TEXT NOT NULL CHECK(length(phone) BETWEEN 8 AND 20),
 email TEXT CHECK(email IS NULL OR length(email) BETWEEN 5 AND 254),
 instagram TEXT CHECK(instagram IS NULL OR length(instagram) <= 30),
 segment TEXT CHECK(segment IS NULL OR length(segment) <= 60),
 message TEXT CHECK(message IS NULL OR length(message) <= 500),
 status TEXT NOT NULL DEFAULT 'NEW' CHECK(status IN ('NEW','CONTACTED','ARCHIVED')),
 consent_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX partner_leads_city ON partner_leads(city_id, status, created_at);

-- Card de preço (11/12/2026): frase de apoio ao lado das parcelas. Editável no painel (Página de vendas); vazio = não mostra.
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('sale_price_hook','menos que um café por mês',0);
