// Relatório de repasse entre as partes (DEC-063): Tooru (operação do sistema) e titular do De Rolê (recebe no Asaas).
// Cálculo em src/shared/repasse.ts. Aqui: leitura dos dados, atualização pelo Asaas (só leitura), extrato, acordo
// versionado, custos fixos, fechamento com hash encadeado e acesso só leitura do sócio.
import { z } from 'zod';
import type { Env } from '../lib/env';
import { body, fail, json } from '../lib/http';
import { type Auth, upsertUserByEmail } from '../lib/auth';
import { auditStmt } from '../lib/audit';
import { newId, now } from '../lib/util';
import { epochToLocalDate } from '../../shared/schedule';
import { AsaasError, getPayment, listFinancialTransactions } from '../lib/asaas';
import { upsertPayments, verifyPurchase } from '../lib/billing';
import {
  buildReport, canonicalJson, chainHash, GENESIS_HASH, monthsBetween, sha256Hex, SOLD_STATUSES,
  type CostInput, type FeeTable, type PaymentInput, type Report, type StatementLine, type Terms,
} from '../../shared/repasse';
import { scopeOf, type Scope } from './admin';

const DEFAULT_TZ = 'America/Campo_Grande';
const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const MonthStr = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
type Ctx = { env: Env; request: Request; auth: Auth; url: URL; admin: boolean };

export async function isFinanceViewer(env: Env, userId: string): Promise<boolean> {
  return !!(await env.DB.prepare('SELECT 1 FROM finance_viewers WHERE user_id=? AND revoked_at IS NULL').bind(userId).first());
}

function period(url: URL): { start: string; end: string } {
  const start = url.searchParams.get('start') ?? '', end = url.searchParams.get('end') ?? '';
  if (!DateStr.safeParse(start).success || !DateStr.safeParse(end).success || start > end) fail(422, 'DATES_INVALID');
  if ((Date.parse(end) - Date.parse(start)) / 86400000 > 400) fail(422, 'PERIOD_TOO_LONG');
  return { start, end };
}
async function tzOf(env: Env, cityId: string | null): Promise<string> {
  if (!cityId) return DEFAULT_TZ;
  return (await env.DB.prepare('SELECT timezone FROM cities WHERE id=?').bind(cityId).first<{ timezone: string }>())?.timezone ?? DEFAULT_TZ;
}
async function scopeLabel(env: Env, s: Scope): Promise<string> {
  if (s.editionId) {
    const e = await env.DB.prepare('SELECT e.name,c.name city FROM editions e JOIN cities c ON c.id=e.city_id WHERE e.id=?').bind(s.editionId).first<{ name: string; city: string }>();
    return e ? `${e.city} · ${e.name}` : 'Campanha';
  }
  if (s.cityId) return (await env.DB.prepare('SELECT name FROM cities WHERE id=?').bind(s.cityId).first<{ name: string }>())?.name ?? 'Cidade';
  return 'Todas as cidades';
}

type TermsRow = { id: string; version: number; city_id: string | null; effective_from: string; tooru_bp: number; deductions_json: string; fixed_costs_payer: Terms['fixedCostsPayer']; fees_json: string; tooru_label: string; owner_label: string; tooru_signer: string | null; owner_signer: string | null; reason: string; created_by: string; created_at: number; created_email?: string | null };
const toTerms = (r: TermsRow): Terms => ({
  id: r.id, version: r.version, cityId: r.city_id, effectiveFrom: r.effective_from, tooruBp: r.tooru_bp,
  deductions: JSON.parse(r.deductions_json) as Terms['deductions'], fixedCostsPayer: r.fixed_costs_payer, fees: JSON.parse(r.fees_json) as FeeTable,
  tooruLabel: r.tooru_label, ownerLabel: r.owner_label, tooruSigner: r.tooru_signer, ownerSigner: r.owner_signer, reason: r.reason,
});
async function loadTerms(env: Env): Promise<Terms[]> {
  return (await env.DB.prepare('SELECT * FROM settlement_terms ORDER BY version').all<TermsRow>()).results.map(toTerms);
}

