// Cálculo do relatório de repasse entre as partes (DEC-063). Puro e determinístico: o mesmo código roda no
// servidor (relatório e fechamento) e pode ser conferido nos testes. Valores sempre em centavos inteiros.
// Percentuais em pontos-base (1% = 100 bp). Nenhum valor comercial é fixo aqui: tudo vem do acordo (settlement_terms).

export type FeeTable = {
  /** Taxa fixa por cobrança Pix recebida. */
  pixFixedCents: number;
  /** Taxa fixa por cobrança de cartão. */
  cardFixedCents: number;
  /** Se verdadeiro, a taxa fixa do cartão é cobrada em cada parcela; senão, uma vez por venda. */
  cardFixedPerInstallment: boolean;
  /** Percentual sobre o valor total da venda no cartão, por faixa de parcelas. */
  card1Bp: number;
  card2to6Bp: number;
  card7to12Bp: number;
  card13to21Bp: number;
  /** Taxa por nota fiscal emitida (0 desliga). */
  invoiceFeeCents: number;
};
export type Deduction = { label: string; bp: number };
export type CostPayer = 'BEFORE_SPLIT' | 'TOORU' | 'OWNER';
export type Terms = {
  id: string;
  version: number;
  cityId: string | null;
  effectiveFrom: string;
  tooruBp: number;
  deductions: Deduction[];
  fixedCostsPayer: CostPayer;
  fees: FeeTable;
  tooruLabel: string;
  ownerLabel: string;
  tooruSigner: string | null;
  ownerSigner: string | null;
  reason: string;
};

export const PAID_STATUSES = ['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'];
export const REFUND_STATUSES = ['REFUNDED', 'REFUND_REQUESTED', 'REFUND_IN_PROGRESS'];
export const DISPUTE_STATUSES = ['CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL'];
/** Cobranças que viraram venda em algum momento (as estornadas e contestadas também: o estorno entra como evento próprio). */
export const SOLD_STATUSES = [...PAID_STATUSES, ...REFUND_STATUSES, ...DISPUTE_STATUSES];

export type PaymentInput = {
  paymentId: string;
  purchaseId: string;
  cityId: string;
  editionId: string;
  status: string;
  billingType: string | null;
  valueCents: number;
  /** Líquido informado pelo Asaas (valor menos a taxa da cobrança). null = ainda não lido do Asaas. */
  netCents: number | null;
  /** Total de parcelas da compra (1 = à vista ou Pix). */
  installments: number;
  installmentNumber: number | null;
  /** Dia local da venda (confirmação), AAAA-MM-DD. */
  saleDate: string;
  creditDate: string | null;
  /** Histórico de status (data local), para datar estorno e contestação. */
  history: Array<{ status: string; date: string }>;
  invoiceNumber: string | null;
};
export type CostInput = { id: string; month: string; cityId: string | null; label: string; amountCents: number };
export type StatementLine = { id: string; date: string; type: string | null; valueCents: number; description: string | null; paymentId: string | null };

export type LineKind = 'VENDA' | 'ESTORNO' | 'CONTESTACAO' | 'CONTESTACAO_REVERTIDA';
export type FeeSource = 'ASAAS' | 'ESTIMADO';
export type ReportLine = {
  paymentId: string; purchaseId: string; kind: LineKind; date: string; method: string; installment: string;
  grossCents: number; feeCents: number; invoiceFeeCents: number; netCents: number; feeSource: FeeSource; termsVersion: number | null;
};
export type Split = {
  termsVersion: number | null; tooruBp: number; payer: CostPayer | null;
  netCents: number; deductions: Array<{ label: string; bp: number; cents: number }>; costsCents: number;
  baseCents: number; tooruCents: number; ownerCents: number;
};
export type Report = {
  period: { start: string; end: string };
  generatedAt: number;
  totals: {
    sales: number; grossCents: number; asaasFeeCents: number; invoiceFeeCents: number; refundsCents: number; chargebacksCents: number;
    netCents: number; deductionsCents: number; costsCents: number; distributableCents: number; tooruCents: number; ownerCents: number;
  };
  byMethod: Array<{ method: string; count: number; grossCents: number; feeCents: number; netCents: number }>;
  splits: Split[];
  costs: Array<{ id: string; label: string; month: string; amountCents: number; appliedCents: number; days: number; daysInMonth: number; termsVersion: number | null }>;
  lines: ReportLine[];
  terms: Terms[];
  quality: { realFees: number; estimatedFees: number; warnings: string[] };
  reconciliation: Reconciliation;
};
export type Reconciliation = {
  statementLines: number;
  checked: number;
  matched: number;
  divergent: Array<{ paymentId: string; expectedCents: number; statementCents: number; diffCents: number }>;
  missing: string[];
  byType: Array<{ type: string; count: number; cents: number }>;
  unlinkedCents: number;
  unlinked: number;
};

