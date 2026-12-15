import { describe, expect, it } from 'vitest';
import { DAY, world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { publicCatalog, publicCities, publicLanding } from '../../src/worker/routes/app';
import { joinWaitlist } from '../../src/worker/routes/venda';
import { injectSeo, loadSeo, robotsTxt } from '../../src/worker/lib/seo';
import { editionMonths } from '../../src/web/pages/Venda';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const adm: Auth = { user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null }, session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() }, roles: [{ role: 'ADMIN', location_id: null }] };
const req = (method: string, path: string, data?: unknown, ip = '203.0.113.7') =>
  new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: data === undefined ? undefined : JSON.stringify(data) });
async function out(p: Promise<Response>) {
  try { const r = await p; return { status: r.status, body: (await r.json()) as Record<string, any> }; } // eslint-disable-line @typescript-eslint/no-explicit-any
  catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as Record<string, any> }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
}
const admin = (w: World, method: string, path: string, data?: unknown) => out(adminRoute(w.env, req(method, `/api/admin/${path}`, data), adm, `/api/admin/${path}`).then(r => r!));
const catalog = async (w: World) => (await out(publicCatalog(w.env, req('GET', '/api/public/catalog?city=tres-lagoas')))).body;

describe('Consulta inicial consolidada da venda', () => {
  it('mantém cidade, preço e catálogo público iguais aos endpoints originais', async () => {
    const w = await world();
    const cities = (await out(publicCities(w.env))).body.cities;
    const landing = (await out(publicLanding(w.env))).body;
    expect(landing.city).toEqual(cities[0]);
    expect(landing.catalog).toEqual(await catalog(w));
    expect(landing.catalog.partners[0].offers[0]).not.toHaveProperty('rules_text');
    await w.run('UPDATE cities SET active=0');
    expect((await out(publicLanding(w.env))).body).toEqual({ city: null, catalog: null });
  });
});

describe('Economia estimada na venda (DEC-050, A1)', () => {
  it('sem valor de referência cadastrado, não mostra nada', async () => {
    const w = await world();
    expect((await catalog(w)).estimatedCents).toBeNull();
  });
  it('soma economia média × usos permitidos e respeita o liga/desliga do painel', async () => {
    const w = await world({ usageLimit: 2 });
    await w.run("INSERT INTO offer_versions(id,offer_id,version,title,type,value,days_mask,usage_limit,ref_value_cents,created_at) VALUES('ofv_2','off_1',2,'Chopp em dobro','2POR1',NULL,127,2,2500,?)", Date.now());
    await w.run("UPDATE offers SET current_version_id='ofv_2' WHERE id='off_1'");
    const c = await catalog(w);
    expect(c.estimatedCents).toBe(5000);
    expect(c.estimatedOffers).toBe(1);
    expect(c.avgUseCents).toBe(2500);
    expect((await admin(w, 'POST', 'settings/sale', { instagram: '', showTotal: false, priceHook: '  menos que um café por mês ' })).status).toBe(200);
    expect((await catalog(w)).estimatedCents).toBeNull();
    expect((await catalog(w)).avgUseCents).toBeNull();
    expect((await catalog(w)).priceHook).toBe('menos que um café por mês');
    expect((await admin(w, 'POST', 'settings/sale', { instagram: '', showTotal: false, priceHook: 'x'.repeat(61) })).status).toBe(422);
  });
});

describe('Selo Nova e Instagram na vitrine pública (DEC-044, DEC-054)', () => {
  it('oferta publicada depois do início da edição sai como nova', async () => {
    const w = await world();
    await w.run("UPDATE offers SET published_at=? WHERE id='off_1'", Date.now());
    expect((await catalog(w)).partners[0].offers[0].isNew).toBe(true);
    await w.run("UPDATE offers SET published_at=? WHERE id='off_1'", Date.now() - 30 * DAY);
    expect((await catalog(w)).partners[0].offers[0].isNew).toBe(false);
  });
  it('Instagram do clube: aceita @, link ou perfil; recusa perfil inválido', async () => {
    const w = await world();
    expect((await catalog(w)).instagram).toBeNull();
    expect((await admin(w, 'POST', 'settings/sale', { instagram: 'https://instagram.com/clube.role/', showTotal: true })).body.settings.instagram).toBe('clube.role');
    expect((await catalog(w)).instagram).toBe('clube.role');
    expect((await admin(w, 'POST', 'settings/sale', { instagram: '@outro_perfil', showTotal: true })).body.settings.instagram).toBe('outro_perfil');
    expect((await admin(w, 'POST', 'settings/sale', { instagram: 'perfil com espaço', showTotal: true })).status).toBe(422);
  });
});