/** Junta tudo que o cálculo precisa, já no escopo (cidade/campanha) e no período. */
export async function reportFor(env: Env, s: Scope, start: string, end: string, at = now()): Promise<Report & { scope: { cityId: string | null; editionId: string | null; label: string }; statementSource: string | null }> {
  const tz = await tzOf(env, s.cityId);
  const conds = [`pp.status IN (${SOLD_STATUSES.map(() => '?').join(',')})`];
  const args: unknown[] = [...SOLD_STATUSES];
  if (s.editionId) { conds.push('pu.edition_id=?'); args.push(s.editionId); } else if (s.cityId) { conds.push('e.city_id=?'); args.push(s.cityId); }
  const where = conds.join(' AND ');
  const rows = await env.DB.prepare(
    `SELECT pp.asaas_payment_id,pp.purchase_id,pp.status,pp.value_cents,pp.billing_type,pp.net_value_cents,pp.installment_number,pp.invoice_number,
       pp.confirmed_date,pp.payment_date,pp.credit_date,pp.estimated_credit_date,pp.updated_at,pu.confirmed_at,pu.edition_id,e.city_id,
       (SELECT count(*) FROM purchase_payments x WHERE x.purchase_id=pp.purchase_id AND x.status<>'DELETED') installments
     FROM purchase_payments pp JOIN purchases pu ON pu.id=pp.purchase_id JOIN editions e ON e.id=pu.edition_id
     WHERE ${where} LIMIT 20000`).bind(...args)
    .all<{ asaas_payment_id: string; purchase_id: string; status: string; value_cents: number; billing_type: string | null; net_value_cents: number | null; installment_number: number | null; invoice_number: string | null; confirmed_date: string | null; payment_date: string | null; credit_date: string | null; estimated_credit_date: string | null; updated_at: number; confirmed_at: number | null; edition_id: string; city_id: string; installments: number }>();
  const logs = await env.DB.prepare(
    `SELECT l.asaas_payment_id,l.status,l.at FROM payment_status_log l JOIN purchase_payments pp ON pp.asaas_payment_id=l.asaas_payment_id
     JOIN purchases pu ON pu.id=pp.purchase_id JOIN editions e ON e.id=pu.edition_id WHERE ${where} ORDER BY l.at,l.id`).bind(...args)
    .all<{ asaas_payment_id: string; status: string; at: number }>();
  const hist = new Map<string, PaymentInput['history']>();
  for (const l of logs.results) { const h = hist.get(l.asaas_payment_id) ?? []; h.push({ status: l.status, date: epochToLocalDate(l.at, tz) }); hist.set(l.asaas_payment_id, h); }

  const payments: PaymentInput[] = rows.results.map(r => {
    const history = hist.get(r.asaas_payment_id) ?? [];
    const firstPaid = history.find(h => ['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'].includes(h.status))?.date;
    const saleDate = r.confirmed_date ?? r.payment_date ?? (r.confirmed_at ? epochToLocalDate(r.confirmed_at, tz) : null) ?? firstPaid ?? epochToLocalDate(r.updated_at, tz);
    return {
      paymentId: r.asaas_payment_id, purchaseId: r.purchase_id, cityId: r.city_id, editionId: r.edition_id, status: r.status, billingType: r.billing_type,
      valueCents: r.value_cents, netCents: r.net_value_cents, installments: Math.max(1, r.installments), installmentNumber: r.installment_number,
      saleDate, creditDate: r.credit_date ?? r.estimated_credit_date, history, invoiceNumber: r.invoice_number,
    };
  }).filter(p => p.saleDate <= end);

  const months = monthsBetween(start, end);
  const costs = (await env.DB.prepare(`SELECT id,month,city_id,label,amount_cents FROM settlement_costs WHERE voided_at IS NULL AND month IN (${months.map(() => '?').join(',')}) ORDER BY month,label`)
    .bind(...months).all<{ id: string; month: string; city_id: string | null; label: string; amount_cents: number }>()).results
    .map((c): CostInput => ({ id: c.id, month: c.month, cityId: c.city_id, label: c.label, amountCents: c.amount_cents }));

  // Extrato: uma fonte por vez para não contar a mesma linha duas vezes (API, se houver no período; senão o arquivo enviado).
  const st = await env.DB.prepare('SELECT id,date,type,value_cents,description,payment_id,source FROM asaas_statement_lines WHERE date>=? ORDER BY date,id LIMIT 50000').bind(start)
    .all<{ id: string; date: string; type: string | null; value_cents: number; description: string | null; payment_id: string | null; source: string }>();
  const hasApi = st.results.some(l => l.source === 'API' && l.date <= end);
  const source = hasApi ? 'API' : st.results.some(l => l.source === 'UPLOAD' && l.date <= end) ? 'UPLOAD' : null;
  const statement: StatementLine[] = st.results.filter(l => l.source === source)
    .map(l => ({ id: l.id, date: l.date, type: l.type, valueCents: l.value_cents, description: l.description, paymentId: l.payment_id }));

  const report = buildReport({ start, end, payments, costs, terms: await loadTerms(env), statement, cityId: s.cityId, generatedAt: at });
  return { ...report, scope: { cityId: s.cityId, editionId: s.editionId, label: await scopeLabel(env, s) }, statementSource: source };
}

