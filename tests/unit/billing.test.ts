import { afterEach, describe, expect, it, vi } from 'vitest';
import { asaasMock, DAY, world, type World } from '../helpers/fixtures';
import { drainAsaasInbox, quote, redeemGift, reconcile, requestRefund, startPurchase, verifyPurchase, type Edition } from '../../src/worker/lib/billing';
import { asaasWebhook } from '../../src/worker/routes/webhook';
import { financialState } from '../../src/worker/lib/asaas';
import { decryptText } from '../../src/worker/lib/crypto';
import { ApiError } from '../../src/worker/lib/http';

const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { if (e instanceof ApiError) return e.code; throw e; } };
const bob = { id: 'usr_bob', email: 'bob@example.com', name: 'Bob' };
afterEach(() => vi.unstubAllGlobals());

/** Asaas simulado: um checkout e uma lista de cobranças mutável. */
function fakeAsaas(payments: Array<Record<string, unknown>>) {
  let n = 0;
  const m = asaasMock({
    'POST /checkouts': () => ({ id: `chk_${++n}`, link: `https://sandbox.asaas.com/checkoutSession/show?id=chk_${n}` }),
    'GET /payments': () => ({ data: payments, hasMore: false }),
    'GET /payments/(pay_[A-Za-z0-9_]+)': (_i, url) => payments.find(p => p.id === url.pathname.split('/').pop()) ?? new Response('{}', { status: 404 }),
    'POST /payments/(pay_[A-Za-z0-9_]+)/refund': (_i, url) => { const p = payments.find(x => x.id === url.pathname.split('/')[3]); if (p) p.status = 'REFUNDED'; return { ok: true }; },
  });
  vi.stubGlobal('fetch', m.fn);
  return m;
}
const webhook = (w: World, body: unknown, token = 'whsec-test-0123456789abcdef0123456789') =>
  asaasWebhook(w.env, new Request('https://x/api/webhooks/asaas', { method: 'POST', headers: { 'asaas-access-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) }));

describe('compra e pagamento', () => {
  it('checkout é criado com valor, parcelas e referência da compra', async () => {
    const w = await world();
    const m = fakeAsaas([]);
    const r = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    expect(r.checkoutUrl).toContain('checkoutSession');
    const body = m.calls[0]!.body as { items: Array<{ value: number; imageBase64: string }>; installment: { maxInstallmentCount: number }; externalReference: string; billingTypes: string[] };
    expect(body.items[0]!.value).toBe(120);
    expect(body.installment.maxInstallmentCount).toBe(3);
    expect(body.billingTypes).toEqual(expect.arrayContaining(['PIX', 'CREDIT_CARD']));
    expect(Buffer.from(body.items[0]!.imageBase64, 'base64').subarray(1, 4).toString()).toBe('PNG');
    // Dados parciais do cliente fazem o Asaas exigir CPF/endereço completos (visto no sandbox em 10/12): não enviar.
    expect(body).not.toHaveProperty('customerData');
    // Segunda tentativa reaproveita o checkout pendente.
    expect((await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF')).reused).toBe(true);
  });

  it('não abre checkout com preço ou parcelas divergentes da cotação revisada', async () => {
    const w = await world();
    const m = fakeAsaas([]);
    expect(await code(startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF', null, { amountCents: 11900, maxInstallments: 3 }))).toBe('QUOTE_CHANGED');
    expect(m.calls.filter(c => c.method === 'POST' && c.path === '/checkouts')).toHaveLength(0);
    const first = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF', null, { amountCents: 12000, maxInstallments: 3 });
    await w.run('UPDATE editions SET price_cents=? WHERE id=?', 13000, 'edi_1');
    expect(await code(startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF', null, { amountCents: 13000, maxInstallments: 3 }))).toBe('PENDING_CHECKOUT_MISMATCH');
    expect(m.calls.filter(c => c.method === 'POST' && c.path === '/checkouts')).toHaveLength(1);
    expect(await w.count("SELECT COUNT(*) n FROM purchases WHERE id=? AND status='PENDING'", first.purchaseId)).toBe(1);
  });

  it('sem edição à venda não vende; quem já tem acesso não compra de novo', async () => {
    const w = await world();
    fakeAsaas([]);
    expect(await code(startPurchase(w.env, 'https://app', { id: 'usr_ana', email: 'ana@example.com', name: 'Ana' }, 'edi_1', 'SELF'))).toBe('ALREADY_HAS_ACCESS');
    await w.run('UPDATE editions SET sale_ends_at=? WHERE id=?', w.t - 1000, 'edi_1');
    expect(await code(startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF'))).toBe('EDITION_NOT_ON_SALE');
  });

  it('falha no Asaas marca a compra como FAILED e responde 502', async () => {
    const w = await world();
    vi.stubGlobal('fetch', async () => new Response('{"errors":[]}', { status: 500 }));
    expect(await code(startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF'))).toBe('CHECKOUT_UNAVAILABLE');
    expect(await w.count("SELECT COUNT(*) n FROM purchases WHERE status='FAILED'")).toBe(1);
  });

  it('webhook só grava; acesso sai da consulta oficial, uma única vez, mesmo com eventos duplicados e fora de ordem', async () => {
    const w = await world();
    const payments: Array<Record<string, unknown>> = [];
    fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    // PAYMENT_CONFIRMED chega antes do pagamento aparecer na lista: nada é liberado.
    expect((await webhook(w, { id: 'evt_1', event: 'CHECKOUT_PAID', checkout: { id: 'chk_1' } })).status).toBe(200);
    await drainAsaasInbox(w.env);
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE user_id='usr_bob'")).toBe(0);
    payments.push({ id: 'pay_1', status: 'CONFIRMED', value: 120, billingType: 'PIX', externalReference: 'x' });
    for (const id of ['evt_2', 'evt_2', 'evt_3']) await webhook(w, { id, event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_1' } });
    await webhook(w, { id: 'evt_4', event: 'CHECKOUT_PAID', checkout: { id: 'chk_1' } });
    await drainAsaasInbox(w.env);
    expect(await w.count("SELECT COUNT(*) n FROM asaas_events")).toBe(4);
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE user_id='usr_bob' AND status='ACTIVE'")).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='PURCHASE_CONFIRMED'")).toBe(1);
    expect(await verifyPurchase(w.env, purchaseId)).toBe('CONFIRMED');
  });

  it('webhook sem token válido ou com evento conflitante é recusado', async () => {
    const w = await world();
    expect((await webhook(w, { id: 'evt_1', event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_1' } }, 'errado')).status).toBe(401);
    expect((await webhook(w, { id: 'evt_1', event: 'PAYMENT_CONFIRMED' })).status).toBe(400);
    await webhook(w, { id: 'evt_1', event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_1' } });
    expect((await webhook(w, { id: 'evt_1', event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_2' } })).status).toBe(409);
  });

  it('conciliação libera acesso mesmo se o webhook se perdeu', async () => {
    const w = await world();
    const payments: Array<Record<string, unknown>> = [];
    fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    payments.push({ id: 'pay_1', status: 'RECEIVED', value: 120, billingType: 'PIX' });
    await w.run('UPDATE purchases SET updated_at=? WHERE id=?', w.t - 10 * 60000, purchaseId);
    expect(await reconcile(w.env)).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=?", purchaseId)).toBe(1);
  });

  it('concilia compra antiga enquanto a edição está vigente', async () => {
    const w = await world();
    const payments = [{ id: 'pay_1', status: 'CONFIRMED', value: 120 }];
    fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    await verifyPurchase(w.env, purchaseId);
    await w.run('UPDATE purchases SET confirmed_at=?,updated_at=? WHERE id=?', w.t - 90 * DAY, w.t - 2 * DAY, purchaseId);
    payments[0]!.status = 'CHARGEBACK_REQUESTED';
    expect(await reconcile(w.env)).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=? AND status='SUSPENDED'", purchaseId)).toBe(1);
  });

  it('chargeback suspende; disputa ganha reativa; estorno revoga', async () => {
    const w = await world();
    const payments: Array<Record<string, unknown>> = [{ id: 'pay_1', status: 'CONFIRMED', value: 120 }];
    fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    await verifyPurchase(w.env, purchaseId);
    payments[0]!.status = 'CHARGEBACK_REQUESTED';
    expect(await verifyPurchase(w.env, purchaseId)).toBe('DISPUTED');
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=? AND status='SUSPENDED'", purchaseId)).toBe(1);
    payments[0]!.status = 'AWAITING_CHARGEBACK_REVERSAL';
    await verifyPurchase(w.env, purchaseId);
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=? AND status='ACTIVE'", purchaseId)).toBe(1);
    payments[0]!.status = 'REFUNDED';
    expect(await verifyPurchase(w.env, purchaseId)).toBe('REFUNDED');
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=? AND status='REVOKED'", purchaseId)).toBe(1);
  });

  it('pagamento depois do fim da edição vai para análise, sem liberar acesso', async () => {
    const w = await world();
    const payments = [{ id: 'pay_1', status: 'CONFIRMED', value: 120 }];
    fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    await w.run('UPDATE editions SET sale_ends_at=?,valid_until=? WHERE id=?', w.t - 2000, w.t - 1000, 'edi_1');
    expect(await verifyPurchase(w.env, purchaseId)).toBe('REVIEW');
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE user_id='usr_bob'")).toBe(0);
  });

  it('cancelamento em 7 dias estorna e suspende na hora; depois disso vai para análise', async () => {
    const w = await world();
    const payments = [{ id: 'pay_1', status: 'CONFIRMED', value: 120 }];
    const m = fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    await verifyPurchase(w.env, purchaseId);
    expect((await requestRefund(w.env, purchaseId, 'usr_bob', 'desisti', false)).status).toBe('ESTORNO_SOLICITADO');
    expect(m.calls.some(c => c.method === 'POST' && c.path === '/payments/pay_1/refund')).toBe(true);
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=? AND status='SUSPENDED'", purchaseId)).toBe(1);
    await verifyPurchase(w.env, purchaseId);
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=? AND status='REVOKED'", purchaseId)).toBe(1);

    const w2 = await world();
    fakeAsaas([{ id: 'pay_9', status: 'CONFIRMED', value: 120 }]);
    const p2 = await startPurchase(w2.env, 'https://app', bob, 'edi_1', 'SELF');
    await verifyPurchase(w2.env, p2.purchaseId);
    await w2.run('UPDATE purchases SET confirmed_at=? WHERE id=?', w2.t - 8 * DAY, p2.purchaseId);
    expect((await requestRefund(w2.env, p2.purchaseId, 'usr_bob', 'desisti', false)).status).toBe('EM_ANALISE');
    expect(await w2.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=? AND status='ACTIVE'", p2.purchaseId)).toBe(1);
  });

  it('presente: compra gera código, outra pessoa ativa uma vez só', async () => {
    const w = await world();
    fakeAsaas([{ id: 'pay_1', status: 'CONFIRMED', value: 120 }]);
    const { purchaseId } = await startPurchase(w.env, 'https://app', { id: 'usr_ana', email: 'ana@example.com', name: 'Ana' }, 'edi_1', 'GIFT');
    await verifyPurchase(w.env, purchaseId);
    const g = await w.db.prepare('SELECT code_enc FROM gift_codes WHERE purchase_id=?').bind(purchaseId).first<{ code_enc: string }>();
    const gift = await decryptText(w.env, g!.code_enc);
    expect(gift).toMatch(/^ROLE-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    await redeemGift(w.env, 'usr_bob', gift.toLowerCase());
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE user_id='usr_bob' AND source='GIFT'")).toBe(1);
    expect(await code(redeemGift(w.env, 'usr_op', gift))).toBe('GIFT_INVALID');
  });

  it('cupom promocional respeita valor mínimo e limite de usos', async () => {
    const w = await world();
    await w.run(`INSERT INTO promo_codes(id,code,kind,value,valid_from,valid_until,max_uses,created_by,created_at) VALUES('prm_1','LANCA10','PERCENT',10,?,?,1,'usr_adm',?)`, w.t - DAY, w.t + DAY, w.t);
    const ed = (await w.db.prepare("SELECT * FROM editions WHERE id='edi_1'").first<Edition>())!;
    const q = await quote(w.env, ed, 'lanca10');
    expect(q.amount).toBe(10800);
    await w.run("UPDATE promo_codes SET used_count=1 WHERE id='prm_1'");
    expect(await code(quote(w.env, ed, 'LANCA10'))).not.toBe('OK');
  });
});

describe('estado financeiro', () => {
  it('parcelado só é pago quando todas as cobranças estão pagas e somam o total', () => {
    expect(financialState([{ status: 'CONFIRMED', value_cents: 4000 }, { status: 'PENDING', value_cents: 4000 }], 8000)).toBe('PENDING');
    expect(financialState([{ status: 'CONFIRMED', value_cents: 4000 }, { status: 'CONFIRMED', value_cents: 4000 }], 8000)).toBe('PAID');
    expect(financialState([{ status: 'CONFIRMED', value_cents: 4000 }], 8000)).toBe('PENDING');
    expect(financialState([{ status: 'CONFIRMED', value_cents: 8000 }, { status: 'CHARGEBACK_DISPUTE', value_cents: 1 }], 8000)).toBe('DISPUTED');
    expect(financialState([{ status: 'DELETED', value_cents: 8000 }], 8000)).toBe('PENDING');
  });
});