describe('Lista Avise-me (DEC-052, A7)', () => {
  it('exige consentimento, não duplica e normaliza o e-mail', async () => {
    const w = await world();
    expect((await out(joinWaitlist(w.env, req('POST', '/api/public/waitlist', { city: 'tres-lagoas', email: 'a@b.com', consent: false })))).status).toBe(422);
    expect((await out(joinWaitlist(w.env, req('POST', '/api/public/waitlist', { city: 'tres-lagoas', email: 'Fulano@Example.com', consent: true })))).status).toBe(200);
    expect((await out(joinWaitlist(w.env, req('POST', '/api/public/waitlist', { city: 'tres-lagoas', email: 'fulano@example.com ', consent: true })))).status).toBe(200);
    expect(await w.count('SELECT COUNT(*) n FROM sale_waitlist')).toBe(1);
    expect((await w.db.prepare('SELECT email FROM sale_waitlist').first<{ email: string }>())?.email).toBe('fulano@example.com');
    expect((await out(joinWaitlist(w.env, req('POST', '/api/public/waitlist', { city: 'nao-existe', email: 'x@y.com', consent: true })))).status).toBe(404);
  });
  it('limita tentativas por IP', async () => {
    const w = await world();
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await out(joinWaitlist(w.env, req('POST', '/api/public/waitlist', { city: 'tres-lagoas', email: `p${i}@example.com`, consent: true }, '198.51.100.9')))).status);
    expect(codes.slice(0, 5).every(c => c === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });
  it('aviso só com venda aberta; enfileira um e-mail por pessoa e apaga a lista', async () => {
    const w = await world();
    for (const e of ['a@example.com', 'b@example.com']) await out(joinWaitlist(w.env, req('POST', '/api/public/waitlist', { city: 'tres-lagoas', email: e, consent: true }, e)));
    await w.run("UPDATE editions SET sale_ends_at=? WHERE id='edi_1'", Date.now() - 1000);
    expect((await admin(w, 'POST', 'waitlist/notify', { cityId: 'cty_tl' })).body.error).toBe('EDITION_NOT_ON_SALE');
    expect(await w.count('SELECT COUNT(*) n FROM sale_waitlist')).toBe(2);
    await w.run("UPDATE editions SET sale_ends_at=? WHERE id='edi_1'", Date.now() + DAY);
    const r = await admin(w, 'POST', 'waitlist/notify', { cityId: 'cty_tl' });
    expect(r.body.queued).toBe(2);
    expect(await w.count('SELECT COUNT(*) n FROM sale_waitlist')).toBe(0);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='WAITLIST_OPEN'")).toBe(2);
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action='WAITLIST_NOTIFIED'")).toBe(1);
  });
  it('painel mostra a contagem por cidade; exporta CSV', async () => {
    const w = await world();
    await out(joinWaitlist(w.env, req('POST', '/api/public/waitlist', { city: 'tres-lagoas', email: 'c@example.com', consent: true })));
    expect((await admin(w, 'GET', 'sale')).body.waitlist[0].n).toBe(1);
    const csv = await (await adminRoute(w.env, req('GET', '/api/admin/waitlist/export?city=cty_tl'), adm, '/api/admin/waitlist/export'))!.text();
    expect(csv).toContain('c@example.com');
  });
});

