import { afterEach, describe, expect, it, vi } from 'vitest';
import { asaasMock, world } from '../helpers/fixtures';
import { checkoutPaymentsFor, redeemGift, requestRefund, startPurchase, verifyPurchase } from '../../src/worker/lib/billing';
import { decryptText } from '../../src/worker/lib/crypto';
import { ApiError } from '../../src/worker/lib/http';
import { contentSecurityPolicy } from '../../src/worker/index';
import { confirmRedemption, issueChallenge } from '../../src/worker/lib/redeem';

// Auditoria de segurança (11/12/2026): nenhum acesso sem pagamento confirmado pelo Asaas.
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { if (e instanceof ApiError) return e.code; throw e; } };
const ana = { id: 'usr_ana', email: 'ana@example.com', name: 'Ana' };
const bob = { id: 'usr_bob', email: 'bob@example.com', name: 'Bob' };
afterEach(() => vi.unstubAllGlobals());

function fakeAsaas(payments: Array<Record<string, unknown>>) {
  let n = 0;
  vi.stubGlobal('fetch', asaasMock({
    'POST /checkouts': () => ({ id: `chk_${++n}`, link: `https://sandbox.asaas.com/checkoutSession/show?id=chk_${n}` }),
    'GET /payments': () => ({ data: payments, hasMore: false }),
  }).fn);
}

describe('cobranças de outro checkout não liberam acesso', () => {
  const p = { asaas_checkout_id: 'chk_1', external_reference: 'CDR-AAAAAAAAAA', max_installments: 3 };
  it('descarta cobrança de outro checkout ou de outra compra do clube', () => {
    const r = checkoutPaymentsFor(p, [
      { id: 'pay_1', status: 'CONFIRMED', value: 120, externalReference: 'CDR-AAAAAAAAAA' },
      { id: 'pay_2', status: 'CONFIRMED', value: 120, externalReference: 'CDR-BBBBBBBBBB' },
      { id: 'pay_3', status: 'CONFIRMED', value: 120, checkoutSession: 'chk_9' } as never,
      { id: 'pay_4', status: 'CONFIRMED', value: 120 },
    ]);
    expect(r.map(x => x.id)).toEqual(['pay_1', 'pay_4']);
  });
  it('lista grande demais (filtro ignorado) não confirma nada', async () => {
    const w = await world();
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `pay_${i}`, status: 'RECEIVED', value: 120 }));
    fakeAsaas(many);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    await expect(verifyPurchase(w.env, purchaseId)).rejects.toThrow('ASAAS_CHECKOUT_PAYMENTS_ANOMALY');
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE user_id='usr_bob'")).toBe(0);
  });
  it('pagamento menor que o valor da compra não libera', async () => {
    const w = await world();
    fakeAsaas([{ id: 'pay_1', status: 'RECEIVED', value: 5 }]);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    expect(await verifyPurchase(w.env, purchaseId)).toBe('PENDING');
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE user_id='usr_bob'")).toBe(0);
  });
  it('cobrança pendente ou vencida não libera', async () => {
    const w = await world();
    const payments = [{ id: 'pay_1', status: 'PENDING', value: 120 }];
    fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    expect(await verifyPurchase(w.env, purchaseId)).toBe('PENDING');
    payments[0]!.status = 'OVERDUE';
    expect(await verifyPurchase(w.env, purchaseId)).toBe('PENDING');
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE user_id='usr_bob'")).toBe(0);
  });
});

describe('presente durante disputa (chargeback)', () => {
  it('código fica retido na disputa, volta se a disputa for ganha e é revogado no estorno', async () => {
    const w = await world();
    const payments = [{ id: 'pay_1', status: 'CONFIRMED', value: 120 }];
    fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', ana, 'edi_1', 'GIFT');
    await verifyPurchase(w.env, purchaseId);
    const g = await w.db.prepare('SELECT code_enc FROM gift_codes WHERE purchase_id=?').bind(purchaseId).first<{ code_enc: string }>();
    const gift = await decryptText(w.env, g!.code_enc);
    payments[0]!.status = 'CHARGEBACK_REQUESTED';
    expect(await verifyPurchase(w.env, purchaseId)).toBe('DISPUTED');
    expect(await code(redeemGift(w.env, 'usr_bob', gift))).toBe('GIFT_INVALID');
    payments[0]!.status = 'AWAITING_CHARGEBACK_REVERSAL';
    await verifyPurchase(w.env, purchaseId);
    expect(await code(redeemGift(w.env, 'usr_bob', gift))).toBe('OK');
    payments[0]!.status = 'REFUNDED';
    expect(await verifyPurchase(w.env, purchaseId)).toBe('REFUNDED');
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE user_id='usr_bob' AND status='ACTIVE'")).toBe(0);
  });
  it('presente de compra que não está confirmada não ativa', async () => {
    const w = await world();
    fakeAsaas([{ id: 'pay_1', status: 'CONFIRMED', value: 120 }]);
    const { purchaseId } = await startPurchase(w.env, 'https://app', ana, 'edi_1', 'GIFT');
    await verifyPurchase(w.env, purchaseId);
    const g = await w.db.prepare('SELECT code_enc FROM gift_codes WHERE purchase_id=?').bind(purchaseId).first<{ code_enc: string }>();
    await w.run("UPDATE purchases SET status='REVIEW' WHERE id=?", purchaseId);
    expect(await code(redeemGift(w.env, 'usr_bob', await decryptText(w.env, g!.code_enc)))).toBe('GIFT_INVALID');
  });
});

describe('cancelamento de compra alheia', () => {
  it('responde como inexistente, sem revelar o estado da compra de outra pessoa', async () => {
    const w = await world();
    fakeAsaas([]);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    expect(await code(requestRefund(w.env, purchaseId, 'usr_ana', 'teste', false))).toBe('NOT_FOUND');
  });
});

describe('cancelamento em 7 dias com cupom usado (DEC-059)', () => {
  it('vai para análise do admin, sem estorno automático nem corte de acesso', async () => {
    const w = await world();
    const payments = [{ id: 'pay_1', status: 'CONFIRMED', value: 120 }];
    fakeAsaas(payments);
    const { purchaseId } = await startPurchase(w.env, 'https://app', bob, 'edi_1', 'SELF');
    await verifyPurchase(w.env, purchaseId);
    const ch = await issueChallenge(w.env, 'usr_bob', 'off_1');
    await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-0123456789abcdef' });
    expect((await requestRefund(w.env, purchaseId, 'usr_bob', 'desisti', false)).status).toBe('EM_ANALISE');
    expect(payments[0]!.status).toBe('CONFIRMED');
    expect(await w.count("SELECT COUNT(*) n FROM entitlements WHERE purchase_id=? AND status='ACTIVE'", purchaseId)).toBe(1);
    expect(await w.count('SELECT COUNT(*) n FROM purchases WHERE id=? AND cancel_requested_at IS NOT NULL', purchaseId)).toBe(1);
  });
});

describe('política de conteúdo (CSP)', () => {
  it('só libera scripts do próprio site e do Turnstile, e inclui a origem do mapa', () => {
    const csp = contentSecurityPolicy({ MAP_STYLE_URL: 'https://mapa.exemplo.com/style.json' });
    expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(csp).toContain('https://mapa.exemplo.com');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-eval');
  });
});