const pct = (v: number, bp: number) => Math.round((v * bp) / 10000);

export function methodOf(billingType: string | null, installments: number): string {
  if (billingType === 'PIX') return 'Pix';
  if (billingType === 'CREDIT_CARD' || billingType === 'DEBIT_CARD') return installments <= 1 ? 'Cartão à vista' : installments <= 6 ? 'Cartão 2 a 6x' : installments <= 12 ? 'Cartão 7 a 12x' : 'Cartão 13x ou mais';
  return billingType ? billingType : 'Outro';
}

/** Taxa estimada de uma cobrança pela tabela do acordo, quando o Asaas ainda não informou o líquido. */
export function estimateFee(p: Pick<PaymentInput, 'billingType' | 'valueCents' | 'installments'>, fees: FeeTable): number {
  if (p.billingType === 'PIX') return Math.min(p.valueCents, fees.pixFixedCents);
  const n = Math.max(1, p.installments);
  const bp = n <= 1 ? fees.card1Bp : n <= 6 ? fees.card2to6Bp : n <= 12 ? fees.card7to12Bp : fees.card13to21Bp;
  const fixed = fees.cardFixedPerInstallment ? fees.cardFixedCents : Math.round(fees.cardFixedCents / n);
  return Math.min(p.valueCents, pct(p.valueCents, bp) + fixed);
}

/** Versão do acordo em vigor numa data: a de início mais recente até a data; a da cidade vence a geral; empate, a maior versão. */
export function termsFor(all: Terms[], date: string, cityId: string | null): Terms | null {
  let best: Terms | null = null;
  for (const t of all) {
    if (t.effectiveFrom > date) continue;
    if (t.cityId && t.cityId !== cityId) continue;
    if (!best) { best = t; continue; }
    const rank = (x: Terms) => [x.cityId ? 1 : 0, x.effectiveFrom, x.version] as const;
    const a = rank(t), b = rank(best);
    if (a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])))) best = t;
  }
  return best;
}

