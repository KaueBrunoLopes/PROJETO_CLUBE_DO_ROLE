import type { Env } from './env';
import { fail } from './http';
import { newId, now, randomCode, sha256 } from './util';
import { auditStmt } from './audit';
import { entitlementOf, isLimitedCourtesy, upgradeCourtesyStmts } from './cortesia';
import { encryptText } from './crypto';
import { enqueueEmailStmt, layout } from './email';
import { formatBRL } from '../../shared/money';
import { createCheckout, financialState, listCheckoutPayments, getPayment, refundPayment, AsaasError, type AsaasPayment } from './asaas';

export type Edition = {
  id: string; city_id: string; name: string; sale_starts_at: number; sale_ends_at: number; valid_from: number; valid_until: number;
  price_cents: number; max_installments: number; status: string;
};
export type Purchase = {
  id: string; user_id: string; edition_id: string; kind: 'SELF' | 'GIFT'; original_cents: number; discount_cents: number; amount_cents: number;
  max_installments: number; promo_code_id: string | null; status: string; external_reference: string; asaas_checkout_id: string | null;
  checkout_url: string | null; created_at: number; confirmed_at: number | null; cancel_requested_at: number | null;
};
const MIN_CHARGE_CENTS = 500;
const CHECKOUT_MINUTES = 120;
const REFUND_WINDOW_MS = 7 * 24 * 3600 * 1000;

export function editionOnSale(e: Edition, t = now()): boolean {
  return e.status === 'PUBLISHED' && e.sale_starts_at <= t && t < e.sale_ends_at && t < e.valid_until;
}

export async function quote(env: Env, edition: Edition, promoCode?: string | null) {
  let discount = 0, promoId: string | null = null;
  if (promoCode) {
    const p = await env.DB.prepare('SELECT id,kind,value,edition_id,valid_from,valid_until,max_uses,used_count,active FROM promo_codes WHERE code=?')
      .bind(promoCode.trim()).first<{ id: string; kind: string; value: number; edition_id: string | null; valid_from: number; valid_until: number; max_uses: number; used_count: number; active: number }>();
    const t = now();
    if (!p || !p.active || t < p.valid_from || t >= p.valid_until || p.used_count >= p.max_uses || (p.edition_id && p.edition_id !== edition.id)) fail(422, 'PROMO_INVALID');
    discount = p!.kind === 'PERCENT' ? Math.floor((edition.price_cents * p!.value) / 100) : p!.value;
    discount = Math.min(discount, edition.price_cents - MIN_CHARGE_CENTS);
    if (discount < 0) discount = 0;
    promoId = p!.id;
  }
  return { original: edition.price_cents, discount, amount: edition.price_cents - discount, promoId };
}

