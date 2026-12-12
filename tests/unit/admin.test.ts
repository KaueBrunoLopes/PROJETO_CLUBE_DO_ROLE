import { describe, expect, it } from 'vitest';
import { world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { handleApi } from '../../src/worker/index';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const admin = (mfa = true): Auth => ({
  user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null },
  session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: mfa ? Date.now() : null },
  roles: [{ role: 'ADMIN', location_id: null }],
});
async function call(w: World, method: string, path: string, data?: unknown, auth: Auth | null = admin()) {
  const req = new Request(`https://app.test/api/admin/${path}`, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  try {
    const r = await adminRoute(w.env, req, auth, `/api/admin/${path}`);
    return { status: r!.status, body: await r!.json() as Record<string, unknown> };
  } catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code, detail: e.detail } }; throw e; }
}

const sheet = {
  partners: [{ id_parceiro: 'P001', nome_fantasia: 'Pizzaria Bella', categoria: 'Gastronomia', ativo: 'SIM' }],
  locations: [
    { id_unidade: 'U001', id_parceiro: 'P001', nome_unidade: 'Centro', endereco: 'Av. Rosário Congro, 100', cidade: 'Tres Lagoas', uf: 'MS', ativa: 'SIM' },
    { id_unidade: 'U002', id_parceiro: 'P001', nome_unidade: 'Shopping', endereco: 'Shopping, loja 3', cidade: 'Três Lagoas', uf: 'ms', ativa: 'SIM' },
  ],
  offers: [
    { id_oferta: 'O001', id_parceiro: 'P001', unidades: 'TODAS', titulo: 'Pizza grande em dobro', tipo: '2POR1', dias_semana: 'SEG,TER,QUA', horario_inicio: '18:00', horario_fim: '23:00', limite_usos: 2, ativa: 'SIM' },
    { id_oferta: 'O002', id_parceiro: 'P001', unidades: 'U002', titulo: '15% no rodízio', tipo: 'PERCENTUAL', valor: '15%', teto_desconto: 'R$ 30,00', dias_semana: 'TODOS', ativa: 'SIM' },
  ],
};

describe('painel admin', () => {
  it('exige MFA recente', async () => {
    const w = await world();
    expect((await call(w, 'GET', 'cities', undefined, admin(false))).body.error).toBe('MFA_REQUIRED');
    expect((await call(w, 'GET', 'cities', undefined, null)).status).toBe(401);
  });

  it('importação: prévia sem gravar, depois grava; reimportar igual não cria versão', async () => {
    const w = await world();
    const dry = await call(w, 'POST', 'import', { dryRun: true, ...sheet });
    expect(dry.body).toMatchObject({ ok: true, committed: false, summary: { partners: { new: 1 }, locations: { new: 2 }, offers: { new: 2 } } });
    expect(await w.count("SELECT COUNT(*) n FROM partners WHERE ext_ref='P001'")).toBe(0);
    expect((await call(w, 'POST', 'import', { dryRun: false, ...sheet })).body.committed).toBe(true);
    expect(await w.count("SELECT COUNT(*) n FROM offer_locations ol JOIN offers o ON o.id=ol.offer_id WHERE o.ext_ref='O001'")).toBe(2);
    const v = await w.db.prepare("SELECT v.value,v.cap_cents,v.days_mask,v.start_min,v.end_min,v.usage_limit FROM offers o JOIN offer_versions v ON v.id=o.current_version_id WHERE o.ext_ref=?").bind('O002').first();
    expect(v).toMatchObject({ value: 15, cap_cents: 3000, days_mask: 127, start_min: null });
    await call(w, 'POST', 'import', { dryRun: false, ...sheet });
    expect(await w.count('SELECT COUNT(*) n FROM offer_versions v JOIN offers o ON o.id=v.offer_id WHERE o.ext_ref IS NOT NULL')).toBe(2);
    const changed = { ...sheet, offers: [{ ...sheet.offers[0], titulo: 'Pizza grande 2 por 1' }, sheet.offers[1]] };
    const r = await call(w, 'POST', 'import', { dryRun: false, ...changed });
    expect(r.body.summary).toMatchObject({ offers: { updated: 2 } });
    expect(await w.count("SELECT MAX(v.version) n FROM offer_versions v JOIN offers o ON o.id=v.offer_id WHERE o.ext_ref='O001'")).toBe(2);
  });

  it('importação com erros aponta aba e linha e não grava nada', async () => {
    const w = await world();
    const bad = {
      dryRun: false,
      partners: [...sheet.partners, { id_parceiro: 'P002', nome_fantasia: 'Sem categoria', categoria: 'Inexistente' }],
      locations: [...sheet.locations, { id_unidade: 'U009', id_parceiro: 'P001', nome_unidade: 'X', endereco: 'Rua 1', cidade: 'Campo Grande', uf: 'MS' }],
      offers: [{ ...sheet.offers[0], dias_semana: 'FERIADO' }, { ...sheet.offers[1], tipo: 'PERCENTUAL', valor: '150' }],
    };
    const r = await call(w, 'POST', 'import', bad);
    expect(r.body.ok).toBe(false);
    const errors = (r.body.summary as { errors: Array<{ sheet: string; row: number }> }).errors;
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ sheet: 'Parceiros', row: 3 }), expect.objectContaining({ sheet: 'Unidades', row: 4 }),
      expect.objectContaining({ sheet: 'Ofertas', row: 2 }), expect.objectContaining({ sheet: 'Ofertas', row: 3 }),
    ]));
    expect(await w.count('SELECT COUNT(*) n FROM partners')).toBe(1);
  });

  it('edição: datas são dias locais inclusivos e o direito acompanha a mudança', async () => {
    const w = await world();
    const r = await call(w, 'POST', 'editions', { cityId: 'cty_tl', name: 'Edição 2027', saleStart: '2026-12-15', saleEnd: '2027-11-30', validFrom: '2027-01-05', validUntil: '2027-11-30', priceCents: 12000, maxInstallments: 3, status: 'PUBLISHED' });
    const id = r.body.id as string;
    const e = await w.db.prepare('SELECT valid_from,valid_until FROM editions WHERE id=?').bind(id).first<{ valid_from: number; valid_until: number }>();
    expect(new Date(e!.valid_from).toISOString()).toBe('2027-01-05T04:00:00.000Z'); // 00:00 em MS (UTC-4)
    expect(new Date(e!.valid_until).toISOString()).toBe('2027-12-01T04:00:00.000Z');
    await w.run(`INSERT INTO entitlements(id,user_id,edition_id,city_id,source,status,valid_from,valid_until,created_at,updated_at) VALUES('ent_x','usr_bob',?,'cty_tl','COURTESY','ACTIVE',?,?,0,0)`, id, e!.valid_from, e!.valid_until);
    await call(w, 'PUT', `editions/${id}`, { cityId: 'cty_tl', name: 'Edição 2027', saleStart: '2026-12-15', saleEnd: '2027-11-30', validFrom: '2027-01-05', validUntil: '2027-12-15', priceCents: 12000, maxInstallments: 3, status: 'PUBLISHED' });
    const ent = await w.db.prepare("SELECT valid_until FROM entitlements WHERE id='ent_x'").first<{ valid_until: number }>();
    expect(new Date(ent!.valid_until).toISOString()).toBe('2027-12-16T04:00:00.000Z');
    expect((await call(w, 'POST', 'editions', { cityId: 'cty_tl', name: 'Ruim', saleStart: '2027-02-01', saleEnd: '2027-01-01', validFrom: '2027-01-05', validUntil: '2027-11-30', priceCents: 12000, maxInstallments: 1, status: 'DRAFT' })).body.error).toBe('DATES_INVALID');
  });

  it('cortesia libera acesso sem pagamento e fica auditada', async () => {
    const w = await world();
    const r = await call(w, 'POST', 'courtesies', { email: 'nova@example.com', editionId: 'edi_1', reason: 'Parceiro do clube' });
    expect(r.status).toBe(200);
    expect(await w.count("SELECT COUNT(*) n FROM entitlements e JOIN users u ON u.id=e.user_id WHERE u.email='nova@example.com' AND e.source='COURTESY' AND e.status='ACTIVE'")).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action LIKE 'COURTESY%'")).toBe(1);
  });
});

