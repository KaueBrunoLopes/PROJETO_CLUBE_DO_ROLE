-- Cupom em ticket e foto do parceiro (DEC-055..057, 11/12/2026). Migration aditiva: nada existente muda de significado.

-- DEC-055: cor do canhoto do cupom por categoria, escolhida no painel entre as cores da identidade V2.
-- NULL = cor sugerida automaticamente pelo nome da categoria (src/shared/categorias.ts).
ALTER TABLE categories ADD COLUMN color TEXT CHECK(color IS NULL OR color IN
 ('sol','laranja','brasa','spray','ceu','asfalto','sol-listras','ceu-listras','brasa-listras','spray-listras'));

-- DEC-056: foto do parceiro nos cards. Link https externo ou imagem enviada pelo painel (guardada abaixo).
ALTER TABLE partners ADD COLUMN photo_url TEXT CHECK(photo_url IS NULL OR length(photo_url) <= 1000);

-- Imagem enviada pelo painel: já reduzida no navegador do admin; o servidor só aceita JPEG, PNG ou WebP até 700 KB.
CREATE TABLE partner_photos (
 partner_id TEXT PRIMARY KEY REFERENCES partners(id),
 mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')),
 data BLOB NOT NULL,
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 716800),
 updated_at INTEGER NOT NULL
);