export async function startPurchase(env: Env, origin: string, user: { id: string; email: string; name: string | null }, editionId: string, kind: 'SELF' | 'GIFT', promoCode?: string | null, expected?: { amountCents: number; maxInstallments: number }) {
  const edition = await env.DB.prepare('SELECT * FROM editions WHERE id=?').bind(editionId).first<Edition>();
  if (!edition || !editionOnSale(edition)) fail(409, 'EDITION_NOT_ON_SALE');
  if (kind === 'SELF') {
    // Cortesia limitada (cupons escolhidos ou prazo curto) não impede comprar: a compra vira acesso completo.
    const ent = await entitlementOf(env.DB, user.id, editionId);
    if (ent && ent.status !== 'REVOKED' && !isLimitedCourtesy(ent)) fail(409, 'ALREADY_HAS_ACCESS');
    const pending = await env.DB.prepare("SELECT id,checkout_url,created_at,amount_cents,discount_cents,max_installments FROM purchases WHERE user_id=? AND edition_id=? AND kind='SELF' AND status='PENDING' ORDER BY created_at DESC LIMIT 1")
      .bind(user.id, editionId).first<{ id: string; checkout_url: string; created_at: number; amount_cents: number; discount_cents: number; max_installments: number }>();
    if (pending && now() - pending.created_at < (CHECKOUT_MINUTES - 5) * 60000 && !promoCode) {
      // Nunca substituir silenciosamente o valor revisado por um checkout antigo.
      const current = await quote(env, edition!, null);
      if (expected && (expected.amountCents !== current.amount || expected.maxInstallments !== edition!.max_installments)) fail(409, 'QUOTE_CHANGED');
      if (pending.amount_cents !== current.amount || pending.discount_cents !== current.discount || pending.max_installments !== edition!.max_installments) fail(409, 'PENDING_CHECKOUT_MISMATCH');
      return { purchaseId: pending.id, checkoutUrl: pending.checkout_url, reused: true };
    }
  }
  const q = await quote(env, edition!, promoCode);
  if (expected && (expected.amountCents !== q.amount || expected.maxInstallments !== edition!.max_installments)) fail(409, 'QUOTE_CHANGED');
  if (q.amount < MIN_CHARGE_CENTS) fail(422, 'AMOUNT_TOO_LOW');
  const id = newId('pur');
  const ref = `CDR-${randomCode(10)}`;
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO purchases(id,user_id,edition_id,kind,original_cents,discount_cents,amount_cents,max_installments,promo_code_id,status,external_reference,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,'CREATED',?,?,?)`).bind(id, user.id, editionId, kind, q.original, q.discount, q.amount, edition!.max_installments, q.promoId, ref, t, t),
    auditStmt(env.DB, user.id, 'PURCHASE_CREATED', 'purchase', id, { editionId, kind, amount: q.amount, promo: !!q.promoId }),
  ]);
  const minutes = Math.min(CHECKOUT_MINUTES, Math.max(10, Math.floor((edition!.sale_ends_at - t) / 60000)));
  let checkout: { id: string; link: string };
  try {
    checkout = await createCheckout(env, {
      externalReference: ref, amountCents: q.amount, maxInstallments: edition!.max_installments,
      itemName: 'Clube do Rolê', itemDescription: `${edition!.name}${kind === 'GIFT' ? ' (presente)' : ''}`,
      returnUrl: `${origin}/#/compra/${id}`, minutesToExpire: minutes,
    });
  } catch (e) {
    await env.DB.prepare("UPDATE purchases SET status='FAILED',updated_at=?,review_reason=? WHERE id=?").bind(now(), `CHECKOUT_ERROR ${(e as Error).message}${e instanceof AsaasError ? ` ${e.body}` : ''}`.slice(0, 500), id).run();
    fail(502, 'CHECKOUT_UNAVAILABLE');
  }
  await env.DB.prepare("UPDATE purchases SET status='PENDING',asaas_checkout_id=?,checkout_url=?,updated_at=? WHERE id=? AND status='CREATED'")
    .bind(checkout!.id, checkout!.link, now(), id).run();
  return { purchaseId: id, checkoutUrl: checkout!.link, reused: false };
}

export async function upsertPayments(env: Env, purchaseId: string, payments: AsaasPayment[]) {
  if (!payments.length) return;
  const t = now();
  const day = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
  await env.DB.batch(payments.flatMap(p => {
    const status = p.deleted ? 'DELETED' : p.status;
    return [
      // Histórico de status (DEC-063): só grava quando o status muda; antes do upsert para comparar com o valor antigo.
      env.DB.prepare(`INSERT INTO payment_status_log(asaas_payment_id,status,at) SELECT ?,?,?
        WHERE NOT EXISTS (SELECT 1 FROM purchase_payments WHERE asaas_payment_id=? AND (status=? OR purchase_id<>?))`)
        .bind(p.id, status, t, p.id, status, purchaseId),
      env.DB.prepare(
        `INSERT INTO purchase_payments(asaas_payment_id,purchase_id,status,value_cents,billing_type,updated_at,net_value_cents,installment_number,invoice_number,confirmed_date,payment_date,credit_date,estimated_credit_date,anticipated,asaas_synced_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(asaas_payment_id) DO UPDATE SET status=excluded.status,value_cents=excluded.value_cents,billing_type=excluded.billing_type,updated_at=excluded.updated_at,
           net_value_cents=coalesce(excluded.net_value_cents,purchase_payments.net_value_cents),installment_number=coalesce(excluded.installment_number,purchase_payments.installment_number),
           invoice_number=coalesce(excluded.invoice_number,purchase_payments.invoice_number),confirmed_date=coalesce(excluded.confirmed_date,purchase_payments.confirmed_date),
           payment_date=coalesce(excluded.payment_date,purchase_payments.payment_date),credit_date=coalesce(excluded.credit_date,purchase_payments.credit_date),
           estimated_credit_date=coalesce(excluded.estimated_credit_date,purchase_payments.estimated_credit_date),anticipated=coalesce(excluded.anticipated,purchase_payments.anticipated),
           asaas_synced_at=excluded.asaas_synced_at
         WHERE purchase_payments.purchase_id=excluded.purchase_id`)
        .bind(p.id, purchaseId, status, Math.round(p.value * 100), p.billingType ?? null, t,
          typeof p.netValue === 'number' ? Math.round(p.netValue * 100) : null, p.installmentNumber ?? null,
          p.invoiceNumber === null || p.invoiceNumber === undefined ? null : String(p.invoiceNumber),
          day(p.confirmedDate), day(p.paymentDate), day(p.creditDate), day(p.estimatedCreditDate),
          typeof p.anticipated === 'boolean' ? (p.anticipated ? 1 : 0) : null, t),
    ];
  }));
}

