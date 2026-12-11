import { describe, expect, it } from 'vitest';
import { world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

// Filtro global do painel Tooru por cidade e campanha (edição).
const admin: Auth = {
  user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null },
  session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() },
  roles: [{ role: 'ADMIN', location_id: null }],
};
type Body = Record<string, Array<Record<string, unknown>>> & { error?: string };
async function get(w: World, path: string): Promise<{ status: number; body: Body }> {
  const req = new Request(`https://app.test/api/admin/${path}`);
  try {
    const r = await adminRoute(w.env, req, admin, `/api/admin/${path.split('?')[0]}`);
    return { status: r!.status, body: await r!.json() as Body };
  } catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Body }; throw e; }
}
const ids = (rows: Array<Record<string, unknown>>) => rows.map(r => r.id).sort();
const DAY = 86400000;

/** Segunda cidade (Campo Grande) com parceiro, unidade, oferta, campanha, assinante, compra e cupom; mais uma campanha antiga em Três Lagoas. */
async function twoCities() {
  const w = await world();
  const t = w.t;
  await w.run("INSERT INTO cities(id,slug,name,uf,timezone,created_at) VALUES('cty_cg','campo-grande','Campo Grande','MS','America/Campo_Grande',?)", t);
  await w.run(`INSERT INTO editions(id,city_id,name,sale_starts_at,sale_ends_at,valid_from,valid_until,price_cents,status,created_at,updated_at)
    VALUES('edi_cg','cty_cg','CG 2027',?,?,?,?,9900,'PUBLISHED',?,?)`, t - DAY, t + 30 * DAY, t - DAY, t + 60 * DAY, t, t);
  await w.run(`INSERT INTO editions(id,city_id,name,sale_starts_at,sale_ends_at,valid_from,valid_until,price_cents,status,created_at,updated_at)
    VALUES('edi_old','cty_tl','Edição 2026',?,?,?,?,9900,'ARCHIVED',?,?)`, t - 400 * DAY, t - 300 * DAY, t - 400 * DAY, t - 30 * DAY, t, t);
  await w.run("INSERT INTO partners(id,name,category_id,created_at,updated_at) VALUES('par_cg','Bar de CG','cat_bares',?,?)", t, t);
  await w.run("INSERT INTO partners(id,name,category_id,created_at,updated_at) VALUES('par_novo','Sem unidade ainda','cat_bares',?,?)", t, t);
  await w.run("INSERT INTO locations(id,partner_id,city_id,name,address,created_at,updated_at) VALUES('loc_cg','par_cg','cty_cg','Afonso Pena','Av. Afonso Pena, 1',?,?)", t, t);
  await w.run("INSERT INTO offers(id,partner_id,city_id,status,created_at,updated_at) VALUES('off_cg','par_cg','cty_cg','PUBLISHED',?,?)", t, t);
  await w.run("INSERT INTO offer_versions(id,offer_id,version,title,type,days_mask,usage_limit,created_at) VALUES('ofv_cg','off_cg',1,'Dose dupla','2POR1',127,1,?)", t);
  await w.run("UPDATE offers SET current_version_id='ofv_cg' WHERE id='off_cg'");
  await w.run("INSERT INTO user_roles(id,user_id,role,location_id,granted_at) VALUES('rol_cg','usr_bob','OPERATOR','loc_cg',?)", t);
  await w.run(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,status,valid_from,valid_until,created_at,updated_at)
    VALUES('ent_bob','usr_bob','edi_cg','cty_cg','COURTESY','ACTIVE',?,?,?,?)`, t - DAY, t + 60 * DAY, t, t);
  for (const [id, ed, user] of [['pur_tl', 'edi_1', 'usr_ana'], ['pur_cg', 'edi_cg', 'usr_bob'], ['pur_old', 'edi_old', 'usr_ana']])
    await w.run(`INSERT INTO purchases(id,user_id,edition_id,kind,original_cents,amount_cents,max_installments,status,external_reference,created_at,updated_at)
      VALUES(?,?,?,'SELF',9900,9900,1,'CONFIRMED',?,?,?)`, id, user, ed, `ref_${id}`, t, t);
  for (const [id, code, ed] of [['prm_all', 'TODOS', null], ['prm_tl', 'TRES', 'edi_1'], ['prm_cg', 'CAMPO', 'edi_cg']])
    await w.run('INSERT INTO promo_codes(id,code,kind,value,edition_id,valid_from,valid_until,max_uses,created_by,created_at) VALUES(?,?,?,10,?,?,?,10,?,?)', id, code, 'PERCENT', ed, t - DAY, t + DAY, 'usr_adm', t);
  // Um resgate em Três Lagoas (campanha atual).
  await w.run(`INSERT INTO redemption_challenges(id,token_hash,short_code,user_id,entitlement_id,offer_id,offer_version_id,status,nonce,expires_at,created_at)
    VALUES('chl_1',?,'ABC123','usr_ana','ent_ana','off_1','ofv_1','USED','n1',?,?)`, 'c'.repeat(64), t + DAY, t);
  await w.run(`INSERT INTO redemptions(id,user_id,entitlement_id,edition_id,offer_id,offer_version_id,location_id,operator_user_id,challenge_id,challenge_nonce,usage_limit,use_number,idempotency_key,request_hash,receipt_code,snapshot_json,created_at)
    VALUES('red_1','usr_ana','ent_ana','edi_1','off_1','ofv_1','loc_a','usr_op','chl_1','n1',1,1,'idem-0123456789abcdef','h','R-0001',?,?)`, JSON.stringify({ title: 'Chopp em dobro' }), t);
  return w;
}

describe('filtro do painel por cidade e campanha', () => {
  it('parceiros e ofertas: só os da cidade, mais quem ainda não tem unidade', async () => {
    const w = await twoCities();
    const all = (await get(w, 'catalog')).body;
    expect(ids(all.partners!)).toEqual(['par_1', 'par_cg', 'par_novo']);
    const cg = (await get(w, 'catalog?city=cty_cg')).body;
    expect(ids(cg.partners!)).toEqual(['par_cg', 'par_novo']);
    expect(ids(cg.locations!)).toEqual(['loc_cg']);
    expect(ids(cg.offers!)).toEqual(['off_cg']);
    // Campanha leva para a cidade dela.
    const tl = (await get(w, 'catalog?edition=edi_1')).body;
    expect(ids(tl.partners!)).toEqual(['par_1', 'par_novo']);
    expect(ids(tl.offers!)).toEqual(['off_1']);
  });

  it('campanha manda sobre a cidade e campanha inexistente dá 404', async () => {
    const w = await twoCities();
    const r = await get(w, 'catalog?city=cty_tl&edition=edi_cg');
    expect(ids(r.body.offers!)).toEqual(['off_cg']);
    expect((await get(w, 'catalog?edition=edi_nada')).status).toBe(404);
  });

  it('atendentes por cidade', async () => {
    const w = await twoCities();
    expect((await get(w, 'operators')).body.operators!.length).toBe(3);
    expect((await get(w, 'operators?city=cty_cg')).body.operators!.map(o => o.email)).toEqual(['bob@example.com']);
  });

  it('compras por cidade e por campanha', async () => {
    const w = await twoCities();
    expect(ids((await get(w, 'purchases?status=')).body.purchases!)).toEqual(['pur_cg', 'pur_old', 'pur_tl']);
    expect(ids((await get(w, 'purchases?city=cty_tl')).body.purchases!)).toEqual(['pur_old', 'pur_tl']);
    expect(ids((await get(w, 'purchases?edition=edi_1')).body.purchases!)).toEqual(['pur_tl']);
    expect(ids((await get(w, 'purchases?status=CONFIRMED&edition=edi_cg')).body.purchases!)).toEqual(['pur_cg']);
  });

  it('assinantes: com filtro lista sem busca; busca fica restrita ao filtro', async () => {
    const w = await twoCities();
    expect((await get(w, 'users')).body.users).toEqual([]);
    expect((await get(w, 'users?city=cty_cg')).body.users!.map(u => u.email)).toEqual(['bob@example.com']);
    expect((await get(w, 'users?edition=edi_old')).body.users!.map(u => u.email)).toEqual(['ana@example.com']);
    expect((await get(w, 'users?q=bob&city=cty_tl')).body.users).toEqual([]);
    expect((await get(w, 'users?q=bob')).body.users!.length).toBe(1);
  });

  it('cupons: os da campanha e os que valem para qualquer uma', async () => {
    const w = await twoCities();
    expect(ids((await get(w, 'promos')).body.promos!)).toEqual(['prm_all', 'prm_cg', 'prm_tl']);
    expect(ids((await get(w, 'promos?city=cty_cg')).body.promos!)).toEqual(['prm_all', 'prm_cg']);
    expect(ids((await get(w, 'promos?edition=edi_1')).body.promos!)).toEqual(['prm_all', 'prm_tl']);
  });

  it('resgates por cidade e campanha', async () => {
    const w = await twoCities();
    expect((await get(w, 'redemptions')).body.redemptions!.map(r => r.edition)).toEqual(['Edição 2027']);
    expect((await get(w, 'redemptions?city=cty_tl')).body.redemptions!.length).toBe(1);
    expect((await get(w, 'redemptions?city=cty_cg')).body.redemptions!.length).toBe(0);
    expect((await get(w, 'redemptions?edition=edi_old')).body.redemptions!.length).toBe(0);
  });
});