describe('Prévia de compartilhamento e Google (DEC-049 item 7)', () => {
  const html = '<html><head><meta name="description" content="x" /><title>Clube do Rolê</title></head><body></body></html>';
  it('injeta título com a cidade, Open Graph e preço do painel', async () => {
    const w = await world();
    const d = await loadSeo(w.env);
    expect(d).toMatchObject({ city: 'Três Lagoas', priceCents: 12000, onSale: true });
    const out = injectSeo(html, d, 'https://clube.test', true);
    expect(out).toContain('<title>Clube do Rolê Três Lagoas: descontos em bares, restaurantes e lazer</title>');
    expect(out).toContain('property="og:image" content="https://clube.test/og/clube-do-role.png"');
    expect(out).toContain('"price":"120.00"');
    expect(out).toContain('content="index,follow"');
  });
  it('fora de produção fica fora do Google', async () => {
    const w = await world();
    expect(injectSeo(html, await loadSeo(w.env), 'https://h.test', false)).toContain('content="noindex,nofollow"');
    expect(robotsTxt('https://h.test', false)).toContain('Disallow: /');
    expect(robotsTxt('https://p.test', true)).toContain('Allow: /');
  });
  it('escapa texto vindo do painel', async () => {
    const out = injectSeo(html, { city: '<script>x</script>', uf: 'MS', priceCents: null, onSale: false, instagram: null }, 'https://a.test', true);
    expect(out).not.toContain('<script>x</script>');
  });
});

describe('Preço por mês (DEC-053)', () => {
  it('edição de lançamento (05/01 a 30/11) tem 11 meses', () => {
    const from = Date.UTC(2027, 0, 5, 4), until = Date.UTC(2027, 11, 1, 4);
    expect(editionMonths({ validFrom: from, validUntil: until })).toBe(11);
  });
});

describe('Faixa de logos da venda (DEC-058)', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  it('parceiro marcado aparece como destaque na vitrine; desmarcado some', async () => {
    const w = await world();
    expect((await catalog(w)).partners[0].featured).toBe(false);
    expect((await admin(w, 'POST', 'partners/par_1/featured', { on: true })).body.featured).toBe(true);
    expect((await catalog(w)).partners[0].featured).toBe(true);
    await admin(w, 'POST', 'partners/par_1/featured', { on: false });
    expect((await catalog(w)).partners[0].featured).toBe(false);
    expect((await admin(w, 'POST', 'partners/nao_existe/featured', { on: true })).status).toBe(404);
  });
  it('logo enviado fica separado da foto do card e é servido com cache longo', async () => {
    const w = await world();
    const up = await adminRoute(w.env, new Request('https://app.test/api/admin/partners/par_1/logo', { method: 'POST', headers: { 'content-type': 'image/png' }, body: PNG }), adm, '/api/admin/partners/par_1/logo');
    const url = ((await up!.json()) as { photoUrl: string }).photoUrl;
    expect(url).toMatch(/^\/api\/img\/partners\/par_1\/logo\?v=\d+$/);
    const p = (await catalog(w)).partners[0];
    expect(p.logo).toBe(url);
    expect(p.photo).toBeNull();
    expect(await w.count('SELECT COUNT(*) n FROM partner_logos')).toBe(1);
    expect(await w.count('SELECT COUNT(*) n FROM partner_photos')).toBe(0);
    const { partnerPhoto } = await import('../../src/worker/routes/catalogo-visual');
    const img = await partnerPhoto(w.env, 'par_1', 'logo');
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(img.headers.get('cache-control')).toContain('immutable');
    expect((await admin(w, 'PUT', 'partners/par_1/logo', { url: null })).status).toBe(200);
    expect(await w.count('SELECT COUNT(*) n FROM partner_logos')).toBe(0);
    expect((await catalog(w)).partners[0].logo).toBeNull();
  });
  it('recusa arquivo que não é imagem e link sem https', async () => {
    const w = await world();
    const bad = await adminRoute(w.env, new Request('https://app.test/api/admin/partners/par_1/logo', { method: 'POST', headers: { 'content-type': 'image/png' }, body: new Uint8Array([1, 2, 3, 4]) }), adm, '/api/admin/partners/par_1/logo').catch(e => e);
    expect((bad as ApiError).code).toBe('PHOTO_INVALID');
    expect((await admin(w, 'PUT', 'partners/par_1/logo', { url: 'http://x.test/a.png' })).status).toBe(422);
  });
});

describe('Vitrine em ticket (mesmo layout do app)', () => {
  it('vitrine pública traz a cor do canhoto da categoria e o valor do benefício, sem regras completas', async () => {
    const w = await world();
    const p = (await catalog(w)).partners[0];
    expect(typeof p.categoryColor).toBe('string');
    expect(p.offers[0]).toMatchObject({ id: 'off_1', kind: '2POR1', value: null });
    expect(p.offers[0].rules_text).toBeUndefined();
  });
});
