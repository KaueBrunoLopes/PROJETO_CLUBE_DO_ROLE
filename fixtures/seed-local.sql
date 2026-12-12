-- Dados FICTÍCIOS para desenvolvimento local e E2E (npm run db:seed). Nunca aplicar em homologação/produção.
INSERT OR IGNORE INTO cities(id,slug,name,uf,timezone,created_at) VALUES('cty_tl','tres-lagoas','Três Lagoas','MS','America/Campo_Grande',0);
INSERT OR IGNORE INTO editions(id,city_id,name,sale_starts_at,sale_ends_at,valid_from,valid_until,price_cents,max_installments,status,created_at,updated_at)
  VALUES('edi_demo','cty_tl','Edição Demo',
    (strftime('%s','now')-86400)*1000,(strftime('%s','now')+86400*60)*1000,(strftime('%s','now')-86400)*1000,(strftime('%s','now')+86400*90)*1000,
    9900,3,'PUBLISHED',0,0);
INSERT OR IGNORE INTO partners(id,name,category_id,description,instagram,created_at,updated_at) VALUES
  ('ptn_demo1','Cantina Exemplo (fictício)','cat_gastronomia','Massas artesanais e vinhos','@cantinaexemplo',0,0),
  ('ptn_demo2','Bar da Lagoa (fictício)','cat_bares','Chopp gelado na beira da lagoa',NULL,0,0),
  ('ptn_demo3','Studio Bem-Estar (fictício)','cat_beleza','Estética e massagem',NULL,0,0);
INSERT OR IGNORE INTO locations(id,partner_id,city_id,name,address,district,hours,created_at,updated_at) VALUES
  ('loc_demo1','ptn_demo1','cty_tl','Centro','Rua Exemplo, 100','Centro','Ter a dom, 18h–23h',0,0),
  ('loc_demo2','ptn_demo2','cty_tl','Lagoa Maior','Av. Exemplo, 200','Lagoa','Todos os dias, 16h–1h',0,0),
  ('loc_demo3','ptn_demo3','cty_tl','Jardim','Rua Fictícia, 30','Jardim','Seg a sáb, 9h–19h',0,0);
-- Pontos fictícios em Três Lagoas para testar "Perto de mim" (o terceiro fica sem ponto de propósito).
UPDATE locations SET lat=-20.7849,lng=-51.7007,geo_source='MANUAL',geo_checked_at=0 WHERE id='loc_demo1' AND lat IS NULL;
UPDATE locations SET lat=-20.7935,lng=-51.7120,geo_source='MANUAL',geo_checked_at=0 WHERE id='loc_demo2' AND lat IS NULL;
INSERT OR IGNORE INTO offers(id,partner_id,city_id,status,created_at,updated_at) VALUES
  ('ofr_demo1','ptn_demo1','cty_tl','PUBLISHED',0,0),('ofr_demo2','ptn_demo2','cty_tl','PUBLISHED',0,0),('ofr_demo3','ptn_demo3','cty_tl','PUBLISHED',0,0);
INSERT OR IGNORE INTO offer_versions(id,offer_id,version,title,type,value,cap_cents,eligible_items,days_mask,usage_limit,ref_value_cents,rules_text,created_at) VALUES
  ('ofv_demo1','ofr_demo1',1,'Segundo prato grátis','2POR1',NULL,NULL,'Pratos principais',127,1,6500,'Não cumulativo com outras promoções.',0),
  ('ofv_demo2','ofr_demo2',1,'20% na conta','PERCENTUAL',20,5000,NULL,127,2,3000,NULL,0),
  ('ofv_demo3','ofr_demo3',1,'R$ 30 de desconto na massagem','VALOR_FIXO',3000,NULL,'Massagem relaxante 60 min',127,1,3000,'Agendar com antecedência.',0);
UPDATE offers SET current_version_id='ofv_demo1' WHERE id='ofr_demo1' AND current_version_id IS NULL;
UPDATE offers SET current_version_id='ofv_demo2' WHERE id='ofr_demo2' AND current_version_id IS NULL;
UPDATE offers SET current_version_id='ofv_demo3' WHERE id='ofr_demo3' AND current_version_id IS NULL;
INSERT OR IGNORE INTO offer_locations VALUES('ofr_demo1','loc_demo1'),('ofr_demo2','loc_demo2'),('ofr_demo3','loc_demo3');
-- Assinante, atendente e admin de teste (login pelo código que aparece em /api/dev/mail).
INSERT OR IGNORE INTO users(id,email,name,created_at) VALUES('usr_demo_ana','ana@exemplo.test','Ana Teste',0),('usr_demo_op','atendente@exemplo.test','Atendente',0),('usr_demo_adm','admin@exemplo.test','Admin',0);
INSERT OR IGNORE INTO entitlements(id,user_id,edition_id,city_id,source,status,valid_from,valid_until,created_at,updated_at)
  VALUES('ent_demo_ana','usr_demo_ana','edi_demo','cty_tl','COURTESY','ACTIVE',(strftime('%s','now')-86400)*1000,(strftime('%s','now')+86400*90)*1000,0,0);
INSERT OR IGNORE INTO user_roles(id,user_id,role,location_id,granted_at) VALUES('rol_demo_op','usr_demo_op','OPERATOR','loc_demo1',0),('rol_demo_adm','usr_demo_adm','ADMIN',NULL,0);
-- Selo "Nova" (DEC-044): uma oferta fictícia publicada há 1 hora, depois do início da edição demo.
UPDATE offers SET published_at=(strftime('%s','now')-3600)*1000 WHERE id='ofr_demo3';
-- Faixa de logos da venda (DEC-058): os três parceiros fictícios aparecem na faixa.
UPDATE partners SET featured=1 WHERE id IN ('ptn_demo1','ptn_demo2','ptn_demo3');
