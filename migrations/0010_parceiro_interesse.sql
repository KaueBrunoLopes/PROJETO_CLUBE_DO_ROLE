-- Rodapé da página de vendas (11/12/2026): botão "Quero ser parceiro".
-- Estabelecimento interessado deixa um contato; o admin vê a lista no painel e retorna.
-- Migration aditiva. Número 0010 porque a 0009 está reservada por outra frente em andamento.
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
