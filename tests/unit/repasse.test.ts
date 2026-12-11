import { describe, expect, it, vi, afterEach } from 'vitest';
import { world, asaasMock, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { partnerRepasseRoute, verifyChain } from '../../src/worker/routes/repasse';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';
import { buildReport, estimateFee, split, termsFor, type FeeTable, type PaymentInput, type Terms } from '../../src/shared/repasse';
import { upsertPayments } from '../../src/worker/lib/billing';

// Relatório de repasse (DEC-063). Valores de taxa e % abaixo são só de teste, não são o acordo do clube.
const FEES: FeeTable = { pixFixedCents: 100, cardFixedCents: 50, cardFixedPerInstallment: false, card1Bp: 300, card2to6Bp: 350, card7to12Bp: 400, card13to21Bp: 430, invoiceFeeCents: 0 };
const terms = (o: Partial<Terms> = {}): Terms => ({ id: 'agr_1', version: 1, cityId: null, effectiveFrom: '2027-01-01', tooruBp: 2000, deductions: [], fixedCostsPayer: 'BEFORE_SPLIT', fees: FEES, tooruLabel: 'Tooru', ownerLabel: 'De Rolê', tooruSigner: null, ownerSigner: null, reason: 'teste', ...o });
const pay = (o: Partial<PaymentInput> = {}): PaymentInput => ({ paymentId: 'pay_1', purchaseId: 'pur_1', cityId: 'cty_tl', editionId: 'edi_1', status: 'RECEIVED', billingType: 'PIX', valueCents: 10000, netCents: null, installments: 1, installmentNumber: null, saleDate: '2027-01-10', creditDate: '2027-01-10', history: [{ status: 'RECEIVED', date: '2027-01-10' }], invoiceNumber: null, ...o });

describe('cálculo do repasse', () => {
  it('divide sem perder centavo, nos três modos de custo fixo', () => {
    for (const payer of ['BEFORE_SPLIT', 'TOORU', 'OWNER'] as const) {
      const s = split(10001, 333, terms({ fixedCostsPayer: payer, tooruBp: 3333 }));
      expect(s.tooruCents + s.ownerCents).toBe(10001 - 333);
    }
    const before = split(10000, 1000, terms());
    expect([before.tooruCents, before.ownerCents]).toEqual([1800, 7200]);
    const tooru = split(10000, 1000, terms({ fixedCostsPayer: 'TOORU' }));
    expect([tooru.tooruCents, tooru.ownerCents]).toEqual([1000, 8000]);
    const owner = split(10000, 1000, terms({ fixedCostsPayer: 'OWNER' }));
    expect([owner.tooruCents, owner.ownerCents]).toEqual([2000, 7000]);
  });
  it('retenções configuráveis saem antes da divisão', () => {
    const s = split(10000, 0, terms({ deductions: [{ label: 'Reserva', bp: 1000 }] }));
    expect(s.deductions[0]!.cents).toBe(1000);
    expect([s.tooruCents, s.ownerCents]).toEqual([1800, 7200]);
  });
  it('usa o líquido real do Asaas quando existe e estima pela tabela quando não', () => {
    expect(estimateFee({ billingType: 'CREDIT_CARD', valueCents: 12000, installments: 3 }, FEES)).toBe(420 + 17);
    const r = buildReport({ start: '2027-01-01', end: '2027-01-31', terms: [terms()], costs: [], statement: [], cityId: null, generatedAt: Date.parse('2027-02-01'),
      payments: [pay({ netCents: 9901 }), pay({ paymentId: 'pay_2' })] });
    expect(r.totals.asaasFeeCents).toBe(99 + 100);
    expect(r.quality).toMatchObject({ realFees: 1, estimatedFees: 1 });
    expect(r.quality.warnings).toContain('TAXAS_ESTIMADAS');
    expect(r.totals.tooruCents + r.totals.ownerCents).toBe(r.totals.distributableCents);
  });
  it('estorno entra no mês em que aconteceu, não no mês da venda', () => {
    const p = pay({ netCents: 9900, status: 'REFUNDED', history: [{ status: 'RECEIVED', date: '2027-01-10' }, { status: 'REFUNDED', date: '2027-02-03' }] });
    const jan = buildReport({ start: '2027-01-01', end: '2027-01-31', terms: [terms()], costs: [], statement: [], cityId: null, generatedAt: 0, payments: [p] });
    const feb = buildReport({ start: '2027-02-01', end: '2027-02-28', terms: [terms()], costs: [], statement: [], cityId: null, generatedAt: 0, payments: [p] });
    expect(jan.totals.netCents).toBe(9900);
    expect(feb.totals.refundsCents).toBe(-10000);
    expect(feb.lines.map(l => l.kind)).toEqual(['ESTORNO']);
  });
  it('contestação sai e volta quando vencida', () => {
    const p = pay({ netCents: 9900, history: [{ status: 'RECEIVED', date: '2027-01-10' }, { status: 'CHARGEBACK_REQUESTED', date: '2027-01-15' }, { status: 'RECEIVED', date: '2027-01-25' }] });
    const r = buildReport({ start: '2027-01-01', end: '2027-01-31', terms: [terms()], costs: [], statement: [], cityId: null, generatedAt: 0, payments: [p] });
    expect(r.lines.map(l => l.kind)).toEqual(['VENDA', 'CONTESTACAO', 'CONTESTACAO_REVERTIDA']);
    expect(r.totals.netCents).toBe(9900);
  });
  it('mudança de % no meio do período divide o cálculo por versão; custo fixo proporcional aos dias', () => {
    const v2 = terms({ id: 'agr_2', version: 2, effectiveFrom: '2027-01-16', tooruBp: 3000, reason: 'novo acordo' });
    expect(termsFor([terms(), v2], '2027-01-15', 'cty_tl')?.version).toBe(1);
    const r = buildReport({ start: '2027-01-01', end: '2027-01-15', terms: [terms(), v2], cityId: null, generatedAt: 0, statement: [],
      costs: [{ id: 'c1', month: '2027-01', cityId: null, label: 'Hospedagem', amountCents: 3100 }],
      payments: [pay({ netCents: 10000 }), pay({ paymentId: 'pay_2', saleDate: '2027-01-20', netCents: 10000 })] });
    expect(r.costs[0]!.appliedCents).toBe(1500);
    expect(r.splits.map(s => s.termsVersion)).toEqual([1]);
    const full = buildReport({ start: '2027-01-01', end: '2027-01-31', terms: [terms(), v2], cityId: null, generatedAt: 0, statement: [], costs: [],
      payments: [pay({ netCents: 10000 }), pay({ paymentId: 'pay_2', saleDate: '2027-01-20', netCents: 10000 })] });
    expect(full.splits.map(s => [s.termsVersion, s.tooruCents])).toEqual([[1, 2000], [2, 3000]]);
  });
  it('confere com o extrato: bate, diverge, falta e linha sem cobrança', () => {
    const payments = [pay({ netCents: 9900 }), pay({ paymentId: 'pay_2', netCents: 9900, invoiceNumber: '123456' }), pay({ paymentId: 'pay_3', netCents: 9900 })];
    const r = buildReport({ start: '2027-01-01', end: '2027-01-31', terms: [terms()], costs: [], cityId: null, generatedAt: Date.parse('2027-02-01'), payments,
      statement: [
        { id: 'a', date: '2027-01-10', type: 'PAYMENT_RECEIVED', valueCents: 10000, description: null, paymentId: 'pay_1' },
        { id: 'b', date: '2027-01-10', type: 'PAYMENT_FEE', valueCents: -100, description: null, paymentId: 'pay_1' },
        { id: 'c', date: '2027-01-10', type: 'PAYMENT_RECEIVED', valueCents: 9800, description: 'Cobrança recebida - fatura nr. 123456', paymentId: null },
        { id: 'd', date: '2027-01-11', type: 'TRANSFER', valueCents: -5000, description: 'Transferência', paymentId: null },
      ] });
    expect(r.reconciliation).toMatchObject({ checked: 2, matched: 1, missing: ['pay_3'], unlinked: 1, unlinkedCents: -5000 });
    expect(r.reconciliation.divergent).toEqual([{ paymentId: 'pay_2', expectedCents: 9900, statementCents: 9800, diffCents: -100 }]);
    expect(r.quality.warnings).toContain('DIVERGENCIA_EXTRATO');
  });
});

// ---------- Rotas ----------
const adm: Auth = { user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null }, session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() }, roles: [{ role: 'ADMIN', location_id: null }] };
const socio: Auth = { user: { id: 'usr_bob', email: 'bob@example.com', name: 'Bob', blocked_at: null }, session: { token_hash: 'y', user_id: 'usr_bob', expires_at: Date.now() + 1e9, mfa_at: null }, roles: [] };
type Res = { status: number; body: Record<string, unknown> };
async function call(w: World, who: 'admin' | 'socio', method: string, path: string, data?: unknown): Promise<Res> {
  const base = who === 'admin' ? '/api/admin/repasse/' : '/api/repasse/';
  const req = new Request(`https://app.test${base}${path}`, { method, headers: data ? { 'content-type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined });
  const p = `${base}${path.split('?')[0]}`;
  try {
    const r = who === 'admin' ? await adminRoute(w.env, req, adm, p) : await partnerRepasseRoute(w.env, req, socio, p);
    if (!r) return { status: 404, body: { error: 'NOT_FOUND' } };
    return { status: r.status, body: await r.json() as Record<string, unknown> };
  } catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code, detail: e.detail } }; throw e; }
}
const TERMS_BODY = { effectiveFrom: '2026-01-01', tooruBp: 2000, fixedCostsPayer: 'BEFORE_SPLIT', fees: FEES, tooruLabel: 'Tooru', ownerLabel: 'De Rolê', reason: 'Acordo inicial (teste)' };
async function withSale(w: World, opts: { net?: number | null; date?: string } = {}) {
  await w.run(`INSERT INTO purchases(id,user_id,edition_id,kind,original_cents,amount_cents,max_installments,status,external_reference,created_at,updated_at,confirmed_at)
    VALUES('pur_1','usr_ana','edi_1','SELF',12000,12000,1,'CONFIRMED','CDR-1',?,?,?)`, w.t, w.t, Date.parse(`${opts.date ?? '2026-11-10'}T15:00:00Z`));
  await w.run(`INSERT INTO purchase_payments(asaas_payment_id,purchase_id,status,value_cents,billing_type,updated_at,net_value_cents,confirmed_date) VALUES('pay_1','pur_1','RECEIVED',12000,'PIX',?,?,?)`, w.t, opts.net === undefined ? 11900 : opts.net, opts.date ?? '2026-11-10');
  await w.run("INSERT INTO payment_status_log(asaas_payment_id,status,at) VALUES('pay_1','RECEIVED',?)", Date.parse(`${opts.date ?? '2026-11-10'}T15:00:00Z`));
}

