/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON lidas livremente nos testes */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asaasMock, DAY, world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { memberOffers } from '../../src/worker/routes/app';
import { confirmRedemption, issueChallenge } from '../../src/worker/lib/redeem';
import { redeemGift, startPurchase, verifyPurchase } from '../../src/worker/lib/billing';
import { decryptText } from '../../src/worker/lib/crypto';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';
import { epochToLocalDate } from '../../src/shared/schedule';
import { linkWhatsApp, mensagemCortesia, telefoneWhatsApp } from '../../src/shared/cortesia';

const TZ = 'America/Campo_Grande';
const admin: Auth = {
  user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null },
  session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() },
  roles: [{ role: 'ADMIN', location_id: null }],
};
const asUser = (id: string, email: string): Auth => ({ user: { id, email, name: null, blocked_at: null }, session: { token_hash: 'y', user_id: id, expires_at: Date.now() + 1e9, mfa_at: null }, roles: [] });
async function call(w: World, method: string, path: string, data?: unknown) {
  const req = new Request(`https://app.test/api/admin/${path}`, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  try {
    const r = await adminRoute(w.env, req, admin, `/api/admin/${path.split("?")[0]}`);
    return { status: r!.status, body: await r!.json() as Record<string, any> };
  } catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Record<string, any> }; throw e; }
}
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { if (e instanceof ApiError) return e.code; throw e; } };
const offersOf = async (w: World, id: string, email: string) => {
  const r = await memberOffers(w.env, new Request('https://app.test/api/offers?city=tres-lagoas'), asUser(id, email));
  return (await r.json()) as { scope: string; offers: Array<{ id: string }> };
};
/** Segunda oferta publicada na mesma cidade. */
async function segundaOferta(w: World) {
  await w.run("INSERT INTO offers(id,partner_id,city_id,status,created_at,updated_at) VALUES('off_2','par_1','cty_tl','PUBLISHED',?,?)", w.t, w.t);
  await w.run("INSERT INTO offer_versions(id,offer_id,version,title,type,value,days_mask,usage_limit,created_at) VALUES('ofv_2','off_2',1,'Porção grátis','VALOR_FIXO',2000,127,1,?)", w.t);
  await w.run("UPDATE offers SET current_version_id='ofv_2' WHERE id='off_2'");
  await w.run("INSERT INTO offer_locations(offer_id,location_id) VALUES('off_2','loc_a')");
}
afterEach(() => vi.unstubAllGlobals());