// ---------- Relatório ----------
async function getReport({ env, url }: Ctx) {
  const { start, end } = period(url);
  const s = await scopeOf(env, url);
  const report = await reportFor(env, s, start, end);
  const closings = await env.DB.prepare('SELECT id,seq,period_start,period_end,scope_label,closed_at FROM settlement_closings WHERE superseded_at IS NULL AND period_start<=? AND period_end>=? ORDER BY seq')
    .bind(end, start).all();
  const pending = await env.DB.prepare(
    `SELECT count(*) n FROM purchase_payments pp WHERE pp.status IN (${SOLD_STATUSES.map(() => '?').join(',')}) AND (pp.net_value_cents IS NULL OR pp.asaas_synced_at IS NULL)`)
    .bind(...SOLD_STATUSES).first<{ n: number }>();
  return json({ report, closedOverlaps: closings.results, notSynced: pending?.n ?? 0 });
}

/** Atualiza do Asaas (só leitura) o líquido, as datas e o status das cobranças do escopo, em lotes. */
async function syncPayments({ env, request, auth, url }: Ctx) {
  const i = await body(request, z.object({ cursor: z.string().max(140).default(''), all: z.boolean().default(false) }));
  const s = await scopeOf(env, url);
  const conds = [`pp.status IN (${SOLD_STATUSES.map(() => '?').join(',')})`, 'pp.asaas_payment_id>?'];
  const args: unknown[] = [...SOLD_STATUSES, i.cursor];
  if (!i.all) conds.push("(pp.net_value_cents IS NULL OR pp.credit_date IS NULL OR pp.status NOT IN ('RECEIVED','REFUNDED') OR pp.asaas_synced_at IS NULL)");
  if (s.editionId) { conds.push('pu.edition_id=?'); args.push(s.editionId); } else if (s.cityId) { conds.push('e.city_id=?'); args.push(s.cityId); }
  const BATCH = 15; // cabe no limite de subrequisições do plano grátis da Cloudflare com folga
  const rows = await env.DB.prepare(
    `SELECT pp.asaas_payment_id id,pp.purchase_id,pp.status FROM purchase_payments pp JOIN purchases pu ON pu.id=pp.purchase_id JOIN editions e ON e.id=pu.edition_id
     WHERE ${conds.join(' AND ')} ORDER BY pp.asaas_payment_id LIMIT ?`).bind(...args, BATCH).all<{ id: string; purchase_id: string; status: string }>();
  let updated = 0, failed = 0;
  for (const r of rows.results) {
    try {
      const pay = await getPayment(env, r.id);
      const status = pay.deleted ? 'DELETED' : pay.status;
      // Status mudou: passa pelo fluxo normal da compra (acesso, estorno, contestação), que também grava os valores.
      if (status !== r.status) await verifyPurchase(env, r.purchase_id, 'repasse');
      await upsertPayments(env, r.purchase_id, [pay]);
      updated++;
    } catch (e) {
      if (e instanceof AsaasError && e.status === 0) fail(503, 'ASAAS_NOT_CONFIGURED');
      failed++;
    }
  }
  const last = rows.results.at(-1)?.id ?? i.cursor;
  const done = rows.results.length < BATCH;
  if (done) await auditStmt(env.DB, auth.user.id, 'SETTLEMENT_ASAAS_SYNC', 'settlement', null, { scope: s, all: i.all }).run();
  return json({ done, cursor: last, updated, failed });
}

// ---------- Acordo (percentuais) ----------
const FeesInput = z.object({
  pixFixedCents: z.number().int().min(0).max(10000), cardFixedCents: z.number().int().min(0).max(10000), cardFixedPerInstallment: z.boolean(),
  card1Bp: z.number().int().min(0).max(2000), card2to6Bp: z.number().int().min(0).max(2000), card7to12Bp: z.number().int().min(0).max(2000), card13to21Bp: z.number().int().min(0).max(2000),
  invoiceFeeCents: z.number().int().min(0).max(10000),
});
const TermsInput = z.object({
  cityId: z.string().max(64).nullable().default(null),
  effectiveFrom: DateStr,
  tooruBp: z.number().int().min(0).max(10000),
  deductions: z.array(z.object({ label: z.string().trim().min(2).max(60), bp: z.number().int().min(1).max(10000) })).max(5).default([]),
  fixedCostsPayer: z.enum(['BEFORE_SPLIT', 'TOORU', 'OWNER']),
  fees: FeesInput,
  tooruLabel: z.string().trim().min(2).max(60), ownerLabel: z.string().trim().min(2).max(60),
  tooruSigner: z.string().trim().max(120).nullable().default(null), ownerSigner: z.string().trim().max(120).nullable().default(null),
  reason: z.string().trim().min(3).max(300),
});
async function listTerms({ env }: Ctx) {
  const rows = await env.DB.prepare('SELECT t.*,u.email created_email FROM settlement_terms t LEFT JOIN users u ON u.id=t.created_by ORDER BY t.version DESC').all<TermsRow>();
  return json({ terms: rows.results.map(r => ({ ...toTerms(r), createdAt: r.created_at, createdBy: r.created_email ?? null })) });
}
async function saveTerms({ env, request, auth }: Ctx) {
  const i = await body(request, TermsInput);
  if (i.cityId && !(await env.DB.prepare('SELECT 1 FROM cities WHERE id=?').bind(i.cityId).first())) fail(404, 'CITY_NOT_FOUND');
  if (i.tooruBp + i.deductions.reduce((s, d) => s + d.bp, 0) > 10000) fail(422, 'PERCENT_OVER_100');
  // Não muda o passado travado: a nova versão não pode começar dentro de um período já fechado.
  const locked = await env.DB.prepare('SELECT max(period_end) d FROM settlement_closings WHERE superseded_at IS NULL').first<{ d: string | null }>();
  if (locked?.d && i.effectiveFrom <= locked.d) fail(409, 'PERIOD_CLOSED', { closedUntil: locked.d });
  const v = ((await env.DB.prepare('SELECT max(version) v FROM settlement_terms').first<{ v: number | null }>())?.v ?? 0) + 1;
  const id = newId('agr');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO settlement_terms(id,version,city_id,effective_from,tooru_bp,deductions_json,fixed_costs_payer,fees_json,tooru_label,owner_label,tooru_signer,owner_signer,reason,created_by,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, v, i.cityId, i.effectiveFrom, i.tooruBp, JSON.stringify(i.deductions), i.fixedCostsPayer, JSON.stringify(i.fees), i.tooruLabel, i.ownerLabel, i.tooruSigner, i.ownerSigner, i.reason, auth.user.id, now()),
    auditStmt(env.DB, auth.user.id, 'SETTLEMENT_TERMS_CREATED', 'settlement_terms', id, { version: v, ...i }),
  ]);
  return json({ id, version: v });
}

