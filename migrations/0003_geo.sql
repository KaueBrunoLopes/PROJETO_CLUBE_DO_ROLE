-- Proximidade e "como chegar" (DEC-035..039, 10/12/2026). Migration aditiva: nada existente muda.
-- Coordenadas são do estabelecimento (dado público). A localização do cliente NUNCA é gravada (DEC-037).
ALTER TABLE locations ADD COLUMN lat REAL CHECK(lat IS NULL OR (lat BETWEEN -90 AND 90));
ALTER TABLE locations ADD COLUMN lng REAL CHECK(lng IS NULL OR (lng BETWEEN -180 AND 180));
-- Origem do ponto: LINK (link do Google Maps da planilha/painel), MANUAL (admin digitou/ajustou), SUGESTAO (pelo endereço, OpenStreetMap).
ALTER TABLE locations ADD COLUMN geo_source TEXT CHECK(geo_source IS NULL OR geo_source IN ('LINK','MANUAL','SUGESTAO'));
-- Quando o admin conferiu o ponto. NULL = ainda não conferido (aparece como pendente no painel).
ALTER TABLE locations ADD COLUMN geo_checked_at INTEGER;
-- Link do Google Maps informado (DEC-039). Link curto fica guardado até ser resolvido.
ALTER TABLE locations ADD COLUMN maps_url TEXT CHECK(maps_url IS NULL OR length(maps_url) <= 2000);

-- Raios oferecidos no filtro "Perto de mim", em km (configurável; "cidade toda" sempre existe).
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('geo_radius_km','2,5',0);
