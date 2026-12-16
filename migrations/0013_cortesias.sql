-- Cortesias melhoradas (11/12/2026): além do acesso completo, cortesia só de cupons escolhidos e com prazo próprio.
-- Migration aditiva. Número 0013 combinado com as outras frentes (0014 roteiros, 0015 parceiro, 0016 satisfação).
-- scope: ALL = todos os cupons da campanha (como sempre foi); OFFERS = só os cupons listados em entitlement_offers.
ALTER TABLE entitlements ADD COLUMN scope TEXT NOT NULL DEFAULT 'ALL' CHECK(scope IN ('ALL','OFFERS'));
-- Prazo próprio da cortesia (NULL = acompanha a campanha). valid_from/valid_until continuam sendo o que vale;
-- estes guardam o que o admin escolheu, para que mudar as datas da campanha não apague o prazo da cortesia.
ALTER TABLE entitlements ADD COLUMN courtesy_from INTEGER;
ALTER TABLE entitlements ADD COLUMN courtesy_until INTEGER;
CREATE TABLE entitlement_offers (
 entitlement_id TEXT NOT NULL REFERENCES entitlements(id),
 offer_id TEXT NOT NULL REFERENCES offers(id),
 PRIMARY KEY(entitlement_id, offer_id)
);
CREATE INDEX entitlement_offers_offer ON entitlement_offers(offer_id);