// ---------- Custos fixos ----------
async function listCosts({ env, url }: Ctx) {
  const from = url.searchParams.get('from') ?? '', to = url.searchParams.get('to') ?? '';
  if (!MonthStr.safeParse(from).success || !MonthStr.safeParse(to).success || from > to) fail(422, 'DATES_INVALID');
  const rows = await env.DB.prepare(`SELECT c.*,ci.name city,u.email created_email,v.email voided_email FROM settlement_costs c LEFT JOIN cities ci ON ci.id=c.city_id
    LEFT JOIN users u ON u.id=c.created_by LEFT JOIN users v ON v.id=c.voided_by WHERE c.month BETWEEN ? AND ? ORDER BY c.month DESC,c.created_at`).bind(from, to).all();
  return json({ costs: rows.results });
}
const CostInputSchema = z.object({ month: MonthStr, cityId: z.string().max(64).nullable().default(null), label: z.string().trim().min(2).max(80), amountCents: z.number().int().min(1).max(100000000), note: z.string().trim().max(200).nullable().default(null) });
async function lockedUntil(env: Env): Promise<string | null> {
  return (await env.DB.prepare('SELECT max(period_end) d FROM settlement_closings WHERE superseded_at IS NULL').first<{ d: string | null }>())?.d ?? null;
}
async function addCost({ env, request, auth }: Ctx) {
  const i = await body(request, CostInputSchema);
  const locked = await lockedUntil(env);
  if (locked && `${i.month}-01` <= locked) fail(409, 'PERIOD_CLOSED', { closedUntil: locked });
  const id = newId('cst');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO settlement_costs(id,month,city_id,label,amount_cents,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id, i.month, i.cityId, i.label, i.amountCents, i.note, auth.user.id, now()),
    auditStmt(env.DB, auth.user.id, 'SETTLEMENT_COST_ADDED', 'settlement_cost', id, i),
  ]);
  return json({ id });
}
async function voidCost({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ reason: z.string().trim().min(5).max(300) }));
  const c = await env.DB.prepare('SELECT month,voided_at FROM settlement_costs WHERE id=?').bind(id).first<{ month: string; voided_at: number | null }>();
  if (!c) fail(404, 'NOT_FOUND');
  if (c!.voided_at) fail(409, 'ALREADY_VOIDED');
  const locked = await lockedUntil(env);
  if (locked && `${c!.month}-01` <= locked) fail(409, 'PERIOD_CLOSED', { closedUntil: locked });
  await env.DB.batch([
    env.DB.prepare('UPDATE settlement_costs SET voided_at=?,voided_by=?,void_reason=? WHERE id=? AND voided_at IS NULL').bind(now(), auth.user.id, i.reason, id),
    auditStmt(env.DB, auth.user.id, 'SETTLEMENT_COST_VOIDED', 'settlement_cost', id, i),
  ]);
  return json({ ok: true });
}
async function copyCosts({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ from: MonthStr, to: MonthStr }));
  const locked = await lockedUntil(env);
  if (locked && `${i.to}-01` <= locked) fail(409, 'PERIOD_CLOSED', { closedUntil: locked });
  const src = await env.DB.prepare('SELECT city_id,label,amount_cents,note FROM settlement_costs WHERE month=? AND voided_at IS NULL').bind(i.from).all<{ city_id: string | null; label: string; amount_cents: number; note: string | null }>();
  const have = new Set((await env.DB.prepare('SELECT ifnull(city_id,\'\')||\'|\'||label k FROM settlement_costs WHERE month=? AND voided_at IS NULL').bind(i.to).all<{ k: string }>()).results.map(r => r.k));
  const add = src.results.filter(c => !have.has(`${c.city_id ?? ''}|${c.label}`));
  if (!add.length) return json({ copied: 0 });
  await env.DB.batch([
    ...add.map(c => env.DB.prepare('INSERT INTO settlement_costs(id,month,city_id,label,amount_cents,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(newId('cst'), i.to, c.city_id, c.label, c.amount_cents, c.note, auth.user.id, now())),
    auditStmt(env.DB, auth.user.id, 'SETTLEMENT_COSTS_COPIED', 'settlement_cost', null, { ...i, copied: add.length }),
  ]);
  return json({ copied: add.length });
}

// ---------- Extrato do Asaas ----------
async function listStatement({ env, url }: Ctx) {
  const { start, end } = period(url);
  const lines = await env.DB.prepare('SELECT id,date,type,value_cents,balance_cents,description,payment_id,source FROM asaas_statement_lines WHERE date BETWEEN ? AND ? ORDER BY date,id LIMIT 3000').bind(start, end).all();
  const batches = await env.DB.prepare('SELECT b.*,u.email created_email FROM asaas_statement_batches b LEFT JOIN users u ON u.id=b.created_by WHERE b.period_start<=? AND b.period_end>=? ORDER BY b.created_at DESC LIMIT 50').bind(end, start).all();
  return json({ lines: lines.results, batches: batches.results });
}
async function importLines(env: Env, auth: Auth, batch: { source: 'API' | 'UPLOAD'; start: string; end: string; fileName?: string | null; fileSha256?: string | null }, lines: Array<Omit<StatementLine, 'id'> & { id: string; balanceCents: number | null }>) {
  const batchId = newId('stb');
  const t = now();
  const before = (await env.DB.prepare('SELECT count(*) n FROM asaas_statement_lines').first<{ n: number }>())?.n ?? 0;
  const stmts = lines.map(l => env.DB.prepare(`INSERT INTO asaas_statement_lines(id,date,type,value_cents,balance_cents,description,payment_id,source,batch_id,imported_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`)
    .bind(l.id, l.date, l.type, l.valueCents, l.balanceCents, l.description?.slice(0, 300) ?? null, l.paymentId, batch.source, batchId, t));
  await env.DB.prepare('INSERT INTO asaas_statement_batches(id,source,period_start,period_end,file_name,file_sha256,rows_total,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(batchId, batch.source, batch.start, batch.end, batch.fileName ?? null, batch.fileSha256 ?? null, lines.length, auth.user.id, t).run();
  for (let k = 0; k < stmts.length; k += 50) await env.DB.batch(stmts.slice(k, k + 50));
  const after = (await env.DB.prepare('SELECT count(*) n FROM asaas_statement_lines').first<{ n: number }>())?.n ?? 0;
  // Contador de linhas novas: a única coluna do lote que muda, logo após inserir.
  await env.DB.batch([
    env.DB.prepare('UPDATE asaas_statement_batches SET rows_new=? WHERE id=?').bind(after - before, batchId),
    auditStmt(env.DB, auth.user.id, batch.source === 'API' ? 'STATEMENT_API_IMPORTED' : 'STATEMENT_FILE_IMPORTED', 'asaas_statement', batchId, { ...batch, rows: lines.length, new: after - before }),
  ]);
  return { batchId, rows: lines.length, new: after - before };
}
const day = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
async function syncStatement({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ start: DateStr, end: DateStr, offset: z.number().int().min(0).max(1000000).default(0) }));
  if (i.start > i.end) fail(422, 'DATES_INVALID');
  const PAGES = 5;
  const lines: Parameters<typeof importLines>[3] = [];
  let offset = i.offset, more = true;
  for (let p = 0; p < PAGES && more; p++) {
    let page: Awaited<ReturnType<typeof listFinancialTransactions>>;
    try { page = await listFinancialTransactions(env, i.start, i.end, offset); }
    catch (e) { if (e instanceof AsaasError && e.status === 0) fail(503, 'ASAAS_NOT_CONFIGURED'); throw e; }
    for (const it of page.data) {
      const d = day(it.date);
      if (!d) continue;
      const valueCents = Math.round(it.value * 100);
      const id = it.id !== null && it.id !== undefined ? `api_${String(it.id)}` : `api_h${(await sha256Hex(`${d}|${valueCents}|${it.balance ?? ''}|${it.type ?? ''}|${it.description ?? ''}`)).slice(0, 40)}`;
      lines.push({ id, date: d, type: it.type ?? null, valueCents, balanceCents: typeof it.balance === 'number' ? Math.round(it.balance * 100) : null, description: it.description ?? null, paymentId: it.paymentId ?? null });
    }
    offset += page.data.length;
    more = page.hasMore && page.data.length > 0;
  }
  const r = await importLines(env, auth, { source: 'API', start: i.start, end: i.end }, lines);
  return json({ ...r, done: !more, offset });
}
const UploadRow = z.object({ date: DateStr, description: z.string().max(300).nullable().default(null), valueCents: z.number().int().min(-100000000).max(100000000), balanceCents: z.number().int().nullable().default(null), type: z.string().max(80).nullable().default(null), paymentId: z.string().regex(/^pay_[A-Za-z0-9_-]{1,120}$/).nullable().default(null) });
async function uploadStatement({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ fileName: z.string().trim().min(1).max(200), fileSha256: z.string().regex(/^[a-f0-9]{64}$/), rows: z.array(UploadRow).min(1).max(5000) }), 2_000_000);
  // Id estável por linha: a mesma linha enviada de novo não duplica; linhas idênticas no mesmo dia são diferenciadas pela ordem.
  const seen = new Map<string, number>();
  const lines: Parameters<typeof importLines>[3] = [];
  for (const r of i.rows) {
    const key = `${r.date}|${r.valueCents}|${r.balanceCents ?? ''}|${r.type ?? ''}|${(r.description ?? '').trim()}`;
    const n = (seen.get(key) ?? 0) + 1; seen.set(key, n);
    lines.push({ id: `up_${(await sha256Hex(`${key}|${n}`)).slice(0, 40)}`, date: r.date, type: r.type, valueCents: r.valueCents, balanceCents: r.balanceCents, description: r.description, paymentId: r.paymentId });
  }
  const dates = i.rows.map(r => r.date).sort();
  return json(await importLines(env, auth, { source: 'UPLOAD', start: dates[0]!, end: dates.at(-1)!, fileName: i.fileName, fileSha256: i.fileSha256 }, lines));
}

