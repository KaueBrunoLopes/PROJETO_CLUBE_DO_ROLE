import { z } from 'zod';
import { asaasBaseUrl, type Env } from './env';

/** Cliente mínimo da API Asaas v3. Fontes: docs.asaas.com (checkout, listar cobranças, estornar cobrança), consultadas em 10/12/2026. */
export class AsaasError extends Error {
  constructor(public status: number, public body: string) { super(`ASAAS_${status}`); }
}
async function call<T>(env: Env, path: string, init: RequestInit = {}): Promise<T> {
  if (!env.ASAAS_API_KEY) throw new AsaasError(0, 'ASAAS_API_KEY missing');
  const r = await fetch(asaasBaseUrl(env) + path, {
    ...init,
    headers: { access_token: env.ASAAS_API_KEY, accept: 'application/json', 'content-type': 'application/json', 'User-Agent': 'ClubeDoRole/1.0' },
    redirect: 'manual', // Workers só aceitam follow|manual; um 3xx cai em !r.ok e vira erro.
    signal: AbortSignal.timeout(12000),
  });
  const text = await r.text();
  if (!r.ok) throw new AsaasError(r.status, text.slice(0, 500));
  return JSON.parse(text) as T;
}

export const PaymentSchema = z.object({
  id: z.string(),
  status: z.string(),
  value: z.number(),
  billingType: z.string().optional().nullable(),
  externalReference: z.string().optional().nullable(),
  installment: z.string().optional().nullable(),
  deleted: z.boolean().optional(),
  // Relatório de repasse (DEC-063): líquido real depois da taxa e datas da cobrança.
  netValue: z.number().optional().nullable(),
  installmentNumber: z.number().int().optional().nullable(),
  invoiceNumber: z.union([z.string(), z.number()]).optional().nullable(),
  confirmedDate: z.string().optional().nullable(),
  paymentDate: z.string().optional().nullable(),
  creditDate: z.string().optional().nullable(),
  estimatedCreditDate: z.string().optional().nullable(),
  anticipated: z.boolean().optional().nullable(),
}).passthrough();
export type AsaasPayment = z.infer<typeof PaymentSchema>;

export type CheckoutInput = {
  externalReference: string;
  amountCents: number;
  maxInstallments: number;
  itemName: string;
  itemDescription: string;
  returnUrl: string;
  minutesToExpire: number;
};
// Ícone mínimo exigido pelo campo items[].imageBase64 (PNG 1x1 laranja).
// Logo 64x64 (design/marca) exigido pelo Checkout do Asaas em cada item.
const ITEM_IMAGE =
  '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';

export async function createCheckout(env: Env, input: CheckoutInput): Promise<{ id: string; link: string }> {
  const body: Record<string, unknown> = {
    billingTypes: ['PIX', 'CREDIT_CARD'],
    chargeTypes: input.maxInstallments > 1 ? ['DETACHED', 'INSTALLMENT'] : ['DETACHED'],
    minutesToExpire: Math.max(10, Math.min(1440, input.minutesToExpire)),
    externalReference: input.externalReference,
    callback: { successUrl: input.returnUrl, cancelUrl: input.returnUrl, expiredUrl: input.returnUrl },
    items: [{ name: input.itemName.slice(0, 30), description: input.itemDescription.slice(0, 150), quantity: 1, value: input.amountCents / 100, imageBase64: ITEM_IMAGE }],
  };
  if (input.maxInstallments > 1) body.installment = { maxInstallmentCount: input.maxInstallments };
  // Sem customerData: se enviado, o Asaas exige o cadastro completo (CPF, telefone, endereço). Ele mesmo coleta no checkout (DEC: não repetir dados).
  const res = z.object({ id: z.string(), link: z.string().url().optional() }).passthrough()
    .parse(await call(env, '/checkouts', { method: 'POST', body: JSON.stringify(body) }));
  return { id: res.id, link: res.link ?? `https://asaas.com/checkoutSession/show?id=${encodeURIComponent(res.id)}` };
}

export async function listCheckoutPayments(env: Env, checkoutId: string): Promise<AsaasPayment[]> {
  const res = z.object({ data: z.array(PaymentSchema) }).passthrough()
    .parse(await call(env, `/payments?checkoutSession=${encodeURIComponent(checkoutId)}&limit=100`));
  return res.data;
}
export async function getPayment(env: Env, id: string): Promise<AsaasPayment> {
  if (!/^pay_[A-Za-z0-9_-]{1,120}$/.test(id)) throw new AsaasError(400, 'bad id');
  return PaymentSchema.parse(await call(env, `/payments/${encodeURIComponent(id)}`));
}
export async function refundPayment(env: Env, id: string, description: string): Promise<void> {
  await call(env, `/payments/${encodeURIComponent(id)}/refund`, { method: 'POST', body: JSON.stringify({ description: description.slice(0, 200) }) });
}

/** Extrato (GET /financialTransactions, docs.asaas.com "Recuperar extrato", consultado em 11/12/2026). Só leitura. */
export const StatementItemSchema = z.object({
  id: z.union([z.string(), z.number()]).optional().nullable(),
  value: z.number(),
  balance: z.number().optional().nullable(),
  type: z.string().optional().nullable(),
  date: z.string(),
  description: z.string().optional().nullable(),
  paymentId: z.string().optional().nullable(),
}).passthrough();
export type AsaasStatementItem = z.infer<typeof StatementItemSchema>;
export async function listFinancialTransactions(env: Env, startDate: string, finishDate: string, offset: number): Promise<{ data: AsaasStatementItem[]; hasMore: boolean }> {
  const q = new URLSearchParams({ startDate, finishDate, offset: String(offset), limit: '100', order: 'asc' });
  const res = z.object({ data: z.array(StatementItemSchema), hasMore: z.boolean().optional() }).passthrough()
    .parse(await call(env, `/financialTransactions?${q}`));
  return { data: res.data, hasMore: res.hasMore ?? res.data.length === 100 };
}

export const PAID = new Set(['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH']);
export const DISPUTED = new Set(['CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE']);
export const WON_DISPUTE = new Set(['AWAITING_CHARGEBACK_REVERSAL']);
export const REFUNDING = new Set(['REFUNDED', 'REFUND_REQUESTED', 'REFUND_IN_PROGRESS']);

export type PurchaseFinancialState = 'PAID' | 'DISPUTED' | 'REFUNDED' | 'PENDING';
/** Estado financeiro agregado das cobranças de uma compra (parcelas incluídas). */
export function financialState(payments: { status: string; value_cents: number }[], amountCents: number): PurchaseFinancialState {
  const live = payments.filter(p => p.status !== 'DELETED');
  if (!live.length) return 'PENDING';
  if (live.some(p => REFUNDING.has(p.status))) return 'REFUNDED';
  if (live.some(p => DISPUTED.has(p.status))) return 'DISPUTED';
  const total = live.reduce((s, p) => s + p.value_cents, 0);
  if (live.every(p => PAID.has(p.status) || WON_DISPUTE.has(p.status)) && total >= amountCents) return 'PAID';
  return 'PENDING';
}