describe('cortesias', () => {
  it('cortesia de cupons escolhidos: catálogo mostra só eles e os outros não geram código', async () => {
    const w = await world();
    await segundaOferta(w);
    const r = await call(w, 'POST', 'courtesies', { email: 'Nova@Example.com', editionId: 'edi_1', reason: 'Influenciadora', scope: 'OFFERS', offerIds: ['off_1'] });
    expect(r.status).toBe(200);
    expect(r.body.share).toMatchObject({ email: 'nova@example.com', city: 'Três Lagoas', scope: 'OFFERS', offers: [{ partner: 'Bar do Zé', title: 'Chopp em dobro' }] });
    const u = await w.db.prepare("SELECT id FROM users WHERE email='nova@example.com'").first<{ id: string }>();
    const cat = await offersOf(w, u!.id, 'nova@example.com');
    expect(cat.scope).toBe('OFFERS');
    expect(cat.offers.map(o => o.id)).toEqual(['off_1']);
    expect(await code(issueChallenge(w.env, u!.id, 'off_2'))).toBe('NOT_IN_COURTESY');
    const ch = await issueChallenge(w.env, u!.id, 'off_1');
    await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-cort-000001' });
    expect(await w.count('SELECT COUNT(*) n FROM redemptions WHERE user_id=?', u!.id)).toBe(1);
  });

  it('acesso completo continua como antes; lista de cupons é obrigatória e precisa ser da cidade', async () => {
    const w = await world();
    await segundaOferta(w);
    expect((await call(w, 'POST', 'courtesies', { email: 'a@example.com', editionId: 'edi_1', reason: 'Parceiro' })).status).toBe(200);
    const u = await w.db.prepare("SELECT id FROM users WHERE email='a@example.com'").first<{ id: string }>();
    expect((await offersOf(w, u!.id, 'a@example.com')).offers).toHaveLength(2);
    expect((await call(w, 'POST', 'courtesies', { email: 'b@example.com', editionId: 'edi_1', reason: 'Parceiro', scope: 'OFFERS', offerIds: [] })).body.error).toBe('OFFERS_REQUIRED');
    expect((await call(w, 'POST', 'courtesies', { email: 'b@example.com', editionId: 'edi_1', reason: 'Parceiro', scope: 'OFFERS', offerIds: ['off_x'] })).body.error).toBe('OFFER_NOT_IN_CITY');
  });

  it('prazo de uso: vale até o fim do dia escolhido, nunca além da campanha, e mudar a campanha não apaga o prazo', async () => {
    const w = await world();
    const until = epochToLocalDate(w.t + 5 * DAY, TZ);
    const r = await call(w, 'POST', 'courtesies', { email: 'c@example.com', editionId: 'edi_1', reason: 'Teste', until });
    const e = await w.db.prepare('SELECT valid_until,courtesy_until FROM entitlements WHERE id=?').bind(r.body.id).first<{ valid_until: number; courtesy_until: number }>();
    expect(e!.valid_until).toBe(e!.courtesy_until);
    expect(epochToLocalDate(e!.valid_until - 1, TZ)).toBe(until);
    expect(r.body.share.until.split('/').reverse().join('-')).toBe(until);
    // Prazo além da campanha fica no fim da campanha.
    const far = await call(w, 'POST', 'courtesies', { email: 'd@example.com', editionId: 'edi_1', reason: 'Teste', until: epochToLocalDate(w.t + 400 * DAY, TZ) });
    const ed = await w.db.prepare("SELECT valid_until FROM editions WHERE id='edi_1'").first<{ valid_until: number }>();
    expect(await w.count('SELECT valid_until n FROM entitlements WHERE id=?', far.body.id)).toBe(ed!.valid_until);
    expect((await call(w, 'POST', 'courtesies', { email: 'z@example.com', editionId: 'edi_1', reason: 'Teste', until: epochToLocalDate(w.t - 3 * DAY, TZ) })).body.error).toBe('DEADLINE_PAST');
    // Admin muda as datas da campanha: a cortesia com prazo próprio mantém o prazo.
    const eds = (await call(w, 'GET', 'editions')).body.editions as Array<Record<string, unknown>>;
    const cur = eds.find(x => x.id === 'edi_1')!;
    const put = await call(w, 'PUT', 'editions/edi_1', { cityId: 'cty_tl', name: cur.name, saleStart: cur.saleStart, saleEnd: cur.saleEnd, validFrom: cur.validFrom, validUntil: epochToLocalDate(w.t + 90 * DAY, TZ), priceCents: 12000, maxInstallments: 3, status: 'PUBLISHED' });
    expect(put.status).toBe(200);
    expect(await w.count('SELECT valid_until n FROM entitlements WHERE id=?', r.body.id)).toBe(e!.courtesy_until);
    expect(await w.count("SELECT valid_until n FROM entitlements WHERE id='ent_ana'")).toBeGreaterThan(e!.courtesy_until);
  });

  it('dar de novo atualiza a cortesia existente; quem comprou não recebe cortesia por cima', async () => {
    const w = await world();
    await segundaOferta(w);
    const a = await call(w, 'POST', 'courtesies', { email: 'e@example.com', editionId: 'edi_1', reason: 'Teste', scope: 'OFFERS', offerIds: ['off_1'] });
    const b = await call(w, 'POST', 'courtesies', { email: 'e@example.com', editionId: 'edi_1', reason: 'Mais um', scope: 'OFFERS', offerIds: ['off_1', 'off_2'] });
    expect(b.body).toMatchObject({ id: a.body.id, updated: true });
    expect(await w.count('SELECT COUNT(*) n FROM entitlement_offers WHERE entitlement_id=?', a.body.id)).toBe(2);
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action='COURTESY_UPDATED'")).toBe(1);
    await w.run("UPDATE entitlements SET source='PURCHASE' WHERE id='ent_ana'");
    expect((await call(w, 'POST', 'courtesies', { email: 'ana@example.com', editionId: 'edi_1', reason: 'Teste' })).body.error).toBe('ALREADY_HAS_ACCESS');
  });

  it('lista de assinantes mostra os cupons da cortesia', async () => {
    const w = await world();
    await call(w, 'POST', 'courtesies', { email: 'f@example.com', editionId: 'edi_1', reason: 'Teste', scope: 'OFFERS', offerIds: ['off_1'] });
    const r = await call(w, 'GET', 'users?q=f@example');
    expect(r.body.users[0].entitlements[0]).toMatchObject({ scope: 'OFFERS', city: 'Três Lagoas', offers: [{ id: 'off_1', partner: 'Bar do Zé', title: 'Chopp em dobro' }] });
  });

  it('cortesia limitada não impede comprar: a compra vira acesso completo no mesmo direito', async () => {
    const w = await world();
    await segundaOferta(w);
    await call(w, 'POST', 'courtesies', { email: 'bob@example.com', editionId: 'edi_1', reason: 'Teste', scope: 'OFFERS', offerIds: ['off_1'] });
    const payments: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', asaasMock({
      'POST /checkouts': () => ({ id: 'chk_1', link: 'https://sandbox.asaas.com/checkoutSession/show?id=chk_1' }),
      'GET /payments': () => ({ data: payments, hasMore: false }),
    }).fn);
    const { purchaseId } = await startPurchase(w.env, 'https://app', { id: 'usr_bob', email: 'bob@example.com', name: 'Bob' }, 'edi_1', 'SELF');
    payments.push({ id: 'pay_1', status: 'RECEIVED', value: 120, billingType: 'PIX' });
    expect(await verifyPurchase(w.env, purchaseId)).not.toBe('REVIEW');
    const e = await w.db.prepare("SELECT source,scope,purchase_id,courtesy_until FROM entitlements WHERE user_id='usr_bob'").first();
    expect(e).toMatchObject({ source: 'PURCHASE', scope: 'ALL', purchase_id: purchaseId, courtesy_until: null });
    expect(await w.count("SELECT COUNT(*) n FROM entitlement_offers")).toBe(0);
    expect((await offersOf(w, 'usr_bob', 'bob@example.com')).offers).toHaveLength(2);
  });

  it('cortesia com acesso completo da campanha toda continua bloqueando compra duplicada', async () => {
    const w = await world();
    vi.stubGlobal('fetch', asaasMock({}).fn);
    expect(await code(startPurchase(w.env, 'https://app', { id: 'usr_ana', email: 'ana@example.com', name: 'Ana' }, 'edi_1', 'SELF'))).toBe('ALREADY_HAS_ACCESS');
  });

  it('presente ativado por quem tem cortesia limitada vira acesso completo', async () => {
    const w = await world();
    await call(w, 'POST', 'courtesies', { email: 'bob@example.com', editionId: 'edi_1', reason: 'Teste', until: epochToLocalDate(w.t + 3 * DAY, TZ) });
    vi.stubGlobal('fetch', asaasMock({
      'POST /checkouts': () => ({ id: 'chk_1', link: 'https://sandbox.asaas.com/checkoutSession/show?id=chk_1' }),
      'GET /payments': () => ({ data: [{ id: 'pay_1', status: 'CONFIRMED', value: 120 }], hasMore: false }),
    }).fn);
    const { purchaseId } = await startPurchase(w.env, 'https://app', { id: 'usr_op', email: 'op@example.com', name: 'Op' }, 'edi_1', 'GIFT');
    await verifyPurchase(w.env, purchaseId);
    const g = await w.db.prepare('SELECT code_enc FROM gift_codes WHERE purchase_id=?').bind(purchaseId).first<{ code_enc: string }>();
    await redeemGift(w.env, 'usr_bob', await decryptText(w.env, g!.code_enc));
    const ed = await w.db.prepare("SELECT valid_until FROM editions WHERE id='edi_1'").first<{ valid_until: number }>();
    expect(await w.db.prepare("SELECT source,valid_until,courtesy_until FROM entitlements WHERE user_id='usr_bob'").first()).toMatchObject({ source: 'GIFT', valid_until: ed!.valid_until, courtesy_until: null });
  });
});