/**
 * Defesa extra sobre o filtro checkoutSession do Asaas: se a lista vier com cobranças de outra compra
 * (outro checkout ou outra referência CDR-) elas são descartadas; se vier grande demais para um único
 * checkout (ex.: filtro ignorado e a conta inteira listada), nada é confirmado e o evento vai para análise.
 */
export function checkoutPaymentsFor(p: Pick<Purchase, 'asaas_checkout_id' | 'external_reference' | 'max_installments'>, payments: AsaasPayment[]): AsaasPayment[] {
  const mine = payments.filter(x => {
    const session = (x as { checkoutSession?: unknown }).checkoutSession;
    if (typeof session === 'string' && session && session !== p.asaas_checkout_id) return false;
    const ref = x.externalReference ?? '';
    if (ref.startsWith('CDR-') && ref !== p.external_reference) return false;
    return true;
  });
  const live = mine.filter(x => !x.deleted);
  if (live.length > Math.max(1, p.max_installments) + 5) throw new Error('ASAAS_CHECKOUT_PAYMENTS_ANOMALY');
  return mine;
}

function giftCodeText() { return `ROLE-${randomCode(4)}-${randomCode(4)}`; }

/** Fonte da verdade: consulta oficial no Asaas. Webhook só dispara esta verificação. Idempotente. */
export async function verifyPurchase(env: Env, purchaseId: string, actor: string | null = null): Promise<string> {
  const p = await env.DB.prepare('SELECT * FROM purchases WHERE id=?').bind(purchaseId).first<Purchase>();
  if (!p || !p.asaas_checkout_id) return 'NOT_FOUND';
  const payments = checkoutPaymentsFor(p, await listCheckoutPayments(env, p.asaas_checkout_id));
  await upsertPayments(env, p.id, payments);
  const rows = await env.DB.prepare('SELECT status,value_cents FROM purchase_payments WHERE purchase_id=?').bind(p.id).all<{ status: string; value_cents: number }>();
  const state = financialState(rows.results, p.amount_cents);
  const t = now();
  const edition = await env.DB.prepare('SELECT * FROM editions WHERE id=?').bind(p.edition_id).first<Edition>();
  const user = await env.DB.prepare('SELECT email,name FROM users WHERE id=?').bind(p.user_id).first<{ email: string; name: string | null }>();
  if (!edition || !user) return 'NOT_FOUND';

  if (state === 'PAID') {
    if (p.status === 'CONFIRMED') {
      // Disputa vencida: reativa o que foi suspenso (nunca o que foi revogado).
      await env.DB.batch([
        env.DB.prepare("UPDATE entitlements SET status='ACTIVE',reason=NULL,updated_at=? WHERE purchase_id=? AND status='SUSPENDED' AND reason='CHARGEBACK'").bind(t, p.id),
        // Código de presente retido durante a disputa volta a valer.
        env.DB.prepare("UPDATE gift_codes SET status='ISSUED' WHERE purchase_id=? AND status='PENDING'").bind(p.id),
      ]);
      return 'CONFIRMED';
    }
    if (!['PENDING', 'CREATED', 'EXPIRED', 'CANCELLED', 'FAILED'].includes(p.status)) return p.status;
    if (t >= edition.valid_until) {
      await env.DB.batch([
        env.DB.prepare("UPDATE purchases SET status='REVIEW',review_reason='PAGO_APOS_FIM_DA_EDICAO',updated_at=? WHERE id=?").bind(t, p.id),
        auditStmt(env.DB, actor, 'PURCHASE_REVIEW', 'purchase', p.id, { reason: 'PAID_AFTER_EDITION' }),
      ]);
      return 'REVIEW';
    }
    const stmts: D1PreparedStatement[] = [
      env.DB.prepare("UPDATE purchases SET status='CONFIRMED',confirmed_at=?,updated_at=? WHERE id=? AND status IN ('PENDING','CREATED','EXPIRED','CANCELLED','FAILED')").bind(t, t, p.id),
      auditStmt(env.DB, actor, 'PURCHASE_CONFIRMED', 'purchase', p.id, { amount: p.amount_cents }),
    ];
    if (p.promo_code_id) stmts.push(env.DB.prepare('UPDATE promo_codes SET used_count=used_count+1 WHERE id=? AND used_count<max_uses').bind(p.promo_code_id));
    let giftCode: string | null = null;
    if (p.kind === 'SELF') {
      const existing = await entitlementOf(env.DB, p.user_id, p.edition_id);
      if (existing && isLimitedCourtesy(existing)) {
        stmts.push(...upgradeCourtesyStmts(env.DB, existing.id, 'PURCHASE', p.id, edition.valid_from, edition.valid_until, t),
          auditStmt(env.DB, actor, 'COURTESY_UPGRADED', 'entitlement', existing.id, { purchaseId: p.id }));
      } else if (existing) {
        await env.DB.batch([
          env.DB.prepare("UPDATE purchases SET status='REVIEW',review_reason='COMPRA_DUPLICADA',updated_at=? WHERE id=?").bind(t, p.id),
          auditStmt(env.DB, actor, 'PURCHASE_REVIEW', 'purchase', p.id, { reason: 'DUPLICATE' }),
        ]);
        return 'REVIEW';
      } else stmts.push(env.DB.prepare(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,purchase_id,status,valid_from,valid_until,created_at,updated_at)
        VALUES(?,?,?,?,'PURCHASE',?,'ACTIVE',?,?,?,?)`).bind(newId('ent'), p.user_id, p.edition_id, edition.city_id, p.id, edition.valid_from, edition.valid_until, t, t));
    } else {
      giftCode = giftCodeText();
      stmts.push(env.DB.prepare("INSERT INTO gift_codes(id,purchase_id,edition_id,code_hash,code_enc,status,created_at) VALUES(?,?,?,?,?,'ISSUED',?)")
        .bind(newId('gft'), p.id, p.edition_id, await sha256(giftCode), await encryptText(env, giftCode), t));
    }
    const paras = [`Recebemos o pagamento de ${formatBRL(p.amount_cents)} referente a ${edition.name}.`];
    if (giftCode) paras.push(`Código do presente: ${giftCode}. Quem receber deve entrar no app do Clube do Rolê e ativar o código em "Ativar presente".`);
    else paras.push('Seu acesso já está liberado no app.');
    const mail = layout(giftCode ? 'Seu presente está pronto' : 'Compra confirmada', paras);
    stmts.push(enqueueEmailStmt(env.DB, 'PURCHASE_CONFIRMED', `purchase:${p.id}`, { to: user.email, subject: 'Clube do Rolê: compra confirmada', ...mail }));
    await env.DB.batch(stmts);
    return 'CONFIRMED';
  }
  if (state === 'DISPUTED') {
    await env.DB.batch([
      env.DB.prepare("UPDATE entitlements SET status='SUSPENDED',reason='CHARGEBACK',updated_at=? WHERE purchase_id=? AND status='ACTIVE'").bind(t, p.id),
      // Presente ainda não ativado fica retido (PENDING) enquanto a disputa estiver aberta.
      env.DB.prepare("UPDATE gift_codes SET status='PENDING' WHERE purchase_id=? AND status='ISSUED'").bind(p.id),
      auditStmt(env.DB, actor, 'ENTITLEMENT_SUSPENDED_CHARGEBACK', 'purchase', p.id),
    ]);
    return 'DISPUTED';
  }
  if (state === 'REFUNDED') {
    if (p.status === 'REFUNDED') return 'REFUNDED';
    await env.DB.batch([
      env.DB.prepare("UPDATE purchases SET status='REFUNDED',updated_at=? WHERE id=?").bind(t, p.id),
      env.DB.prepare("UPDATE entitlements SET status='REVOKED',reason='ESTORNO',updated_at=? WHERE purchase_id=? AND status<>'REVOKED'").bind(t, p.id),
      env.DB.prepare("UPDATE gift_codes SET status='REVOKED' WHERE purchase_id=? AND status IN ('PENDING','ISSUED')").bind(p.id),
      auditStmt(env.DB, actor, 'PURCHASE_REFUNDED', 'purchase', p.id),
    ]);
    return 'REFUNDED';
  }
  return p.status;
}

export async function markCheckoutClosed(env: Env, checkoutId: string, status: 'EXPIRED' | 'CANCELLED') {
  await env.DB.prepare("UPDATE purchases SET status=?,updated_at=? WHERE asaas_checkout_id=? AND status IN ('PENDING','CREATED')").bind(status, now(), checkoutId).run();
}

/** Processa um evento da caixa de entrada. Payload nunca é confiado: sempre reconsulta o Asaas. */
export async function processAsaasEvent(env: Env, ev: { event_id: string; event_type: string; object_id: string }): Promise<string> {
  const type = ev.event_type;
  if (type === 'CHECKOUT_EXPIRED' || type === 'CHECKOUT_CANCELED') {
    await markCheckoutClosed(env, ev.object_id, type === 'CHECKOUT_EXPIRED' ? 'EXPIRED' : 'CANCELLED');
    // Um pagamento pode ter acontecido mesmo assim: confirma pela fonte oficial.
    const p = await env.DB.prepare('SELECT id FROM purchases WHERE asaas_checkout_id=?').bind(ev.object_id).first<{ id: string }>();
    if (p) await verifyPurchase(env, p.id, 'asaas');
    return 'PROCESSED';
  }
  if (type.startsWith('CHECKOUT_')) {
    const p = await env.DB.prepare('SELECT id FROM purchases WHERE asaas_checkout_id=?').bind(ev.object_id).first<{ id: string }>();
    if (!p) return 'IGNORED';
    await verifyPurchase(env, p.id, 'asaas');
    return 'PROCESSED';
  }
  if (type.startsWith('PAYMENT_')) {
    let purchaseId = (await env.DB.prepare('SELECT purchase_id FROM purchase_payments WHERE asaas_payment_id=?').bind(ev.object_id).first<{ purchase_id: string }>())?.purchase_id;
    if (!purchaseId) {
      let pay: AsaasPayment;
      try { pay = await getPayment(env, ev.object_id); } catch (e) { if (e instanceof AsaasError && e.status === 404) return 'IGNORED'; throw e; }
      if (pay.externalReference) purchaseId = (await env.DB.prepare('SELECT id FROM purchases WHERE external_reference=?').bind(pay.externalReference).first<{ id: string }>())?.id;
      if (!purchaseId) return 'IGNORED'; // CHECKOUT_PAID ou a conciliação vinculam depois.
    }
    await verifyPurchase(env, purchaseId, 'asaas');
    return 'PROCESSED';
  }
  return 'IGNORED';
}

export async function drainAsaasInbox(env: Env, max = 25): Promise<number> {
  const rows = await env.DB.prepare("SELECT event_id,event_type,object_id,attempts FROM asaas_events WHERE state IN ('PENDING','RETRY') AND attempts<10 ORDER BY received_at LIMIT ?")
    .bind(max).all<{ event_id: string; event_type: string; object_id: string; attempts: number }>();
  let n = 0;
  for (const ev of rows.results) {
    try {
      const result = await processAsaasEvent(env, ev);
      await env.DB.prepare('UPDATE asaas_events SET state=?,processed_at=?,attempts=attempts+1 WHERE event_id=?').bind(result, now(), ev.event_id).run();
      n++;
    } catch (e) {
      await env.DB.prepare("UPDATE asaas_events SET state=?,attempts=attempts+1,note=? WHERE event_id=?")
        .bind(ev.attempts + 1 >= 10 ? 'REVIEW' : 'RETRY', String((e as Error).message).slice(0, 200), ev.event_id).run();
    }
  }
  return n;
}

/** Concilia compras pendentes e confirmadas durante toda a vigência da edição, além das recentes. */
export async function reconcile(env: Env, max = 30): Promise<number> {
  const t = now();
  const rows = await env.DB.prepare(
    `SELECT id FROM purchases WHERE asaas_checkout_id IS NOT NULL AND (
       (status IN ('PENDING','EXPIRED','CANCELLED') AND created_at>? AND updated_at<?)
       OR (status='CONFIRMED' AND updated_at<? AND (confirmed_at>? OR EXISTS (SELECT 1 FROM editions e WHERE e.id=purchases.edition_id AND e.valid_until>?)))
     ) ORDER BY updated_at LIMIT ?`)
    .bind(t - 3 * 24 * 3600000, t - 5 * 60000, t - 24 * 3600000, t - 60 * 24 * 3600000, t, max).all<{ id: string }>();
  let n = 0;
  for (const r of rows.results) {
    try { await verifyPurchase(env, r.id, 'reconciler'); n++; } catch { /* próxima rodada */ }
    await env.DB.prepare('UPDATE purchases SET updated_at=? WHERE id=?').bind(now(), r.id).run();
  }
  return n;
}

export async function redeemGift(env: Env, userId: string, codeRaw: string) {
  const code = codeRaw.trim().toUpperCase().replace(/\s+/g, '');
  const gift = await env.DB.prepare(
    `SELECT g.id,g.purchase_id,g.edition_id,g.status,e.city_id,e.valid_from,e.valid_until,p.status purchase_status
     FROM gift_codes g JOIN editions e ON e.id=g.edition_id JOIN purchases p ON p.id=g.purchase_id WHERE g.code_hash=?`)
    .bind(await sha256(code)).first<{ id: string; purchase_id: string; edition_id: string; status: string; city_id: string; valid_from: number; valid_until: number; purchase_status: string }>();
  // Só presente de compra confirmada (durante disputa o código fica retido como PENDING).
  if (!gift || gift.status !== 'ISSUED' || gift.purchase_status !== 'CONFIRMED') fail(404, 'GIFT_INVALID');
  const t = now();
  if (t >= gift!.valid_until) fail(409, 'EDITION_ENDED');
  const has = await entitlementOf(env.DB, userId, gift!.edition_id);
  // Cortesia limitada não impede ativar o presente: vira acesso completo.
  const upgrade = has && isLimitedCourtesy(has) ? has : null;
  if (has && !upgrade) fail(409, 'ALREADY_HAS_ACCESS');
  const guard = ` AND EXISTS (SELECT 1 FROM gift_codes WHERE id=? AND status='REDEEMED' AND redeemed_by=? AND redeemed_at=?)
          AND EXISTS (SELECT 1 FROM purchases WHERE id=? AND status='CONFIRMED')`;
  try {
    await env.DB.batch([
      env.DB.prepare("UPDATE gift_codes SET status='REDEEMED',redeemed_by=?,redeemed_at=? WHERE id=? AND status='ISSUED'").bind(userId, t, gift!.id),
      ...(upgrade
        ? [...upgradeCourtesyStmts(env.DB, upgrade.id, 'GIFT', gift!.purchase_id, gift!.valid_from, gift!.valid_until, t, guard, [gift!.id, userId, t, gift!.purchase_id]),
          auditStmt(env.DB, userId, 'COURTESY_UPGRADED', 'entitlement', upgrade.id, { giftId: gift!.id })]
        : [env.DB.prepare(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,purchase_id,status,valid_from,valid_until,created_at,updated_at)
        SELECT ?,?,?,?,'GIFT',?,'ACTIVE',?,?,?,? WHERE 1=1${guard}`)
          .bind(newId('ent'), userId, gift!.edition_id, gift!.city_id, gift!.purchase_id, gift!.valid_from, gift!.valid_until, t, t, gift!.id, userId, t, gift!.purchase_id)]),
      auditStmt(env.DB, userId, 'GIFT_REDEEMED', 'gift', gift!.id),
    ]);
  } catch { fail(409, 'GIFT_CONFLICT'); }
  const ok = await env.DB.prepare("SELECT 1 FROM entitlements WHERE user_id=? AND edition_id=? AND source='GIFT'").bind(userId, gift!.edition_id).first();
  if (!ok) fail(409, 'GIFT_CONFLICT');
  return { editionId: gift!.edition_id };
}