// ---------- Fechamentos ----------
async function listClosings({ env }: Ctx) {
  const rows = await env.DB.prepare(`SELECT c.id,c.seq,c.period_start,c.period_end,c.scope_label,c.report_sha256,c.chain_sha256,c.closed_at,c.owner_ack_at,c.owner_ack_note,c.superseded_at,c.supersede_reason,c.divergence_note,
      u.email closed_email,a.email ack_email,json_extract(c.report_json,'$.totals') totals
    FROM settlement_closings c LEFT JOIN users u ON u.id=c.closed_by LEFT JOIN users a ON a.id=c.owner_ack_by ORDER BY c.seq DESC LIMIT 200`).all<Record<string, unknown> & { totals: string }>();
  return json({ closings: rows.results.map(r => ({ ...r, totals: JSON.parse(r.totals) as unknown })) });
}
async function getClosing({ env, auth, admin }: Ctx, id: string) {
  const c = await env.DB.prepare(`SELECT c.*,u.email closed_email,a.email ack_email,s.email superseded_email FROM settlement_closings c LEFT JOIN users u ON u.id=c.closed_by
    LEFT JOIN users a ON a.id=c.owner_ack_by LEFT JOIN users s ON s.id=c.superseded_by WHERE c.id=?`).bind(id).first<Record<string, unknown> & { report_json: string }>();
  if (!c) fail(404, 'NOT_FOUND');
  // Trilha: cada abertura do fechamento pelo sócio fica registrada.
  if (!admin) await auditStmt(env.DB, auth.user.id, 'SETTLEMENT_CLOSING_VIEWED', 'settlement_closing', id).run();
  const { report_json, ...rest } = c!;
  return json({ closing: { ...rest, report: JSON.parse(report_json) as unknown, reportJson: report_json } });
}
const overlaps = (aCity: string | null, bCity: string | null) => !aCity || !bCity || aCity === bCity;
async function closePeriod({ env, request, auth, url }: Ctx) {
  const i = await body(request, z.object({ start: DateStr, end: DateStr, divergenceNote: z.string().trim().max(1000).nullable().default(null) }));
  if (i.start > i.end) fail(422, 'DATES_INVALID');
  const s = await scopeOf(env, url);
  const tz = await tzOf(env, s.cityId);
  if (i.end >= epochToLocalDate(now(), tz)) fail(422, 'PERIOD_NOT_ENDED');
  const open = await env.DB.prepare('SELECT city_id,period_start,period_end FROM settlement_closings WHERE superseded_at IS NULL AND period_start<=? AND period_end>=?').bind(i.end, i.start).all<{ city_id: string | null }>();
  if (open.results.some(o => overlaps(o.city_id, s.cityId))) fail(409, 'PERIOD_ALREADY_CLOSED');
  const at = now();
  const report = await reportFor(env, s, i.start, i.end, at);
  if (report.quality.warnings.includes('SEM_ACORDO')) fail(409, 'TERMS_MISSING');
  const needsNote = report.quality.warnings.some(w => w !== 'SEM_ACORDO');
  if (needsNote && (!i.divergenceNote || i.divergenceNote.length < 5)) fail(422, 'DIVERGENCE_NOTE_REQUIRED', { warnings: report.quality.warnings });
  const reportJson = canonicalJson(report);
  const reportSha = await sha256Hex(reportJson);
  const last = await env.DB.prepare('SELECT seq,chain_sha256 FROM settlement_closings ORDER BY seq DESC LIMIT 1').first<{ seq: number; chain_sha256: string }>();
  const prev = last?.chain_sha256 ?? GENESIS_HASH;
  const chain = await chainHash(prev, reportSha);
  const id = newId('fch');
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO settlement_closings(id,seq,period_start,period_end,city_id,edition_id,scope_label,report_json,report_sha256,prev_chain_sha256,chain_sha256,divergence_note,closed_by,closed_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id, (last?.seq ?? 0) + 1, i.start, i.end, s.cityId, s.editionId, report.scope.label, reportJson, reportSha, prev, chain, needsNote ? i.divergenceNote : null, auth.user.id, at),
      auditStmt(env.DB, auth.user.id, 'SETTLEMENT_CLOSED', 'settlement_closing', id, { start: i.start, end: i.end, scope: report.scope.label, reportSha, chain, tooru: report.totals.tooruCents, owner: report.totals.ownerCents }, at),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String((e as Error)?.message))) fail(409, 'CLOSING_CONFLICT');
    throw e;
  }
  return json({ id, reportSha256: reportSha, chainSha256: chain });
}
async function supersedeClosing({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ reason: z.string().trim().min(10).max(500) }));
  const r = await env.DB.prepare('UPDATE settlement_closings SET superseded_at=?,superseded_by=?,supersede_reason=? WHERE id=? AND superseded_at IS NULL').bind(now(), auth.user.id, i.reason, id).run();
  if (!r.meta.changes) fail(409, 'ALREADY_SUPERSEDED');
  await auditStmt(env.DB, auth.user.id, 'SETTLEMENT_SUPERSEDED', 'settlement_closing', id, i).run();
  return json({ ok: true });
}
async function ackClosing({ env, request, auth }: Ctx, id: string) {
  const i = await body(request, z.object({ note: z.string().trim().max(500).nullable().default(null) }));
  const r = await env.DB.prepare('UPDATE settlement_closings SET owner_ack_at=?,owner_ack_by=?,owner_ack_note=? WHERE id=? AND owner_ack_at IS NULL AND superseded_at IS NULL').bind(now(), auth.user.id, i.note, id).run();
  if (!r.meta.changes) fail(409, 'ACK_NOT_ALLOWED');
  await auditStmt(env.DB, auth.user.id, 'SETTLEMENT_ACKNOWLEDGED', 'settlement_closing', id, i).run();
  return json({ ok: true });
}
/** Confere a cadeia inteira: o hash de cada foto e o encadeamento com a anterior. Qualquer alteração no banco aparece aqui. */
export async function verifyChain(env: Env) {
  const rows = await env.DB.prepare('SELECT id,seq,report_json,report_sha256,prev_chain_sha256,chain_sha256 FROM settlement_closings ORDER BY seq').all<{ id: string; seq: number; report_json: string; report_sha256: string; prev_chain_sha256: string; chain_sha256: string }>();
  const problems: Array<{ seq: number; problem: string }> = [];
  let prev = GENESIS_HASH;
  for (const r of rows.results) {
    if ((await sha256Hex(r.report_json)) !== r.report_sha256) problems.push({ seq: r.seq, problem: 'REPORT_CHANGED' });
    if (r.prev_chain_sha256 !== prev) problems.push({ seq: r.seq, problem: 'CHAIN_BROKEN' });
    if ((await chainHash(r.prev_chain_sha256, r.report_sha256)) !== r.chain_sha256) problems.push({ seq: r.seq, problem: 'CHAIN_HASH_INVALID' });
    prev = r.chain_sha256;
  }
  return { ok: !problems.length, checked: rows.results.length, lastChain: prev, problems };
}
async function integrity({ env }: Ctx) { return json(await verifyChain(env)); }