describe('rotas do repasse', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('relatório com acordo, custo e fechamento travado com hash encadeado', async () => {
    const w = await world();
    await withSale(w);
    expect((await call(w, 'admin', 'POST', 'acordo', TERMS_BODY)).status).toBe(200);
    expect((await call(w, 'admin', 'POST', 'custos', { month: '2026-11', label: 'Hospedagem', amountCents: 3000 })).status).toBe(200);
    const rep = await call(w, 'admin', 'GET', 'relatorio?start=2026-11-01&end=2026-11-30');
    const totals = (rep.body.report as { totals: Record<string, number> }).totals;
    expect(totals).toMatchObject({ grossCents: 12000, asaasFeeCents: 100, costsCents: 3000, distributableCents: 8900, tooruCents: 1780, ownerCents: 7120 });

    // Sem extrato: só fecha com justificativa.
    expect((await call(w, 'admin', 'POST', 'fechamentos', { start: '2026-11-01', end: '2026-11-30' })).body.error).toBe('DIVERGENCE_NOTE_REQUIRED');
    const c1 = await call(w, 'admin', 'POST', 'fechamentos', { start: '2026-11-01', end: '2026-11-30', divergenceNote: 'Extrato conferido à parte' });
    expect(c1.status).toBe(200);
    expect((await call(w, 'admin', 'POST', 'fechamentos', { start: '2026-11-15', end: '2026-11-20', divergenceNote: 'x'.repeat(10) })).body.error).toBe('PERIOD_ALREADY_CLOSED');
    // Período travado: não aceita custo nem nova % que mude o passado.
    expect((await call(w, 'admin', 'POST', 'custos', { month: '2026-11', label: 'Domínio', amountCents: 500 })).body.error).toBe('PERIOD_CLOSED');
    expect((await call(w, 'admin', 'POST', 'acordo', { ...TERMS_BODY, effectiveFrom: '2026-11-20' })).body.error).toBe('PERIOD_CLOSED');
    expect((await call(w, 'admin', 'POST', 'acordo', { ...TERMS_BODY, effectiveFrom: '2026-12-01', tooruBp: 2500, reason: 'Revisão' })).status).toBe(200);

    // Foto imutável no banco e cadeia íntegra.
    await expect(w.run("UPDATE settlement_closings SET report_json='{}' WHERE id=?", c1.body.id)).rejects.toThrow(/CLOSING_IMMUTABLE/);
    await expect(w.run('DELETE FROM settlement_terms')).rejects.toThrow(/TERMS_IMMUTABLE/);
    expect(await verifyChain(w.env)).toMatchObject({ ok: true, checked: 1 });

    // Substituir e fechar de novo: a cadeia continua a partir do anterior.
    expect((await call(w, 'admin', 'POST', `fechamentos/${String(c1.body.id)}/substituir`, { reason: 'Corrigir custo lançado errado' })).status).toBe(200);
    const c2 = await call(w, 'admin', 'POST', 'fechamentos', { start: '2026-11-01', end: '2026-11-30', divergenceNote: 'Extrato conferido à parte' });
    expect(c2.status).toBe(200);
    const row = await w.db.prepare('SELECT prev_chain_sha256 FROM settlement_closings WHERE id=?').bind(c2.body.id).first<{ prev_chain_sha256: string }>();
    expect(row!.prev_chain_sha256).toBe(c1.body.chainSha256);
    expect(await verifyChain(w.env)).toMatchObject({ ok: true, checked: 2 });
  });

  it('sócio só lê e dá ciência; não altera nada; admin não dá ciência por ele', async () => {
    const w = await world();
    await withSale(w);
    await call(w, 'admin', 'POST', 'acordo', TERMS_BODY);
    expect((await call(w, 'socio', 'GET', 'relatorio?start=2026-11-01&end=2026-11-30')).status).toBe(403);
    expect((await call(w, 'admin', 'POST', 'socios', { email: 'bob@example.com' })).status).toBe(200);
    expect((await call(w, 'socio', 'GET', 'relatorio?start=2026-11-01&end=2026-11-30')).status).toBe(200);
    expect((await call(w, 'socio', 'POST', 'custos', { month: '2026-11', label: 'X', amountCents: 1 })).status).toBe(404);
    expect((await call(w, 'socio', 'POST', 'acordo', TERMS_BODY)).status).toBe(404);
    expect((await call(w, 'socio', 'GET', 'socios')).status).toBe(404);
    const c = await call(w, 'admin', 'POST', 'fechamentos', { start: '2026-11-01', end: '2026-11-30', divergenceNote: 'Sem extrato ainda' });
    expect((await call(w, 'admin', 'POST', `fechamentos/${String(c.body.id)}/ciencia`, {})).body.error).toBe('ONLY_PARTNER_ACKS');
    expect((await call(w, 'socio', 'GET', `fechamentos/${String(c.body.id)}`)).status).toBe(200);
    expect((await call(w, 'socio', 'POST', `fechamentos/${String(c.body.id)}/ciencia`, { note: 'Conferido' })).status).toBe(200);
    expect((await call(w, 'socio', 'POST', `fechamentos/${String(c.body.id)}/ciencia`, { note: 'De novo' })).body.error).toBe('ACK_NOT_ALLOWED');
    expect(await w.count("SELECT count(*) n FROM audit_events WHERE action='SETTLEMENT_CLOSING_VIEWED' AND actor_user_id='usr_bob'")).toBe(1);
    const viewers = (await call(w, 'admin', 'GET', 'socios')).body.viewers as Array<{ id: string }>;
    await call(w, 'admin', 'DELETE', `socios/${viewers[0]!.id}`);
    expect((await call(w, 'socio', 'GET', 'fechamentos')).status).toBe(403);
  });

  it('extrato por arquivo: sem duplicar no reenvio e conferência por cobrança', async () => {
    const w = await world();
    await withSale(w);
    await call(w, 'admin', 'POST', 'acordo', TERMS_BODY);
    const rows = [
      { date: '2026-11-10', description: 'Cobrança recebida', valueCents: 12000, balanceCents: 12000, type: 'PAYMENT_RECEIVED', paymentId: 'pay_1' },
      { date: '2026-11-10', description: 'Taxa', valueCents: -100, balanceCents: 11900, type: 'PAYMENT_FEE', paymentId: 'pay_1' },
    ];
    const up = await call(w, 'admin', 'POST', 'extrato/enviar', { fileName: 'extrato.csv', fileSha256: 'a'.repeat(64), rows });
    expect(up.body).toMatchObject({ rows: 2, new: 2 });
    expect((await call(w, 'admin', 'POST', 'extrato/enviar', { fileName: 'extrato.csv', fileSha256: 'a'.repeat(64), rows })).body).toMatchObject({ new: 0 });
    const rep = (await call(w, 'admin', 'GET', 'relatorio?start=2026-11-01&end=2026-11-30')).body as { report: { reconciliation: Record<string, unknown>; quality: { warnings: string[] } }; };
    expect(rep.report.reconciliation).toMatchObject({ checked: 1, matched: 1, divergent: [] });
    expect(rep.report.quality.warnings).toEqual([]);
    // Sem pendência, fecha sem justificativa.
    expect((await call(w, 'admin', 'POST', 'fechamentos', { start: '2026-11-01', end: '2026-11-30' })).status).toBe(200);
  });

  it('extrato e cobranças lidos do Asaas (só leitura)', async () => {
    const w = await world();
    await withSale(w, { net: null });
    const m = asaasMock({
      'GET /payments/pay_1': () => ({ id: 'pay_1', status: 'RECEIVED', value: 120, netValue: 118.5, billingType: 'PIX', confirmedDate: '2026-11-10', creditDate: '2026-11-10', invoiceNumber: 987654 }),
      'GET /financialTransactions': () => ({ hasMore: false, data: [{ id: 'ft_1', value: 118.5, balance: 118.5, type: 'PAYMENT_RECEIVED', date: '2026-11-10', description: 'Cobrança recebida', paymentId: 'pay_1' }] }),
    });
    vi.stubGlobal('fetch', m.fn);
    expect((await call(w, 'admin', 'POST', 'sincronizar', {})).body).toMatchObject({ done: true, updated: 1 });
    const pp = await w.db.prepare("SELECT net_value_cents,invoice_number FROM purchase_payments WHERE asaas_payment_id='pay_1'").first();
    expect(pp).toEqual({ net_value_cents: 11850, invoice_number: '987654' });
    expect((await call(w, 'admin', 'POST', 'extrato/sincronizar', { start: '2026-11-01', end: '2026-11-30' })).body).toMatchObject({ rows: 1, new: 1, done: true });
    expect(m.calls.every(c => c.method === 'GET')).toBe(true);
  });

  it('histórico de status registra só mudanças', async () => {
    const w = await world();
    await withSale(w);
    const base = { id: 'pay_1', value: 120, billingType: 'PIX' };
    await upsertPayments(w.env, 'pur_1', [{ ...base, status: 'RECEIVED' }]);
    await upsertPayments(w.env, 'pur_1', [{ ...base, status: 'REFUNDED' }]);
    await upsertPayments(w.env, 'pur_1', [{ ...base, status: 'REFUNDED' }]);
    const log = await w.db.prepare("SELECT status FROM payment_status_log WHERE asaas_payment_id='pay_1' ORDER BY id").all<{ status: string }>();
    expect(log.results.map(r => r.status)).toEqual(['RECEIVED', 'REFUNDED']);
  });
});
