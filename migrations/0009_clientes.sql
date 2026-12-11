-- Clientes e engajamento (pedido do Kaue, 11/12/2026): clientes sem uso, mensagens por segmento,
-- pagamentos não finalizados de quem se identificou e lembretes automáticos de motivação.
-- Migration aditiva. Visitantes anônimos da venda continuam só como contagem (DEC-040).

-- Descadastro de e-mails de novidades/lembretes (link em toda mensagem e chave na conta).
-- Não afeta e-mails necessários (código de login, recibo, aviso de vencimento).
ALTER TABLE users ADD COLUMN email_opt_out_at INTEGER;

-- Modelos de mensagem editáveis no painel. Variáveis: {nome} {cidade} {cupons} {economia} {dias} {favoritos_hoje} {link}.
CREATE TABLE message_templates (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 60),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 80),
 body TEXT NOT NULL CHECK(length(body) BETWEEN 3 AND 600),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
INSERT INTO message_templates(id,name,title,body,created_at,updated_at) VALUES
 ('tpl_primeiro','Primeiro rolê','{nome}, seu primeiro cupom está esperando','Você tem {cupons} cupons para usar no Clube do Rolê {cidade}. Escolha um lugar e aproveite hoje mesmo.',0,0),
 ('tpl_saudade','Saudade','Bora pro próximo rolê?','{nome}, faz um tempo que você não usa o clube. Ainda tem {cupons} cupons disponíveis esperando por você.',0,0),
 ('tpl_favoritos','Favoritos de hoje','Seus favoritos valem hoje','{nome}, {favoritos_hoje} dos seus lugares favoritos aceitam o cupom hoje. Que tal?',0,0),
 ('tpl_fim','Fim da edição chegando','Faltam {dias} dias para aproveitar','{nome}, seu acesso termina em {dias} dias e ainda restam {cupons} cupons. Não deixe passar.',0,0),
 ('tpl_economia','Economia acumulada','Você já economizou {economia}','{nome}, essa é a sua economia estimada com o Clube do Rolê até agora. Bora aumentar esse número?',0,0),
 ('tpl_checkout','Pagamento não concluído','Seu Clube do Rolê ficou pela metade','{nome}, vimos que o pagamento não foi concluído. Se ainda quiser garantir seu acesso, é só tentar de novo: {link}',0,0);

-- Cada envio (manual ou automático) vira uma campanha, com contagens para o histórico.
CREATE TABLE campaigns (
 id TEXT PRIMARY KEY,
 source TEXT NOT NULL CHECK(source IN ('MANUAL','AUTO')),
 automation TEXT,
 segment TEXT NOT NULL,
 city_id TEXT REFERENCES cities(id),
 channel TEXT NOT NULL CHECK(channel IN ('PUSH','EMAIL','BOTH')),
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 recipients INTEGER NOT NULL DEFAULT 0,
 push_queued INTEGER NOT NULL DEFAULT 0,
 email_queued INTEGER NOT NULL DEFAULT 0,
 created_by TEXT,
 created_at INTEGER NOT NULL
);
CREATE INDEX campaigns_created ON campaigns(created_at);

-- Quem recebeu o quê e quando: limita a frequência dos automáticos e mede quem usou depois da mensagem.
CREATE TABLE contact_log (
 user_id TEXT NOT NULL REFERENCES users(id),
 campaign_id TEXT NOT NULL REFERENCES campaigns(id),
 at INTEGER NOT NULL,
 PRIMARY KEY(campaign_id, user_id)
);
CREATE INDEX contact_log_user ON contact_log(user_id, at);

-- Lembretes automáticos já enviados (chave por regra: ex. primeiro uso por acesso, checkout por compra). Evita repetir.
CREATE TABLE automation_sent (
 key TEXT PRIMARY KEY CHECK(length(key) <= 200),
 user_id TEXT NOT NULL REFERENCES users(id),
 at INTEGER NOT NULL
);

-- Automáticos começam DESLIGADOS: nada sai sem o admin ligar no painel.
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES ('email_daily_limit','80',0);
