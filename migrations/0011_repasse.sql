-- Relatório de repasse entre as partes (Tooru e titular do De Rolê). DEC-063.
-- Tudo aqui é só registro e cálculo: o dinheiro continua caindo na conta Asaas do titular, sem split automático.
-- Nenhum valor comercial (percentual, custo) vem de fábrica: tudo é lançado no painel.

-- Valores reais de cada cobrança, lidos do Asaas (líquido depois da taxa, datas, parcela, número da fatura).
ALTER TABLE purchase_payments ADD COLUMN net_value_cents INTEGER;
ALTER TABLE purchase_payments ADD COLUMN installment_number INTEGER;
ALTER TABLE purchase_payments ADD COLUMN invoice_number TEXT;
ALTER TABLE purchase_payments ADD COLUMN confirmed_date TEXT;
ALTER TABLE purchase_payments ADD COLUMN payment_date TEXT;
ALTER TABLE purchase_payments ADD COLUMN credit_date TEXT;
ALTER TABLE purchase_payments ADD COLUMN estimated_credit_date TEXT;
ALTER TABLE purchase_payments ADD COLUMN anticipated INTEGER;
ALTER TABLE purchase_payments ADD COLUMN asaas_synced_at INTEGER;

-- Histórico de status de cada cobrança (só cresce): data do estorno e da contestação no relatório e trilha para auditoria.
CREATE TABLE payment_status_log (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 asaas_payment_id TEXT NOT NULL,
 status TEXT NOT NULL,
 at INTEGER NOT NULL
);
CREATE INDEX payment_status_log_pay ON payment_status_log(asaas_payment_id,at);
CREATE TRIGGER payment_status_log_no_update BEFORE UPDATE ON payment_status_log BEGIN SELECT RAISE(ABORT,'LOG_IMMUTABLE'); END;
CREATE TRIGGER payment_status_log_no_delete BEFORE DELETE ON payment_status_log BEGIN SELECT RAISE(ABORT,'LOG_IMMUTABLE'); END;
-- Ponto de partida do histórico: o status atual de cada cobrança já existente.
INSERT INTO payment_status_log(asaas_payment_id,status,at) SELECT asaas_payment_id,status,updated_at FROM purchase_payments;