/** Reembolso: integral automático em até 7 dias da confirmação (arrependimento); depois só pelo admin. */
export async function requestRefund(env: Env, purchaseId: string, actor: string, reason: string, byAdmin: boolean) {
  const p = await env.DB.prepare('SELECT * FROM purchases WHERE id=?').bind(purchaseId).first<Purchase>();
  if (!p || (!byAdmin && p.user_id !== actor)) fail(404, 'NOT_FOUND');
  if (!['CONFIRMED', 'REVIEW'].includes(p!.status)) fail(409, 'NOT_REFUNDABLE');
  const withinWindow = !!p!.confirmed_at && now() - p!.confirmed_at <= REFUND_WINDOW_MS;
  if (!byAdmin) {
    if (p!.user_id !== actor) fail(404, 'NOT_FOUND');
    if (!withinWindow) {
      await env.DB.batch([
        env.DB.prepare('UPDATE purchases SET cancel_requested_at=?,cancel_reason=?,updated_at=? WHERE id=? AND cancel_requested_at IS NULL').bind(now(), reason.slice(0, 500), now(), p!.id),
        auditStmt(env.DB, actor, 'CANCEL_REQUESTED', 'purchase', p!.id, { withinWindow }),
      ]);
      return { status: 'EM_ANALISE' };
    }
    // DEC-059: com cupom já usado, o cancelamento dentro dos 7 dias vai para análise do admin (sem estorno automático).
    const used = await env.DB.prepare('SELECT 1 FROM redemptions r JOIN entitlements e ON e.id=r.entitlement_id WHERE e.purchase_id=? AND r.reversed_at IS NULL LIMIT 1').bind(p!.id).first();
    if (used) {
      await env.DB.batch([
        env.DB.prepare('UPDATE purchases SET cancel_requested_at=?,cancel_reason=?,updated_at=? WHERE id=? AND cancel_requested_at IS NULL').bind(now(), reason.slice(0, 500), now(), p!.id),
        auditStmt(env.DB, actor, 'CANCEL_REQUESTED', 'purchase', p!.id, { withinWindow, couponsUsed: true }),
      ]);
      return { status: 'EM_ANALISE' };
    }
    if (p!.kind === 'GIFT') {
      const g = await env.DB.prepare('SELECT status FROM gift_codes WHERE purchase_id=?').bind(p!.id).first<{ status: string }>();
      if (g?.status === 'REDEEMED') {
        await env.DB.prepare('UPDATE purchases SET cancel_requested_at=?,cancel_reason=?,updated_at=? WHERE id=?').bind(now(), reason.slice(0, 500), now(), p!.id).run();
        return { status: 'EM_ANALISE' };
      }
    }
  }
  const pays = await env.DB.prepare("SELECT asaas_payment_id,status FROM purchase_payments WHERE purchase_id=? AND status IN ('CONFIRMED','RECEIVED')").bind(p!.id).all<{ asaas_payment_id: string }>();
  if (!pays.results.length) fail(409, 'NO_REFUNDABLE_PAYMENT');
  // Bloqueia novos resgates imediatamente; a revogação definitiva vem com o evento de estorno.
  await env.DB.batch([
    env.DB.prepare("UPDATE entitlements SET status='SUSPENDED',reason='ESTORNO_SOLICITADO',updated_at=? WHERE purchase_id=? AND status='ACTIVE'").bind(now(), p!.id),
    env.DB.prepare("UPDATE gift_codes SET status='REVOKED' WHERE purchase_id=? AND status='ISSUED'").bind(p!.id),
    env.DB.prepare('UPDATE purchases SET cancel_requested_at=coalesce(cancel_requested_at,?),cancel_reason=coalesce(cancel_reason,?),updated_at=? WHERE id=?').bind(now(), reason.slice(0, 500), now(), p!.id),
    auditStmt(env.DB, actor, 'REFUND_REQUESTED', 'purchase', p!.id, { byAdmin, withinWindow }),
  ]);
  for (const pay of pays.results) await refundPayment(env, pay.asaas_payment_id, `Clube do Rolê: ${reason}`);
  return { status: 'ESTORNO_SOLICITADO' };
}
