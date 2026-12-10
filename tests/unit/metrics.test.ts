import { describe, expect, it } from 'vitest';
import { world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { handleApi } from '../../src/worker/index';
import { bucketOf, bucketsBetween, median, tzOffsetMinutes } from '../../src/worker/lib/metrics';
import { confirmRedemption, issueChallenge } from '../../src/worker/lib/redeem';
import { epochToLocalDate } from '../../src/shared/schedule';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const admin: Auth = {
  user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null },
  session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() },
  roles: [{ role: 'ADMIN', location_id: null }],
};
async function metrics(w: World, qs = '') {
  const req = new Request(`https://app.test/api/admin/metrics${qs}`);
  try { const r = await adminRoute(w.env, req, admin, '/api/admin/metrics'); return { status: r!.status, body: await r!.json() as Record<string, any> }; } // eslint-disable-line @typescript-eslint/no-explicit-any
  catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Record<string, any> }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
}
const ORIGIN = 'https://app.test';
const today = () => epochToLocalDate(Date.now(), 'America/Campo_Grande');

async function scenario() {
  const w = await world();
  const t = w.t;
  // Duas vendas confirmadas (uma com Pix, uma parcelada no cartão), uma abandonada e uma reembolsada.
  const buy = (id: string, user: string, status: string, amount: number, confirmed: number | null, extra = '') =>
    w.run(`INSERT INTO purchases(id,user_id,edition_id,kind,original_cents,discount_cents,amount_cents,max_installments,status,external_reference,created_at,updated_at,confirmed_at${extra ? ',promo_code_id' : ''})
      VALUES(?,?,'edi_1','SELF',12000,?,?,3,?,?,?,?,?${extra ? ',?' : ''})`, id, user, 12000 - amount, amount, status, `ref-${id}`, t - 1000, t - 500, confirmed, ...(extra ? [extra] : []));
  await buy('pur_1', 'usr_bob', 'CONFIRMED', 12000, t - 400);
  await buy('pur_2', 'usr_op2', 'CONFIRMED', 12000, t - 300);
  await buy('pur_3', 'usr_op', 'EXPIRED', 12000, null);
  await buy('pur_4', 'usr_adm', 'REFUNDED', 12000, t - 200);
  await w.run("INSERT INTO purchase_payments(asaas_payment_id,purchase_id,status,value_cents,billing_type,updated_at) VALUES('pay_1','pur_1','RECEIVED',12000,'PIX',?)", t);
  await w.run("INSERT INTO purchase_payments(asaas_payment_id,purchase_id,status,value_cents,billing_type,updated_at) VALUES('pay_2','pur_2','CONFIRMED',4000,'CREDIT_CARD',?)", t);
  await w.run("INSERT INTO purchase_payments(asaas_payment_id,purchase_id,status,value_cents,billing_type,updated_at) VALUES('pay_3','pur_2','CONFIRMED',4000,'CREDIT_CARD',?)", t);
  await w.run(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,purchase_id,status,valid_from,valid_until,created_at,updated_at)
    VALUES('ent_bob','usr_bob','edi_1','cty_tl','PURCHASE','pur_1','ACTIVE',?,?,?,?)`, t - 86400000, t + 60 * 86400000, t, t);
  await w.run("INSERT INTO page_visits(day,page,n) VALUES(?,'venda',40)", today());
  // Ana usa o cupom no balcão (fluxo real, com gatilhos de segurança).
  const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
  await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-metrics-00001' });
  return w;
}

describe('indicadores do painel admin', () => {
  it('somam vendas, funil, assinantes, resgates, parceiros e visitas do período', async () => {
    const w = await scenario();
    const { status, body: m } = await metrics(w);
    expect(status).toBe(200);
    expect(m.sales).toMatchObject({ n: 3, revenue: 36000 });
    expect(m.refunds).toMatchObject({ n: 1, total: 12000 });
    expect(m.funnel).toMatchObject({ started: 4, paid: 3, abandoned: 1 });
    expect(m.visits.cur).toBe(40);
    const mix = Object.fromEntries((m.payMix as Array<{ method: string; installments: boolean; n: number }>).map(x => [`${x.method}${x.installments ? '+' : ''}`, x.n]));
    expect(mix).toMatchObject({ PIX: 1, 'CREDIT_CARD+': 1 });
    expect(m.subscribers).toMatchObject({ active: 2, activated: 1, usesByActive: 1 });
    expect(m.uses).toMatchObject({ n: 1, users: 1 });
    expect(m.partnerSummary).toMatchObject({ total: 1, withUse: 1, withOperator: 1 });
    expect(m.partners[0]).toMatchObject({ name: 'Bar do Zé', uses: 1, offers: 1, operators: 2 });
    expect(m.offers[0]).toMatchObject({ title: 'Chopp em dobro', uses: 1 });
    expect(m.series.keys).toHaveLength(30);
    expect(m.series.uses.reduce((a: number, b: number) => a + b, 0)).toBe(1);
    expect(m.series.visits.at(-1)).toBe(40);
    expect(m.heat.flat().reduce((a: number, b: number) => a + b, 0)).toBe(1);
    expect(m.editions[0]).toMatchObject({ sold: 3, refunded: 1, uses: 1 });
    expect(m.validationMedianMs).toBeGreaterThanOrEqual(0);
    // Nenhum dado pessoal na resposta.
    expect(JSON.stringify(m)).not.toMatch(/@example\.com|Ana Souza/);
  });

  it('filtro de cidade sem dados zera e o período anterior fica separado', async () => {
    const w = await scenario();
    await w.run("INSERT INTO cities(id,slug,name,uf,timezone,created_at) VALUES('cty_x','outra','Outra','MS','America/Campo_Grande',0)");
    const { body: m } = await metrics(w, '?city=cty_x');
    expect(m.sales.n).toBe(0);
    expect(m.uses.n).toBe(0);
    expect(m.partners).toHaveLength(0);
    const { body: e } = await metrics(w, '?edition=edi_1&group=week');
    expect(e.sales.n).toBe(3);
    expect(e.salesPrev.n).toBe(0);
  });

  it('rejeita período inválido', async () => {
    const w = await world();
    expect((await metrics(w, '?from=2027-02-01&to=2027-01-01')).body.error).toBe('DATES_INVALID');
    expect((await metrics(w, '?from=2020-01-01&to=2027-01-01')).body.error).toBe('PERIOD_TOO_LONG');
    expect((await metrics(w, '?group=ano')).body.error).toBe('METRICS_QUERY_INVALID');
  });

  it('baldes de semana começam na segunda e meses no dia 1', () => {
    expect(bucketOf('2027-01-07', 'week')).toBe('2027-01-04');
    expect(bucketOf('2027-01-04', 'week')).toBe('2027-01-04');
    expect(bucketOf('2027-01-03', 'week')).toBe('2026-12-28');
    expect(bucketOf('2027-01-31', 'month')).toBe('2027-01-01');
    expect(bucketsBetween('2027-01-01', '2027-03-15', 'month')).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBeNull();
    expect(tzOffsetMinutes('America/Campo_Grande', Date.UTC(2027, 0, 5))).toBe(-240);
  });
});

describe('visitas e números do parceiro', () => {
  it('visita da página de venda vira só um contador por dia; robôs não contam', async () => {
    const w = await world();
    const hit = (ua: string) => handleApi(w.env, new Request(ORIGIN + '/api/public/visit', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'user-agent': ua }, body: '{"page":"venda"}' }), { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
    expect((await hit('Mozilla/5.0 (iPhone)')).status).toBe(204);
    await hit('Mozilla/5.0 (Android)');
    await hit('Googlebot/2.1');
    expect(await w.count("SELECT n FROM page_visits WHERE page='venda'")).toBe(2);
    expect(await w.count('SELECT COUNT(*) n FROM page_visits')).toBe(1);
  });

  it('parceiro vê só contagens da própria empresa, sem dado de cliente', async () => {
    const w = await scenario();
    const op: Auth = { user: { id: 'usr_op2', email: 'op2@example.com', name: 'Outro', blocked_at: null }, session: { token_hash: 'y', user_id: 'usr_op2', expires_at: Date.now() + 1e9, mfa_at: null }, roles: [{ role: 'OPERATOR', location_id: 'loc_b' }] };
    const { operatorStats } = await import('../../src/worker/routes/indicadores');
    const r = await operatorStats(w.env, new Request('https://app.test/api/operator/stats?days=7'), op);
    const s = await r.json() as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(s).toMatchObject({ partners: ['Bar do Zé'], days: 7, uses: 1, customers: 1, byOffer: [{ title: 'Chopp em dobro', n: 1 }], byLocation: [{ name: 'Centro', n: 1 }] });
    expect(s.byDay).toHaveLength(7);
    expect(JSON.stringify(s)).not.toMatch(/Ana|@example\.com/);
    const cliente: Auth = { ...op, roles: [] };
    await expect(operatorStats(w.env, new Request('https://app.test/api/operator/stats'), cliente)).rejects.toThrow();
  });
});