const HISTORY_ENTITIES = ['settlement_terms', 'settlement_cost', 'settlement_closing', 'asaas_statement', 'finance_viewer', 'settlement'];
async function history({ env }: Ctx) {
  const rows = await env.DB.prepare(`SELECT a.id,a.at,a.action,a.entity,a.entity_id,a.data_json,u.email actor FROM audit_events a LEFT JOIN users u ON u.id=a.actor_user_id
    WHERE a.entity IN (${HISTORY_ENTITIES.map(() => '?').join(',')}) ORDER BY a.at DESC LIMIT 300`).bind(...HISTORY_ENTITIES).all();
  return json({ events: rows.results });
}

// ---------- Acesso do sócio (só leitura) ----------
async function listViewers({ env }: Ctx) {
  const rows = await env.DB.prepare(`SELECT f.id,f.granted_at,f.revoked_at,u.email,u.name,
      (SELECT max(at) FROM audit_events a WHERE a.actor_user_id=f.user_id AND a.action IN ('SETTLEMENT_CLOSING_VIEWED','SETTLEMENT_ACKNOWLEDGED')) last_seen
    FROM finance_viewers f JOIN users u ON u.id=f.user_id ORDER BY f.revoked_at IS NOT NULL,f.granted_at DESC`).all();
  return json({ viewers: rows.results });
}
async function addViewer({ env, request, auth }: Ctx) {
  const i = await body(request, z.object({ email: z.string().trim().toLowerCase().email() }));
  const user = await upsertUserByEmail(env, i.email);
  const id = newId('fvw');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO finance_viewers(id,user_id,granted_by,granted_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING').bind(id, user.id, auth.user.id, now()),
    auditStmt(env.DB, auth.user.id, 'FINANCE_VIEWER_GRANTED', 'finance_viewer', user.id, { email: i.email }),
  ]);
  return json({ ok: true });
}
async function revokeViewer({ env, auth }: Ctx, id: string) {
  await env.DB.batch([
    env.DB.prepare('UPDATE finance_viewers SET revoked_at=?,revoked_by=? WHERE id=? AND revoked_at IS NULL').bind(now(), auth.user.id, id),
    auditStmt(env.DB, auth.user.id, 'FINANCE_VIEWER_REVOKED', 'finance_viewer', id),
  ]);
  return json({ ok: true });
}

