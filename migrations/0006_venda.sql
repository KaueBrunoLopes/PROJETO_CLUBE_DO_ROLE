-- Página de vendas (DEC-049..054, 11/12/2026). Migration aditiva: nada existente muda de significado.

-- DEC-054: Instagram oficial do clube na página de vendas (vazio = não mostra). Editável no painel.
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('club_instagram','',0);
-- DEC-050 (A1): mostrar "economia estimada" somando o valor de referência das ofertas (1 liga, 0 desliga).
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('sale_show_total','1',0);

-- DEC-052 (A7): lista "Avise-me" quando a venda estiver fechada. Só o e-mail, com consentimento.
-- Uso único: depois do aviso de vendas abertas, a linha é apagada (minimização, LGPD).
CREATE TABLE sale_waitlist (
 id TEXT PRIMARY KEY,
 city_id TEXT NOT NULL REFERENCES cities(id),
 email TEXT NOT NULL CHECK(length(email) BETWEEN 5 AND 254),
 consent_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 UNIQUE(city_id,email)
);