const inPeriod = (d: string, start: string, end: string) => d >= start && d <= end;
const daysIn = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y!, m!, 0)).getUTCDate(); };
function overlapDays(month: string, start: string, end: string): number {
  const first = `${month}-01`, last = `${month}-${String(daysIn(month)).padStart(2, '0')}`;
  const a = first > start ? first : start, b = last < end ? last : end;
  if (a > b) return 0;
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;
}
export function monthsBetween(start: string, end: string): string[] {
  const out: string[] = [];
  let [y, m] = start.slice(0, 7).split('-').map(Number) as [number, number];
  const stop = end.slice(0, 7);
  for (let i = 0; i < 400; i++) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    out.push(k);
    if (k >= stop) break;
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** Divide um valor entre as partes conforme a versão do acordo. A soma das partes é sempre igual à base (sem centavo perdido). */
export function split(netCents: number, costsCents: number, t: Terms | null): Split {
  if (!t) return { termsVersion: null, tooruBp: 0, payer: null, netCents, deductions: [], costsCents, baseCents: netCents - costsCents, tooruCents: 0, ownerCents: 0 };
  const deductions = t.deductions.map(d => ({ label: d.label, bp: d.bp, cents: pct(netCents, d.bp) }));
  const afterDeductions = netCents - deductions.reduce((s, d) => s + d.cents, 0);
  let tooru: number, owner: number;
  if (t.fixedCostsPayer === 'BEFORE_SPLIT') {
    const base = afterDeductions - costsCents;
    tooru = pct(base, t.tooruBp); owner = base - tooru;
  } else {
    const shareT = pct(afterDeductions, t.tooruBp), shareO = afterDeductions - shareT;
    tooru = t.fixedCostsPayer === 'TOORU' ? shareT - costsCents : shareT;
    owner = t.fixedCostsPayer === 'OWNER' ? shareO - costsCents : shareO;
  }
  return { termsVersion: t.version, tooruBp: t.tooruBp, payer: t.fixedCostsPayer, netCents, deductions, costsCents, baseCents: afterDeductions - costsCents, tooruCents: tooru, ownerCents: owner };
}

/** Primeira data em que a cobrança entrou num conjunto de status (histórico), ou null. */
function firstDate(history: PaymentInput['history'], set: string[]): string | null {
  for (const h of history) if (set.includes(h.status)) return h.date;
  return null;
}

export function buildReport(input: {
  start: string; end: string; payments: PaymentInput[]; costs: CostInput[]; terms: Terms[];
  statement: StatementLine[]; cityId: string | null; generatedAt: number;
}): Report {
  const { start, end } = input;
  const warnings: string[] = [];
  const lines: ReportLine[] = [];
  let realFees = 0, estimatedFees = 0;

  for (const p of input.payments) {
    const t = termsFor(input.terms, p.saleDate, p.cityId);
    const fees = t?.fees;
    const method = methodOf(p.billingType, p.installments);
    const installment = p.installments > 1 ? `${p.installmentNumber ?? '?'}/${p.installments}` : '';
    const feeCents = p.netCents !== null ? p.valueCents - p.netCents : fees ? estimateFee(p, fees) : 0;
    const feeSource: FeeSource = p.netCents !== null ? 'ASAAS' : 'ESTIMADO';
    // Nota fiscal: uma por venda (na 1ª parcela).
    const invoiceFeeCents = fees && (p.installments <= 1 || (p.installmentNumber ?? 1) === 1) ? fees.invoiceFeeCents : 0;
    const net = p.valueCents - feeCents - invoiceFeeCents;
    const base = { paymentId: p.paymentId, purchaseId: p.purchaseId, method, installment, termsVersion: t?.version ?? null };
    if (inPeriod(p.saleDate, start, end)) {
      lines.push({ ...base, kind: 'VENDA', date: p.saleDate, grossCents: p.valueCents, feeCents, invoiceFeeCents, netCents: net, feeSource });
      if (feeSource === 'ASAAS') realFees++; else estimatedFees++;
    }
    // Estorno: o cliente recebe o valor cheio de volta; a taxa da venda não é devolvida (estimativa conservadora, conferir no extrato).
    const refund = firstDate(p.history, REFUND_STATUSES) ?? (REFUND_STATUSES.includes(p.status) && !p.history.length ? p.saleDate : null);
    if (refund && inPeriod(refund, start, end)) {
      const rt = termsFor(input.terms, refund, p.cityId);
      lines.push({ ...base, termsVersion: rt?.version ?? null, kind: 'ESTORNO', date: refund, grossCents: -p.valueCents, feeCents: 0, invoiceFeeCents: 0, netCents: -p.valueCents, feeSource: 'ESTIMADO' });
    }
    // Contestação (chargeback): sai o valor cheio; se a contestação for vencida e o status voltar a pago, o valor volta.
    const di = p.history.findIndex(h => h.status === 'CHARGEBACK_REQUESTED' || h.status === 'CHARGEBACK_DISPUTE');
    if (di >= 0) {
      const dispute = p.history[di]!.date;
      const dt = termsFor(input.terms, dispute, p.cityId);
      if (inPeriod(dispute, start, end)) lines.push({ ...base, termsVersion: dt?.version ?? null, kind: 'CONTESTACAO', date: dispute, grossCents: -p.valueCents, feeCents: 0, invoiceFeeCents: 0, netCents: -p.valueCents, feeSource: 'ESTIMADO' });
      const won = p.history.slice(di + 1).find(h => PAID_STATUSES.includes(h.status))?.date;
      if (won && inPeriod(won, start, end)) {
        const wt = termsFor(input.terms, won, p.cityId);
        lines.push({ ...base, termsVersion: wt?.version ?? null, kind: 'CONTESTACAO_REVERTIDA', date: won, grossCents: p.valueCents, feeCents: 0, invoiceFeeCents: 0, netCents: p.valueCents, feeSource: 'ESTIMADO' });
      }
    }
  }
  lines.sort((a, b) => (a.date === b.date ? a.paymentId.localeCompare(b.paymentId) : a.date.localeCompare(b.date)));

  // Custos fixos do mês, proporcionais aos dias do período dentro do mês. Custo de cidade só entra no relatório dessa cidade ou no geral.
  const costs: Report['costs'] = [];
  for (const c of input.costs) {
    if (input.cityId && c.cityId && c.cityId !== input.cityId) continue;
    const days = overlapDays(c.month, start, end);
    if (!days) continue;
    const dim = daysIn(c.month);
    const t = termsFor(input.terms, `${c.month}-01` < start ? start : `${c.month}-01`, c.cityId ?? input.cityId);
    costs.push({ id: c.id, label: c.label, month: c.month, amountCents: c.amountCents, appliedCents: Math.round((c.amountCents * days) / dim), days, daysInMonth: dim, termsVersion: t?.version ?? null });
  }

  // Divisão por versão do acordo (mudança de % no meio do período divide o cálculo, cada parte com sua versão).
  const versions = new Map<number | null, { net: number; costs: number }>();
  for (const l of lines) { const g = versions.get(l.termsVersion) ?? { net: 0, costs: 0 }; g.net += l.netCents; versions.set(l.termsVersion, g); }
  for (const c of costs) { const g = versions.get(c.termsVersion) ?? { net: 0, costs: 0 }; g.costs += c.appliedCents; versions.set(c.termsVersion, g); }
  const byVersion = new Map(input.terms.map(t => [t.version, t] as const));
  const splits = [...versions.entries()].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0)).map(([v, g]) => split(g.net, g.costs, v === null ? null : byVersion.get(v) ?? null));
  if (splits.some(s => s.termsVersion === null) && (lines.length || costs.length)) warnings.push('SEM_ACORDO');
  if (estimatedFees) warnings.push('TAXAS_ESTIMADAS');

  const sum = (f: (l: ReportLine) => number, k?: LineKind) => lines.filter(l => !k || l.kind === k).reduce((s, l) => s + f(l), 0);
  const methods = new Map<string, Report['byMethod'][number]>();
  for (const l of lines.filter(x => x.kind === 'VENDA')) {
    const m = methods.get(l.method) ?? { method: l.method, count: 0, grossCents: 0, feeCents: 0, netCents: 0 };
    m.count++; m.grossCents += l.grossCents; m.feeCents += l.feeCents + l.invoiceFeeCents; m.netCents += l.netCents;
    methods.set(l.method, m);
  }
  const usedVersions = new Set(splits.map(s => s.termsVersion));
  const reconciliation = reconcile(input.payments, lines, input.statement, start, end, new Date(input.generatedAt).toISOString().slice(0, 10));
  if (reconciliation.statementLines === 0) warnings.push('SEM_EXTRATO');
  else if (reconciliation.divergent.length || reconciliation.missing.length) warnings.push('DIVERGENCIA_EXTRATO');

  return {
    period: { start, end },
    generatedAt: input.generatedAt,
    totals: {
      sales: lines.filter(l => l.kind === 'VENDA').length,
      grossCents: sum(l => l.grossCents, 'VENDA'),
      asaasFeeCents: sum(l => l.feeCents, 'VENDA'),
      invoiceFeeCents: sum(l => l.invoiceFeeCents, 'VENDA'),
      refundsCents: sum(l => l.netCents, 'ESTORNO'),
      chargebacksCents: sum(l => l.netCents, 'CONTESTACAO') + sum(l => l.netCents, 'CONTESTACAO_REVERTIDA'),
      netCents: sum(l => l.netCents),
      deductionsCents: splits.reduce((s, x) => s + x.deductions.reduce((a, d) => a + d.cents, 0), 0),
      costsCents: costs.reduce((s, c) => s + c.appliedCents, 0),
      distributableCents: splits.reduce((s, x) => s + x.baseCents, 0),
      tooruCents: splits.reduce((s, x) => s + x.tooruCents, 0),
      ownerCents: splits.reduce((s, x) => s + x.ownerCents, 0),
    },
    byMethod: [...methods.values()].sort((a, b) => b.grossCents - a.grossCents),
    splits, costs, lines,
    terms: input.terms.filter(t => usedVersions.has(t.version)).sort((a, b) => a.version - b.version),
    quality: { realFees, estimatedFees, warnings },
    reconciliation,
  };
}