/**
 * Rotas. `admin` = painel Tooru (com MFA, já conferido em adminRoute): tudo.
 * Sócio (finance_viewers): só leitura, mais "dar ciência" num fechamento. Sem dado pessoal de cliente em nenhuma das duas.
 */
export async function repasseRoute(env: Env, request: Request, auth: Auth, seg: string[], admin: boolean): Promise<Response | null> {
  const ctx: Ctx = { env, request, auth, url: new URL(request.url), admin };
  const m = request.method;
  const [r0, r1, r2] = seg;
  // Leitura (painel e sócio)
  if (m === 'GET') {
    if (r0 === 'relatorio') return getReport(ctx);
    if (r0 === 'acordo') return listTerms(ctx);
    if (r0 === 'custos') return listCosts(ctx);
    if (r0 === 'extrato') return listStatement(ctx);
    if (r0 === 'fechamentos' && !r1) return listClosings(ctx);
    if (r0 === 'fechamentos' && r1) return getClosing(ctx, r1);
    if (r0 === 'integridade') return integrity(ctx);
    if (r0 === 'historico') return history(ctx);
    if (r0 === 'socios' && admin) return listViewers(ctx);
  }
  if (m === 'POST' && r0 === 'fechamentos' && r1 && r2 === 'ciencia') {
    if (admin) fail(403, 'ONLY_PARTNER_ACKS');
    return ackClosing(ctx, r1);
  }
  if (!admin) return null;
  if (m === 'POST') {
    if (r0 === 'sincronizar') return syncPayments(ctx);
    if (r0 === 'acordo') return saveTerms(ctx);
    if (r0 === 'custos' && !r1) return addCost(ctx);
    if (r0 === 'custos' && r1 === 'copiar') return copyCosts(ctx);
    if (r0 === 'custos' && r1 && r2 === 'anular') return voidCost(ctx, r1);
    if (r0 === 'extrato' && r1 === 'sincronizar') return syncStatement(ctx);
    if (r0 === 'extrato' && r1 === 'enviar') return uploadStatement(ctx);
    if (r0 === 'fechamentos' && !r1) return closePeriod(ctx);
    if (r0 === 'fechamentos' && r1 && r2 === 'substituir') return supersedeClosing(ctx, r1);
    if (r0 === 'socios') return addViewer(ctx);
  }
  if (m === 'DELETE' && r0 === 'socios' && r1) return revokeViewer(ctx, r1);
  return null;
}

/** Entrada do sócio: /api/repasse/... (login normal do clube, papel finance_viewers). */
export async function partnerRepasseRoute(env: Env, request: Request, auth: Auth | null, path: string): Promise<Response | null> {
  if (!auth) fail(401, 'UNAUTHENTICATED');
  // Admin usa /api/admin/repasse (com MFA); esta entrada é só do sócio.
  if (!(await isFinanceViewer(env, auth!.user.id))) fail(403, 'FORBIDDEN');
  return repasseRoute(env, request, auth!, path.replace(/^\/api\/repasse\//, '').split('/'), false);
}