-- Acordo entre as partes, versionado. Uma versão nunca muda nem some: mudar % = nova versão com data de início e motivo.
CREATE TABLE settlement_terms (
 id TEXT PRIMARY KEY,
 version INTEGER NOT NULL UNIQUE CHECK(version > 0),
 city_id TEXT REFERENCES cities(id),
 effective_from TEXT NOT NULL CHECK(effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
 tooru_bp INTEGER NOT NULL CHECK(tooru_bp BETWEEN 0 AND 10000),
 deductions_json TEXT NOT NULL DEFAULT '[]',
 fixed_costs_payer TEXT NOT NULL CHECK(fixed_costs_payer IN ('BEFORE_SPLIT','TOORU','OWNER')),
 fees_json TEXT NOT NULL,
 tooru_label TEXT NOT NULL,
 owner_label TEXT NOT NULL,
 tooru_signer TEXT,
 owner_signer TEXT,
 reason TEXT NOT NULL CHECK(length(reason) >= 3),
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX settlement_terms_eff ON settlement_terms(effective_from,version);
CREATE TRIGGER settlement_terms_no_update BEFORE UPDATE ON settlement_terms BEGIN SELECT RAISE(ABORT,'TERMS_IMMUTABLE'); END;
CREATE TRIGGER settlement_terms_no_delete BEFORE DELETE ON settlement_terms BEGIN SELECT RAISE(ABORT,'TERMS_IMMUTABLE'); END;

-- Custos fixos por mês (Cloudflare, domínio, outros). Lançamento errado não se apaga: é anulado com motivo.
CREATE TABLE settlement_costs (
 id TEXT PRIMARY KEY,
 month TEXT NOT NULL CHECK(month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
 city_id TEXT REFERENCES cities(id),
 label TEXT NOT NULL CHECK(length(label) BETWEEN 2 AND 80),
 amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
 note TEXT,
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 voided_at INTEGER,
 voided_by TEXT,
 void_reason TEXT
);
CREATE INDEX settlement_costs_month ON settlement_costs(month);
CREATE TRIGGER settlement_costs_no_delete BEFORE DELETE ON settlement_costs BEGIN SELECT RAISE(ABORT,'COST_IMMUTABLE'); END;
CREATE TRIGGER settlement_costs_only_void BEFORE UPDATE ON settlement_costs
WHEN OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL OR NEW.voided_by IS NULL OR NEW.void_reason IS NULL
 OR NEW.id<>OLD.id OR NEW.month<>OLD.month OR ifnull(NEW.city_id,'')<>ifnull(OLD.city_id,'') OR NEW.label<>OLD.label
 OR NEW.amount_cents<>OLD.amount_cents OR ifnull(NEW.note,'')<>ifnull(OLD.note,'') OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'COST_IMMUTABLE'); END;

-- Extrato do Asaas: importado pela API (só leitura) ou por arquivo exportado do Asaas. Linhas nunca mudam.
CREATE TABLE asaas_statement_batches (
 id TEXT PRIMARY KEY,
 source TEXT NOT NULL CHECK(source IN ('API','UPLOAD')),
 period_start TEXT NOT NULL,
 period_end TEXT NOT NULL,
 file_name TEXT,
 file_sha256 TEXT,
 rows_total INTEGER NOT NULL DEFAULT 0,
 rows_new INTEGER NOT NULL DEFAULT 0,
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE TABLE asaas_statement_lines (
 id TEXT PRIMARY KEY,
 date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
 type TEXT,
 value_cents INTEGER NOT NULL,
 balance_cents INTEGER,
 description TEXT,
 payment_id TEXT,
 source TEXT NOT NULL CHECK(source IN ('API','UPLOAD')),
 batch_id TEXT NOT NULL REFERENCES asaas_statement_batches(id),
 imported_at INTEGER NOT NULL
);
CREATE INDEX asaas_statement_lines_date ON asaas_statement_lines(date);
CREATE INDEX asaas_statement_lines_pay ON asaas_statement_lines(payment_id);
CREATE TRIGGER asaas_statement_no_update BEFORE UPDATE ON asaas_statement_lines BEGIN SELECT RAISE(ABORT,'STATEMENT_IMMUTABLE'); END;
CREATE TRIGGER asaas_statement_no_delete BEFORE DELETE ON asaas_statement_lines BEGIN SELECT RAISE(ABORT,'STATEMENT_IMMUTABLE'); END;

-- Fechamento de período: foto do relatório travada com hash encadeado ao fechamento anterior.
-- Só três coisas podem ser registradas depois, uma vez cada: a ciência do sócio, a substituição e a assinatura anexada.
CREATE TABLE settlement_closings (
 id TEXT PRIMARY KEY,
 seq INTEGER NOT NULL UNIQUE CHECK(seq > 0),
 period_start TEXT NOT NULL,
 period_end TEXT NOT NULL,
 city_id TEXT,
 edition_id TEXT,
 scope_label TEXT NOT NULL,
 report_json TEXT NOT NULL,
 report_sha256 TEXT NOT NULL CHECK(length(report_sha256)=64),
 prev_chain_sha256 TEXT NOT NULL CHECK(length(prev_chain_sha256)=64),
 chain_sha256 TEXT NOT NULL UNIQUE CHECK(length(chain_sha256)=64),
 divergence_note TEXT,
 closed_by TEXT NOT NULL,
 closed_at INTEGER NOT NULL,
 owner_ack_at INTEGER,
 owner_ack_by TEXT,
 owner_ack_note TEXT,
 superseded_by TEXT,
 superseded_at INTEGER,
 supersede_reason TEXT
);
CREATE INDEX settlement_closings_period ON settlement_closings(period_start,period_end);
CREATE TRIGGER settlement_closings_no_delete BEFORE DELETE ON settlement_closings BEGIN SELECT RAISE(ABORT,'CLOSING_IMMUTABLE'); END;
CREATE TRIGGER settlement_closings_locked BEFORE UPDATE ON settlement_closings
WHEN NEW.id<>OLD.id OR NEW.seq<>OLD.seq OR NEW.period_start<>OLD.period_start OR NEW.period_end<>OLD.period_end
 OR ifnull(NEW.city_id,'')<>ifnull(OLD.city_id,'') OR ifnull(NEW.edition_id,'')<>ifnull(OLD.edition_id,'') OR NEW.scope_label<>OLD.scope_label
 OR NEW.report_json<>OLD.report_json OR NEW.report_sha256<>OLD.report_sha256 OR NEW.prev_chain_sha256<>OLD.prev_chain_sha256
 OR NEW.chain_sha256<>OLD.chain_sha256 OR ifnull(NEW.divergence_note,'')<>ifnull(OLD.divergence_note,'')
 OR NEW.closed_by<>OLD.closed_by OR NEW.closed_at<>OLD.closed_at
 OR (OLD.owner_ack_at IS NOT NULL AND (NEW.owner_ack_at IS NOT OLD.owner_ack_at OR NEW.owner_ack_by IS NOT OLD.owner_ack_by OR NEW.owner_ack_note IS NOT OLD.owner_ack_note))
 OR (OLD.superseded_at IS NOT NULL AND (NEW.superseded_at IS NOT OLD.superseded_at OR NEW.superseded_by IS NOT OLD.superseded_by OR NEW.supersede_reason IS NOT OLD.supersede_reason))
BEGIN SELECT RAISE(ABORT,'CLOSING_IMMUTABLE'); END;

-- Acesso só leitura do sócio (titular do De Rolê) ao relatório, aos fechamentos e ao histórico. Login normal do clube.
CREATE TABLE finance_viewers (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 granted_by TEXT NOT NULL,
 granted_at INTEGER NOT NULL,
 revoked_at INTEGER,
 revoked_by TEXT
);
CREATE UNIQUE INDEX finance_viewers_active ON finance_viewers(user_id) WHERE revoked_at IS NULL;
