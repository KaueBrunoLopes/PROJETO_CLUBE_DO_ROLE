-- Faixa de logos na página de vendas (DEC-058, 11/12/2026). Migration aditiva: nada existente muda de significado.

-- Parceiro marcado no painel para aparecer na faixa deslizante do topo da página de vendas.
ALTER TABLE partners ADD COLUMN featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0,1));
-- Logo do parceiro (diferente da foto do card): link https externo ou imagem enviada pelo painel (guardada abaixo).
ALTER TABLE partners ADD COLUMN logo_url TEXT CHECK(logo_url IS NULL OR length(logo_url) <= 1000);

CREATE TABLE partner_logos (
 partner_id TEXT PRIMARY KEY REFERENCES partners(id),
 mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')),
 data BLOB NOT NULL,
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 716800),
 updated_at INTEGER NOT NULL
);
