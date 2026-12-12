-- Contador anônimo de visitas (DEC-040, 10/12/2026). Migration aditiva: nada existente muda.
-- Só um número por dia e página: sem IP, cookie, identificador ou qualquer dado pessoal.
CREATE TABLE page_visits (
 day TEXT NOT NULL CHECK(length(day)=10 AND day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
 page TEXT NOT NULL CHECK(page IN ('venda')),
 n INTEGER NOT NULL DEFAULT 0 CHECK(n >= 0),
 PRIMARY KEY(day,page)
);