describe('mensagem da cortesia pelo WhatsApp', () => {
  it('telefone vira número do wa.me com DDI do Brasil', () => {
    expect(telefoneWhatsApp('(67) 99999-1234')).toBe('5567999991234');
    expect(telefoneWhatsApp('+55 67 9 9999-1234')).toBe('5567999991234');
    expect(telefoneWhatsApp('')).toBe('');
    expect(telefoneWhatsApp('1234')).toBeNull();
  });
  it('texto lista os cupons, o prazo e como entrar', () => {
    const txt = mensagemCortesia({ name: 'Maria Silva', email: 'maria@x.com', city: 'Três Lagoas', scope: 'OFFERS', offers: [{ partner: 'Bar do Zé', title: 'Chopp em dobro' }], from: '05/01/2027', until: '31/01/2027', appUrl: 'https://clube.test' });
    expect(txt).toContain('Oi, Maria!');
    expect(txt).toContain('• Bar do Zé: Chopp em dobro');
    expect(txt).toContain('Vale de 05/01/2027 até 31/01/2027.');
    expect(txt).toContain('https://clube.test');
    expect(txt).toContain('maria@x.com');
    expect(mensagemCortesia({ email: 'a@b.c', city: 'X', scope: 'ALL', from: '1', until: '2', appUrl: 'u' })).toContain('todos os cupons');
    expect(linkWhatsApp('5567999991234', 'Oi & tchau')).toBe('https://wa.me/5567999991234?text=Oi%20%26%20tchau');
  });
});