describe('roteador da API', () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  it('saúde, 404, 405 e bloqueio de mutação de outra origem', async () => {
    const w = await world();
    expect((await handleApi(w.env, new Request('https://app.test/api/health'), ctx)).status).toBe(200);
    expect((await handleApi(w.env, new Request('https://app.test/api/nada'), ctx)).status).toBe(404);
    expect((await handleApi(w.env, new Request('https://app.test/api/health', { method: 'DELETE', headers: { origin: 'https://app.test' } }), ctx)).status).toBe(405);
    const r = await handleApi(w.env, new Request('https://app.test/api/auth/logout', { method: 'POST', headers: { origin: 'https://evil.test' } }), ctx);
    expect(r.status).toBe(403);
    expect((await handleApi(w.env, new Request('https://app.test/api/admin/cities'), ctx)).status).toBe(401);
  });
  it('fora do ambiente local, sem chave de criptografia, falha fechado', async () => {
    const w = await world();
    const env = { ...w.env, APP_ENV: 'homolog' as const };
    expect((await handleApi(env, new Request('https://app.test/api/health'), ctx)).status).toBe(503);
  });
});

describe('rotinas agendadas', () => {
  it('limpeza remove códigos e sessões vencidos e aviso de vencimento sai uma vez só', async () => {
    const { cleanup, queueExpiryNotices } = await import('../../src/worker/index');
    const w = await world();
    await w.run("INSERT INTO login_codes(id,email,code_hash,expires_at,created_at) VALUES('lgc_old','x@x.com',?,1,1)", 'a'.repeat(64));
    await w.run("INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,'usr_bob',1,2)", 'b'.repeat(64));
    await cleanup(w.env);
    expect(await w.count('SELECT COUNT(*) n FROM login_codes')).toBe(0);
    expect(await w.count('SELECT COUNT(*) n FROM sessions')).toBe(0);
    await w.run("UPDATE entitlements SET valid_until=? WHERE id='ent_ana'", w.t + 10 * 86400000);
    expect(await queueExpiryNotices(w.env)).toBe(1);
    await queueExpiryNotices(w.env);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='EXPIRY_NOTICE'")).toBe(1);
  });
});