/**
 * Conferência com o extrato do Asaas: para cada venda do período, soma as linhas do extrato ligadas àquela cobrança
 * (pelo id da cobrança ou pelo número da fatura na descrição) e compara com o líquido esperado (valor menos taxa do Asaas).
 * Nota fiscal costuma vir numa linha própria sem cobrança ligada; por isso não entra na comparação por cobrança.
 */
export function reconcile(payments: PaymentInput[], lines: ReportLine[], statement: StatementLine[], start: string, end: string, today: string): Reconciliation {
  const inside = statement.filter(s => inPeriod(s.date, start, end));
  const byType = new Map<string, { type: string; count: number; cents: number }>();
  for (const s of inside) { const k = s.type || 'SEM_TIPO'; const g = byType.get(k) ?? { type: k, count: 0, cents: 0 }; g.count++; g.cents += s.valueCents; byType.set(k, g); }
  const invoiceToPay = new Map(payments.filter(p => p.invoiceNumber).map(p => [p.invoiceNumber!, p.paymentId] as const));
  const linkOf = (s: StatementLine): string | null => {
    if (s.paymentId) return s.paymentId;
    const m = /fatura\s*(?:n[ºo°r.]*\s*)?(\d{4,})/i.exec(s.description ?? '');
    return m ? invoiceToPay.get(m[1]!) ?? null : null;
  };
  const ours = new Set(payments.map(p => p.paymentId));
  const perPay = new Map<string, number>();
  let unlinked = 0, unlinkedCents = 0;
  // Linhas de qualquer data contam para a cobrança (o crédito do cartão cai ~32 dias depois da venda).
  for (const s of statement) {
    const id = linkOf(s);
    if (id && ours.has(id)) perPay.set(id, (perPay.get(id) ?? 0) + s.valueCents);
    else if (inPeriod(s.date, start, end)) { unlinked++; unlinkedCents += s.valueCents; }
  }
  const divergent: Reconciliation['divergent'] = [], missing: string[] = [];
  let checked = 0, matched = 0;
  if (statement.length) {
    for (const l of lines.filter(x => x.kind === 'VENDA')) {
      const p = payments.find(x => x.paymentId === l.paymentId)!;
      const st = perPay.get(l.paymentId);
      // Ainda não creditada (cartão a receber): não é divergência.
      if (st === undefined) { if (!p.creditDate || p.creditDate <= today) missing.push(l.paymentId); continue; }
      checked++;
      const expected = l.grossCents - l.feeCents;
      const refunded = lines.some(x => x.paymentId === l.paymentId && x.kind !== 'VENDA');
      if (st === expected || refunded) matched++;
      else divergent.push({ paymentId: l.paymentId, expectedCents: expected, statementCents: st, diffCents: st - expected });
    }
  }
  return { statementLines: inside.length, checked, matched, divergent, missing, byType: [...byType.values()].sort((a, b) => a.type.localeCompare(b.type)), unlinked, unlinkedCents };
}

/** JSON canônico (chaves em ordem) para o hash do fechamento: o mesmo conteúdo sempre gera o mesmo hash. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}
export const GENESIS_HASH = '0'.repeat(64);
export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const chainHash = (prev: string, reportSha: string) => sha256Hex(`${prev}:${reportSha}`);

export const WARNING_TEXT: Record<string, string> = {
  SEM_ACORDO: 'Há valores sem acordo cadastrado para a data: cadastre a versão do acordo com a data de início.',
  TAXAS_ESTIMADAS: 'Parte das taxas foi estimada pela tabela do acordo: atualize com o Asaas para usar o líquido real.',
  SEM_EXTRATO: 'Extrato do Asaas ainda não importado para este período: a conferência não foi feita.',
  DIVERGENCIA_EXTRATO: 'O extrato do Asaas tem diferenças em relação ao relatório: veja a conferência.',
};
